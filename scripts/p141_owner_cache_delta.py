"""P141 remaining cache delta. Real Chromium HTTP cache, exact release asset bytes.
Uses synthetic API replies only for the mixed legacy mount UI, not native acceptance.
Does not run any previous Smart Room/Booking/Customer Food suite.
"""
import hashlib
import json
import os
import re
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

assert os.environ.get("GITHUB_ACTIONS") == "true"
ROOT = Path(__file__).resolve().parents[1]
sites = {"old": ROOT / "fallback-source", "before": ROOT / "before-source", "new": ROOT}
for name, site in sites.items():
    assert (site / "index.html").is_file(), name

def digest(data):
    return hashlib.sha256(data).hexdigest()

def asset_url(site, file):
    html = (site / "index.html").read_text()
    tags = re.findall(r'<script\b[^>]*\bsrc="(assets/[^"]+)"', html)
    matches = [v for v in tags if v.split("?")[0] == "assets/" + file]
    assert len(matches) == 1, file
    return "/" + matches[0]

def css_url(site):
    s = (site / "assets/owner-pro-core.js").read_text()
    m = re.search(r"file==='owner-pro-restaurant\.css'\?file\+'(\?v=[^']+)'", s)
    return "/assets/owner-pro-restaurant.css" + (m.group(1) if m else "")

def expected(site, url):
    return digest((site / urlsplit(url).path.lstrip("/")).read_bytes())

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass
    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/":
            data = b"<!doctype html><meta charset=utf-8><main id=mount></main>"
            cache = "no-store"
            mime = "text/html"
        else:
            if path not in ["/assets/" + x for x in ("owner-pro-restaurant.js","owner-pro-core.js","owner-pro-restaurant.css","owner-hospitality.js","owner-pro-settings.js","owner-support-tickets.js","public-presence.js")]:
                self.send_error(404)
                return
            data = (sites[self.server.active] / path.lstrip("/")).read_bytes()
            mime = "text/css" if path.endswith(".css") else "application/javascript"
            cache = "public,max-age=3600"
            self.server.requests.append((self.server.active, self.path))
        self.send_response(200)
        self.send_header("Content-Type",mime)
        self.send_header("Cache-Control",cache)
        self.send_header("Content-Length",str(len(data)))
        self.end_headers()
        self.wfile.write(data)

