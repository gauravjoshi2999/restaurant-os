const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(process.env.BITE_POS_EDIT_SOURCE || path.join(__dirname,'../assets/owner-pro-restaurant.js'),'utf8');
const start = source.indexOf("form('r-item-save'");
const end = source.indexOf("on('r-qty'",start);
assert.ok(start >= 0);
const handler = source.slice(start,end < 0 ? source.length : end);
function fixture() {
  const line={id:'edit-me',menuId:'tea',qty:2,unitPricePaise:1000,totalPaise:2000,optionChoiceIds:[],note:''};
  const R={draft:{service:'dine-in',tableId:'t1',lines:[line]}};
  const pending=[];let submit,closed=0,seq=0;
  const A={scope:()=>({restaurantId:'r',propertyId:'p'}),assertCurrent:()=>{},uid:()=>`new-${++seq}`,rpc:(_name,args)=>new Promise(resolve=>pending.push(()=>{
    const x=args.p_lines[0],unit=x.option_choice_ids.includes('large')?1500:1000;
    resolve({lines:[{menuId:x.menu_item_id,qty:x.quantity,unitPricePaise:unit,totalPaise:unit*x.quantity,optionChoiceIds:x.option_choice_ids,note:x.note}]});
  }))};
  vm.runInNewContext(handler,{R,A,form:(_name,fn)=>{submit=fn;},feature:()=>true,product:()=>({id:'tea',available:true,variants:[{id:'base'},{id:'large'}],optionGroups:[]}),arr:x=>x||[],draft:()=>R.draft,lineFromQuote:x=>({...x}),closeSave:()=>closed++});
  const send=(overrides={})=>submit({menuId:'tea',lineId:line.id,variant:'large',qty:3,...overrides});
  return {R,line,pending,send,closed:()=>closed};
}
for(const [name,change] of [
  ['removed line',f=>{f.R.draft.lines=[];}],
  ['new quantity',f=>{f.line.qty=4;f.line.totalPaise=4000;}],
  ['replaced line object',f=>{f.R.draft.lines=[{...f.line}];}],
  ['changed note',f=>{f.line.note='no sugar';}],
  ['changed option choices',f=>{f.line.optionChoiceIds.push('large');}]
])test('stale POS edit never resurrects or overwrites '+name,async()=>{
  const f=fixture(),p=f.send();change(f);const snapshot=JSON.stringify(f.R.draft.lines);f.pending.shift()();
  assert.equal(await p,false);assert.equal(JSON.stringify(f.R.draft.lines),snapshot);assert.equal(f.closed(),0);
});
test('missing edit line before quote must not create a new item',async()=>{
  const f=fixture();f.R.draft.lines=[];const p=f.send();if(f.pending.length)f.pending.shift()();
  assert.equal(await p,false);assert.equal(f.R.draft.lines.length,0);assert.equal(f.closed(),0);
});
test('unchanged reviewed line receives the new variant and quantity',async()=>{
  const f=fixture(),p=f.send();f.pending.shift()();await p;
  const line=f.R.draft.lines[0];assert.equal(line.id,'edit-me');assert.equal(line.qty,3);assert.equal(line.totalPaise,4500);assert.deepEqual(Array.from(line.optionChoiceIds),['large']);assert.equal(f.closed(),1);
});
test('different line change does not invalidate an otherwise current edit',async()=>{
  const f=fixture(),p=f.send();f.R.draft.lines.push({id:'other',qty:5});f.pending.shift()();await p;
  assert.equal(f.R.draft.lines.length,2);assert.equal(f.R.draft.lines[0].totalPaise,4500);assert.equal(f.R.draft.lines[1].qty,5);
});
test('fresh addition of a different variant still creates a separate line',async()=>{
  const f=fixture(),p=f.send({lineId:'',qty:1});f.pending.shift()();await p;
  assert.equal(f.R.draft.lines.length,2);assert.equal(f.R.draft.lines[0].qty,2);assert.equal(f.R.draft.lines[1].totalPaise,1500);
});
