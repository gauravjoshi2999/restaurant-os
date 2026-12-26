"""Exercise only the eligible POS and application messages in isolated Chromium."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile
from playwright.sync_api import sync_playwright, expect
from check_owner_entry import STUB, ORIGIN
from build_onboarding_notice import ROOT, sri


def check(package=None):
    if package:
        with ZipFile(package) as z:
            html, script, css = (z.read(n) for n in ['start.html','owner-entry/start.js','owner-entry/owner.css'])
        assert sri(script) in html
    else:
        html, script, css = ((ROOT / n).read_bytes() for n in ['start.html','start.js','owner.css'])
        script = script.replace(b'%%KEY%%', b'sb_publishable_fixture').replace(b'%%URL%%', b'https://fixture.invalid')
    background = (ROOT / 'hotel.webp').read_bytes()
    errors = []
    def serve(route):
        url = urlsplit(route.request.url)
        if url.netloc == 'cdn.jsdelivr.net' and url.path.endswith('/umd/supabase.js'):
            return route.fulfill(content_type='application/javascript', body=STUB)
        assets = {'/owner-entry/hotel.webp': ('image/webp',background), '/start': ('text/html', html), '/owner-entry/start.js': ('application/javascript', script),
                  '/owner-entry/owner.css': ('text/css', css), '/owner-entry/mark.svg': ('image/svg+xml', b'<svg/>')}
        if url.netloc == 'biteos.pages.dev' and url.path in assets:
            kind, content = assets[url.path]
            return route.fulfill(content_type=kind, body=content)
        errors.append(url.path)
        return route.abort()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        page = browser.new_page(service_workers='block')
        page.set_default_timeout(4000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/*',serve)
        form = page.locator('#form')
        def submit():
            form.locator('[type=submit]').click()
        def fit():
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        def bilingual(en,hi):
            expect(page.locator('#body')).to_contain_text(en)
            fit()
            page.locator('#language').click()
            expect(page.locator('#body')).to_contain_text(hi)
            fit()
            page.locator('#language').click()
        for width, kind in zip((320,360,390,430,768,1366), ('hybrid','restaurant','hotel') * 2):
            page.set_viewport_size({'width':width,'height':860})
            page.goto(ORIGIN+'/start?signin=1')
            page.fill('[name=email]', 'sample@example.invalid')
            page.fill('[name=password]', 'synthetic-test-only')
            submit()
            page.locator(f'[value="{kind}"]').check()
            for name,value in dict(owner='Demo',name='Synthetic Inn',phone='9000000000',city='Test',address='Test road').items():
                page.fill(f'[name="{name}"]',value)
            submit()
            if kind!='hotel':
                bilingual('separate requirements','शर्तें अलग हैं')
                page.fill('[name=menu]','Tea, 25, veg')
            submit()
            expect(page.locator('h1')).to_have_text('Review and confirm')
            labels = ('For internal bills, open POS','निजी बिल के लिए POS खोलें') if kind=='hybrid' else ('no hotel trial','होटल ट्रायल नहीं मिलता')
            if kind!='hotel':
                bilingual(*labels)
            submit()
            expect(page.locator('h1')).to_have_text('Your workspace is ready')
            if kind=='hotel':
                expect(page.locator('#body')).not_to_contain_text('POS')
            else:
                bilingual(*labels)
            assert page.evaluate('fixture.calls.length===1 && fixture.calls[0].p_setup.type')==kind
            assert page.locator('#fields a.solid').get_attribute('href')=='/restaurant-os/'
            fit()
        browser.close()
    assert not errors,errors
    print('PASS bilingual POS onboarding notices, six widths, three types, isolated auth and registration transport')