checks = []
with ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
    server.active = "old"
    server.requests = []
    origin = "http://127.0.0.1:" + str(server.server_port)
    thread = Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(proxy={"server":"http://127.0.0.1:9","bypass":"127.0.0.1,localhost"},
                args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1","--disable-background-networking"])
            ctx = browser.new_context(service_workers="block")
            external = []
            ctx.on("request",lambda request: external.append(True) if not request.url.startswith(origin+"/") else None)
            page = ctx.new_page()
            page.goto(origin+"/")
            def fetch_hash(url):
                return page.evaluate("""async url=>{
                  const r=await fetch(url); if(!r.ok)throw Error('Missing asset');
                  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())),v=>v.toString(16).padStart(2,'0')).join('');
                }""",url)
            urls = {}
            for name,site in sites.items():
                urls[name] = {"js":asset_url(site,"owner-pro-restaurant.js"),"css":css_url(site)}
            for kind in ("js","css"):
                assert urls["old"][kind] == urls["before"][kind], "Expected original collision"
                assert expected(sites["old"],urls["old"][kind]) != expected(sites["before"],urls["before"][kind])
                assert fetch_hash(urls["old"][kind]) == expected(sites["old"],urls["old"][kind])
            server.active = "before"
            count = len(server.requests)
            for kind in ("js","css"):
                assert fetch_hash(urls["before"][kind]) == expected(sites["old"],urls["old"][kind])
            assert len(server.requests) == count,"Expected actual stale HTTP cache, not mocked reply"
            checks.append("reproduced two original stale asset cache collisions")
            print("PASS reproduced original Orders JS and restaurant CSS stale bytes in Chromium",flush=True)

            server.active = "new"
            for kind in ("js","css"):
                assert urls["new"][kind] != urls["old"][kind]
                assert fetch_hash(urls["new"][kind]) == expected(sites["new"],urls["new"][kind])
                assert ("new",urls["new"][kind]) in server.requests
            assert asset_url(sites["new"],"owner-pro-core.js") != asset_url(sites["old"],"owner-pro-core.js")
            for file in ("owner-pro-core.js","owner-hospitality.js","owner-pro-settings.js","owner-support-tickets.js","public-presence.js"):
                a,b=asset_url(sites["old"],file),asset_url(sites["new"],file)
                assert expected(sites["old"],a)!=expected(sites["new"],b)
                assert a!=b,file+" changed bytes share cache key"
                assert fetch_hash(b)==expected(sites["new"],b)
            checks.append("all seven changed/affected Owner script and stylesheet URL keys distinct")
            print("PASS corrected Orders JS, dynamic CSS and all affected Owner script cache keys",flush=True)

            # A legacy Owner caller lacked ownerId. Mount the exact actual helper
            # from the old broken candidate, then the fixed one, in independent pages.
            # The server adapter here is synthetic; native claim acceptance remains closed separately.
            async_setup="""async withOwner=>{
                const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
                const owner='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
                const payload={version:1,property_id:id,name:'Synthetic rollback restaurant',
                  business_type:'restaurant',admin:false,
                  hotel:{applicable:false,state:'draft',revision:0,ready:false,published_eligible:false,configured_room_types:0},
                  restaurants:[]};
                window.calls=[];
                const client={rpc:async(name,args)=>{
                  calls.push(name);
                  if(name==='bite_property_public_presence_v1')return {data:payload};
                  if(name==='bite_outlet_claim_status_v1')return {data:{version:1,property_id:id,linked:false,ticket_id:null,status:null}};
                  throw Error('Unexpected mutation');
                }};
                const options={client,propertyId:id,isCurrent:()=>true};
                if(withOwner)options.ownerId=owner;
                BitePublicPresence.mount(document.querySelector('#mount'),options);
            }"""
            def mount(version,with_owner):
                server.active = version
                separate = browser.new_context(service_workers="block")
                separate.on("request",lambda request: external.append(True) if not request.url.startswith(origin+"/") else None)
                p = separate.new_page()
                p.goto(origin+"/")
                p.add_script_tag(url=origin+asset_url(sites[version],"public-presence.js"))
                p.evaluate(async_setup,with_owner)
                expect(p.locator("[data-presence-claim-output]")).to_contain_text("Existing restaurant?")
                return separate,p
            c,p=mount("before",False)
            expect(p.locator('[data-presence-action="request-claim"]')).to_be_visible()
            p.locator('[data-presence-action="request-claim"]').click()
            assert p.evaluate("calls.filter(n=>n==='bite_request_outlet_claim_v1').length")==0
            c.close()
            c,p=mount("new",False)
            expect(p.locator('[data-presence-action="request-claim"]')).to_have_count(0)
            expect(p.locator("[data-presence-claim-output]")).to_contain_text("Reload the Owner workspace")
            assert p.evaluate("calls.filter(n=>n==='bite_request_outlet_claim_v1').length")==0
            c.close()
            c,p=mount("new",True)
            expect(p.locator('[data-presence-action="request-claim"]')).to_be_visible()
            c.close()
            checks.append("mixed legacy Owner mount no dead claim control; valid new caller retains it")
            print("PASS legacy caller mismatch reproduced and fixed; new caller retains review button",flush=True)

            server.active="old"
            for kind in ("js","css"):
                assert fetch_hash(urls["old"][kind]) == expected(sites["old"],urls["old"][kind])
            assert not external
            checks.append("warmed fallback cache kept exact earlier JS/CSS")
            print("PASS previously warmed fallback cache preserved exact earlier asset bytes",flush=True)
            ctx.close()
            browser.close()
    finally:
        server.shutdown()
        thread.join()
out=ROOT/"artifacts"/"p141-owner-cache"
out.mkdir(parents=True,exist_ok=True)
(out/"evidence.json").write_text(json.dumps({"candidate":os.environ["GITHUB_SHA"],"fallback":os.environ["FALLBACK_SHA"],"before":os.environ["BEFORE_SHA"],"checks":checks,"oldSuitesRerun":0,"scope":"local Chromium actual HTTP cache and actual helper with synthetic status replies; cold mixed release cache, host policy, native device and full site acceptance not certified"},indent=2)+"\n")
print("P141_OWNER_CACHE_DELTA_4_PASS",flush=True)
