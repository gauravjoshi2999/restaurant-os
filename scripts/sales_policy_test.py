"""New targeted checks; no provider or real user data."""
from pathlib import Path
from zipfile import ZipFile
from tempfile import TemporaryDirectory
import hashlib
import json
import unittest

from sales_policy_pages import add_policy_pages, policy_headers, POLICIES, SALES_ROUTES, policy_asset
from build_sales_website import make, WEB, ROOT
from build_sales_policy_overlay import overlay
import ast
import re

def original_fixture():
    a=ast.parse((ROOT/'scripts/build_hospitality.py').read_text())
    ns={'re':re}
    exec(compile(ast.Module(body=[n for n in a.body if isinstance(n,ast.FunctionDef) and n.name=='practice'],type_ignores=[]),'<existing practice>','exec'),ns)
    # Use canonical generated pages but remove the new overlay to recreate the
    # exact prior generator shape, including the original footer and sitemap.
    from build_sales_website import pages, app, SALES
    prefix='owner-entry/sales-preview/'
    assets={prefix+'styles.css':(WEB/'styles.css').read_bytes(),prefix+'sales.css':(SALES/'styles.css').read_bytes(),prefix+'app.js':app((WEB/'app.js').read_text()),prefix+'sales.js':(SALES/'app.js').read_bytes(),prefix+'practice.js':ns['practice']((ROOT/'website/owner-entry/app.js').read_text()),prefix+'hospitality.webp':(WEB/'hospitality.webp').read_bytes()}
    f=pages((WEB/'index.html').read_text(),assets);f.update(assets)
    f['sitemap.xml']=('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+''.join('<url><loc>https://biteos.pages.dev/'+(s+'/' if s else '')+'</loc></url>' for s in SALES_ROUTES)+'</urlset>').encode()
    f['_headers']=b'/*\n  X-Robots-Tag: noindex, nofollow\n'
    f['_redirects']=b'/old / 302\n'
    f['owner-entry/version.json']=b'{"entry":"old","app":"unchanged"}'
    f['restaurant-os/index.html']=b'untouched app'
    f['restaurant-os/bite-deploy-version.json']=b'{"revision":"old-app"}'
    return f

class Policies(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.files=original_fixture()
    def test_overlay_only_policy_and_footer(self):
        result=add_policy_pages(self.files)
        self.assertEqual(set(result)-set(self.files),{f'{s}/index.html' for s in POLICIES}|{policy_asset()[0]})
        self.assertEqual(result['restaurant-os/index.html'],self.files['restaurant-os/index.html'])
        for s in SALES_ROUTES:
            body=result[f'{s}/index.html' if s else 'index.html']
            for k in POLICIES:self.assertIn(f'href="/{k}/"'.encode(),body)
        for k in POLICIES:
            page=result[k+'/index.html'].lower()
            self.assertNotIn(b'<script',page)
            self.assertNotIn(b'<form',page)
            self.assertIn(b'sales-policy-page',page)
            self.assertIn(policy_asset()[0].encode(),page)
            self.assertIn(f'https://biteos.pages.dev/{k}/'.encode(),page)
    def test_duplicate_rejected(self):
        with self.assertRaises(ValueError):add_policy_pages(add_policy_pages(self.files))
    def test_existing_route_rejected(self):
        with self.assertRaises(ValueError):add_policy_pages(dict(self.files,**{'terms/index.html':b'old'}))
    def test_invalid_footer_rejected(self):
        with self.assertRaises(ValueError):add_policy_pages(dict(self.files,**{'index.html':b'<html>unexpected</html>'}))
    def test_preview_index_contract(self):
        headers=policy_headers(self.files['_headers'])
        self.assertIn(b'X-Robots-Tag: noindex, nofollow',headers)
        for slug in POLICIES:self.assertIn(f'https://biteos.pages.dev/{slug}/\n  ! X-Robots-Tag'.encode(),headers)
    def test_package_preserves_every_app_byte(self):
        with TemporaryDirectory() as d:
            a,b=Path(d)/'before.zip',Path(d)/'after.zip'
            with ZipFile(a,'w') as z:
                for name,data in self.files.items():z.writestr(name,data)
            sha=hashlib.sha256(a.read_bytes()).hexdigest()
            with self.assertRaises(ValueError):overlay(a,'0'*64,'1'*40,b)
            overlay(a,sha,'1'*40,b)
            with ZipFile(b) as z:
                for name in self.files:
                    if name.startswith('restaurant-os/') or name.startswith('owner-entry/sales-'):
                        self.assertEqual(z.read(name),self.files[name])
                self.assertEqual(json.loads(z.read('owner-entry/version.json')),{'entry':'1'*40,'app':'unchanged'})
    def test_package_redirect_collision_rejected(self):
        with TemporaryDirectory() as d:
            a,b=Path(d)/'before.zip',Path(d)/'after.zip'
            with ZipFile(a,'w') as z:
                for name,data in self.files.items():z.writestr(name,b'/terms / 302\n' if name=='_redirects' else data)
            with self.assertRaises(ValueError):overlay(a,hashlib.sha256(a.read_bytes()).hexdigest(),'1'*40,b)

if __name__=='__main__':unittest.main()
