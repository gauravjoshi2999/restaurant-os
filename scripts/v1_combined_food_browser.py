"""Exact full Customer website with native local Supabase; synthetic readiness only."""
import json, os, re, sys, mimetypes
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
state=json.loads(Path(sys.argv[1]).read_text())
phase=sys.argv[2]
assert state["api"]=="http://127.0.0.1:54321"
origin="http://127.0.0.1:4175"
api=state["api"]
html=(ROOT/"customer.html").read_text()
html,n=re.subn(r"const SUPABASE_URL='[^']+';", "const SUPABASE_URL="+json.dumps(api)+";",html)
assert n==1
html,n=re.subn(r"const SUPABASE_KEY='[^']+';", "const SUPABASE_KEY="+json.dumps(state["anon"])+";",html)
assert n==1
sdk=(Path(os.environ["RUNNER_TEMP"])/"bite-local-browser-supabase.js").read_bytes()
provider_attempts=[]
ready_calls=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch()
    context=browser.new_context(viewport={"width":390,"height":844},service_workers="block")
    def route(r):
        u=r.request.url
        if u.startswith(origin+"/"):
            path=unquote(urlparse(u).path)
            if path in ("/","/customer.html"):
                r.fulfill(status=200,content_type="text/html; charset=utf-8",body=html)
                return
            f=(ROOT/path.lstrip("/")).resolve()
            if ROOT in f.parents and f.is_file() and path.startswith("/assets/"):
                r.fulfill(status=200,content_type=mimetypes.guess_type(f)[0] or "application/octet-stream",body=f.read_bytes())
                return
            r.fulfill(status=404,body="")
        elif u.startswith(api+"/functions/v1/"):
            hdr={"access-control-allow-origin":origin,"access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"}
            if r.request.method=="OPTIONS":
                r.fulfill(status=204,headers=hdr,body="")
                return
            body=r.request.post_data_json
            if u==api+"/functions/v1/bite-live-create-session" and body=={"action":"readiness"}:
                ready_calls.append(True)
                r.fulfill(status=200,headers=hdr,content_type="application/json",body=json.dumps({"ready":True,"provider":"cashfree","environment":"production"}))
            else:
                provider_attempts.append(urlparse(u).path);r.abort()
        elif u.startswith(api+"/rest/v1/") or u.startswith(api+"/auth/v1/") or u.startswith(api+"/storage/v1/"):
            r.continue_()
        elif u=="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js":
            r.fulfill(status=200,content_type="application/javascript",body=sdk)
        elif u=="https://sdk.cashfree.com/js/v3/cashfree.js":
            r.fulfill(status=200,content_type="application/javascript",body="window.Cashfree=()=>{throw Error('Provider calls forbidden in this QA');};")
        else:
            r.abort()
    context.route("**/*",route)
    page=context.new_page()
    page.set_default_timeout(20000)
    def direct(rid):
        page.goto(origin+"/customer.html?direct=1&restaurant="+rid,wait_until="domcontentloaded")
    def sign_in():
        result=page.evaluate("""async c=>{const result=await sb.auth.signInWithPassword({email:c.email,password:c.password});return {ok:!result.error&&result.data.user?.id===c.id}}""",state["customer"])
        assert result["ok"],"native browser login failed"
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
    assert not provider_attempts, "unexpected provider/session call: "+str(provider_attempts)
    context.close()
    browser.close()
print("REAL_CUSTOMER_FULL_SHELL_"+phase.upper()+"_PASS; readiness fixture only; no payment")
