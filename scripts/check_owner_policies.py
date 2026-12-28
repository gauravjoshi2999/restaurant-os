"""Exercise the static policy pages with a fully intercepted browser."""
from base64 import b64encode
from hashlib import sha384
import sys
import os
import re
from urllib.parse import urlsplit
from xml.etree import ElementTree
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

from owner_policy_pages import PAGES, ROOT, render

HOST = 'https://biteos.pages.dev/'


def check(package=None):
    files = dict(render())
    root = ROOT.parent
    files['owner-entry/policies.css'] = (root / 'policies.css').read_bytes()
    for name in ['start.html', 'index.html', 'site-reference.txt']:
        files[name] = (root / name).read_text()
    if package:
        with ZipFile(package) as z:
            assert len(z.namelist()) == len(set(z.namelist()))
            for name in files:
                files[name] = z.read(name) if name.endswith('.css') else z.read(name).decode()
            urls = [e.text for e in ElementTree.fromstring(z.read('sitemap.xml')).findall('.//{*}loc')]
            public = [HOST] + [HOST + slug for slug in PAGES]
            assert sorted(urls) == sorted(public)
            headers, robots = z.read('_headers').decode(), z.read('robots.txt').decode()
            assert headers.startswith('/*\n  X-Robots-Tag: noindex, nofollow')
            assert 'Disallow: /' in robots and 'Allow: /restaurant-os/' not in robots
            assert set(re.findall(r'https://biteos[.]pages[.]dev(/[^\n]*)\n  ! X-Robots-Tag', headers)) == {
                urlsplit(url).path for url in public + [HOST + 'sitemap.xml']}
            for url in public:
                assert 'Allow: ' + urlsplit(url).path + '$' in robots
            digest = b64encode(sha384(files['owner-entry/policies.css']).digest()).decode()
            for slug in PAGES:
                assert 'integrity="sha384-' + digest + '"' in files[slug + '.html']
    for slug in PAGES:
        assert 'href="/' + slug + '"' in files['index.html'].split('<footer>')[1]
        assert 'href="/' + slug + '"' in files['start.html']
    assert 'paid subscriptions are currently closed' in files['subscription.html']
    assert '₹1,499' in files['subscription.html'] and 'AutoPay' in files['subscription.html']
    assert 'biteadmin123@gmail.com' in files['support.html']
    for number in ('917426819484', '919829319484'):
        assert 'tel:+' + number in files['support.html'] and 'https://wa.me/' + number in files['support.html']
    assert '<dt>Call availability</dt><dd>Office hours</dd>' in files['support.html']
    assert 'Starter does not use AutoPay' in files['subscription.html']
    assert 'No physical shipment' in files['subscription.html']
    refunds = files['refunds.html']
    for clause in (
        'a change of mind or early cancellation generally does not qualify',
        'duplicate payment for the same purchase',
        'refund a confirmed charge for a service we cannot provide',
        'original payment method', '7 to 10 business days',
        'All applicable statutory remedies remain available',
    ):
        assert clause in refunds, clause
    assert 'mailto:biteadmin123@gmail.com?subject=Bite%20subscription%20refund' in refunds
    pricing = files['index.html'].split('id="pricing"', 1)[1].split('</section>', 1)[0]
    for path in ('/subscription', '/refunds'):
        assert f'href="{path}"' in pricing
    links = re.findall(r'<a [^>]+>', files['start.html'].split('aria-label="Bite policies">', 1)[1].split('</nav>', 1)[0])
    assert len(links) == len(PAGES)
    for anchor in links:
        assert 'target="_blank"' in anchor and 'rel="noopener noreferrer"' in anchor
    assert 'id="grievance"' in files['support.html']
    assert re.fullmatch('Bite [|] https://biteos[.]pages[.]dev/\nWebsite reference: BITE-[0-9A-F]{14}\n', files['site-reference.txt'])
    errors = []

    def serve(route):
        url = urlsplit(route.request.url)
        path = url.path.lstrip('/')
        if path in PAGES:
            path += '.html'
        if url.netloc != 'biteos.pages.dev' or route.request.method != 'GET' or path not in files:
            errors.append(path)
            return route.abort()
        return route.fulfill(content_type='text/css' if path.endswith('.css') else 'text/html', body=files[path])

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        ctx = browser.new_context(service_workers='block')
        ctx.route('**/*', serve)
        page = ctx.new_page()
        page.set_default_timeout(5000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        for slug in PAGES:
            url = HOST + slug
            page.goto(url)
            assert page.locator('h1').inner_text() == PAGES[slug][0]
            assert page.locator('link[rel=canonical]').get_attribute('href') == url
            assert page.locator('nav a[aria-current=page]').get_attribute('href') == '/' + slug
            assert page.locator('nav a').count() == len(PAGES)
            assert not page.locator('form,input,script,iframe').count()
            for link in page.locator('a').evaluate_all('(els) => els.map(e=>e.getAttribute("href"))'):
                if link.startswith(('mailto:', 'tel:', 'https://wa.me/')):
                    continue
                path = urlsplit(link).path
                assert path in ('/', '/restaurant-os/', '/start', '') or path[1:] in PAGES, link
            for width in (320, 360, 390, 430, 768, 1366):
                page.set_viewport_size({'width': width, 'height': 800})
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), (slug, width)
                assert page.evaluate('getComputedStyle(document.querySelector("header .bar")).display==="flex"')
        page.goto(HOST + 'refunds')
        page.locator('a[href="/support#grievance"]').click()
        assert page.url == HOST + 'support#grievance'
        assert page.locator('#grievance').is_visible()
        assert not errors, errors
        browser.close()
    print('PASS policies, contact paths, no payment or script, 5 pages at 6 sizes')


if __name__ == '__main__':
    check(*sys.argv[1:])
