/* BITE monthly review: read-only source totals, never a posting or certified P&L. */
(function(root){
'use strict';
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='2000-01-01'&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const add=(a,b)=>{const n=a+b;if(!Number.isSafeInteger(n))throw Error('Monthly total exceeds safe bounds.');return n;};
const integer=(v,negative=false)=>{if(!Number.isSafeInteger(v)||!negative&&v<0)throw Error('Invalid recorded amount.');return v;};
const amount=v=>{const s=String(v??'');if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(s))throw Error('Invalid historical amount.');const [a,b='']=s.split('.');return integer(Number(a)*100+Number(b.padEnd(2,'0')));};
// A selected calendar month follows the hotel's 11 AM IST business-day boundary.
async function onlineHotelReceipts({client,propertyId,month,isCurrent}){
 const first=month+'-01';
 if(!day(first)||!propertyId)throw Error('Invalid month or property.');
 const next=new Date(first+'T05:30:00Z');next.setUTCMonth(next.getUTCMonth()+1);
 const from=first+'T05:30:00Z',to=next.toISOString(),names=new Map(),ids=new Set();
 const kinds=['payment','advance','deposit_hold'],methods=['UPI','Bank Transfer','Card'];
 let expected;
 for(let start=0;;start+=500){
  if(!isCurrent())throw Error('Scope changed.');
  const {data,error,count}=await client.from('bite_folio_entries')
   .select('id,property_id,created_at,kind,status,method,account_note,amount',{count:'exact'})
   .eq('property_id',propertyId).in('kind',kinds).in('method',methods).in('status',['confirmed','pending'])
   .gte('created_at',from).lt('created_at',to).order('id').range(start,start+499);
  if(!isCurrent())throw Error('Scope changed.');
  if(error)throw error;
  if(!Number.isSafeInteger(count)||count<0||(expected!==undefined&&count!==expected)||!Array.isArray(data)||
    data.length!==Math.min(500,count-start))throw Error('Receipt list changed. Reopen the report.');
  expected=count;
  for(const row of data){
   const at=Date.parse(row.created_at);
   if(!row.id||ids.has(row.id)||row.property_id!==propertyId||!kinds.includes(row.kind)||!methods.includes(row.method)||
     !['pending','confirmed'].includes(row.status)||!Number.isFinite(at)||at<Date.parse(from)||at>=next.getTime())throw Error('Incomplete receipt evidence.');
   ids.add(row.id);
   const label=String(row.account_note||'').trim().replace(/\s+/g,' ').normalize('NFC'),key=label.toLowerCase();
   const group=names.get(key)||{label,received:0,pending:0,deposit:0,pendingDeposit:0};
   const column=row.kind==='deposit_hold'?(row.status==='confirmed'?'deposit':'pendingDeposit'):(row.status==='confirmed'?'received':'pending');
   group[column]=add(group[column],amount(row.amount));names.set(key,group);
  }
  if(ids.size===count)break;
 }
 return [...names.values()].sort((a,b)=>a.label.localeCompare(b.label));
}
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
  if(ids.size===expected){out.count=ids.size;out.ledgerIds=[...ids].map(id=>'daybook:'+id);return out;}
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
// Statement bytes, references and balances stay on the device; matching is advisory.
const BANK_COLUMNS=['transaction_date','statement_ref','credit_amount','debit_amount'];
const bankTemplate=()=>'\uFEFF'+BANK_COLUMNS.join(',')+'\r\n';
function bankDate(v){
 if(/^\d{2}\/\d{2}\/\d{4}$/.test(v)){const [d,m,y]=v.split('/');v=y+'-'+m+'-'+d;}
 return day(v)?v:null;
}
const shiftDay=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
function bankStatementPreview({text,parse,openingBalance,closingBalance,data,opening,month,today}){
 const r=range(month,today);
 if(typeof parse!=='function'||typeof text!=='string'||text.length>1048576)throw Error('Choose a CSV up to 1 MB.');
 const start=signedMoney(String(openingBalance??'').trim()),end=signedMoney(String(closingBalance??'').trim());
 const rows=parse(text),head=rows.shift();
 if(!head||head.values.length!==BANK_COLUMNS.length||new Set(head.values).size!==BANK_COLUMNS.length||BANK_COLUMNS.some(c=>!head.values.includes(c))||rows.length>5000)throw Error('Use the BITE bank statement CSV template.');
 const statement=[],duplicates=new Set(),seenLines=new Set();let credit=0,debit=0;
 for(const {line,values} of rows){
  if(!Number.isSafeInteger(line)||line<2||seenLines.has(line)||values.length!==BANK_COLUMNS.length)throw Error('Invalid bank statement row.');
  seenLines.add(line);
  const x=Object.fromEntries(head.values.map((k,i)=>[k,values[i]])),d=bankDate(x.transaction_date),ref=String(x.statement_ref||'').normalize('NFKC').toLowerCase();
  let c,b;try{c=amount(x.credit_amount);b=amount(x.debit_amount);}catch{throw Error('Enter both amounts with explicit 0 and at most two decimals at CSV line '+line+'.');}
  if(!inMonth(d,r)||!ref||ref.length>120||(c>0)===(b>0))throw Error('Invalid date, reference or credit/debit at CSV line '+line+'.');
  const signature=JSON.stringify([d,ref,c,b]);
  if(duplicates.has(signature))throw Error('Duplicate statement entry at CSV line '+line+'.');
  duplicates.add(signature);
  credit=add(credit,c);debit=add(debit,b);statement.push({line,day:d,direction:c>0?'in':'out',amountPaise:c||b});
 }
 const expected=add(start,add(credit,-debit)),balanceDifference=add(end,-expected);
 const statementTotals={opening:start,credit,debit,expected,closing:end,difference:balanceDifference,count:statement.length};
 // A statement can still be checked arithmetically if the ledger read is unavailable.
 const unavailable=()=>({statement:statementTotals,comparison:{status:'unavailable'},previewOnly:true});
 if(!data||!opening)return unavailable();
 if(data.version!==1||data.rights?.finance!==true||data.businessDayCutoff!=='11:00 Asia/Kolkata'||!Array.isArray(data.ledger)||data.ledger.length>25000||opening.referenceOnly!==true||!Array.isArray(opening.ledgerIds)||opening.ledgerIds.length!==opening.count)return unavailable();
 const exclusions=new Set(opening.ledgerIds),ids=new Set(),ledgerBuckets=new Map(),bankBuckets=new Map();
 if(exclusions.size!==opening.ledgerIds.length||[...exclusions].some(id=>typeof id!=='string'||!id.startsWith('daybook:')))throw Error('Invalid opening evidence.');
 const key=(d,x)=>d+'|'+x.direction+'|'+x.amountPaise;
 function put(map,x){const k=key(x.day,x),v=map.get(k);if(v){v.count++;}else map.set(k,{count:1,first:x});}
 for(const row of data.ledger){
  if(!row?.id||ids.has(row.id)||!inMonth(row.day,r)||!['in','out','noncash'].includes(row.direction)||typeof row.depositApplied!=='boolean')throw Error('Unexpected or duplicate monthly ledger row.');
  ids.add(row.id);integer(row.amountPaise,row.kind==='sale-adjustment');
  if(exclusions.has(row.id)||row.depositApplied||row.direction==='noncash'||!['upi','bank','card'].includes(row.method)||row.amountPaise===0)continue;
  if(row.amountPaise<0)throw Error('Invalid digital money movement.');
  put(ledgerBuckets,{day:row.day,direction:row.direction,amountPaise:row.amountPaise,method:row.method});
 }
 if([...exclusions].some(id=>!ids.has(id)))return unavailable();
 for(const x of statement)put(bankBuckets,x);
 // Bounded amount/date buckets, not an O(n*m) cross-product. A candidate is unique
 // only when it is the sole candidate in both directions across the +/- 1-day window.
 function nearby(map,x){
  let count=0,first=null;
  for(const offset of [-1,0,1]){
   const b=map.get(key(shiftDay(x.day,offset),x));if(!b)continue;count+=b.count;if(!first)first=b.first;
  }
  return {count,first};
 }
 const comparison={status:'candidates',sameDay:0,adjacentDay:0,ambiguous:0,unmatched:0,rows:[]};
 for(const x of statement){
  const v=nearby(ledgerBuckets,x),unique=v.count===1&&nearby(bankBuckets,v.first).count===1;
  const status=v.count===0?'unmatched':!unique?'ambiguous':v.first.day===x.day?'sameDay':'adjacentDay';
  comparison[status]++;
  comparison.rows.push({...x,status,candidateCount:v.count, ...(unique?{candidateDay:v.first.day,method:v.first.method}:{})});
 }
 const priority={unmatched:0,ambiguous:1,adjacentDay:2,sameDay:3};
 comparison.rows.sort((a,b)=>priority[a.status]-priority[b.status]||a.line-b.line);
 comparison.rows=comparison.rows.slice(0,100);
 return {statement:statementTotals,comparison,previewOnly:true};
}
// Owner-entered reconciled accounting totals, not inferred from cash or incomplete registers.
const pnlFields=Object.freeze([
 ['roomRevenue','Room and lodging revenue (net of GST)','revenue'],
 ['restaurantRevenue','Standalone restaurant / POS revenue (net of GST)','revenue'],
 ['onlineRevenue','Online food revenue (net of GST, before platform fees)','revenue'],
 ['otherRevenue','Other business income (excluding capital, deposits and transfers)','revenue'],
 ['openingStock','Opening inventory at cost','stock'],
 ['netPurchases','Net inventory purchases / direct materials','stock'],
 ['closingStock','Closing inventory at cost','stock'],
 ['payrollCost','Earned salary and bonus expense','expense'],
 ['operatingExpense','Other operating expenses','expense'],
 ['platformFees','Platform commission and payment provider fees','expense'],
 ['depreciation','Depreciation / amortization','expense'],
 ['financeExpense','Interest and other non-operating expense','expense']
].map(x=>Object.freeze(x)));
const pnlChecks=Object.freeze([
 ['salesReviewed','Sales and refunds reconciled; room-service sales counted once.'],
 ['taxReviewed','GST treatment checked; recoverable tax excluded and nonrecoverable tax classified.'],
 ['stockReviewed','Opening, net purchases and closing stock valued consistently; waste not counted twice.'],
 ['payrollReviewed','Earned salary, bonus and accruals reviewed; advances and payroll payments not counted twice.'],
 ['costsReviewed','Expense categories, fees, depreciation and finance costs checked for duplicates and missing bills.'],
 ['balancesReviewed','Cash, bank, UPI, credit balances and provider settlements reviewed.'],
 ['historyReviewed','Old registers reconciled with posted entries; no duplicate revenue or missing source evidence.']
].map(x=>Object.freeze(x)));
function profitDraft({month,today,values}){
 const r=range(month,today);
 if(!values||typeof values!=='object'||Array.isArray(values))throw Error('Enter reviewed accounting totals.');
 const inputs={};let revenue=0,operatingCost=0;
 for(const [key,label,group] of pnlFields){
  if(typeof values[key]!=='string'||!values[key].trim())throw Error('Enter '+label+'; use explicit 0 only if verified.');
  let n;try{n=group==='revenue'?signedMoney(values[key].trim()):amount(values[key].trim());}catch{throw Error('Invalid INR amount for '+label+'. Use at most two decimals, without commas.');}
  inputs[key]=n;
  if(group==='revenue')revenue=add(revenue,n);
  if(group==='expense'&&!['depreciation','financeExpense'].includes(key))operatingCost=add(operatingCost,n);
 }
 const availableStock=add(inputs.openingStock,inputs.netPurchases);
 if(inputs.closingStock>availableStock)throw Error('Closing inventory exceeds opening inventory plus net purchases. Review inventory adjustments before calculating.');
 const cogs=add(availableStock,-inputs.closingStock),grossProfit=add(revenue,-cogs),operatingBeforeDepreciation=add(grossProfit,-operatingCost),operatingProfit=add(operatingBeforeDepreciation,-inputs.depreciation),profitBeforeTax=add(operatingProfit,-inputs.financeExpense);
 const checks=Object.fromEntries(pnlChecks.map(([key])=>[key,values[key]===true||values[key]==='on']));
 const unchecked=pnlChecks.filter(([key])=>!checks[key]).map(([key])=>key);
 return {month,...r,inputs,checks,unchecked,revenue,cogs,grossProfit,operatingCost,operatingBeforeDepreciation,operatingProfit,profitBeforeTax,ownerChecklistComplete:unchecked.length===0,draftOnly:true};
}
const formatPaise=n=>{integer(n,true);const v=Math.abs(n);return (n<0?'-':'')+Math.floor(v/100)+'.'+String(v%100).padStart(2,'0');};
function profitCsvRows(report){
 if(report?.draftOnly!==true)throw Error('Invalid draft report.');
 const rows=[['Status','Owner-entered draft; not certified or locked'],['Month',report.month],['Period',report.from+' to '+report.to],['Basis','INR; reviewed accrual totals; profit before income tax'],['Owner checklist',report.ownerChecklistComplete?'All owner checks marked':'Incomplete'],['',''],['Accounting inputs','INR']];
 for(const [key,label] of pnlFields)rows.push([label,formatPaise(report.inputs[key])]);
 rows.push(['',''],['Total revenue',formatPaise(report.revenue)],['Cost of goods sold',formatPaise(report.cogs)],['Gross profit / loss',formatPaise(report.grossProfit)],['Operating costs before depreciation',formatPaise(report.operatingCost)],['Operating result before depreciation',formatPaise(report.operatingBeforeDepreciation)],['Operating profit / loss',formatPaise(report.operatingProfit)],['Profit / loss before income tax',formatPaise(report.profitBeforeTax)],['',''],['Owner evidence checklist','Review status']);
 for(const [key,label] of pnlChecks)rows.push([label,report.checks[key]?'Owner marked reviewed':'Not reviewed']);
 return rows;
}
// A monthly close preflight is deliberately not a month lock. Saved source IDs
// can detect additions/removals, but do not prove unchanged values or a fresh source hash.
function closingPreflight(data,month,today){
 const summary=summarize(data,month,today),r=range(month,today),byDay=new Map(),snapshots=new Map(),reopened=new Set();
 for(const row of data.ledger){
  if(!byDay.has(row.day))byDay.set(row.day,new Set());
  byDay.get(row.day).add(row.id);
 }
 for(const c of data.cashClosings){
  if(!inMonth(c.day,r))continue;
  if(c.status==='closed')snapshots.set(c.day,c);else if(c.status==='reopened')reopened.add(c.day);
 }
 const result={month,days:r.days,missing:0,reopened:0,varianceDays:0,changedSourceIds:0,unverifiableIds:0,rows:[],monthLockAvailable:false,preflightOnly:true};
 for(let d=r.from;d<=r.to;d=shiftDay(d,1)){
  const current=byDay.get(d)||new Set(),c=snapshots.get(d);
  const row={day:d,currentCount:current.size,savedCount:null,variancePaise:null,issues:[]};
  if(!c){
   result.missing++;
   if(reopened.has(d)){result.reopened++;row.issues.push('Reopened; no active Professional closing');}
   else row.issues.push('No active Professional closing');
  }else{
   row.variancePaise=c.variancePaise;
   if(c.variancePaise!==0){result.varianceDays++;row.issues.push('Saved cash variance');}
   if(!Array.isArray(c.entryIds)||c.entryIds.some(id=>typeof id!=='string'||!id)||new Set(c.entryIds).size!==c.entryIds.length){
    result.unverifiableIds++;row.issues.push('Saved source IDs unavailable or invalid');
   }else{
    row.savedCount=c.entryIds.length;
    const ids=new Set(c.entryIds);
    if(ids.size!==current.size||[...ids].some(id=>!current.has(id))){
     result.changedSourceIds++;row.issues.push('Saved and current source IDs differ');
    }
   }
  }
  if(!row.issues.length)row.issues.push('ID membership agrees; amounts and other sources unverified');
  result.rows.push(row);
 }
 // Every day must still be independently reviewed; zero apparent exceptions
 // must never imply that a financial month can be locked.
 result.apparentExceptions=result.rows.filter(x=>x.issues[0]!=='ID membership agrees; amounts and other sources unverified').length;
 result.blockers=['No enforced property-wide monthly lock exists','Saved ID membership does not verify amounts, status, or current source hash','Legacy closures and reopened versions require reconciliation','Historical import/posting, account mapping, bank evidence, tax, payroll and inventory completeness require verification'];
 return result;
}
const api={onlineHotelReceipts,previousMonth,range,summarize,reference,payrollEvidence,settlementEvidence,stockEvidence,taxEvidence,openingEvidence,cashContinuity,bankTemplate,bankStatementPreview,pnlFields,pnlChecks,profitDraft,profitCsvRows,closingPreflight};if(typeof module==='object'&&module.exports)module.exports=api;else root.BiteMonthReview=api;
})(typeof window==='undefined'?globalThis:window);
