"""Read-only Pages identity check for the scoped listing pair.
No provider session, authentication, delivery, mutation or deployment.
Default behavior rejects the hosting probe. Observation mode can record
that specific known blocker without claiming a live release.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.request import build_opener, HTTPRedirectHandler, Request
from zipfile import ZipFile

origin='https://biteos.pages.dev'
base='/restaurant-os/'
version=base+'bite-deploy-version.json'
pair={
 'candidate':('67e72a458829befada37f84db5444a052d9d67b9',
              '588faf2bc016d27b98acaf059d746de0c4354cc31e4c5800330359bf654b8ba3'),
 'fallback':('a13f92ed0f12d00485b5a3785b6521176ea01227',
             '3f92ff059d6abd7d878d5704044672d0590bd49536b38dd0824a8ccd355dce6e')
}
probe='1b2c78ccea7a636fd75b77b0066cce6b696094e43a562952b7398f23c49925fa'

def check(ok,label):
    if not ok:
        raise ValueError(label)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def get(path):
    check(path.startswith(base) and re.fullmatch('/[A-Za-z0-9_./-]+',path) and '..' not in path,'Unexpected path')
    req=Request(origin+path,headers={'User-Agent':'BITE-H01-HostingVerifier/1.0',
                'Cache-Control':'no-cache','Accept-Encoding':'identity'})
    with build_opener(NoRedirect).open(req,timeout=12) as r:
        check(r.geturl()==origin+path and r.status==200,'HTTP status or destination')
        raw=r.read(8*1024**2+1)
        check(len(raw)<=8*1024**2,'Excess response')
        return raw,r.headers.get_content_type()

def expected(folder,role):
    rev,digest=pair[role]
    file=folder/(role+'-listing-REVIEW-ONLY.zip')
    check(sha256(file.read_bytes()).hexdigest()==digest,'Unrecognized review input')
    with ZipFile(file) as z:
        def read(path):
            return z.read(path[1:])
        index=read(base+'index.html')
        check(json.loads(read(version))=={'sha':rev},'Version mismatch')
        # Verify both changed script URLs on either side, including stale HTML.
        result={version:read(version),base:index,base+'customer':read(base+'customer.html')}
        for sha,_ in pair.values():
            p=base+'__bite_release/'+sha+'/assets/public-presence.js'
            result[p]=read(p)
            if sha==rev:
                check(p[len(base):].encode() in index,'Wrong listing controller')
        return result

def verify(fetch,folder,role):
    raw,mime=fetch(version)
    if sha256(raw).hexdigest()==probe:
        return 'HOSTING_PROBE_ONLY'
    check(mime=='application/json','Missing JSON release marker')
    wanted=expected(folder,role)
    check(raw==wanted[version],'Incorrect release identity')
    for path,data in wanted.items():
        if path==version:
            continue
        actual,mime=fetch(path)
        check(mime in (('text/javascript','application/javascript') if path.endswith('.js')
                     else ('text/html',)), 'Wrong content type '+path)
        check(actual==data,'Mixed release '+path)
    check(fetch(version)==(raw,'application/json'),'Version changed during readback')
    return 'STATIC_IDENTITY_MATCH'

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('folder',type=Path)
    p.add_argument('--expect',choices=tuple(pair),required=True)
    p.add_argument('--observe-only',action='store_true')
    args=p.parse_args()
    result=verify(get,args.folder,args.expect)
    print('P141_PAGES_READBACK',json.dumps(dict(result=result,expected=args.expect,
        release_authorized=False,hosted_rollback_accepted=False,app_acceptance=False)))
    if result!='STATIC_IDENTITY_MATCH':
        if not args.observe_only:
            raise SystemExit(2)
        print('::warning::Pages still serves the hosting probe. Production is blocked.')
if __name__=='__main__':
    main()
