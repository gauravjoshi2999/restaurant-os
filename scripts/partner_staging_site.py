"""Package only the Partner staging web entry from the locked H01 candidate.

Usage: python3 scripts/partner_staging_site.py PAIR_DIR OUTPUT.zip < CLIENT_INPUTS
Provide the verified stage URL and public sb_publishable_ value on separate
lines. Never supply an admin key, Firebase key or service credential.
"""
import argparse
import json
from pathlib import Path
import re
import sys

from h01_pages_dashboard_pair import ACTIVE, BASE, MIME, read_tree, require, sha, write_tree

HOST = 'https://bite-partner-staging.pages.dev'
BACKEND_PIN = '591fe9e0ad698d54c5deb8fd78b8fe92dca5b2fca784f14821d844007a9e3516'
CLIENT_PIN = 'fa61eab8aec2a71f217eae35a1b271f285af9cdf729117e7bd7c585d53513c09'
WARNING = ('<div role="note" data-partner-staging="1" style="padding:10px;background:#fff4db;'
           'color:#632900;font:600 14px/1.45 sans-serif;border-radius:8px;margin-bottom:12px">'
           'BITE Partner · TEST ONLY<br>केवल टेस्ट लॉगिन का उपयोग करें। अपना असली पासवर्ड यहाँ न डालें।</div>').encode()
ROOT = 'restaurant-os/'
NS = BASE + ACTIVE + '/'
ENTRY = ROOT + 'index.html'
COVER = NS + 'assets/bite-restaurant-covers.js'
MANIFEST = ROOT + 'bite-staging-release.json'


def build(pair, backend, client):
    require(sha(backend) == BACKEND_PIN and sha(client) == CLIENT_PIN, 'Unapproved staging configuration')
    require(re.fullmatch(rb'https://[a-z]{20}\.supabase\.co', backend)
            and re.fullmatch(rb'sb_publishable_[A-Za-z0-9_-]+', client), 'Public staging inputs required')
    src = read_tree(pair, 'candidate')
    app = src[ENTRY]
    old, = re.findall(rb"const SUPABASE_URL='([^']+)';", app)
    old_key, = re.findall(rb"const SUPABASE_KEY='([^']+)';", app)
    require(app.count(old) == app.count(old_key) == src[COVER].count(old) == 1, 'Changed client bindings')
    require(old != backend and old_key != client, 'Live client is not allowed')
    files = {k: v for k, v in src.items() if k.startswith(NS)}
    require(len(files) == 335 and all(k.rsplit('.', 1)[-1] in MIME for k in files), 'Changed assets')
    files[COVER] = files[COVER].replace(old, backend)
    # Preserve unversioned static image and stylesheet-relative references.
    for name, body in list(files.items()):
        rel = name[len(NS):]
        if rel.endswith(('.png', '.webp', '.svg', '.jpg')):
            files[ROOT + rel] = body
    card = b'<div class="auth-card">'
    require(app.count(card) == 1, 'Cannot identify the login card')
    files[ENTRY] = app.replace(old, backend).replace(old_key, client).replace(card, card + WARNING)
    require(files[ENTRY].replace(card + WARNING, card).replace(backend, old).replace(client, old_key) == app,
            'Unexpected page change')
    require(files[COVER].replace(backend, old) == src[COVER], 'Unexpected cover change')
    for name in ('android-updates.json', 'bite-deploy-version.json'):
        files[ROOT + name] = src[ROOT + name]
    require(all(not row.get('apkUrl') and not row.get('versionCode')
                for row in json.loads(files[ROOT + 'android-updates.json']).values()), 'APK updates must be off')
    require(json.loads(files[ROOT + 'bite-deploy-version.json']) == {'sha': ACTIVE}, 'Incorrect revision')
    api = backend.decode()
    policy = ("default-src 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src 'none'; "
              "object-src 'none'; form-action 'none'; "
              "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js "
              "https://unpkg.com/@supabase/supabase-js@2.119.0/dist/umd/supabase.js; "
              "style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; "
              "media-src 'self' blob: data:; connect-src 'self' " + api + ' wss://' + api.split('//')[1])
    files['_headers'] = ("/*\n  Content-Security-Policy: " + policy + "\n  Cache-Control: no-store\n"
                         "  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n"
                         "  Referrer-Policy: no-referrer\n  X-Robots-Tag: noindex, nofollow, noarchive\n").encode()
    files['robots.txt'] = b'User-agent: *\nDisallow: /\n'
    files['404.html'] = b'<!doctype html><title>Not found</title><h1>Not found</h1>'
    files['index.html'] = ('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
        '<title>BITE Partner Staging</title><main style="max-width:32rem;margin:12vh auto;padding:24px;'
        'font:17px/1.5 system-ui;color:#24211e"><strong style="color:#a5390b">BITE Partner</strong>'
        '<h1>केवल टेस्ट के लिए</h1><p>यहाँ असली पासवर्ड न डालें। इस साइट पर ऑर्डर और भुगतान बंद हैं।</p>'
        '<a href="/restaurant-os/">टेस्ट लॉगिन खोलें</a></main>').encode()
    files[MANIFEST] = (json.dumps({
        'candidate_sha': ACTIVE, 'web_origin': HOST, 'backend_origin': api,
        'synthetic_only': True, 'production_access': False, 'release_authorized': False,
        'entry_sha256': sha(files[ENTRY]), 'cover_sha256': sha(files[COVER]), 'csp_sha256': sha(policy.encode())
    }, sort_keys=True, separators=(',', ':')) + '\n').encode()
    for path, data in files.items():
        require(old not in data and old_key not in data, 'Production Supabase reference in ' + path)
        require(not re.search(rb'-----BEGIN [A-Z ]*PRIVATE|eyJ[\w-]{12,}\.|sb_secret_|AIza[\w-]{32}', data),
                'Unexpected credential format in ' + path)
    require(set(k for k in files if k.endswith('.html')) == {'index.html', ENTRY, '404.html'}, 'Entry scope')
    return files


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pair', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    values = sys.stdin.buffer.read(513).splitlines()
    require(len(values) == 2, 'Expected two public staging inputs')
    tree = build(args.pair, *values)
    print('files', len(tree), 'manifest', sha(tree[MANIFEST]), 'archive', write_tree(args.output, tree))
    for k in (ENTRY, COVER, '_headers'):
        print(k.rsplit('/', 1)[-1], sha(tree[k]))
