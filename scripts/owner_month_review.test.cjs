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

test('approved payroll separates earned, bonus, deductions and applied advance from actual salary payments',()=>{
 const d={rights:{payroll:true},payrolls:[{id:'p',month,status:'approved',lines:[{staffId:'e',reviewed:true,earnedPaise:100000,bonusPaise:5000,deductionPaise:2000,advancePaise:10000}],payments:[{id:'a',staffId:'e',day:'2026-11-20',amountPaise:30000},{id:'b',staffId:'e',day:'2026-12-01',amountPaise:63000},{id:'c',staffId:'unmatched',day:'2026-11-20',amountPaise:10}]}]};
 const p=api.payrollEvidence(d,month,today);assert.deepEqual(p,{status:'approvedLines',lines:1,earned:100000,bonus:5000,deduction:2000,advanceApplied:10000,paidByEnd:30000,paidAfterEnd:63000,unmatchedPayments:1});
 assert.equal(api.payrollEvidence({rights:{payroll:false}},month,today).status,'unavailable');assert.equal(api.payrollEvidence({rights:{payroll:true},payrolls:[]},month,today).status,'notPrepared');
 assert.throws(()=>api.payrollEvidence({...d,payrolls:[{...d.payrolls[0],lines:[{...d.payrolls[0].lines[0],reviewed:false}]}]},month,today));
});
test('settlement evidence is based on batch end date and does not invent bank verification',()=>{
 const d={rights:{settlements:true},settlements:[{id:'a',day:'2026-11-15',status:'Matched',receivedPaise:100,netPaise:99},{id:'b',day:'2026-11-30',status:'Pending',receivedPaise:null,netPaise:1000}]};
 assert.deepEqual(api.settlementEvidence(d,month,today),{status:'recordedBatches',count:2,matched:1,pending:1,matchedDifference:1});
 assert.throws(()=>api.settlementEvidence({...d,settlements:[{...d.settlements[0],receivedPaise:null}]},month,today));
});
test('stock movement evidence uses actual unit cost, exact scaled quantities and leaves missing costs unknown',async()=>{
 const x={id:'a',restaurant_id:'r',movement_date:'2026-11-30',movement_type:'adjustment_out',quantity:'1.125',unit_cost:'20.01',owner_recipe_use_id:'use1'};
 const f=fixture([x,{...x,id:'b',quantity:'2.000',unit_cost:null},{...x,id:'c',movement_type:'wastage',owner_recipe_use_id:null,quantity:'0.500',unit_cost:'10.01'},{...x,id:'d',movement_type:'purchase',owner_recipe_use_id:null,quantity:'2.000',unit_cost:'10.00'}]);
 const v=await api.stockEvidence({client:f.client,restaurantId:'r',month,today});assert.deepEqual(v.recipe,{rows:2,missing:1,knownValuePaise:2251});assert.deepEqual(v.waste,{rows:1,missing:0,knownValuePaise:501});assert.equal(v.otherOut.rows,0);assert.equal(v.referenceOnly,true);
 assert.doesNotMatch(JSON.stringify(f.calls),/notes|description|owner_unit_cost/);
 for(const bad of [fixture([{...x,restaurant_id:'other'}]),fixture([x,x]),fixture([x],{count:2}),fixture([{...x,quantity:'0.0001'}])])await assert.rejects(api.stockEvidence({client:bad.client,restaurantId:'r',month,today}));
});

