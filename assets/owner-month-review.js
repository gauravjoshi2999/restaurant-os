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
const api={previousMonth,range,summarize,reference};if(typeof module==='object'&&module.exports)module.exports=api;else root.BiteMonthReview=api;
})(typeof window==='undefined'?globalThis:window);
