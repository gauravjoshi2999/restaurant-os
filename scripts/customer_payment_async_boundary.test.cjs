'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../customer.html'),'utf8');
const a=html.indexOf('async function continueLiveCheckout(){'),b=html.indexOf('// Authenticated server-side cancellation',a);
assert(a>=0&&b>a);
const source=html.slice(a,b);
function deferred(){let release,notify;const started=new Promise(r=>notify=r),promise=new Promise(r=>release=r);return {started,promise,release,notify};}
function fixture({approval=false}={}){
 const body=deferred(),gate=deferred(),writes=[],verified=[],recovered=[],finished=[],saves=[];
 const pending={id:'intent-a',intentCreatedAt:new Date().toISOString(),confirmationRequired:approval,started:approval,verifyOnly:false,session:null};
 const replacement={id:'intent-b',intentCreatedAt:new Date().toISOString(),started:false,verifyOnly:false,session:null};
 const ctx={BITE_SANDBOX_CHECKOUT:false,pendingLiveCheckout:pending,bitePaymentAccountSequence:1,activeCustomerId:'customer-a',console,
  sb:{functions:{invoke:async(name,args)=>{writes.push({name,args});return {data:null,error:{context:{json(){body.notify();return body.promise;}}}};}}},
  window:{BiteOrderConfirmation:{assertApproved(){gate.notify();return gate.promise;}},BiteCustomerExtras:{savePendingCheckout(){saves.push(ctx.pendingLiveCheckout?.id);},async recoverEarlierPayment(...args){recovered.push(args);return false;}}},
  bitePaymentContextCurrent(seq,id){return ctx.bitePaymentAccountSequence===seq&&ctx.pendingLiveCheckout?.id===id;},
  refreshCheckoutPaymentReadiness:async()=>true,
  verifyPendingLiveCheckout:async()=>{verified.push(ctx.pendingLiveCheckout?.id);return {status:'activated',order_id:'order-'+ctx.pendingLiveCheckout?.id};},
  finishVerifiedCheckout:async result=>finished.push(result.order_id),$:()=>({textContent:'',remove(){}}),syncCheckoutPaymentButton(){},
  Cashfree(){throw Error('SDK must not open');},checkoutRequestKey:'key-a',checkoutQuotedTotal:100,appliedCheckoutCoupon:null};
 vm.createContext(ctx);vm.runInContext(source+'\nthis.resume=continueLiveCheckout;',ctx);
 function change(account=true){if(account){ctx.bitePaymentAccountSequence++;ctx.activeCustomerId='customer-b';}ctx.pendingLiveCheckout=replacement;ctx.checkoutRequestKey='key-b';}
 return {ctx,body,gate,writes,verified,recovered,finished,saves,pending,replacement,change};
}
function assertUnchanged(f){assert.equal(f.ctx.pendingLiveCheckout,f.replacement);assert.equal(f.ctx.checkoutRequestKey,'key-b');assert.equal(f.replacement.verifyOnly,false);assert.deepEqual(f.verified,[]);assert.deepEqual(f.finished,[]);assert.deepEqual(f.recovered,[]);assert.deepEqual(f.saves,[]);}
test('P074 account switch while approval resolves cannot verify or finish new checkout',async()=>{const f=fixture({approval:true});const p=f.ctx.resume();await f.gate.started;f.change();f.gate.release(true);await p;assertUnchanged(f);assert.equal(f.writes.length,0);});
test('P075 old payment_check_required error body cannot verify new account checkout',async()=>{const f=fixture();const p=f.ctx.resume();await f.body.started;f.change();f.body.release({status:'payment_check_required'});await p;assertUnchanged(f);assert.equal(f.writes.length,1);});
test('P075 old unresolved-payment error cannot invoke recovery under replacement account',async()=>{const f=fixture();const p=f.ctx.resume();const outcome=p.catch(e=>e);await f.body.started;f.change();f.body.release({status:'previous_payment_unresolved',intent_id:'earlier-a'});assert.equal(await outcome,undefined);assertUnchanged(f);assert.equal(f.pending.verifyOnly,false);});
test('P075 replacing checkout within same account while error JSON is pending ignores stale failure',async()=>{const f=fixture();const p=f.ctx.resume();const outcome=p.catch(e=>e);await f.body.started;f.change(false);f.body.release({status:'session_stale'});assert.equal(await outcome,undefined);assertUnchanged(f);assert.equal(f.pending.verifyOnly,false);});
test('P072 matching payment_check_required still verifies original intent and finishes confirmed order',async()=>{const f=fixture();const p=f.ctx.resume();await f.body.started;f.body.release({status:'payment_check_required'});await p;assert.deepEqual(f.verified,['intent-a']);assert.deepEqual(f.finished,['order-intent-a']);assert.equal(f.writes.length,1);});
