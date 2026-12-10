"""Exact full Customer website with native local Supabase via scoped test-only same-origin transport; synthetic readiness only."""
import json, os, re, sys, mimetypes
from pathlib import Path
from urllib.parse import urlparse, unquote
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler
from urllib.error import HTTPError
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
state=json.loads(Path(sys.argv[1]).read_text())
phase=sys.argv[2]
assert os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("BITE_OWNER_PRO_DISPOSABLE")=="1" and os.environ.get("BITE_OWNER_PRO_EGRESS_BLOCKED")=="1"
assert state["api"]=="http://127.0.0.1:54321"
origin="http://127.0.0.1:4175"
api=state["api"]
html=(ROOT/"customer.html").read_text()
html,n=re.subn(r"const SUPABASE_URL='[^']+';", "const SUPABASE_URL="+json.dumps(origin)+";",html)
assert n==1
html,n=re.subn(r"const SUPABASE_KEY='[^']+';", "const SUPABASE_KEY="+json.dumps(state["anon"])+";",html)
assert n==1
sdk=(Path(os.environ["RUNNER_TEMP"])/"bite-local-browser-supabase.js").read_bytes()
provider_attempts=[]
ready_calls=[]
native_calls=[]
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None
# Explicitly forward only local Auth/REST/Storage; do not forward browser
# origins, cookies, proxy config or redirect to external destinations.
opener=build_opener(ProxyHandler({}),NoRedirect())
allowed_headers={"apikey","authorization","content-type","accept","prefer","range","range-unit","accept-profile","content-profile","x-client-info","x-supabase-api-version"}
def native_response(r):
    url=r.request.url
    path=urlparse(url).path
    assert url.startswith(origin+"/") and path.startswith(("/auth/v1/","/rest/v1/","/storage/v1/"))
    headers={k:v for k,v in r.request.headers.items() if k.lower() in allowed_headers}
    req=Request(api+url[len(origin):],data=r.request.post_data_buffer,headers=headers,method=r.request.method)
    try:
        response=opener.open(req,timeout=20)
    except HTTPError as e:
        response=e
    with response:
        status=response.status
        body=response.read()
        result_headers={k:v for k,v in response.headers.items() if k.lower() in {"content-type","content-range","range","preference-applied","etag"}}
    native_calls.append((r.request.method,path,status))
    if status>=400:
        code=""
        try:
            value=json.loads(body)
            if isinstance(value,dict):
                code=str(value.get("code",value.get("error_code","")))
        except (ValueError,TypeError):
            pass
        code=re.sub(r"[^A-Za-z0-9_-]","",code)[:60]
        print("NATIVE_HTTP_ERROR",r.request.method,path,status,code,flush=True)
    else:
        print("NATIVE_HTTP",r.request.method,path,status,flush=True)
    r.fulfill(status=status,headers=result_headers,body=body)
