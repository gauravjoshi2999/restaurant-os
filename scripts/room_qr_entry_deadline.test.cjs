'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/room-qr-entry.js'),'utf8');
const ROOM='10000000-0000-4000-8000-000000000001',TOKEN='a'.repeat(64),NEXT='b'.repeat(64);
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
function fixture(){
 const timers=new Map(),calls=[];let serial=0;
 const ctx={module:{exports:{}},setTimeout(fn,ms){const id=++serial;timers.set(id,{fn,ms});return id;},clearTimeout(id){timers.delete(id);}};
 vm.runInNewContext(source,ctx);
 const client={rpc(name,args){return new Promise((resolve,reject)=>calls.push({name,args,resolve,reject}));}};
 return {verify:token=>ctx.module.exports.verifyEntry(client,ROOM,token),calls,timers,expire(){assert.equal(timers.size,1,'verification must have a finite deadline');const [id,t]=[...timers][0];assert.equal(t.ms,15000);timers.delete(id);t.fn();}};
}
test('P087 hanging printed QR authorization fails closed and permits explicit retry; late success never opens guest access',async()=>{
 const f=fixture(),first=f.verify(TOKEN);let result='pending';const settled=first.then(x=>result=x,()=>result='error');
 assert.equal(f.calls.length,1);f.expire();await settled;assert.equal(result,'error');assert.equal(f.timers.size,0);
 const retry=f.verify(NEXT);let next='pending';const completed=retry.then(x=>next=x);assert.equal(f.calls.length,2);assert.equal(f.calls[1].args.p_token,NEXT);
 f.calls[0].resolve({data:true,error:null});await flush();assert.equal(result,'error');assert.equal(next,'pending');assert.equal(f.timers.size,1);
 f.calls[1].resolve({data:false,error:null});await completed;assert.equal(next,false);assert.equal(f.timers.size,0);
});
test('P087 late transport rejection after deadline cannot authorize or leave a pending timer',async()=>{
 const f=fixture(),first=f.verify(TOKEN);const rejected=assert.rejects(first,/verify/i);f.expire();await rejected;f.calls[0].reject(Error('late synthetic transport failure'));await flush();assert.equal(f.timers.size,0);assert.equal(f.calls.length,1);
});
test('P087 successful response clears the deadline without any additional request',async()=>{
 const f=fixture(),p=f.verify(TOKEN);assert.equal(f.timers.size,1);f.calls[0].resolve({data:true,error:null});assert.equal(await p,true);assert.equal(f.timers.size,0);assert.equal(f.calls.length,1);
});
