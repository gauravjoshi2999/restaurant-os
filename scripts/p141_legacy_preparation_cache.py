"""Preparation-only cache-safe pair: preserve legacy and new URLs in both ZIPs."""
import hashlib
import json
import os
import re
from pathlib import Path
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from urllib.request import build_opener,ProxyHandler
from urllib.parse import urlsplit
from html.parser import HTMLParser

assert os.environ.get('GITHUB_ACTIONS')=='true'
BASE='b42dd2332d7aa6da32dbb072b005f4d3d135a69c'
SHAS={'candidate':'24cb9a1bee5e6a068d97ee14d20c7980074be409','fallback':'2e77fffb8d0662e942c2afda2cf0e19a17b32005'}
PRIOR={'preparation':'8f38c6f8682e0bb5392eec32c701fb4beabb7d239da62d785bb3e70807ab2bc6','fallback':'49bd0eaeb58355be3ebe600afff9fc47ee28ccc06915d002bec8bddbeb9cd683'}
RENAMES={'assets/owner-pro-settings.js':'assets/owner-pro-settings-prep-c57faee3.js',
'assets/super-admin-workspace.js':'assets/super-admin-workspace-prep-c57faee3.js',
'assets/hotel-cutover-preparation-review.js':'assets/hotel-cutover-preparation-prep-c57faee3.js'}
TAGS={'assets/owner-pro-settings.js?v=20261204-p131-prep2':RENAMES['assets/owner-pro-settings.js'],
'assets/super-admin-workspace.js?v=20261129-pilot2-prep2':RENAMES['assets/super-admin-workspace.js'],
'assets/hotel-cutover-preparation-review.js?v=20261214-legacy-prep2':RENAMES['assets/hotel-cutover-preparation-review.js']}
def sha(b):return hashlib.sha256(b).hexdigest()
def need(v,msg):
    if not v:raise RuntimeError(msg)
def read_zip(path,digest):
    need(sha(path.read_bytes())==digest,'prior ZIP digest')
    with ZipFile(path) as z:
        names=z.namelist()
        need(len(names)==len(set(names)) and z.testzip() is None,'prior ZIP integrity')
        return {k:z.read(k) for k in names}
def inventory(path):
    d={}
    for f in sorted(path.rglob('*')):
        need(not f.is_symlink(),'unexpected symlink')
        if f.is_file():
            k=f.relative_to(path).as_posix()
            need(re.fullmatch(r'[a-zA-Z0-9_./-]+',k) is not None,'invalid runtime path')
            d[k]=f.read_bytes()
    return d
def archive(path,d):
    with ZipFile(path,'x') as z:
        for k,b in sorted(d.items()):
            i=ZipInfo(k,(2026,12,14,0,0,0));i.compress_type=ZIP_DEFLATED;i.external_attr=0o100644<<16
            z.writestr(i,b)
    with ZipFile(path) as z:
        need(z.testzip() is None and sorted(z.namelist())==sorted(d) and all(z.read(k)==b for k,b in d.items()),'output ZIP verification')
    return sha(path.read_bytes())
class Refs(HTMLParser):
    def __init__(self):
        super().__init__();self.urls=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='script' and 'src' in a:self.urls.append(a['src'])
        if tag=='link' and 'stylesheet' in a.get('rel','').split() and 'href' in a:self.urls.append(a['href'])
def graph(html):
    p=Refs();p.feed(html.decode())
    return {u for u in p.urls if not u.startswith(('http:','https:','//'))}
def pathof(u):return urlsplit(u).path.removeprefix('./').lstrip('/')
def main():
    old=read_zip(Path('prior/fallback-legacy-REVIEW-ONLY.zip'),PRIOR['fallback'])
    prep=read_zip(Path('prior/preparation-legacy-REVIEW-ONLY.zip'),PRIOR['preparation'])
    sides={role:inventory(Path(role)/'dist/site') for role in SHAS}
    for role,site in sides.items():
        need(len(site)==347,'unexpected file inventory')
        need(set(site)==set(old)|set(RENAMES.values()),'unexpected runtime files')
        need(json.loads(site['bite-deploy-version.json'])=={'sha':SHAS[role]},'incorrect deployment version')
        for k,b in old.items():
            if k not in ('index.html','customer.html','bite-deploy-version.json'):
                need(site[k]==b,'legacy byte changed: '+k)
        for k,v in RENAMES.items():need(site[v]==prep[k],'preparation script bytes changed')
        need(site['customer.html']==old['customer.html'].replace(BASE.encode(),SHAS[role].encode()),'customer change beyond build marker')
        if role=='fallback':expected=old['index.html'].replace(BASE.encode(),SHAS[role].encode())
        else:
            expected=prep['index.html'].replace(b'c57faee3228c77542c5b89d89779635adb6d26a8',SHAS[role].encode())
            for before,after in TAGS.items():
                need(expected.count(before.encode())==1,'tag anchor missing')
                expected=expected.replace(before.encode(),after.encode())
        need(site['index.html']==expected,'unexpected HTML delta')
    # Actual HTTP requests over loopback, cold on each switch. No app execution
    # or production traffic. New and old changed script paths are distinct.
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*_):pass
        def do_GET(self):
            key=urlsplit(self.path).path.removeprefix('/restaurant-os/')
            data=self.server.active.get(key)
            if data is None:self.send_error(404);return
            self.send_response(200);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','public,max-age=3600');self.end_headers();self.wfile.write(data)
    checks=[]
    opener=build_opener(ProxyHandler({}))
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
        th=Thread(target=server.serve_forever,daemon=True);th.start()
        origin='http://127.0.0.1:'+str(server.server_port)+'/restaurant-os/'
        try:
            for label,src in [('old',old),*sides.items()]:
                urls=graph(src['index.html'])
                for role,target in sides.items():
                    server.active=target
                    hits=0
                    for u in sorted(urls):
                        key=pathof(u)
                        need(key in src,'missing source ref '+key)
                        with opener.open(origin+u.removeprefix('./'),timeout=5) as response:
                            need(response.status==200 and response.read()==src[key],'wrong revision after switch '+key)
                        hits+=1
                    checks.append({'held_html':label,'served_by':role,'urls':hits})
        finally:
            server.shutdown();th.join()
    need(len(checks)==6,'incomplete transition matrix')
    out=Path('out');out.mkdir(exist_ok=False)
    report={'review_only':True,'release_authorized':False,'rollback_accepted':False,'remote_deployment':False,'scope':'loopback HTTP exact bytes for held HTML local scripts/styles; not browser execution or hosted rollback','prior_artifact':16775048690,'checks':checks,'packages':{}}
    for role,site in sides.items():report['packages'][role]={'sha256':archive(out/(role+'-legacy-cache-REVIEW-ONLY.zip'),site),'source_sha':SHAS[role],'files':len(site)}
    (out/'cache-compatible-review.json').write_text(json.dumps(report,sort_keys=True,indent=2)+'\n')
    print('P141_LEGACY_CACHE_PAIR_READY '+json.dumps(report,sort_keys=True),flush=True)
if __name__=='__main__':main()
