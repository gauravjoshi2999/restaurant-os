"""H01/P141 — package the two pinned Pages trees for dashboard review.

Only collapse identical files at the same relative path under different
immutable revisions. A static same-origin 200 rule keeps the original URL.
No auth, uploads, edge handlers, production writes or application execution.
"""
import argparse
import concurrent.futures
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import tempfile
import time
import zipfile

BASE = 'restaurant-os/__bite_release/'
ACTIVE = '15119c5b4d33b26a228de1d8d73cae9026766975'
PREVIOUS = '5aee76fde8a67c40cd45c6c30311d4ae5bb15650'
LOCK = {
    'candidate': '4ef1f65208a37a2590eb67f26d6efd8d6962da8bd0a96b21c0d13a8f5fd6282c',
    'fallback': 'fba7573a241c7f0372ee93946a37275a3ff0aa97b18e8fc656e3451908900b6d',
}
MIME = {'js': {'application/javascript', 'text/javascript'}, 'css': {'text/css'},
        'png': {'image/png'}, 'jpg': {'image/jpeg'}, 'svg': {'image/svg+xml'},
        'webp': {'image/webp'}, 'txt': {'text/plain'}}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_tree(source, role):
    path = source / (role + '-REVIEW-ONLY.zip')
    require(sha(path.read_bytes()) == LOCK[role], 'Changed ' + role + ' input')
    with zipfile.ZipFile(path) as z:
        files = {k: z.read(k) for k in z.namelist()}
        require(len(files) == len(z.namelist()) == 1695, 'Incomplete input')
    require(all(re.fullmatch(r'[a-zA-Z0-9_./-]+', k) and
                not {'', '.', '..'}.intersection(k.split('/')) for k in files), 'Unsafe path')
    require(files['_redirects'] == b'/ /restaurant-os/customer 302\n', 'Routing changed')
    require(json.loads(files['restaurant-os/h01-release-review.json'])['release_authorized'] is False,
            'Unexpected release type')
    return files


def compact(original):
    tree = original.copy()
    redirects = {}
    seen = {}

    def priority(key):
        revision = key[len(BASE):].split('/')[0]
        return (revision != ACTIVE, revision != PREVIOUS, key)

    for key in sorted((k for k in tree if k.startswith(BASE)), key=priority):
        revision, path = key[len(BASE):].split('/', 1)
        require(re.fullmatch('[a-f0-9]{40}', revision), 'Bad namespace')
        target = seen.setdefault((path, sha(original[key])), key)
        if key == target:
            continue
        require(target in tree and tree[target] == tree[key], 'Byte mismatch')
        redirects[key] = target
        del tree[key]
    require(len(redirects) == 994 and len(tree) == 701, 'Unexpected grouping')
    rules = ['/' + k + ' /' + redirects[k] + ' 200' for k in sorted(redirects)]
    require(len(rules) + 1 <= 2000 and all(len(rule) <= 1000 for rule in rules), 'Pages rule limit')
    tree['_redirects'] += ('\n'.join(rules) + '\n').encode('ascii')
    require(len(tree) <= 1000 and max(map(len, tree.values())) <= 25 * 1024**2, 'Pages upload limit')
    for key, raw in original.items():
        if key != '_redirects':
            require(tree[redirects.get(key, key)] == raw, 'Source mismatch at ' + key)
    return tree, redirects


