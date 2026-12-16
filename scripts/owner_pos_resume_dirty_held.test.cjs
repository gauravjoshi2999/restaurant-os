const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-restaurant.js'),'utf8');
const handler=src.split('\n').find(line=>line.startsWith("on('r-resume',"));
assert.ok(handler,'extract actual held-bill resume handler');
function fixture({dirty=true,same=true,heldStatus='held',saveOK=true}={}){
 const held={id:'held-a',heldId:'held-a',status:heldStatus,revision:4,lines:[{id:'tea',qty:1}],discountPaise:0,guest:'Old guest'};
 const local={...structuredClone(held),heldId:same?'held-a':'held-b',revision:3};
 const R={held:[held],draft:local,dirty,quote:{token:'old'}},calls=[],confirms=[],handlers={};
 const A={close:()=>calls.push('close'),go:async name=>{calls.push(name);return true;},confirm:options=>confirms.push(options)};
 vm.runInNewContext(handler,{R,A,copy:structuredClone,on:(id,fn)=>handlers[id]=fn,holdCurrent:async()=>{calls.push('hold');return saveOK;}});
 return {R,local,held,calls,confirms,resume:()=>handlers['r-resume']({id:'held-a'})};
}
for(const [name,edit] of [
 ['changed quantity',d=>d.lines[0].qty=3],
 ['added item',d=>d.lines.push({id:'toast',qty:2})],
 ['removed last item',d=>d.lines=[]],
 ['changed customer and discount',d=>{d.guest='New guest';d.discountPaise=250;}]
])test('resume same dirty held bill retains '+name,async()=>{
 const f=fixture();edit(f.local);const original=structuredClone(f.local);
 assert.equal(await f.resume(),true);assert.equal(f.R.draft,f.local);assert.deepEqual(f.R.draft,original);
 assert.equal(f.R.dirty,true);assert.equal(f.R.quote,null);assert.deepEqual(f.calls,['close','new-bill']);assert.equal(f.confirms.length,0);
});
test('dirty same bill retains original revision rather than silently rebasing',async()=>{
 const f=fixture();await f.resume();assert.equal(f.R.draft.revision,3);assert.equal(f.R.dirty,true);assert.equal(f.held.revision,4);
});
test('clean same bill uses latest held snapshot',async()=>{
 const f=fixture({dirty:false});assert.equal(await f.resume(),true);assert.notEqual(f.R.draft,f.local);assert.deepEqual(f.R.draft,f.held);assert.equal(f.R.dirty,false);assert.equal(f.R.quote,null);
});
test('unavailable held bill does not overwrite current draft',async()=>{
 const f=fixture({heldStatus:'void'});assert.equal(await f.resume(),false);assert.equal(f.R.draft,f.local);assert.equal(f.R.dirty,true);assert.deepEqual(f.calls,[]);
});
test('another draft still requires confirmed successful Hold before switching',async()=>{
 const f=fixture({same:false});await f.resume();assert.equal(f.R.draft,f.local);assert.equal(f.confirms.length,1);assert.deepEqual(f.calls,[]);
 assert.equal(await f.confirms[0].onConfirm(),true);assert.deepEqual(f.R.draft,f.held);assert.deepEqual(f.calls,['hold','close','new-bill']);
});
test('another draft remains intact if Hold fails',async()=>{
 const f=fixture({same:false,saveOK:false});await f.resume();assert.equal(await f.confirms[0].onConfirm(),false);assert.equal(f.R.draft,f.local);assert.equal(f.R.dirty,true);assert.deepEqual(f.calls,['hold']);
});
