/* BITE migration preview. CSV stays on-device; optional scoped read-only historical comparison. No automatic posting or local persistence. */
(function(root){
'use strict';
const MAX_BYTES=1048576,MAX_ROWS=5000,MAX_CELL=4000;
const columns={
 room:['source_ref','arrival_date','departure_date','arrival_time','departure_time','room_number','guest_name','guest_count','bill_amount','received_amount','received_date','payment_method'],
 pos:['source_ref','bill_date','bill_amount','received_amount','received_date','payment_method'],
 pos_items:['source_ref','bill_date','customer_name','visit_type','guest_count','bill_amount','received_amount','received_date','payment_method','line_no','item_name','quantity','unit_price'],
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
 if(kind==='pos_items')return detailedPos(text,today).report;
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
// Each CSV row is an original bill item. Bill headers repeat unchanged across its lines.
// Never fabricate a menu item or infer tax, discount, split tender or an anonymous guest.
function detailedPos(text,today){
 if(date(today)!==today)throw Error('Invalid current date.');
 const rows=parse(text),head=rows.shift(),expected=columns.pos_items;
 if(!head||head.values.length!==expected.length||new Set(head.values).size!==expected.length||expected.some(k=>!head.values.includes(k)))throw Error('Use the matching itemized POS template; keep its column names.');
 if(!rows.length)throw Error('CSV has no data rows.');
 const groups=new Map(),issues=[],valid=[];
 const addIssue=(line,errors)=>issues.push({line,errors});
 for(const {line,values} of rows){
  const r=Object.fromEntries(head.values.map((k,i)=>[k,values[i]||'']));
  const key=r.source_ref.toLowerCase(),errors=[];
  if(values.length!==expected.length)errors.push('Wrong number of columns.');
  if(!/^[A-Za-z0-9][A-Za-z0-9._/# -]{0,119}$/.test(r.source_ref))errors.push('Original bill reference must be 1–120 letters, digits or simple reference characters.');
  const day=date(r.bill_date),billed=cents(r.bill_amount),received=cents(r.received_amount);
  if(!day||day>=today)errors.push('Original bill date must be before today.');
  if(!r.customer_name||r.customer_name.length>120)errors.push('Enter the original customer label from the bill.');
  if(!['dine_in','takeaway'].includes(r.visit_type))errors.push('Visit type must be dine_in or takeaway.');
  const guests=r.guest_count===''?null:Number(r.guest_count);
  if(r.visit_type==='dine_in'&&(!/^\d{1,3}$/.test(r.guest_count)||guests<1||guests>200)||r.visit_type==='takeaway'&&r.guest_count!=='')errors.push('Dine-in needs the original guest count (1–200); takeaway leaves it blank.');
  if(billed===null||received===null||received>billed)errors.push('Enter original amounts with at most two decimals; received cannot exceed bill.');
  let receipt=null,method=null;
  if(received>0){
   receipt=date(r.received_date);method=methods.get(r.payment_method.toLowerCase())||null;
   if(!receipt||receipt>today||!method)errors.push('Actual original receipt date and method required.');
  }else if(received===0&&(r.received_date||r.payment_method))errors.push('Unpaid bills must leave receipt fields blank.');
  const number=Number(r.line_no),qty=Number(r.quantity),price=cents(r.unit_price);
  if(!/^\d{1,3}$/.test(r.line_no)||number<1||number>150)errors.push('Item line number must be 1–150.');
  if(!r.item_name||r.item_name.length>120)errors.push('Original item name required (max 120 characters).');
  if(!/^\d{1,5}$/.test(r.quantity)||qty<1||qty>10000||price===null||!Number.isSafeInteger(qty*price)||qty*price>999999999999)errors.push('Enter whole original quantities (1–10,000) and exact unit prices.');
  const header={source_ref:r.source_ref,bill_date:day,customer_name:r.customer_name,visit_type:r.visit_type,guest_count:guests,bill_amount:billed,received_amount:received,received_date:receipt,payment_method:method};
  const signature=JSON.stringify(header);
  const g=groups.get(key)||{line,header,signature,items:new Map(),bad:false};
  groups.set(key,g);
  if(g.signature!==signature)errors.push('Repeated bill header differs from its first item line.');
  if(g.items.has(number))errors.push('Duplicate original item line number.');
  if(errors.length){g.bad=true;addIssue(line,errors);continue;}
  g.items.set(number,{name:r.item_name,quantity:qty,unit_price:price});
 }
 const totals={billed:0,received:0,debit:0,credit:0};
 for(const g of groups.values()){
  if(g.bad)continue;
  const items=[...g.items.entries()].sort((a,b)=>a[0]-b[0]);
  if(!items.length||items.some(([n],i)=>n!==i+1)){addIssue(g.line,['Item line numbers must be consecutive from 1.']);continue;}
  let sum=0;
  for(const [,item] of items){sum+=item.quantity*item.unit_price;if(!Number.isSafeInteger(sum)||sum>999999999999)throw Error('Item sum exceeds supported amount.');}
  if(sum!==g.header.bill_amount){addIssue(g.line,['Item total differs from the original bill. Review tax, discount or missing items; no balancing item is created.']);continue;}
  totals.billed+=g.header.bill_amount;totals.received+=g.header.received_amount;
  if(!Number.isSafeInteger(totals.billed)||!Number.isSafeInteger(totals.received))throw Error('Bill totals exceed safe bounds.');
  valid.push({line:g.line,...g.header,items:items.map(([,v])=>v)});
 }
 issues.sort((a,b)=>a.line-b.line);
 return {valid,report:{kind:'pos_items',count:groups.size,lineCount:rows.length,validCount:valid.length,issueCount:issues.length,totals,issues:issues.slice(0,100),fileValidated:issues.length===0,previewOnly:true}};
}
async function preparePosBatch({text,today,restaurantId,userId,source,cryptoApi=root.crypto}){
 const {valid,report}=detailedPos(text,today);
 if(!report.fileValidated||report.count>100)throw Error('Use a validated itemized CSV of 1–100 original bills.');
 if(typeof restaurantId!=='string'||!restaurantId||typeof userId!=='string'||!userId)throw Error('Current restaurant owner is required.');
 const key=String(source??'').trim().toLowerCase();
 if(!/^[a-z0-9][a-z0-9_-]{0,59}$/.test(key))throw Error('Use a stable source key (1–60 letters, numbers, underscores or hyphens).');
 const decimal=n=>Math.floor(n/100)+'.'+String(n%100).padStart(2,'0');
 const rows=valid.map(({line,items,...r})=>({...r,bill_amount:decimal(r.bill_amount),received_amount:decimal(r.received_amount),items:items.map(i=>({...i,unit_price:decimal(i.unit_price)}))}));
 if(new TextEncoder().encode(JSON.stringify(rows)).length>250000)throw Error('Choose a smaller import file.');
 if(!cryptoApi?.subtle)throw Error('A secure browser context is required.');
 const digest=new Uint8Array(await cryptoApi.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['bite-pos-itemized-v1',restaurantId,userId,key,rows])))).slice(0,16);
 digest[6]=(digest[6]&15)|128;digest[8]=(digest[8]&63)|128;
 const hex=Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('');
 return {batchId:[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-'),source:key,rows,count:report.count,totals:report.totals};
}
function posBatchReady(data,restaurantId){
 return data?.version===1&&data.restaurant_id===restaurantId&&data.ready===true&&data.register_only===true&&data.max_rows===100&&data.itemized===true;
}

const MAX_EXISTING=20000,PAGE=500;
const normal=v=>String(v??'').trim().normalize('NFKC').toLowerCase();
function comparisonKeys(kind,text,today){
 if(kind==='pos_items'){const {valid,report}=detailedPos(text,today);if(!report.fileValidated)throw Error('Validate the complete itemized file first.');return valid.map(r=>({line:r.line,day:r.bill_date,amount:r.bill_amount}));}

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
// This preparation is local. No automatic submission, storage, or guessed values.
// Stable identity lets the same normalized source file be safely retried after an uncertain response.
async function prepareRoomBatch({text,today,propertyId,userId,source,sameDay=false,cryptoApi=root.crypto}){
 const preview=validate('room',text,today);
 if(!preview.fileValidated||preview.count>100)throw Error('Use a validated CSV with 1-100 completed overnight stays.');
 if(typeof propertyId!=='string'||!propertyId||typeof userId!=='string'||!userId)throw Error('Current owner and property are required.');
 const key=String(source??'').trim().toLowerCase();
 if(!/^[a-z0-9][a-z0-9_-]{0,59}$/.test(key))throw Error('Use a stable source key (1-60 letters, numbers, underscores or hyphens).');
 const parsed=parse(text),head=parsed.shift().values,decimal=n=>{const v=cents(n);return Math.floor(v/100)+'.'+String(v%100).padStart(2,'0');};
 const rows=parsed.map(({values})=>{
  const r=Object.fromEntries(head.map((k,i)=>[k,values[i]||'']));
  const a=date(r.arrival_date),d=date(r.departure_date);
  if(d===a&&sameDay!==true)throw Error('Same-day CSV import is not enabled. Keep those stays in a separate file.');
  return {source_ref:r.source_ref,arrival_date:a,departure_date:d,arrival_time:r.arrival_time,departure_time:r.departure_time,room_number:r.room_number,guest_name:r.guest_name,guest_count:Number(r.guest_count),bill_amount:decimal(r.bill_amount),received_amount:decimal(r.received_amount),received_date:r.received_date?date(r.received_date):'',payment_method:r.payment_method?methods.get(r.payment_method.toLowerCase()):''};
 });
 if(new TextEncoder().encode(JSON.stringify(rows)).length>250000)throw Error('Choose a smaller import file.');
 if(!cryptoApi?.subtle)throw Error('A secure browser context is required to prepare a repeatable import.');
 const digest=new Uint8Array(await cryptoApi.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['bite-room-bulk-v1',propertyId,userId,key,rows])))).slice(0,16);
 digest[6]=(digest[6]&15)|128;digest[8]=(digest[8]&63)|128;
 const hex=Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('');
 const batchId=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
 return {batchId,source:key,rows,count:preview.count,totals:preview.totals};
}
function roomBatchReady(data,propertyId){
 return data?.version===1&&data.property_id===propertyId&&data.ready===true&&data.register_only===true&&data.max_rows===100&&typeof data.same_day==='boolean';
}
function confirmRoomBatchResponse(data,batch){
 function amount(v){if(typeof v!=='number'&&typeof v!=='string')return null;return cents(String(v));}
 if(!data||data.batch_id!==batch.batchId||data.record_type!=='historical_register_only'||data.count!==batch.count||typeof data.replayed!=='boolean'||amount(data.billed)!==batch.totals.billed||amount(data.written_received)!==batch.totals.received)throw Error('Import result could not be verified. Recheck the same source file and source key; do not create a new batch.');
 return {batchId:batch.batchId,count:data.count,replayed:data.replayed};
}


function unpaidExpenseRows(text,today){
 const preview=validate('expense',text,today);
 if(!preview.fileValidated||preview.count>100||preview.totals.paid!==0)throw Error('Use 1-100 validated, explicitly unpaid expense bills.');
 const parsed=parse(text),head=parsed.shift().values;
 const rows=parsed.map(({values})=>{
  const r=Object.fromEntries(head.map((k,i)=>[k,values[i]||'']));
  if(!/^[A-Za-z0-9][A-Za-z0-9._/# -]{0,119}$/.test(r.source_ref)||r.description.length<2||r.description.length>160)throw Error('Use an original bill reference and a description of 2-160 characters.');
  const n=cents(r.expense_amount);
  return {source_ref:r.source_ref,expense_date:date(r.expense_date),department:r.department.toLowerCase(),category:r.category,description:r.description,expense_amount:Math.floor(n/100)+'.'+String(n%100).padStart(2,'0'),paid_amount:'0.00'};
 }).sort((a,b)=>a.source_ref.toLowerCase()<b.source_ref.toLowerCase()?-1:a.source_ref.toLowerCase()>b.source_ref.toLowerCase()?1:0);
 return {rows,preview};
}
async function prepareUnpaidExpenseBatch({text,today,propertyId,restaurantId=null,userId,source,cryptoApi=root.crypto}){
 const {rows,preview}=unpaidExpenseRows(text,today);
 if(typeof propertyId!=='string'||!propertyId||typeof userId!=='string'||!userId||rows.some(r=>r.department==='restaurant')&&!restaurantId)throw Error('Current owner and appropriate property/outlet required.');
 const key=String(source??'').trim().toLowerCase();
 if(!/^[a-z0-9][a-z0-9_-]{0,59}$/.test(key))throw Error('Use a stable source key (1-60 letters, numbers, underscores or hyphens).');
 if(!cryptoApi?.subtle)throw Error('A secure browser context is required.');
 if(new TextEncoder().encode(JSON.stringify(rows)).length>140000)throw Error('Choose a smaller file.');
 const digest=new Uint8Array(await cryptoApi.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['bite-unpaid-expense-v1',propertyId,restaurantId,userId,key,rows])))).slice(0,16);
 digest[6]=(digest[6]&15)|128;digest[8]=(digest[8]&63)|128;
 const hex=Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('');
 return {batchId:[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-'),source:key,rows,count:preview.count,totals:preview.totals};
}
function unpaidExpenseReady(data,propertyId,restaurantId=null){
 return data?.version===1&&data.property_id===propertyId&&data.restaurant_id===restaurantId&&data.ready===true&&data.unpaid_only===true&&data.max_rows===100;
}
function confirmUnpaidExpenseResponse(data,batch){
 if(!data||data.batch_id!==batch.batchId||data.record_type!=='canonical_unpaid_expenses'||data.count!==batch.count||typeof data.replayed!=='boolean'||cents(String(data.billed))!==batch.totals.expense||cents(String(data.paid))!==0||!Array.isArray(data.bill_ids)||data.bill_ids.length!==batch.count||new Set(data.bill_ids).size!==batch.count||data.bill_ids.some(id=>typeof id!=='string'||!id))throw Error('Posting result could not be verified. Retry the same source file and key; do not create a different batch.');
 return {batchId:batch.batchId,count:data.count,replayed:data.replayed};
}
const api={parse,template,validate,comparisonKeys,compareExisting,financialComparisonKeys,compareFinancialExisting,prepareRoomBatch,roomBatchReady,preparePosBatch,posBatchReady,confirmRoomBatchResponse,unpaidExpenseRows,prepareUnpaidExpenseBatch,unpaidExpenseReady,confirmUnpaidExpenseResponse,MAX_BYTES,MAX_ROWS};
if(typeof module==='object'&&module.exports)module.exports=api;else root.BiteHistoricalCsv=api;
})(typeof window==='undefined'?globalThis:window);
