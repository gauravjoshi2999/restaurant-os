'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-order-confirmations.js'),'utf8');
const end=source.indexOf(" if(typeof document!=='undefined')document.addEventListener");
const preludeEnd=source.indexOf(' const esc=');
const refreshStart=source.indexOf(' async function refresh(){');
assert(refreshStart>=0);
const functions=source.slice(source.indexOf(' let db='),preludeEnd>=0?preludeEnd:refreshStart)+source.slice(refreshStart,end>=0?end:source.length);
const A='10000000-0000-4000-8000-000000000001',B='10000000-0000-4000-8000-000000000002';
const X='20000000-0000-4000-8000-000000000001',Y='20000000-0000-4000-8000-000000000002';
const row=(restaurant_id=A,intent_id=X)=>({restaurant_id,intent_id,state:'pending',expires_at:'2099-01-01T00:00:00Z',priced_items:[]});
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
function fixture(){
 const reads=[],writes=[],alerts=[],sounds=[],events=[],channels=[];let renders=0;
 const client={from(){const q={select(){return q;},eq(){return q;},gte(){return q;},order(){return q;},limit(){return new Promise(resolve=>reads.push(resolve));}};return q;},rpc(name,args){return new Promise(resolve=>writes.push({name,args,resolve}));},channel(){const c={on(_type,_filter,callback){c.callback=callback;return c;},subscribe(){return c;}};channels.push(c);return c;},removeChannel(){}};
 const ctx={root:{alert:m=>alerts.push(m),showOrderLiveToast:m=>alerts.push(m),playOrderAlertSound:()=>sounds.push(1),dispatchEvent:e=>events.push(e.type)},document:{visibilityState:'visible',getElementById:()=>null},Event:class{constructor(type){this.type=type;}},console:{warn(){}},setInterval:()=>1,clearInterval(){},setTimeout,clearTimeout,tick(){},render(){renders++;},countdown:x=>({seconds:Math.max(0,Math.ceil((Date.parse(x)-Date.now())/1000))})};
 vm.createContext(ctx);vm.runInContext(functions+'\nthis.api={mount,refresh,review,stop,snapshot,isBusy:id=>busy.has(id)};',ctx);
 const api=ctx.api;
 const answer=async(i,data,error=null)=>{reads[i]({data,error});await flush();};
 const mount=async(id,data)=>{api.mount(client,id);await answer(reads.length-1,data);};
 const ids=id=>Array.from(api.snapshot(id),r=>r.intent_id);
 return {api,client,reads,writes,alerts,sounds,events,channels,answer,mount,ids,get renders(){return renders;}};
}
test('P085 old pending snapshot cannot resurrect a newer empty queue',async()=>{
 const f=fixture();await f.mount(A,[row()]);const old=f.api.refresh(),fresh=f.api.refresh();await f.answer(2,[]);await fresh;const renders=f.renders;await f.answer(1,[row()]);await old;assert.deepEqual(f.ids(A),[]);assert.equal(f.renders,renders);assert.equal(f.sounds.length,0);
});
test('P129 previous A read after A to B to A cannot expose previous mount data',async()=>{
 const f=fixture();f.api.mount(f.client,A);await f.mount(B,[row(B,Y)]);await f.mount(A,[]);const renders=f.renders;await f.answer(0,[row(A,X)]);assert.deepEqual(f.ids(A),[]);assert.equal(f.renders,renders);assert.equal(f.sounds.length,0);
});
test('P129 cross-restaurant response fails closed before render or action',async()=>{
 const f=fixture();await f.mount(A,[row(B,Y)]);assert.deepEqual(f.ids(A),[]);await f.api.review(Y,'approved');assert.equal(f.writes.length,0);
});
test('P085 same pending ID returning after a snapshot gap is not announced twice',async()=>{
 const f=fixture();await f.mount(A,[]);let p=f.api.refresh();await f.answer(1,[row()]);await p;assert.equal(f.sounds.length,1);
 p=f.api.refresh();await f.answer(2,[]);await p;p=f.api.refresh();await f.answer(3,[row()]);await p;assert.deepEqual(f.ids(A),[X]);assert.equal(f.sounds.length,1);
});
test('P077 duplicate direct review does not send two mutations; non-current ID denied',async()=>{
 const f=fixture();await f.mount(A,[row()]);const first=f.api.review(X,'approved');assert.equal(f.writes.length,1);const duplicate=f.api.review(X,'approved');assert.equal(f.writes.length,1);await duplicate;await f.api.review(Y,'rejected');assert.equal(f.writes.length,1);
 f.writes[0].resolve({data:{...row(),state:'approved'},error:null});await flush();assert.equal(f.reads.length,2);await f.answer(1,[]);await first;assert.equal(f.api.isBusy(X),false);assert.deepEqual(f.ids(A),[]);
});
test('P129 stale mutation failure after remount cannot alert or unlock current request',async()=>{
 const f=fixture();await f.mount(A,[row()]);const first=f.api.review(X,'approved');await f.mount(B,[row(B,Y)]);await f.mount(A,[row()]);const second=f.api.review(X,'approved');assert.equal(f.writes.length,2);const n=f.reads.length,r=f.renders;
 f.writes[0].resolve({error:Error('old scope failure')});await flush();assert.equal(f.alerts.length,0);assert.equal(f.reads.length,n);assert.equal(f.renders,r);assert.equal(f.api.isBusy(X),true);await first;
 f.writes[1].resolve({data:{...row(),state:'approved'},error:null});await flush();await f.answer(n,[]);await second;assert.equal(f.api.isBusy(X),false);
});
test('P005 unavailable current read clears private rows without forgetting alert identity',async()=>{
 const f=fixture();await f.mount(A,[]);let p=f.api.refresh();await f.answer(1,[row()]);await p;assert.equal(f.sounds.length,1);
 p=f.api.refresh();await f.answer(2,null,Error('denied'));await p;assert.deepEqual(f.ids(A),[]);p=f.api.refresh();await f.answer(3,[row()]);await p;assert.deepEqual(f.ids(A),[X]);assert.equal(f.sounds.length,1);
});
test('P085 prior channel event after remount does not trigger a current read',async()=>{
 const f=fixture();await f.mount(A,[row()]);const previous=f.channels[0];await f.mount(B,[]);const n=f.reads.length;previous.callback();await flush();assert.equal(f.reads.length,n);
});
test('P085 unavailable queue visibly distinguishes failed verification from zero pending orders',async()=>{
 const reads=[],elements=new Map();
 const empty={style:{}},placeholder={hidden:false},badge={textContent:''};
 let panel;const board={before(el){panel=el;elements.set(el.id,el);}};
 elements.set('orderEmpty',empty);elements.set('orderBoard',board);
 const document={visibilityState:'visible',getElementById:id=>elements.get(id)||null,createElement(){return {hidden:false,innerHTML:'',setAttribute(){},addEventListener(type,callback){this[type]=callback;},querySelectorAll(){return [];}};},querySelector(sel){if(sel.includes('order-card-empty'))return placeholder;if(sel.includes('data-bite-stage-count'))return badge;return null;},addEventListener(){}};
 const client={from(){const q={select(){return q;},eq(){return q;},gte(){return q;},order(){return q;},limit(){return new Promise(resolve=>reads.push(resolve));}};return q;},channel(){return {on(){return this;},subscribe(){return this;}};},removeChannel(){}};
 const root={};const context={window:root,document,console:{warn(){}},Event:class{},setInterval:()=>1,clearInterval(){},setTimeout,clearTimeout};
 vm.runInNewContext(source,context);root.BiteOwnerConfirmations.mount(client,A,'new',2);
 reads[0]({data:null,error:Error('offline')});await flush();assert.equal(panel.hidden,false);assert.match(panel.innerHTML,/Approval queue could not be verified/);assert.equal(empty.style.display,'none');assert.equal(placeholder.hidden,true);assert.equal(badge.textContent,'2');
 const retry=panel.click({target:{closest(sel){return sel.includes('data-bite-confirm-refresh')?{}:null;}}});assert.equal(reads.length,2);reads[1]({data:[],error:null});await retry;assert.equal(panel.hidden,true);assert.equal(panel.innerHTML,'');assert.equal(placeholder.hidden,false);assert.equal(empty.style.display,'block');assert.equal(badge.textContent,'2');
});
