"""Review-only legacy preparation pair; no upload to hosting, no activation."""
from pathlib import Path
from zipfile import ZipFile
import hashlib
import json
import re
import subprocess

BASE='b42dd2332d7aa6da32dbb072b005f4d3d135a69c'
NEXT='c57faee3228c77542c5b89d89779635adb6d26a8'
SCRIPT='ec7d6081d2bb3f7881ea6eab91bcfe7736cf6485'
SOURCE_CHANGES={'index.html','assets/owner-pro-settings.js','assets/super-admin-workspace.js','assets/hotel-cutover-preparation-review.js'}
def need(v,m):
    if not v: raise RuntimeError(m)
def sha(raw): return hashlib.sha256(raw).hexdigest()
def git(cwd,*args):
    return subprocess.check_output(['git','-C',str(cwd),*args],text=True).strip()
def tree(root):
    files={}
    for p in sorted(root.rglob('*')):
        need(not p.is_symlink(),'Unexpected symbolic link')
        if p.is_file():
            key=p.relative_to(root).as_posix()
            need(re.fullmatch(r'[A-Za-z0-9_./-]+',key) is not None,'Unexpected archive path')
            files[key]=p.read_bytes()
    return files
def archive(path,files):
    from zipfile import ZipInfo,ZIP_DEFLATED
    with ZipFile(path,'x') as z:
        for key,raw in sorted(files.items()):
            info=ZipInfo(key,(2026,12,14,0,0,0))
            info.compress_type=ZIP_DEFLATED
            info.external_attr=0o100644<<16
            z.writestr(info,raw)
    with ZipFile(path) as z:
        need(z.testzip() is None and sorted(z.namelist())==sorted(files),'ZIP mismatch')
        need(all(z.read(k)==v for k,v in files.items()),'ZIP bytes mismatch')
    return sha(path.read_bytes())
def main():
    old=Path('legacy')
    new=Path('preparation')
    for path,ref in [(old,BASE),(new,NEXT)]:
        need(git(path,'rev-parse','HEAD')==ref,'Source revision changed')
        need(git(path,'hash-object','scripts/build_static_site.py')==SCRIPT,'Build script changed')
    need(git(new,'rev-parse','HEAD^')==BASE,'Wrong parent source')
    need(set(git(new,'diff','--name-only',BASE,NEXT).splitlines())==SOURCE_CHANGES,'Unreviewed source delta')
    a,b=tree(old/'dist/site'),tree(new/'dist/site')
    added=set(b)-set(a)
    need(added=={'assets/hotel-cutover-preparation-review.js'} and not set(a)-set(b),'Runtime inventory drift')
    need({k for k in a if a[k]!=b[k]}=={'index.html','customer.html','bite-deploy-version.json','assets/owner-pro-settings.js','assets/super-admin-workspace.js'},'Unexpected runtime change')
    need(a['customer.html'].count(BASE.encode())==1 and b['customer.html']==a['customer.html'].replace(BASE.encode(),NEXT.encode()),'Customer HTML changed beyond truthful build version')
    for name,data,ref in [('fallback',a,BASE),('preparation',b,NEXT)]:
        need(json.loads(data['bite-deploy-version.json'])=={'sha':ref},'Incorrect version')
        need(('content="'+ref+'"').encode() in data['index.html'],'Owner version missing')
        need(not any(k.startswith(('supabase/','docs/','scripts/','qa/','.github/')) for k in data),'Non-public files included')
        for key in ('menu-qr.html','menu-qr-card.html','delivery.html','android-updates.json'):
            need(key in data,'Required legacy route missing')
        need(max(map(len,data.values()))<=25*1024**2,'Individual file too large')
    need(b'assets/hotel-cutover-preparation-review.js?v=20261214-legacy-prep2' in b['index.html'],'Missing preparation cache key')
    out=Path('out');out.mkdir(exist_ok=False)
    report=dict(review_only=True,release_authorized=False,accepted_fallback=False,remote_deployment=False,
                source_delta=sorted(SOURCE_CHANGES),customer_behavior_source_unchanged=True,
                unresolved=['legacy cached asset behavior','actual hosting authorization','native consent and operator acceptance','independent G09 and rollback clearance'],
                packages={})
    for name,data,ref in [('fallback',a,BASE),('preparation',b,NEXT)]:
        report['packages'][name]=dict(source_sha=ref,files=len(data),sha256=archive(out/(name+'-legacy-REVIEW-ONLY.zip'),data))
    (out/'legacy-preparation-review.json').write_text(json.dumps(report,indent=2,sort_keys=True)+'\n')
    print('P141_LEGACY_PREPARATION_PACKAGE_READY',json.dumps(report,sort_keys=True),flush=True)
if __name__=='__main__':
    main()
