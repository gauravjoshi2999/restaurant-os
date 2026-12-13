"""Read back the isolated Partner website and the three Edge CORS responses.

No login attempt, device token, push, POST, provider credentials or real order.
The public client key is taken only from the pinned response. Never log it.
"""
import hashlib
import http.client
import json
import os
import re
import sys

HOST = 'https://bite-partner-staging.pages.dev'
CANDIDATE = '15119c5b4d33b26a228de1d8d73cae9026766975'
NATIVE_CANDIDATE = 'dd998a38d45c290a03c024d5bbee59aea0cd05a4'
BACKEND_HASH = '591fe9e0ad698d54c5deb8fd78b8fe92dca5b2fca784f14821d844007a9e3516'
CLIENT_HASH = 'fa61eab8aec2a71f217eae35a1b271f285af9cdf729117e7bd7c585d53513c09'
MANIFEST_HASH = 'f6e1b3585cdca10ec02c22d9a3c61ce5da0d39a0083257deb7988e188de9b35f'
ENTRY_HASH = 'ef307aafe1d0b29f39bb1b9458c70a6b1f933f1026fdee979c905e1ee9227ab1'
COVERS_HASH = 'b25958375dfe29c5164140ccc756789725591aab49979e4e9b8a6f9bcab21bb9'
CSP_HASH = '2494d8c1cfc28028184a78226c1e7c4cb3cf8ced8c0f721244dca5e493be0735'
GLOBAL = '/restaurant-os/'
COVER = GLOBAL + '__bite_release/' + CANDIDATE + '/assets/bite-restaurant-covers.js?v=20261113-covers1'


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def require(ok, label):
    if not ok:
        raise SystemExit('Partner staging check stopped at ' + label)


def fetch(origin, method, path, limit, extra=None):
    require(origin == HOST or sha(origin.encode()) == BACKEND_HASH, 'origin')
    require(method in ('GET', 'OPTIONS') and path.startswith('/'), 'request')
    headers = {'Accept-Encoding': 'identity', 'User-Agent': 'BITE-Partner-StagingVerifier/1.0',
               'Cache-Control': 'no-cache', **(extra or {})}
    conn = http.client.HTTPSConnection(origin[8:], timeout=25)
    try:
        conn.request(method, path, headers=headers)
        resp = conn.getresponse()
        data = resp.read(limit+1)
        require(resp.status in ((200, 204) if method == 'OPTIONS' else (200,)) and
                not resp.headers.get('Location') and len(data) <= limit, f'{method} {path} HTTP {resp.status}')
        return resp.headers, data
    finally:
        conn.close()


def website(path, mime, limit):
    headers, data = fetch(HOST, 'GET', path, limit)
    require(headers.get_content_type() in mime, path + ' MIME')
    require(sha(headers.get('Content-Security-Policy', '').encode()) == CSP_HASH, path + ' CSP')
    require('no-store' in ','.join(headers.get_all('Cache-Control', [])).lower()
            and 'noindex' in ','.join(headers.get_all('X-Robots-Tag', [])).lower()
            and headers.get('Referrer-Policy') == 'no-referrer'
            and headers.get('X-Content-Type-Options') == 'nosniff', path + ' isolation headers')
    return data


def validate(version, signing):
    require(version == '20', 'exact corrected staging version')
    raw = website(GLOBAL + 'bite-staging-release.json', {'application/json'}, 65536)
    require(sha(raw) == MANIFEST_HASH, 'manifest fingerprint')
    m = json.loads(raw)
    backend = m['backend_origin']
    require(sha(backend.encode()) == BACKEND_HASH and re.fullmatch(r'https://[a-z]{20}\.supabase\.co', backend),
            'backend fingerprint')
    require(m['web_origin'] == HOST and m['candidate_sha'] == CANDIDATE
            and m['synthetic_only'] is True and m['production_access'] is False
            and m['release_authorized'] is False
            and m['staging_order_action_overlay'] == 1, 'release boundaries')
    if signing:
        require((os.environ['STAGE_BACKEND'], os.environ['STAGE_ORIGIN'], os.environ['CANDIDATE_SHA'],
                 os.environ['STAGE_MANIFEST_SHA256']) == (backend, HOST, NATIVE_CANDIDATE, MANIFEST_HASH),
                'approved build inputs')
    marker = website(GLOBAL + 'bite-deploy-version.json', {'application/json'}, 1024)
    require(json.loads(marker) == {'sha': CANDIDATE}, 'active revision')
    entry = website(GLOBAL + '?bite_app=partner&bite_version=' + version, {'text/html'}, 1048576)
    covers = website(COVER, {'application/javascript', 'text/javascript'}, 16384)
    require(sha(entry) == ENTRY_HASH == m['entry_sha256'] and sha(covers) == COVERS_HASH == m['cover_sha256']
            and m['csp_sha256'] == CSP_HASH, 'exact Partner bytes')
    require(re.findall(rb"const SUPABASE_URL='([^']+)';", entry) == [backend.encode()]
            and re.findall(rb"origin='(https://[^']+)'", covers) == [backend.encode()], 'client bindings')
    keys = re.findall(rb"const SUPABASE_KEY='(sb_publishable_[A-Za-z0-9_-]+)';", entry)
    require(len(keys) == 1 and sha(keys[0]) == CLIENT_HASH, 'public staging client')
    print('PARTNER_STAGING_WEB_BOUND', CANDIDATE, 'CSP_OK')
    _, raw = fetch(backend, 'GET', '/auth/v1/settings', 65536,
                   {'apikey': keys[0].decode('ascii'), 'Origin': HOST})
    config = json.loads(raw)
    require(config.get('disable_signup') is True and config.get('external', {}).get('email') is True
            and config.get('external', {}).get('anonymous_users') is not True, 'signup settings')
    print('PARTNER_STAGING_AUTH_SIGNUP_CLOSED')
    for suffix in ('register', 'health', 'test'):
        path = '/functions/v1/bite-owner-push-' + suffix
        wanted = {'authorization', 'apikey', 'content-type', 'x-client-info', 'x-supabase-api-version'}
        headers, _ = fetch(backend, 'OPTIONS', path, 1024,
            {'Origin': HOST, 'Access-Control-Request-Method': 'POST',
             'Access-Control-Request-Headers': ','.join(sorted(wanted))})
        def values(name):
            return {s.strip().lower() for s in ','.join(headers.get_all(name, [])).split(',')}
        require(headers.get_all('Access-Control-Allow-Origin') == [HOST]
                and 'post' in values('Access-Control-Allow-Methods')
                and wanted <= values('Access-Control-Allow-Headers'), suffix + ' origin policy')
        print('PARTNER_STAGING_OPTIONS_OK', suffix)
    print('PARTNER_STAGING_READBACK_OK methods=GET,OPTIONS authenticated_delivery=NOT_RUN')


if __name__ == '__main__':
    require(len(sys.argv) == 2 and sys.argv[1] in ('readback', 'signing'), 'mode')
    try:
        validate(os.environ['VERSION_CODE'] if sys.argv[1] == 'signing' else '20', sys.argv[1] == 'signing')
    except Exception as exc:
        raise SystemExit('Partner staging readback failed: ' + type(exc).__name__) from None
