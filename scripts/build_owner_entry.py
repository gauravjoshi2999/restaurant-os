"""Build the public entry and complete the verified Smart Room asset directory."""
import base64
import hashlib
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1] / 'website/owner-entry'
BASE = '48b1a645f00fb19575459ef544c5cf10043028b4735513a67047d29aeeb43cce'
ORIGIN = 'https://biteos.pages.dev'
PREVIOUS = '171db8b45bad91ed98f8343a2753164ee221b3b2'
ROUTES = {'stays': '/', 'business': '/', 'join': '/start', 'about': '/#about',
          'contact': '/#enquiry', 'help': '/#faq', 'site-map': '/'}


def extract(pattern, source):
    match, = re.findall(pattern, source)
    return match


def restore_owner_styles(files, desk):
    # owner-pro-core resolves shadow styles relative to document.currentScript.
    # The previous overlay moved the JS alone. Ordinary host styles do not cross
    # the shadow boundary. Package the original styles alongside the exact core.
    folder = extract(r'<script src="[.]/(__bite_release/[a-f0-9]{40}/assets/)owner-pro-core[.]js(?:[?][^"]*)?"', desk)
    dest = 'restaurant-os/' + folder
    core = files[dest + 'owner-pro-core.js'].decode()
    styles = set(re.findall(r"['\"](owner-pro(?:-[a-z0-9-]+)?[.]css)['\"]", core))
    if 'owner-pro.css' not in styles:
        raise ValueError('Owner shadow style dependencies missing')
    for name in sorted(styles):
        source = files['restaurant-os/assets/' + name]
        if not source.strip() or files.setdefault(dest + name, source) != source:
            raise ValueError('Unexpected owner stylesheet ' + name)


def build(src, revision, output):
    if hashlib.sha256(Path(src).read_bytes()).hexdigest() != BASE or not re.fullmatch('[0-9a-f]{40}', revision):
        raise ValueError('Expected verified Smart Room package and full source revision')
    with ZipFile(src) as z:
        files = {p: z.read(p) for p in z.namelist()}
    if json.loads(files['restaurant-os/bite-deploy-version.json'])['sha'] != PREVIOUS:
        raise ValueError('Unexpected dashboard revision')
    desk = files['restaurant-os/index.html'].decode()
    restore_owner_styles(files, desk)
    url = extract(r"const SUPABASE_URL='(https://wedbgpybbgsszcmffoha[.]supabase[.]co)';", desk)
    key = extract(r"const SUPABASE_KEY='(sb_publishable_[a-zA-Z0-9_-]+)';", desk)
    tag = extract(r'(<meta name="google-site-verification" content="[^"]+">)', files['index.html'].decode())
    for name in ('style.css', 'owner.css', 'mark.svg', 'hotel.webp', 'desk.webp', 'app.js', 'start.js'):
        body = (ROOT / name).read_bytes()
        if name == 'start.js':
            body = body.replace(b'%%URL%%', url.encode()).replace(b'%%KEY%%', key.encode())
        files['owner-entry/' + name] = body

    def sri(match):
        digest = hashlib.sha384(files[match[1]]).digest()
        return match[0] + ' integrity="sha384-' + base64.b64encode(digest).decode() + '"'

    for name in ('index.html', 'start.html', 'privacy.html'):
        page = (ROOT / name).read_text()
        if name == 'index.html':
            page = page.replace('<title>', tag + '<title>', 1)
        files[name] = re.sub(r'(?:src|href)="/(owner-entry/[^"]+[.](?:js|css))"', sri, page).encode()
    previous = b'<a href="/restaurant-os/">Owner &amp; staff sign in</a>'
    new = b'<a href="/start?signin=1">Continue business setup</a>'
    if files['auth-return.html'].count(previous) != 1:
        raise ValueError('Unexpected callback')
    files['auth-return.html'] = files['auth-return.html'].replace(previous, new + previous)
    redirects = ''
    for name, dest in ROUTES.items():
        del files[name + '.html']
        for suffix in ('', '.html', '/'):
            redirects += f'/{name}{suffix} {dest} 302\n'
    files['_redirects'] = redirects.encode() + files['_redirects']
    headers = files['_headers'].decode().split(ORIGIN, 1)[0]
    for suffix in ('/', '/privacy', '/sitemap.xml'):
        headers += ORIGIN + suffix + '\n  ! X-Robots-Tag\n'
    headers += ('/start\n  Content-Security-Policy: default-src \'self\'; base-uri \'none\'; '
                "object-src 'none'; frame-ancestors 'none'; form-action 'none'; "
                f"script-src 'self' https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js; "
                f"connect-src {url}; img-src 'self' data:\n")
    files['_headers'] = headers.encode()
    robots = files['robots.txt'].decode().splitlines()
    files['robots.txt'] = ('\n'.join(line for line in robots if not line.startswith('Allow: /restaurant-os/'))
                          + '\nAllow: /owner-entry/\n').encode()
    files['sitemap.xml'] = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f'  <url><loc>{ORIGIN}/</loc></url>\n  <url><loc>{ORIGIN}/privacy</loc></url>\n</urlset>\n').encode()
    files['owner-entry/version.json'] = json.dumps({'entry': revision, 'dashboard': PREVIOUS},
                                                   sort_keys=True).encode()
    with ZipFile(output, 'x') as out:
        for name, data in sorted(files.items()):
            out.writestr(ZipInfo(name, (2026, 12, 21, 0, 0, 0)), data, compress_type=ZIP_DEFLATED)
    print('Owner entry', revision, hashlib.sha256(Path(output).read_bytes()).hexdigest())


if __name__ == '__main__':
    build(*sys.argv[1:])