const scopeUuid='00000000-0000-4000-8000-000000000001',saleUuid='00000000-0000-4000-8000-000000000002',otherUuid='00000000-0000-4000-8000-000000000003';
function taxFixture(rows){const calls=[];return {calls,client:{from(table){calls.push(['from',table]);return {select(...x){calls.push(['select',...x]);return this},eq(...x){calls.push(['eq',...x]);return this},in(...x){calls.push(['in',...x]);return Promise.resolve({data:rows,count:rows.length,error:null});}}}}};}
test('hotel tax reads canonical sale IDs and only GST snapshot fields; no guessed tax for absent source',async()=>{
 const d=base();d.ledger=[{...row('sale1','sale','hotel',10000,'noncash'),ref:saleUuid},{...row('sale2','sale','hotel',7000,'noncash'),ref:otherUuid}];
 const f=taxFixture([{id:saleUuid,property_id:scopeUuid,status:'settled',gst:[{cgst:'2.50',sgst:'2.50'},{cgst:'-0.50',sgst:'-0.50'}]}]);
 const v=await api.taxEvidence({client:f.client,data:d,source:'hotel',scopeId:scopeUuid,month,today});
 assert.equal(v.recordedTax,400);assert.equal(v.cgst,200);assert.equal(v.recorded,1);assert.equal(v.missing,1);assert.doesNotMatch(JSON.stringify(f.calls),/guest|phone|entries/);assert.match(JSON.stringify(f.calls),/invoice_snapshot->gst/);
 await assert.rejects(api.taxEvidence({client:taxFixture([{id:saleUuid,property_id:otherUuid,status:'settled',gst:[]}]).client,data:d,source:'hotel',scopeId:scopeUuid,month,today}));
});
test('online snapshot zero is a recorded fact only; refunded order remains flagged',async()=>{
 const d=base();d.ledger=[{...row('sale1','sale','online',10000,'noncash'),ref:saleUuid}];
 const f=taxFixture([{order_id:saleUuid,restaurant_id:scopeUuid,is_demo:false,payment_status:'partially_refunded',tax_amount:'0.00',refund_amount_actual:'10.00'}]);
 const v=await api.taxEvidence({client:f.client,data:d,source:'online',scopeId:scopeUuid,month,today});assert.equal(v.recorded,1);assert.equal(v.emptyOrZero,1);assert.equal(v.refundAffected,1);assert.equal(v.referenceOnly,true);
});
test('opening entries are evidence only and cash continuity avoids adding an opening twice',async()=>{
 const x={id:'a',property_id:scopeUuid,entry_date:'2026-11-01',kind:'opening',amount:'100.05',method:'Cash'};
 const f=fixture([x]);const opening=await api.openingEvidence({client:f.client,propertyId:scopeUuid,month,today});assert.equal(opening.cash,10005);assert.equal(opening.count,1);assert.doesNotMatch(JSON.stringify(f.calls),/account_note|description/);
 const d=base();d.ledger=[row('a','collection','manual',5000,'in','cash')];d.cashClosings=[{id:'p',day:'2026-10-31',status:'closed',countedPaise:10000,expectedPaise:10000,variancePaise:0},{id:'e',day:'2026-11-30',status:'closed',countedPaise:14000,expectedPaise:15000,variancePaise:-1000}];const summary=api.summarize(d,month,today);
 assert.equal(api.cashContinuity(d,summary,opening).status,'openingOverlap');assert.deepEqual(api.cashContinuity(d,summary,{...opening,cash:0}),{status:'comparison',start:10000,end:14000,expected:15000,difference:-1000});assert.equal(api.cashContinuity(d,summary,null).status,'unavailable');
});

