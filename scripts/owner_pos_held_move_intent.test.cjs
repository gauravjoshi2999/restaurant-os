const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-restaurant.js'),'utf8');
const handler=source.split('\n').find(l=>l.startsWith("form('r-table-move',"));
assert.ok(handler,'extract actual move handler');
function fixture({dirty=false,active='a',saveOK=true,featureOK=true}={}){
 const a={id:'a',status:'held',revision:0,service:'dine-in',tableId:'t1',lines:[{id:'tea',qty:1}]};
 const b={id:'b',status:'held',revision:3,service:'dine-in',tableId:'t2',lines:[{id:'toast',qty:2}]};
 const draft={heldId:active,lines:[{id:'local',qty:9}]},quote={token:'old'};
 const R={held:[a,b],tables:[{id:'t1'},{id:'t2'},{id:'t3'}],draft,dirty,quote};
 const forms={},calls=[];
 vm.runInNewContext(handler,{R,form:(id,fn)=>forms[id]=fn,feature:()=>featureOK,commit:async(key,fn)=>saveOK?fn():false,actualRPC:(name,payload,options)=>{calls.push({name,payload:{...payload},options:{...options}});return {id:'a'};}});
 return {a,b,R,draft,quote,calls,move:(v={})=>forms['r-table-move']({billId:'a',tableId:'t2',mergeId:'',...v})};
}
async function blocked(f,v){await assert.rejects(f.move(v));assert.equal(f.calls.length,0);assert.equal(f.R.draft,f.draft);assert.equal(f.R.quote,f.quote);}
test('disappeared explicit merge target cannot become a plain move',async()=>{const f=fixture();f.R.held=[f.a];await blocked(f,{mergeId:'b'});});
test('terminal merge target cannot be used',async()=>{const f=fixture();f.b.status='void';await blocked(f,{mergeId:'b'});});
test('merge target must belong to chosen destination table',async()=>{const f=fixture();await blocked(f,{mergeId:'b',tableId:'t3'});});
test('cannot merge a source bill into itself',async()=>{const f=fixture();await blocked(f,{mergeId:'a'});});
test('non-held source is rejected',async()=>{const f=fixture();f.a.status='void';await blocked(f);});
test('non-dine-in source is rejected',async()=>{const f=fixture();f.a.service='takeaway';await blocked(f);});
test('non-dine-in destination is rejected',async()=>{const f=fixture();f.b.service='room-service';await blocked(f,{mergeId:'b'});});
test('missing destination table is rejected',async()=>{const f=fixture();await blocked(f,{tableId:'gone'});});
test('same source table is rejected',async()=>{const f=fixture();await blocked(f,{tableId:'t1'});});
test('dirty local source is preserved instead of moving an older cloud snapshot',async()=>{const f=fixture({dirty:true});await blocked(f);assert.equal(f.R.dirty,true);});
test('dirty local merge destination is preserved',async()=>{const f=fixture({dirty:true,active:'b'});await blocked(f,{mergeId:'b'});assert.equal(f.R.dirty,true);});
test('valid separate move uses canonical RPC, including revision zero',async()=>{const f=fixture();await f.move();assert.deepEqual(f.calls,[{name:'bite_owner_pos_draft_v1',payload:{id:'a',revision:0,table_id:'t2',merge_id:null,merge_revision:null},options:{p_action:'move'}}]);assert.equal(f.R.draft,null);assert.equal(f.R.dirty,false);assert.equal(f.R.quote,null);});
test('valid merge keeps the exact destination id and revision',async()=>{const f=fixture({active:'b'});await f.move({mergeId:'b'});assert.equal(f.calls[0].payload.merge_id,'b');assert.equal(f.calls[0].payload.merge_revision,3);assert.equal(f.R.quote,null);});
test('unrelated dirty draft is not discarded by a valid move',async()=>{const f=fixture({dirty:true,active:'c'});await f.move();assert.equal(f.calls.length,1);assert.equal(f.R.draft,f.draft);assert.equal(f.R.dirty,true);assert.equal(f.R.quote,f.quote);});
test('failed move leaves draft and quote untouched',async()=>{const f=fixture({saveOK:false});assert.equal(await f.move(),false);assert.equal(f.calls.length,0);assert.equal(f.R.draft,f.draft);assert.equal(f.R.quote,f.quote);});
test('unavailable feature sends no request',async()=>{const f=fixture({featureOK:false});assert.equal(await f.move(),false);assert.equal(f.calls.length,0);});
