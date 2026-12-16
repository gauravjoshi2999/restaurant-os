"""Exact H01 package rehearsal with local Wrangler Pages; never deploy or run app JS."""
import hashlib
import json
import os
import pathlib
import shutil
import signal
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

PIN="22c75fabaecb0e89f0aaac0ce56622b1e5d52ec4cd41db5d173b70a421cd1bf0"
SOURCE="944b400763f6389e8d41948f5a72838c8f583073"
PORT=8788
BASE=f"http://127.0.0.1:{PORT}"
UUID="10000000-0000-4000-8000-000000000001"
WRANGLER=os.environ["H01_WRANGLER_BIN"]
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())

def sha(data):return hashlib.sha256(data).hexdigest()
def get(path):
    try:
        with opener.open(urllib.request.Request(BASE+path,headers={"Accept-Encoding":"identity"}),timeout=5) as res:
            return res.status,res.headers,res.read()
    except urllib.error.HTTPError as e:
        return e.code,e.headers,e.read()

def main():
    root=pathlib.Path("prior-baseline")
    archive=root/"BITE-H01-baseline-REVIEW-ONLY.zip"
    manifest=json.loads((root/"baseline-review-manifest.json").read_text())
    assert sha(archive.read_bytes())==PIN==manifest["archive_sha256"]
    assert manifest["source_sha"]==SOURCE and manifest["release_authorized"] is False and manifest["accepted_fallback"] is False
    files=manifest["files"]
    out=pathlib.Path("artifacts/h01-wrangler-local").resolve()
    out.mkdir(parents=True,exist_ok=True)
    checks=[]
    def record(name,fn):
        try:
            detail=fn()
            checks.append({"name":name,"status":"PASS","detail":detail})
        except Exception as e:
            checks.append({"name":name,"status":"FAIL","detail":str(e)[:300]})
        print("H01_WRANGLER_CHECK",json.dumps(checks[-1]),flush=True)
    with tempfile.TemporaryDirectory(prefix="h01-local-pages-") as work:
        work=pathlib.Path(work)
        site=work/"site"
        with zipfile.ZipFile(archive) as z:
            assert len(z.namelist())==len(files) and set(z.namelist())==set(files)
            for name,digest in files.items():
                p=pathlib.PurePosixPath(name)
                assert not p.is_absolute() and ".." not in p.parts
                assert sha(z.read(name))==digest
                target=site/name
                target.parent.mkdir(parents=True,exist_ok=True)
                target.write_bytes(z.read(name))
        assert len(files)==1358 and not (site/"functions").exists() and not (site/"_worker.js").exists()
        # Empty local working directory, no Cloudflare config or auth; no deploy subcommand.
        env={k:v for k,v in os.environ.items() if not k.startswith(("CLOUDFLARE_","CF_","WRANGLER_"))}
        env.update({"HOME":str(work/"home"),"XDG_CONFIG_HOME":str(work/"config"),"WRANGLER_SEND_METRICS":"false","CI":"true"})
        pathlib.Path(env["HOME"]).mkdir()
        log=out/"wrangler-local.log"
        with log.open("w") as stream:
            proc=subprocess.Popen([WRANGLER,"pages","dev",str(site),"--ip","127.0.0.1","--port",str(PORT),"--compatibility-date","2026-12-01"],cwd=work,env=env,stdout=stream,stderr=subprocess.STDOUT,start_new_session=True)
            try:
                for _ in range(60):
                    if proc.poll() is not None:raise RuntimeError("Local Wrangler exited")
                    try:
                        if get("/restaurant-os/h01-release-review.json")[0]==200:break
                    except (OSError,urllib.error.URLError):pass
                    time.sleep(0.5)
                else:raise RuntimeError("Local server did not become ready")
                def exact(path,source,policy):
                    status,headers,data=get(path)
                    assert status==200,f"HTTP {status}"
                    assert sha(data)==files[source],"Wrong static bytes"
                    cache=headers.get("Cache-Control","")
                    directives={s.strip().lower() for s in cache.split(",")}
                    assert set(policy)<=directives,f"Cache policy {cache!r}"
                    if "immutable" in policy:assert not {"no-store","no-cache","private"}&directives
                    return {"cache":cache,"bytes":len(data)}
                def redirect(name,query=""):
                    start="/restaurant-os/"+name+".html"+query
                    status,headers,_=get(start)
                    assert status in (301,302,307,308),f"HTTP {status}"
                    actual=urllib.parse.urljoin(BASE+start,headers.get("Location",""))
                    assert actual==BASE+"/restaurant-os/"+name+query,f"Unexpected redirect {actual}"
                    return exact("/restaurant-os/"+name+query,"restaurant-os/"+name+".html",["no-store"])
                record("menu_html_canonical_query",lambda:redirect("menu-qr","?restaurant="+UUID))
                record("room_html_canonical",lambda:redirect("room-guest"))
                record("customer_html_canonical_direct",lambda:redirect("customer","?direct=1&restaurant="+UUID))
                paths=sorted(p for p in files if p.startswith("restaurant-os/__bite_release/") and p.endswith("/assets/room-qr-entry.js"))
                assert len(paths)==3
                for path in paths:
                    record("immutable_helper_"+path.split("/")[2][:8],lambda path=path:exact("/"+path,path,["public","max-age=31536000","immutable"]))
                record("legacy_alias",lambda:exact("/restaurant-os/assets/room-qr-entry.js","restaurant-os/assets/room-qr-entry.js",["no-store"]))
                def missing():
                    status,_,data=get("/restaurant-os/__bite_release/unknown/assets/never-existed.js")
                    assert status==404,f"HTTP {status}"
                    return {"status":status}
                record("unknown_immutable_404",missing)
            finally:
                if proc.poll() is None:
                    os.killpg(proc.pid,signal.SIGTERM)
                    try:proc.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        os.killpg(proc.pid,signal.SIGKILL)
                        proc.wait(timeout=5)
    summary={"checks":checks,"pass":sum(c["status"]=="PASS" for c in checks),"total":len(checks),"release_authorized":False,"actual_cloud_upload":False,"oldSuitesRerun":0}
    (out/"evidence.json").write_text(json.dumps(summary,indent=2)+"\n")
    print("H01_WRANGLER_LOCAL_SUMMARY",summary["pass"],summary["total"],flush=True)
    assert summary["pass"]==summary["total"]==8

if __name__=="__main__":main()
