#!/usr/bin/env python3
"""Actual Google Services resource-link prerequisite, no APK or signing.

Reuse only the existing trusted, successful Cap8 compile-review workspace.
No rebuild of its Java classes, no package install, no provider request.
Use the owner's original Android google-services.json, NOT a service account.
This is not a final APK/resource or hosted-release acceptance.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

P = Path
PIN = {
    "project_id": "824b55030ac43913d25c9e5069cac7bdaa283363aa58ec2de8b56c991dad63f5",
    "gcm_defaultSenderId": "c09939032017c5083914d023cd643251c38e592a99ce9faa6e72b9a2d485d07f",
    "google_app_id": "4114a7c6b8e07a276744b1be55260135e123a57f70dcb502781558a1d801a686",
}
APP = "in.bite.partner"
LOCK = "27c8832a0ad69fbcaeea88ed308c06c1b062d9c1842a0acfe472a41a2e1b57b4"
PKG = "41736f6ed9acdd1674406a38b7466748e63c21cc2c0b862f1859d24c83d3114e"
NODE = "node-v22.24.0-linux-x64"
WRAPPER = "7d3a4ac4de1c32b59bc6a4eb8ecb8e612ccd0cf1ae1e99f66902da64df296172"

def stop(msg):
    print(msg)
    raise SystemExit(1)

def sha(b):
    return hashlib.sha256(b).hexdigest()

def blob(p):
    b = p.read_bytes()
    return hashlib.sha1(("blob %d\0" % len(b)).encode() + b).hexdigest()

def candidate(w):
    a = w/"app"
    b = a/"android/app/build"
    try:
        return (
            not w.is_symlink() and w.stat().st_uid == os.getuid()
            and sha((a/"package-lock.json").read_bytes()) == LOCK
            and sha((a/"package.json").read_bytes()) == PKG
            and blob(a/"patch_bite_native.py") == "a04bba839cfa1ebc0f0d1eef7c3eba673c8a63c2"
            and blob(a/"patch_bite_fcm.py") == "8f5cf70145bf5d547b2602dffe4a3e108ddce15b"
            and sha((a/"android/gradle/wrapper/gradle-wrapper.jar").read_bytes()) == WRAPPER
            and (w/NODE/"bin/node").is_file()
            and (w/"gradle").is_dir()
            and all(any(b.rglob(c+".class")) for c in (
                "MainActivity","BiteOrderAlertsPlugin","BiteOwnerPushPlugin","BiteFirebaseMessagingService"))
            and not (a/"android/app/google-services.json").exists()
        )
    except (OSError, ValueError):
        return False

def main():
    if len(sys.argv) != 2:
        stop("USAGE: python3 SCRIPT ~/google-services.json")
    works = [w for w in P("/tmp").glob("bite-native-review.*") if candidate(w)]
    if len(works) != 1:
        stop("EXISTING_COMPILE_WORKSPACE_NOT_UNIQUELY_AVAILABLE; NO_REBUILD")
    w = works[0]
    sdks = [s for s in P("/tmp").glob("bite-sdk.*")
            if not s.is_symlink() and (s/"platforms/android-36/android.jar").is_file()]
    if len(sdks) != 1:
        stop("EXISTING_SDK_NOT_UNIQUELY_AVAILABLE; NO_INSTALL")
    sdk = sdks[0]
    tools = sorted(sdk.glob("build-tools/*/aapt2"))
    if not tools:
        stop("EXISTING_AAPT2_NOT_AVAILABLE; NO_INSTALL")
    p = P(sys.argv[1]).expanduser()
    if not p.is_file() or p.stat().st_size > 1024*1024:
        stop("ORIGINAL_ANDROID_CONFIG_REQUIRED")
    raw = p.read_bytes()
    try:
        d = json.loads(raw)
        if d.get("type") == "service_account" or "private_key" in d or "private_key_id" in d:
            stop("SERVICE_ACCOUNT_NOT_ALLOWED")
        clients = [c for c in d["client"]
                   if c["client_info"].get("android_client_info",{}).get("package_name")==APP]
        if len(clients) != 1:
            stop("ORIGINAL_ANDROID_CLIENT_REQUIRED")
        vals = {
            "project_id": d["project_info"]["project_id"],
            "gcm_defaultSenderId": str(d["project_info"]["project_number"]),
            "google_app_id": clients[0]["client_info"]["mobilesdk_app_id"],
        }
        if not all(isinstance(v,str) and sha(v.encode())==PIN[k] for k,v in vals.items()):
            stop("ANDROID_CLIENT_IDENTITY_MISMATCH")
    except (KeyError, TypeError, ValueError, AttributeError):
        stop("ORIGINAL_ANDROID_CONFIG_REQUIRED")
    with tempfile.TemporaryDirectory(prefix="bite-real-fcm-resources.",dir="/tmp") as name:
        t = P(name)
        app = t/"app"
        shutil.copytree(w/"app",app,symlinks=True)
        android = app/"android"
        for path in (android/"app/build",android/".gradle"):
            if path.exists():
                if path.is_symlink():
                    stop("UNSAFE_WORKSPACE_LAYOUT")
                shutil.rmtree(path)
        cfg = android/"app/google-services.json"
        with cfg.open("xb") as f:
            f.write(raw)
        cfg.chmod(0o600)
        for part in ("home","tmp","android-prefs"):
            (t/part).mkdir()
        env = {
            "PATH":str(w/NODE/"bin")+":/usr/bin:/bin",
            "HOME":str(t/"home"), "TMPDIR":str(t/"tmp"), "LANG":"C.UTF-8",
            "ANDROID_HOME":str(sdk), "ANDROID_SDK_ROOT":str(sdk),
            "ANDROID_USER_HOME":str(t/"android-prefs"),
            "GRADLE_USER_HOME":str(w/"gradle"),"CI":"true",
        }
        cmd = ["/bin/bash","./gradlew","--offline","--no-daemon","--no-build-cache",
               "--no-configuration-cache","--max-workers=2",
               ":app:processReleaseGoogleServices",":app:processReleaseResources"]
        # Do not expose raw output, client configuration, API keys or paths.
        res = subprocess.run(cmd,cwd=android,env=env,stdout=subprocess.PIPE,
                             stderr=subprocess.STDOUT,timeout=600)
        if res.returncode:
            stop("RESOURCE_LINK_NOT_COMPLETED; NO_APK_OR_SIGNING")
        output = android/"app/build"
        generated = list(output.glob("generated/res/google-services/release/**/values.xml"))
        if len(generated)!=1:
            stop("GENERATED_RESOURCE_OUTPUT_NOT_UNIQUE")
        strings = {e.attrib.get("name"):e.text for e in ET.parse(generated[0]).getroot().findall("string")}
        if any(strings.get(k)!=v for k,v in vals.items()):
            stop("GENERATED_RESOURCE_IDENTITY_MISMATCH")
        archives = list(output.glob("intermediates/processed_res/release/**/resources*.ap_"))
        if len(archives)!=1:
            stop("LINKED_RESOURCE_OUTPUT_NOT_UNIQUE")
        dump = subprocess.run([str(tools[-1]),"dump","resources",str(archives[0])],
                              env=env,capture_output=True,text=True,timeout=60)
        if dump.returncode:
            stop("LINKED_RESOURCE_READBACK_FAILED")
        blocks = re.split(r"(?m)^[ \t]*resource\s+0x[0-9a-fA-F]+\s+",dump.stdout)
        for k,v in vals.items():
            matched = [b for b in blocks[1:]
                       if re.fullmatch(r"(?:[\w.]+:)?string/"+re.escape(k)+r"\s*",b.splitlines()[0])]
            if len(matched)!=1 or json.dumps(v) not in matched[0]:
                stop("LINKED_RESOURCE_IDENTITY_NOT_VERIFIED")
        if list(output.rglob("*.apk")):
            stop("UNEXPECTED_APK_OUTPUT")
        print("BITE_REAL_GOOGLE_SERVICES_RESOURCES_PASS")
        print("NO_APK; NO_SIGNING; NO_FCM_SEND; NO_PRODUCTION_ACCESS")
        print("NOT_FINAL_RELEASE_ACCEPTANCE")
    print("PRIVATE_TEMP_COPY_REMOVED")

if __name__ == "__main__":
    try:
        main()
    except Exception:
        stop("RESOURCE_CHECK_INCOMPLETE; NO_RELEASE_AUTHORIZATION")
