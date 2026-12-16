#!/usr/bin/env python3
"""Export the 12 production Edge source sets offline from a full Git clone.

Run python3 scripts/bite_edge_release_pair.py NEW_DIRECTORY. Requires the Git
objects of the two pinned revisions. No project connection, config or keys.
The earlier sources are for recovery review, not an approved post-cutover
downgrade. Recheck live drift, database compatibility, flags, caller versions,
and provider callbacks before considering any restoration.
"""
import argparse
from hashlib import sha1, sha256
import json
from pathlib import Path
import posixpath
import re
import subprocess
from tempfile import TemporaryDirectory
import zipfile

BEFORE = "b42dd2332d7aa6da32dbb072b005f4d3d135a69c"
AFTER = "5aee76fde8a67c40cd45c6c30311d4ae5bb15650"

# Authenticated readback on 2026-12-12. Version and verify_jwt are independent.
OBSERVED = {
    "bite-live-cancel-checkout": (9, True),
    "bite-live-create-session": (19, True),
    "bite-live-verify-checkout": (13, True),
    "bite-order-maintenance": (6, False),
    "bite-owner-feedback": (8, False),
    "bite-owner-push-health": (5, True),
    "bite-owner-push-register": (7, True),
    "bite-owner-push-test": (7, True),
    "bite-paid-subscription-checkout": (5, True),
    "bite-paid-subscription-verify": (5, True),
    "cashfree-webhook": (14, False),
    "create-restaurant-owner-login": (17, True),
}
# Each path below is the deployed module path within its function. The shared
# payment adapter was bundled locally in both deployed subscription functions.
PRIOR = {
    "bite-live-cancel-checkout/index.ts": "ca9ce16018ef29a4b5dce1a4ab1281e90fc1afd5",
    "bite-live-create-session/index.ts": "e37cfae58aec622af7afa63643729c67170e1d9c",
    "bite-live-verify-checkout/index.ts": "61b212b2e5682a92f1e10294b1da625a6b15b575",
    "bite-order-maintenance/index.ts": "0e7c4ba97dd3421eb5294c82cd862c2309fbacfc",
    "bite-owner-feedback/index.ts": "976ad230d115cf4adefab2d006d48793254a3efe",
    "bite-owner-push-health/index.ts": "281089b54625c01a9565215d604faaed59a95a73",
    "bite-owner-push-health/summary.mjs": "71ee6478a487550de4fcc09682ea8344fb15bb44",
    "bite-owner-push-register/index.ts": "30b38686ebff357edc28ac627e79f6ca6697d24d",
    "bite-owner-push-test/index.ts": "8826986f1f06b15dcb324def6380a298df9b1db8",
    "bite-paid-subscription-checkout/handler.mjs": "6a96d919d2b73105973351727723643c2be01c07",
    "bite-paid-subscription-checkout/index.ts": "3a67addd57ead7251dcd36a966df4130c83308d3",
    "bite-paid-subscription-checkout/paid-subscription-cashfree.mjs": "85190596b4f023841a49561b7f848795bdb8458d",
    "bite-paid-subscription-verify/handler.mjs": "570f10bfa5807a2f1da3cc7d18dccdf8aefe62c3",
    "bite-paid-subscription-verify/index.ts": "d1a0ab0d86add152a0ea615dde31d1107d4a004c",
    "bite-paid-subscription-verify/paid-subscription-cashfree.mjs": "85190596b4f023841a49561b7f848795bdb8458d",
    "cashfree-webhook/index.ts": "7a3b03ce2c167647e7a2514304fa8356ec4faf46",
    "cashfree-webhook/refund-event-sync.mjs": "3fdecf304899ba4837d8940fd25eed6da230a4ae",
    "create-restaurant-owner-login/index.ts": "396f520ec2da98119bf47a52ab7d3f79dca0470f"
}
# Preserve the reviewed git layout for the forward release. Sandbox excluded.
CANDIDATE = {
    "_shared/bite-web-origin.mjs": "111f7fbd837c5f11c1b6876138e3c19edb56ba9e",
    "_shared/live-checkout-durable.mjs": "96d8b56b82560b7b24bfb8dce3b378389d307f39",
    "_shared/paid-subscription-cashfree.mjs": "85190596b4f023841a49561b7f848795bdb8458d",
    "bite-live-cancel-checkout/index.ts": "47334114dabb94afed207250e8708d47156c8e1d",
    "bite-live-create-session/index.ts": "0144cdaead8bd9214676364bcd5e62df6f17bda6",
    "bite-live-verify-checkout/index.ts": "d03121e5fcc52427f5ce1411fbe5d89d4bd70ed7",
    "bite-order-maintenance/index.ts": "5d06e3bcbc821968f8ad471514613d724a30bb8b",
    "bite-owner-feedback/index.ts": "6be4c395525f62d364ed7f68a33347ea1387f291",
    "bite-owner-push-health/index.ts": "06ced575cdb6f979c3fd11c73e698d0c8a3296f2",
    "bite-owner-push-health/summary.mjs": "71ee6478a487550de4fcc09682ea8344fb15bb44",
    "bite-owner-push-register/index.ts": "b8844840d7a66e4adba919055908e57f93f92d55",
    "bite-owner-push-test/index.ts": "d106d2c381e915582155b66a7346141ab5f78a59",
    "bite-paid-subscription-checkout/handler.mjs": "253749e8dbb40829265c3aaa624d8e18056be99e",
    "bite-paid-subscription-checkout/index.ts": "3a67addd57ead7251dcd36a966df4130c83308d3",
    "bite-paid-subscription-verify/handler.mjs": "187ea6239582a33c1cf2d16051b8b479c26063d6",
    "bite-paid-subscription-verify/index.ts": "d1a0ab0d86add152a0ea615dde31d1107d4a004c",
    "cashfree-webhook/index.ts": "1fd081166589b1dac8ea535e125c6eac6c718f78",
    "cashfree-webhook/refund-event-sync.mjs": "5f7c5dfee7979ef2ae544ea48ce343e315326479",
    "create-restaurant-owner-login/index.ts": "90665cd066faa6791f8bea8547e8aceab087964f"
}
LOCAL_ADAPTERS = {
    "bite-paid-subscription-checkout/index.ts",
    "bite-paid-subscription-verify/index.ts",
}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def git_blob(oid):
    raw = subprocess.check_output(["git", "cat-file", "blob", oid])
    header = f"blob {len(raw)}\0".encode()
    require(sha1(header + raw).hexdigest() == oid, "Unexpected Git object " + oid)
    return raw


