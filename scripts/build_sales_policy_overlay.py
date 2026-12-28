"""Add the policy pages to the exact reviewed CURRENT sales archive, never an older app."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo
import hashlib
import json
import re
import sys

from sales_policy_pages import POLICIES, SALES_ROUTES, add_policy_pages, policy_headers, policy_asset

def overlay(base, expected_sha256, entry_revision, dest):
    if not re.fullmatch(r'[a-f0-9]{64}', expected_sha256) or hashlib.sha256(Path(base).read_bytes()).hexdigest() != expected_sha256:
        raise ValueError('Input must be the exact verified current production archive')
    if not re.fullmatch(r'[a-f0-9]{40}', entry_revision):
        raise ValueError('Full approved entry revision required')
    with ZipFile(base) as z:
        names = z.namelist()
        if len(names) != len(set(names)): raise ValueError('Duplicate archive entry')
        original = {name: z.read(name) for name in names}
    if not any(name.startswith('restaurant-os/') and not name.endswith('/') for name in original):
        raise ValueError('Missing existing application archive')
    for slug in POLICIES:
        paths = {'/'+slug, '/'+slug+'/', '/'+slug+'.html'}
        for line in original['_redirects'].decode().splitlines():
            tokens = line.split()
            if tokens and tokens[0] in paths: raise ValueError(f'Policy redirect conflict: {slug}')
    if b'/*\n  X-Robots-Tag: noindex, nofollow\n' not in original['_headers']:
        raise ValueError('Missing preview noindex contract')
    files = add_policy_pages(original)
    files['_headers'] = policy_headers(original['_headers'])
    version = json.loads(original['owner-entry/version.json'])
    if 'entry' not in version: raise ValueError('Missing existing entry revision')
    version['entry'] = entry_revision
    files['owner-entry/version.json'] = json.dumps(version,sort_keys=True).encode()
    allowed = {f'{s}/index.html' if s else 'index.html' for s in SALES_ROUTES}|{'_headers','sitemap.xml','owner-entry/version.json'}
    new = {f'{s}/index.html' for s in POLICIES}|{policy_asset()[0]}
    if set(files)-set(original) != new or set(original)-set(files):
        raise ValueError('Unexpected overlay entries')
    if any(files[n]!=original[n] for n in original if n not in allowed):
        raise ValueError('Existing application or ancillary asset changed')
    with ZipFile(dest,'x') as z:
        for name, data in sorted(files.items()):
            z.writestr(ZipInfo(name,(2026,12,29,0,0,0)),data,compress_type=ZIP_DEFLATED)
    return hashlib.sha256(Path(dest).read_bytes()).hexdigest()

if __name__=='__main__':
    print(overlay(*sys.argv[1:]))
