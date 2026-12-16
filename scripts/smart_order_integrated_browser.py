"""New Smart Order UI only. Actual Owner modules, synthetic local RPC replies.
Customer ETA rendering uses the exact production markup function, not full site login.
No production origin, credentials, payment or historical browser tests.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from tempfile import TemporaryDirectory
import os
import subprocess
from playwright.sync_api import sync_playwright

assert os.environ.get('GITHUB_ACTIONS') == 'true'
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'artifacts/smart-order-browser'
OUT.mkdir(parents=True,exist_ok=True)
with TemporaryDirectory(prefix='bite-smart-order-') as temp:
    dest=Path(temp)
    subprocess.run(['python',str(ROOT/'scripts/build_owner_pro_browser_qa.py'),str(dest)],check=True)
    fixture=dest/'public/fixture.js'
    source=fixture.read_text()
    anchor=' const calls=[];'
    assert source.count(anchor)==1
    source=source.replace(anchor," rpcFixtures.bite_owner_restaurant_contract_v1.order_eta_adjustment=true;\n"+anchor)
    anchor=' window.qaOwner={hotel,restaurant,operations,calls,access,user,scope,tables,rpcFixtures};'
    assert source.count(anchor)==1
    source=source.replace(anchor,anchor+r"""
 // QA-only simulated server confirmation; the actual native API is tested separately.
 const originalRpc=sb.rpc;
 window.qaOwner.etaCalls=[];
 sb.rpc=async(name,args)=>{
   if(name!=='bite_owner_adjust_preparation_v1')return originalRpc(name,args);
   window.qaOwner.etaCalls.push(structuredClone(args));
   const p=args.p_payload;
   const row=tables.bite_owner_order_preparation.find(x=>x.order_id===p.id);
   if(!row||p.expected_updated_at!==row.updated_at)return {error:{message:'Synthetic stale revision',code:'40001'}};
   if(window.qaOwner.rejectEta)return {error:{message:'Synthetic network failure',code:'QA_NETWORK'}};
   row.eta_minutes=p.eta;row.updated_at=new Date().toISOString();
   return {data:{id:p.id,status:'Preparing',eta_minutes:p.eta,updated_at:row.updated_at},error:null};
 };
 """)
    fixture.write_text(source)
    # Exercise exact customer helper and real CSS on a separate isolated page.
    customer=(ROOT/'customer.html').read_text()
    start=customer.index('// BEGIN BITE CUSTOMER PREPARATION')
    end=customer.index('function biteBuildFullOrderMarkup(',start)
    helper=customer[start:end]
    (dest/'public/eta-customer.html').write_text("""<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><main id="result"></main><script>function safe(s){return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');}\n"""+helper+"""</script>""")
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(dest/'public')))
    Thread(target=server.serve_forever,daemon=True).start()
    base=f'http://127.0.0.1:{server.server_port}'
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            for width in (320,360,390,430):
                page=browser.new_page(viewport={'width':width,'height':900},device_scale_factor=1)
                page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base+'/') else route.abort())
                page.goto(base+'/?embedded=1')
                page.wait_for_function('window.qaOwner?.app && window.qaOwner.app.ready("shell")')
                page.evaluate("async()=>{await qaOwner.app.go('orders')}")
                page.wait_for_function('qaOwner.app.ready("restaurant")')
                prep=page.locator('.r-order').filter(has_text='BITE-1043')
                eta=prep.locator('[data-act="r-order-eta-adjust"]')
                assert eta.count()==1
                assert page.evaluate("()=>{const m=document.getElementById('biteOwnerProfessional').shadowRoot.getElementById('main');return m.scrollWidth<=m.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth+1}")
                # The actual slider DOM and its event handler must open the existing confirm path.
                incoming=page.locator('.r-order').filter(has_text='BITE-1042')
                slider=incoming.locator('input[type=range]')
                slider.focus()
                slider.press('End')
                assert page.locator('form[data-form="r-order-accept"]').count()==0
                slider.press('Home')
                dialog=page.locator('form[data-form="r-order-accept"]')
                dialog.wait_for(state='visible')
                page.keyboard.press('Escape')
                assert dialog.count()==0
                eta.click()
                adjust=page.locator('form[data-form="r-order-eta-adjust"]')
                adjust.wait_for(state='visible')
                assert adjust.locator('input[name=eta]').input_value()=='20'
                adjust.locator('[data-act="r-order-eta-step"]').filter(has_text='+ 5 min').click()
                assert adjust.locator('input[name=eta]').input_value()=='25'
                page.screenshot(path=str(OUT/f'owner-eta-{width}.png'))
                adjust.locator('button[type=submit]').click()
                page.wait_for_function("qaOwner.etaCalls.length===1 && !qaOwner.app.busy && !qaOwner.app.modalOptions")
                assert page.evaluate("qaOwner.etaCalls[0].p_payload.eta")==25
                assert page.evaluate("qaOwner.etaCalls[0].p_payload.expected_updated_at")=='2026-11-30T06:30:00Z'
                eta.click()
                adjust.wait_for(state='visible')
                assert adjust.locator('input[name=eta]').input_value()=='25'
                page.keyboard.press('Escape')
                # Rightward Ready requires confirmation; no synthetic terminal mutation.
                ready=prep.locator('input[type=range]')
                ready.focus()
                ready.press('End')
                page.locator('[data-act="confirm-now"]').wait_for(state='visible')
                page.keyboard.press('Escape')
                # Actual customer projection renderer updates and hides terminal state.
                page.goto(base+'/eta-customer.html')
                page.evaluate("""()=>{const o={id:'synthetic',status:'Preparing'},p={order_id:o.id,eta_minutes:20,ready_at:'2026-12-10T08:00:00Z'};document.querySelector('#result').innerHTML=bitePreparationMarkup(o,p)}""")
                first=page.locator('[data-bite-preparation-estimate]').inner_text()
                page.evaluate("""()=>{document.querySelector('#result').innerHTML=bitePreparationMarkup({id:'synthetic',status:'Preparing'},{order_id:'synthetic',eta_minutes:25,ready_at:'2026-12-10T08:05:00Z'})}""")
                assert page.locator('[data-bite-preparation-estimate]').inner_text()!=first
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
                page.evaluate("""()=>{document.querySelector('#result').innerHTML=bitePreparationMarkup({id:'synthetic',status:'Ready'},{order_id:'synthetic',eta_minutes:25,ready_at:'2026-12-10T08:05:00Z'})}""")
                assert page.locator('[data-bite-preparation-estimate]').count()==0
                print(f'SMART_ORDER_BROWSER PASS {width}px actual Owner DOM + mocked ETA confirmation + customer renderer',flush=True)
                page.close()
            browser.close()
    finally:
        server.shutdown()
print('SMART_ORDER_BROWSER_4_PASS',flush=True)
