"""P141 first-cutover bridge: retain old unversioned executable/style bytes.
Consumes the already-tested pair artifact, without rerunning its tests.
Baseline is the last previously attested Main source, not a new live attestation.
This is a review package, never an authorized release.
"""
import argparse
import hashlib
import json
import mimetypes
import os
import re
import shutil
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit,unquote
from playwright.sync_api import sync_playwright
from p141_release_pair import Resources,inventory,sha256,local_path,PREFIX

assert os.environ.get("GITHUB_ACTIONS")=="true"
p=argparse.ArgumentParser(description=__doc__)
p.add_argument("--pair",type=Path,required=True)
p.add_argument("--legacy",type=Path,required=True)
p.add_argument("--out",type=Path,required=True)
a=p.parse_args()
pair=a.pair.resolve(strict=True)
legacy=a.legacy.resolve(strict=True)
out=a.out.resolve()
assert not out.exists() and all(out!=s and out not in s.parents and s not in out.parents for s in (pair,legacy))
manifest_path=pair/"pair-manifest.json"
assert sha256(manifest_path)=="724d3259e5b8c8818c272c8823b1bd12175ecdc582893cecbadf6f90f2d105dd"
assert sha256(pair/"cold-cache-evidence.json")=="6cf1830f14bbd15a8cf28dde49f04222989260ab566901235d7d7048630edccd"
manifest=json.loads(manifest_path.read_text())
prior=json.loads((pair/"cold-cache-evidence.json").read_text())
assert manifest["release_authorized"] is False and prior["status"]=="passed"
assert prior["oldSuitesRerun"]==0 and len(prior["checks"])==4
old_main="6fa843d0584f9ebe497ae2721e425200153faffe"
assert json.loads((legacy/"bite-deploy-version.json").read_text())=={"sha":old_main}
old_files=inventory(legacy)
legacy_aliases={path:h for path,h in old_files.items() if (path.startswith("assets/") and path.endswith((".js",".css"))) or path=="android-update-check.js"}
assert len(legacy_aliases)>150
# Include the actual earlier dynamic recovery paths, not just static tags.
pages=sorted(p.name for p in legacy.glob("*.html"))
assert "index.html" in pages and "customer.html" in pages
original_refs={}
for name in pages:
    s=(legacy/name).read_text()
    parser=Resources();parser.feed(s)
    refs=set(parser.urls)
    refs.update(m.group(0) for m in re.finditer(r"(?:\./)?assets/owner-order-confirmations\.js\?v=[A-Za-z0-9_-]+",s))
    original_refs[name]=sorted(refs)
core=(legacy/"assets/owner-pro-core.js").read_text()
assert "new URL('.', realDocument.currentScript.src)" in core and "assetBase).href" in core
styles=re.search(r"for\(const file of \[([^\]]+)\]\)",core[core.index("const shadow=host.attachShadow"):])
assert styles
dynamic=["assets/"+name for name in re.findall(r"'([^']+\.css)'",styles.group(1))]
assert len(dynamic)==4
graph={url for refs in original_refs.values() for url in refs}|set(dynamic)
for url in graph:
    assert local_path(url) in legacy_aliases,"Uncovered legacy executable or stylesheet: "+local_path(url)
