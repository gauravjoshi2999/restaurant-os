// Only the changed publication client. Read exact emitted JS bytes from stdin.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const win={confirm:()=>true};
vm.runInNewContext(fs.readFileSync(0,'utf8'),{window:win});
const api=win.BitePublicPresence;
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const status=(state,admin,flag)=>({version:1,property_id:id,admin,business_type:'hotel',
 name:'Fixture',restaurants:[],hotel:{state,revision:7,configured_room_types:3,
 ready:true,published_eligible:state==='published',applicable:true,advancement_stopped:flag}});
async function main(){
 for(const [state,admin,verb] of [['draft',false,'submit'],['pending_review',true,'approve'],
   ['approved_unpublished',false,'publish']]){
   for(const flag of [false,true,undefined,null,0,'false']){
     const m=api.model(status(state,admin,flag),id,admin);
     assert.equal(m.actions.some(x=>x.verb===verb),flag===false);
     if(flag!==false)assert.throws(()=>api.args(m,'hotel::'+verb));
     if(state!=='draft')assert.ok(m.actions.some(x=>x.verb===(admin?'request_changes':'pause')));
   }
 }
 const published=api.model(status('published',false,true),id,false);
 assert.ok(published.sections[0].link.endsWith(id));
 assert.ok(published.actions.some(a=>a.verb==='pause'));
 const events={},target={isConnected:true,contains:()=>true,querySelectorAll:()=>[],
   addEventListener:(name,cb)=>events[name]=cb};
 let reads=0,writes=0;
 const client={rpc:async(name,p)=>{
   assert.equal(p.p_property,id);
   if(name==='bite_property_public_presence_v1')
     return {data:status('pending_review',true,++reads>1)};
   assert.equal(name,'bite_property_listing_command_v1');
   assert.equal(p.p_action,'approve');
   ++writes;return {error:{code:'55000'}};
 }};
 api.mount(target,{client,propertyId:id,isAdmin:true,isCurrent:()=>true});
 await new Promise(setImmediate);
 assert.match(target.innerHTML,/Approve hotel/);
 const click=()=>events.click({target:{closest:()=>({dataset:{presenceAction:'hotel::approve'}})}});
 await click();await click();
 assert.equal(writes,1);assert.equal(reads,2);
 assert.doesNotMatch(target.innerHTML,/Approve hotel/);
 assert.match(target.innerHTML,/paused/);assert.match(target.innerHTML,/Request changes/);
 console.log('NEW_PAGES_FLAG_TYPES_WITHDRAWAL_AND_STALE_APPROVAL_REFRESH');
}
main().catch(err=>{console.error(err);process.exitCode=1});
