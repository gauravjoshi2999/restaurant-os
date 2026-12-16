"""Build two review-only Pages trees from a locked biteos archive and the P139 site.
Only the guarded Admin module and its cache key can change besides version pins.
No upload, authorization, browser session, tokens or production data.
"""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

from p141_release_pair import checked_site, inventory, namespace, pin_html, sha256

PREVIOUS = '5aee76fde8a67c40cd45c6c30311d4ae5bb15650'
PRIOR_ZIP = '87a99d0cddab36781e9f86c673a7bf45992855cc985164eaaaa0658fce8a20c7'
APP = 'restaurant-os/'
ADMIN = 'assets/super-admin-workspace.js'
OLD = '20261205-more-refresh-publicpresence1'
NEW = '20261212-p139-decision1'
MODULE = '7a7e775fcdf87ff6430ff6ccef84a2b9344662a1fc3b3a45bce9681fd7bc3267'


def digest(value):
    return hashlib.sha256(value).hexdigest()


def archive(path, files):
    assert len(files) <= 20000 and max(map(len, files.values())) <= 25 * 1024**2
    with ZipFile(path, 'x') as z:
        for key in sorted(files):
            entry = ZipInfo(key, (2026, 12, 12, 0, 0, 0))
            entry.compress_type = ZIP_DEFLATED
            entry.external_attr = 0o100644 << 16
            z.writestr(entry, files[key])
    with ZipFile(path) as z:
        assert sorted(z.namelist()) == sorted(files) and z.testzip() is None
        assert all(z.read(k) == value for k, value in files.items())
    return {'archive_sha256': sha256(path), 'files': len(files), 'bytes': path.stat().st_size}


def build(prior, source, revision, out):
    assert __debug__ and sha256(prior) == PRIOR_ZIP
    source = checked_site(source, revision)
    assert revision != PREVIOUS and not out.exists()
    with ZipFile(prior) as z:
        old = {k: z.read(k) for k in z.namelist()}
        assert len(old) == len(z.namelist()) == 1360
    assert json.loads(old[APP+'bite-deploy-version.json']) == {'sha': PREVIOUS}
    previous = APP + namespace(PREVIOUS)
    current = APP + namespace(revision)
    assert not any(k.startswith(current) for k in old)
    runtime = {k: (source/k).read_bytes() for k in inventory(source)}
    assets = {k: v for k, v in runtime.items() if k.startswith('assets/') or k == 'android-update-check.js'}
    assert len(assets) == 335
    assert set(assets) == {k[len(previous):] for k in old if k.startswith(previous)}
    assert [k for k in assets if assets[k] != old[previous+k]] == [ADMIN]
    assert digest(assets[ADMIN]) == MODULE
    extra = {current+k: value for k, value in assets.items()}
    # Keep every original legacy alias, header, root rule and immutable byte.
    back = old | extra
    forward = back.copy()
    pages = {k: v for k, v in runtime.items() if k not in assets}
    assert {APP+k for k in pages} == {k for k in old if k.startswith(APP) and k.count('/') == 1
        and k not in (APP+'h01-release-review.json', APP+'android-update-check.js')}
    for name, value in pages.items():
        key = APP + name
        if name.endswith('.html'):
            value = pin_html(value.decode(), revision, source)[0].encode()
        expected = old[key].replace(PREVIOUS.encode(), revision.encode())
        if name == 'index.html':
            before = (ADMIN + '?v=' + OLD).encode()
            assert expected.count(before) == 1
            expected = expected.replace(before, (ADMIN + '?v=' + NEW).encode())
        assert expected == value, 'Unexpected new public bytes for ' + key
        forward[key] = value
    marker = APP+'h01-release-review.json'
    forward[marker] = old[marker].replace(PREVIOUS.encode(), revision.encode())
    for tree, active in ((forward, revision), (back, PREVIOUS)):
        assert json.loads(tree[marker])['release_authorized'] is False
        assert json.loads(tree[marker])['source_sha'] == active
        assert json.loads(tree[APP+'bite-deploy-version.json']) == {'sha': active}
        assert len(tree) == 1695 and all(tree[k] == v for k, v in extra.items())
        # Pages from either version must resolve their own module on either host.
        for html, sha, version in ((forward, revision, NEW), (back, PREVIOUS, OLD)):
            key = namespace(sha) + ADMIN
            assert (key+'?v='+version+'"').encode() in html[APP+'index.html']
            assert tree[APP+key] == html[APP+key]
    assert all(back[k] == value for k, value in old.items())
    changed = sorted(k for k in back if back[k] != forward[k])
    assert all(k.endswith('.html') or k in (marker, APP+'bite-deploy-version.json') for k in changed)
    out.mkdir(parents=True)
    report = {'origin':'https://biteos.pages.dev', 'candidate':revision, 'fallback':PREVIOUS,
              'prior_archive_sha256':PRIOR_ZIP, 'changed_paths':changed, 'added_namespaced_files':len(extra),
              'common_files':len(back)-len(changed), 'release_authorized':False, 'accepted_fallback':False}
    for role, tree in (('candidate',forward), ('fallback',back)):
        report[role+'_zip'] = archive(out/(role+'-REVIEW-ONLY.zip'), tree)
    (out/'pair.json').write_text(json.dumps(report, indent=2, sort_keys=True)+'\n')
    print('P141_BITEOS_PAIR_VERIFIED', json.dumps(report, sort_keys=True))


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Checks require assertions enabled')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('prior', type=Path)
    parser.add_argument('source', type=Path)
    parser.add_argument('revision')
    parser.add_argument('out', type=Path)
    build(**vars(parser.parse_args()))
