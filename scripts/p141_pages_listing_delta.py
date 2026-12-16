"""Overlay only the new production listing-state client on the verified Pages
pair. Do not import the stacked draft's staging entrypoints or legacy bundles.
"""
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile
from h01_pages_dashboard_pair import BASE, require, sha, write_tree
from p141_auth_web_pair import APP, REVIEW, FLAGS, INPUT, read_routes

sources={
 'candidate':('67e72a458829befada37f84db5444a052d9d67b9',
               '8dbe7e35698342a1c40f1416b3680a5e36a3d15d46effca290fe36a9f756b458'),
 'fallback': ('a13f92ed0f12d00485b5a3785b6521176ea01227',
               'be20a08b25a4e271c303e7b27b3c848213bdfecc508e16e406b9705bcf14e126')
}
asset='assets/public-presence.js'
old_blob='aa896451cf7774ef3df074e41f4ac94a321c81ef'
new_blob='db488beb62a5fc3fa05c8f1a927992a0aa1589bb'
def git(role,*args):
    return subprocess.check_output(['git','-C',role,*args],text=True).strip()
def oid(data):
    return hashlib.sha1(b'blob %d\0'%len(data)+data).hexdigest()
def once(data,a,b):
    require(data.count(a.encode())==1,'Ambiguous entry '+a)
    return data.replace(a.encode(),b.encode())

def build(role):
    new,archive=sources[role]
    parent=INPUT[role][1]
    require(git(role,'rev-parse','HEAD')==new and git(role,'rev-parse','HEAD^')==parent,
            'Runtime revision changed')
    require(git(role,'diff','--name-only','HEAD^','HEAD')==asset,'Unexpected source')
    raw=(Path(role)/asset).read_bytes()
    require(oid(raw)==new_blob,'Controller changed')
    zpath=Path('auth')/(role+'-auth-REVIEW-ONLY.zip')
    require(sha(zpath.read_bytes())==archive,'Prior archive mismatch')
    with ZipFile(zpath) as z:
        t={k:z.read(k) for k in z.namelist()}
        require(len(t)==len(z.namelist()),'Duplicate paths')
    meta=json.loads(t[REVIEW])
    require(meta['source_sha']==parent and all(meta[k] is False for k in FLAGS),'Wrong original')
    old=BASE+meta['asset_source_sha']+'/'+asset
    routes=read_routes(t)
    require(oid(t[routes.get(old,old)])==old_blob,'Wrong initial client')
    # Both new immutable URLs also exist on the opposite side of a rollback.
    for ref,_ in sources.values():
        key=BASE+ref+'/'+asset
        require(key not in t and key not in routes,'Unexpected asset collision')
        t[key]=raw
    for name in ('index.html','customer.html'):
        t[APP+name]=once(t[APP+name], 'content="'+parent+'"', 'content="'+new+'"')
    index=APP+'index.html'
    t[index]=once(t[index],'./'+old[len(APP):],'./__bite_release/'+new+'/'+asset)
    version=APP+'bite-deploy-version.json'
    require(json.loads(t[version])=={'sha':parent},'Wrong original version')
    t[version]=once(t[version],parent,new)
    meta.update(FLAGS,source_sha=new,listing_asset_sha=new,base_source_sha=parent,
                scope='Scoped listing guard review only. No deployment or approval.')
    t[REVIEW]=(json.dumps(meta,sort_keys=True)+'\n').encode()
    require(len(t)<=1000 and max(map(len,t.values()))<=25*1024**2,'Dashboard limit')
    return t,old

def main():
    built={r:build(r) for r in sources}
    out=Path('out')
    out.mkdir()
    report=dict(FLAGS,input_artifact=16773233252,packages={})
    for role,(t,old) in built.items():
        for origin,(other,_) in built.items():
            for k,h in [(BASE+sources[origin][0]+'/'+asset,new_blob),(old,old_blob)]:
                require(oid(other[read_routes(other).get(k,k)])==h,'Cross-release resolution')
            require(t['_redirects']==other['_redirects'] and t['_headers']==other['_headers'],'Hosting rules')
        p=out/(role+'-listing-REVIEW-ONLY.zip')
        digest=write_tree(p,t)
        with ZipFile(p) as z:
            actual=z.read(BASE+sources[role][0]+'/'+asset)
            require(oid(actual)==new_blob,'Unexpected archive script')
            subprocess.run(['node','scripts/p141_listing_client_delta.cjs'],input=actual,check=True)
        report['packages'][role]=dict(sha256=digest,source=sources[role][0],files=len(t))
    (out/'listing-review.json').write_text(json.dumps(report,indent=2)+'\n')
    print('NEW_PAGES_LISTING_DELTA '+json.dumps(report),flush=True)
if __name__=='__main__':
    main()
