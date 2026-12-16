'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/customer-smart-room.js'),'utf8');
const functions=source.slice(source.indexOf('async function mutate('),source.indexOf('function init('));
const TOKEN='a'.repeat(64),KEY='10000000-0000-4000-8000-000000000001';
const denied=()=>Object.assign(Error('Server denied access'),{code:'42501'});
function fixture(){
 const state={token:TOKEN,sequence:7,view:{services:['water'],bill:{balance:900}},requests:[{id:'previous-order'}],assistance:[{id:'previous-task'}],outlet:KEY,lines:[{menu_item_id:KEY,quantity:2,option_choice_ids:[],note:''}],quote:{quote_token:'b'.repeat(32)},attempt:null,storageKey:'synthetic',recoveryBlocked:false,busy:false,mutation:null};
 const document={visibilityState:'visible'},dialog={open:true},status={textContent:''},control={disabled:false},calls=[];let saved=null;
 const content={innerHTML:'Private bill 900; previous requests',querySelectorAll:()=>[control]};
 const ctx={state,document,dialog,status,content,root:{crypto:{randomUUID:()=>KEY}},recoveryWarning:'blocked',safeError:()=> 'unavailable',current:(seq,token)=>seq===state.sequence&&token===state.token&&dialog.open&&document.visibilityState!=='hidden',clearView(){content.innerHTML='';state.view=null;state.requests=[];state.assistance=[];state.quote=null;},render(){if(!state.view)return;content.innerHTML='Private bill 900; previous requests';control.disabled=state.busy;},persist(){saved=state.attempt?JSON.stringify(state.attempt):null;return true;},refresh(){assert.fail('Denial must not implicitly start another RPC');},rpc(name,args){return new Promise((resolve,reject)=>calls.push({name,args,resolve,reject}));}};
 vm.createContext(ctx);vm.runInContext(functions,ctx);
 return {state,status,content,calls,ctx,get saved(){return saved;}};
}
function assertDenied(f){
 assert.equal(f.state.view,null);assert.equal(f.state.requests.length,0);assert.equal(f.state.assistance.length,0);assert.equal(f.state.quote,null);
 assert.equal(f.content.innerHTML,'<button type="button" data-sr="refresh">Retry access</button>');
 assert.match(f.status.textContent,/Guest access or service could not be verified/);assert.equal(f.state.busy,false);
 assert.equal(f.ctx.current(7,TOKEN),false,'An overlapping old read must not restore stale data');
}
test('P088 denied food quote immediately hides the previously verified guest view',async()=>{
 const f=fixture();const pending=f.ctx.mutate('quote');assert.equal(f.calls[0].name,'bite_room_guest_quote_v1');f.calls[0].reject(denied());await pending;
 assertDenied(f);assert.equal(f.state.attempt,null);assert.equal(f.calls.length,1);
});
test('P088 denied complimentary request hides private data but retains durable recovery key',async()=>{
 const f=fixture();const pending=f.ctx.mutate('service',{service:'water',note:'Two bottles'});const before=f.saved;f.calls[0].reject(denied());await pending;
 assertDenied(f);assert.equal(f.saved,before);assert.equal(f.state.attempt.key,KEY);await f.ctx.mutate('retry');assert.equal(f.calls.length,1);
});
test('P088 denied food submission keeps the exact stored attempt while requiring reauthorization',async()=>{
 const f=fixture();const pending=f.ctx.mutate('submit');const before=f.saved;assert.equal(f.calls[0].name,'bite_guest_food_submit_v1');f.calls[0].reject(denied());await pending;
 assertDenied(f);assert.equal(f.saved,before);assert.equal(f.state.attempt.quoteToken,'b'.repeat(32));assert.equal(f.state.attempt.key,KEY);assert.equal(f.calls.length,1);
});
test('P088 transient network error still offers the original request recovery path',async()=>{
 const f=fixture();const pending=f.ctx.mutate('service',{service:'water',note:''});f.calls[0].reject(Error('network'));await pending;
 assert.notEqual(f.state.view,null);assert.match(f.status.textContent,/retry the same request/);assert.equal(f.state.attempt.key,KEY);assert.equal(f.state.busy,false);assert.equal(f.state.sequence,7);
});
test('P088 old denial cannot clear a newer verified sequence',async()=>{
 const f=fixture();const pending=f.ctx.mutate('quote');f.state.sequence++;f.state.view={services:['water'],bill:{balance:80}};f.status.textContent='Hotel access verified.';f.calls[0].reject(denied());await pending;
 assert.equal(f.state.view.bill.balance,80);assert.equal(f.status.textContent,'Hotel access verified.');assert.equal(f.state.sequence,8);
});
