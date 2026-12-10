"""New Owner queue-to-native bridge integration only.
Actual Owner modules in Chromium, synthetic scoped server rows and observed native
bridge arguments. No real Android sound, provider request, or production traffic.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from tempfile import TemporaryDirectory
import os
import subprocess
from playwright.sync_api import sync_playwright

assert os.environ.get('GITHUB_ACTIONS')=='true'
ROOT=Path(__file__).resolve().parents[1]
with TemporaryDirectory(prefix='bite-ring-bridge-') as temp:
    dest=Path(temp)
    subprocess.run(['python',str(ROOT/'scripts/build_owner_pro_browser_qa.py'),str(dest)],check=True)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(dest/'public')))
    Thread(target=server.serve_forever,daemon=True).start()
    base=f'http://127.0.0.1:{server.server_port}'
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            context=browser.new_context(viewport={'width':390,'height':900})
            page=context.new_page()
            page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
            page.goto(base+'/?embedded=1')
            page.wait_for_function('window.qaOwner?.app && qaOwner.app.ready("shell")')
            ids=page.evaluate("""()=>{
                const f=qaOwner, row=f.tables.orders.find(x=>x.channel==='Own Platform'&&x.status==='Received');
                if(!row)throw Error('Expected synthetic received order');
                window.bridgeCalls=[];
                window.Capacitor={Plugins:{BiteOwnerPush:{syncPendingOrderRing:async args=>{bridgeCalls.push(structuredClone(args));return {};}}}};
                window.qaRingSound=true;
                f.app.ctx.getOrderSound=()=>window.qaRingSound;
                return {first:row.id,tenant:f.scope.restaurantId,second:'eaf99c2a-c21d-4d12-9f2d-63b48bbd4030'};
            }""")
            def expected(*orders):
                key=ids['tenant']+':'+','.join(sorted(orders)) if orders else ''
                page.wait_for_function("""key=>{
                  const c=window.bridgeCalls?.at(-1);
                  return c?.key===key && (key?Number.isInteger(c.lease_ms)&&c.lease_ms>0&&c.lease_ms<=35000:c.lease_ms===0);
                }""",arg=key,timeout=15000)
            page.evaluate("async()=>{await qaOwner.app.go('orders')}")
            expected(ids['first'])
            print('PASS actual scoped paid queue renews native bridge, excludes Preparing and Ready',flush=True)
            page.evaluate("""async ids=>{
                const f=qaOwner,row=f.tables.orders.find(x=>x.id===ids.first);
                f.tables.orders.push({...row,id:ids.second,order_code:'SYN-RING-SECOND'});
                f.rpcFixtures.bite_owner_order_signals_v1.push({order_id:ids.second,payment_confirmed:false});
                await f.app.refreshOpenOrderQueue();
            }""",ids)
            expected(ids['first'])
            page.evaluate("""async id=>{
                qaOwner.rpcFixtures.bite_owner_order_signals_v1.find(x=>x.order_id===id).payment_confirmed=true;
                await qaOwner.app.refreshOpenOrderQueue();
            }""",ids['second'])
            expected(ids['first'],ids['second'])
            print('PASS refreshed queue excludes unpaid second order until confirmed signal, then renews two',flush=True)
            page.evaluate("""async id=>{
                qaOwner.tables.orders.find(x=>x.id===id).status='Preparing';
                await qaOwner.app.refreshOpenOrderQueue();
            }""",ids['first'])
            expected(ids['second'])
            print('PASS server-projected first accepted order stops only its pending alert; second remains',flush=True)
            context.set_offline(True)
            expected()
            context.set_offline(False)
            page.evaluate("async()=>{await qaOwner.app.refreshOpenOrderQueue()}")
            expected(ids['second'])
            page.evaluate("()=>{window.qaRingSound=false}")
            expected()
            page.evaluate("()=>{window.qaRingSound=true}")
            expected(ids['second'])
            print('PASS network loss and mute stop bridge; fresh scoped queue renews after reconnect/unmute',flush=True)
            page.evaluate("""async id=>{
                qaOwner.tables.orders.find(x=>x.id===id).status='Ready';
                await qaOwner.app.refreshOpenOrderQueue();
            }""",ids['second'])
            expected()
            page.evaluate("""async id=>{
                qaOwner.tables.orders.find(x=>x.id===id).status='Received';
                await qaOwner.app.refreshOpenOrderQueue();
            }""",ids['second'])
            expected(ids['second'])
            page.evaluate("async()=>{await qaOwner.app.go('home')}")
            expected()
            page.evaluate("async()=>{await qaOwner.app.go('orders')}")
            expected(ids['second'])
            page.evaluate("()=>BiteOwnerProfessional.clear()")
            expected()
            print('PASS terminal queue, navigation and workspace destroy send zero lease',flush=True)
            browser.close()
    finally:
        server.shutdown()
print('SMART_ORDER_QUEUE_BRIDGE_5_PASS',flush=True)
