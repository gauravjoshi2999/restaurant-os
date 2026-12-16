"""Use only digest-pinned review packages. No build, publish or network access."""
from hashlib import sha1, sha256
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from zipfile import ZipFile

from p141_pages_readback import archive, base, check, pair
from p141_stop_legacy_files import new as legacy_files


def install(folder, name, data, expected):
    oid = sha1(b'blob %d\0' % len(data) + data).hexdigest()
    check(oid == expected, 'Unexpected controller '+name)
    (folder/name).write_bytes(data)


def legacy():
    path = Path('legacy/candidate-legacy-stop-REVIEW-ONLY.zip')
    check(sha256(path.read_bytes()).hexdigest() ==
          'c7f2aebc3adde25500592cf6ec60e1e21603f91190c9b28ec5c4615be0bf7092',
          'Unrecognized legacy package')
    with TemporaryDirectory() as tmp, ZipFile(path) as z:
        for name, oid in legacy_files.items():
            check(z.read('index.html').count(name.encode()) == 1, 'Unreferenced controller')
            install(Path(tmp), Path(name).name, z.read(name), oid)
        subprocess.run(['node', 'scripts/p141_preparation_client_delta.cjs', '--legacy', tmp],
                       check=True, timeout=10)


def clients(folder):
    for role in pair:
        target, data = archive(Path('pair'), role)
        dest = folder/role
        dest.mkdir()
        install(dest, 'public-presence.js', data[urlsplit(target).path],
                'db488beb62a5fc3fa05c8f1a927992a0aa1589bb')
        with ZipFile(Path('pair')/(role+'-listing-REVIEW-ONLY.zip')) as z:
            src, = re.findall(r'<script src="\./([^"]+/owner-pro-settings\.js\?[^"]+)"',
                              data[base].decode())
            path = base + urlsplit(src).path
            routes = {line.split()[0]: line.split()[1] for line in
                      z.read('_redirects').decode().splitlines() if line.endswith(' 200')}
            install(dest, 'owner-pro-settings.js', z.read(routes.get(path, path)[1:]),
                    'cf45cb7c9e1aa632d3f77550437c99fe7d74a907')
        yield dest


if __name__ == '__main__':
    legacy()
