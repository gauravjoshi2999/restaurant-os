/* Targeted Website First callback recovery. No network, credentials or payment transactions. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../customer.html',import.meta.url),'utf8');
const js=['bite-live-checkout-return-handler','bite-cashfree-return-handler'].map(id=>{
 const start=html.indexOf('<script id="'+id+'">');
 assert.ok(start>=0);
 return html.slice(start+('<script id="'+id+'">').length,html.indexOf('</script>',start));
}).join('\n');
const uuid='12345678-1234-1234-1234-123456789abc';
const live='bite_return_reference_v1_live',legacy='bite_return_reference_v1_legacy';
const cf='bite_'+uuid.replaceAll('-','');
let checks=0;
function eq(a,b){assert.deepEqual(a,b);checks++;}
function harness(path,opts={}){
 const storage=opts.storage??new Map(),calls=[],notices=[],timers=[];
 const location={href:'https://biteos.pages.dev'+path};
 const history={replaceState(_,__,route){location.href=new URL(route,location.href).href;}};
 const elements=new Map();
 for(const id of ['biteReturnStatusLive','biteReturnStatusLegacy']){
   const message={textContent:''},button={hidden:true,disabled:false,addEventListener(_,fn){this.click=fn;}};
   let hidden=true;
   const notice={children:[message,button],get hidden(){return hidden;},set hidden(v){hidden=v;if(!v&&!notices.includes(this))notices.push(this);}};
   for(const [key,element] of [[id,notice],[id+'Message',message],[id+'Retry',button]]){
     assert.ok(html.includes('id="'+key+'"'),'Inline status must exist in the actual document');
     elements.set(key,element);
   }
 }
 const document={createElement(){throw Error('Never create an additional payment popup');},body:{appendChild(){throw Error('Never append an additional payment popup');}},getElementById:id=>elements.get(id)||null};
 let result=opts.result??{data:{status:'awaiting_payment'}};
 const sb={auth:{getSession:async()=>({data:{session:ctx.activeCustomerId?{user:{id:ctx.activeCustomerId}}:null}})},functions:{invoke:async(slug,arg)=>{
   calls.push([slug,JSON.parse(JSON.stringify(arg))]);
   assert.ok(['bite-live-verify-checkout','cashfree-verify-order'].includes(slug));
   return typeof result==='function'?await result():result;
 }}};
 const ctx={URL,location,history,document,sb,window:{BiteCustomerExtras:{showPaymentVerifiedNotice(){},renderPendingPaymentBanner(){},savePendingCheckout(){}},BiteCheckoutUX:{}},activeCustomerId:opts.user??null,bitePaymentAccountSequence:0,pendingLiveCheckout:null,checkoutRequestKey:null,checkoutQuotedTotal:null,appliedCheckoutCoupon:null,syncCheckoutPaymentButton(){},finishVerifiedCheckout:async()=>{},sessionStorage:{getItem(k){if(opts.unavailable)throw Error('disabled');return storage.get(k)??null;},setItem(k,v){if(opts.unavailable)throw Error('disabled');storage.set(k,v);},removeItem(k){if(opts.unavailable)throw Error('disabled');storage.delete(k);}},setTimeout(fn,ms){if(ms<1000)timers.push(fn);},console};
 vm.runInNewContext(js,ctx);
 async function flush(){let n=0;while(timers.length){if(++n>30)throw Error('timer loop');timers.shift()();await new Promise(r=>setImmediate(r));}await new Promise(r=>setImmediate(r));}
 function login(user){ctx.activeCustomerId=user;ctx.bitePaymentAccountSequence++;ctx.window.BitePaymentReturnRecovery.schedule();}
 return {storage,calls,notices,ctx,location,flush,login,result(r){result=r;}};
}
// No session: store the valid reference, clean only matching query parameters; no API call.
const a=harness('/restaurant-os/customer?live_checkout_return='+uuid+'&r=keep#keep');
await a.flush();
eq(a.storage.get(live),uuid);eq(a.calls.length,0);eq(a.location.href,'https://biteos.pages.dev/restaurant-os/customer?r=keep#keep');
assert.match(a.notices[0].children[0].textContent,/Sign in/);checks++;
// Same-origin OAuth navigation (callback query is absent); new document recovers only the reference.
const b=harness('/restaurant-os/customer',{storage:a.storage,user:'original',result:{data:{status:'activated',order_id:'existing-order'}}});
await b.flush();
eq(b.calls,[['bite-live-verify-checkout',{body:{intent_id:uuid}}]]);eq(b.storage.has(live),false);eq(b.notices[0].children[1].hidden,true);
// Same-page login, wrong user or temporary verification error: don't lose ref; manually retry.
const c=harness('/restaurant-os/customer?cashfree_return=1&order_id='+cf+'&r=keep');
await c.flush();eq(c.storage.get(legacy),uuid);eq(c.calls.length,0);eq(new URL(c.location.href).search,'?r=keep');
c.result({error:Error('not authorized')});c.login('wrong-account');await c.flush();
eq(c.calls.length,1);eq(c.storage.get(legacy),uuid);
c.result({data:{status:'pending',verified:false}});c.login('original');await c.flush();
eq(c.calls.length,2);eq(c.storage.get(legacy),uuid);
c.result({data:{status:'paid',verified:true}});c.notices[0].children[1].click();await c.flush();
eq(c.calls.length,3);eq(c.storage.has(legacy),false);
// An interrupted auth session or account switch cannot apply late results to the new account.
let resolve;
const d=harness('/restaurant-os/customer?live_checkout_return='+uuid,{user:'old',result:()=>new Promise(r=>resolve=r)});
await d.flush();eq(d.calls.length,1);d.ctx.activeCustomerId=null;d.ctx.bitePaymentAccountSequence++;
resolve({data:{status:'activated',order_id:'existing-order'}});await d.flush();
eq(d.storage.get(live),uuid);eq(d.notices[0].children[1].hidden,false);
// Storage disabled: keep reference in URL and allow same-page recovery.
const e=harness('/restaurant-os/customer?live_checkout_return='+uuid+'&r=keep',{unavailable:true});
await e.flush();eq(e.calls.length,0);eq(new URL(e.location.href).searchParams.get('live_checkout_return'),uuid);
e.result({data:{status:'activated',order_id:'existing-order'}});e.login('original');await e.flush();
eq(e.calls.length,1);eq(new URL(e.location.href).search,'?r=keep');
// A malformed callback or invalid stored reference cannot make API requests.
const f=harness('/restaurant-os/customer?live_checkout_return=invalid',{user:'original',storage:new Map([[live,'bad']])});
await f.flush();eq(f.calls.length,0);eq(f.notices.length,0);
// Duplicate scheduled notifications are coalesced, pending responses preserve the reference.
const g=harness('/restaurant-os/customer?live_checkout_return='+uuid,{user:'original'});
g.ctx.window.BitePaymentReturnRecovery.schedule();g.ctx.window.BitePaymentReturnRecovery.schedule();
await g.flush();eq(g.calls.length,1);eq(g.storage.get(live),uuid);
// An activated status without order identity is not terminal.
g.result({data:{status:'activated',order_id:null}});g.notices[0].children[1].click();await g.flush();
eq(g.calls.length,2);eq(g.storage.get(live),uuid);
console.log(JSON.stringify({assertions:checks,networkCalls:0,simulatedStatusInvocations:a.calls.length+b.calls.length+c.calls.length+d.calls.length+e.calls.length+f.calls.length+g.calls.length}));
