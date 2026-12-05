"""Compare cold, warm and prewarmed POS editor using actual Owner runtime and isolated fixtures."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import statistics
import subprocess
import sys
import tempfile
import threading
import time

from playwright.sync_api import sync_playwright

PROFILES = [
    {"name": "desktop_local", "width": 1280, "cpu_rate": 1, "read_delay_ms": 0},
    {"name": "mobile_simulated_slow", "width": 390, "cpu_rate": 4, "read_delay_ms": 250},
]
MEASURE = """async ({delay, repetitions, fast}) => {
 const q=window.qaOwner,a=q.app,sb=a.ctx.sb;
 const wait=()=>delay?new Promise(resolve=>setTimeout(resolve,delay)):Promise.resolve();
 const paint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 const calls=[],rpc=sb.rpc.bind(sb),prototype=Object.getPrototypeOf(sb.from('restaurants')),then=prototype.then;
 sb.rpc=async (name,...args)=>{calls.push('rpc:'+name);await wait();return rpc(name,...args);};
 prototype.then=function(resolve,reject){calls.push('table:'+this.table);return wait().then(()=>then.call(this,resolve,reject));};
 const rows=[],expected=['menu_categories','menu_items','menu_option_groups','menu_option_choices','menu_item_option_groups','restaurant_tables','restaurant_pos_drafts','restaurant_customers'].map(name=>'table:'+name);
 expected.push('rpc:bite_owner_restaurant_contract_v1','rpc:bite_room_charge_targets');
 const verify=route=>{
   const main=document.getElementById('biteOwnerProfessional')?.shadowRoot.getElementById('main');
   if(a.view!==route||!a.ready('restaurant')||a._errors.restaurant||a._pageError||!main||main.scrollWidth>main.clientWidth+1)
     throw Error('Unusable screen: '+route+' '+(a._errors.restaurant||a._pageError||''));
   if(route==='new-bill'&&(!main.querySelector('.r-menu-grid button[data-act="r-item"]')||!main.querySelector('input[data-input="r-search"]')))
     throw Error('Editor is not actually usable');
 };
 const open=async(state,sample,route='new-bill')=>{
   const before=calls.length,start=performance.now();
   await a.go(route,q.routeParams[route]||{});
   verify(route);
   const ready=performance.now()-start;
   await paint();
   const reads=calls.slice(before);
   rows.push({state,sample,ready_ms:ready,two_frames_ms:performance.now()-start,reads:reads.length,sources:[...new Set(reads)].sort(),menu_count:a.s.restaurant.menu.length,bill_count:a.s.restaurant.bills.length});
   return reads;
 };
 try{
   for(let sample=0;sample<repetitions;sample++){
     await a.go('home');a.invalidate('restaurant');
     const cold=await open('cold_editor',sample);
     if(fast){
       const actual=[...new Set(cold)].sort(),want=[...expected].sort();
       if(JSON.stringify(actual)!==JSON.stringify(want))throw Error('Unexpected cold editor reads: '+JSON.stringify(actual));
     }else if(!cold.includes('table:orders'))throw Error('Baseline must include historical orders');
     await a.go('home');
     if((await open('warm_editor',sample)).length)throw Error('Warm editor should not re-fetch');
     const history=await open('history_after_editor',sample,'pos-history');
     if(fast&&(!history.includes('table:orders')||!history.includes('table:restaurant_order_payments')))throw Error('Editor partial cache hid required history read');
     if(!a.s.restaurant.bills.length)throw Error('Fixture history disappeared');
     if((await open('full_to_editor',sample)).length)throw Error('Fresh full projection should satisfy editor');
     if(fast){
       await a.go('home');a.invalidate('restaurant');
       const start=performance.now(),before=calls.length;
       if(!await a.preloadRoute('new-bill')||a.view!=='home')throw Error('Prefetch did not preserve Home');
       rows.push({state:'prefetch',sample,ready_ms:performance.now()-start,two_frames_ms:null,reads:calls.length-before,sources:[...new Set(calls.slice(before))].sort()});
       if((await open('prefetched_editor',sample)).length)throw Error('Prefetched editor made additional reads');
     }
   }
   return rows;
 }finally{sb.rpc=rpc;prototype.then=then;}
}"""

def main():
    if os.environ.get("CI") != "true":
        raise SystemExit("CI only; synthetic fixture runner, never a production browser.")
    parser=argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--fast",action="store_true")
    args=parser.parse_args()
    root=args.root.resolve()
    sha=subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
    results=[]
    with tempfile.TemporaryDirectory(prefix="bite-perf-") as folder:
        destination=Path(folder)
        subprocess.run([sys.executable,str(root/"scripts/build_owner_pro_browser_qa.py"),str(destination)],check=True)
        server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(destination/"public")))
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        base=f"http://127.0.0.1:{server.server_port}"
        try:
            with sync_playwright() as playwright:
                browser=playwright.chromium.launch()
                for profile in PROFILES:
                    ctx=browser.new_context(viewport={"width":profile["width"],"height":900},device_scale_factor=1)
                    # Block all non-loopback browser requests. There are no production credentials.
                    ctx.route("**/*",lambda route: route.continue_() if route.request.url.startswith(base+"/") else route.abort())
                    page=ctx.new_page()
                    errors=[]
                    page.on("pageerror",lambda error:errors.append(str(error)))
                    cdp=ctx.new_cdp_session(page)
                    cdp.send("Emulation.setCPUThrottlingRate",{"rate":profile["cpu_rate"]})
                    start=time.perf_counter()
                    page.goto(base+"/?embedded=1")
                    page.wait_for_function('window.qaOwner?.app && window.qaOwner.app.ready("shell")',timeout=30000)
                    mount_ms=(time.perf_counter()-start)*1000
                    rows=page.evaluate(MEASURE,{"delay":profile["read_delay_ms"],"repetitions":5,"fast":args.fast})
                    assert len(rows)==(30 if args.fast else 20), len(rows)
                    assert not errors, errors
                    assert page.locator("#qa-error").is_hidden()
                    summary={}
                    for state in sorted({r["state"] for r in rows}):
                        selected=[r for r in rows if r["state"]==state]
                        ready=sorted(r["ready_ms"] for r in selected)
                        frames=sorted(r["two_frames_ms"] for r in selected if r["two_frames_ms"] is not None)
                        summary[state]={"samples":len(selected),"median_ready_ms":round(statistics.median(ready),2),"max_ready_ms":round(max(ready),2),"median_two_frames_ms":round(statistics.median(frames),2) if frames else None,"max_two_frames_ms":round(max(frames),2) if frames else None,"mean_read_calls":round(statistics.mean(r["reads"] for r in selected),2)}
                    result={"profile":profile,"synthetic_mount_ms":round(mount_ms,2),"summary":summary,"samples":rows}
                    results.append(result)
                    print(profile["name"],json.dumps(summary),flush=True)
                    ctx.close()
                browser.close()
        finally:
            server.shutdown()
            server.server_close()
    report={"sha":sha,"scope":"synthetic read-only local Chromium; no production login or mutation; delay after mount","profiles":results}
    args.out.parent.mkdir(parents=True,exist_ok=True)
    args.out.write_text(json.dumps(report,indent=2),encoding="utf-8")
    print("PASS: POS editor actual menu/search readiness, narrow reads, verified warm reuse and history separation.",flush=True)

if __name__=="__main__":
    main()
