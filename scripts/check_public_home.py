"""Offline Chromium check. Run with source and built Pages directories."""
import sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

src, root = map(Path, sys.argv[1:])
changed = {str(p.relative_to(src)) for p in src.rglob('*') if p.is_file()
           and p.read_bytes() != (root / p.relative_to(src)).read_bytes()}
assert changed == {'_headers', '_redirects', 'robots.txt', 'sitemap.xml', 'restaurant-os/customer.html', 'restaurant-os/contact.html'}
assert (root / '_redirects').read_bytes() == (src / '_redirects').read_bytes().split(b'\n', 1)[1]
assert (root / '_headers').read_text() == (src / '_headers').read_text() + ''.join(
    f'\nhttps://biteos.pages.dev{path}\n  ! X-Robots-Tag\n' for path in ['/', '/business'])
assert '/restaurant-os/</loc>' not in (root / 'sitemap.xml').read_text()


def resolve(url):
    parsed = urlsplit(url)
    assert parsed.hostname == 'preview.invalid'
    path = root / parsed.path.strip('/')
    if path.is_dir():
        return path / 'index.html'
    return path if path.suffix else path.with_suffix('.html')


def offline(route):
    if urlsplit(route.request.url).hostname != 'preview.invalid':
        return route.abort()
    path = resolve(route.request.url)
    if path.name == 'customer.html':
        # Isolate real stay dialog, real controller and SRI entry from other integrations.
        html = path.read_text()
        tail = html[html.index('<dialog id="biteStayBooking"'):]
        button = html[html.index('<section id="homeView">'):].split('</button>', 1)[0]
        html = '<!doctype html><body>' + button + '</button></div></section>' + tail
        if disabled:
            html = html.replace('data-rollout="enabled"', 'data-rollout="disabled"')
        return route.fulfill(content_type='text/html', body=html)
    return route.fulfill(path=path) if path.is_file() else route.abort()


disabled = False
with sync_playwright() as pw:
    import os
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    page = browser.new_page(service_workers='block')
    page.route('**/*', offline)
    page.add_init_script('window.sb={auth:{onAuthStateChange(){},async getSession(){return {data:{session:null}}}}}')
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    base = 'https://preview.invalid'
    for width in [320, 360, 390, 430, 760, 768, 1024, 1280]:
        page.set_viewport_size({'width': width, 'height': 800})
        for path in ['/', '/business']:
            page.goto(base + path)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert page.evaluate('Array.from(document.images).every(i=>i.naturalWidth>0)')
            assert all(resolve(link).is_file() for link in page.locator('a').evaluate_all('a=>a.map(x=>x.href)'))
            assert page.locator('a[href="/restaurant-os/"]').count() == int(path == '/business')
            assert page.locator('h1').count() == 1
            assert page.locator('link[rel=canonical]').get_attribute('href') == 'https://biteos.pages.dev' + path
            assert page.evaluate("""Array.from(document.querySelectorAll('a[href^="#"]')).every(a=>document.getElementById(a.hash.slice(1)))""")
            page.keyboard.press('Tab')
            assert page.locator('.skip').evaluate('el=>el===document.activeElement')
            if path == '/business':
                assert not page.locator('.destination, .landscape').count()
                assert page.locator('.workspace input:checked').get_attribute('id') == 'rooms'
                for option, visible in [('pos', 'pos-view'), ('book', 'book-view'), ('rooms', 'room-view')]:
                    page.locator(f'label[for="{option}"]').click()
                    assert page.locator('.view:visible').count() == 1
                    assert page.locator('.view:visible').get_attribute('id') == visible
                    assert page.locator('.view:visible .line').count() == 3
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                page.locator('#rooms').focus()
                page.keyboard.press('ArrowRight')
                assert page.locator('#pos-view').is_visible()
            else:
                assert not page.locator('.workspace').count()
                assert page.locator('a.destination').count() == 2
                assert page.locator('a.destination').first.get_attribute('href') == '/restaurant-os/customer'
            page.locator('#privacy summary').focus()
            page.keyboard.press('Enter')
            assert page.locator('#privacy p').is_visible()
    page.goto(base + '/restaurant-os/contact')
    assert page.locator('main a').first.get_attribute('href') == '/'
    page.goto(base + '/')
    page.locator('.actions a[href$="#hotels"]').click()
    page.wait_for_selector('dialog[open]', timeout=2500)
    for ending in ['', '?qr=1#hotels', '?code=example#hotels', '#disabled', '#other']:
        page.goto('about:blank')
        page.goto(base + '/restaurant-os/customer' + ending)
        assert not page.locator('dialog[open]').count()
    disabled = True
    page.goto('about:blank')
    page.goto(base + '/restaurant-os/customer#hotels')
    assert not page.locator('dialog[open]').count()
    assert not errors, errors
    browser.close()
    print('Public pages, links, package boundaries and isolated stay entry OK')
