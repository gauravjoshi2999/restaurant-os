#!/usr/bin/env python3
"""Actual packaged QR pixels decoded by OpenCV, Chromium guest flow with synthetic RPCs only."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import partial
from threading import Thread
from urllib.parse import urlencode, urlsplit
import cv2
import numpy as np
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "dist/site"
ROOM = "10000000-0000-4000-8000-000000000001"
TOKEN = "a" * 64
BAD = "b" * 64
MOCK = """
window.__roomCalls=[];
window.__foodRows=[];
window.__foodMode='disabled';
window.__serviceRows=[];
window.__serviceAttempts=[];
window.supabase={createClient:()=>({rpc:async(name,args)=>{
 window.__roomCalls.push(name);
 const ok=args.p_token==='""" + TOKEN + """';
 const deny={data:null,error:{code:'42501'}};
 if(name==='bite_room_guest_entry_v1')return ok&&args.p_room==='""" + ROOM + """'?{data:true,error:null}:deny;
 if(!ok)return deny;
 if(name==='bite_room_guest_view_v1'){
  const enabled=window.__foodMode!=='disabled';
  const choices=window.__foodMode==='missing-choice'?[]:[{id:'milk',name:'Milk',price_delta:5}];
  const outlets=enabled?[{id:'hotel-restaurant',name:'Hotel restaurant',menu:[{id:'tea',name:'Tea',price:20,option_groups:[]},{id:'coffee',name:'Coffee',price:30,option_groups:[{name:'Additions',min_select:0,max_select:1,choices}]}]}]:[];
  return {data:{property:{name:'Synthetic QA Hotel',phone:''},room_number:'109',bill:{charges:1000,paid:100,balance:900,deposit_held:0},outlets,food_enabled:enabled,services:['water','checkout']},error:null};
 }
 if(name==='bite_guest_food_list_v1')return {data:window.__foodRows,error:null};
 if(name==='bite_guest_assistance_list_v1')return {data:window.__serviceRows,error:null};
 if(name==='bite_guest_assistance_submit_v1'){
  if(!['water','checkout'].includes(args.p_service)||!args.p_request)throw Error('Invalid synthetic service request');
  window.__serviceAttempts.push({key:args.p_request,service:args.p_service,note:args.p_note});
  let row=window.__serviceRows.find(x=>x.request_key===args.p_request);
  if(!row){
   row={id:args.p_request,request_key:args.p_request,service:args.p_service,note:args.p_note,status:'requested'};
   window.__serviceRows.push(row);
   // Server durably recorded first request but its response was lost.
   if(args.p_service==='water')throw Error('Synthetic response lost');
  }
  return {data:row,error:null};
 }
 throw Error('Unexpected RPC '+name);
}})};
"""
def decode(png):
    im = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_GRAYSCALE)
    assert im is not None
    for factor in (1, 2, 3):
        scaled = cv2.resize(im, None, fx=factor, fy=factor, interpolation=cv2.INTER_NEAREST)
        padded = cv2.copyMakeBorder(scaled, 20, 20, 20, 20, cv2.BORDER_CONSTANT, value=255)
        value, _, _ = cv2.QRCodeDetector().detectAndDecode(padded)
        if value:
            return value
    raise AssertionError("Rendered room QR could not be decoded")

def check(value, message):
    assert value, message
    print("PASS:", message)

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT)))
Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}/"
expected = base + "room-guest.html#room-entry=" + ROOM
card = base + "room-qr-card.html#" + urlencode({"room-entry":ROOM,"label":"Room 109"})
try:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        for width in (320,360,390,430):
            page = browser.new_page(viewport={"width":width,"height":820})
            def intercept(route):
                url = urlsplit(route.request.url)
                if url.hostname == "127.0.0.1":
                    route.continue_()
                elif url.hostname == "cdn.jsdelivr.net" and "supabase-js" in url.path:
                    route.fulfill(status=200,content_type="application/javascript",body=MOCK)
                else:
                    route.abort()
            page.route("**/*",intercept)
            page.goto(card)
            page.locator("#print:enabled").wait_for()
            check(page.locator("#qr canvas").count()>0, f"local QR encoder renders at {width}px")
            payload = decode(page.locator(".quiet").screenshot())
            check(payload==expected, f"actual rendered QR pixels decode to room identity only at {width}px")
            check(page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), f"card fits {width}px")
            page.goto(payload)
            page.locator("#entryForm").wait_for()
            check(page.evaluate("window.__roomCalls.length===0"), f"scan alone makes no guest RPC at {width}px")
            page.locator("input[name=access]").fill(BAD)
            page.get_by_role("button",name="Verify guest access").click()
            page.wait_for_function("document.getElementById('entryStatus').textContent.includes('Access unavailable')")
            check(page.evaluate("window.__roomCalls.join(',')==='bite_room_guest_entry_v1'"), f"wrong token cannot load private guest data at {width}px")
            page.locator("input[name=access]").fill(TOKEN)
            page.get_by_role("button",name="Verify guest access").click()
            page.locator("#biteSmartRoomDialog").wait_for()
            page.wait_for_function("document.querySelector('[data-sr-status]').textContent==='Hotel access verified.'")
            check("Synthetic QA Hotel" in page.locator("#biteSmartRoomDialog").inner_text(),f"verified stay opens guest-only portal at {width}px")
            check("Room 109" in page.locator("#biteSmartRoomDialog").inner_text(),f"verified room shown at {width}px")
            nav = page.locator(".sr-nav")
            check(nav.locator("svg").count()==4, f"hotel-only navigation exposes four icon tabs at {width}px")
            nav.get_by_role("button",name="My stay").click()
            check("Current room bill" in page.locator("#biteSmartRoomDialog").inner_text() and "900.00" in page.locator("#biteSmartRoomDialog").inner_text(),f"canonical balance shown at {width}px")
            check(page.evaluate("window.__roomCalls.every(n=>['bite_room_guest_view_v1','bite_guest_food_list_v1','bite_guest_assistance_list_v1'].includes(n))"), f"guest view uses only read RPCs at {width}px")
            check(page.locator("#biteSRRestaurant").count()==0 and page.get_by_role("heading",name="My food requests").count()==0, f"P092 hotel-only guest has no empty food section at {width}px")
            # Refresh must keep the unsubmitted service details without sending a request.
            nav.get_by_role("button",name="Services").click()
            page.locator("#biteSRService").select_option("checkout")
            page.locator("#biteSRServiceNote").fill("Unsent draft")
            nav.get_by_role("button",name="Orders").click()
            page.get_by_role("button",name="Refresh",exact=True).click()
            page.wait_for_function("document.querySelector('[data-sr-status]').textContent==='Hotel access verified.'")
            nav.get_by_role("button",name="Services").click()
            check(page.locator("#biteSRService").input_value()=="checkout" and page.locator("#biteSRServiceNote").input_value()=="Unsent draft", f"P098/P101 refresh preserves unsent service selection and note at {width}px")
            check(page.evaluate("window.__serviceAttempts.length===0 && window.__serviceRows.length===0"), f"P098/P101 refresh sends no service request at {width}px")
            page.locator("#biteSRService").select_option("water")
            page.locator("#biteSRServiceNote").fill("Two bottles")
            page.get_by_role("button",name="Send service request").click()
            page.wait_for_function("document.querySelector('[data-sr-status]').textContent.includes('Request outcome is unknown')")
            page.get_by_role("button",name="Retry same request").click()
            page.wait_for_function("document.querySelector('[data-sr-status]').textContent==='Hotel access verified.'")
            check(page.evaluate("window.__serviceAttempts.length===2 && window.__serviceRows.length===1 && window.__serviceAttempts[0].key===window.__serviceAttempts[1].key && window.__serviceAttempts[1].note==='Two bottles'"), f"P098 lost response retries identical water key without duplicate task at {width}px")
            check("Drinking water" in page.locator("#biteSmartRoomDialog article").inner_text() and "No charge" in page.locator("#biteSmartRoomDialog article").inner_text(),f"P098 water status and no charge visible at {width}px")
            nav.get_by_role("button",name="Services").click()
            page.locator("#biteSRService").select_option("checkout")
            page.get_by_role("button",name="Send service request").click()
            page.wait_for_function("document.querySelector('[data-sr-status]').textContent==='Hotel access verified.'")
            check(page.evaluate("window.__serviceRows.length===2 && window.__serviceRows[1].service==='checkout' && window.__serviceRows[1].status==='requested'"), f"P101 checkout remains a reception request at {width}px")
            nav.get_by_role("button",name="My stay").click()
            check("Room 109" in page.locator("#biteSmartRoomDialog").inner_text() and "Active stay" in page.locator("#biteSmartRoomDialog").inner_text() and "900.00" in page.locator("#biteSmartRoomDialog").inner_text(), f"P098/P101 room remains active and balance unchanged at {width}px")
            check(page.evaluate("window.__roomCalls.every(n=>['bite_room_guest_view_v1','bite_guest_food_list_v1','bite_guest_assistance_list_v1','bite_guest_assistance_submit_v1'].includes(n))"), f"P098/P101 no financial or occupancy mutation RPC at {width}px")
            page.evaluate("window.__foodRows=[{id:'synthetic-previous-food',status:'completed',posted:true,quoted_total:40,items:[{quantity:1,item_name:'Tea'}]}]")
            nav.get_by_role("button",name="Orders").click()
            page.get_by_role("button",name="Refresh",exact=True).click()
            page.get_by_text("Tea",exact=False).wait_for()
            check("Tea" in page.locator("#biteSmartRoomDialog").inner_text() and page.locator("#biteSRRestaurant").count()==0, f"P092 existing food history remains visible without new ordering at {width}px")
            # P093: a refresh must retain an unsubmitted food draft only while the authoritative selection remains valid.
            page.evaluate("window.__foodMode='enabled'")
            nav.get_by_role("button",name="Orders").click()
            page.get_by_role("button",name="Refresh",exact=True).click()
            nav.get_by_role("button",name="Food").click()
            check(nav.locator("svg").count()==5, f"hybrid navigation exposes all five tabs at {width}px")
            page.locator("#biteSRItem").wait_for()
            page.locator("#biteSRItem").select_option("coffee")
            page.locator("#biteSRQuantity").fill("2")
            page.locator("#biteSRNote").fill("Less sugar")
            page.locator('[data-choice][value="milk"]').check()
            page.evaluate("window.__foodDraftReadStart=window.__roomCalls.length")
            nav.get_by_role("button",name="Orders").click()
            page.get_by_role("button",name="Refresh",exact=True).click()
            page.wait_for_function("document.querySelector('[data-sr-status]').textContent==='Hotel access verified.'")
            nav.get_by_role("button",name="Food").click()
            check(page.locator("#biteSRItem").input_value()=="coffee" and page.locator("#biteSRQuantity").input_value()=="2" and page.locator("#biteSRNote").input_value()=="Less sugar" and page.locator('[data-choice][value="milk"]').is_checked(), f"P093 refresh preserves unsent food item, quantity, options and note at {width}px")
            page.evaluate("window.__foodMode='missing-choice'")
            nav.get_by_role("button",name="Orders").click()
            page.get_by_role("button",name="Refresh",exact=True).click()
            page.wait_for_function("document.querySelector('[data-sr-status]').textContent.includes('Menu changed')")
            nav.get_by_role("button",name="Food").click()
            check(page.locator("#biteSRQuantity").input_value()=="1" and page.locator("#biteSRNote").input_value()=="" and page.locator("[data-choice]:checked").count()==0, f"P093 removed option requires a new review at {width}px")
            check(page.evaluate("window.__roomCalls.slice(window.__foodDraftReadStart).every(n=>['bite_room_guest_view_v1','bite_guest_food_list_v1','bite_guest_assistance_list_v1'].includes(n))"), f"P093 refresh makes no quote, payment or food-submit RPC at {width}px")
            page.close()
        browser.close()
finally:
    server.shutdown()
