"""Supplement the pinned Edge pair with the three additional Pages handlers.
Source review only. Prior sources are not an approved downgrade for a live Pages site.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from bite_edge_release_pair import (
    BEFORE, CANDIDATE, LOCAL_ADAPTERS, OBSERVED, PRIOR, render, require, seal
)

SOURCE = "e929983f04cbd4df1de812942ebc65dc0230f039"
OBSERVATIONS = {
    **OBSERVED,
    "bite-assets": (10, True),
    "bite-auto-refund": (11, False),
    "bite-cashfree-operations": (11, True),
}
ORIGINAL = {
    "bite-assets/index.ts": "b1573ede4686b80d9f755c72c075a5e9fe3a61cf",
    "bite-auto-refund/index.ts": "deea23a5efb3b6145fa4a95604f550fcd834ea28",
    "bite-auto-refund/checkout-observation.mjs": "ebc5a9c466a4ce0cb362cb2f79fa6e6d22513aa2",
    "bite-cashfree-operations/index.ts": "8c0445c17afa3cd627ce132e7337a79cdef57891",
    "bite-cashfree-operations/split-evidence.mjs": "f3140d7f6ebdfa5f3752256d958387d0f3a8ea6c",
    "bite-cashfree-operations/vendor-bank-match.mjs": "4e058004e228002a1dcb724893a2df892e95c423",
    "bite-cashfree-operations/vendor-settlement-recon.mjs": "5c6d1dd5623cf27a69b0b30f195657e3d3095ea9",
}
REVISED = {
    **ORIGINAL,
    "bite-assets/index.ts": "1eba9b249f3111c19d38c0773994e32052b24b74",
    "bite-auto-refund/index.ts": "1f3b381d581e73a7ab3b9d5760efcfa73c8eaee5",
    "bite-cashfree-operations/index.ts": "a9836beab14dadaac8a5f5e75e4027b0de883e32",
}


def oid(tree, name):
    return subprocess.check_output(['git', '-C', str(tree), 'rev-parse', name], text=True).strip()


def collect(role, revision, tree, output):
    before = role == 'prior'
    pins = {**PRIOR, **ORIGINAL} if before else {**CANDIDATE, **REVISED}
    require(len(pins) == (25 if before else 26), 'Incorrect module inventory')
    require(oid(tree, 'HEAD') == revision, 'Incorrect source checkout')
    for name, expected in pins.items():
        path = ('_shared/paid-subscription-cashfree.mjs' if before
                and name.endswith('/paid-subscription-cashfree.mjs') else name)
        path = 'supabase/functions/' + path
        require(oid(tree, 'HEAD:' + path) == expected, 'Unexpected source for ' + path)
        if not before:
            require(oid('.', 'HEAD:' + path) == expected, 'Source drift in review branch')
    files = render(pins, before, OBSERVATIONS)
    digest = seal(output, role, revision, files, pins, OBSERVATIONS)
    with ZipFile(output / ('edge-' + role + '-source.zip')) as z:
        manifest = json.loads(z.read('manifest.json'))
        require(manifest['source_revision'] == revision and not manifest['release_authorized']
                and not manifest['rollback_accepted'], 'Release gate drift')
        require(manifest['local_adapter_rewrites'] == (sorted(LOCAL_ADAPTERS) if before else []),
                'Unexpected adapter rewrites')
        require(manifest['preserve_verify_jwt'] == {k: v[1] for k, v in OBSERVATIONS.items()},
                'JWT profile mismatch')
        for name, checksum in manifest['sha256'].items():
            require(sha256(z.read(name)).hexdigest() == checksum, 'Bad module digest')
    return digest


def export_pair(prior, candidate, destination):
    require(len(OBSERVATIONS) == 15, 'Unexpected release scope')
    require(not destination.exists() and not destination.is_symlink(), 'Choose a new directory')
    with TemporaryDirectory(dir=destination.parent) as directory:
        stage = Path(directory) / 'review'
        stage.mkdir()
        hashes = [collect('prior', BEFORE, prior, stage),
                  collect('candidate', SOURCE, candidate, stage)]
        (stage / 'SHA256SUMS').write_text('\n'.join(hashes)+'\n', encoding='ascii')
        stage.rename(destination)
    print('PAGES_EDGE_PAIR_VERIFIED functions=15 prior=25 candidate=26 release_authorized=false')
    print(*hashes, sep='\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('prior', 'candidate', 'destination'):
        parser.add_argument(arg, type=Path)
    export_pair(**vars(parser.parse_args()))
