"""Verify only the fixed H01 static preview using public HTTPS GET.

The exact approved tree supplies every request path. No app execution, cookies,
external redirects, provider APIs, live host, or deployment credentials.
"""
import concurrent.futures
import http.client
from pathlib import Path
import threading
import time
from h01_pages_asset_preview import preview
from h01_pages_dashboard_pair import BASE, MIME, require, sha

HOST = 'd81c2e11.biteos.pages.dev'
RULES_SHA256 = '69223c5a5ea413670df2fd42e1c08b1027a47b200dc79b4f44749fb8c310d4b6'
local = threading.local()
stop = threading.Event()


def get(path):
    for attempt in (1, 2):
        if stop.is_set():
            raise RuntimeError('Validation stopped')
        if not getattr(local, 'connection', None):
            local.connection = http.client.HTTPSConnection(HOST, timeout=14)
        try:
            local.connection.request('GET', '/' + path, headers={
                'User-Agent': 'BITE-Release-Verification/1.0', 'Accept-Encoding': 'identity'})
            response = local.connection.getresponse()
            body = response.read(4 * 1024 * 1024)
            return response.status, response.headers, body
        except (OSError, http.client.HTTPException):
            local.connection.close()
            local.connection = None
            if attempt == 2:
                raise
            time.sleep(1)


def check(key, expected, status=200, asset=True):
    path = key + '?v=' + key[len(BASE):len(BASE)+12] if asset else key
    status_code, h, body = get(path)
    require(status_code == status and not h.get('Location'), f'Status {status_code} at {key}')
    require(body == expected, f'Content mismatch at {key}')
    policy = h.get('Content-Security-Policy', '')
    require("default-src 'none'" in policy and 'sandbox' in policy
            and "form-action 'none'" in policy and "frame-ancestors 'none'" in policy,
            'Missing isolation policy at ' + key)
    require(h.get('Referrer-Policy') == 'no-referrer' and h.get('X-Content-Type-Options') == 'nosniff'
            and h.get('Cross-Origin-Resource-Policy') == 'same-origin'
            and 'noindex' in ','.join(h.get_all('X-Robots-Tag', [])).lower(),
            'Preview privacy headers differ at ' + key)
    cache = ','.join(h.get_all('Cache-Control', [])).lower()
    if asset:
        mime = h.get_content_type()
        require(mime in MIME[key.rsplit('.', 1)[1]], f'{key} unexpected MIME {mime}')
        require('immutable' in cache and 'max-age=31536000' in cache and 'no-store' not in cache,
                f'{key} cache policy {cache}')
    else:
        require('no-store' in cache, f'Unexpected caching at {key}')


def main():
    tree, targets = preview(Path('dashboard'))
    require(sha(b'/ /restaurant-os/customer 302\n' + tree['_redirects']) == RULES_SHA256, 'Wrong routes')
    check('', tree['index.html'], asset=False)
    for path in ('restaurant-os/customer','restaurant-os/', 'restaurant-os/bite-deploy-version.json'):
        check(path, tree['404.html'], status=404, asset=False)
    print('H01_CLOUDFLARE_ISOLATED', HOST, 'entrypoints absent', flush=True)
    keys = sorted(set(targets) | {k for k in tree if k.startswith(BASE) and
                                k.endswith('/super-admin-workspace.js')})

    def verify(key):
        try:
            check(key, tree[targets.get(key, key)])
            time.sleep(.25)
        except Exception:
            stop.set()
            raise

    # Sample each changed MIME first, then each remaining alias once.
    probes = {next(key for key in keys if key.endswith('.' + ext)) for ext in MIME}
    probes |= {key for key in keys if key.endswith('/super-admin-workspace.js')}
    for key in sorted(probes):
        verify(key)
    print('H01_PREVIEW_MIME_AND_ADMIN', len(probes), flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        for count, _ in enumerate(pool.map(verify, sorted(set(keys) - probes)), 1):
            if count % 200 == 0:
                print('H01_PREVIEW_CONTINUITY', count + len(probes), flush=True)
    print('H01_PREVIEW_VERIFIED', HOST, len(targets), 'rewrites,', len(keys),
          'unique assets with verified bytes, type, cache and isolation policy', flush=True)


if __name__ == '__main__':
    main()
