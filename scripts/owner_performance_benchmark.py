"""Read-only, CI-only measurement of the real Owner runtime on synthetic fixtures.

Do not interpret these timings as production login, API, or Android measurements.
The local fixture stubs database reads; artificial latency is applied to each read
after initial mount. Browser CPU throttling is an approximation, not a device test.
"""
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
MEASURE = """async ({delay, repetitions}) => {
 const q=window.qaOwner,a=q.app,sb=a.ctx.sb;
 const wait=()=>delay?new Promise(resolve=>setTimeout(resolve,delay)):Promise.resolve();
 const paint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 let reads=0;
 const rpc=sb.rpc.bind(sb),prototype=Object.getPrototypeOf(sb.from('restaurants')),then=prototype.then;
 sb.rpc=async (...args)=>{reads++;await wait();return rpc(...args);};
 prototype.then=function(resolve,reject){reads++;return wait().then(()=>then.call(this,resolve,reject));};
 const rows=[];
 try {
   for (const [module,canonical,routes] of [
     ['hotel','bite_owner_pro_hotel_workspace',['hotel','reservations','guest-register']],
     ['restaurant','bite_owner_restaurant_contract_v1',['pos','menu','held-bills']],
     ['operations','owner_operations_workspace',['daily-book','expenses','cashbook']],
     ['shell','bite_owner_professional_preferences',['home','more','language-settings']]
   ]) {
     for(let sample=0;sample<repetitions;sample++){
       a.invalidate(module);
       for (const [i,route] of routes.entries()){
         const before=reads, beforeRpc=q.calls.filter(c=>c.name===canonical).length, start=performance.now();
         await a.go(route,q.routeParams[route]||{});
         const ready=performance.now()-start;
         await paint();
         const elapsed=performance.now()-start, canonicalReads=q.calls.filter(c=>c.name===canonical).length-beforeRpc;
         const main=document.getElementById('biteOwnerProfessional')?.shadowRoot.getElementById('main');
         if(a.view!==route||!a.ready(module)||a._errors[module]||a._pageError||!main||main.scrollWidth>main.clientWidth+1)
           throw Error('Unusable screen: '+route+' '+(a._errors[module]||a._pageError||''));
         if(canonicalReads!==(i===0?1:0))
           throw Error('Unexpected repeated/missing canonical read: '+route+' '+canonicalReads);
         rows.push({module,route,sample,state:i===0?'invalidated':'warm',ready_ms:ready,two_frames_ms:elapsed,reads:reads-before,canonical_reads:canonicalReads});
       }
     }
   }
   return rows;
 } finally {sb.rpc=rpc;prototype.then=then;}
}"""

def main():
    if os.environ.get("CI") != "true":
        raise SystemExit("CI only; synthetic fixture runner, never a production browser.")
    parser=argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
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
                    rows=page.evaluate(MEASURE,{"delay":profile["read_delay_ms"],"repetitions":5})
                    assert len(rows)==60, len(rows)
                    assert not errors, errors
                    assert page.locator("#qa-error").is_hidden()
                    summary={}
                    for state in ("invalidated","warm"):
                        selected=[r for r in rows if r["state"]==state]
                        ready=sorted(r["ready_ms"] for r in selected)
                        frames=sorted(r["two_frames_ms"] for r in selected)
                        summary[state]={"samples":len(selected),"median_ready_ms":round(statistics.median(ready),2),"max_ready_ms":round(max(ready),2),"median_two_frames_ms":round(statistics.median(frames),2),"max_two_frames_ms":round(max(frames),2),"mean_read_calls":round(statistics.mean(r["reads"] for r in selected),2)}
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
    print("PASS: canonical read reuse, route readiness and synthetic navigation measurements.",flush=True)

if __name__=="__main__":
    main()
