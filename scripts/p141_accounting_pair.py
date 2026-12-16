"""Build and check only the Owner accounting delta on the pinned listing pair."""
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile

from h01_pages_dashboard_pair import BASE, require, sha, write_tree
from p141_auth_web_pair import APP, REVIEW, FLAGS, read_routes
from p141_pages_listing_delta import git, oid, once
from p141_pages_readback import pair, accounting_pair, accounting_query, shell_revisions

ASSET = 'assets/owner-pro-operations.js'
OLD = '94fb1cf69f29c0f00d9e7241ad8107445c3e3d1b'
NEW = '38df81b7528dbc13de2d022673a2e5afe60fec00'


def build(role, raw):
    parent, digest = pair[role]
    revision, _ = accounting_pair[role]
    archive = Path('pair') / (role+'-listing-REVIEW-ONLY.zip')
    require(sha(archive.read_bytes()) == digest, 'Unrecognized listing archive')
    with ZipFile(archive) as z:
        files = {key: z.read(key) for key in z.namelist()}
        require(len(files) == len(z.namelist()), 'Duplicate paths')
    meta = json.loads(files[REVIEW])
    require(meta['source_sha'] == meta['listing_asset_sha'] == parent
            and meta['asset_source_sha'] == shell_revisions[role]
            and all(meta[k] is False for k in FLAGS), 'Invalid source metadata')
    routes = read_routes(files)
    old = BASE + meta['asset_source_sha'] + '/' + ASSET
    require(oid(files[routes.get(old, old)]) == OLD and oid(raw) == NEW, 'Wrong controller')
    # Both archives must serve either open tab, including pre-upgrade URLs.
    for ref, _ in accounting_pair.values():
        path = BASE + ref + '/' + ASSET
        require(path not in files and path not in routes, 'Asset path already in use')
        files[path] = raw
    for name in ['index.html', 'customer.html']:
        files[APP+name] = once(files[APP+name], 'content="'+parent+'"', 'content="'+revision+'"')
    page = APP+'index.html'
    files[page] = once(files[page], './'+old[len(APP):]+'?v=20261207-attendance',
                       './__bite_release/'+revision+'/'+ASSET+accounting_query)
    marker = APP+'bite-deploy-version.json'
    require(json.loads(files[marker]) == {'sha': parent}, 'Unknown previous marker')
    files[marker] = once(files[marker], parent, revision)
    meta.update(FLAGS, source_sha=revision, accounting_asset_sha=revision, base_source_sha=parent,
                scope='Owner accounting compatibility review only. No deployment or approval.')
    files[REVIEW] = (json.dumps(meta, sort_keys=True)+'\n').encode()
    require(len(files) <= 1000 and max(map(len, files.values())) <= 25*1024**2, 'Dashboard limit')
    return files


def main():
    out = Path('out')
    out.mkdir()
    raw = Path(ASSET).read_bytes()
    report = dict(FLAGS, input_artifact=16936664639, controller=NEW, packages={})
    for role, (revision, digest) in accounting_pair.items():
        require(git(role, 'rev-parse', 'HEAD') == revision and
                git(role, 'rev-parse', 'HEAD^') == pair[role][0] and
                git(role, 'diff', '--name-only', 'HEAD^', 'HEAD') == ASSET and
                git(role, 'rev-parse', 'HEAD^:'+ASSET) == OLD and
                git(role, 'rev-parse', 'HEAD:'+ASSET) == NEW and
                (Path(role)/ASSET).read_bytes() == raw, 'Source drift')
        files = build(role, raw)
        path = out / (role+'-accounting-REVIEW-ONLY.zip')
        actual = write_tree(path, files)
        require(actual == digest, 'Wrong output digest '+actual)
        with ZipFile(path) as z:
            for ref, _ in accounting_pair.values():
                require(z.read(BASE+ref+'/'+ASSET) == raw, 'Paired controller mismatch')
            for ref in shell_revisions.values():
                old = BASE+ref+'/'+ASSET
                require(oid(z.read(read_routes(files).get(old, old))) == OLD, 'Old cache broken')
            controller = z.read(BASE+revision+'/'+ASSET)
            subprocess.run(['node','scripts/p141_accounting_report.cjs',role],
                           input=controller, check=True, timeout=15)
        report['packages'][role] = dict(sha256=actual, source=revision, files=len(files))
    (out/'accounting-review.json').write_text(json.dumps(report, indent=2)+'\n')
    print('OWNER_ACCOUNTING_PAIR '+json.dumps(report))


if __name__ == '__main__':
    main()
