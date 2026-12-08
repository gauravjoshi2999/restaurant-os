"""G02 scoped Chromium checks, in-memory only; no production URL navigation."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urljoin
import hashlib
import os
import shutil

HTML = Path(__file__).resolve().parents[1] / 'growth/business.html'
BODY = HTML.read_bytes()
BLOB = hashlib.sha1(b'blob ' + str(len(BODY)).encode() + b'\0' + BODY).hexdigest()
TEXT = BODY.decode('utf-8')
BASE = 'https://example.invalid/project/growth/business.html'


def run():
    checks = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'), headless=True)
        requests, errors = [], []
        for width in (320, 360, 390, 430, 1280):
            c = browser.new_context(viewport={'width': width, 'height': 850})
            c.route('**/*', lambda r: r.abort())
            page = c.new_page()
            page.on('request', lambda r: requests.append(r.url))
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.set_content(TEXT)
            assert page.locator('html').get_attribute('lang') == 'en'
            english = page.locator('[data-hi]').all_text_contents()
            assert not any(any('\u0900' <= ch <= '\u097f' for ch in s) for s in english)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
            page.get_by_role('button', name='हिन्दी').click()
            assert page.locator('html').get_attribute('lang') == 'hi'
            assert page.locator('[data-hi]').evaluate_all('(els)=>els.every(e=>e.textContent===e.dataset.hi)')
            assert page.get_by_role('button', name='हिन्दी').get_attribute('aria-pressed') == 'true'
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
            for d in page.locator('details summary').all():
                d.click()
            page.wait_for_function('() => BiteGrowthPreview.snapshot().counts.example === 3')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
            page.get_by_role('button', name='English').click()
            assert page.locator('[data-hi]').all_text_contents() == english
            assert page.evaluate('BiteGrowthPreview.snapshot().source') == 'direct'
            assert page.locator('form, input, iframe, script[src]').count() == 0
            assert page.locator('meta[name=robots]').get_attribute('content') == 'noindex,nofollow,noarchive'
            assert page.locator('meta[name=referrer]').get_attribute('content') == 'no-referrer'
            assert "connect-src 'none'" in page.locator('meta[http-equiv=Content-Security-Policy]').get_attribute('content')
            assert '₹' not in page.locator('body').inner_text()
            c.close()
            checks += 1
            print(f'PASS responsive {width}px: EN/HI, workflow toggles, metadata, no price copy')

        c = browser.new_context()
        c.route('**/*', lambda r: r.abort())
        page = c.new_page()
        page.on('request', lambda r: requests.append(r.url))
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_content(TEXT)
        page.evaluate("document.addEventListener('click', e => {if (e.target.closest('a')) e.preventDefault();})")
        targets = {'owner': '../index.html?bite_app=partner', 'plans': '../index.html?bite_app=partner', 'customer': '../customer.html', 'preview': '#preview'}
        for action, target in targets.items():
            link = page.locator(f'a[data-action={action}]')
            assert link.get_attribute('href') == target
            assert urljoin(BASE + '?src=qr&token=private', target) == urljoin(BASE, target) if action != 'preview' else target == '#preview'
            link.click()
            assert page.evaluate(f'BiteGrowthPreview.snapshot().counts.{action}') == 1
            checks += 1
        print('PASS route hrefs and click counts; no navigation executed')
        c.close()
        c = browser.new_context(java_script_enabled=False, viewport={'width': 320, 'height': 800})
        page = c.new_page()
        page.set_content(TEXT)
        assert page.locator('h1').is_visible()
        assert page.locator('a[data-action=owner]').is_visible()
        assert page.locator('#language').is_hidden()
        page.locator('details summary').first.click()
        assert page.locator('details p').first.is_visible()
        c.close()
        checks += 1
        print('PASS no-JS fallback')
        assert not errors, errors
        assert not requests, requests
        checks += 1
        print('PASS no outgoing requests or page errors (in-memory scope)')
        browser.close()
    print(f'G02 CHROMIUM SCOPED PASS: {checks}/{checks}; landing git blob {BLOB}; no route navigation')


if __name__ == '__main__':
    run()
