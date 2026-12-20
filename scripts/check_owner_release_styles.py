"""Exercise the packaged dashboard asset paths with isolated Owner fixtures."""
import mimetypes
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
from zipfile import ZipFile

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'https://owner.invalid'
CSS = {'owner-pro.css', 'owner-pro-hotel.css', 'owner-pro-restaurant.css', 'owner-pro-operations.css'}


def check(package):
    with ZipFile(package) as z:
        files = {name: z.read(name) for name in z.namelist() if name.startswith('restaurant-os/')}
    desk = files['restaurant-os/index.html'].decode()
    core, = re.findall(r'src="[.]/([^"]*/assets/owner-pro-core[.]js)(?:[?][^"]*)?"', desk)
    style_dir = 'restaurant-os/' + core.rsplit('/', 1)[0] + '/'
    source = (ROOT / 'qa/browser/index.html').read_text()
    guard, = re.findall(r'<style id="bite-auth-boot-guard">.*?</style>', desk, re.S)
    source = source.replace('<!-- QA_OWNER_BOOT_GUARD -->', guard)
    # Preserve the deployed script paths and query strings. The core script
    # computes its own stylesheet directory from its URL at execution time.
    for asset in set(re.findall(r'"assets/([^"]+)"', source)):
        path, = set(re.findall(r'(?:src|href)="[.]/([^"]*assets/' + re.escape(asset) + r'(?:[?][^"]*)?)"', desk))
        source = source.replace('"assets/' + asset + '"', '"' + path + '"')
    files['restaurant-os/'] = source.encode()
    files['restaurant-os/fixture.js'] = (ROOT / 'qa/browser/fixture.js').read_bytes()
    for module in ['hotel', 'restaurant', 'operations']:
        name = f'owner_pro_{module}_data.json'
        files['restaurant-os/fixtures/' + name] = (ROOT / 'scripts/fixtures' / name).read_bytes()
    missing = []
    served = set()

    def serve(route):
        url = urlsplit(route.request.url)
        key = url.path.lstrip('/')
        if url.netloc != 'owner.invalid' or key not in files:
            missing.append(url.path)
            return route.abort()
        if Path(key).name in CSS:
            assert key == style_dir + Path(key).name, key
            assert files[key] == files['restaurant-os/assets/' + Path(key).name], key
            served.add(Path(key).name)
        mime = mimetypes.guess_type(key)[0] or 'text/html'
        return route.fulfill(content_type=mime, body=files[key])

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
        context = browser.new_context(service_workers='block')
        context.route('**/*', serve)
        page = context.new_page()
        page.on('pageerror', lambda e: missing.append(str(e)))
        page.set_default_timeout(8000)
        page.set_viewport_size({'width': 360, 'height': 720})
        page.goto(ORIGIN + '/restaurant-os/?embedded=1')
        page.wait_for_function('window.qaOwner?.app && window.qaOwner.app.ready("shell")')
        page.locator('.home-actions').wait_for(state='visible')
        assert not missing, missing
        assert served == CSS, (served, CSS)
        page.wait_for_function("""() => {
            const s = document.getElementById('biteOwnerProfessional').shadowRoot;
            const links = [...s.querySelectorAll('link[rel=stylesheet]')];
            return links.length === 4 && links.every(l => l.sheet && l.sheet.cssRules.length);
        }""")
        for width in [320, 360, 390, 430, 768, 1280]:
            page.set_viewport_size({'width': width, 'height': 800})
            report = page.evaluate("""() => {
                const s=document.getElementById('biteOwnerProfessional').shadowRoot;
                const css=k=>getComputedStyle(s.querySelector(k));
                return [s.querySelectorAll('.home-tile').length, css('.home-actions').display,
                    css('.topbar').position, css('.skip').position,
                    document.documentElement.scrollWidth<=innerWidth+1];
            }""")
            assert report == [4, 'grid', 'sticky', 'fixed', True], (width, report)
        for route in ['hotel', 'pos', 'home']:
            page.evaluate('async route => { await window.qaOwner.app.go(route) }', route)
        assert not missing, missing
        browser.close()
    print('PASS four packaged shadow styles and four Owner tiles at six widths')


if __name__ == '__main__':
    check(sys.argv[1])
