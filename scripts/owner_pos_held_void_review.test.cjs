const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-restaurant.js'),'utf8');
const extract=prefix=>src.split('\n').find(line=>line.startsWith(prefix));
const open=extract("on('r-void-held',"),submit=extract("form('r-void-held',");
assert.ok(open&&submit,'extract the actual Held void review and submit handlers');
function fixture({status='held',revision=7,saveOK=true,featureOK=true,sameDraft=true}={}){
 const bill={id:'held-a',status,revision,lines:[{id:'tea',qty:2}]};
 const draft={heldId:sameDraft?'held-a':'held-b',lines:[{id:'tea',qty:3}]};
 const quote={token:'local'},R={held:[bill],draft,dirty:true,quote};
 const actions={},forms={},modals=[],calls=[];
 const A={modal:o=>{modals.push(o);return true;},field:()=>'',note:()=>''};
 const ctx={R,A,hidden:(name,value)=>'['+name+'='+value+']',formHTML:(name,body)=>body,
  on:(name,fn)=>actions[name]=fn,form:(name,fn)=>forms[name]=fn,feature:()=>featureOK,
  actualRPC:(name,payload,options)=>{calls.push({name,payload:{...payload},options:{...options}});return {id:payload.id};},
  commit:async(name,fn)=>saveOK?fn():false};
 vm.runInNewContext(open+'\n'+submit,ctx);
 return {bill,draft,quote,R,modals,calls,open:(id='held-a')=>actions['r-void-held']({id}),submit:(v={})=>forms['r-void-held']({id:'held-a',revision:'7',reason:'Duplicate draft',...v})};
}
test('review carries the exact reviewed revision',()=>{const f=fixture();assert.equal(f.open(),true);assert.match(f.modals[0].body,/\[revision=7\]/);});
test('unknown or non-held record cannot open a void review',()=>{const f=fixture({status:'void'});assert.equal(f.open(),false);assert.equal(f.open('unknown'),false);assert.equal(f.modals.length,0);});
test('changed revision after opening review does not send an RPC',async()=>{const f=fixture();f.open();f.bill.revision=8;await assert.rejects(f.submit());assert.equal(f.calls.length,0);assert.equal(f.R.draft,f.draft);});
test('missing reviewed revision does not send an RPC',async()=>{const f=fixture();await assert.rejects(f.submit({revision:undefined}));assert.equal(f.calls.length,0);});
test('record no longer held cannot be voided from an old review',async()=>{const f=fixture();f.open();f.bill.status='void';await assert.rejects(f.submit());assert.equal(f.calls.length,0);});
test('invalid current revision cannot open or submit a review',async()=>{const f=fixture({revision:'7'});assert.equal(f.open(),false);await assert.rejects(f.submit());assert.equal(f.calls.length,0);});
test('unchanged reviewed revision sends only the existing canonical void RPC',async()=>{const f=fixture();f.open();const result=await f.submit();assert.equal(result.id,'held-a');assert.deepEqual(f.calls,[{name:'bite_owner_pos_draft_v1',payload:{id:'held-a',revision:7,reason:'Duplicate draft'},options:{p_action:'void'}}]);});
test('revision zero is valid and not mistaken for a missing review',async()=>{const f=fixture({revision:0});f.open();await f.submit({revision:'0'});assert.equal(f.calls[0].payload.revision,0);});
test('confirmed void of current bill clears only that local bill and stale quote',async()=>{const f=fixture();await f.submit();assert.equal(f.R.draft,null);assert.equal(f.R.dirty,false);assert.equal(f.R.quote,null);});
test('failed void keeps draft, dirty flag and quote',async()=>{const f=fixture({saveOK:false});assert.equal(await f.submit(),false);assert.equal(f.R.draft,f.draft);assert.equal(f.R.dirty,true);assert.equal(f.R.quote,f.quote);});
test('voiding a different held bill preserves current local draft',async()=>{const f=fixture({sameDraft:false});await f.submit();assert.equal(f.R.draft,f.draft);assert.equal(f.R.dirty,true);assert.equal(f.R.quote,f.quote);});
test('unavailable feature sends no request',async()=>{const f=fixture({featureOK:false});assert.equal(await f.submit(),false);assert.equal(f.calls.length,0);});
