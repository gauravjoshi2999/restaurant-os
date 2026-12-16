const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(process.env.BITE_P051_SOURCE || path.join(__dirname,'../assets/owner-pro-restaurant.js'),'utf8');
const start = source.indexOf("form('r-item-save'");
const end = source.indexOf("on('r-qty'",start);
assert.ok(start >= 0);
const handler = source.slice(start,end < 0 ? source.length : end);
function fixture() {
  const blank = () => ({service:'dine-in',tableId:'t1',roomId:'',folioId:'',stayId:'',lines:[]});
  const R = {draft:blank()};
  const pending = [];
  let save, closed = 0, sequence = 0, current = true;
  const A = {scope:()=>({restaurantId:'r',propertyId:'p'}),assertCurrent:()=>{if(!current)throw Error('stale scope');},uid:()=>String(++sequence),rpc:(_name,args)=>new Promise(resolve=>pending.push(()=>resolve({lines:[{menuId:'tea',qty:args.p_lines[0].quantity,unitPricePaise:1000,totalPaise:args.p_lines[0].quantity*1000,optionChoiceIds:[],note:''}]})))};
  vm.runInNewContext(handler,{R,A,form:(_name,fn)=>{save=fn;},feature:()=>true,product:()=>({available:true,variants:[{id:'base'}],optionGroups:[]}),arr:x=>x||[],draft:()=>R.draft||(R.draft=blank()),lineFromQuote:x=>({...x}),closeSave:()=>closed++});
  return {R,blank,pending,save:(qty=1)=>save({menuId:'tea',variant:'base',qty}),closed:()=>closed,revoke:()=>{current=false;}};
}
for(const [name,change] of [
  ['replacement draft',f=>{f.R.draft=f.blank();}],
  ['cleared draft',f=>{f.R.draft=null;}],
  ['changed service',f=>{f.R.draft.service='takeaway';}],
  ['changed table',f=>{f.R.draft.tableId='t2';}],
  ['changed room/folio',f=>{f.R.draft.roomId='room2';f.R.draft.folioId='folio2';f.R.draft.stayId='stay2';}]
]) test('P051 stale quote does not mutate or close '+name,async()=>{
  const f=fixture(),original=f.R.draft,p=f.save();
  change(f);const target=f.R.draft;f.pending.shift()();
  assert.equal(await p,false);assert.equal(f.R.draft,target);assert.equal(original.lines.length,0);if(target)assert.equal(target.lines.length,0);assert.equal(f.closed(),0);
});
test('P051 ten rapid identical additions keep one line and ten quantities',async()=>{
  const f=fixture(),all=Array.from({length:10},()=>f.save());
  f.pending.reverse().forEach(resolve=>resolve());await Promise.all(all);
  assert.equal(f.R.draft.lines.length,1);assert.equal(f.R.draft.lines[0].qty,10);assert.equal(f.R.draft.lines[0].totalPaise,10000);
});
test('P051 quantity cap remains enforced after quote',async()=>{
  const f=fixture();let p=f.save(99);f.pending.shift()();await p;p=f.save();f.pending.shift()();await assert.rejects(p,/99/);assert.equal(f.R.draft.lines[0].qty,99);assert.equal(f.closed(),1);
});
test('P051 existing account scope denial is preserved',async()=>{
  const f=fixture(),p=f.save();f.revoke();f.pending.shift()();await assert.rejects(p,/stale scope/);assert.equal(f.R.draft.lines.length,0);assert.equal(f.closed(),0);
});