const bankParser=require('../assets/owner-historical-csv.js').parse;
const bankCsv=rows=>api.bankTemplate()+rows.join('\n');
const bankOpening={referenceOnly:true,count:0,ledgerIds:[]};
const bankArgs={parse:bankParser,month,today,openingBalance:'100.00',closingBalance:'100.00'};
test('bank statement checks exact paise with negative balances and no ledger read',()=>{
 const v=api.bankStatementPreview({...bankArgs,text:bankCsv(['01/11/2026,SENSITIVE_REF,20.05,0','2026-11-02,SENSITIVE_REF2,0,10.01']),openingBalance:'-100',closingBalance:'-89.96'});
 assert.deepEqual(v.statement,{opening:-10000,credit:2005,debit:1001,expected:-8996,closing:-8996,difference:0,count:2});assert.equal(v.comparison.status,'unavailable');assert.doesNotMatch(JSON.stringify(v),/SENSITIVE_REF/);
 const empty=api.bankStatementPreview({...bankArgs,text:bankCsv([])});assert.equal(empty.statement.count,0);assert.equal(empty.statement.difference,0);
});
test('bank statement rejects duplicate rows, invalid dates and missing or simultaneous amount sides',()=>{
 for(const lines of [['2026-11-01,R,10,0','2026-11-01,r,10,0'],['2026-12-01,R,10,0'],['2026-11-01,R,10,10'],['2026-11-01,R,0,0'],['2026-11-01,R,10,'],['2026-11-01,R,1.001,0'],['2026-11-31,R,10,0']])assert.throws(()=>api.bankStatementPreview({...bankArgs,text:bankCsv(lines)}));
 assert.throws(()=>api.bankStatementPreview({...bankArgs,text:bankCsv([]),openingBalance:''}));
});
test('bank candidates exclude opening, applied deposit, noncash and cash; reciprocal ambiguity is never matched',()=>{
 const data=base();const r=(id,day,amountPaise,method='upi',direction='in',depositApplied=false)=>({id,day,amountPaise,method,direction,kind:'collection',depositApplied});
 data.ledger=[r('a','2026-11-04',1000),r('b','2026-11-05',2000),r('c','2026-11-08',3000),r('daybook:opening','2026-11-12',4000),r('d','2026-11-12',4000,'cash'),r('e','2026-11-12',4000,'upi','in',true),r('f','2026-11-12',4000,'bank','noncash')];
 const opening={referenceOnly:true,count:1,ledgerIds:['daybook:opening']};
 const v=api.bankStatementPreview({...bankArgs,text:bankCsv(['2026-11-04,R1,10,0','2026-11-06,R2,20,0','2026-11-08,R3,30,0','2026-11-09,R4,30,0','2026-11-12,R5,40,0']),data,opening});
 assert.equal(v.comparison.sameDay,1);assert.equal(v.comparison.adjacentDay,1);assert.equal(v.comparison.ambiguous,2);assert.equal(v.comparison.unmatched,1);assert.equal(v.previewOnly,true);assert.doesNotMatch(JSON.stringify(v),/daybook:opening|R[1-5]/);
 assert.equal(api.bankStatementPreview({...bankArgs,text:bankCsv([]),data,opening:{referenceOnly:true,count:1,ledgerIds:['daybook:missing']}}).comparison.status,'unavailable');
});
test('bank comparison remains unavailable without finance rights or complete opening read',()=>{
 const data=base();data.rights.finance=false;
 assert.equal(api.bankStatementPreview({...bankArgs,text:bankCsv([]),data,opening:bankOpening}).comparison.status,'unavailable');
 assert.equal(api.bankStatementPreview({...bankArgs,text:bankCsv([]),data:base()}).comparison.status,'unavailable');
});
test('bank statement read path never sends file content or saves financial events',()=>{
 const s=fs.readFileSync('assets/owner-pro-operations.js','utf8'),p=s.slice(s.indexOf("const bankReviewAllowed"),s.indexOf("A.on('op-report-preset'"));
 assert.match(p,/A\.can\('settings'\)/);assert.match(p,/A\._modalSequence===sequence/);assert.match(p,/owner_operations_workspace/);assert.doesNotMatch(p,/owner_operations_command|\.insert\(|\.update\(|\.delete\(|A\.mutate\(|localStorage/);
});

const pnlInput=()=>Object.fromEntries(api.pnlFields.map(([key])=>[key,'0']));
test('P&L calculates accrual revenue and cost of goods sold in exact paise, not bank movements',()=>{
 const v={...pnlInput(),roomRevenue:'1000.05',restaurantRevenue:'500.25',onlineRevenue:'200',otherRevenue:'10',openingStock:'100',netPurchases:'250',closingStock:'50',payrollCost:'200',operatingExpense:'100',platformFees:'10',depreciation:'50',financeExpense:'5'};
 const r=api.profitDraft({month,today,values:v});assert.equal(r.revenue,171030);assert.equal(r.cogs,30000);assert.equal(r.grossProfit,141030);assert.equal(r.operatingCost,31000);assert.equal(r.operatingBeforeDepreciation,110030);assert.equal(r.operatingProfit,105030);assert.equal(r.profitBeforeTax,104530);assert.equal(r.draftOnly,true);assert.equal(r.ownerChecklistComplete,false);
});
test('P&L cannot assume missing amounts are zero or accept invalid inventory/costs',()=>{
 for(const bad of [{...pnlInput(),roomRevenue:''},{...pnlInput(),closingStock:'1'},{...pnlInput(),payrollCost:'-1'},{...pnlInput(),onlineRevenue:'1.001'},{...pnlInput(),platformFees:'1,000'}])assert.throws(()=>api.profitDraft({month,today,values:bad}));
 assert.throws(()=>api.profitDraft({month:'2026-12',today,values:pnlInput()}));
});
test('P&L keeps loss and negative net revenue visible and never certifies a checked draft',()=>{
 const v={...pnlInput(),roomRevenue:'-10.05',payrollCost:'20.10',...Object.fromEntries(api.pnlChecks.map(([k])=>[k,'on']))};
 const r=api.profitDraft({month,today,values:v});assert.equal(r.profitBeforeTax,-3015);assert.equal(r.ownerChecklistComplete,true);assert.equal(r.draftOnly,true);assert.equal(r.unchecked.length,0);
 const csv=api.profitCsvRows(r);assert.ok(csv.some(x=>x[0]==='Profit / loss before income tax'&&x[1]==='-30.15'));assert.ok(csv.some(x=>/not certified or locked/.test(x[1])));
});
test('P&L export preserves exact input values and explicit owner evidence status',()=>{
 const r=api.profitDraft({month,today,values:{...pnlInput(),roomRevenue:'0.01',salesReviewed:true}});
 const csv=api.profitCsvRows(r);assert.ok(csv.some(x=>x[0]==='Total revenue'&&x[1]==='0.01'));assert.ok(csv.some(x=>x[1]==='Not reviewed'));assert.ok(csv.some(x=>x[1]==='Owner marked reviewed'));
});
test('P&L uses scoped transient drafts, never posts or locks financial records',()=>{
 const s=fs.readFileSync('assets/owner-pro-operations.js','utf8'),p=s.slice(s.indexOf('const pnlAllowed'),s.indexOf("A.on('op-report-preset'"));
 assert.match(p,/A\.can\('settings'\)/);assert.match(p,/A\.current\(pnlResult.scope\)/);assert.match(p,/A\._modalSequence!==pnlResult.sequence/);assert.match(p,/onClose:/);assert.doesNotMatch(p,/owner_operations_command|A\.rpc\(|\.insert\(|\.update\(|\.delete\(|A\.mutate\(|localStorage|sessionStorage/);
});

test('closing preflight distinguishes changed source membership, missing days, reopened and saved variance',()=>{
 const d=base();d.ledger=[row('live','collection','manual',100,'in','cash')];d.cashClosings=[
 {id:'old',day:'2026-11-30',status:'reopened'},
 {id:'c',day:'2026-11-30',status:'closed',countedPaise:90,expectedPaise:100,variancePaise:-10,entryIds:['old-source']},
 {id:'r',day:'2026-11-29',status:'reopened'},
 {id:'x',day:'2026-11-28',status:'closed',countedPaise:0,expectedPaise:0,variancePaise:0,entryIds:['a','a']}
 ];
 const v=api.closingPreflight(d,month,today);assert.equal(v.missing,28);assert.equal(v.reopened,1);assert.equal(v.varianceDays,1);assert.equal(v.changedSourceIds,1);assert.equal(v.unverifiableIds,1);assert.equal(v.rows.length,30);assert.equal(v.monthLockAvailable,false);assert.equal(v.preflightOnly,true);
 assert.equal(v.rows[29].currentCount,1);assert.equal(v.rows[29].savedCount,1);
});
test('all daily snapshot IDs can agree without implying certified amounts or a month lock',()=>{
 const d=base();d.cashClosings=Array.from({length:30},(_,i)=>({id:'c'+i,day:'2026-11-'+String(i+1).padStart(2,'0'),status:'closed',countedPaise:0,expectedPaise:0,variancePaise:0,entryIds:[]}));
 const v=api.closingPreflight(d,month,today);assert.equal(v.apparentExceptions,0);assert.equal(v.monthLockAvailable,false);assert.match(v.rows[0].issues[0],/amounts and other sources unverified/);
});
test('month closing preflight does not post a closure or assume missing source IDs are empty',()=>{
 const d=base();d.cashClosings=[{id:'c',day:'2026-11-30',status:'closed',countedPaise:0,expectedPaise:0,variancePaise:0}];
 const v=api.closingPreflight(d,month,today);assert.equal(v.unverifiableIds,1);assert.equal(v.rows[29].savedCount,null);assert.equal(v.monthLockAvailable,false);
});

test('online hotel receipts group by receiving name and keep pending and deposit money separate',async()=>{
 const rows=[
  ['Gaurav','payment','confirmed','10.25'],[' gaurav ','advance','confirmed','2.10'],
  ['Anchal','deposit_hold','confirmed','20'],['Partap','payment','pending','30'],
  ['Anchal','deposit_hold','pending','5'],['','advance','confirmed','4']
 ].map(([account_note,kind,status,amount],id)=>({id:String(id),property_id:'hotel',created_at:'2026-12-01T05:30:00Z',method:'Bank Transfer',account_note,kind,status,amount}));
 const filters={},query={select(){return this;},eq(k,v){filters[k]=v;return this;},in(k,v){filters[k]=v;return this;},gte(k,v){filters.from=v;return this;},lt(k,v){filters.to=v;return this;},order(){return this;},range:async()=>({data:rows,count:rows.length})};
 const args={client:{from(t){assert.equal(t,'bite_folio_entries');return query;}},month:'2026-12',propertyId:'hotel',isCurrent:()=>true};
 const result=await api.onlineHotelReceipts(args);
 assert.deepEqual(result.map(x=>[x.label,x.received,x.pending,x.deposit,x.pendingDeposit]),[
  ['',400,0,0,0],['Anchal',0,0,2000,500],['Gaurav',1235,0,0,0],['Partap',0,3000,0,0]
 ]);
 assert.deepEqual(filters,{property_id:'hotel',kind:['payment','advance','deposit_hold'],method:['UPI','Bank Transfer','Card'],status:['confirmed','pending'],from:'2026-12-01T05:30:00Z',to:'2027-01-01T05:30:00.000Z'});
 await assert.rejects(api.onlineHotelReceipts({...args,isCurrent:()=>false}),/Scope changed/);
 rows[0].property_id='another';await assert.rejects(api.onlineHotelReceipts(args),/Incomplete/);
});
