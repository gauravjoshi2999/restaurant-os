"""Fail-closed Partner production signing guard; source review only.

This guard does NOT grant release clearance, configure secrets, sign, build or
publish an APK. A protected, independently approved production signing job
must call it only after G09, P141 and all applicable gates actually pass.
Never use staging credentials or a manually flipped review-only flag.
"""
import argparse
import hashlib
import json
import re
import subprocess
import urllib.request
import zipfile
from pathlib import Path

ORIGIN = "https://biteos.pages.dev"
APP_PATH = "/restaurant-os/"
APP_ID = "in.bite.partner"
WEB_SHA = "984bcbd0d9da54634c1602f9102077852279ef54"
WEB_INDEX_SHA256 = "8338cf6885547668e91381c051974feb20ab9dba0bfe11a232121132994a79ed"
ORIGINAL_CERT_SHA256 = "a1e9c24b1bf379fa264fcddfae77766fa1d5be9681c8f65a638aaa654b0f9b3b"
# Public archived-release identity digests; the actual configuration is never logged.
FIREBASE_PROJECT = "824b55030ac43913d25c9e5069cac7bdaa283363aa58ec2de8b56c991dad63f5"
FIREBASE_SENDER = "c09939032017c5083914d023cd643251c38e592a99ce9faa6e72b9a2d485d07f"
FIREBASE_APP = "4114a7c6b8e07a276744b1be55260135e123a57f70dcb502781558a1d801a686"
NATIVE_PATCH_BLOB = "a04bba839cfa1ebc0f0d1eef7c3eba673c8a63c2"
FCM_PATCH_BLOB = "8f5cf70145bf5d547b2602dffe4a3e108ddce15b"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def git_blob(path):
    raw = Path(path).read_bytes()
    return hashlib.sha1(b"blob " + str(len(raw)).encode("ascii") + b"\0" + raw).hexdigest()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch_exact(path, limit):
    url = ORIGIN + APP_PATH + path
    request = urllib.request.Request(url, headers={"Cache-Control": "no-cache"})
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=20) as response:
        require(response.status == 200 and response.geturl() == url, "Unexpected hosted response")
        raw = response.read(limit + 1)
        require(len(raw) <= limit, "Hosted response too large")
        return raw


def check_host():
    require(json.loads(fetch_exact("bite-deploy-version.json", 4096)) == {"sha": WEB_SHA},
            "Hosted application is not the exact reviewed candidate")
    require(digest(fetch_exact("index.html", 16 * 1024 * 1024)) == WEB_INDEX_SHA256,
            "Hosted Partner entry bytes differ from the reviewed candidate")


def check_firebase(path):
    config = json.loads(Path(path).read_bytes())
    require(isinstance(config, dict) and "private_key" not in config
            and config.get("type") != "service_account", "Use Android client configuration only")
    project = config["project_info"]
    matches = [client for client in config["client"]
               if client.get("client_info", {}).get("android_client_info", {}).get("package_name") == APP_ID]
    require(len(matches) == 1, "Exactly one original Partner Android client required")
    require(digest(project["project_id"].encode()) == FIREBASE_PROJECT
            and digest(str(project["project_number"]).encode()) == FIREBASE_SENDER
            and digest(matches[0]["client_info"]["mobilesdk_app_id"].encode()) == FIREBASE_APP,
            "Firebase client does not match the original signed Partner identity")


def check_pre(args):
    check_host()
    check_firebase(args.firebase_config)
    # DER from keytool -exportcert on the actual selected signing alias, never the private key.
    require(digest(Path(args.certificate_der).read_bytes()) == ORIGINAL_CERT_SHA256,
            "Original Partner signing certificate required")
    require(git_blob(args.native_patch) == NATIVE_PATCH_BLOB
            and git_blob(args.fcm_patch) == FCM_PATCH_BLOB,
            "Native source differs from the pinned reviewed Partner patches")
    # This is an exact-byte check, not approval of a user-supplied lock digest.
    require(re.fullmatch(r"[0-9a-f]{64}", args.reviewed_lock_sha256) is not None
            and Path(args.dependency_lock).name == "package-lock.json"
            and digest(Path(args.dependency_lock).read_bytes()) == args.reviewed_lock_sha256,
            "An independently reviewed, exact dependency lock is required")


def capture(args):
    result = subprocess.run(args, check=True, capture_output=True, text=True, timeout=60)
    return result.stdout


def check_post(args):
    check_host()
    report = capture([args.apksigner, "verify", "--verbose", "--print-certs", args.apk])
    certs = set(re.findall(r"certificate SHA-256 digest:\s*([0-9a-fA-F]{64})", report))
    require({cert.lower() for cert in certs} == {ORIGINAL_CERT_SHA256},
            "APK signature does not match the original Partner certificate")
    badging = capture([args.aapt, "dump", "badging", args.apk])
    match = re.search(r"^package: name='([^']+)' versionCode='(\d+)'", badging, re.M)
    require(match is not None and match.group(1) == APP_ID
            and int(match.group(2)) == args.version_code, "Wrong packaged Partner identity or version")
    with zipfile.ZipFile(args.apk) as archive:
        name = "assets/capacitor.config.json"
        require(archive.namelist().count(name) == 1, "Missing or duplicate packaged configuration")
        require(archive.getinfo(name).file_size <= 65536, "Packaged configuration too large")
        config = json.loads(archive.read(name))
    url = ORIGIN + APP_PATH + "?bite_app=partner&bite_version=" + str(args.version_code)
    require(config.get("appId") == APP_ID and config["server"]["url"] == url
            and config["server"].get("cleartext") is False
            and config.get("android", {}).get("allowMixedContent") is False,
            "Unsafe packaged production Partner destination or transport")
    # The final build must additionally verify compiled Firebase resources and
    # the server sender identity in the protected production environment.


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="mode", required=True)
    pre = sub.add_parser("pre")
    pre.add_argument("--firebase-config", required=True)
    pre.add_argument("--certificate-der", required=True)
    pre.add_argument("--native-patch", required=True)
    pre.add_argument("--fcm-patch", required=True)
    pre.add_argument("--dependency-lock", required=True)
    pre.add_argument("--reviewed-lock-sha256", required=True)
    post = sub.add_parser("post")
    post.add_argument("--apk", required=True)
    post.add_argument("--apksigner", required=True)
    post.add_argument("--aapt", required=True)
    post.add_argument("--version-code", type=int, required=True)
    args = parser.parse_args()
    try:
        if args.mode == "pre":
            check_pre(args)
        else:
            require(21 <= args.version_code <= 2100000000, "Explicit new Partner version required")
            check_post(args)
    except Exception:
        # Do not echo sensitive paths, configuration, subprocess output or provider details.
        raise SystemExit("PARTNER_PRODUCTION_GATE_BLOCKED")
    print("PARTNER_PRODUCTION_" + args.mode.upper() + "_CHECKS_MATCH")


if __name__ == "__main__":
    main()
