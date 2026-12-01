/* BITE migration preview. CSV stays on-device; optional scoped read-only historical comparison. No posting or persistence. */
(function(root){
'use strict';
const MAX_BYTES=1048576,MAX_ROWS=5000,MAX_CELL=4000;
const columns={
 room:['source_ref','arrival_date','departure_date','arrival_time','departure_time','room_number','guest_name','guest_count','bill_amount','received_amount','received_date','payment_method'],
 pos:['source_ref','bill_date','bill_amount','received_amount','received_date','payment_method'],
 opening:['account_ref','account_name','as_of_date','debit_amount','credit_amount'],
 expense:['source_ref','expense_date','department','category','description','expense_amount','paid_amount','paid_date','payment_method','account_ref'],
 payroll:['source_ref','employee_ref','payment_type','period_month','payment_date','amount','payment_method','account_ref']
};
const methods=new Map(['Cash','UPI','Card','Bank Transfer','Other'].map(x=>[x.toLowerCase(),x]));
function date(v){
 if(/^\d{2}\/\d{2}\/\d{4}$/.test(v)){const [d,m,y]=v.split('/');v=y+'-'+m+'-'+d;}
 if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;
 const t=new Date(v+'T00:00:00Z');return Number.isFinite(+t)&&t.toISOString().slice(0,10)===v&&v>='2000-01-01'?v:null;
}
const time=v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function cents(v){
 if(!/^\d{1,10}(\.\d{1,2})?$/.test(v))return null;
 const [a,b='']=v.split('.'),n=Number(a)*100+Number(b.padEnd(2,'0'));
 return Number.isSafeInteger(n)&&n<=999999999999?n:null;
}
function parse(text){
 if(typeof text!=='string'||text.length>MAX_BYTES)throw Error('CSV exceeds the 1 MB limit.');
 if(text.includes('\0'))throw Error('CSV contains an invalid character.');
 text=text.replace(/^\uFEFF/,'');
 let row=[],rows=[],cell='',state=0,line=1,start=1;
 function pushCell(){if(cell.length>MAX_CELL)throw Error('A CSV cell exceeds the length limit.');row.push(cell.trim());if(row.length>32)throw Error('Too many CSV columns.');cell='';state=0;}
 function pushRow(){pushCell();if(row.some(x=>x!=='')){rows.push({line:start,values:row});if(rows.length>MAX_ROWS+1)throw Error('CSV exceeds 5,000 data rows.');}row=[];}
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(state===1){
   if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else state=2;}
   else {cell+=c;if(c==='\n'||c==='\r'&&text[i+1]!=='\n')line++;}
  }else if(c===',' ){pushCell();}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;pushRow();line++;start=line;}
  else if(state===2)throw Error('Invalid characters after a quoted CSV cell at line '+line+'.');
  else if(c==='"'){if(cell!=='')throw Error('Invalid quote at line '+line+'.');state=1;}
  else cell+=c;
  if(cell.length>MAX_CELL)throw Error('A CSV cell exceeds the length limit.');
 }
 if(state===1)throw Error('Unclosed quoted CSV cell at line '+start+'.');
 if(row.length||cell!==''||state===2)pushRow();
 return rows;
}
function template(kind){
 if(!Object.hasOwn(columns,kind))throw Error('Unknown template.');
 return '\uFEFF'+columns[kind].join(',')+'\r\n';
}
// These two previews preserve original dates and evidence without making a journal entry.
function validateFinancial(kind,rows,head,today){
 const issues=[],seen=new Map();
 const totals=kind==='expense'?{expense:0,paid:0,unpaid:0}:{salaryBonusPaid:0,advancePaid:0};
 let validCount=0;
 for(const {line,values} of rows){
  const errors=[],add=v=>errors.push(v);
  const r=Object.fromEntries(head.values.map((k,i)=>[k,values[i]||'']));
  if(values.length!==head.values.length)add('Wrong number of columns.');
  const key=r.source_ref.normalize('NFKC').toLowerCase();
  if(!key||r.source_ref.length>120)add('Original reference is required (max 120 characters).');
  else if(seen.has(key))add('Duplicate reference in this file (first at line '+seen.get(key)+').');
  else seen.set(key,line);
  const evidence=()=>{
   if(!methods.has(r.payment_method.toLowerCase()))add('Select Cash, UPI, Card, Bank Transfer or Other.');
   if(!r.account_ref||r.account_ref.length>80)add('Original cash or payment account reference is required (max 80 characters).');
  };
  let amounts;
  if(kind==='expense'){
   const d=date(r.expense_date),p=date(r.paid_date);
   const expense=cents(r.expense_amount),paid=cents(r.paid_amount);
   if(!d||d>=today)add('Original expense date must be before today.');
   if(!['hotel','restaurant','shared'].includes(r.department.toLowerCase()))add('Department must be Hotel, Restaurant or Shared.');
   if(!r.category||r.category.length>80)add('Expense category is required (max 80 characters).');
   if(!r.description||r.description.length>250)add('Description is required (max 250 characters).');
   if(expense===null||expense===0||paid===null||paid>expense)add('Enter positive expense and explicit paid amount (0 to expense amount), with at most two decimals.');
   if(paid>0){
    if(!p||p>today||d&&p<d)add('Payment date must be the actual date, not future or before the expense. Record prepayments separately.');
    evidence();
   }else if(paid===0&&(r.paid_date||r.payment_method||r.account_ref))add('Unpaid expense must leave payment date, method and account blank.');
   amounts={expense,paid,unpaid:expense-paid};
  }else{
   const type=r.payment_type.toLowerCase(),period=date(r.period_month),pd=date(r.payment_date),amount=cents(r.amount);
   if(!r.employee_ref||r.employee_ref.length>120)add('Original employee reference is required (max 120 characters).');
   if(!['salary','bonus','advance'].includes(type))add('Payment type must be Salary, Bonus or Advance. Deductions and adjustments are not cash payments.');
   if(type!=='advance'&&!r.period_month||r.period_month&&(!period||period.slice(8)!=='01'||period>today))add('Enter salary month as the first day of the actual month. Advance may leave an unknown allocation blank.');
   if(!pd||pd>today)add('Original payment date is missing, invalid or in the future.');
   if(amount===null||amount===0)add('Enter a positive payment amount with at most two decimals.');
   evidence();
   amounts={salaryBonusPaid:type==='salary'||type==='bonus'?amount:0,advancePaid:type==='advance'?amount:0};
  }
  if(errors.length){issues.push({line,errors});continue;}
  validCount++;
  for(const k of Object.keys(totals)){totals[k]+=amounts[k];if(!Number.isSafeInteger(totals[k]))throw Error('Amount total exceeds safe bounds.');}
 }
 return {kind,count:rows.length,validCount,issueCount:issues.length,totals,issues:issues.slice(0,100),fileValidated:issues.length===0,previewOnly:true};
}
function validate(kind,text,today){
 if(!Object.hasOwn(columns,kind)||date(today)!==today)throw Error('Invalid preview type or current date.');
 const rows=parse(text),head=rows.shift(),expected=columns[kind];
 if(!head||head.values.length!==expected.length||new Set(head.values).size!==expected.length||expected.some(k=>!head.values.includes(k)))throw Error('Use the matching BITE CSV template. Required column names must be unchanged.');
 if(!rows.length)throw Error('CSV has no data rows.');
 if(kind==='expense'||kind==='payroll')return validateFinancial(kind,rows,head,today);
 const issues=[],valid=[],seen=new Map(),roomGroups=new Map(),openingDates=new Set();
 const refKey=v=>v.toLowerCase().normalize('NFKC');
 for(const {line,values} of rows){
  const errors=[],add=v=>errors.push(v);
  const r=Object.fromEntries(head.values.map((k,i)=>[k,values[i]||'']));
  if(values.length!==expected.length)add('Wrong number of columns.');
  const ref=kind==='opening'?r.account_ref:r.source_ref,key=refKey(ref);
  if(!ref||ref.length>120)add('Original reference is required (max 120 characters).');
  else if(seen.has(key)){add('Duplicate reference in this file (first at line '+seen.get(key)+').');}else seen.set(key,line);
  let billed=0,received=0,debit=0,credit=0;
  if(kind==='opening'){
   const asof=date(r.as_of_date);if(!asof||asof>today)add('Opening balance date must be valid and not in the future.');else openingDates.add(asof);
   if(!r.account_name||r.account_name.length>120)add('Account name is required (max 120 characters).');
   debit=cents(r.debit_amount);credit=cents(r.credit_amount);
   if(debit===null||credit===null)add('Enter both debit and credit, using explicit 0 where appropriate.');
   else if(debit>0&&credit>0)add('Choose only one nonzero side for an account.');
  }else{
   billed=cents(r.bill_amount);received=cents(r.received_amount);
   if(billed===null||received===null)add('Enter original bill and received amounts with at most two decimal places; explicit 0 is required.');
   else if(received>billed)add('Received amount exceeds original bill.');
   if(received>0){
    const rd=date(r.received_date);
    if(!rd||rd>today)add('Actual receipt date is missing, invalid or in the future.');
    if(!methods.has(r.payment_method.toLowerCase()))add('Select Cash, UPI, Card, Bank Transfer or Other.');
   }else if(received===0&&(r.received_date||r.payment_method))add('Unpaid bills must leave receipt date and method blank.');
   if(kind==='pos'){
    const bd=date(r.bill_date);if(!bd||bd>=today)add('Original bill date must be before today.');
   }else{
    const a=date(r.arrival_date),d=date(r.departure_date),at=r.arrival_time,dt=r.departure_time;
    if(!a||!d||a>=today||d<a||d>today)add('Enter completed historical stay dates.');
    if(at&&!time(at)||dt&&!time(dt))add('Time must be HH:MM (24-hour clock).');
    if(a&&a===d&&(!time(at)||!time(dt)||dt<=at))add('Same-day stay requires actual arrival and later departure times.');
    if(!r.room_number||r.room_number.length>60)add('Room number is required (max 60 characters).');
    if(!r.guest_name||r.guest_name.length>120)add('Guest name is required (max 120 characters).');
    if(!/^\d{1,3}$/.test(r.guest_count)||Number(r.guest_count)<1||Number(r.guest_count)>200)add('Guest count must be 1–200.');
    if(!errors.length){
     const room=refKey(r.room_number),g=roomGroups.get(room)||[];
     g.push({line,a,d,at,dt});roomGroups.set(room,g);
    }
   }
  }
  if(errors.length)issues.push({line,errors});else valid.push({line,billed,received,debit,credit});
 }
 // Reject overlapping room uses; overnight dates without time are conservative on same-day boundaries.
 const overlaps=new Set();
 for(const g of roomGroups.values()){
  g.sort((x,y)=>x.a.localeCompare(y.a)||x.line-y.line);
  for(let i=0;i<g.length;i++)for(let j=i+1;j<g.length&&g[j].a<=g[i].d;j++){
   const x=g[i],y=g[j],xs=x.a===x.d,ys=y.a===y.d;
   const conflict=xs&&ys?x.a===y.a&&x.at<y.dt&&y.at<x.dt:xs||ys?x.a<=y.d&&y.a<=x.d:x.a<y.d&&y.a<x.d;
   if(conflict){overlaps.add(x.line);overlaps.add(y.line);}
  }
 }
 for(const line of overlaps)issues.push({line,errors:['Possible overlapping room records in this file. Review the originals.']});
 const totals={billed:0,received:0,debit:0,credit:0};
 let validCount=0;
 for(const r of valid){if(overlaps.has(r.line))continue;validCount++;for(const k of Object.keys(totals)){totals[k]+=r[k];if(!Number.isSafeInteger(totals[k]))throw Error('Amount total exceeds safe bounds.');}}
 if(kind==='opening'&&openingDates.size>1)issues.push({line:0,errors:['Use one opening balance date per file.']});
 if(kind==='opening'&&totals.debit!==totals.credit)issues.push({line:0,errors:['Opening balance debit and credit totals do not match. Review source balances; do not create a guessed adjustment.']});
 issues.sort((a,b)=>a.line-b.line);
 return {kind,count:rows.length,validCount,issueCount:issues.length,totals,issues:issues.slice(0,100),fileValidated:issues.length===0,previewOnly:true};
}
const MAX_EXISTING=20000,PAGE=500;
const normal=v=>String(v??'').trim().normalize('NFKC').toLowerCase();
function comparisonKeys(kind,text,today){
 const report=validate(kind,text,today);
 if(!report.fileValidated||!['room','pos'].includes(kind))throw Error('Validate a hotel or POS CSV without file issues first.');
 const rows=parse(text),head=rows.shift().values;
 return rows.map(({line,values})=>{
  const r=Object.fromEntries(head.map((k,i)=>[k,values[i]||'']));
  return kind==='pos'?{line,day:date(r.bill_date),amount:cents(r.bill_amount)}:
   {line,day:date(r.arrival_date),end:date(r.departure_date),room:normal(r.room_number)};
 });
}
function reviewBounds(kind,keys,today){
 if(!['room','pos'].includes(kind)||!Array.isArray(keys)||!keys.length||keys.length>MAX_ROWS||date(today)!==today)throw Error('Invalid comparison scope.');
 let from=today,to='2000-01-01';const lines=new Set();
 for(const k of keys){
  if(!Number.isSafeInteger(k?.line)||k.line<2||lines.has(k.line)||date(k.day)!==k.day||k.day>=today)throw Error('Invalid comparison key.');
  lines.add(k.line);
  if(kind==='room'&&(date(k.end)!==k.end||k.end<k.day||k.end>today||!k.room||typeof k.room!=='string'))throw Error('Invalid room comparison key.');
  if(kind==='pos'&&(!Number.isSafeInteger(k.amount)||k.amount<0))throw Error('Invalid POS comparison amount.');
  if(k.day<from)from=k.day;const end=kind==='room'?k.end:k.day;if(end>to)to=end;
 }
 return {from,to};
}
// Only existing historical snapshots are compared. Amount/date coincidences and date-only room boundaries
// are possible conflicts, never proof of duplication. No automatic skips or writes.
async function compareExisting({client,kind,scopeId,keys,today,isCurrent=()=>true}){
 if(!client?.from||typeof scopeId!=='string'||!scopeId)throw Error('Historical register scope is unavailable.');
 const {from,to}=reviewBounds(kind,keys,today);
 const column=kind==='room'?'property_id':'restaurant_id';
 const fields=kind==='room'?'id,entry_kind,property_id,record_date,departure_date,room_number':'id,entry_kind,restaurant_id,record_date,amount';
 const posMatches=new Set(),rooms=new Map(),ids=new Set();
 let expected=null;
 for(let start=0;start<MAX_EXISTING;start+=PAGE){
  if(!isCurrent())throw Error('Property or account changed.');
  let q=client.from('bite_owner_historical_entries').select(fields,{count:'exact'}).eq(column,scopeId).eq('entry_kind',kind).lte('record_date',to);
  q=kind==='room'?q.gte('departure_date',from):q.gte('record_date',from);
  const {data,error,count}=await q.order('record_date',{ascending:true}).order('id',{ascending:true}).range(start,start+PAGE-1);
  if(!isCurrent())throw Error('Property or account changed.');
  if(error)throw Error('Existing historical register could not be read.');
  if(!Number.isSafeInteger(count)||count<0||count>MAX_EXISTING||expected!==null&&expected!==count)throw Error('Existing register count is unavailable or changed. Try a smaller date range.');
  expected=count;
  if(!Array.isArray(data)||data.length!==Math.min(PAGE,expected-start))throw Error('Incomplete existing register response.');
  for(const r of data){
   if(!r?.id||ids.has(r.id)||r.entry_kind!==kind||r[column]!==scopeId||date(r.record_date)!==r.record_date||r.record_date>=today||r.record_date>to)throw Error('Inconsistent existing register response.');
   ids.add(r.id);
   if(kind==='pos'){
    const amount=cents(String(r.amount??''));
    if(amount===null||r.record_date<from)throw Error('Invalid existing POS amount or date.');
    posMatches.add(r.record_date+'|'+amount);
   }else{
    if(date(r.departure_date)!==r.departure_date||r.departure_date<r.record_date||r.departure_date<from||r.departure_date>today||!normal(r.room_number))throw Error('Invalid existing room record.');
    const room=normal(r.room_number),g=rooms.get(room)||[];
    g.push([r.record_date,r.departure_date]);rooms.set(room,g);
   }
  }
  if(ids.size===expected){
   // Merge date intervals per room so many years of history do not cause quadratic comparisons.
   for(const [room,g] of rooms){
    g.sort((a,b)=>a[0].localeCompare(b[0]));const merged=[];
    for(const interval of g){const last=merged[merged.length-1];if(last&&interval[0]<=last[1]){if(interval[1]>last[1])last[1]=interval[1];}else merged.push(interval.slice());}
    rooms.set(room,merged);
   }
   const issues=[];
   for(const k of keys){
    const match=kind==='pos'?posMatches.has(k.day+'|'+k.amount):(rooms.get(k.room)||[]).some(([a,b])=>a<=k.end&&k.day<=b);
    if(match)issues.push({line:k.line,reason:kind==='pos'?'Possible duplicate: existing historical bill has the same date and amount.':'Possible room conflict: existing historical stay intersects or touches these dates.'});
   }
   return {checked:true,checkedRows:keys.length,existingCount:expected,possibleCount:issues.length,issues:issues.slice(0,100),historicalOnly:true};
  }
 }
 throw Error('Incomplete existing register response.');
}
// Legacy register comparison only. No reference, employee name, note or raw CSV is sent.
function financialComparisonKeys(kind,text,today){
 if(!['expense','payroll'].includes(kind)||!validate(kind,text,today).fileValidated)throw Error('Validate a financial CSV first.');
 const rows=parse(text),head=rows.shift().values;
 return rows.map(({line,values})=>{
  const r=Object.fromEntries(head.map((k,i)=>[k,values[i]||'']));
  if(kind==='expense'){
   const paid=cents(r.paid_amount);
   return {line,day:date(r.expense_date),amount:cents(r.expense_amount),paidDay:paid>0?date(r.paid_date):null,paid};
  }
  return {line,day:date(r.payment_date),amount:cents(r.amount),type:r.payment_type.toLowerCase()};
 });
}
async function compareFinancialExisting({client,kind,propertyId,restaurantId,keys,today,isCurrent=()=>true}){
 if(!['expense','payroll'].includes(kind)||!client?.from||typeof propertyId!=='string'||!propertyId||restaurantId!=null&&(typeof restaurantId!=='string'||!restaurantId)||date(today)!==today||!Array.isArray(keys)||!keys.length||keys.length>MAX_ROWS)throw Error('Invalid financial comparison scope.');
 const lines=new Set(),days=[];
 for(const k of keys){
  if(!Number.isSafeInteger(k?.line)||k.line<2||lines.has(k.line)||date(k.day)!==k.day||k.day>today||!Number.isSafeInteger(k.amount)||k.amount<=0||k.amount>999999999999)throw Error('Invalid financial comparison key.');
  lines.add(k.line);days.push(k.day);
  if(kind==='expense'){
   if(k.day>=today||!Number.isSafeInteger(k.paid)||k.paid<0||k.paid>k.amount||k.paid>0&&(date(k.paidDay)!==k.paidDay||k.paidDay<k.day||k.paidDay>today)||k.paid===0&&k.paidDay!==null)throw Error('Invalid expense payment key.');
   if(k.paidDay)days.push(k.paidDay);
  }else if(!['salary','bonus','advance'].includes(k.type))throw Error('Invalid staff payment type.');
 }
 days.sort();const from=days[0],to=days[days.length-1];
 const definitions=[
  {table:'bite_daily_book_entries',scope:'property_id',id:propertyId,day:'entry_date',extra:'kind',classify:r=>kind==='expense'?r.kind==='expense'?'outflow':null:r.kind==='staff_advance'?'advance':r.kind==='salary_payment'?'salaryBonus':null},
  ...(kind==='expense'?[{table:'bite_property_expenses',scope:'property_id',id:propertyId,day:'expense_date',extra:null,classify:()=> 'outflow'}]:[]),
  ...(restaurantId&&kind==='expense'?[{table:'restaurant_expenses',scope:'restaurant_id',id:restaurantId,day:'expense_date',extra:'is_demo',classify:r=>r.is_demo===false?'outflow':null}]:[]),
  ...(restaurantId&&kind==='payroll'?[{table:'restaurant_employee_payments',scope:'restaurant_id',id:restaurantId,day:'payment_date',extra:'payment_type',classify:r=>r.payment_type==='Advance'?'advance':['Salary','Bonus'].includes(r.payment_type)?'salaryBonus':null}]:[]),
  ...(restaurantId?[{table:'restaurant_cashbook_manual_entries',scope:'restaurant_id',id:restaurantId,day:'entry_date',extra:'direction',classify:r=>r.direction==='out'?'outflow':null}]:[])
 ];
 const matches=new Map();
 for(const def of definitions){
  const ids=new Set();let expected=null;
  for(let start=0;start<MAX_EXISTING;start+=PAGE){
   if(!isCurrent())throw Error('Property or account changed.');
   const fields=['id',def.scope,def.day,'amount',def.extra].filter(Boolean).join(',');
   const {data,error,count}=await client.from(def.table).select(fields,{count:'exact'}).eq(def.scope,def.id).gte(def.day,from).lte(def.day,to).order(def.day,{ascending:true}).order('id',{ascending:true}).range(start,start+PAGE-1);
   if(!isCurrent())throw Error('Property or account changed.');
   if(error)throw Error('Existing financial register could not be read.');
   if(!Number.isSafeInteger(count)||count<0||count>MAX_EXISTING||expected!==null&&expected!==count)throw Error('Existing register count unavailable or changed. Try a smaller date range.');
   expected=count;
   if(!Array.isArray(data)||data.length!==Math.min(PAGE,expected-start))throw Error('Incomplete existing register response.');
   for(const r of data){
    if(!r?.id||ids.has(r.id)||r[def.scope]!==def.id||date(r[def.day])!==r[def.day]||r[def.day]<from||r[def.day]>to)throw Error('Inconsistent existing financial register response.');
    ids.add(r.id);const amount=cents(String(r.amount??''));
    if(amount===null||amount<=0)throw Error('Invalid existing financial amount.');
    const classification=def.classify(r);if(!classification)continue;
    const key=r[def.day]+'|'+amount+'|'+classification;
    const sources=matches.get(key)||new Set();sources.add(def.table);matches.set(key,sources);
   }
   if(ids.size===expected)break;
  }
  if(ids.size!==expected)throw Error('Incomplete existing financial register response.');
 }
 const issues=[];
 for(const k of keys){
  const sources=new Set(),collect=(d,a,type)=>{for(const s of matches.get(d+'|'+a+'|'+type)||[])sources.add(s);};
  if(kind==='expense'){
   collect(k.day,k.amount,'outflow');
   if(k.paid>0)collect(k.paidDay,k.paid,'outflow');
  }else{
   collect(k.day,k.amount,k.type==='advance'?'advance':'salaryBonus');
   collect(k.day,k.amount,'outflow');
  }
  if(sources.size)issues.push({line:k.line,reason:'Possible existing legacy entry: same date and amount. Review original evidence before posting.',sources:[...sources].sort()});
 }
 return {checked:true,checkedRows:keys.length,possibleCount:issues.length,issues:issues.slice(0,100),legacyOnly:true};
}
const api={parse,template,validate,comparisonKeys,compareExisting,financialComparisonKeys,compareFinancialExisting,MAX_BYTES,MAX_ROWS};
if(typeof module==='object'&&module.exports)module.exports=api;else root.BiteHistoricalCsv=api;
})(typeof window==='undefined'?globalThis:window);
