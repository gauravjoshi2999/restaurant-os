'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-order-confirmations.js'),'utf8');
const A='10000000-0000-4000-8000-000000000001',B='10000000-0000-4000-8000-000000000002',X='20000000-0000-4000-8000-000000000001';
const row=(state='pending',restaurant_id=A,intent_id=X)=>({restaurant_id,intent_id,state,expires_at:'2099-01-01T00:00:00Z',created_at:'2026-12-05T00:00:00Z',priced_items:[]});
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
function fixture(){
 const reads=[],writes=[],alerts=[],events=[],channels=[],timers=new Map(),intervals=new Map();let serial=0,panel;
 const board={before(el){panel=el;}},badge={textContent:''},empty={style:{}},placeholder={hidden:false};
 const document={visibilityState:'visible',getElementById(id){return id==='orderBoard'?board:id==='orderEmpty'?empty:id==='biteOwnerApprovalQueue'?panel:null;},createElement(){return {hidden:false,innerHTML:'',setAttribute(){},addEventListener(){},querySelectorAll(){return [];}};},querySelector(sel){if(sel.includes('order-card-empty'))return placeholder;if(sel.includes('data-bite-stage-count'))return badge;return null;},addEventListener(){}};
 const root={alert:m=>alerts.push(m),dispatchEvent:e=>events.push(e.type)};
 const client={from(){const q={select(){return q;},eq(){return q;},gte(){return q;},order(){return q;},limit(){return new Promise((resolve,reject)=>reads.push({resolve,reject}));}};return q;},rpc(name,args){return new Promise((resolve,reject)=>writes.push({name,args,resolve,reject}));},channel(){const c={on(_a,_b,callback){c.callback=callback;return c;},subscribe(){return c;}};channels.push(c);return c;},removeChannel(){}};
 vm.runInNewContext(source,{window:root,document,console:{warn(){}},Event:class{constructor(type){this.type=type;}},setInterval(fn,ms){const n=++serial;intervals.set(n,{fn,ms});return n;},clearInterval(n){intervals.delete(n);},setTimeout(fn,ms){const n=++serial;timers.set(n,{fn,ms});return n;},clearTimeout(n){timers.delete(n);}});
 const api=root.BiteOwnerConfirmations;
 const answer=async(i,data,error=null)=>{reads[i].resolve({data,error});await flush();};
 const mount=async(id=A,data=[row()])=>{api.mount(client,id,'new',2);await answer(reads.length-1,data);};
 const expire=ms=>{const entries=[...timers].filter(([,t])=>t.ms===ms);assert(entries.length>0,'operation must have a finite deadline');for(const [n,t] of entries){timers.delete(n);t.fn();}};
 const poll=()=>{for(const t of intervals.values())if(t.ms===10000)t.fn();};
 return {api,client,reads,writes,alerts,events,channels,timers,answer,mount,expire,poll,badge,get panel(){return panel;},ids:()=>Array.from(api.snapshot(A),r=>r.intent_id)};
}
test('P005 hung approval read fails closed and preserves the existing paid count',async()=>{
 const f=fixture();await f.mount();const read=f.api.refresh();assert.deepEqual(f.ids(),[X]);f.expire(8000);await read;assert.deepEqual(f.ids(),[]);assert.equal(f.badge.textContent,'2');assert.match(f.panel.innerHTML,/Approval queue could not be verified/);f.reads[1].resolve({data:[row()]});await flush();assert.deepEqual(f.ids(),[]);assert.equal(f.timers.size,0);
});
test('P085 automatic refresh events coalesce without invalidating a hanging read deadline',async()=>{
 const f=fixture();await f.mount();const read=f.api.refresh();f.poll();f.channels[0].callback();assert.equal(f.reads.length,2);f.expire(8000);await read;assert.match(f.panel.innerHTML,/Approval queue could not be verified/);assert.equal(f.reads.length,3,'one deferred refresh');await f.answer(2,[row()]);assert.deepEqual(f.ids(),[X]);assert.equal(f.timers.size,0);
});
test('P077 timed-out review allows only the same explicit decision after pending row re-verification',async()=>{
 const f=fixture();await f.mount();const first=f.api.review(X,'approved');f.expire(15000);await flush();assert.equal(f.writes.length,1);assert.match(f.alerts[0],/could not be verified/i);await f.answer(1,[row()]);await first;assert.match(f.panel.innerHTML,/Retry approve/i);await f.api.review(X,'rejected');assert.equal(f.writes.length,1);
 const retry=f.api.review(X,'approved');assert.equal(f.writes.length,2);assert.deepEqual(f.writes[1].args,f.writes[0].args);f.writes[0].resolve({data:row('approved')});await flush();assert.equal(f.reads.length,2);f.writes[1].resolve({data:row('approved')});await flush();await f.answer(2,[]);await retry;assert.deepEqual(f.ids(),[]);assert.equal(f.timers.size,0);
});
test('P129 a foreign review response is not treated as current successful approval',async()=>{
 const f=fixture();await f.mount();const review=f.api.review(X,'approved');f.writes[0].resolve({data:row('approved',B)});await flush();assert.match(f.alerts[0],/could not be verified/i);await f.answer(1,[row()]);await review;assert.match(f.panel.innerHTML,/Retry approve/i);await f.api.review(X,'rejected');assert.equal(f.writes.length,1);
});
test('P077 verified canonical terminal state from another staff member is not retried or overwritten',async()=>{
 const f=fixture();await f.mount();const review=f.api.review(X,'approved');f.writes[0].resolve({data:row('rejected')});await flush();assert.match(f.alerts[0],/already rejected/i);await f.answer(1,[]);await review;await f.api.review(X,'approved');assert.equal(f.writes.length,1);assert.deepEqual(f.ids(),[]);assert.equal(f.timers.size,0);
});
test('P077 normal current approval uses one RPC and clears all deadline timers',async()=>{
 const f=fixture();await f.mount();const review=f.api.review(X,'approved');f.writes[0].resolve({data:row('approved')});await flush();await f.answer(1,[]);await review;assert.deepEqual(f.ids(),[]);assert.equal(f.writes.length,1);assert.equal(f.alerts.length,0);assert.equal(f.timers.size,0);
});
