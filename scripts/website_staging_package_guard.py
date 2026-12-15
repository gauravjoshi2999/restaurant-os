"""Offline pre-upload check for a three-role BITE staging Pages ZIP.
Not a builder, deployment, browser test or authorization. Never reads credentials
from the environment or prints client keys. The pinned Partner staging public
client key digest is reused; rotate only after independent review.
"""
import argparse
import hashlib
import json
import re
import stat
from pathlib import Path
from zipfile import BadZipFile, ZipFile

STAGE = 'https://rflbrfljrjyhvlnhsscq.supabase.co'
PROD_REF = b'wedbgpybbgsszcmffoha'
CLIENT_PIN = 'fa61eab8aec2a71f217eae35a1b271f285af9cdf729117e7bd7c585d53513c09'
ROOT = 'restaurant-os/'
ENTRIES = (ROOT + 'index.html', ROOT + 'customer.html', ROOT + 'room-guest.html')
VERSION = ROOT + 'bite-deploy-version.json'
MAX_FILE = 25 * 1024**2
MAX_TOTAL = 250 * 1024**2


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def validate(path, expected_sha, *, client_pin=CLIENT_PIN):
    require(re.fullmatch(r'[0-9a-f]{40}', expected_sha), 'Expected full Git SHA')
    with ZipFile(path) as z:
        infos = z.infolist()
        names = [i.filename for i in infos]
        require(0 < len(names) <= 2000 and len(set(names)) == len(names), 'Archive paths/count')
        require(sum(i.file_size for i in infos) <= MAX_TOTAL, 'Archive too large')
        for i in infos:
            name = i.filename
            require(re.fullmatch(r'[A-Za-z0-9_./-]+', name) and not {'', '.', '..'}.intersection(name.split('/')), 'Unsafe archive path')
            require(not i.is_dir() and not stat.S_ISLNK(i.external_attr >> 16) and not i.flag_bits & 1 and i.file_size <= MAX_FILE, 'Unsupported archive member')
            require(name != '_worker.js' and not name.startswith(('functions/', '_worker.js/')), 'Dynamic Pages code not reviewed')
        require(set((*ENTRIES, VERSION, '_headers', 'robots.txt')).issubset(names), 'Missing functional entry or policy')
        for name in names:
            data = z.read(name)
            require(PROD_REF not in data.lower(), 'Production backend reference in ' + name)
            require(not re.search(rb'sb_secret_|-----BEGIN [A-Z ]*PRIVATE KEY|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}', data), 'Unexpected credential pattern in ' + name)
        for name in ENTRIES:
            data = z.read(name)
            require(STAGE.encode() in data, 'Missing staging origin in ' + name)
            keys = set(re.findall(rb'sb_publishable_[A-Za-z0-9_-]+', data))
            require(len(keys) == 1 and hashlib.sha256(next(iter(keys))).hexdigest() == client_pin, 'Unreviewed staging client in ' + name)
            require(not re.search(rb'<script\b[^>]*\bsrc\s*=\s*["\'][^"\']*cashfree\.com', data, re.I), 'Provider SDK in ' + name)
        require(json.loads(z.read(VERSION)) == {'sha': expected_sha}, 'Wrong build revision')
        headers = z.read('_headers').decode('ascii').splitlines()
        require(headers and headers[0].strip() == '/*', 'Missing global header scope')
        global_end = next((i for i, line in enumerate(headers[1:], 1) if line and not line[0].isspace()), len(headers))
        global_headers = [s.strip().lower() for s in headers[1:global_end]]
        require('x-robots-tag: noindex, nofollow, noarchive' in global_headers, 'Missing global no-index header')
        require('cache-control: no-store' in global_headers, 'Missing global no-store header')
        require(sum(s.startswith('content-security-policy:') for s in global_headers) == 1, 'Missing global CSP')
        policies = [s.strip().split(':', 1)[1].strip() for s in headers if s.strip().lower().startswith('content-security-policy:')]
        require(len(policies) == 1 and not any(s.strip().lower().startswith('! content-security-policy') for s in headers), 'Missing/overridden CSP')
        directives = [s.strip().split() for s in policies[0].split(';') if s.strip()]
        require(len({d[0] for d in directives}) == len(directives), 'Duplicate CSP directive')
        csp = {d[0]: set(d[1:]) for d in directives}
        for d in ('default-src', 'base-uri', 'form-action', 'frame-ancestors', 'frame-src', 'object-src'):
            require(csp.get(d) == {"'none'"}, 'Unsafe CSP ' + d)
        require(csp.get('connect-src') == {"'self'", STAGE, STAGE.replace('https:', 'wss:')}, 'Unsafe CSP connect-src')
        require(z.read('robots.txt').strip() == b'User-agent: *\nDisallow: /', 'Missing no-index robots policy')
        if '_redirects' in names:
            for line in z.read('_redirects').decode('ascii').splitlines():
                if not line.strip() or line.lstrip().startswith('#'):
                    continue
                parts = line.split()
                require(len(parts) in (2, 3) and all(s.startswith('/') and not s.startswith('//') and '://' not in s and '\\' not in s for s in parts[:2]), 'Nonlocal redirect')
    return {'source_sha': expected_sha, 'archive_sha256': hashlib.sha256(Path(path).read_bytes()).hexdigest(), 'file_count': len(names), 'static_guard': 'PASS', 'release_authorized': False, 'deployment_verified': False}


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('zip', type=Path)
    p.add_argument('--expected-sha', required=True)
    a = p.parse_args()
    try:
        print(json.dumps(validate(a.zip, a.expected_sha), sort_keys=True))
    except (ValueError, OSError, UnicodeError, RuntimeError, KeyError, BadZipFile) as e:
        p.exit(1, 'BLOCKED: ' + str(e) + '\n')
