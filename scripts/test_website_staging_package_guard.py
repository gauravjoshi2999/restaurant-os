import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile
import website_staging_package_guard as g

SHA = 'a' * 40
KEY = b'sb_publishable_fixture_only_not_a_real_key'
PIN = hashlib.sha256(KEY).hexdigest()
OLD = b'sb_publishable_fixture_old_key'


class TestStagingArchive(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        self.site = self.dir/'site'
        self.site.mkdir()
        (self.site/'assets').mkdir()
        (self.site/'assets'/'runtime.js').write_bytes(b'/* fixture */')
        (self.site/'android-update-check.js').write_bytes(b'/* fixture disabled */')
        (self.site/'android-updates.json').write_text('{"owner":{"apkUrl":null,"versionCode":0}}')
        (self.site/'bite-deploy-version.json').write_text(json.dumps({'sha': SHA}))
        for page in g.PAGES:
            raw = b'<html><body><script src="assets/runtime.js"></script>'
            if page in g.CLIENT_PAGES:
                raw += b"<script>const SUPABASE_URL='https://"+g.PROD_REF+b".supabase.co';const SUPABASE_KEY='"+OLD+b"';const sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);</script>"
            if page == 'customer.html':
                raw += b'<script src="https://sdk.cashfree.com/js/v3/cashfree.js"></script>'
            (self.site/page).write_bytes(raw+b'</body></html>')
        self.zip = self.dir/'review.zip'
        self.result = g.build(self.site, self.zip, SHA, KEY, client_pin=PIN)
        with ZipFile(self.zip) as z:
            self.tree = {n:z.read(n) for n in z.namelist()}

    def reject(self, name, body, pattern):
        self.tree[name] = body
        target = self.dir/'bad.zip'
        g.write_zip(target, self.tree)
        with self.assertRaisesRegex(ValueError, pattern):
            g.validate(target, SHA, client_pin=PIN)

    def test_good_build_not_authorized(self):
        self.assertEqual(self.result['static_guard'], 'PASS')
        self.assertFalse(self.result['release_authorized'])
        self.assertFalse(self.result['deployment_verified'])
        self.assertNotIn(b'cashfree.com', self.tree[g.ROOT+'customer.html'])
        self.assertNotIn(g.PROD_REF, b''.join(self.tree.values()))
        self.assertIn(g.STAGE.encode(), self.tree[g.ROOT+'index.html'])
        self.assertIn(g.ROOT+'android-update-check.js', self.tree)

    def test_bad_key(self):
        with self.assertRaisesRegex(ValueError, 'Unreviewed staging public client'):
            g.build(self.site,self.dir/'wrong.zip',SHA,OLD,client_pin=PIN)
        self.assertFalse((self.dir/'wrong.zip').exists())

    def test_wrong_backend(self):
        self.reject(g.ROOT+'assets/runtime.js',b'https://otherproject.supabase.co','Other backend')

    def test_live_reference(self):
        self.reject(g.ROOT+'assets/runtime.js',g.PROD_REF,'Live backend')

    def test_live_host(self):
        self.reject(g.ROOT+'assets/runtime.js',g.LIVE,'Live backend or host')

    def test_fake_binding(self):
        name=g.ROOT+'index.html'
        self.reject(name,self.tree[name].replace(b'createClient(',b'wrongFunction('),'Missing actual staging client')

    def test_provider_sdk(self):
        name=g.ROOT+'customer.html'
        self.reject(name,self.tree[name]+b'<script src="https://sdk.cashfree.com/js/v3/cashfree.js"></script>','Unreviewed external script')

    def test_header_override(self):
        self.reject('_headers',g.HEADERS+b'/restaurant-os/*\n  ! Cache-Control\n','Changed strict preview policy')

    def test_bad_redirect(self):
        self.reject('_redirects',b'/ https://other.example 302\n','Changed strict preview policy')

    def test_worker(self):
        self.reject('_worker.js',b'/* fixture */','Unreviewed archive member')

    def test_wrong_revision(self):
        self.reject(g.VERSION,json.dumps({'sha':'b'*40}).encode(),'Wrong source revision')

    def test_apk_disabled(self):
        self.reject(g.ROOT+'android-updates.json',b'{"owner":{"versionCode":1,"apkUrl":"/a.apk"}}','APK update enabled')

    def test_missing_local_script(self):
        name=g.ROOT+'index.html'
        self.reject(name,self.tree[name].replace(b'assets/runtime.js',b'assets/not-there.js'),'Missing local executable')

    def test_missing_warning(self):
        name=g.ROOT+'room-guest.html'
        self.reject(name,self.tree[name].replace(g.WARNING,b''),'Missing test-only notice')

    def test_source_projection_fail_closed(self):
        (self.site/'assets/runtime.js').write_bytes(b'https://wrong-project.supabase.co')
        bad=self.dir/'reject.zip'
        with self.assertRaisesRegex(ValueError,'Other backend'):
            g.build(self.site,bad,SHA,KEY,client_pin=PIN)
        self.assertFalse(bad.exists())


if __name__=='__main__':
    unittest.main(verbosity=2)
