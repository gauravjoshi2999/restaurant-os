"""P141: stale loaded guest UI, current site, real browser cache and QR-safe fallback.
Only loopback static and native Data API; no hosted project, real data or provider.
"""
import json
import mimetypes
import os
import re
import subprocess
import sys
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.error import HTTPError
from urllib.parse import urlsplit, unquote
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
state=json.loads(Path(sys.argv[1]).read_text())
assert os.environ["GITHUB_ACTIONS"]=="true" and os.environ["BITE_OWNER_PRO_DISPOSABLE"]=="1"
assert os.environ["BITE_OWNER_PRO_EGRESS_BLOCKED"]=="1"
assert state["api"]=="http://127.0.0.1:54321"
sites={name:(ROOT/path).resolve() for name,path in {
    "cached":"cached-source/dist/site","candidate":"dist/site","fallback":"fallback-source/dist/site"}.items()}
revisions={"cached":os.environ["CACHED_SHA"],"candidate":os.environ["GITHUB_SHA"],"fallback":os.environ["FALLBACK_SHA"]}
for name,site in sites.items():
    assert json.loads((site/"bite-deploy-version.json").read_text())=={"sha":revisions[name]}
    for p in ("room-guest.html","assets/room-qr-entry.js","assets/customer-smart-room.js"):
        assert (site/p).is_file(), "Incompatible QR fallback"
def asset_hash(name,path):
    return sha256((sites[name]/path).read_bytes()).hexdigest()
assert asset_hash("cached","assets/customer-smart-room.js")!=asset_hash("candidate","assets/customer-smart-room.js")
assert asset_hash("fallback","assets/customer-smart-room.js")==asset_hash("candidate","assets/customer-smart-room.js")
sdk=(Path(os.environ["RUNNER_TEMP"])/"bite-local-browser-supabase.js").read_bytes()
allowed={"bite_room_guest_entry_v1","bite_room_guest_view_v1","bite_room_guest_quote_v1",
         "bite_guest_food_list_v1","bite_guest_food_submit_v1",
         "bite_guest_assistance_list_v1","bite_guest_assistance_submit_v1"}
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None
opener=build_opener(ProxyHandler({}),NoRedirect())

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass
    def reply(self, code, data, typ, cache="no-store"):
        self.send_response(code)
        self.send_header("Content-Type",typ)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control",cache)
        self.send_header("Referrer-Policy","no-referrer")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError):
            pass
    def do_GET(self):
        url=urlsplit(self.path)
        path=unquote(url.path)
        if path=="/__local_sdk.js":
            return self.reply(200,sdk,"application/javascript")
        if not path.startswith("/restaurant-os/"):
            return self.reply(404,b"","text/plain")
        selected=self.server.active
        site=sites[selected]
        p=(site/path[len("/restaurant-os/"):]).resolve()
        if site not in p.parents or not p.is_file():
            return self.reply(404,b"","text/plain")
        body=p.read_bytes()
        if p==site/"room-guest.html":
            html=body.decode("utf-8")
            html,n=re.subn(r"window\.supabase\.createClient\('[^']+','[^']+',",
                "window.supabase.createClient("+json.dumps(self.server.origin)+","+json.dumps(state["anon"])+",",html)
            assert n==1
            cdn="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js"
            assert html.count(cdn)==1
            body=html.replace(cdn,"/__local_sdk.js").encode("utf-8")
        # Only versioned static JS is cacheable. No guest data is cached.
        cache="public, max-age=3600" if p.suffix==".js" and url.query.startswith("v=") else "no-store"
        self.server.files.append((selected,path,url.query))
        self.reply(200,body,mimetypes.guess_type(p)[0] or "application/octet-stream",cache)
    def do_POST(self):
        path=urlsplit(self.path).path
        if self.path!=path or not path.startswith("/rest/v1/rpc/") or path.split("/")[-1] not in allowed:
            return self.reply(403,b'{"error":"local RPC allowlist"}',"application/json")
        if self.headers.get("apikey")!=state["anon"] or self.headers.get("authorization")!="Bearer "+state["anon"]:
            return self.reply(403,b'{"error":"guest credentials only"}',"application/json")
        n=int(self.headers.get("Content-Length","0"))
        if not 0<n<=100000:
            return self.reply(400,b"{}","application/json")
        body=self.rfile.read(n)
        req=Request(state["api"]+path,data=body,method="POST",headers={
            "apikey":state["anon"],"Authorization":"Bearer "+state["anon"],"Content-Type":"application/json"})
        try:
            response=opener.open(req,timeout=20)
        except HTTPError as e:
            response=e
        with response:
            data=response.read()
            self.server.calls.append((path.split("/")[-1],response.status))
            self.reply(response.status,data,response.headers.get("Content-Type","application/json"))

with ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
    server.origin="http://127.0.0.1:"+str(server.server_port)
    server.active="cached"
    server.files=[]
    server.calls=[]
    thread=Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try:
        with sync_playwright() as pw:
            # Do not route requests in Playwright: routing disables the real browser HTTP cache.
            # Non-loopback traffic is sent to an unusable local proxy and DNS is disabled.
            browser=pw.chromium.launch(proxy={"server":"http://127.0.0.1:9","bypass":"127.0.0.1,localhost"},
                args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1","--disable-background-networking"])
            ctx=browser.new_context(viewport={"width":390,"height":844},service_workers="block")
            older=browser.new_context(viewport={"width":390,"height":844},service_workers="block")
            external=[]
            for context in (ctx,older):
                context.on("request",lambda request: external.append(True) if not request.url.startswith(server.origin+"/") else None)
            expect.set_options(timeout=20000)
            printed=server.origin+"/restaurant-os/room-guest.html#room-entry="+state["room"]
            def status(page):
                return page.locator("[data-sr-status]")
            def content(page):
                return page.locator("[data-sr-content]")
            def open_printed(context):
                page=context.new_page()
                page.set_default_timeout(20000)
                page.goto(printed,wait_until="domcontentloaded")
                expect(page.locator("#entryForm")).to_be_visible()
                page.locator("#entryForm input[name=access]").fill(state["token"])
                page.locator("#entryForm button").click()
                expect(status(page)).to_have_text("Hotel access verified.")
                expect(content(page)).to_contain_text(state["name"])
                expect(content(page)).to_contain_text(state["roomNumber"])
                expect(content(page)).to_contain_text("Current room bill")
                return page
            def check_request(page):
                page.bring_to_front()
                expect(status(page)).to_have_text("Hotel access verified.")
                expect(content(page)).to_contain_text(state["note"])
                expect(content(page)).to_contain_text("Current room bill")
                assert content(page).get_by_text(state["note"],exact=True).count()==1
            def check_version(page,name):
                result=page.evaluate("async()=>await (await fetch('/restaurant-os/bite-deploy-version.json',{cache:'no-store'})).json()")
                assert result=={"sha":revisions[name]}
            old=open_printed(older)
            check_version(old,"cached")
            old.evaluate("window.__p141LoadedBeforeSwitch=true")
            old.locator("#biteSRService").select_option("water")
            old.locator("#biteSRServiceNote").fill(state["note"])
            old.locator('[data-sr="service"]').click()
            check_request(old)
            print("PASS distinct older loaded guest UI posted one native free request",flush=True)

            server.active="candidate"
            current=open_printed(ctx)
            check_version(current,"candidate")
            check_request(current)
            old.bring_to_front()
            expect(status(old)).to_have_text("Hotel access verified.")
            old.locator('[data-sr="refresh"]').click()
            check_request(old)
            assert old.evaluate("window.__p141LoadedBeforeSwitch===true")
            print("PASS old loaded JS and exact candidate read the same pending request without reload of old page",flush=True)

            current.bring_to_front()
            server.active="fallback"
            before=len([x for x in server.files if x[1].endswith("/customer-smart-room.js")])
            fallback=open_printed(ctx)
            check_version(fallback,"fallback")
            check_request(fallback)
            cache_entries=fallback.evaluate("""()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('/customer-smart-room.js?v=')).map(e=>({transfer:e.transferSize,body:e.decodedBodySize}))""")
            assert cache_entries and any(x["transfer"]==0 and x["body"]>0 for x in cache_entries), "No real cached JS response observed"
            after=len([x for x in server.files if x[1].endswith("/customer-smart-room.js")])
            assert after==before,"Fallback JS should be the same versioned cached bytes"
            print("PASS QR-compatible fallback opened through unchanged printed path with actual Chromium cached JS",flush=True)

            subprocess.run(["node","scripts/smart_room_cached_rollback_native.mjs",sys.argv[2],"checkout",sys.argv[1]],cwd=ROOT,check=True,timeout=45)
            for page in (old,current,fallback):
                page.bring_to_front()
                expect(page.locator('[data-sr="refresh"]')).to_be_visible()
                page.locator('[data-sr="refresh"]').click()
                expect(status(page)).to_contain_text("expired or revoked")
                expect(content(page)).not_to_contain_text("Current room bill")
                expect(content(page)).not_to_contain_text(state["note"])
                expect(page.locator('[data-sr="service"]')).to_have_count(0)
            assert old.evaluate("window.__p141LoadedBeforeSwitch===true")
            assert sum(1 for name,code in server.calls if name=="bite_guest_assistance_submit_v1" and code<300)==1
            assert any(name=="bite_room_guest_view_v1" and code in (401,403) for name,code in server.calls)
            assert not external,"Unexpected non-loopback browser request"
            print("PASS checkout denied cached old and current/fallback UIs; private bill and mutation controls cleared",flush=True)
            older.close()
            ctx.close()
            browser.close()
    finally:
        server.shutdown()
        thread.join()
