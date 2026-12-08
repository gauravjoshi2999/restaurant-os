"""Scoped G03 Chromium checks on exact HTML bytes; no navigation to production."""
from pathlib import Path
import hashlib
import os
import shutil
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DEMO = (ROOT / 'growth/demo.html').read_bytes()
LANDING = (ROOT / 'growth/business.html').read_bytes()

def blob(data):
    return hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()

def assert_width(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

def metric_values(page):
    return page.locator('#metrics .metric strong').all_text_contents()

def click(page, key):
    page.locator(f'button[data-key="{key}"]').click()

def mode(page, name):
    page.locator(f'button[data-mode="{name}"]').click()
    assert page.locator(f'button[data-mode="{name}"]').get_attribute('aria-pressed') == 'true'


def run():
    checks = 0
    requests, errors = [], []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'), headless=True)
        for width in (320, 360, 390, 430, 1280):
            ctx = browser.new_context(viewport={'width': width, 'height': 850})
            ctx.route('**/*', lambda route: route.abort())
            page = ctx.new_page()
            page.on('request', lambda request: requests.append(request.url))
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.set_content(DEMO.decode())
            assert page.locator('#app').is_visible()
            assert page.locator('html').get_attribute('lang') == 'en'
            assert page.locator('#pos-panel').count() == 0
            assert metric_values(page) == ['₹0', '₹0', '₹0', '0 / 2']
            assert_width(page)
            click(page, 'room-101')
            assert metric_values(page) == ['₹0', '₹0', '₹1,800', '1 / 2']
            click(page, 'room-101')
            assert metric_values(page) == ['₹1,800', '₹1,800', '₹0', '0 / 2']
            mode(page, 'restaurant')
            assert page.locator('#room-panel').count() == 0
            assert page.locator('button[data-key="bill"]').is_disabled()
            assert page.locator('button[data-key="remove-tea"]').is_disabled()
            click(page, 'add-tea'); click(page, 'add-thali'); click(page, 'add-tea'); click(page, 'remove-tea')
            assert page.locator('.total span').last.inner_text() == '₹220'
            click(page, 'bill')
            assert metric_values(page) == ['₹220', '₹220', '1']
            assert page.locator('button[data-key="bill"]').is_disabled()
            assert_width(page)
            mode(page, 'hybrid')
            assert page.locator('#room-panel').is_visible() and page.locator('#pos-panel').is_visible()
            assert page.locator('button[data-key="roomFood"]').is_disabled()
            click(page, 'room-101'); click(page, 'room-102')
            page.locator('#target-room').select_option('102')
            click(page, 'add-rice'); click(page, 'roomFood')
            assert metric_values(page) == ['₹120', '₹0', '₹4,120', '2 / 2', '0']
            assert page.locator('button[data-key="roomFood"]').is_disabled()
            assert 'Room 102' in page.locator('#history').inner_text()
            click(page, 'room-101')
            assert metric_values(page) == ['₹1,920', '₹1,800', '₹2,320', '1 / 2', '0']
            page.locator('button[data-lang="hi"]').click()
            assert page.locator('html').get_attribute('lang') == 'hi'
            assert page.locator('#room-panel h2').inner_text() == 'कमरों की स्थिति'
            assert page.locator('#pos-panel h2').inner_text() == 'नमूना बिलिंग'
            assert page.locator('[data-hi]').evaluate_all('(nodes)=>nodes.every(n=>n.textContent===n.dataset.hi)')
            assert metric_values(page) == ['₹1,920', '₹1,800', '₹2,320', '1 / 2', '0']
            assert_width(page)
            click(page, 'room-102')
            assert metric_values(page) == ['₹4,120', '₹4,120', '₹0', '0 / 2', '0']
            assert page.locator('#target-room').is_disabled()
            assert page.locator('button[data-key="roomFood"]').is_disabled()
            page.locator('button[data-lang="en"]').click()
            assert page.locator('html').get_attribute('lang') == 'en'
            assert not page.locator('#workspace').evaluate('(el)=>/[\\u0900-\\u097f]/.test(el.textContent)')
            page.locator('#reset').click()
            assert metric_values(page) == ['₹0', '₹0', '₹0', '0 / 2', '0']
            assert page.locator('#history').inner_text().endswith('No sample actions yet.')
            assert_width(page)
            ctx.close()
            checks += 1
            print(f'PASS {width}px: all three modes, exact totals, room target, both languages, reset and no overflow')

        ctx = browser.new_context(java_script_enabled=False)
        page = ctx.new_page()
        page.set_content(DEMO.decode())
        assert page.locator('noscript').is_visible()
        assert page.locator('#app').is_hidden()
        assert page.locator('a[href="business.html#preview"]').is_visible()
        ctx.close()
        checks += 1
        print('PASS no-JS fallback and safe return link')

        ctx = browser.new_context()
        ctx.route('**/*', lambda route: route.abort())
        page = ctx.new_page()
        page.on('request', lambda request: requests.append(request.url))
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_content(LANDING.decode())
        entry = page.locator('a[href="demo.html"]')
        assert entry.count() == 1 and entry.inner_text() == 'Try interactive demo'
        page.locator('button[data-language="hi"]').click()
        assert entry.inner_text() == 'इंटरैक्टिव नमूना चलाएँ'
        assert entry.get_attribute('href') == 'demo.html'
        ctx.close()
        checks += 1
        print('PASS new G03 entry only: both languages and local href (no navigation)')
        assert not errors, errors
        assert not requests, requests
        checks += 1
        print('PASS zero outgoing requests and page errors in tested in-memory pages')
        browser.close()
    print(f'G03 CHROMIUM PASS {checks}/{checks}; demo blob {blob(DEMO)}; landing blob {blob(LANDING)}')

if __name__ == '__main__':
    run()
