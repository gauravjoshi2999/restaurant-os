"""Check the actual legacy public static aliases against the reviewed old bridge.
No browser execution, business API, authentication, payment, production writes or old suite rerun.
"""
import concurrent.futures
import hashlib
import json
import re
import urllib.error
import urllib.request
from pathlib import Path

BASE="https://gauravjoshi2999.github.io/restaurant-os/"
EXPECTED="b42dd2332d7aa6da32dbb072b005f4d3d135a69c"
RETAINED_SOURCE="6fa843d0584f9ebe497ae2721e425200153faffe"
MANIFEST="f7452764a01f5486348c4a359110a1f401a345f4e58f2d6b11d6e0e429fa4e8e"
MAX=25*1024*1024
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def get(path,limit):
    url=BASE+path
    req=urllib.request.Request(url,headers={"Accept-Encoding":"identity","Cache-Control":"no-cache","User-Agent":"BITE-H01-static-alias-review"})
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=12) as resp:
        assert resp.status==200 and resp.geturl()==url
        data=resp.read(limit+1)
        assert len(data)<=limit
        return data

def marker():
    sha=json.loads(get("bite-deploy-version.json",4096)).get("sha")
    assert sha==EXPECTED,"Observed deployed marker no longer matches reviewed source"
    return sha

def check(item):
    path,digest=item
    try:
        actual=hashlib.sha256(get(path,MAX)).hexdigest()
        return {"path":path,"expected":digest,"actual":actual,"status":"PASS" if actual==digest else "HASH_MISMATCH"}
    except Exception as e:
        return {"path":path,"expected":digest,"status":"UNAVAILABLE","error_type":type(e).__name__}

def main():
    path=Path("prior-bridge/legacy-bridge-manifest.json")
    raw=path.read_bytes()
    assert hashlib.sha256(raw).hexdigest()==MANIFEST
    prior=json.loads(raw)
    assert prior["legacy_source_sha"]==RETAINED_SOURCE and prior["release_authorized"] is False
    aliases=prior["root_legacy_aliases"]
    assert len(aliases)==190
    assert all((p=="android-update-check.js" or re.fullmatch(r"assets/[A-Za-z0-9_./-]+\.(js|css)",p)) and ".." not in Path(p).parts and re.fullmatch(r"[0-9a-f]{64}",h) for p,h in aliases.items())
    before=marker()
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        rows=list(pool.map(check,sorted(aliases.items())))
    after=marker()
    counts={s:sum(r["status"]==s for r in rows) for s in ("PASS","HASH_MISMATCH","UNAVAILABLE")}
    report={"source_marker_before":before,"source_marker_after":after,"retained_alias_source":RETAINED_SOURCE,"counts":counts,"aliases":rows,"oldSuitesRerun":0,"release_authorized":False}
    out=Path("artifacts/h01-live-legacy-aliases")
    out.mkdir(parents=True,exist_ok=True)
    (out/"legacy-alias-http-evidence.json").write_text(json.dumps(report,indent=2,sort_keys=True)+"\n")
    print("H01_ACTUAL_LEGACY_ALIAS_HTTP",json.dumps(counts,sort_keys=True),flush=True)
    for row in rows:
        if row["status"]!="PASS":print("H01_ALIAS_UNVERIFIED",row["path"],row["status"],row.get("error_type",""),flush=True)
    assert counts["PASS"]==len(aliases),"Legacy live alias verification incomplete; no release authorization"

if __name__=="__main__":
    main()