def render(pins, prior, observed=OBSERVED):
    files = {}
    for name, oid in pins.items():
        raw = git_blob(oid)
        if prior and name in LOCAL_ADAPTERS:
            alias = b"../_shared/paid-subscription-cashfree.mjs"
            require(raw.count(alias) == 1, "Unexpected adapter import in " + name)
            raw = raw.replace(alias, b"./paid-subscription-cashfree.mjs")
        files[name] = raw
    roots = {p for p in files if p.endswith("/index.ts")}
    require(roots == {s + "/index.ts" for s in observed}, "Incorrect entrypoints")
    require(all("sandbox" not in p for p in files), "Unexpected sandbox source")
    # Check reachability of the pinned local files only. This is not a runtime
    # check of remote packages, import maps, hosted auth or Edge secrets.
    seen = set()
    pending = list(roots)
    while pending:
        name = pending.pop()
        if name in seen:
            continue
        seen.add(name)
        imports = re.findall(r"""(?:from\s+|import\s*)["'](\.[^"']+)["']""",
                             files[name].decode("utf-8"))
        for spec in imports:
            target = posixpath.normpath(posixpath.join(posixpath.dirname(name), spec))
            require(target in files, "Missing module " + target)
            pending.append(target)
    require(seen == set(files), "Unreferenced source")
    return files


def seal(dest, label, revision, files, pins, observed=OBSERVED):
    entries = {"supabase/functions/" + name: data for name, data in files.items()}
    manifest = {
        "source_revision": revision, "profile": label,
        "release_authorized": False, "rollback_accepted": False,
        "contains_secrets_or_runtime_config": False,
        "observed_prior_versions": {k: v for k, (v, _) in observed.items()},
        "preserve_verify_jwt": {k: j for k, (_, j) in observed.items()},
        "git_input_blobs": pins,
        "local_adapter_rewrites": sorted(LOCAL_ADAPTERS) if label == "prior" else [],
        "sha256": {p: sha256(data).hexdigest() for p, data in entries.items()},
    }
    entries["manifest.json"] = (json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode()
    archive = dest / ("edge-" + label + "-source.zip")
    with zipfile.ZipFile(archive, "x") as z:
        for name, data in sorted(entries.items()):
            info = zipfile.ZipInfo(name, date_time=(2026, 12, 12, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, data)
    with zipfile.ZipFile(archive) as z:
        require(z.namelist() == sorted(entries) and z.testzip() is None, "Archive error")
        for path, data in entries.items():
            require(z.read(path) == data, "Archive content mismatch " + path)
    return sha256(archive.read_bytes()).hexdigest() + "  " + archive.name


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    out = parser.parse_args().destination.absolute()
    require(not out.exists() and not out.is_symlink(), "Use a new directory")
    before, after = render(PRIOR, True), render(CANDIDATE, False)
    require(len(OBSERVED) == 12 and len(before) == 18 and len(after) == 19,
            "Unexpected production release scope")
    with TemporaryDirectory(dir=out.parent) as stage:
        pair = Path(stage) / "pair"
        pair.mkdir()
        digests = [seal(pair, "prior", BEFORE, before, PRIOR),
                   seal(pair, "candidate", AFTER, after, CANDIDATE)]
        (pair / "SHA256SUMS").write_text("\n".join(digests) + "\n", encoding="ascii")
        pair.rename(out)
    print(*digests, sep="\n")
    print("Edge source only. No deployment or rollback acceptance.")


if __name__ == "__main__":
    main()
