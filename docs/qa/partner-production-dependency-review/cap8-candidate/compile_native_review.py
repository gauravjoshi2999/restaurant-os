#!/usr/bin/env python3
"""Review-only Java compilation. No APK, Firebase config, credentials or deployment.

Run in a disposable Cloud Shell with the previously installed temporary SDK.
No production or staging application content is used. This verifies Java/API
compatibility only, not full application packaging or runtime acceptance.
"""
import ast
import hashlib
import json
import os
import pathlib
import platform
import re
import subprocess
import sys
import tempfile
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler

P = pathlib.Path
BASE = "https://raw.githubusercontent.com/gauravjoshi2999/restaurant-os/"
CANDIDATE = "a4d8f8f51ee8b4297f2dfdcfebe8abe4e7138d9b/docs/qa/partner-production-dependency-review/cap8-candidate/"
NATIVE = "6cae765ff8ef183e1263e46d2655041abc55f1db/android-app/patch_bite_native.py"
FCM = "7f2b0200d47192dd5206231205140f94c9aae516/android-app/patch_bite_fcm.py"
NODE = "node-v22.24.0-linux-x64"
NODE_SHA = "d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2"
WRAPPER_SHA = "7d3a4ac4de1c32b59bc6a4eb8ecb8e612ccd0cf1ae1e99f66902da64df296172"
GRADLE_SHA = "ed1a8d686605fd7c23bdf62c7fc7add1c5b23b2bbc3721e661934ef4a4911d7c"

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def get(url, dest, expected, *, blob=False, limit=1024*1024):
    opener = build_opener(ProxyHandler({}), NoRedirect())
    with opener.open(Request(url, headers={"User-Agent":"BITE-native-review/1"}), timeout=90) as response:
        with dest.open("xb") as out:
            size = 0
            while True:
                data = response.read(256*1024)
                if not data:
                    break
                size += len(data)
                if size > limit:
                    raise RuntimeError("Download exceeded expected size bound")
                out.write(data)
    raw = dest.read_bytes()
    actual = (hashlib.sha1(("blob %d\0" % len(raw)).encode()+raw).hexdigest()
              if blob else hashlib.sha256(raw).hexdigest())
    if actual != expected:
        raise RuntimeError("Pinned download mismatch: "+dest.name)

