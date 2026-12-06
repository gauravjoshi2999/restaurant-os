'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/customer-order-confirmation.js'),'utf8');
const A='intent-a',B='intent-b';
const row=(id=A,state='approved')=>({intent_id:id,state,expires_at:new Date(Date.now()+180000).toISOString(),reviewed_at:new Date().toISOString()});
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
function fixture(){
 const reads=[],writes=[],timers=new Map();let serial=0;
 const makeClient=()=>({from(){let id;const q={select(){return q;},eq(_field,value){id=value;return q;},maybeSingle(){return new Promise((resolve,reject)=>reads.push({id,resolve,reject}));}};return q;},rpc(name,args){return new Promise((resolve,reject)=>writes.push({name,args,resolve,reject}));},channel(){return {on(){return this;},subscribe(){return this;}};},removeChannel(){}});
 const db=makeClient(),root={};
 vm.runInNewContext(source,{window:root,Date,console:{warn(){}},setInterval:()=>1,clearInterval(){},setTimeout(fn,ms){const n=++serial;timers.set(n,{fn,ms});return n;},clearTimeout(n){timers.delete(n);}});
 const api=root.BiteOrderConfirmation;
 const answer=async(i,data,error=null)=>{reads[i].resolve({data,error});await flush();};
 const mount=async(id=A,client=db)=>{api.watch(client,id,()=>{});await answer(reads.length-1,row(id));};
 const expire=()=>{assert(timers.size>0,'network read must have a finite deadline');for(const [n,t] of [...timers]){assert.equal(t.ms,15000);timers.delete(n);t.fn();}};
 return {api,db,makeClient,reads,writes,timers,answer,mount,expire};
}
test('P072 payment check must not consume cached approval while a poll is unresolved',async()=>{
 const f=fixture();await f.mount();const poll=f.api.refresh();let outcome='pending';const check=f.api.assertApproved(f.db,A).then(()=>outcome='approved',()=>outcome='blocked');await flush();
 assert.equal(outcome,'pending');assert.equal(f.reads.length,3,'payment needs a new authoritative read');await f.answer(2,row(A,'cancelled'));await check;assert.equal(outcome,'blocked');await f.answer(1,row());await poll;assert.equal(f.api.view().state,'cancelled');
});
test('P072 failed fresh approval read clears prior approved state and denies payment',async()=>{
 const f=fixture();await f.mount();const check=f.api.assertApproved(f.db,A);const denied=assert.rejects(check,/Payment/);await f.answer(1,null,Error('offline'));await denied;assert.notEqual(f.api.view().state,'approved');
});
test('P074 a foreign confirmation row cannot authorize current intent',async()=>{
 const f=fixture();await f.mount();const check=f.api.assertApproved(f.db,A);const denied=assert.rejects(check,/Payment/);await f.answer(1,row(B));await denied;assert.notEqual(f.api.view().state,'approved');
});
test('P075 an old same-ID read cannot restore approval after A to B to A remount',async()=>{
 const f=fixture();f.api.watch(f.db,A,()=>{});await f.mount(B);f.api.watch(f.db,A,()=>{});await f.answer(2,row(A,'cancelled'));await f.answer(0,row());assert.equal(f.api.view().state,'cancelled');
});
test('P075 an old poll cannot undo a confirmed cancellation',async()=>{
 const f=fixture();await f.mount();const poll=f.api.refresh(),cancel=f.api.cancel(f.db,A);f.writes[0].resolve({data:row(A,'cancelled')});await cancel;await f.answer(1,row());await poll;assert.equal(f.api.view().state,'cancelled');assert.equal(f.writes.length,1);
});
test('P074 a new client watching same intent must not inherit old approval',async()=>{
 const f=fixture();await f.mount();const replacement=f.makeClient();f.api.watch(replacement,A,()=>{});assert.notEqual(f.api.view().state,'approved');assert.equal(f.reads.length,2);await f.answer(1,null);assert.notEqual(f.api.view().state,'approved');
});
test('P072 a hung payment approval read times out safely; late success cannot unlock payment',async()=>{
 const f=fixture();await f.mount();let outcome='pending';const check=f.api.assertApproved(f.db,A).then(()=>outcome='approved',()=>outcome='blocked');await flush();f.expire();await check;assert.equal(outcome,'blocked');assert.notEqual(f.api.view().state,'approved');await f.answer(1,row());assert.notEqual(f.api.view().state,'approved');assert.equal(f.timers.size,0);
});
test('P075 pending cancellation blocks fresh payment approval without another RPC',async()=>{
 const f=fixture();await f.mount();const cancel=f.api.cancel(f.db,A);let outcome='pending';const check=f.api.assertApproved(f.db,A).then(()=>outcome='approved',()=>outcome='blocked');await flush();assert.equal(outcome,'blocked');assert.equal(f.reads.length,1);f.writes[0].resolve({data:row(A,'cancelled')});await cancel;await check;assert.equal(f.api.view().state,'cancelled');
});
test('P072 a matching fresh approved row permits existing payment continuation and clears timer',async()=>{
 const f=fixture();await f.mount();const check=f.api.assertApproved(f.db,A);await f.answer(1,row());assert.equal(await check,true);assert.equal(f.timers.size,0);assert.equal(f.writes.length,0);
});
