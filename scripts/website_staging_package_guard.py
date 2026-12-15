"""Build and verify an isolated BITE Pages review archive, never deploy it.
The preview alias is proposed, not verified. This checks static bytes only;
server authorization, provider isolation, Access, Auth and rollback stay gated.
"""
import argparse
import hashlib
import json
import re
import stat
from html.parser import HTMLParser
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

STAGE = 'https://rflbrfljrjyhvlnhsscq.supabase.co'
PROD_REF = b'wedbgpybbgsszcmffoha'
CLIENT_PIN = 'fa61eab8aec2a71f217eae35a1b271f285af9cdf729117e7bd7c585d53513c09'
PREVIEW = 'https://website-stage.biteos.pages.dev'
LEGACY = b'https://gauravjoshi2999.github.io'
LIVE = b'https://biteos.pages.dev'
ROOT = 'restaurant-os/'
PAGES = ('index.html', 'customer.html', 'room-guest.html', 'room-qr-card.html',
         'menu-qr.html', 'menu-qr-card.html', 'owner-feedback.html', 'delivery.html',
         'contact.html', 'maharani-photo-credits.html')
CLIENT_PAGES = {'index.html', 'customer.html', 'room-guest.html', 'menu-qr.html', 'menu-qr-card.html', 'delivery.html'}
VERSION = ROOT + 'bite-deploy-version.json'
KEY_RE = rb'sb_publishable_[A-Za-z0-9_-]+'
PINNED_SDK = b'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js'
SCRIPTS = {PINNED_SDK.decode(), 'https://unpkg.com/@supabase/supabase-js@2.119.0/dist/umd/supabase.js',
           'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'}
CSP = ("default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; frame-src 'none'; object-src 'none'; "
       "script-src 'self' 'unsafe-inline' " + ' '.join(sorted(SCRIPTS)) + "; "
       "style-src 'self' 'unsafe-inline' https://unpkg.com/leaflet@1.9.4/dist/leaflet.css; "
       "font-src 'self' data:; img-src 'self' data: blob: " + STAGE + "; media-src 'self' blob: data:; "
       "connect-src 'self' " + STAGE + ' ' + STAGE.replace('https:', 'wss:') + "; worker-src 'none'; manifest-src 'none'")
HEADERS = ("/*\n  Content-Security-Policy: " + CSP + "\n  Cache-Control: no-store\n"
           "  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n"
           "  X-Robots-Tag: noindex, nofollow, noarchive\n").encode()
ROBOTS = b'User-agent: *\nDisallow: /\n'
REDIRECTS = b'/ /restaurant-os/customer 302\n'
WARNING = (b'<aside role="note" data-bite-stage-review="1" style="padding:8px;background:#fff4db;color:#632900;'
           b'font:600 13px system-ui">BITE TEST ONLY - Existing test login only. No real guests, orders or payments. '
           b'Payment, new signup, OAuth and recovery acceptance are not approved.</aside>')
TEXT_EXT = {'.html', '.js', '.css', '.json', '.txt', '.xml', '.svg'}
ASSET_EXT = TEXT_EXT | {'.png', '.jpg', '.jpeg', '.webp', '.ico', '.woff', '.woff2', '.gif'}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(data):
    return hashlib.sha256(data).hexdigest()


class ScriptSources(HTMLParser):
    def __init__(self, names):
        super().__init__()
        self.names = names

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'script' and attrs.get('src'):
            src = attrs['src']
            if ':' in src or src.startswith('//'):
                require(src in SCRIPTS, 'Unreviewed external script')
            else:
                path = src.split('?', 1)[0].split('#', 1)[0].removeprefix('./')
                require(ROOT+path in self.names, 'Missing local executable')
        if tag == 'meta':
            require(attrs.get('http-equiv', '').lower() != 'refresh', 'Unexpected meta redirect')
        require(tag not in ('iframe', 'object', 'embed'), 'Unexpected external frame element')


def checked_key(key, pin):
    require(re.fullmatch(KEY_RE, key) and digest(key) == pin, 'Unreviewed staging public client')
    return key


def write_zip(path, files):
    with ZipFile(path, 'x') as z:
        for name, body in sorted(files.items()):
            i = ZipInfo(name, (2026, 12, 15, 0, 0, 0))
            i.compress_type = ZIP_DEFLATED
            i.external_attr = 0o100644 << 16
            z.writestr(i, body)


