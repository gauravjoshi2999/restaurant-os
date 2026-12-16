"""Produce only the new stop-aware legacy pair. No deploy, secrets or network."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

sides = {
    'candidate': ('24cb9a1bee5e6a068d97ee14d20c7980074be409', '823d0990decb5f96bc2bbc3edf1c6174ee64d8c7',
                  'a56055dbba2ff532571f57e235ca24d471d329934a2896a915ede979a44e6a65'),
    'fallback': ('2e77fffb8d0662e942c2afda2cf0e19a17b32005', '31384756609a6bfb990a45b63472da331d6efb8b',
                 '10687a85dabe325c458b22a6d5e831f0bb62647c1751363363e9a60d3b32fc6e'),
}
new = {'assets/hotel-cutover-preparation-stop-3b7f9620.js':'9806b7795e98269ffb7015ac0854a3f32682c78b',
       'assets/owner-pro-settings-stop-3b7f9620.js':'02df7cc18befab69c0e08a0721553ddce0f90aa1'}
old = ['assets/hotel-cutover-preparation-prep-c57faee3.js','assets/owner-pro-settings-prep-c57faee3.js']

def check(ok,why):
    if not ok:
        raise RuntimeError(why)

def git(folder,*args):
    return subprocess.check_output(['git','-C',folder,*args],text=True).strip()

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def build(role, out):
    parent, source, prior_digest = sides[role]
    root=Path(role)
    check(git(role,'rev-parse','HEAD')==source and git(role,'rev-parse','HEAD^')==parent,'Source moved')
    changed=set(git(role,'diff','--name-only','HEAD^','HEAD').splitlines())
    check(changed==set(new)|({'index.html'} if role=='candidate' else set()),'Unexpected source file')
    for name, oid in new.items():
        check(git(role,'hash-object',name)==oid,'Client identity mismatch')
        subprocess.run(['node','--check',str(root/name)],check=True)
    prior=Path('prior')/(role+'-legacy-cache-REVIEW-ONLY.zip')
    check(sha(prior.read_bytes())==prior_digest,'Wrong prior input')
    with ZipFile(prior) as z:
        expected={name:z.read(name) for name in z.namelist()}
    check(len(expected)==347 and not set(new).intersection(expected),'Unsafe namespace')
    for name in ['index.html','customer.html','bite-deploy-version.json']:
        check(parent.encode() in expected[name], 'Missing previous build id')
        expected[name]=expected[name].replace(parent.encode(),source.encode())
    for oldpath,newpath in zip(old,new):
        if role=='candidate':
            check(expected['index.html'].count(oldpath.encode())==1,'Missing script reference')
            expected['index.html']=expected['index.html'].replace(oldpath.encode(),newpath.encode())
        expected[newpath]=(root/newpath).read_bytes()
    subprocess.run(['python3','scripts/build_static_site.py'],cwd=root,check=True,
                   env={'PATH':os.environ['PATH'],'BITE_DEPLOY_SHA':source})
    target=root/'dist/site'
    actual={str(f.relative_to(target)):f.read_bytes() for f in target.rglob('*') if f.is_file()}
    check(actual==expected, 'Unapproved file or byte difference')
    path=out/(role+'-legacy-stop-REVIEW-ONLY.zip')
    with ZipFile(path,'x') as z:
        for name,data in sorted(actual.items()):
            i=ZipInfo(name,(2026,12,16,0,0,0))
            i.compress_type=ZIP_DEFLATED
            i.external_attr=0o100644<<16
            z.writestr(i,data)
    with ZipFile(path) as z:
        check(len(z.namelist())==349 and all(z.read(k)==v for k,v in expected.items()),'Output mismatch')
    return {'sha':source,'sha256':sha(path.read_bytes()),'files':len(actual)}

if __name__=='__main__':
    out=Path('out')
    out.mkdir()
    report={'scope':'Legacy preparation only. Not a Cloudflare application or deploy authorization.',
            'release_authorized':False,'rollback_accepted':False,'remote_deployment':False,
            'prior_artifact':16776433160,'packages':{role:build(role,out) for role in sides}}
    result=json.dumps(report,sort_keys=True)
    (out/'review.json').write_text(result+'\n')
    print('NEW_LEGACY_STOP_PAIR '+result)
