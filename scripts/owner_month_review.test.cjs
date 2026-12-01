'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const api=require('../assets/owner-month-review.js'),today='2026-12-01',month='2026-11';
const base=()=>({version:1,rights:{finance:true},businessDayCutoff:'11:00 Asia/Kolkata',ledger:[],expenses:[],cashClosings:[]});
const row=(id,kind,source,amountPaise,direction,method=null,depositApplied=false)=>({id,kind,source,amountPaise,direction,method,depositApplied,day:'2026-11-30'});
test('completed business month boundaries and leap February',()=>{
 assert.deepEqual(api.range(month,today),{from:'2026-11-01',to:'2026-11-30',days:30});
 assert.equal(api.previousMonth(today),month);assert.equal(api.range('2024-02',today).days,29);
 for(const m of ['2026-12','2027-01','2026-13','2026-2','1999-01'])assert.throws(()=>api.range(m,today));
 assert.throws(()=>api.range(month,'2026-11-30'));
});
test('recorded sales are separate from actual movements, deposits and opening-like collections',()=>{
 const d=base();d.ledger=[row('a','sale','hotel',10000,'noncash'),row('b','sale','pos',7000,'noncash'),row('c','sale','online',2500,'noncash'),row('d','collection','manual',5000,'in','cash'),row('e','expense','payroll',2000,'out','cash'),row('f','transfer','hotel',800,'out','cash',true),row('g','deposit-in','hotel',300,'in','upi'),row('h','expense','manual',100,'out','unknown'),row('i','noncash','manual',500,'noncash')];
 const v=api.summarize(d,month,today);assert.deepEqual(v.sales,{hotel:10000,pos:7000,online:2500,other:0});assert.deepEqual(v.movement.cash,{in:5000,out:2000});assert.deepEqual(v.movement.upi,{in:300,out:0});assert.equal(v.movement.other.out,100);assert.equal(v.reviewOnly,true);assert.equal('profit' in v,false);
});
test('expense bill period is separated from payments after month end and older bills',()=>{
 const d=base();d.expenses=[{id:'a',day:'2026-11-10',amountPaise:10001,payments:[{id:'p',day:'2026-11-15',amountPaise:4001},{id:'q',day:'2026-12-01',amountPaise:6000}]},{id:'b',day:'2026-10-20',amountPaise:200,payments:[{id:'r',day:'2026-11-01',amountPaise:200}]}];assert.deepEqual(api.summarize(d,month,today).expenses,{billed:10001,paidByEnd:4001,dueByEnd:6000});
});
test('only active Professional cash snapshots count, reopened and missing are not zero or confirmed open',()=>{
 const d=base();d.cashClosings=[{id:'a',day:'2026-11-30',status:'reopened'},{id:'b',day:'2026-11-29',status:'closed',countedPaise:900,expectedPaise:1000,variancePaise:-100}];
 const c=api.summarize(d,month,today).closings;assert.equal(c.recorded,1);assert.equal(c.withoutProfessionalSnapshot,29);assert.equal(c.varianceDays,1);assert.equal(c.monthEnd,null);
});
test('fail closed for missing rights, invalid cutoff, missing fields, unrelated or duplicate ledger, overallocated expense and invalid variance',()=>{
 const variants=[{...base(),rights:{finance:false}},{...base(),businessDayCutoff:'00:00'},{...base(),expenses:null},{...base(),ledger:[{...row('a','sale','hotel',100,'noncash'),day:'2026-10-31'}]},{...base(),ledger:[row('a','sale','hotel',100,'noncash'),row('a','sale','pos',100,'noncash')]},{...base(),expenses:[{id:'a',day:'2026-11-01',amountPaise:1,payments:[{id:'p',day:'2026-11-01',amountPaise:2}]}]},{...base(),cashClosings:[{id:'a',day:'2026-11-30',status:'closed',expectedPaise:100,countedPaise:0,variancePaise:100}]}];
 for(const d of variants)assert.throws(()=>api.summarize(d,month,today));
});
function fixture(rows,{count=rows.length,error=null}={}){
 const calls=[];return {calls,client:{from(...a){calls.push(['from',...a]);return {select(...a){calls.push(['select',...a]);return this},eq(...a){calls.push(['eq',...a]);return this},gte(...a){calls.push(['gte',...a]);return this},lte(...a){calls.push(['lte',...a]);return this},order(){return this},range(a,b){return Promise.resolve({data:rows.slice(a,b+1),count,error});}}}}};
}
test('old room register uses completed departure month and minimal fields, never adds snapshots to ledger',async()=>{
 const x={id:'a',entry_kind:'room',property_id:'p',departure_date:'2026-11-30',amount:'100.05',received_amount:'50.05',received_date:null};
 const f=fixture([x]);const v=await api.reference({client:f.client,kind:'room',scopeId:'p',month,today});assert.equal(v.billed,10005);assert.equal(v.received,5005);assert.equal(v.undatedCount,1);assert.equal(v.referenceOnly,true);assert.doesNotMatch(JSON.stringify(f.calls),/customer_name|customer_phone|guest_details/);assert.ok(f.calls.some(a=>a[0]==='gte'&&a[1]==='departure_date'));
 for(const bad of [fixture([{...x,property_id:'other'}]),fixture([x,x]),fixture([x],{count:2}),fixture([],{error:Error('denied')})])await assert.rejects(api.reference({client:bad.client,kind:'room',scopeId:'p',month,today}));
 await assert.rejects(api.reference({client:f.client,kind:'room',scopeId:'p',month,today,isCurrent:()=>false}));
});
test('historical POS receipt query uses actual receipt date rather than bill date',async()=>{
 const f=fixture([{id:'a',entry_kind:'pos',restaurant_id:'r',received_date:'2026-11-20',amount:200,received_amount:150}]);
 const v=await api.reference({client:f.client,kind:'pos',scopeId:'r',month,today,byReceipt:true});assert.equal(v.received,15000);assert.ok(f.calls.some(a=>a[0]==='gte'&&a[1]==='received_date'));
});
test('monthly review is on demand inside existing Reports and has no financial command or posting',()=>{
 const source=fs.readFileSync('assets/owner-pro-operations.js','utf8'),part=source.slice(source.indexOf("A.on('op-month-review'"),source.indexOf("A.on('op-report-preset'"));assert.match(part,/owner_operations_workspace/);assert.match(part,/A\.can\('settings'\)/);assert.match(part,/A\._modalSequence===sequence/);assert.match(part,/PREVIEW ONLY/);assert.doesNotMatch(part,/owner_operations_command|\.insert\(|\.update\(|\.delete\(|A\.mutate\(/);
});
