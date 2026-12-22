'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/customer-smart-room.js'),'utf8');
const functions=source.slice(source.indexOf('async function mutate('),source.indexOf('function init('));
const TOKEN='a'.repeat(64),OTHER='b'.repeat(64),KEY='10000000-0000-4000-8000-000000000001';
function fixture(){
 const state={token:'',sequence:0,view:null,requests:[],assistance:[],outlet:null,lines:[],quote:null,attempt:null,storageKey:null,recoveryBlocked:false,busy:false};
 const document={visibilityState:'visible',body:{dataset:{}},getElementById:()=>null},dialog={open:false,close(){this.open=false;},showModal(){this.open=true;}},status={textContent:''};
 const control={disabled:false},calls=[],saved=new Map();let renders=0;
 const root={crypto:{randomUUID:()=>KEY},location:{hash:'',pathname:'/',search:''}};
 const ctx={ui:{page:"home",query:""},state,document,dialog,status,root,content:{querySelectorAll:()=>[control]},tokenPattern:/^[a-f0-9]{64}$/,recoveryWarning:'blocked',timer:null,returnFocus:null,URLSearchParams,history:{replaceState(){}},setInterval:()=>1,clearInterval(){},safeError:()=> 'unavailable',current:(seq,token)=>seq===state.sequence&&token===state.token&&dialog.open&&document.visibilityState!=='hidden',clearView(){state.view=null;state.quote=null;},render(){renders++;control.disabled=state.busy;},persist(){if(state.attempt)saved.set(state.token,state.attempt);else saved.delete(state.token);return true;},async refresh({initial=false}={}){state.sequence++;state.view={services:['water']};state.storageKey=state.token;if(initial)state.attempt=saved.get(state.token)||null;ctx.render();},rpc(name,args){return new Promise((resolve,reject)=>calls.push({name,args,resolve,reject}));}};
 vm.createContext(ctx);vm.runInContext(functions,ctx);
 return {state,dialog,status,document,control,calls,ctx,get renders(){return renders;}};
}
const ok={id:'task',status:'requested'};
for(const staleError of [false,true])test(`P094 stale ${staleError?'rejection':'success'} after same-token reopen cannot unlock a newer retry`,async()=>{
 const f=fixture();f.ctx.open(TOKEN);
 const first=f.ctx.mutate('service',{service:'water',note:'Two bottles'});assert.equal(f.calls.length,1);
 f.ctx.close();f.ctx.open(TOKEN);
 const second=f.ctx.mutate('retry');assert.equal(f.calls.length,2);assert.equal(f.calls[0].args.p_request,f.calls[1].args.p_request);
 const before=f.renders;if(staleError)f.calls[0].reject(Error('lost'));else f.calls[0].resolve(ok);await first;
 assert.equal(f.state.busy,true);assert.equal(f.control.disabled,true);assert.equal(f.renders,before);
 await f.ctx.mutate('retry');assert.equal(f.calls.length,2);
 f.calls[1].resolve(ok);await second;assert.equal(f.state.busy,false);assert.equal(f.control.disabled,false);assert.equal(f.state.attempt,null);
});
test('P094 current successful request unlocks after its own refresh advances sequence',async()=>{
 const f=fixture();f.ctx.open(TOKEN);const pending=f.ctx.mutate('service',{service:'water',note:''});const seq=f.state.sequence;
 f.calls[0].resolve(ok);await pending;assert(f.state.sequence>seq);assert.equal(f.state.busy,false);assert.equal(f.state.attempt,null);
});
test('P094 prior token response cannot unlock a different stay',async()=>{
 const f=fixture();f.ctx.open(TOKEN);const first=f.ctx.mutate('service',{service:'water',note:''});f.ctx.close();f.ctx.open(OTHER);const second=f.ctx.mutate('service',{service:'water',note:''});
 f.calls[0].resolve(ok);await first;assert.equal(f.state.busy,true);assert.equal(f.control.disabled,true);f.calls[1].resolve(ok);await second;assert.equal(f.state.busy,false);
});
test('P094 hidden current request still releases its own busy state, retaining retry key',async()=>{
 const f=fixture();f.ctx.open(TOKEN);const pending=f.ctx.mutate('service',{service:'water',note:''});f.document.visibilityState='hidden';f.state.sequence++;f.calls[0].resolve(ok);await pending;
 assert.equal(f.state.busy,false);assert.equal(f.state.attempt.key,KEY);
});

