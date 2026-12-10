#!/usr/bin/env python3
"""Prepare offline debug QA package, never production or provider configuration."""
import ast
import json
import os
import re
import xml.etree.ElementTree as ET
from pathlib import Path

assert os.environ.get('GITHUB_ACTIONS')=='true'
root=Path(os.environ['GITHUB_WORKSPACE']).resolve()
scaffold=Path.cwd().resolve()
assert scaffold==root/'qa-scaffold/android-app'
cfg=json.loads((scaffold/'capacitor.config.json').read_text())
assert cfg['appId']=='in.bite.partner.qa' and 'server' not in cfg
parsed=ast.parse((root/'android-app/patch_bite_fcm.py').read_text())
templates={}
for node in parsed.body:
    if isinstance(node,ast.Assign):
        for target in node.targets:
            if isinstance(target,ast.Name) and target.id in ('plugin','channel_statement'):
                templates[target.id]=ast.literal_eval(node.value)
assert set(templates)=={'plugin','channel_statement'}
app=scaffold/'android/app'
java=list((app/'src/main/java').rglob('MainActivity.java'))
assert len(java)==1
activity=java[0]
main=activity.read_text()
marker='registerPlugin(BiteOrderAlertsPlugin.class);'
assert main.count(marker)==1
main=main.replace(marker,marker+'\n    registerPlugin(BiteOwnerPushPlugin.class);')
marker='super.onCreate(savedInstanceState);'
assert main.count(marker)==1
main=main.replace(marker,marker+'\n'+templates['channel_statement'])
activity.write_text(main)
(activity.parent/'BiteOwnerPushPlugin.java').write_text(templates['plugin'].replace('PACKAGE','in.bite.partner.qa',1))
gradle=app/'build.gradle'
s=gradle.read_text()
assert 'dependencies {' in s
gradle.write_text(s.replace('dependencies {',"dependencies {\n    implementation platform('com.google.firebase:firebase-bom:35.1.0')\n    implementation 'com.google.firebase:firebase-messaging'\n",1))
variables=scaffold/'android/variables.gradle'
s=variables.read_text()
m=re.search(r'(minSdkVersion\s*=\s*)(\d+)',s)
assert m
if int(m.group(2))<24:
    variables.write_text(s[:m.start(2)]+'24'+s[m.end(2):])
# Local WebView assets only. Remove internet even when transitive libraries
# request it; disable Firebase initialization. No messaging service registered.
manifest=app/'src/main/AndroidManifest.xml'
android='http://schemas.android.com/apk/res/android'
tools='http://schemas.android.com/tools'
ET.register_namespace('android',android)
ET.register_namespace('tools',tools)
tree=ET.parse(manifest)
doc=tree.getroot()
name='{'+android+'}name'
node='{'+tools+'}node'
for el in list(doc.findall('uses-permission')):
    if el.get(name)=='android.permission.INTERNET':
        doc.remove(el)
ET.SubElement(doc,'uses-permission',{name:'android.permission.INTERNET',node:'remove'})
application=doc.find('application')
assert application is not None
ET.SubElement(application,'provider',{name:'com.google.firebase.provider.FirebaseInitProvider',node:'remove'})
tree.write(manifest,encoding='utf-8',xml_declaration=True)
assert not (app/'google-services.json').exists()
assert not list((app/'src/main/java').rglob('BiteFirebaseMessagingService.java'))
print('QA package: offline, distinct app identity, exact ringtone bridge, no real Firebase configuration')
