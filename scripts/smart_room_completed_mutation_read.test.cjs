'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/customer-smart-room.js'),'utf8');
const functions=source.slice(source.indexOf('async function refresh('),source.indexOf('function init('));
const TOKEN='a'.repeat(64),OUT='10000000-0000-4000-8000-000000000001',ITEM='10000000-0000-4000-8000-000000000002',KEY='10000000-0000-4000-8000-000000000003';
const view=price=>({property:{name:'Synthetic hotel'},room_number:'109',food_enabled:true,outlets:[{id:OUT,menu:[{id:ITEM,price,option_groups:[]}]}],services:['water']});
const quote={quote_token:'b'.repeat(32),food_subtotal:40,lines:[{quantity:2,item_name:'Tea',line_total:40}]};
function fixture(){
 const state={token:TOKEN,sequence:0,view:view(20),requests:[],assistance:[],outlet:OUT,lines:[{menu_item_id:ITEM,quantity:2,option_choice_ids:[],note:''}],quote:null,attempt:null,storageKey:'synthetic',recoveryBlocked:false,busy:false,mutation:null,readBarrier:null};
 const document={visibilityState:'visible'},dialog={open:true},status={textContent:''},content={innerHTML:'Private bill',querySelector:()=>null,querySelectorAll:()=>[]};
 const calls=[];let renders=0,writes=0;
 const ctx={state,document,dialog,status,content,root:{crypto:{randomUUID:()=>KEY}},recoveryWarning:'blocked',safeError:()=> 'unavailable',current:(seq,token)=>seq===state.sequence&&token===state.token&&dialog.open&&document.visibilityState==='visible',clearView(){state.view=null;state.requests=[];state.assistance=[];state.quote=null;content.innerHTML='';},restoreAttempt:async()=>{},render(){renders++;},persist(){writes++;return true;},rpc(name,args){return new Promise((resolve,reject)=>calls.push({name,args,resolve,reject}));}};
 vm.createContext(ctx);vm.runInContext(functions,ctx);
 const answerRead=(offset,v)=>{calls[offset].resolve(v);calls[offset+1].resolve([]);calls[offset+2].resolve([]);};
 return {state,status,calls,ctx,answerRead,get renders(){return renders;},get writes(){return writes;}};
}
test('P094 earlier successful read cannot erase a newer completed price review',async()=>{
 const f=fixture();const read=f.ctx.refresh();const request=f.ctx.mutate('quote');assert.equal(f.calls[3].name,'bite_room_guest_quote_v1');f.calls[3].resolve(quote);await request;
 assert.equal(f.state.quote,quote);const rendered=f.renders;f.answerRead(0,view(25));await read;
 assert.equal(f.state.quote,quote);assert.equal(f.state.view.outlets[0].menu[0].price,20);assert.equal(f.status.textContent,'Review the server price before submitting.');assert.equal(f.renders,rendered);assert.equal(f.writes,0);
});
test('P094 earlier successful read cannot replace the explicit unknown-outcome retry notice',async()=>{
 const f=fixture();const read=f.ctx.refresh();const request=f.ctx.mutate('service',{service:'water',note:'Two bottles'});f.calls[3].reject(Error('network'));await request;
 assert.equal(f.state.attempt.key,KEY);const before=JSON.stringify(f.state.attempt),rendered=f.renders;f.answerRead(0,view(20));await read;
 assert.equal(JSON.stringify(f.state.attempt),before);assert.match(f.status.textContent,/retry the same request/);assert.equal(f.renders,rendered);assert.equal(f.writes,1);
});
test('P093 a fresh post-quote read still invalidates genuinely changed menu prices',async()=>{
 const f=fixture();const request=f.ctx.mutate('quote');f.calls[0].resolve(quote);await request;const read=f.ctx.refresh();f.answerRead(1,view(25));await read;
 assert.equal(f.state.quote,null);assert.equal(f.state.lines.length,1);assert.match(f.status.textContent,/review the current price/);assert.equal(f.writes,0);
});
test('P088 earlier access denial still fails closed even after a newer price review',async()=>{
 const f=fixture();const read=f.ctx.refresh();const request=f.ctx.mutate('quote');f.calls[3].resolve(quote);await request;f.calls[0].reject(Object.assign(Error('expired'),{code:'42501'}));f.calls[1].resolve([]);f.calls[2].resolve([]);await read;
 assert.equal(f.state.view,null);assert.equal(f.state.quote,null);assert.match(f.status.textContent,/expired or revoked/);assert.equal(f.writes,0);
});
