"""Actual cold Chromium HTTP requests using the complete paired page/resource graph.
Read-only; no app JS execution, login, provider calls or previous test reruns.
"""
import argparse
import hashlib
import json
import mimetypes
import os
import re
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit,unquote
from playwright.sync_api import sync_playwright
from p141_release_pair import PREFIX,Resources,namespace,local_path,inventory,sha256

assert os.environ.get("GITHUB_ACTIONS")=="true"
p=argparse.ArgumentParser()
p.add_argument("--pair",type=Path,required=True)
p.add_argument("--candidate-source",type=Path,required=True)
p.add_argument("--fallback-source",type=Path,required=True)
a=p.parse_args()
pair=a.pair.resolve()
manifest=json.loads((pair/"pair-manifest.json").read_text())
assert manifest["release_authorized"] is False
sources={"candidate":a.candidate_source.resolve(),"fallback":a.fallback_source.resolve()}
sites={role:pair/role for role in sources}
for role,site in sites.items():
    assert inventory(site)==manifest["artifacts"][role]["files"]
old=manifest["comparison_fallback"];new=manifest["candidate"]
assert old!=new
pages=sorted(p.name for p in sites["candidate"].glob("*.html"))
assert pages==sorted(p.name for p in sites["fallback"].glob("*.html"))
basepath="/restaurant-os/"
checks=[]

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*_):
        pass
    def reply(self,status,body,ctype,cache):
        self.send_response(status)
        self.send_header("Content-Type",ctype)
        self.send_header("Cache-Control",cache)
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError,ConnectionResetError):
            pass
    def do_GET(self):
        u=urlsplit(self.path)
        path=unquote(u.path)
        if path=="/harness":
            return self.reply(200,b"<!doctype html><meta charset=utf-8><title>Cold release transport only</title>","text/html","no-store")
        if not path.startswith(basepath):
            return self.reply(404,b"","text/plain","no-store")
        rel=path[len(basepath):]
        site=(sources if self.server.unpaired else sites)[self.server.active]
        f=(site/rel).resolve()
        if site not in f.parents or not f.is_file():
            return self.reply(404,b"","text/plain","no-store")
        data=f.read_bytes()
        self.server.requests.append((self.server.active,rel,u.query,hashlib.sha256(data).hexdigest()))
        typ=mimetypes.guess_type(f)[0] or "application/octet-stream"
        cache="public,max-age=3600" if rel.startswith(PREFIX+"/") or rel.endswith((".js",".css")) else "no-store"
        self.reply(200,data,typ,cache)

