"""Rebuild the two H01 customer callback inputs without invalidating cached asset URLs.
Reads approved-for-review ZIP bytes and separately built site trees. No deployment.
"""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile

from h01_pages_dashboard_pair import ACTIVE, PREVIOUS, BASE, require, sha, write_tree
from h01_pages_links import project_customer_auth
from p141_release_pair import checked_site, inventory, pin_html

APP = 'restaurant-os/'
ORIGIN = 'https://biteos.pages.dev'
INPUT = {
    # New application commit, earlier immutable asset revision, prior dashboard ZIP.
    'candidate': ('0613f50535f7e655fd73e4fa8430b605bcdde986', ACTIVE,
                  '532f6d0a96bd12239dbbcc20e3065c503c6763064b6cce6e7b4fe523b49d361d'),
    'fallback': ('991955695382f1a1c5ade376bd3dcc684ac47698', PREVIOUS,
                 '86896bddc6cca5e409d5ae3b7c4b29cec4bb5bda8b7f9b35a565b55a38e62bf0'),
}
CHANGED = {APP + name for name in (
    'customer.html', 'index.html', 'bite-deploy-version.json', 'h01-release-review.json'
)}
FLAGS = dict(release_authorized=False, accepted_fallback=False, remote_deployment=False)


def read_zip(path):
    with ZipFile(path) as archive:
        tree = {k: archive.read(k) for k in archive.namelist()}
        require(len(archive.namelist()) == len(tree) == 701, 'Unexpected dashboard inventory')
        return tree


def routes(tree):
    result = {}
    lines = tree['_redirects'].decode().splitlines()
    require(lines.pop(0) == '/ /restaurant-os/customer 302', 'Different root path')
    for line in lines:
        source, target, code = line.split()
        require(source.startswith('/' + BASE) and target.startswith('/' + BASE)
                and target[1:] in tree and code == '200', 'Unexpected asset rule')
        result[source[1:]] = target[1:]
    require(len(lines) == len(result) == 994, 'Different rewrite set')
    return result


def side(role, source, prior):
    revision, assets, lock = INPUT[role]
    path = prior / (role + '-dashboard-REVIEW-ONLY.zip')
    require(sha(path.read_bytes()) == lock, 'Different prior ZIP')
    old = read_zip(path)
    tree = old.copy()
    redirects = routes(tree)
    src = checked_site(source, revision)
    files = inventory(src)
    static = {name for name in files if name.startswith('assets/') or name == 'android-update-check.js'}
    prefix = BASE + assets + '/'
    require(len(static) == 335 and static == {p[len(prefix):] for p in set(tree) | set(redirects)
                                              if p.startswith(prefix)}, 'Asset set drift')
    # Only reuse a namespace if *every* file is byte-identical to that specific build.
    for name in static:
        k = prefix + name
        require(sha(tree[redirects.get(k, k)]) == files[name], 'Changed immutable bytes for ' + name)
    review = APP + 'h01-release-review.json'
    metadata = json.loads(old[review])
    require(metadata['source_sha'] == assets and metadata['release_authorized'] is False,
            'Unexpected review manifest')
    root_files = set(files) - static
    require({APP + k for k in root_files} == {k for k in old if k.startswith(APP)
            and k.count('/') == 1 and k not in (review, APP+'android-update-check.js')},
            'Different entrypoint set')
    for name in root_files:
        k = APP + name
        ready = (src / name).read_bytes()
        if name.endswith('.html'):
            ready = pin_html(ready.decode(), assets, src)[0].encode()
        expected = old[k]
        if name == 'customer.html':
            expected = project_customer_auth(expected.decode(), ORIGIN).encode()
        if name in ('index.html', 'customer.html'):
            stamp = ('content="' + assets + '"').encode()
            require(expected.count(stamp) == 1, 'Unexpected HTML version count')
            expected = expected.replace(stamp, ('content="' + revision + '"').encode())
        elif name == 'bite-deploy-version.json':
            require(json.loads(expected) == {'sha': assets}, 'Wrong base stamp')
            expected = expected.replace(assets.encode(), revision.encode())
        require(ready == expected, 'Unreviewed change in ' + k)
        tree[k] = ready
    metadata.update(FLAGS, source_sha=revision, asset_source_sha=assets,
                    scope='Customer callback review only. No release or fallback approval.')
    tree[review] = (json.dumps(metadata, sort_keys=True) + '\n').encode()
    require({k for k in tree if tree[k] != old[k]} == CHANGED, 'Unexpected modified paths')
    require(max(map(len, tree.values())) <= 25 * 1024**2, 'Dashboard file limit exceeded')
    return tree


def build(prior, candidate, fallback, out):
    if not __debug__:
        raise RuntimeError('Run without Python optimization')
    sides = {key: side(key, src, prior) for key, src in [('candidate', candidate), ('fallback', fallback)]}
    a, b = sides.values()
    require(set(a) == set(b) and all(a[k] == b[k] for k in a if not k.endswith('.html')
            and k not in CHANGED), 'Inconsistent rollback inventory')
    # The callback code and menu must remain identical across a switch in either direction.
    def normalized(role):
        page = sides[role][APP+'customer.html']
        for revision in INPUT[role][:2]:
            page = page.replace(revision.encode(), b'REVISION')
        return page
    require(normalized('candidate') == normalized('fallback'), 'Cross-version customer drift')
    out.mkdir(parents=True, exist_ok=False)
    report = dict(FLAGS, changed_paths=sorted(CHANGED), origin=ORIGIN, packages={})
    for role, tree in sides.items():
        dest = out / (role + '-callback-REVIEW-ONLY.zip')
        revision, asset_source, lock = INPUT[role]
        report['packages'][role] = {
            'sha256': write_tree(dest, tree), 'files': len(tree), 'source_sha': revision,
            'asset_source_sha': asset_source, 'prior_zip_sha256': lock,
            'customer_sha256': sha(tree[APP+'customer.html']),
            'index_sha256': sha(tree[APP+'index.html']),
            'redirects_sha256': sha(tree['_redirects']), 'headers_sha256': sha(tree['_headers'])
        }
        print('P141_CALLBACK_ARCHIVE', role, json.dumps(report['packages'][role], sort_keys=True))
    (out / 'callback-pair.json').write_text(json.dumps(report, sort_keys=True, indent=2)+'\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('prior', 'candidate', 'fallback', 'out'):
        parser.add_argument(arg, type=Path)
    build(**vars(parser.parse_args()))
