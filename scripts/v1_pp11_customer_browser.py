"""Exact customer stay dialog and production JS, native local HTTP (no mocked RPC results)."""
import json
import re
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
state = json.loads(Path(sys.argv[1]).read_text())
phase = sys.argv[2]
assert state["api"] == "http://127.0.0.1:54321"
origin = state["api"]
page_source = (ROOT / "customer.html").read_text()
entry = re.search(r'<div class="bite-stay-entry">.*?</div>', page_source).group()
dialog_html = re.search(r'<dialog id="biteStayBooking".*?</dialog>', page_source, re.S).group()
fixture = '<meta name="viewport" content="width=device-width,initial-scale=1">' + entry + dialog_html

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for index, actor in enumerate(state["actors"]):
        context = browser.new_context(viewport={"width": 390, "height": 800}, service_workers="block")
        def route_request(route):
            url = route.request.url
            if url.startswith(origin + "/qa-pp11?"):
                route.fulfill(status=200, content_type="text/html", body=fixture)
            elif url.startswith(origin + "/rest/v1/rpc/"):
                route.continue_()
            else:
                route.abort()
        context.route("**/*", route_request)
        page = context.new_page()
        page.goto(origin + "/qa-pp11?stay_property=" + state["property"])
        page.add_style_tag(path=str(ROOT / "assets/customer-stay-booking.css"))
        # This bridge adapts the exact Supabase-js interface to real native REST;
        # it supplies only the synthetic session created by actual Auth login.
        page.add_script_tag(content="const __qa=" + json.dumps({"anon":state["anon"],"actor":actor}) + ";" + """
const sb = {
 auth: {getSession: async () => ({data:{session:{user:{id:__qa.actor.id}}}}),onAuthStateChange(){}},
 rpc: async (name,args) => {
  const response=await fetch('/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:__qa.anon,Authorization:'Bearer '+__qa.actor.token,'Content-Type':'application/json'},body:JSON.stringify(args||{})});
  const raw=await response.text();
  const data=raw?JSON.parse(raw):null;
  return response.ok?{data}:{error:data};
 }
};
function showAuth(){throw Error('Unexpected sign-in request')}
function openAccountView(){throw Error('Unexpected support navigation')}
""")
        page.add_script_tag(path=str(ROOT / "assets/customer-stay-booking.js"))
        dialog = page.get_by_role("dialog")
        expect(dialog).to_be_visible()
        history = dialog.locator("[data-stay-history]")
        dialog.locator('[name="arrival"]').fill(state["date"]["arrival"])
        dialog.locator('[name="departure"]').fill(state["date"]["departure"])
        dialog.get_by_role("button", name="Find rooms").click()
        if phase == "request":
            dialog.get_by_role("button", name="Request this room").click()
            dialog.get_by_label("Guest name").fill("Synthetic PP11 Guest " + str(index))
            dialog.get_by_label("Mobile number").fill("900000001" + str(index))
            dialog.get_by_role("button", name="Send booking request").click()
            expect(dialog.get_by_role("status")).to_contain_text("Request sent")
            expect(history).to_contain_text("Awaiting hotel confirmation")
        else:
            expect(dialog.get_by_role("status")).to_contain_text("No rooms are available")
            expect(dialog.get_by_role("button", name="Request this room")).to_have_count(0)
            if actor["id"] == state["winner"]:
                expect(history).to_contain_text("Confirmed total")
                expect(history).to_contain_text("Confirmed")
                expect(history.get_by_role("button",name="Withdraw request")).to_have_count(0)
            else:
                expect(history).to_contain_text("Awaiting hotel confirmation")
                expect(history).not_to_contain_text("Confirmed total")
                history.get_by_role("button",name="Withdraw request").click()
                expect(history).to_contain_text("Withdrawn")
        context.close()
    browser.close()
print("REAL_CUSTOMER_DIALOG_HTTP_"+phase.upper()+"_PASS")