def write_tree(out, tree):
    with zipfile.ZipFile(out, 'x') as z:
        for name, raw in sorted(tree.items()):
            info = zipfile.ZipInfo(name, (2026, 12, 13, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            z.writestr(info, raw)
    with zipfile.ZipFile(out) as z:
        require(sorted(z.namelist()) == sorted(tree) and z.testzip() is None, 'Invalid ZIP')
        require(all(z.read(k) == raw for k, raw in tree.items()), 'ZIP contents differ')
    return sha(out.read_bytes())


def fetch(path):
    conn = http.client.HTTPConnection('127.0.0.1', 8788, timeout=12)
    try:
        conn.request('GET', '/' + path, headers={'Accept-Encoding': 'identity'})
        response = conn.getresponse()
        return response.status, response.headers, response.read()
    finally:
        conn.close()


def verify_runtime(binary, tree, original, redirects):
    with tempfile.TemporaryDirectory(prefix='h01-pages-') as tmp:
        work = Path(tmp)
        for key, data in tree.items():
            path = work / 'site' / key
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        env = dict(PATH=os.environ['PATH'], HOME=str(work/'home'), XDG_CONFIG_HOME=str(work/'config'),
                   WRANGLER_SEND_METRICS='false', CI='true')
        (work/'home').mkdir()
        args = [binary, 'pages', 'dev', str(work/'site'), '--ip', '127.0.0.1',
                '--port', '8788', '--compatibility-date', '2026-12-01']
        with (work/'wrangler.log').open('w') as log:
            proc = subprocess.Popen(args, stdout=log, stderr=subprocess.STDOUT, env=env,
                                    cwd=work, start_new_session=True)
            try:
                for _ in range(80):
                    require(proc.poll() is None, 'Local runtime exited')
                    try:
                        key = 'restaurant-os/bite-deploy-version.json'
                        status, _, data = fetch(key)
                        if status == 200 and data == original[key]:
                            break
                    except OSError:
                        pass
                    time.sleep(.3)
                else:
                    raise RuntimeError('Wrong or unavailable local build')

                def verify(key):
                    # Exercise query-bearing requests on the old URL, never follow an HTTP redirect.
                    code, h, body = fetch(key + '?v=' + key[len(BASE):len(BASE)+12])
                    require(code == 200 and not h.get('Location') and body == original[key],
                            f'Path {key} served status {code} or wrong content')
                    mime = h.get_content_type()
                    require(mime in MIME[key.rsplit('.', 1)[1]], f'{key} got {mime}')
                    cache = ','.join(h.get_all('Cache-Control', [])).lower()
                    require('immutable' in cache and 'max-age=31536000' in cache and 'no-store' not in cache,
                            f'{key} got cache policy {cache}')
                    require(h.get('Referrer-Policy') == 'no-referrer'
                            and h.get('X-Content-Type-Options') == 'nosniff'
                            and 'noindex' in h.get('X-Robots-Tag', ''), 'Wrong response policy on ' + key)

                # Cover every new rule plus each distinct revision of the decision module.
                admin = {k for k in original if k.startswith(BASE) and k.endswith('/super-admin-workspace.js')}
                keys = sorted(set(redirects) | admin)
                with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
                    list(pool.map(verify, keys))
                require(fetch(BASE + '0' * 40 + '/assets/super-admin-workspace.js')[0] == 404,
                        'Unrecognized revision must not fall through')
                return len(keys)
            except Exception:
                log.flush()
                print((work/'wrangler.log').read_text(errors='replace')[:1700])
                raise
            finally:
                if proc.poll() is None:
                    os.killpg(proc.pid, signal.SIGTERM)
                    try:
                        proc.wait(timeout=8)
                    except subprocess.TimeoutExpired:
                        os.killpg(proc.pid, signal.SIGKILL)
                        proc.wait()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('source', type=Path)
    p.add_argument('out', type=Path)
    p.add_argument('--wrangler', help='Optional path to the pinned local Wrangler executable')
    args = p.parse_args()
    args.out.mkdir(parents=True, exist_ok=False)
    result = {'release_authorized': False, 'accepted_fallback': False, 'remote_deployment': False,
              'input_sha256': LOCK, 'packages': {}}
    first = None
    for role in LOCK:
        original = read_tree(args.source, role)
        tree, redirects = compact(original)
        immutable = {k: v for k, v in tree.items() if k.startswith(BASE) or k in ('_headers','_redirects')}
        if first is None:
            first = immutable
        else:
            require(first == immutable, 'Routing or versioned bytes differ across rollback')
        report = {'physical_files': len(tree), 'rewrites': len(redirects),
                  'rules_sha256': sha(tree['_redirects']), 'local_verified_paths': None}
        if args.wrangler:
            report['local_verified_paths'] = verify_runtime(args.wrangler, tree, original, redirects)
        report['sha256'] = write_tree(args.out / (role + '-dashboard-REVIEW-ONLY.zip'), tree)
        result['packages'][role] = report
        print('H01_PAGES_DASHBOARD', role, json.dumps(report, sort_keys=True), flush=True)
    (args.out/'dashboard-pair.json').write_text(json.dumps(result, sort_keys=True, indent=2) + '\n')


if __name__ == '__main__':
    main()
