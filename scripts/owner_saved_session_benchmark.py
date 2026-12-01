#!/usr/bin/env python3
"""Measure saved-session startup using actual index.html with synthetic transport.

No real login, data, payments, or external requests. CPU throttling and a fixed
delay on the legacy hotel workspace RPC model contention, not an Android device.
Compare the exact deployed pre/post startup commits on the same runner.
"""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import statistics
import subprocess
import sys
import threading
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

INSTRUMENT = """
(function(){
 const factory=window.supabase.createClient;
 window.supabase.createClient=(...args)=>{
  const client=factory(...args),metric=window.__BITE_BOOT_METRIC={hotelReads:0,started:null,ready:null};
  const rpc=client.rpc.bind(client),session=client.auth.getSession.bind(client.auth);
  client.auth.getSession=async(...params)=>{if(metric.started===null)metric.started=performance.now();return session(...params);};
  const from=client.from.bind(client);
  client.from=table=>{
   if(table!=='bite_property_ui_preferences')return from(table);
   return {select:()=>({eq:(key,id)=>({maybeSingle:async()=>({data:key==='property_id'&&id===window.__BITE_HOTEL_QA.property.id?{owner_workspace:'professional',show_housekeeping:false}:null,error:null})})})};
  };
  client.rpc=async(name,params={})=>{
   if(name==='bite_owner_professional_preferences')return {data:{version:1,revision:0,housekeeping:false,preferences:{language:'en'}},error:null};
   if(name==='bite_hotel_workspace'){
    metric.hotelReads++;
    await new Promise(resolve=>setTimeout(resolve,Number(new URLSearchParams(location.search).get('hotel_delay'))||0));
   }
   return rpc(name,params);
  };
  // Capture release of the real startup splash, not just first HTML paint.
  new MutationObserver(()=>{
   if(metric.started!==null&&metric.ready===null&&!document.body.classList.contains('bite-session-check')&&window.BiteOwnerProfessional?.active()){
    metric.ready=performance.now();
    metric.readsAtReady=metric.hotelReads;
   }
  }).observe(document.body,{attributes:true,attributeFilter:['class']});
  return client;
 };
})();
"""

def prepare(root):
    subprocess.run([sys.executable,str(root/'scripts/prepare_completion_preview.py')],check=True)
    base=(root/'dist/qa/owner-flow.html').read_text()
    fixture=(root/'scripts/fixtures/hospitality_backend.js').read_text()
    needle=re.search(r'<script src="assets/owner-hospitality.js\?[^"\n]+"></script>',base).group()
    for mode in ('hotel','hybrid'):
        html=base.replace(needle,f'<script>window.__BITE_HOSPITALITY_TYPE={json.dumps(mode)};</script><script>{fixture}</script>'+needle,1)
        anchor='const sb=window.supabase.createClient('
        assert html.count(anchor)==1,'Unexpected client initialization contract'
        html=html.replace(anchor,INSTRUMENT+'\n'+anchor,1)
        (root/f'dist/qa/startup-{mode}.html').write_text(html)

def measure(browser,base,mode,delay,cpu,repetitions):
    rows=[]
    for _ in range(repetitions):
        ctx=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1)
        ctx.route('**/*',lambda route:route.continue_() if urlsplit(route.request.url).netloc==urlsplit(base).netloc else route.abort())
        page=ctx.new_page()
        errors=[]
        dialogs=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        def dismiss(dialog):
            dialogs.append(dialog.message)
            dialog.dismiss()
        page.on('dialog',dismiss)
        cdp=ctx.new_cdp_session(page)
        cdp.send('Emulation.setCPUThrottlingRate',{'rate':cpu})
        page.goto(f'{base}/qa/startup-{mode}.html?hotel_delay={delay}',wait_until='domcontentloaded',timeout=45000)
        page.wait_for_function("""() => {
          const m=window.__BITE_BOOT_METRIC,a=window.BiteOwnerProfessional?.getApp();
          return m?.ready!==null&&m?.ready!==undefined&&a?.view==='home'&&a.ready('shell')&&!document.body.classList.contains('bite-session-check');
        }""",timeout=30000)
        page.locator('#biteOwnerProfessional .home-tile').first.wait_for(state='visible',timeout=15000)
        row=page.evaluate("""async()=> {
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const m=window.__BITE_BOOT_METRIC,a=window.BiteOwnerProfessional.getApp(),shadow=document.getElementById('biteOwnerProfessional').shadowRoot;
          return {saved_session_ready_ms:m.ready-m.started,saved_session_two_frames_ms:performance.now()-m.started,hotel_reads_at_ready:m.readsAtReady,hotel_reads_after_paint:m.hotelReads,mode:a.s.mode,view:a.view,errors:a._errors,overflow:shadow.getElementById('main').scrollWidth>shadow.getElementById('main').clientWidth+1};
        }""")
        assert row['mode']==mode and row['view']=='home' and not row['overflow'],row
        assert not errors and not dialogs and not any(row['errors'].values()),(errors,dialogs,row)
        assert page.locator('#authScreen').is_hidden()
        rows.append(row)
        ctx.close()
    return rows

def main():
    if os.environ.get('CI')!='true':
        raise SystemExit('CI only. Never point this fixture at a production browser.')
    p=argparse.ArgumentParser()
    p.add_argument('--root',type=Path,required=True)
    p.add_argument('--out',type=Path,required=True)
    p.add_argument('--expected-hotel-reads',type=int,required=True)
    args=p.parse_args()
    root=args.root.resolve()
    sha=subprocess.check_output(['git','-C',str(root),'rev-parse','HEAD'],text=True).strip()
    prepare(root)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root/'dist')))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base=f'http://127.0.0.1:{server.server_port}'
    results=[]
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            for mode in ('hotel','hybrid'):
                for delay,cpu in ((0,1),(250,4)):
                    rows=measure(browser,base,mode,delay,cpu,5)
                    counts=[r['hotel_reads_at_ready'] for r in rows]
                    if mode=='hotel':
                        assert all(n==args.expected_hotel_reads for n in counts),(mode,delay,counts)
                    else:
                        assert all(n>=1 for n in counts),(mode,delay,counts)
                    durations=[r['saved_session_ready_ms'] for r in rows]
                    summary={'mode':mode,'hotel_rpc_delay_ms':delay,'cpu_rate':cpu,'sample_count':len(rows),'hotel_reads_at_ready':counts,'median_saved_session_ready_ms':round(statistics.median(durations),2),'max_saved_session_ready_ms':round(max(durations),2)}
                    print('STARTUP',json.dumps(summary),flush=True)
                    results.append({'summary':summary,'samples':rows})
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    args.out.parent.mkdir(parents=True,exist_ok=True)
    args.out.write_text(json.dumps({'sha':sha,'scope':'local synthetic saved-session startup; actual Owner markup; no production or physical device','profiles':results},indent=2))
    print('PASS: actual Owner startup rendered, scope and overflow checked, expected hotel workspace read counts verified.',flush=True)

if __name__=='__main__':
    main()
