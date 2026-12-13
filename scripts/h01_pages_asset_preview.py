"""Export a static-only H01 preview from the locked compact pair.

The two application archives remain review-only. No app pages, service
workers, auth callbacks, profile files, data exports or active entrypoints
are included. The only pages are a non-interactive notice and the basic 404.
"""
import argparse
import re
from pathlib import Path
from zipfile import ZipFile

from h01_pages_dashboard_pair import BASE, MIME, require, sha, write_tree

PACKAGES = {
    'candidate': '532f6d0a96bd12239dbbcc20e3065c503c6763064b6cce6e7b4fe523b49d361d',
    'fallback': '86896bddc6cca5e409d5ae3b7c4b29cec4bb5bda8b7f9b35a565b55a38e62bf0'
}
POLICY = ("  Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; "
          "frame-ancestors 'none'; sandbox\n"
          "  Cross-Origin-Resource-Policy: same-origin\n"
          "  X-Frame-Options: DENY\n")
NOTICE = ('<!doctype html><html lang="en"><meta charset="utf-8">'
          '<meta name="viewport" content="width=device-width,initial-scale=1">'
          '<title>BITE | Asset preview</title><main><h1>BITE</h1>'
          '<p>Static asset preview for release verification.</p>'
          '<p>Sign-in, orders and payments are unavailable here.</p></main></html>\n')


def preview(directory):
    pair = []
    for role, digest in PACKAGES.items():
        path = directory / (role + '-dashboard-REVIEW-ONLY.zip')
        require(sha(path.read_bytes()) == digest, 'Unknown input')
        with ZipFile(path) as z:
            files = {k: z.read(k) for k in z.namelist() if k.startswith(BASE)
                     or k in ('404.html', 'robots.txt', '_headers', '_redirects')}
        pair.append(files)
    result = pair[0]
    require(result == pair[1], 'Preview must be common to both releases')
    require(len(result) == 350, 'Changed asset count')
    for path, body in result.items():
        if path.startswith(BASE):
            require(re.fullmatch(BASE + r'[0-9a-f]{40}/[A-Za-z0-9_./-]+', path)
                    and path.rsplit('.', 1)[1] in MIME and '..' not in path, 'Wrong asset scope')
            require(not re.search(rb'-----BEGIN [A-Z ]*PRIVATE|eyJ[\w-]{12,}\.|sb_secret_|AIza[\w-]{32}', body),
                    'Review asset before use')
    header = result['_headers'].decode('ascii')
    require(header.startswith('/*\n'), 'Missing header scope')
    result['_headers'] = ('/*\n' + POLICY + header[3:]).encode('ascii')
    root, rules = result['_redirects'].split(b'\n', 1)
    require(root == b'/ /restaurant-os/customer 302', 'Unexpected root')
    result['_redirects'] = rules
    result['index.html'] = NOTICE.encode('ascii')
    targets = {}
    for line in rules.decode('ascii').splitlines():
        left, right, status = line.split()
        require(status == '200' and left.startswith('/' + BASE) and right.startswith('/' + BASE)
                and left[1:] not in result and right[1:] in result and left[1:] not in targets
                and left.split('/', 4)[-1] == right.split('/', 4)[-1], 'Unexpected rule')
        targets[left[1:]] = right[1:]
    require(len(targets) == 994, 'Wrong alias count')
    return result, targets


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('directory', type=Path)
    p.add_argument('out', type=Path)
    args = p.parse_args()
    files, targets = preview(args.directory)
    print('H01_STATIC_PREVIEW', len(files), len(targets), write_tree(args.out, files))
