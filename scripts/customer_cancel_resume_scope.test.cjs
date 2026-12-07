'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../customer.html'),'utf8');
const a=html.indexOf('async function cancelPendingCustomerCheckout('),b=html.indexOf('async function submitCustomerOrder(){',a);
assert(a>=0&&b>a);
const source=html.slice(a,b);
function fixture(){
 const nodes=new Map(),calls={cancel:0,ready:0,open:0,notices:0,save:0};
 let release,entered;const readiness=new Promise(r=>release=r),started=new Promise(r=>entered=r);
 const $=id=>{if(!nodes.has(id))nodes.set(id,{disabled:false,textContent:'',classList:{add(){},remove(){},contains(){return false;}},remove(){}});return nodes.get(id);};
 const ctx={pendingLiveCheckout:{id:'old',started:true},checkoutPaymentBusy:false,bitePaymentAccountSequence:1,biteCheckoutOpenSequence:4,checkoutRequestKey:'old-key',checkoutQuotedTotal:150,appliedCheckoutCoupon:null,biteCancelFollowupTimer:null,activeRestaurant:{id:'property-a'},menuItems:[],cartEntries:()=>[['tea',1]],$,console,
  window:{BiteCheckoutUX:{cancelBusy:false,freshCartRequested:true,resetResult(){}},BiteOrderConfirmation:{stop(){}},BiteCustomerExtras:{savePendingCheckout(){calls.save++;}}},
  sb:{functions:{async invoke(name){assert.equal(name,'bite-live-cancel-checkout');calls.cancel++;return {data:{cancelled:true,status:'expired'},error:null};}}},
  bitePaymentContextCurrent:(seq,id)=>ctx.bitePaymentAccountSequence===seq&&ctx.pendingLiveCheckout?.id===id,
  syncCheckoutPaymentButton(){},renderCart(){},async refreshCheckoutPaymentReadiness(){calls.ready++;entered();return readiness;},async openCheckout(){calls.open++;},
  clearTimeout(){},setTimeout(){},document:{createElement(){return {style:{},remove(){}};},body:{append(){calls.notices++;}}}};
 vm.createContext(ctx);vm.runInContext(source+'\nthis.cancel=cancelPendingCustomerCheckout;',ctx);
 const start=async options=>{const task=ctx.cancel(options);await started;assert.equal(ctx.pendingLiveCheckout,null);assert.equal(calls.cancel,1);return {task};};
 return {ctx,calls,start,release};
}
test('P075 old cancellation cannot reopen checkout after account changes during readiness',async()=>{
 const f=fixture(),{task}=await f.start({startFresh:true});f.ctx.bitePaymentAccountSequence++;f.ctx.activeRestaurant={id:'property-b'};f.ctx.window.BiteCheckoutUX.cancelBusy=true;f.release(true);await task;assert.equal(f.calls.open,0);assert.equal(f.calls.notices,0);assert.equal(f.ctx.window.BiteCheckoutUX.cancelBusy,true);
});
test('P075 old cancellation cannot reopen a replacement checkout in the same account',async()=>{
 const f=fixture(),{task}=await f.start({startFresh:true});const replacement={id:'new',started:false};f.ctx.pendingLiveCheckout=replacement;f.ctx.checkoutRequestKey='new-key';f.release(true);await task;assert.equal(f.calls.open,0);assert.equal(f.ctx.pendingLiveCheckout,replacement);assert.equal(f.ctx.checkoutRequestKey,'new-key');
});
test('P075 newer checkout navigation suppresses the old cancellation continuation',async()=>{
 const f=fixture(),{task}=await f.start({});f.ctx.biteCheckoutOpenSequence++;f.release(true);await task;assert.equal(f.calls.open,0);assert.equal(f.calls.notices,0);
});
test('P075 new request key without an intent suppresses old cancellation continuation',async()=>{
 const f=fixture(),{task}=await f.start({startFresh:true});f.ctx.checkoutRequestKey='fresh-key';f.release(true);await task;assert.equal(f.calls.open,0);assert.equal(f.ctx.checkoutRequestKey,'fresh-key');
});
test('P075 unchanged current cancellation reopens checkout once without another cancellation',async()=>{
 const f=fixture(),{task}=await f.start({startFresh:true});f.release(true);assert.equal(await task,true);assert.deepEqual(f.calls,{cancel:1,ready:1,open:1,notices:0,save:1});assert.equal(f.ctx.window.BiteCheckoutUX.cancelBusy,false);
});
