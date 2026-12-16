'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('assets/super-admin-workspace.js','utf8');
const start=source.indexOf(' async function showBusinesses('),end=source.indexOf(' async function listing(',start);
assert.ok(start>=0&&end>start);
function harness(reply,{active=true}={}){
 let html='',calls=[];
 const element={get innerHTML(){return html},set innerHTML(v){html=v},querySelector:()=>({disabled:false})};
 const ctx={sb:{rpc(name,args){calls.push({name,args});return Promise.resolve(reply)}}};
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const sandbox={ctx,businessType:'all',businessSearch:'',businessOffset:0,businessTotal:0,businessRows:0,current:'restaurants',businessView:true,checked:async p=>{const r=await p;if(r.error)throw r.error;return r.data},valid:()=>active,loading(){},button:(l,a,v='')=>'<button>'+esc(l)+' '+esc(a)+' '+esc(v)+'</button>',heading:(t,c,a)=>esc(t)+esc(c)+a,pill:esc,field:(l,v)=>esc(l)+': '+esc(v),when:esc,esc,status:()=>'',host:()=>element};
 vm.runInNewContext(source.slice(start,end)+'\nthis.load=showBusinesses;',sandbox);
 return {load:sandbox.load,get html(){return html},calls};
}
const hotel={id:'a',name:'<Hotel>',business_type:'hotel',created_at:'2026-12-08',active_owner_count:1,outlet_count:0,published_outlet_count:0,configured_public_room_types:2,outlets:[]};
const hybrid={...hotel,id:'b',name:'Hybrid',business_type:'hybrid',active_owner_count:0,configured_public_room_types:0};
test('All businesses displays hotel only and unlinked hybrid, no false publication',async()=>{
 const h=harness({data:{rows:[hotel,hybrid],total_count:2}});
 await h.load(1);assert.equal(h.calls[0].name,'bite_admin_property_directory_v1');
 assert.match(h.html,/&lt;Hotel&gt;/);assert.match(h.html,/Hotel Only/);
 assert.match(h.html,/Outlet link required/);assert.match(h.html,/publication not verified/);
 assert.match(h.html,/Owner access missing/);assert.match(h.html,/Restaurant reviews/);
});
test('failed RPC is not presented as empty directory',async()=>{
 const h=harness({error:Error('not installed')});await h.load(1);
 assert.match(h.html,/directory unavailable/i);assert.match(h.html,/not installed/);
 assert.doesNotMatch(h.html,/No matching registered properties/);
});
test('stale response does not render another session',async()=>{
 const h=harness({data:{rows:[hotel],total_count:1}},{active:false});await h.load(1);assert.equal(h.html,'');
});
test('invalid server status fails closed',async()=>{
 const h=harness({data:{rows:[{...hotel,published_outlet_count:1}],total_count:1}});await h.load(1);
 assert.match(h.html,/directory unavailable/i);assert.doesNotMatch(h.html,/&lt;Hotel&gt;/);
});
