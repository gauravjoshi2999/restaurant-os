/* BITE monthly review: read-only source totals, never a posting or certified P&L. */
(function(root){
'use strict';
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='2000-01-01'&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const add=(a,b)=>{const n=a+b;if(!Number.isSafeInteger(n))throw Error('Monthly total exceeds safe bounds.');return n;};
const integer=(v,negative=false)=>{if(!Number.isSafeInteger(v)||!negative&&v<0)throw Error('Invalid recorded amount.');return v;};
const amount=v=>{const s=String(v??'');if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(s))throw Error('Invalid historical amount.');const [a,b='']=s.split('.');return integer(Number(a)*100+Number(b.padEnd(2,'0')));};
function previousMonth(today){
 if(!day(today))throw Error('Invalid business date.');
 const d=new Date(today.slice(0,7)+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,7);
}
function range(month,today){
 const from=month+'-01';
 if(typeof month!=='string'||!/^\d{4}-\d{2}$/.test(month)||!day(from)||!day(today))throw Error('Choose a valid completed month.');
 const next=new Date(from+'T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);
 const to=new Date(+next-86400000).toISOString().slice(0,10);
 if(to>=today)throw Error('Choose a month whose final business day has ended.');
 return {from,to,days:Number(to.slice(8))};
}
const inMonth=(d,r)=>day(d)&&d>=r.from&&d<=r.to;
function summarize(data,month,today){
 const r=range(month,today);
 if(data?.version!==1||data.rights?.finance!==true||data.businessDayCutoff!=='11:00 Asia/Kolkata'||!Array.isArray(data.ledger)||!Array.isArray(data.expenses)||!Array.isArray(data.cashClosings)||data.ledger.length>25000)throw Error('Complete authorized monthly records are unavailable.');
 const sales={hotel:0,pos:0,online:0,other:0},movement={cash:{in:0,out:0},upi:{in:0,out:0},bank:{in:0,out:0},card:{in:0,out:0},other:{in:0,out:0}};
 const ids=new Set();
 for(const row of data.ledger){
  if(!row?.id||ids.has(row.id)||!inMonth(row.day,r))throw Error('Unexpected or duplicate monthly ledger row.');
  ids.add(row.id);
  if(!['in','out','noncash'].includes(row.direction)||typeof row.depositApplied!=='boolean')throw Error('Invalid ledger direction.');
  const isSale=row.kind==='sale'||row.kind==='sale-adjustment',n=integer(row.amountPaise,row.kind==='sale-adjustment');
  if(isSale){if(row.direction!=='noncash'||row.depositApplied)throw Error('Invalid sale movement.');const k=['hotel','pos','online'].includes(row.source)?row.source:'other';sales[k]=add(sales[k],n);}
  if(row.direction==='noncash'||row.depositApplied)continue;
  const k=['cash','upi','bank','card'].includes(row.method)?row.method:'other';movement[k][row.direction]=add(movement[k][row.direction],n);
 }
 const expenses={billed:0,paidByEnd:0,dueByEnd:0},billIds=new Set(),paymentIds=new Set();
 for(const b of data.expenses){
  if(!b?.id||billIds.has(b.id)||!day(b.day)||!Array.isArray(b.payments))throw Error('Inconsistent expense register.');
  billIds.add(b.id);if(!inMonth(b.day,r))continue;
  const billed=integer(b.amountPaise);let paid=0;
  for(const p of b.payments){if(!p?.id||paymentIds.has(p.id)||!day(p.day))throw Error('Inconsistent expense allocation.');paymentIds.add(p.id);const n=integer(p.amountPaise);if(p.day<=r.to)paid=add(paid,n);}
  if(paid>billed)throw Error('Expense allocations exceed the recorded bill.');
  expenses.billed=add(expenses.billed,billed);expenses.paidByEnd=add(expenses.paidByEnd,paid);expenses.dueByEnd=add(expenses.dueByEnd,billed-paid);
 }
 const closed=new Map(),closingIds=new Set();
 for(const c of data.cashClosings){
  if(!c?.id||closingIds.has(c.id)||!day(c.day)||!['closed','reopened'].includes(c.status))throw Error('Inconsistent daily closing records.');
  closingIds.add(c.id);if(!inMonth(c.day,r)||c.status!=='closed')continue;
  if(closed.has(c.day))throw Error('Multiple active cash closing snapshots for one day.');
  const expected=integer(c.expectedPaise,true),counted=integer(c.countedPaise),variance=integer(c.variancePaise,true);
  if(add(counted,-expected)!==variance)throw Error('Saved cash closing variance is inconsistent.');
  closed.set(c.day,{expected,counted,variance});
 }
 const last=closed.get(r.to)||null;
 const closings={days:r.days,recorded:closed.size,withoutProfessionalSnapshot:r.days-closed.size,varianceDays:[...closed.values()].filter(x=>x.variance!==0).length,monthEnd:last};
 return {month,...r,sales,movement,expenses,closings,ledgerCount:ids.size,reviewOnly:true};
}
async function reference({client,kind,scopeId,month,today,byReceipt=false,isCurrent=()=>true}){
 const r=range(month,today);
 if(!client?.from||!['room','pos'].includes(kind)||typeof scopeId!=='string'||!scopeId||byReceipt&&kind!=='pos')throw Error('Invalid historical reference scope.');
 const scope=kind==='room'?'property_id':'restaurant_id',column=byReceipt?'received_date':kind==='room'?'departure_date':'record_date';
 const fields=[...new Set(['id','entry_kind',scope,column,'amount','received_amount','received_date'])].join(',');
 const ids=new Set();let expected=null,billed=0,received=0,undated=0,undatedCount=0;
 for(let start=0;start<20000;start+=500){
  if(!isCurrent())throw Error('Scope changed.');
  const {data,error,count}=await client.from('bite_owner_historical_entries').select(fields,{count:'exact'}).eq(scope,scopeId).eq('entry_kind',kind).gte(column,r.from).lte(column,r.to).order(column,{ascending:true}).order('id',{ascending:true}).range(start,start+499);
  if(!isCurrent())throw Error('Scope changed.');
  if(error||!Number.isSafeInteger(count)||count<0||count>20000||expected!==null&&count!==expected||!Array.isArray(data)||data.length!==Math.min(500,count-start))throw Error('Historical reference read incomplete.');
  expected=count;
  for(const x of data){
   if(!x?.id||ids.has(x.id)||x[scope]!==scopeId||x.entry_kind!==kind||!inMonth(x[column],r))throw Error('Inconsistent historical reference.');
   ids.add(x.id);const b=amount(x.amount),p=amount(x.received_amount);
   if(p>b)throw Error('Historical payment exceeds recorded bill.');
   if(byReceipt){if(p<=0)throw Error('Dated receipt has no positive payment.');received=add(received,p);}
   else{billed=add(billed,b);received=add(received,p);if(p>0&&!day(x.received_date)){undated=add(undated,p);undatedCount++;}}
  }
  if(ids.size===expected)return {count:ids.size,billed,received,undated,undatedCount,byReceipt,referenceOnly:true};
 }
 throw Error('Historical reference read incomplete.');
}
// Approved payroll figures are source evidence, not a complete property-wide payroll expense.
function payrollEvidence(data,month,today){
 const r=range(month,today);
 if(data?.rights?.payroll!==true)return {status:'unavailable'};
 if(!Array.isArray(data.payrolls))throw Error('Payroll source missing.');
 if(!data.payrolls.length)return {status:'notPrepared'};
 if(data.payrolls.length!==1)throw Error('Multiple payroll summaries for month.');
 const p=data.payrolls[0];
 if(!p?.id||p.month!==month||!['draft','approved'].includes(p.status)||!Array.isArray(p.lines)||!Array.isArray(p.payments))throw Error('Invalid payroll source.');
 if(p.status!=='approved'||!p.lines.length)return {status:'notApproved'};
 const out={status:'approvedLines',lines:p.lines.length,earned:0,bonus:0,deduction:0,advanceApplied:0,paidByEnd:0,paidAfterEnd:0,unmatchedPayments:0};
 const staff=new Map(),ids=new Set(),payments=new Map();
 for(const l of p.lines){
  if(!l?.staffId||staff.has(l.staffId)||l.reviewed!==true)throw Error('Unreviewed or duplicate approved payroll line.');
  const earned=integer(l.earnedPaise),bonus=integer(l.bonusPaise),deduction=integer(l.deductionPaise),advance=integer(l.advancePaise),gross=add(earned,bonus),net=add(gross,-add(deduction,advance));
  if(net<0)throw Error('Payroll adjustments exceed entitlement.');
  staff.set(l.staffId,net);out.earned=add(out.earned,earned);out.bonus=add(out.bonus,bonus);out.deduction=add(out.deduction,deduction);out.advanceApplied=add(out.advanceApplied,advance);
 }
 for(const pmt of p.payments){
  if(!pmt?.id||ids.has(pmt.id)||!pmt.staffId||!day(pmt.day))throw Error('Invalid payroll payment.');
  ids.add(pmt.id);const n=integer(pmt.amountPaise);
  if(!staff.has(pmt.staffId)){out.unmatchedPayments++;continue;}
  payments.set(pmt.staffId,add(payments.get(pmt.staffId)||0,n));
  const k=pmt.day<=r.to?'paidByEnd':'paidAfterEnd';out[k]=add(out[k],n);
 }
 for(const [id,paid] of payments){if(paid>staff.get(id))throw Error('Payroll payments exceed approved net entitlement.');}
 return out;
}
function settlementEvidence(data,month,today){
 const r=range(month,today);
 if(data?.rights?.settlements!==true)return {status:'unavailable'};
 if(!Array.isArray(data.settlements))throw Error('Settlement source missing.');
 const out={status:'recordedBatches',count:0,matched:0,pending:0,matchedDifference:0},ids=new Set();
 for(const x of data.settlements){
  if(!x?.id||ids.has(x.id)||!inMonth(x.day,r)||!['Matched','Pending'].includes(x.status))throw Error('Invalid settlement batch.');
  ids.add(x.id);out.count++;
  if(x.status==='Matched'){
   const actual=integer(x.receivedPaise),net=integer(x.netPaise,true);
   out.matched++;if(actual!==net)out.matchedDifference++;
  }else out.pending++;
 }
 return out;
}
const scaled=(v,scale)=>{
 const s=String(v??'');
 if(!(new RegExp('^\\d{1,12}(?:\\.\\d{1,'+scale+'})?$')).test(s))throw Error('Invalid recorded stock quantity or cost.');
 const [whole,frac='']=s.split('.');
 return BigInt(whole)*10n**BigInt(scale)+BigInt(frac.padEnd(scale,'0'));
};
async function stockEvidence({client,restaurantId,month,today,isCurrent=()=>true}){
 const r=range(month,today);
 if(!client?.from||typeof restaurantId!=='string'||!restaurantId)throw Error('Stock source unavailable.');
 const ids=new Set(),groups={recipe:{rows:0,missing:0,mills:0n},waste:{rows:0,missing:0,mills:0n},otherOut:{rows:0,missing:0,mills:0n}};
 let expected=null;
 for(let start=0;start<20000;start+=500){
  if(!isCurrent())throw Error('Scope changed.');
  const {data,error,count}=await client.from('restaurant_stock_movements').select('id,restaurant_id,movement_date,movement_type,quantity,unit_cost,owner_recipe_use_id',{count:'exact'}).eq('restaurant_id',restaurantId).gte('movement_date',r.from).lte('movement_date',r.to).order('movement_date',{ascending:true}).order('id',{ascending:true}).range(start,start+499);
  if(!isCurrent())throw Error('Scope changed.');
  if(error||!Number.isSafeInteger(count)||count<0||count>20000||expected!==null&&count!==expected||!Array.isArray(data)||data.length!==Math.min(500,count-start))throw Error('Stock movement read incomplete.');
  expected=count;
  for(const x of data){
   if(!x?.id||ids.has(x.id)||x.restaurant_id!==restaurantId||!inMonth(x.movement_date,r)||!['opening','purchase','adjustment_in','adjustment_out','wastage'].includes(x.movement_type))throw Error('Inconsistent stock movement.');
   ids.add(x.id);const q=scaled(x.quantity,3);if(q<=0n)throw Error('Invalid stock quantity.');
   const cost=x.unit_cost==null?null:scaled(x.unit_cost,2);
   if(x.owner_recipe_use_id&&x.movement_type!=='adjustment_out')throw Error('Unexpected recipe movement direction.');
   const group=x.movement_type==='wastage'?groups.waste:x.movement_type==='adjustment_out'?(x.owner_recipe_use_id?groups.recipe:groups.otherOut):null;
   if(!group)continue;
   group.rows++;if(cost===null){group.missing++;continue;}group.mills+=q*cost;
  }
  if(ids.size===expected){
   const result={count:ids.size,referenceOnly:true};
   for(const [k,g] of Object.entries(groups)){
    const rounded=(g.mills+500n)/1000n;
    if(rounded>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Stock value exceeds safe bounds.');
    result[k]={rows:g.rows,missing:g.missing,knownValuePaise:Number(rounded)};
   }
   return result;
  }
 }
 throw Error('Stock movement read incomplete.');
}
// Separate tax evidence from statutory liability: only canonical sale IDs are queried.
const signedMoney=v=>{const s=String(v??'');return s.startsWith('-')?-amount(s.slice(1)):amount(s);};
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
function saleIds(data,source,r){
 const ids=new Set();
 if(data?.rights?.finance!==true||!Array.isArray(data.ledger))throw Error('Missing authorized sales ledger.');
 for(const row of data.ledger){
  if(row.kind!=='sale'||row.source!==source)continue;
  if(!inMonth(row.day,r)||!uuid(row.ref)||ids.has(row.ref))throw Error('Invalid or duplicate sale reference.');
  ids.add(row.ref);
 }
 return [...ids];
}
async function taxEvidence({client,data,source,scopeId,month,today,isCurrent=()=>true}){
 const r=range(month,today);
 if(!client?.from||!uuid(scopeId)||!['hotel','pos','online'].includes(source))throw Error('Tax evidence scope unavailable.');
 const ids=saleIds(data,source,r),seen=new Set(),hotel=source==='hotel';
 const out={saleCount:ids.length,recorded:0,missing:0,emptyOrZero:0,cgst:0,sgst:0,recordedTax:0,refundAffected:0,referenceOnly:true};
 for(let start=0;start<ids.length;start+=100){
  if(!isCurrent())throw Error('Scope changed.');
  const batch=ids.slice(start,start+100),allowed=new Set(batch);
  const table=hotel?'bite_folios':'order_financials',scope=hotel?'property_id':'restaurant_id',key=hotel?'id':'order_id';
  const fields=hotel?'id,property_id,status,gst:invoice_snapshot->gst':'order_id,restaurant_id,is_demo,payment_status,tax_amount,refund_amount_actual';
  const {data:rows,error,count}=await client.from(table).select(fields,{count:'exact'}).eq(scope,scopeId).in(key,batch);
  if(!isCurrent())throw Error('Scope changed.');
  if(error||!Number.isSafeInteger(count)||count<0||count>batch.length||!Array.isArray(rows)||rows.length!==count)throw Error('Tax evidence read incomplete.');
  for(const x of rows){
   if(!x||!allowed.has(x[key])||seen.has(x[key])||x[scope]!==scopeId)throw Error('Unexpected tax evidence row.');
   seen.add(x[key]);
   if(hotel){
    if(x.status!=='settled')throw Error('Hotel invoice is not settled.');
    // Empty or absent GST arrays are not proof of exemption.
    if(x.gst==null)continue;
    if(!Array.isArray(x.gst))throw Error('Invalid hotel tax snapshot.');
    if(!x.gst.length){out.emptyOrZero++;continue;}
    let cg=0,sg=0;
    for(const line of x.gst){cg=add(cg,signedMoney(line?.cgst));sg=add(sg,signedMoney(line?.sgst));}
    out.cgst=add(out.cgst,cg);out.sgst=add(out.sgst,sg);out.recordedTax=add(out.recordedTax,add(cg,sg));out.recorded++;
    if(cg===0&&sg===0)out.emptyOrZero++;
   }else{
    if(x.is_demo!==false)throw Error('Demo financial snapshot returned.');
    if(source==='online'&&!['paid','partially_refunded','refunded'].includes(x.payment_status))throw Error('Unverified online financial snapshot.');
    const n=amount(x.tax_amount),refund=amount(x.refund_amount_actual);
    out.recordedTax=add(out.recordedTax,n);out.recorded++;if(n===0)out.emptyOrZero++;
    if(refund>0||['partially_refunded','refunded'].includes(x.payment_status))out.refundAffected++;
   }
  }
 }
 out.missing=ids.length-out.recorded;
 return out;
}
async function openingEvidence({client,propertyId,month,today,isCurrent=()=>true}){
 const r=range(month,today);
 if(!client?.from||!uuid(propertyId))throw Error('Opening source unavailable.');
 const out={count:0,cash:0,upi:0,bank:0,card:0,other:0,referenceOnly:true},ids=new Set();
 let expected=null;
 for(let start=0;start<20000;start+=500){
  if(!isCurrent())throw Error('Scope changed.');
  const {data,error,count}=await client.from('bite_daily_book_entries').select('id,property_id,entry_date,kind,amount,method',{count:'exact'}).eq('property_id',propertyId).eq('kind','opening').gte('entry_date',r.from).lte('entry_date',r.to).order('entry_date',{ascending:true}).order('id',{ascending:true}).range(start,start+499);
  if(!isCurrent())throw Error('Scope changed.');
  if(error||!Number.isSafeInteger(count)||count<0||count>20000||expected!==null&&count!==expected||!Array.isArray(data)||data.length!==Math.min(500,count-start))throw Error('Opening evidence read incomplete.');
  expected=count;
  for(const x of data){
   if(!x?.id||ids.has(x.id)||x.property_id!==propertyId||x.kind!=='opening'||!inMonth(x.entry_date,r))throw Error('Unexpected opening evidence row.');
   ids.add(x.id);const n=amount(x.amount);if(n<=0)throw Error('Invalid recorded opening amount.');
   const key=({Cash:'cash',UPI:'upi','Bank Transfer':'bank',Card:'card'})[x.method]||'other';out[key]=add(out[key],n);
  }
  if(ids.size===expected){out.count=ids.size;return out;}
 }
 throw Error('Opening evidence read incomplete.');
}
function cashContinuity(data,summary,opening){
 if(!opening||opening.referenceOnly!==true||!summary?.reviewOnly)return {status:'unavailable'};
 const previous=new Date(Date.parse(summary.from+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 const active=data.cashClosings.filter(x=>x.day===previous&&x.status==='closed');
 if(active.length>1)throw Error('Multiple prior-day cash snapshots.');
 if(!active.length||!summary.closings.monthEnd)return {status:'missingSnapshot'};
 const start=integer(active[0].countedPaise),end=integer(summary.closings.monthEnd.counted);
 // An opening row and prior snapshot may overlap. Do not silently count both.
 if(opening.cash>0)return {status:'openingOverlap',start,end};
 const expected=add(start,add(summary.movement.cash.in,-summary.movement.cash.out));
 return {status:'comparison',start,end,expected,difference:add(end,-expected)};
}
const api={previousMonth,range,summarize,reference,payrollEvidence,settlementEvidence,stockEvidence,taxEvidence,openingEvidence,cashContinuity};if(typeof module==='object'&&module.exports)module.exports=api;else root.BiteMonthReview=api;
})(typeof window==='undefined'?globalThis:window);
