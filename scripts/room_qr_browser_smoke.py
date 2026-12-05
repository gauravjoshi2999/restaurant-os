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
window.supabase={createClient:()=>({rpc:async(name,args)=>{
 window.__roomCalls.push(name);
 const ok=args.p_token==='""" + TOKEN + """';
 const deny={data:null,error:{code:'42501'}};
 if(name==='bite_room_guest_entry_v1')return ok&&args.p_room==='""" + ROOM + """'?{data:true,error:null}:deny;
 if(!ok)return deny;
 if(name==='bite_room_guest_view_v1')return {data:{property:{name:'Synthetic QA Hotel',phone:''},room_number:'109',bill:{charges:1000,paid:100,balance:900,deposit_held:0},outlets:[],food_enabled:false,services:['water']},error:null};
 if(name==='bite_guest_food_list_v1'||name==='bite_guest_assistance_list_v1')return {data:[],error:null};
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
            check("Current room bill" in page.locator("#biteSmartRoomDialog").inner_text() and "900.00" in page.locator("#biteSmartRoomDialog").inner_text(),f"canonical balance shown at {width}px")
            check(page.evaluate("window.__roomCalls.every(n=>['bite_room_guest_view_v1','bite_guest_food_list_v1','bite_guest_assistance_list_v1'].includes(n))"), f"guest view uses only read RPCs at {width}px")
            page.close()
        browser.close()
finally:
    server.shutdown()