out.mkdir(parents=True)
sites={}
report={"legacy_source_sha":old_main,"source_pair_manifest_sha256":sha256(manifest_path),"release_authorized":False,"oldSuitesRerun":0,"root_legacy_aliases":legacy_aliases,"artifacts":{}}
for role in ("candidate","fallback"):
    source=pair/role
    previous=manifest["artifacts"][role]["files"]
    assert inventory(source)==previous
    site=out/role;shutil.copytree(source,site);sites[role]=site
    replaced=[]
    for rel,h in legacy_aliases.items():
        target=site/rel
        if not target.exists() or sha256(target)!=h:replaced.append(rel)
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(legacy/rel,target)
    actual=inventory(site)
    assert all(actual.get(rel)==h for rel,h in legacy_aliases.items())
    # Every previously verified immutable file, active HTML, current deployment
    # marker, OTA data, stable route and all other files stay byte-identical.
    assert all(actual.get(rel)==h for rel,h in previous.items() if rel not in legacy_aliases)
    assert set(actual)-set(previous)<=set(legacy_aliases)
    report["artifacts"][role]={"active_sha":manifest["artifacts"][role]["active_sha"],"overlaid_root_aliases":sorted(replaced),"files":actual}
    print("LEGACY_ROOT_OVERLAY",role,len(replaced),"aliases changed to exact baseline",flush=True)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*_):pass
    def do_GET(self):
        u=urlsplit(self.path);path=unquote(u.path)
        if path=="/harness":data=b"<!doctype html><meta charset=utf-8>";kind="text/html";cache="no-store"
        else:
            assert path.startswith("/restaurant-os/")
            rel=path[len("/restaurant-os/"):]
            site=legacy if self.server.active=="legacy" else sites[self.server.active]
            f=(site/rel).resolve()
            if site not in f.parents or not f.is_file():
                self.send_error(404);return
            data=f.read_bytes();kind=mimetypes.guess_type(f)[0] or "application/octet-stream"
            cache="public,max-age=3600" if rel.endswith((".js",".css")) else "no-store"
            self.server.requests.append((self.server.active,rel,hashlib.sha256(data).hexdigest()))
        self.send_response(200);self.send_header("Content-Type",kind);self.send_header("Cache-Control",cache)
        self.send_header("Content-Length",str(len(data)));self.end_headers()
        try:self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError):pass

checks=[]
with ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
    server.active="legacy";server.requests=[]
    origin="http://127.0.0.1:"+str(server.server_port)
    thread=Thread(target=server.serve_forever,daemon=True);thread.start()
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(proxy={"server":"http://127.0.0.1:9","bypass":"127.0.0.1,localhost"},args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1","--disable-background-networking"])
            external=[]
            for role in ("candidate","fallback"):
                c=browser.new_context(service_workers="block")
                c.on("request",lambda req:external.append(True) if not req.url.startswith(origin+"/") else None)
                page=c.new_page();page.goto(origin+"/harness")
                server.active="legacy";server.requests.clear()
                for name in pages:
                    doc=page.evaluate("async u=>{const r=await fetch(u);if(!r.ok)throw Error('Legacy page missing');return await r.text()}",origin+"/restaurant-os/"+name)
                    assert doc==(legacy/name).read_text(),name+" legacy document changed"
                assert all(r[1] in pages for r in server.requests)
                # First-ever asset requests happen after the origin switches.
                server.active=role;seen={}
                for url in sorted(graph):
                    rel=local_path(url)
                    got=page.evaluate("""async u=>{const r=await fetch(u);if(!r.ok)return null;return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('')}""",origin+"/restaurant-os/"+url.removeprefix("./"))
                    assert got==legacy_aliases[rel],rel+" old root alias no longer serves legacy bytes"
                    seen[rel]=got
                host={r[1]:r[2] for r in server.requests if r[0]==role}
                assert all(host.get(rel)==h for rel,h in seen.items())
                checks.append({"role":role,"legacy_pages":len(pages),"asset_paths":len(seen),"url_variants":len(graph)})
                print("PASS pre-namespace legacy HTML cold asset graph on",role,len(pages),"pages",len(seen),"paths",flush=True)
                c.close()
            assert not external
            browser.close()
    finally:
        server.shutdown();thread.join()
report["checks"]=checks
report["scope"]="last attested Main source bridge; cold local Chromium asset retrieval; no new live attestation, application execution, production host configuration or native operator acceptance"
(out/"legacy-bridge-manifest.json").write_text(json.dumps(report,indent=2,sort_keys=True)+"\n")
print("P141_LEGACY_COLD_BRIDGE_2_PASS",flush=True)
