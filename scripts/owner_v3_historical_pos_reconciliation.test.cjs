'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const api=require('../assets/owner-v3-historical-reconcile.js');
const html=fs.readFileSync('index.html','utf8');
const accounts=fs.readFileSync('assets/owner-hotel-accounts.js','utf8');
const posV2=fs.readFileSync('assets/bite-pos-v2.js','utf8');
const posReports=fs.readFileSync('assets/bite-pos-reports.js','utf8');
const css=fs.readFileSync('assets/owner-v3-historical-reconcile.css','utf8');
const r='262aaba7-f48b-4fa5-9ff6-b334ededca84';
const row={id:'old-1',restaurant_id:r,record_date:'2026-10-01',recorded_at:'2026-11-18T15:00:00Z',
 customer_name:'Old guest',amount:160,received_amount:160,visit_type:'dine_in',guest_count:2,payment_method:'Cash'};
function clientFor(rows,options={}){
 const calls=[];
 function builder(){let byReceipt=false,from='',to='';const q={
  select(...args){calls.push(['select',...args]);return this},
  eq(...args){calls.push(['eq',...args]);return this},
  gte(...args){calls.push(['gte',...args]);byReceipt=args[0]==='received_date';from=args[1];return this},
  lte(...args){calls.push(['lte',...args]);to=args[1];return this},
  order(...args){calls.push(['order',...args]);return this},
  range(start,end){calls.push(['range',start,end]);if(options.error)return Promise.resolve({data:null,error:Error('RLS denied')});
   const selected=byReceipt?rows.filter(x=>x.received_date>=from&&x.received_date<=to):rows;
   return Promise.resolve({data:options.short?selected.slice(start,end):selected.slice(start,end+1),error:null,count:options.countMissing?null:options.changing&&start>0?selected.length+1:selected.length});}
 };return q;}
 return {client:{from(name){calls.push(['from',name]);return builder()}},calls};
}
test('October 1 historic ₹160/₹160 entry is displayed as an old register snapshot, not a new sale',()=>{
 const result=api.summarize([row],{restaurantId:r,from:'2026-10-01',to:'2026-10-31'});
 assert.equal(result.count,1);assert.equal(result.billedCents,16000);
 assert.equal(result.receivedCents,16000);assert.equal(result.remainingCents,0);
 assert.equal(result.days[0].date,'2026-10-01');
});
test('Historical POS is restaurant-tenant scoped and original business-date scoped, not recorded_at',async()=>{
 const {client,calls}=clientFor([row]);
 const result=await api.load({client,restaurantId:r,from:'2026-10-01',to:'2026-10-31',today:'2026-11-19'});
 assert.equal(result.count,1);
 for(const [column,value] of [['restaurant_id',r],['entry_kind','pos']])
  assert.ok(calls.some(c=>c[0]==='eq'&&c[1]===column&&c[2]===value));
 assert.ok(calls.some(c=>c[0]==='gte'&&c[1]==='record_date'&&c[2]==='2026-10-01'));
 assert.ok(calls.some(c=>c[0]==='lte'&&c[1]==='record_date'&&c[2]==='2026-10-31'));
 assert.ok(!calls.some(c=>c[0]==='gte'&&c[1]==='recorded_at'));
 assert.ok(calls.some(c=>c[0]==='range'&&c[1]===0));
});
test('Old written receipts are never added to independent posted Daily Book receipts',()=>{
 const existing=[{id:'receipt-1',source_type:'order_payment',direction:'in',day:'2026-10-01',method:'Cash',amount:100},
 {source_type:'order_payment',direction:'in',day:'2026-10-02',method:'Cashfree',amount:500},
 {source_type:'folio',direction:'in',day:'2026-10-01',method:'Cash',amount:300}];
 const posted=api.postedPosSummary(existing,'2026-10-01','2026-10-31');
 assert.equal(posted.totalCents,10000);assert.equal(posted.count,1);
 assert.equal(api.summarize([row],{restaurantId:r,from:'2026-10-01',to:'2026-10-31'}).receivedCents,16000);
});
test('Mismatched tenant, duplicated row, impossible date and broken money rows fail closed',()=>{
 const args={restaurantId:r,from:'2026-10-01',to:'2026-10-31'};
 for(const invalid of [[row,{...row}], [{...row,restaurant_id:'other'}],
  [{...row,record_date:'2026-10-32'}], [{...row,amount:159}],
  [{...row,amount:'NaN'}], [{...row,received_amount:160.001}]])
  assert.throws(()=>api.summarize(invalid,args));
 assert.equal(api.validPeriod('2026-10-01','2026-10-31','2026-11-19'),true);
 assert.equal(api.validPeriod('2026-10-31','2026-10-01','2026-11-19'),false);
 assert.equal(api.validPeriod('2026-10-01','2026-11-20','2026-11-19'),false);
});
test('Unverified, over-limit and stale historical results never expose invented totals',async()=>{
 await assert.rejects(()=>api.load({client:clientFor([row],{error:true}).client,restaurantId:r,from:'2026-10-01',to:'2026-10-31',today:'2026-11-19'}));
 await assert.rejects(()=>api.load({client:clientFor([row,{...row,id:'old-2'}]).client,restaurantId:r,from:'2026-10-01',to:'2026-10-31',today:'2026-11-19',pageSize:1,maxRows:1}));
 await assert.rejects(()=>api.load({client:clientFor([row]).client,restaurantId:r,from:'2026-10-01',to:'2026-10-31',today:'2026-11-19',isCurrent:()=>false}));
});
test('Daily Book view is read-only, mobile responsive and keeps original live KPI journal untouched',()=>{
 for(const marker of ['id="haHistoricalPOS"','BiteV3HistoricalReconcile.mount','renderOldPosReconciliation(body',
  'owner-v3-historical-reconcile.js?v=','owner-v3-historical-reconcile.css?v='])
  assert.ok((html+accounts).includes(marker),marker);
 assert.match(accounts,/function linkedRegisterRestaurant\(/);
 assert.match(accounts,/p\(\)\?\.outlets/);
 assert.match(accounts,/renderOldPosReconciliation\(body,\{from,to,key,version\}\)/);
 assert.match(posV2,/openReportDate/);
 assert.match(posReports,/function focusDate\(day\)/);
 assert.match(css,/@media\(max-width:430px\)/);
 assert.doesNotMatch(fs.readFileSync('assets/owner-v3-historical-reconcile.js','utf8'),
  /\.(?:insert|update|upsert|delete|rpc)\s*\(/);
});
test('R03 pure HTML render actually displays old billed/received values',async()=>{
 const {client}=clientFor([row]);
 const host={isConnected:true,innerHTML:'',onclick:null};
 const result=await api.mount(host,{client,restaurantId:r,from:'2026-10-01',to:'2026-10-31',
  today:'2026-11-19',scope:'owner:hotel',isCurrent:()=>true,journal:[]});
 assert.equal(result.ok,true);
 assert.match(host.innerHTML,/160/,'Old register amount should be visible in HTML');
 assert.match(host.innerHTML,/Old billed/);
 assert.match(host.innerHTML,/data-v3-old-pos-id/);
});
test('Old date in canonical POS report remains historical and is not a normal payment or invoice',()=>{
 assert.match(posReports,/Old POS register/);
 assert.match(posReports,/historyError/);
 assert.match(accounts,/Reference|renderOldPosReconciliation/);
});

test('A03/A12: missing, duplicate, malformed or zero POS receipts are not verified comparisons',()=>{
 const from='2026-10-01',to='2026-10-31',receipt={id:'p1',source_type:'order_payment',direction:'in',day:from,method:'Cash',amount:10};
 const summarize=rows=>api.postedPosSummary(rows,from,to);
 assert.equal(summarize(undefined).verified,false);
 assert.equal(summarize(null).verified,false);
 assert.equal(summarize([]).verified,true);
 assert.deepEqual(summarize([receipt]),{verified:true,count:1,totalCents:1000});
 assert.equal(summarize([receipt,{...receipt}]).verified,false);
 for(const amount of [null,undefined,'','  ',true,'bad',Infinity,-1,0,1.001])assert.equal(summarize([{...receipt,amount}]).verified,false);
 assert.equal(summarize([{...receipt,id:''}]).verified,false);
 assert.equal(summarize([{...receipt,day:'2026-10-32'}]).verified,false);
 assert.equal(summarize([{...receipt,day:'2026-11-01'}]).totalCents,0);
 assert.equal(summarize([receipt,{...receipt,id:'p2',method:'UPI',amount:20}]).totalCents,3000);
 for(const v of [true,false,'  ',[],{},Number.MAX_SAFE_INTEGER])assert.equal(api.cents(v),null);
 assert.equal(api.cents(0),0);
});
test('A12 missing journal does not render misleading verified zero comparison',async()=>{
 const {client}=clientFor([row]),host={isConnected:true,innerHTML:'',onclick:null};
 const result=await api.mount(host,{client,restaurantId:r,from:'2026-10-01',to:'2026-10-31',today:'2026-11-19'});
 assert.equal(result.ok,true);
 assert.match(host.innerHTML,/could not be verified/);
 assert.doesNotMatch(host.innerHTML,/independent, not matched/);
});

test('Historical POS requires exact stable count, rejects missing and short pages, accepts exact limits',async()=>{
 const args={restaurantId:r,from:'2026-10-01',to:'2026-10-31',today:'2026-11-19',pageSize:1,maxRows:2};
 const rows=[row,{...row,id:'old-2'}];
 const fixture=clientFor(rows);assert.equal((await api.load({...args,client:fixture.client})).count,2);
 assert.ok(fixture.calls.some(c=>c[0]==='select'&&c[2]?.count==='exact'));
 for(const options of [{countMissing:true},{short:true},{changing:true}])await assert.rejects(api.load({...args,client:clientFor(rows,options).client}));
 assert.equal((await api.load({...args,client:clientFor([]).client})).count,0);
});

test('Original receipt period includes earlier bills and excludes future receipts; unknown dates stay unallocated',async()=>{
 const period={restaurantId:r,from:'2026-11-01',to:'2026-11-30',today:'2026-12-01'};
 const old={...row,record_date:'2026-10-31',received_date:'2026-11-05'};
 const later={...row,id:'later',record_date:'2026-11-29',received_date:'2026-12-01'};
 const missing={...row,id:'missing',record_date:'2026-11-20',received_date:null};
 const {client,calls}=clientFor([old,later,missing]);
 const result=await api.load({...period,client,byReceipt:true});
 assert.equal(result.totalCents,16000);assert.equal(result.count,1);
 assert.deepEqual(result.methods,[{method:'Cash',amountCents:16000}]);
 assert.ok(calls.some(c=>c[0]==='gte'&&c[1]==='received_date'&&c[2]===period.from));
 const selected=api.summarize([later,missing],period);
 assert.equal(selected.receivedCents,32000);assert.equal(selected.undatedCents,16000);assert.equal(selected.undatedCount,1);
 for(const invalid of [[old,old],[{...old,restaurant_id:'other'}],[{...old,received_date:'2026-12-01'}],[{...old,payment_method:null}],[{...old,received_amount:0}],[{...old,received_amount:161}]])assert.throws(()=>api.summarizeReceipts(invalid,period));
});
test('Read-only receipt-period failure is shown explicitly, with bill register preserved',async()=>{
 const host={isConnected:true,innerHTML:'',onclick:null},base=clientFor([row]).client;
 const client={from(name){const q=base.from(name),range=q.range,gte=q.gte;let receipt=false;q.gte=function(...args){receipt=args[0]==='received_date';return gte.apply(this,args)};q.range=function(...args){return receipt?Promise.resolve({error:Error('unavailable')}):range.apply(this,args)};return q}};
 const result=await api.mount(host,{client,restaurantId:r,from:'2026-10-01',to:'2026-10-31',today:'2026-11-19',journal:[]});
 assert.equal(result.ok,true);assert.equal(result.receiptSummary,null);
 assert.match(host.innerHTML,/No receipt-date total shown/);assert.match(host.innerHTML,/unknown receipt date/);
 assert.match(host.innerHTML,/160/);
});
