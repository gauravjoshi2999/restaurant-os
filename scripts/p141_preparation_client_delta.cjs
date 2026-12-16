// Targeted UI regression only. No server connection, credentials or package checks.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const win={confirm:()=>true};
class Element {
  constructor(){this.nodes=[];this.events={};this.isConnected=true;}
  append(...els){this.nodes.push(...els)}
  replaceChildren(...els){this.nodes=els}
  addEventListener(name,fn){this.events[name]=fn}
  setAttribute(){}
  find(text){return this.nodes.find(n=>n.textContent===text)}
}
const ctx={window:win,document:{createElement:()=>new Element()}};
const legacy=process.argv[2]==='--legacy';
const sources=legacy?['hotel-cutover-preparation-stop-3b7f9620','owner-pro-settings-stop-3b7f9620']:
                     ['hotel-cutover-preparation-review','owner-pro-settings'];
const refresh=legacy?'legacy-hotel-prep-read':'public-presence-refresh';
const command=legacy?'legacy-hotel-prep-command':'hotel-cutover-preparation-command';
for(const file of sources){
 const folder=legacy?process.argv[3]:'assets';
 vm.runInNewContext(fs.readFileSync(folder+'/'+file+'.js','utf8'),ctx);
}
const api=win.BiteHotelCutoverPreparationReview;
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const state=(role,stopped)=>({version:1,mode:'preparation_only',property_id:id,actor_role:role,
 name:'Fixture',ready:true,advancement_stopped:stopped,
 state:role==='owner'?'admin_reviewed':'consent_recorded',revision:role==='owner'?2:1,
 public_route_changed:false,public_visibility_verified:false,legacy_withdrawal_requires_separate_action:true});
function simulated(role,failed=false){
 const calls=[];
 return {calls,async rpc(name,p){
   assert.equal(p.p_property,id);calls.push(name);
   if(name==='bite_hotel_cutover_preparation_read_v1'){
     if(failed&&calls.length>1)return {error:{code:'unavailable'}};
     return {data:state(role,calls.length>1)};
   }
   assert.equal(name,'bite_hotel_cutover_preparation_command_v1');
   assert.equal(p.p_action,role==='owner'?'confirm':'approve');
   return {error:{code:'55000'}};
 }};
}
async function main(){
 for(const failed of [false,true]){
   const client=simulated('admin',failed),target=new Element();
   await api.mountIfEligible(target,{client,propertyId:id,role:'admin',isCurrent:()=>true},
     ()=>assert.fail('unexpected fallback'));
   const first=target.find(api.labels.approve[0]);
   await Promise.all([first.events.click(),first.events.click()]);
   assert.equal(client.calls.length,3);
   assert.ok(!target.find(api.labels.approve[0]));
   assert.equal(!!target.find(api.labels.abort[0]),!failed);
   assert.ok(target.find('Refresh verified preparation status'));
   const actions={},scope={propertyId:id},sb=simulated('owner',failed);
   const routes=new Proxy({'property-profile':{module:'shell',render:()=>''}},
     {get:(t,k)=>t[k]??(t[k]={})});
   const A={routes,view:'property-profile',ctx:{sb,getAccess:()=>({role:'owner',property:{role:'owner',business_type:'hotel'}})},
     s:{uiLanguage:'en'},scope:()=>scope,current:x=>x===scope,assertCurrent:x=>assert.equal(x,scope),
     panel:(label,s)=>s,btn:label=>'['+label+']',e:String,note:String,can:()=>true,form:()=>{},
     on:(k,v)=>actions[k]=v,confirm:x=>{A.submit=x.onConfirm},mutate:(_,cb)=>cb(),refresh:()=>{}};
   win.BiteOwnerProfessionalSettings(A,{});
   await actions[refresh]();
   const view=routes['property-profile'].render;
   assert.ok(view().includes('['+api.labels.confirm[0]+']'));
   actions[command]({key:'confirm'});
   await assert.rejects(A.submit(),failed?/unconfirmed/:/stopped/);
   assert.ok(!view().includes('['+api.labels.confirm[0]+']'));
   assert.equal(view().includes('['+api.labels.withdraw[0]+']'),!failed);
   assert.throws(()=>actions[command]({key:'confirm'}));
   assert.equal(sb.calls.length,3);
 }
 console.log(legacy?'NEW_PACKAGED_LEGACY_OWNER_ADMIN_STALE_AND_FAILED_REFRESH':'NEW_PREPARATION_OWNER_AND_ADMIN_STALE_REFRESH_AND_READ_FAILURE');
}
main().catch(e=>{console.error(e);process.exitCode=1});