def validate(path, expected_sha, *, client_pin=CLIENT_PIN):
    require(re.fullmatch(r'[0-9a-f]{40}', expected_sha), 'Expected exact Git SHA')
    with ZipFile(path) as z:
        infos = z.infolist()
        names = [i.filename for i in infos]
        require(0 < len(names) <= 1000 and len(names) == len(set(names)), 'Archive paths/count')
        require(sum(i.file_size for i in infos) <= 250 * 1024**2, 'Archive too large')
        required = {ROOT + p for p in PAGES} | {VERSION, ROOT+'android-updates.json', ROOT+'android-update-check.js', '_headers', '_redirects', 'robots.txt', '404.html'}
        require(required.issubset(names), 'Missing functional entry or policy')
        for i in infos:
            name = i.filename
            require(re.fullmatch(r'[A-Za-z0-9_./-]+', name) and not {'', '.', '..'}.intersection(name.split('/')), 'Unsafe archive path')
            require(not i.is_dir() and not stat.S_ISLNK(i.external_attr >> 16) and not i.flag_bits & 1 and i.file_size <= 25 * 1024**2, 'Unsupported archive member')
            require(name in required or (name.startswith(ROOT+'assets/') and Path(name).suffix.lower() in ASSET_EXT), 'Unreviewed archive member')
            data = z.read(name)
            require(PROD_REF not in data.lower() and LEGACY not in data.lower() and LIVE not in data.lower(), 'Live backend or host reference in ' + name)
            require(not re.search(rb'sb_secret_|-----BEGIN [A-Z ]*PRIVATE KEY|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}', data), 'Unexpected credential pattern in ' + name)
            origins = set(re.findall(rb'https://[a-z0-9-]+\.supabase\.co', data.lower()))
            require(origins <= {STAGE.encode()}, 'Other backend in ' + name)
            for key in set(re.findall(KEY_RE, data)):
                checked_key(key, client_pin)
        for page in PAGES:
            data = z.read(ROOT+page)
            require(data.count(WARNING) == 1, 'Missing test-only notice in ' + page)
            parsed = ScriptSources(set(names))
            parsed.feed(data.decode('utf-8'))
            if page in CLIENT_PAGES:
                keys = set(re.findall(KEY_RE, data))
                require(len(keys) == 1, 'Missing staging client in ' + page)
                key = next(iter(keys))
                direct = re.search(rb"createClient\(\s*['\"]"+re.escape(STAGE.encode())+rb"['\"]\s*,\s*['\"]"+re.escape(key)+rb"['\"]", data)
                defined = (b"const SUPABASE_URL='"+STAGE.encode()+b"';" in data and
                           b"const SUPABASE_KEY='"+key+b"';" in data and
                           re.search(rb'createClient\(\s*SUPABASE_URL\s*,\s*SUPABASE_KEY', data))
                require(direct or defined, 'Missing actual staging client binding in ' + page)
        require(z.read('_headers') == HEADERS and z.read('_redirects') == REDIRECTS and z.read('robots.txt') == ROBOTS, 'Changed strict preview policy')
        require(json.loads(z.read(VERSION)) == {'sha': expected_sha}, 'Wrong source revision label')
        updates = json.loads(z.read(ROOT+'android-updates.json'))
        require(isinstance(updates, dict) and updates and all(not row.get('apkUrl') and not row.get('versionCode') for row in updates.values()), 'APK update enabled')
    return {'source_sha': expected_sha, 'archive_sha256': digest(Path(path).read_bytes()), 'file_count': len(names), 'static_guard': 'PASS', 'release_authorized': False, 'deployment_verified': False}


def build(site, out, expected_sha, key, *, client_pin=CLIENT_PIN):
    checked_key(key, client_pin)
    require(json.loads((site/'bite-deploy-version.json').read_bytes()) == {'sha': expected_sha}, 'Source revision mismatch')
    source = (site/'index.html').read_bytes()
    old, = re.findall(rb"const SUPABASE_KEY='([^']+)';", source)
    require(old != key and re.fullmatch(rb'(?:sb_publishable_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)', old), 'Unreviewed production client format')
    files = {}
    for p in [*(site/n for n in PAGES), site/'android-updates.json', site/'android-update-check.js', site/'bite-deploy-version.json', *(site/'assets').rglob('*')]:
        require(not p.is_symlink(), 'Symlink in source')
        if p.is_dir():
            continue
        name = p.relative_to(site).as_posix()
        require(p.suffix.lower() in ASSET_EXT, 'Unreviewed source asset type: '+name)
        data = p.read_bytes()
        if p.suffix.lower() in TEXT_EXT:
            data = data.replace(b'https://'+PROD_REF+b'.supabase.co', STAGE.encode()).replace(old, key)
            data = data.replace(LEGACY, PREVIEW.encode()).replace(LIVE, PREVIEW.encode())
        if name in PAGES:
            if name == 'customer.html':
                data, n = re.subn(rb'<script\b[^>]*\bsrc=[\"\']https://sdk\.cashfree\.com/js/v3/cashfree\.js[\"\'][^>]*>\s*</script>', b'', data, flags=re.I)
                require(n == 1, 'Changed Cashfree SDK inventory')
            data = re.sub(rb'https://cdn\.jsdelivr\.net/npm/@supabase/supabase-js@2/dist/umd/supabase(?:\.min)?\.js', PINNED_SDK, data)
            data, n = re.subn(rb'(<body\b[^>]*>)', rb'\1'+WARNING, data, count=1, flags=re.I)
            require(n == 1, 'Missing body in '+name)
        files[ROOT+name] = data
    files.update({'_headers': HEADERS, '_redirects': REDIRECTS, 'robots.txt': ROBOTS,
                  '404.html': b'<!doctype html><title>Not found</title><h1>Staging route not found</h1>'})
    write_zip(out, files)
    try:
        return validate(out, expected_sha, client_pin=client_pin)
    except Exception:
        out.unlink()
        raise


if __name__ == '__main__':
    import sys
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('zip', type=Path)
    parser.add_argument('--expected-sha', required=True)
    parser.add_argument('--site', type=Path, help='Optional existing static site. Public staging key on stdin.')
    a = parser.parse_args()
    try:
        result = build(a.site, a.zip, a.expected_sha, sys.stdin.buffer.read(512).strip()) if a.site else validate(a.zip, a.expected_sha)
        print(json.dumps(result, sort_keys=True))
    except Exception as exc:
        # Never print exception content from JSON, SDK/client input or archive bytes.
        parser.exit(1, 'BLOCKED: '+(str(exc) if isinstance(exc, ValueError) and type(exc) is ValueError else type(exc).__name__)+'\n')