def main():
    if len(sys.argv) != 2 or platform.machine() != "x86_64":
        raise SystemExit("Use x86_64 Cloud Shell and pass temporary SDK path")
    sdk = P(sys.argv[1]).resolve(strict=True)
    if not str(sdk).startswith("/tmp/bite-sdk.") or not (sdk/"platforms/android-36/android.jar").is_file():
        raise SystemExit("Temporary reviewed Android SDK 36 required")
    work = P(tempfile.mkdtemp(prefix="bite-native-review.", dir="/tmp"))
    app = work/"app"
    home = work/"home"
    app.mkdir()
    home.mkdir()
    (app/"www").mkdir()
    (app/"www/index.html").write_text("<!doctype html><title>Compile-only review</title>")
    get(BASE+CANDIDATE+"package.json", app/"package.json",
        "41736f6ed9acdd1674406a38b7466748e63c21cc2c0b862f1859d24c83d3114e")
    get(BASE+CANDIDATE+"package-lock.json", app/"package-lock.json",
        "27c8832a0ad69fbcaeea88ed308c06c1b062d9c1842a0acfe472a41a2e1b57b4")
    get(BASE+NATIVE, app/"patch_bite_native.py",
        "a04bba839cfa1ebc0f0d1eef7c3eba673c8a63c2", blob=True)
    get(BASE+FCM, app/"patch_bite_fcm.py",
        "8f5cf70145bf5d547b2602dffe4a3e108ddce15b", blob=True)
    get("https://nodejs.org/dist/v22.24.0/"+NODE+".tar.xz", work/"node.tar.xz",
        NODE_SHA, limit=80*1024*1024)
    # No inherited credential environment or original home configuration.
    # This is process-environment isolation, not a hardened OS sandbox.
    env = {"PATH":str(work/NODE/"bin")+":/usr/bin:/bin", "HOME":str(home),
           "TMPDIR":str(work/"tmp"), "LANG":"C.UTF-8",
           "ANDROID_HOME":str(sdk), "ANDROID_SDK_ROOT":str(sdk),
           "ANDROID_USER_HOME":str(work/"android-prefs"),
           "GRADLE_USER_HOME":str(work/"gradle"),
           "NPM_CONFIG_USERCONFIG":str(work/"empty.npmrc"),
           "NPM_CONFIG_GLOBALCONFIG":str(work/"empty-global.npmrc"),
           "NPM_CONFIG_REGISTRY":"https://registry.npmjs.org/",
           "NPM_CONFIG_IGNORE_SCRIPTS":"true", "NPM_CONFIG_AUDIT":"false",
           "NPM_CONFIG_FUND":"false", "CI":"true"}
    (work/"tmp").mkdir()
    (work/"android-prefs").mkdir()
    (work/"empty.npmrc").touch()
    (work/"empty-global.npmrc").touch()
    def run(args, cwd=app):
        subprocess.run(args, cwd=cwd, env=env, check=True)
    run(["/bin/tar","-xJf",str(work/"node.tar.xz"),"-C",str(work)])
    run(["node","--version"])
    run(["npm","--version"])
    run(["java","-version"])
    (app/"capacitor.config.json").write_text(json.dumps({
        "appId":"in.bite.partner", "appName":"BITE Compile Review",
        "webDir":"www", "android":{"allowMixedContent":False}
    }))
    run(["npm","ci","--ignore-scripts","--no-audit","--no-fund"])
    if hashlib.sha256((app/"package-lock.json").read_bytes()).hexdigest() != "27c8832a0ad69fbcaeea88ed308c06c1b062d9c1842a0acfe472a41a2e1b57b4":
        raise RuntimeError("Lock mutated")
    run(["node_modules/.bin/cap","add","android"])
    run(["node_modules/.bin/cap","sync","android"])
    run(["/usr/bin/python3","-I","patch_bite_native.py"])
    # The exact FCM patch intentionally requires real Firebase config to
    # execute. Extract its literal Java source instead. No fake sender ID,
    # fake configuration, FCM initialization or production Google Services.
    tree = ast.parse((app/"patch_bite_fcm.py").read_text())
    literals = {}
    for item in tree.body:
        if isinstance(item, ast.Assign) and len(item.targets)==1 and isinstance(item.targets[0], ast.Name):
            name = item.targets[0].id
            if name in {"plugin","service_code","channel_statement","service_xml"}:
                literals[name] = ast.literal_eval(item.value)
    if set(literals) != {"plugin","service_code","channel_statement","service_xml"}:
        raise RuntimeError("Exact native literals missing")
    android = app/"android"
    activities = list((android/"app/src/main/java").rglob("MainActivity.java"))
    if len(activities)!=1:
        raise RuntimeError("Unexpected Activity layout")
    activity = activities[0]
    main_java = activity.read_text()
    marker = "registerPlugin(BiteOrderAlertsPlugin.class);"
    super_marker = "super.onCreate(savedInstanceState);"
    if ("package in.bite.partner;" not in main_java or main_java.count(marker)!=1
            or main_java.count(super_marker)!=1 or "void onNewIntent(" in main_java):
        raise RuntimeError("Unexpected MainActivity patch anchors")
    main_java = main_java.replace(marker, marker+"\n    registerPlugin(BiteOwnerPushPlugin.class);",1)
    main_java = main_java.replace(super_marker,super_marker+"\n"+literals["channel_statement"],1)
    end = main_java.rfind("}")
    if end<0:
        raise RuntimeError("Missing Activity closing brace")
    main_java = main_java[:end]+"""
  @Override
  protected void onNewIntent(android.content.Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
  }
"""+main_java[end:]
    activity.write_text(main_java)
    for key,name in (("plugin","BiteOwnerPushPlugin"),("service_code","BiteFirebaseMessagingService")):
        (activity.parent/(name+".java")).write_text(literals[key].replace("PACKAGE","in.bite.partner",1))
    manifest = android/"app/src/main/AndroidManifest.xml"
    xml = manifest.read_text()
    if xml.count("</application>")!=1 or "BiteFirebaseMessagingService" in xml:
        raise RuntimeError("Unexpected manifest anchors")
    manifest.write_text(xml.replace("</application>",literals["service_xml"]+"    </application>",1))
    build = android/"app/build.gradle"
    gradle = build.read_text()
    dep = gradle.find("dependencies {")
    if dep<0 or "firebase-messaging" in gradle:
        raise RuntimeError("Unexpected Gradle dependencies")
    pos = dep+len("dependencies {")
    build.write_text(gradle[:pos]+"\n    implementation platform('com.google.firebase:firebase-bom:35.1.0')\n    implementation 'com.google.firebase:firebase-messaging'\n"+gradle[pos:])
    if (android/"app/google-services.json").exists():
        raise RuntimeError("Unexpected Firebase configuration")
    root = (android/"build.gradle").read_text()
    variables = (android/"variables.gradle").read_text()
    if "com.android.tools.build:gradle:8.13.0" not in root or any(
        not re.search(name+r"\s*=\s*"+v+r"\b",variables)
        for name,v in (("minSdkVersion","24"),("compileSdkVersion","36"),("targetSdkVersion","36"))):
        raise RuntimeError("Unexpected generated AGP/SDK versions")
    wrapper_dir = android/"gradle/wrapper"
    if hashlib.sha256((wrapper_dir/"gradle-wrapper.jar").read_bytes()).hexdigest()!=WRAPPER_SHA:
        raise RuntimeError("Unexpected wrapper jar digest")
    props = wrapper_dir/"gradle-wrapper.properties"
    prop = props.read_text()
    if "gradle-8.14.3-all.zip" not in prop or "distributionSha256Sum" in prop:
        raise RuntimeError("Unexpected wrapper distribution")
    props.write_text(prop.rstrip()+"\ndistributionSha256Sum="+GRADLE_SHA+"\n")
    print("BITE_COMPILE_REVIEW_PREPARED; NO_FIREBASE_CONFIG; NO_REMOTE_WEB_ORIGIN", flush=True)
    run(["/bin/bash","./gradlew","--no-daemon","--max-workers=2",
         ":app:compileReleaseJavaWithJavac"],android)
    for cls in ("BiteOrderAlertsPlugin","BiteOwnerPushPlugin","BiteFirebaseMessagingService","MainActivity"):
        if not list((android/"app/build").rglob(cls+".class")):
            raise RuntimeError("Expected compiled class missing: "+cls)
    if list((android/"app/build").rglob("*.apk")):
        raise RuntimeError("Unexpected APK created")
    print("BITE_CAP8_NATIVE_JAVA_COMPILE_PASS")
    print("NO_APK; NO_SIGNING; NO_FIREBASE_RUNTIME; NO_PRODUCTION_ACCESS")
    print("TEMP_REVIEW_DIR",work)

if __name__=="__main__":
    try:
        main()
    except Exception as exc:
        print("BITE_CAP8_NATIVE_JAVA_COMPILE_BLOCKED:",type(exc).__name__,str(exc),file=sys.stderr)
        sys.exit(1)
