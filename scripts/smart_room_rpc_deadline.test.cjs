'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/customer-smart-room.js'),'utf8');
const extract=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i);return source.slice(i,j);};
const TOKEN='a'.repeat(64),OUT='10000000-0000-4000-8000-000000000001',ITEM='10000000-0000-4000-8000-000000000002',KEY='10000000-0000-4000-8000-000000000003';
const view=()=>({property:{name:'Synthetic hotel'},room_number:'109',food_enabled:true,outlets:[{id:OUT,menu:[{id:ITEM,price:20,option_groups:[]}]}],services:['water']});
const quote=()=>({quote_token:'b'.repeat(32),food_subtotal:40,lines:[{quantity:2,item_name:'Tea',line_total:40}]});
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
function fixture(){
 const state={token:TOKEN,sequence:0,view:view(),requests:[],assistance:[],outlet:OUT,lines:[{menu_item_id:ITEM,quantity:2,option_choice_ids:[],note:''}],quote:quote(),attempt:null,storageKey:'synthetic',recoveryBlocked:false,busy:false,mutation:null,readBarrier:null};
 const document={visibilityState:'visible'},dialog={open:true},status={textContent:''},content={innerHTML:'Private bill',querySelector:()=>null,querySelectorAll:()=>[]};
 const calls=[],timers=new Map();let id=0,saved=null,renders=0;
 const ctx={ui:{page:"home",query:""},state,document,dialog,status,content,root:{crypto:{randomUUID:()=>KEY}},recoveryWarning:'blocked',safeError:()=> 'unavailable',current:(seq,token)=>seq===state.sequence&&token===state.token&&dialog.open&&document.visibilityState==='visible',clearView(){state.view=null;state.requests=[];state.assistance=[];state.quote=null;content.innerHTML='';},restoreAttempt:async()=>{},render(){renders++;},persist(){saved=state.attempt?JSON.stringify(state.attempt):null;return true;},sb:{rpc(name,args){return new Promise((resolve,reject)=>calls.push({name,args,resolve,reject}));}},setTimeout(fn,delay){const n=++id;timers.set(n,{fn,delay});return n;},clearTimeout(n){timers.delete(n);}};
 vm.createContext(ctx);vm.runInContext(extract('async function rpc(','\n')+'\n'+extract('async function refresh(','function init('),ctx);
 const fire=()=>{const entries=[...timers.entries()];for(const [n,t] of entries){if(!timers.has(n))continue;assert.equal(t.delay,15000);timers.delete(n);t.fn();}};
 const read=(offset=0)=>{calls[offset].resolve({data:view()});calls[offset+1].resolve({data:[]});calls[offset+2].resolve({data:[]});};
 return {ctx,state,status,calls,timers,fire,read,get saved(){return saved;},get renders(){return renders;}};
}
test('P088 hung authorization read fails closed at a bounded deadline; late response cannot reveal private data',async()=>{
 const f=fixture();let done=false;const pending=f.ctx.refresh().then(()=>{done=true;});await flush();assert.equal(f.calls.length,3);
 f.calls[1].resolve({data:[]});f.calls[2].resolve({data:[]});await flush();f.fire();await flush();assert.equal(done,true,'hung authorization must not leave old private data indefinitely');await pending;
 assert.equal(f.state.view,null);assert.equal(f.state.quote,null);assert.equal(f.timers.size,0);const renders=f.renders;f.calls[0].resolve({data:view()});await flush();assert.equal(f.state.view,null);assert.equal(f.renders,renders);
});
for(const kind of ['service','food'])test(`P094 hung ${kind} submission releases busy and explicit retry uses the same saved key and payload`,async()=>{
 const f=fixture();let done=false;const first=f.ctx.mutate(kind==='service'?'service':'submit',{service:'water',note:'Two bottles'}).then(()=>{done=true;});await flush();assert.equal(f.calls.length,1);assert.equal(f.state.busy,true);const saved=f.saved;assert(saved);
 f.fire();await flush();assert.equal(done,true,'submission deadline must release controls');await first;assert.equal(f.state.busy,false);assert.equal(f.saved,saved);assert.match(f.status.textContent,/retry the same request/);assert.equal(f.timers.size,0);assert.equal(f.calls.length,1,'no automatic mutation retry');
 const retry=f.ctx.mutate('retry');await flush();assert.equal(f.calls.length,2);assert.deepEqual(f.calls[1].args,f.calls[0].args);assert.equal(f.saved,saved);assert.equal(f.state.busy,true);
 f.calls[0].resolve({data:{id:'durable-task',status:'requested'}});await flush();assert.equal(f.state.busy,true);assert.equal(f.saved,saved);assert.equal(f.calls.length,2,'late timed-out response cannot start another refresh or unlock retry');
 f.calls[1].resolve({data:{id:'durable-task',status:'requested'}});await flush();assert.equal(f.calls.length,5);f.read(2);await retry;assert.equal(f.saved,null);assert.equal(f.state.busy,false);assert.equal(f.timers.size,0);
});
test('normal quote success and explicit SQLSTATE denial keep existing behavior and clear deadlines',async()=>{
 const f=fixture();const first=f.ctx.mutate('quote');await flush();f.calls[0].resolve({data:quote()});await first;assert.equal(f.state.quote.food_subtotal,40);assert.equal(f.timers.size,0);
 const second=f.ctx.mutate('quote');await flush();f.calls[1].resolve({error:{code:'42501'}});await second;assert.equal(f.state.view,null);assert.match(f.status.textContent,/could not be verified/);assert.equal(f.timers.size,0);
});
test('late transport rejection after timeout is observed without changing the retry evidence',async()=>{
 const f=fixture();let done=false;const first=f.ctx.mutate('service',{service:'water',note:''}).then(()=>{done=true;});await flush();const saved=f.saved;f.fire();await flush();assert.equal(done,true);await first;f.calls[0].reject(Error('late synthetic network failure'));await flush();assert.equal(f.saved,saved);assert.equal(f.state.busy,false);assert.equal(f.timers.size,0);assert.equal(f.calls.length,1);
});