with sync_playwright() as pw:
    browser=pw.chromium.launch()
    context=browser.new_context(viewport={"width":390,"height":844},service_workers="block")
    def route(r):
        u=r.request.url
        if u.startswith(origin+"/"):
            path=unquote(urlparse(u).path)
            if path.startswith(("/auth/v1/","/rest/v1/","/storage/v1/")):
                native_response(r)
                return
            if path.startswith("/functions/v1/"):
                if r.request.method=="POST" and path=="/functions/v1/bite-live-create-session" and r.request.post_data_json=={"action":"readiness"}:
                    ready_calls.append(True)
                    r.fulfill(status=200,content_type="application/json",body=json.dumps({"ready":True,"provider":"cashfree","environment":"production"}))
                else:
                    provider_attempts.append(path);r.abort()
                return
            if path in ("/","/customer.html"):
                r.fulfill(status=200,content_type="text/html; charset=utf-8",body=html)
                return
            f=(ROOT/path.lstrip("/")).resolve()
            if ROOT in f.parents and f.is_file() and path.startswith("/assets/"):
                r.fulfill(status=200,content_type=mimetypes.guess_type(f)[0] or "application/octet-stream",body=f.read_bytes())
                return
            r.fulfill(status=404,body="")
        elif u=="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js":
            r.fulfill(status=200,content_type="application/javascript",body=sdk)
        elif u=="https://sdk.cashfree.com/js/v3/cashfree.js":
            r.fulfill(status=200,content_type="application/javascript",body="window.Cashfree=()=>{throw Error('Provider calls forbidden in this QA');};")
        else:
            r.abort()
    context.route("**/*",route)
    page=context.new_page()
    page.set_default_timeout(20000)
    expect.set_options(timeout=15000)
    def report_console(msg):
        if msg.type not in ("error","warning"): return
        # Only emit known error-class/SQLSTATE markers; never dump arguments, tokens or bodies.
        markers=re.findall(r"\b(?:PGRST\d{3}|42P01|42703|42501|40001|TypeError|ReferenceError|Failed to fetch|NetworkError|CORS)\b",msg.text)
        if markers: print("BROWSER_DIAGNOSTIC",msg.type,",".join(markers),flush=True)
    page.on("console",report_console)
    page.on("pageerror",lambda e: print("BROWSER_PAGE_ERROR",re.sub(r"[^A-Za-z]","",str(e.name))[:40],flush=True))
    def direct(rid):
        page.goto(origin+"/customer.html?direct=1&restaurant="+rid,wait_until="domcontentloaded")
    def sign_in():
        result=page.evaluate("""async c=>{const result=await sb.auth.signInWithPassword({email:c.email,password:c.password});return {ok:!result.error&&result.data.user?.id===c.id}}""",state["customer"])
        assert result["ok"],"native browser login failed"
        page.wait_for_function("(id)=>activeCustomerId===id && !window.BiteCustomerExtras?.isRecovering?.()",arg=state["customer"]["id"],timeout=20000)
    if phase=="request":
        page.goto(origin+"/customer.html",wait_until="domcontentloaded")
        expect(page.locator("#restaurantGrid")).to_contain_text(state["visible"]["name"])
        expect(page.locator("#restaurantGrid")).to_contain_text(state["second"]["name"])
        expect(page.locator("#restaurantGrid")).not_to_contain_text(state["hidden"]["name"])
        direct(state["visible"]["rid"])
        expect(page.locator("#restaurantName")).to_have_text(state["visible"]["name"])
        item=page.locator('[data-menu-item-id="'+state["visible"]["menu"]+'"]')
        expect(item).to_be_visible()
        expect(page.locator('[data-menu-item-id="'+state["second"]["menu"]+'"]')).to_have_count(0)
        sign_in()
        item.locator("[data-add]").click()
        page.evaluate("openCheckout()")
        expect(page.locator("#checkoutModal")).to_be_visible()
        page.locator("#checkoutName").fill("Synthetic Customer")
        page.locator("#checkoutPhone").fill("9000000001")
        page.locator('input[name="deliveryMode"][value="pickup"]').check()
        expect(page.locator("#placeOrderBtn")).to_be_enabled()
        page.locator("#placeOrderBtn").click()
        expect(page.locator("#biteOrderConfirmationBanner")).to_contain_text("Waiting for restaurant")
        assert ready_calls
        assert any(path=="/rest/v1/rpc/bite_prepare_checkout_v2" and status<300 for _,path,status in native_calls)
        assert any(path=="/rest/v1/rpc/bite_request_order_confirmation" and status<300 for _,path,status in native_calls)
    elif phase=="approved":
        direct(state["visible"]["rid"])
        expect(page.locator("#restaurantName")).to_have_text(state["visible"]["name"])
        sign_in()
        # Actual authenticated customer reads canonical confirmation; use controller
        # without replaying a prepare request or opening a payment session.
        page.evaluate("""async id=>{window.BiteOrderConfirmation.watch(sb,id,()=>{},new Date().toISOString());await window.BiteOrderConfirmation.refresh(true)}""",state["intent"])
        expect(page.locator("#biteOrderConfirmationBanner")).to_contain_text("Restaurant confirmed")
    elif phase=="paused":
        page.goto(origin+"/customer.html",wait_until="domcontentloaded")
        expect(page.locator("#restaurantGrid")).to_contain_text(state["second"]["name"])
        expect(page.locator("#restaurantGrid")).not_to_contain_text(state["visible"]["name"])
        direct(state["visible"]["rid"])
        expect(page.locator("#restaurantName")).to_have_text("Restaurant unavailable")
        expect(page.locator("#menuItems [data-menu-item-id]")).to_have_count(0)
        expect(page.locator("#cartFloating")).not_to_have_class(re.compile(r"\bshow\b"))
    else:
        raise AssertionError("invalid phase")
    assert any(path=="/rest/v1/rpc/bite_storefront" and status<300 for _,path,status in native_calls), "no real browser storefront response"
    assert not provider_attempts, "unexpected provider/session call: "+str(provider_attempts)
    context.close()
    browser.close()
print("REAL_CUSTOMER_FULL_SHELL_"+phase.upper()+"_PASS; readiness fixture only; no payment")
