"""Opt-in staging-only action overlay. Never publish as a production release."""
import argparse
import json
from pathlib import Path
import sys
from partner_staging_site import build, ENTRY, MANIFEST, sha, require, write_tree

BASE_MANIFEST = '0b2d8187c54428d64926c8cab3e3111329730cc714a742ef134ace3ac02cf1a4'
BASE_ENTRY = 'f454936847c08a25b1c5887bf44a47836ec89b15435188a426567d642e1614f3'
PATCHED_MANIFEST = 'f6e1b3585cdca10ec02c22d9a3c61ce5da0d39a0083257deb7988e188de9b35f'

def patch_entry(entry):
    start = b'const ownerOrderActionsPending=new Set();'
    end = b'function paymentSummaryFor(orderId)'
    require(entry.count(start) == entry.count(end) == 1, 'Action anchors changed')
    a, b = entry.index(start), entry.index(end)
    old = entry[a:b]
    require(a < b and b'async function acceptAndStartOrder(id)' in old and
            b'async function advanceOrder(id,next)' in old and
            old.count(b"sb.from('orders').update(") == 2, 'Unexpected action source')
    replacement = Path(__file__).with_suffix('.js').read_bytes() + b'\n'
    require(b"sb.rpc('bite_owner_notification_order_action'" in replacement and
            b'.update(' not in replacement, 'Unsafe action adapter')
    native = b'async function handlePendingNativeOwnerAction(){'
    require(entry.count(native) == 1, 'Native action changed')
    out = entry[:a] + replacement + entry[b:]
    edits = [
        (b'const next=canManage?BiteOwnerOrders.nextStep(o):null;',
         b"const next=canManage&&o.status==='Received'?BiteOwnerOrders.nextStep(o):null;"),
        (b'const secondaryActions=canManage?(',
         b"const secondaryActions=canManage&&o.status==='Received'?("),
    ]
    for before, after in edits:
        require(out.count(before) == 1, 'Order UI anchor changed')
        out = out.replace(before, after, 1)
    line, = [x for x in out.splitlines() if b"next.key==='accept_and_prepare'?" in x]
    require(line.count(b"'+next.label+'") == 1, 'Accept label changed')
    out = out.replace(line, line.replace(b"'+next.label+'", b'Accept order (test)'), 1)
    require(out[out.index(native):].split(b'let ownerApprovalOpenBusy=', 1)[0] ==
            entry[entry.index(native):].split(b'let ownerApprovalOpenBusy=', 1)[0], 'Native action changed')
    return out

def overlay(files):
    require(len(files) == 484 and sha(files[MANIFEST]) == BASE_MANIFEST and
            sha(files[ENTRY]) == BASE_ENTRY, 'Original staging package mismatch')
    before = files.copy()
    manifest = json.loads(files[MANIFEST])
    require(manifest['synthetic_only'] is True and manifest['production_access'] is False and
            manifest['release_authorized'] is False and manifest['entry_sha256'] == sha(files[ENTRY]),
            'Not an approved staging input')
    files[ENTRY] = patch_entry(files[ENTRY])
    manifest['entry_sha256'] = sha(files[ENTRY])
    manifest['staging_order_action_overlay'] = 1
    files[MANIFEST] = (json.dumps(manifest, sort_keys=True, separators=(',', ':')) + '\n').encode()
    require(sha(files[MANIFEST]) == PATCHED_MANIFEST and set(files) == set(before) and
            {k for k in files if files[k] != before[k]} == {ENTRY, MANIFEST}, 'Overlay parity failed')
    return files

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('pair', type=Path)
    p.add_argument('output', type=Path)
    args = p.parse_args()
    values = sys.stdin.buffer.read(513).splitlines()
    require(len(values) == 2, 'Expected two public staging inputs')
    files = overlay(build(args.pair, *values))
    print('STAGING_ONLY', 'manifest', sha(files[MANIFEST]), 'archive', write_tree(args.output, files))

if __name__ == '__main__':
    main()
