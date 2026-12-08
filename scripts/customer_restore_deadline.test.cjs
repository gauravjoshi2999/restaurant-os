'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const moduleSource=fs.readFileSync(path.join(__dirname,'../assets/customer-completion.js'),'utf8');
const a=moduleSource.indexOf(' async function restorePendingCheckout(userId){'),b=moduleSource.indexOf(' async function recoverEarlierPayment(',a);
assert(a>=0&&b>a);
const source=moduleSource.slice(a,b);
function fixture(options={}){
 const nodes=new Map(),reads=[],timers=new Map(),counts={saves:0,banners:0,checks:0,warnings:0};let serial=0;
 const stored={customerId:'customer-a',id:'intent-a',key:'key-a',started:true,...options.saved};
 const get=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',innerHTML:'',remove(){},classList:{toggle(){},add(){},remove(){}}});return nodes.get(id);};
 const q={select(){return q;},eq(){return q;},maybeSingle(){return new Promise((resolve,reject)=>reads.push({resolve,reject}));}};
 const ctx={BITE_SANDBOX_CHECKOUT:false,activeCustomerId:'customer-a',pendingLiveCheckout:null,checkoutRequestKey:null,restoreToken:0,recoveryBusy:false,lastRestoreAttemptKey:null,readPending:()=>stored,sb:{from:()=>q},$:get,window:{},document:{querySelectorAll:()=>[]},restaurants:[],safe:String,money:String,biteCheckoutCartSignature:()=>'<signature>',savePendingCheckout(){counts.saves++;},renderPendingPaymentBanner(){counts.banners++;},checkPendingCustomerPayment(){counts.checks++;},console:{warn(){counts.warnings++;}},setTimeout(fn,ms){const id=++serial;timers.set(id,{fn,ms});return id;},clearTimeout(id){timers.delete(id);}};
 vm.createContext(ctx);vm.runInContext(source+'\nthis.restore=restorePendingCheckout;',ctx);
 const row=(id='intent-a',status='awaiting_payment')=>({id,status,restaurant_id:'property-a',provider_attempted_at:'2026-12-01T00:00:00Z',amount:174,delivery_type:'pickup',priced_items:[],customer_snapshot:{full_name:'Original guest'}});
 const expire=()=>{assert.equal(timers.size,1,'restore read must have a finite deadline');const [id,t]=[...timers][0];assert.equal(t.ms,15000);timers.delete(id);t.fn();};
 const replace=(id='intent-b')=>{const p={id,verifyOnly:false,session:null};ctx.pendingLiveCheckout=p;ctx.checkoutRequestKey='key-b';get('checkoutName').value='New checkout';return p;};
 const unchanged=p=>{assert.equal(ctx.pendingLiveCheckout,p);assert.equal(ctx.checkoutRequestKey,'key-b');assert.equal(get('checkoutName').value,'New checkout');assert.equal(counts.saves,0);assert.equal(counts.banners,0);assert.equal(counts.checks,0);};
 return {ctx,stored,reads,timers,counts,get,row,expire,replace,unchanged,run:()=>ctx.restore('customer-a')};
}
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
test('P075 hanging restore releases busy, retains same payment, ignores late terminal response',async()=>{
 const f=fixture(),run=f.run();assert.equal(f.ctx.recoveryBusy,true);await f.run();assert.equal(f.reads.length,1);f.expire();await run;assert.equal(f.ctx.recoveryBusy,false);assert.equal(f.ctx.pendingLiveCheckout.id,'intent-a');assert.equal(f.ctx.pendingLiveCheckout.verifyOnly,true);assert.equal(f.ctx.pendingLiveCheckout.restoreUnavailable,true);assert.equal(f.counts.checks,0);assert.equal(f.counts.saves,0);f.reads[0].resolve({data:f.row('intent-a','activated'),error:null});await flush();assert.equal(f.ctx.pendingLiveCheckout.id,'intent-a');assert.equal(f.counts.saves,0);assert.equal(f.timers.size,0);
});
test('P075 old terminal response cannot discard a replacement checkout in the same account',async()=>{
 const f=fixture(),run=f.run(),replacement=f.replace();f.reads[0].resolve({data:f.row('intent-a','activated'),error:null});await run;f.unchanged(replacement);assert.equal(f.ctx.recoveryBusy,false);
});
test('P071 old unresolved row cannot overwrite the replacement checkout and personal fields',async()=>{
 const f=fixture(),run=f.run(),replacement=f.replace();f.reads[0].resolve({data:f.row(),error:null});await run;f.unchanged(replacement);assert.equal(f.ctx.recoveryBusy,false);
});
test('P075 a same-ID replacement is protected from a late lookup failure',async()=>{
 const f=fixture(),run=f.run(),replacement=f.replace('intent-a');f.reads[0].resolve({data:null,error:Error('offline')});await run;f.unchanged(replacement);assert.equal(replacement.verifyOnly,false);assert.equal(replacement.restoreUnavailable,undefined);
});
test('P071 missing attempted intent is uncertain, not evidence that the payment ended',async()=>{
 const f=fixture(),run=f.run();f.reads[0].resolve({data:null,error:null});await run;assert.equal(f.ctx.pendingLiveCheckout?.id,'intent-a');assert.equal(f.ctx.pendingLiveCheckout.verifyOnly,true);assert.equal(f.ctx.pendingLiveCheckout.restoreUnavailable,true);assert.equal(f.counts.saves,0);assert.equal(f.counts.checks,0);assert.equal(f.ctx.recoveryBusy,false);
});
test('P072 mismatched intent row never restores or auto-verifies a different payment',async()=>{
 const f=fixture(),run=f.run();f.reads[0].resolve({data:f.row('intent-other'),error:null});await run;assert.equal(f.ctx.pendingLiveCheckout?.id,'intent-a');assert.equal(f.ctx.pendingLiveCheckout.restoreUnavailable,true);assert.equal(f.counts.saves,0);assert.equal(f.counts.checks,0);assert.equal(f.get('checkoutName').value,'');
});
test('P071 matching successful lookup restores and verifies original intent once',async()=>{
 const f=fixture(),run=f.run();f.reads[0].resolve({data:f.row(),error:null});await run;assert.equal(f.ctx.pendingLiveCheckout.id,'intent-a');assert.equal(f.ctx.pendingLiveCheckout.verifyOnly,true);assert.equal(f.counts.saves,1);assert.equal(f.counts.checks,1);assert.equal(f.ctx.recoveryBusy,false);assert.equal(f.timers.size,0);
});
