'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/customer-completion.js'),'utf8');
const a=source.indexOf(' async function recoverEarlierPayment('),b=source.indexOf(' async function loadFavourites(',a);
assert(a>=0&&b>a);
const fn=source.slice(a,b);
const A='10000000-0000-4000-8000-000000000001',B='20000000-0000-4000-8000-000000000001',USER='customer-a';
function fixture(){
 const reads=[],timers=new Map(),filters=[],counts={save:0,banner:0};let serial=0;
 const cart={tea:2};
 const current={id:B,verifyOnly:true,session:null};
 const row={id:A,customer_id:USER,checkout_key:'old-key',restaurant_id:'property-a',amount:174,status:'awaiting_payment'};
 const q={select(){return q;},eq(k,v){filters.push([k,v]);return q;},maybeSingle(){return new Promise((resolve,reject)=>reads.push({resolve,reject}));}};
 const ctx={activeCustomerId:USER,restoreToken:1,pendingLiveCheckout:current,checkoutRequestKey:'current-key',window:{BiteCheckoutUX:{}},cart,sb:{from:()=>q},savePendingCheckout(){counts.save++;},renderPendingPaymentBanner(){counts.banner++;},setTimeout(fn,ms){const id=++serial;timers.set(id,{fn,ms});return id;},clearTimeout(id){timers.delete(id);}};
 vm.createContext(ctx);vm.runInContext(fn+'\nthis.recover=recoverEarlierPayment;',ctx);
 const run=()=>ctx.recover(A,B,USER);
 const answer=()=>reads[0].resolve({data:row,error:null});
 const expire=()=>{assert.equal(timers.size,1,'lookup needs a finite deadline');const [id,t]=[...timers][0];assert.equal(t.ms,15000);timers.delete(id);t.fn();};
 const untouched=(p=current,key='current-key')=>{assert.equal(ctx.pendingLiveCheckout,p);assert.equal(ctx.checkoutRequestKey,key);assert.equal(counts.save,0);assert.equal(counts.banner,0);assert.equal(ctx.window.BiteCheckoutUX.freshCartRequested,undefined);assert.deepEqual(cart,{tea:2});};
 return {ctx,current,row,reads,timers,counts,filters,run,answer,expire,untouched};
}
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
test('P075 earlier-payment lookup has a finite deadline and ignores its late success',async()=>{
 const f=fixture(),p=f.run();f.expire();assert.equal(await p,false);f.untouched();f.answer();await flush();f.untouched();assert.equal(f.timers.size,0);
});
test('P075 replaced same-ID checkout is not overwritten by earlier-payment lookup',async()=>{
 const f=fixture(),p=f.run(),replacement={id:B,verifyOnly:false};f.ctx.pendingLiveCheckout=replacement;f.answer();assert.equal(await p,false);f.untouched(replacement);assert.equal(f.timers.size,0);
});
test('P075 changed checkout key fences old earlier-payment response',async()=>{
 const f=fixture(),p=f.run();f.ctx.checkoutRequestKey='replacement-key';f.answer();assert.equal(await p,false);f.untouched(f.current,'replacement-key');assert.equal(f.timers.size,0);
});
test('P071 a remounted account generation cannot apply a stale earlier-payment response',async()=>{
 const f=fixture(),p=f.run();f.ctx.restoreToken+=2;f.answer();assert.equal(await p,false);f.untouched();assert.equal(f.timers.size,0);
});
test('P072 rejected transport returns unresolved instead of throwing or saving a new intent',async()=>{
 const f=fixture(),p=f.run();f.reads[0].reject(Error('synthetic offline'));assert.equal(await p,false);f.untouched();assert.equal(f.timers.size,0);
});
test('P075 a matching fresh lookup retains prior payment for verification only',async()=>{
 const f=fixture(),p=f.run();f.answer();assert.equal(await p,true);assert.deepEqual(f.filters,[['customer_id',USER],['id',A]]);assert.equal(f.ctx.pendingLiveCheckout.id,A);assert.equal(f.ctx.pendingLiveCheckout.verifyOnly,true);assert.equal(f.ctx.pendingLiveCheckout.session,null);assert.equal(f.ctx.checkoutRequestKey,'old-key');assert.equal(f.counts.save,1);assert.equal(f.counts.banner,1);assert.equal(f.timers.size,0);assert.deepEqual(f.ctx.cart,{tea:2});
});
const html=fs.readFileSync(path.join(__dirname,'../customer.html'),'utf8');
const entry=html.indexOf("   if(['previous_payment_unresolved','previous_order_review'].includes(detail?.status)){"),exit=html.indexOf("   if(detail?.status==='payment_check_required'){",entry);
assert(entry>=0&&exit>entry);
function callerFixture(){
 const pending={id:B,verifyOnly:false};let release;const lookup=new Promise(r=>release=r),counts={save:0,close:0,banner:0,message:0};
 const ctx={pendingLiveCheckout:pending,activeCustomerId:USER,bitePaymentAccountSequence:1,detail:{status:'previous_payment_unresolved',intent_id:A},window:{BiteCustomerExtras:{recoverEarlierPayment:()=>lookup,savePendingCheckout(){counts.save++;},renderPendingPaymentBanner(){counts.banner++;}},BiteCheckoutUX:{showPending(){counts.message++;}}},closeCheckoutAndReturnToMenu(){counts.close++;}};
 vm.createContext(ctx);vm.runInContext('this.resume=async()=>{const pending=pendingLiveCheckout,accountSequence=bitePaymentAccountSequence;\n'+html.slice(entry,exit)+'\n};',ctx);
 return {ctx,pending,release,counts,run:ctx.resume};
}
test('P075 caller ignores unresolved earlier lookup after replacement of the original checkout',async()=>{
 const f=callerFixture(),run=f.run().catch(e=>e),replacement={id:B,verifyOnly:false};f.ctx.pendingLiveCheckout=replacement;f.release(false);assert.equal(await run,undefined);assert.equal(f.ctx.pendingLiveCheckout,replacement);assert.equal(replacement.verifyOnly,false);assert.deepEqual(f.counts,{save:0,close:0,banner:0,message:0});
});
test('P075 caller still warns without paying when current earlier-payment lookup is unavailable',async()=>{
 const f=callerFixture(),run=f.run();f.release(false);await assert.rejects(run,/An earlier payment requires review/);assert.equal(f.pending.verifyOnly,true);assert.deepEqual(f.counts,{save:1,close:0,banner:0,message:0});
});