read_hash="""async url=>{
 const r=await fetch(url);
 if(!r.ok)return {status:r.status};
 const b=await r.arrayBuffer();
 return {status:r.status,sha:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('')};
}"""
read_page="""async url=>{
 const r=await fetch(url);if(!r.ok)throw Error('Page absent');
 const html=await r.text(),d=new DOMParser().parseFromString(html,'text/html');
 const refs=[...d.querySelectorAll('script[src],link[rel~="stylesheet"][href]')].map(x=>x.getAttribute('src')||x.getAttribute('href')).filter(x=>!x.startsWith('//')&&!/^[a-z][a-z0-9+.-]*:/i.test(x));
 return {refs,html};
}"""
with ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
    server.active="fallback"
    server.unpaired=True
    server.requests=[]
    origin="http://127.0.0.1:"+str(server.server_port)
    thread=Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(proxy={"server":"http://127.0.0.1:9","bypass":"127.0.0.1,localhost"},args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1","--disable-background-networking"])
            external=[]
            def fresh():
                ctx=browser.new_context(service_workers="block")
                ctx.on("request",lambda req: external.append(True) if not req.url.startswith(origin+"/") else None)
                page=ctx.new_page()
                page.goto(origin+"/harness")
                return ctx,page
            c,page=fresh()
            old_html=page.evaluate(read_page,origin+basepath+"index.html")
            old_script=next(x for x in old_html["refs"] if local_path(x)=="assets/owner-pro-restaurant.js")
            assert not any(r[1]=="assets/owner-pro-restaurant.js" for r in server.requests)
            server.active="candidate"
            result=page.evaluate(read_hash,origin+basepath+old_script.removeprefix("./"))
            old_digest=sha256(sources["fallback"]/"assets/owner-pro-restaurant.js")
            new_digest=sha256(sources["candidate"]/"assets/owner-pro-restaurant.js")
            assert old_digest!=new_digest
            assert result=={"status":200,"sha":new_digest}
            assert server.requests[-1][0]=="candidate"
            c.close()
            checks.append({"case":"unpaired cold old HTML on current host","result":"reproduced wrong revision"})
            print("PASS cold-cache original old HTML retrieved changed current JS despite old query key",flush=True)

            server.unpaired=False
            for from_role,to_role in (("candidate","fallback"),("fallback","candidate")):
                expected_sha=manifest["artifacts"][from_role]["active_sha"]
                prefix=namespace(expected_sha)
                expected_assets=manifest["namespaces"][expected_sha]
                c,page=fresh()
                server.active=from_role
                # Fetch all actual application documents before switching. DOMParser
                # does not execute the scripts or fetch their resources. No warm JS/CSS.
                server.requests.clear()
                held={}
                for name in pages:
                    read=page.evaluate(read_page,origin+basepath+name)
                    actual=(sites[from_role]/name).read_text()
                    assert read["html"]==actual
                    parser=Resources();parser.feed(actual)
                    assert sorted(read["refs"])==sorted(parser.urls),name+" browser/document resource inventory mismatch"
                    held[name]=read["refs"]
                assert all(r[1] in pages for r in server.requests),"Cold graph already loaded assets"
                # A release changes between HTML receipt and the first asset request.
                server.active=to_role
                hits={}
                graph={url for refs in held.values() for url in refs}
                # Include the actual inline Owner confirmation retry literal (not a
                # tag) and the dynamic ShadowRoot stylesheet dependencies. Verify
                # that core derives them from its own pinned script directory.
                for records in manifest["artifacts"][from_role]["page_refs"].values():
                    graph.update(rec["pinned"] for rec in records)
                core=(sources[from_role]/"assets/owner-pro-core.js").read_text()
                assert "new URL('.', realDocument.currentScript.src)" in core
                assert "new URL(" in core and "assetBase).href" in core
                css=re.search(r"for\(const file of \[([^\]]+)\]\)",core[core.index("const shadow=host.attachShadow"):])
                assert css,"Missing actual core stylesheet inventory"
                for name in re.findall(r"'([^']+\.css)'",css.group(1)):
                    graph.add("./"+prefix+"assets/"+name)
                assert len(graph)>100,"Incomplete full-site local executable/style inventory"
                for url in sorted(graph):
                    rel=local_path(url)
                    assert rel.startswith(prefix),rel
                    key=rel[len(prefix):]
                    assert key in expected_assets
                    observed=page.evaluate(read_hash,origin+basepath+url.removeprefix("./"))
                    assert observed=={"status":200,"sha":expected_assets[key]},rel+" wrong revision"
                    hits[rel]=expected_assets[key]
                seen={r[1]:r[3] for r in server.requests if r[0]==to_role and r[1].startswith(prefix)}
                assert all(seen.get(rel)==digest for rel,digest in hits.items()),"Expected cold host requests, not warm cache"
                c.close()
                checks.append({"case":from_role+" HTML with cold assets after "+to_role+" switch","pages":len(held),"unique_asset_paths":len(hits),"verified_url_variants":len(graph)})
                print("PASS cold paired graph",from_role,"to",to_role,len(held),"pages",len(hits),"exact asset paths",flush=True)

            c,page=fresh()
            server.active="candidate"
            fake="0"*40
            assert fake not in (old,new)
            assert page.evaluate(read_hash,origin+basepath+namespace(fake)+"assets/owner-pro-restaurant.js")=={"status":404}
            assert page.evaluate(read_hash,origin+basepath+namespace(old)+"assets/nonexistent.js")=={"status":404}
            assert not external
            c.close()
            checks.append({"case":"unknown namespace and missing immutable asset","result":"404 no fallback to mutable root"})
            print("PASS unknown or missing immutable URL fails closed; stable roots untouched",flush=True)
            browser.close()
    finally:
        server.shutdown()
        thread.join()
report={"status":"passed","candidate":new,"comparison_fallback":old,"checks":checks,"oldSuitesRerun":0,"release_authorized":False,"scope":"real cold Chromium HTTP transport across actual all-page local JS/CSS graphs; no application JS execution, native authenticated operator flow, hosted deployment or physical WebView"}
(pair/"cold-cache-evidence.json").write_text(json.dumps(report,indent=2)+"\n")
print("P141_COLD_PAIRED_ASSETS_4_PASS",flush=True)
