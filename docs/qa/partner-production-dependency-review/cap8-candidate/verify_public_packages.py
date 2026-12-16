#!/usr/bin/env python3
"""Read-only public package integrity and existing Android toolchain preflight.

Review only. No credentials, npm install, archive extraction, lifecycle scripts,
app build, Firebase, production access, signing or deployment.
Run in the existing free ephemeral Cloud Shell, not a recovery device.
"""
import base64
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

BASE = ("https://raw.githubusercontent.com/gauravjoshi2999/restaurant-os/"
        "a4d8f8f51ee8b4297f2dfdcfebe8abe4e7138d9b/"
        "docs/qa/partner-production-dependency-review/cap8-candidate/")
PINS = {
    "package.json": "41736f6ed9acdd1674406a38b7466748e63c21cc2c0b862f1859d24c83d3114e",
    "package-lock.json": "27c8832a0ad69fbcaeea88ed308c06c1b062d9c1842a0acfe472a41a2e1b57b4",
}
MAX_PACKAGE = 128 * 1024 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def get(url):
    # Do not use system proxy config or credentials; public HTTPS only.
    from urllib.request import ProxyHandler
    return build_opener(ProxyHandler({}), NoRedirect()).open(
        Request(url, headers={"User-Agent": "BITE-public-lock-integrity/1"}),
        timeout=45)


def load_exact(name):
    with get(BASE + name) as response:
        raw = response.read(1024 * 1024 + 1)
    if len(raw) > 1024 * 1024 or hashlib.sha256(raw).hexdigest() != PINS[name]:
        raise ValueError("Review file digest mismatch")
    return json.loads(raw)


def verify(entry):
    path, pkg = entry
    url = pkg["resolved"]
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or parsed.netloc != "registry.npmjs.org"
            or parsed.query or parsed.fragment or not parsed.path.endswith(".tgz")
            or pkg.get("link") or pkg.get("inBundle")):
        raise ValueError("Unexpected package reference")
    expected = pkg["integrity"]
    if not expected.startswith("sha512-"):
        raise ValueError("Unsupported integrity")
    digest = base64.b64decode(expected[7:], validate=True)
    if len(digest) != 64:
        raise ValueError("Invalid integrity length")
    # Stream only; do not store, unpack or execute tarballs.
    size = 0
    h = hashlib.sha512()
    with get(url) as response:
        while True:
            chunk = response.read(256 * 1024)
            if not chunk:
                break
            size += len(chunk)
            if size > MAX_PACKAGE:
                raise ValueError("Package size exceeds review bound")
            h.update(chunk)
    if size == 0 or h.digest() != digest:
        raise ValueError("Package byte integrity mismatch")
    return size


def tool_version(name, args):
    if not shutil.which(name):
        return "NOT_FOUND"
    try:
        p = subprocess.run([name, *args], check=True, capture_output=True,
                           text=True, timeout=15)
        return (p.stdout or p.stderr).splitlines()[0][:100]
    except Exception:
        return "UNAVAILABLE"


def main():
    manifest = load_exact("package.json")
    lock = load_exact("package-lock.json")
    pkgs = lock["packages"]
    if (lock["lockfileVersion"] != 3 or len(pkgs) != 93
            or manifest["dependencies"] != pkgs[""]["dependencies"]
            or manifest["devDependencies"] != pkgs[""]["devDependencies"]
            or any(pkgs["node_modules/@capacitor/" + name]["version"] != "8.7.1"
                   for name in ("core", "android", "cli"))):
        raise ValueError("Unexpected review graph")
    print("BITE_CANDIDATE_SHA256_2_OF_2_MATCH", flush=True)
    entries = [(k, v) for k, v in pkgs.items() if k]
    ok, total, failed = 0, 0, []
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        futures = {pool.submit(verify, x): x[0] for x in entries}
        for f in concurrent.futures.as_completed(futures):
            try:
                total += f.result()
                ok += 1
            except Exception:
                failed.append(futures[f])
            if (ok + len(failed)) % 20 == 0:
                print("Checked", ok + len(failed), "/", len(entries), flush=True)
    print("NPM_TARBALL_INTEGRITY", str(ok) + "/" + str(len(entries)))
    print("Verified_bytes", total)
    if failed:
        print("FAILED_PACKAGES", ", ".join(sorted(failed)))
    print("Node", tool_version("node", ["--version"]))
    print("npm", tool_version("npm", ["--version"]))
    print("Java", tool_version("java", ["-version"]))
    sdk = [os.environ.get("ANDROID_HOME"), os.environ.get("ANDROID_SDK_ROOT"),
           "/opt/android-sdk", "/opt/android", str(Path.home() / "Android/Sdk")]
    has_platform = any(x and (Path(x) / "platforms/android-36/android.jar").is_file()
                       for x in sdk)
    print("ANDROID_API_36_PRESENT", "YES" if has_platform else "NO")
    print("BITE_PACKAGE_INTEGRITY_" + ("PASS" if not failed else "BLOCKED"))
    print("NATIVE_COMPILE_NOT_RUN; NO_SIGNING; NO_PRODUCTION_ACCESS")
    return 1 if failed else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print("BITE_PREFLIGHT_BLOCKED", type(e).__name__, file=sys.stderr)
        sys.exit(1)
