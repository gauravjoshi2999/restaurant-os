'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const api=require('../assets/owner-historical-csv.js');
const now='2026-12-01';
const csv=(kind,lines)=>api.template(kind)+lines.join('\r\n')+'\r\n';
test('CSV parser handles Excel UTF-8 BOM, quoted commas, double quotes and embedded newline',()=>{
 const rows=api.parse('\uFEFFa,b\r\n"hello, world","one ""quoted""\nline"\r\n');
 assert.deepEqual(rows,[{line:1,values:['a','b']},{line:2,values:['hello, world','one "quoted"\nline']}]);
 for(const bad of ['a,"b','a,"x"z','a,b"c','a,\0'])assert.throws(()=>api.parse(bad));
});
test('POS original bill date differs from actual receipt date; unknown values rejected',()=>{
 const result=api.validate('pos',csv('pos',['A1,30/11/2026,100.05,80.05,2026-12-01,UPI','A2,2025-11-01,10,0,,']),now);
 assert.equal(result.fileValidated,true);assert.equal(result.totals.billed,11005);assert.equal(result.totals.received,8005);
 const invalid=api.validate('pos',csv('pos',['A1,2026-11-30,100,50,,Cash','a1,2026-11-30,10,0,,','A3,2026-12-01,10,0,,','A4,2026-02-30,100,50,2026-11-01,Cash','A5,2026-11-30,100,, ,','A6,2026-11-30,100,101,2026-11-30,Cash','A7,2026-11-30,1.001,0,,']),now);
 assert.equal(invalid.validCount,0);assert.equal(invalid.issueCount,7);assert.equal(invalid.fileValidated,false);
});
test('Room overlaps are rejected while adjacent timed same-day stays remain valid',()=>{
 const rows=['R1,2026-11-01,2026-11-01,08:00,11:00,101,Guest A,2,500,0,,','R2,2026-11-01,2026-11-01,11:00,14:00,101,Guest B,1,500,0,,'];
 assert.equal(api.validate('room',csv('room',rows),now).validCount,2);
 const r=api.validate('room',csv('room',[...rows,'R3,2026-11-01,2026-11-01,10:00,12:00,101,Guest C,1,500,0,,']),now);
 assert.equal(r.validCount,0);assert.equal(r.issueCount,3);
 const b=api.validate('room',csv('room',['R1,2026-11-01,2026-11-02,,,101,Guest A,1,500,0,,','R2,2026-11-02,2026-11-02,11:00,14:00,101,Guest B,1,500,0,,']),now);
 assert.equal(b.validCount,0);
 assert.equal(api.validate('room',csv('room',['R1,2026-11-01,2026-11-01,,,101,Guest A,1,500,0,,']),now).fileValidated,false);
});
test('Opening balance preview requires a single date and a balanced debit/credit total',()=>{
 const rows=['Cash,Cash on hand,01/11/2026,100,0','Capital,Owner capital,01/11/2026,0,100'];
 assert.equal(api.validate('opening',csv('opening',rows),now).fileValidated,true);
 assert.equal(api.validate('opening',csv('opening',[rows[0]]),now).fileValidated,false);
 assert.equal(api.validate('opening',csv('opening',[rows[0],rows[1].replace('01/11','02/11')]),now).fileValidated,false);
 assert.equal(api.validate('opening',csv('opening',['A,A,2026-11-01,50,50']),now).fileValidated,false);
});
test('Malformed headers, limits and missing data fail closed',()=>{
 assert.throws(()=>api.validate('pos','bad,headers\n1,2',now));
 assert.throws(()=>api.validate('pos',api.template('pos'),now));
 assert.throws(()=>api.parse('a'.repeat(api.MAX_BYTES+1)));
 assert.throws(()=>api.parse('a\n'+'x\n'.repeat(api.MAX_ROWS+1)));
});
test('Settings integration is local and does not post data or show guest values in validation result',()=>{
 const source=fs.readFileSync('assets/owner-historical-csv.js','utf8'),settings=fs.readFileSync('assets/owner-pro-settings.js','utf8');
 assert.doesNotMatch(source,/\b(?:fetch|localStorage|sessionStorage|XMLHttpRequest)\s*[.(]/);
 assert.match(settings,/history-csv-preview/);assert.match(settings,/A.assertCurrent\(scope\)/);
 assert.equal(JSON.stringify(api.validate('room',csv('room',['R1,2026-11-01,2026-11-02,,,101,Private synthetic name,1,500,0,,']),now)).includes('Private synthetic name'),false);
});

function fixture(rows,options={}){
 const calls=[];
 return {calls,client:{from(table){
  calls.push(['from',table]);return {
   select(...a){calls.push(['select',...a]);return this},
   eq(...a){calls.push(['eq',...a]);return this},
   lte(...a){calls.push(['lte',...a]);return this},
   gte(...a){calls.push(['gte',...a]);return this},
   order(...a){calls.push(['order',...a]);return this},
   range(a,b){calls.push(['range',a,b]);return Promise.resolve({data:options.short?[]:rows.slice(a,b+1),count:options.count??rows.length,error:options.error?Error('denied'):null});}
  };
 }}};
}
test('Historical POS comparison returns possible same-day amount match without transmitting CSV or exposing guest names',async()=>{
 const keys=api.comparisonKeys('pos',csv('pos',['REF-1,2026-11-30,100.05,0,,','REF-2,2026-11-29,100.05,0,,']),now);
 const f=fixture([{id:'old1',entry_kind:'pos',restaurant_id:'restaurant-a',record_date:'2026-11-30',amount:'100.05'}]);
 const r=await api.compareExisting({client:f.client,kind:'pos',scopeId:'restaurant-a',keys,today:now});
 assert.equal(r.possibleCount,1);assert.equal(r.issues[0].line,2);assert.equal(r.historicalOnly,true);
 assert.ok(f.calls.some(x=>x[0]==='eq'&&x[1]==='restaurant_id'&&x[2]==='restaurant-a'));
 assert.ok(f.calls.some(x=>x[0]==='eq'&&x[1]==='entry_kind'&&x[2]==='pos'));
 assert.doesNotMatch(JSON.stringify(f.calls),/REF-1|customer_name|customer_phone|guest_details/);
});
test('Room comparison flags existing date-boundary conflict even when stay started earlier',async()=>{
 const keys=api.comparisonKeys('room',csv('room',['R1,2026-11-01,2026-11-02,,,101,Private name,1,500,0,,']),now);
 const f=fixture([{id:'old2',entry_kind:'room',property_id:'hotel-a',record_date:'2026-10-31',departure_date:'2026-11-01',room_number:' 101 '}]);
 const r=await api.compareExisting({client:f.client,kind:'room',scopeId:'hotel-a',keys,today:now});
 assert.equal(r.possibleCount,1);assert.equal(r.issues[0].line,2);
 assert.ok(f.calls.some(x=>x[0]==='gte'&&x[1]==='departure_date'&&x[2]==='2026-11-01'));
 assert.doesNotMatch(JSON.stringify(keys),/Private name|R1/);
});
test('Incomplete, over-limit, stale, duplicate and cross-tenant reads fail closed',async()=>{
 const keys=api.comparisonKeys('pos',csv('pos',['A,2026-11-30,100,0,,']),now);
 const row={id:'old1',entry_kind:'pos',restaurant_id:'restaurant-a',record_date:'2026-11-30',amount:100};
 const args={kind:'pos',scopeId:'restaurant-a',keys,today:now};
 for(const f of [fixture([row],{short:true}),fixture([row],{error:true}),fixture([row],{count:20001}),fixture([row,row]),fixture([{...row,restaurant_id:'other'}])])await assert.rejects(api.compareExisting({...args,client:f.client}));
 await assert.rejects(api.compareExisting({...args,client:fixture([row]).client,isCurrent:()=>false}));
 assert.equal((await api.compareExisting({...args,client:fixture([]).client})).possibleCount,0);
 assert.throws(()=>api.comparisonKeys('pos',csv('pos',['A,2026-11-30,100,, ,']),now));
});

test('Historical expense preview separates expense date and payment date with exact paise and explicit unpaid balance',()=>{
 const r=api.validate('expense',csv('expense',['EX1,30/11/2026,Hotel,Gas,Invoice A,100.05,80.05,2026-12-01,UPI,UPI-1','EX2,2026-11-15,Shared,Electricity,Invoice B,200,0,,,']),now);
 assert.equal(r.fileValidated,true);assert.deepEqual(r.totals,{expense:30005,paid:8005,unpaid:22000});
 assert.equal(JSON.stringify(r).includes('Invoice A'),false);
});
test('Historical expense preview rejects duplicate references, bad dates, unknown payment account, prepayments and overpayments',()=>{
 const r=api.validate('expense',csv('expense',['E1,2026-11-01,Hotel,Gas,Invoice,10,0,,,','e1,2026-11-01,Hotel,Gas,Invoice,10,0,,,','E2,2026-11-01,Hotel,Gas,Invoice,10,11,2026-11-01,Cash,Drawer','E3,2026-11-02,Hotel,Gas,Invoice,10,10,2026-11-01,Cash,Drawer','E4,2026-11-01,Hotel,Gas,Invoice,10,10,2026-12-02,UPI,UPI-1','E5,2026-11-01,Hotel,Gas,Invoice,10,10,2026-11-01,UPI,','E6,2026-11-01,Hotel,Gas,Invoice,10,0,,Cash,','E7,2026-12-01,Hotel,Gas,Invoice,10,0,,,','E8,2026-11-01,Unknown,Gas,Invoice,10,0,,,']),now);
 assert.equal(r.validCount,1);assert.equal(r.issueCount,8);assert.equal(r.fileValidated,false);
});
test('Staff payments preserve salary period separately from payment date and separate advances',()=>{
 const r=api.validate('payroll',csv('payroll',['P1,EMP1,Salary,2026-11-01,2026-12-01,1000.05,Bank Transfer,Bank-A','P2,EMP1,Advance,,2026-11-04,100,UPI,UPI-A','P3,EMP1,Bonus,2026-11-01,2026-11-20,50,Cash,Drawer']),now);
 assert.equal(r.fileValidated,true);assert.deepEqual(r.totals,{salaryBonusPaid:105005,advancePaid:10000});
 assert.equal(JSON.stringify(r).includes('EMP1'),false);
});
test('Staff payment preview rejects deductions, missing period or employee, future payments, ambiguous accounts and duplicate references',()=>{
 const r=api.validate('payroll',csv('payroll',['P1,E1,Salary,2026-11-01,2026-11-30,100,Cash,Drawer','p1,E1,Advance,,2026-11-01,100,Cash,Drawer','P2,E1,Deduction,2026-11-01,2026-11-30,10,Cash,Drawer','P3,E1,Salary,,2026-11-30,100,Cash,Drawer','P4,E1,Salary,2026-11-02,2026-11-30,100,Cash,Drawer','P5,,Advance,,2026-11-30,100,Cash,Drawer','P6,E1,Advance,,2026-12-02,100,Cash,Drawer','P7,E1,Advance,,2026-11-30,100,UPI,','P8,E1,Bonus,2027-01-01,2026-11-30,100,Cash,Drawer','P9,E1,Advance,,2026-11-30,0,Cash,Drawer']),now);
 assert.equal(r.validCount,1);assert.equal(r.issueCount,9);
});
test('New financial previews do not call existing hotel or POS comparison or post to server',()=>{
 const source=fs.readFileSync('assets/owner-pro-settings.js','utf8');
 assert.match(source,/\['opening','expense','payroll'\]\.includes\(kind\)/);
 assert.match(source,/result\.fileValidated&&\['room','pos','pos_items'\]\.includes\(v\.kind\)/);
 assert.match(source,/Legacy comparison is limited/);assert.match(source,/A\.can\('finance'\)/);
 assert.throws(()=>api.comparisonKeys('expense',csv('expense',['E1,2026-11-01,Hotel,Gas,Invoice,10,0,,,']),now));
});

function financialFixture(tables,options={}){
 const calls=[];
 return {calls,client:{from(table){
  calls.push(['from',table]);return {
   select(...a){calls.push(['select',...a]);return this},
   eq(...a){calls.push(['eq',...a]);return this},
   gte(...a){calls.push(['gte',...a]);return this},
   lte(...a){calls.push(['lte',...a]);return this},
   order(...a){calls.push(['order',...a]);return this},
   range(a,b){const rows=tables[table]||[];return Promise.resolve({data:options.short?[]:rows.slice(a,b+1),count:options.count??rows.length,error:options.error?Error('denied'):null});}
  };
 }}};}
test('Expense comparison checks original bill amount and actual payment across property and restaurant legacy sources without source identity',async()=>{
 const keys=api.financialComparisonKeys('expense',csv('expense',['SECRET1,2026-11-30,Hotel,Gas,Private note,100,80,2026-12-01,UPI,Private account','SECRET2,2026-11-29,Shared,Gas,Private note,200,0,,,']),now);
 const f=financialFixture({bite_daily_book_entries:[{id:'a',property_id:'p',entry_date:'2026-12-01',amount:'80',kind:'expense'}],restaurant_expenses:[{id:'b',restaurant_id:'r',expense_date:'2026-11-30',amount:'100',is_demo:false},{id:'c',restaurant_id:'r',expense_date:'2026-11-29',amount:'200',is_demo:true}]});
 const r=await api.compareFinancialExisting({client:f.client,kind:'expense',propertyId:'p',restaurantId:'r',keys,today:now});
 assert.equal(r.possibleCount,1);assert.deepEqual(r.issues[0].sources,['bite_daily_book_entries','restaurant_expenses']);assert.equal(r.legacyOnly,true);
 assert.doesNotMatch(JSON.stringify([keys,f.calls,r]),/SECRET|Private note|Private account|staff_name|employee_id/);
 assert.ok(f.calls.some(x=>x[0]==='eq'&&x[1]==='property_id'&&x[2]==='p'));assert.ok(f.calls.some(x=>x[0]==='eq'&&x[1]==='restaurant_id'&&x[2]==='r'));
});
test('Payroll comparison separates advance from salary cost and accepts possible cashbook outflow only',async()=>{
 const keys=api.financialComparisonKeys('payroll',csv('payroll',['P1,EMP1,Salary,2026-11-01,2026-11-30,100,Cash,Drawer','P2,EMP1,Advance,,2026-11-30,100,Cash,Drawer','P3,EMP1,Bonus,2026-11-01,2026-11-30,200,Cash,Drawer']),now);
 const f=financialFixture({bite_daily_book_entries:[{id:'a',property_id:'p',entry_date:'2026-11-30',amount:100,kind:'staff_advance'},{id:'b',property_id:'p',entry_date:'2026-11-30',amount:200,kind:'salary_expense'}],restaurant_cashbook_manual_entries:[{id:'c',restaurant_id:'r',entry_date:'2026-11-30',amount:200,direction:'in'}]});
 const r=await api.compareFinancialExisting({client:f.client,kind:'payroll',propertyId:'p',restaurantId:'r',keys,today:now});
 assert.equal(r.possibleCount,1);assert.equal(r.issues[0].line,3);assert.doesNotMatch(JSON.stringify([keys,f.calls,r]),/EMP1|Drawer/);
});
test('Legacy financial comparison fails closed on cross-scope, stale, duplicate, missing and oversized pages',async()=>{
 const keys=api.financialComparisonKeys('expense',csv('expense',['E1,2026-11-30,Hotel,Gas,Invoice,100,0,,,']),now),row={id:'a',property_id:'p',entry_date:'2026-11-30',amount:100,kind:'expense'};
 const args={kind:'expense',propertyId:'p',restaurantId:null,keys,today:now};
 for(const f of [financialFixture({bite_daily_book_entries:[{...row,property_id:'other'}]}),financialFixture({bite_daily_book_entries:[row,row]}),financialFixture({bite_daily_book_entries:[row]},{short:true}),financialFixture({},{error:true}),financialFixture({},{count:20001})])await assert.rejects(api.compareFinancialExisting({...args,client:f.client}));
 await assert.rejects(api.compareFinancialExisting({...args,client:financialFixture({}).client,isCurrent:()=>false}));
 const empty=financialFixture({});assert.equal((await api.compareFinancialExisting({...args,client:empty.client})).possibleCount,0);assert.ok(!empty.calls.some(x=>x[0]==='from'&&x[1].startsWith('restaurant_')));
});

test('Room batch preparation normalizes originals and produces a stable exact retry identity',async()=>{
 const {webcrypto}=require('node:crypto');
 const input=csv('room',['R1,01/11/2026,2026-11-02,08:00,11:00,101,Guest A,2,100.05,80,02/11/2026,upi']);
 const args={text:input,today:now,propertyId:'property-a',userId:'owner-a',source:'Paper-2026',cryptoApi:webcrypto};
 const a=await api.prepareRoomBatch(args),b=await api.prepareRoomBatch({...args,source:' paper-2026 '});
 assert.deepEqual(a,b);assert.match(a.batchId,/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
 assert.equal(a.rows[0].arrival_date,'2026-11-01');assert.equal(a.rows[0].received_date,'2026-11-02');
 assert.equal(a.rows[0].payment_method,'UPI');assert.equal(a.rows[0].received_amount,'80.00');
 assert.equal(a.totals.billed,10005);
 assert.notEqual((await api.prepareRoomBatch({...args,propertyId:'property-b'})).batchId,a.batchId);
 assert.notEqual((await api.prepareRoomBatch({...args,source:'another-source'})).batchId,a.batchId);
 assert.notEqual((await api.prepareRoomBatch({...args,text:input.replace('100.05','101.05')})).batchId,a.batchId);
 await assert.rejects(api.prepareRoomBatch({...args,source:'bad source'}));
 await assert.rejects(api.prepareRoomBatch({...args,text:csv('room',['R1,2026-11-01,2026-11-01,08:00,11:00,101,Guest A,1,500,0,,'])}),/Same-day/);
 await assert.rejects(api.prepareRoomBatch({...args,text:csv('room',Array.from({length:101},(_,i)=>'R'+i+',2026-11-01,2026-11-02,,,ROOM'+i+',Guest,1,500,0,,'))}),/1-100/);
 const ready={version:1,property_id:'property-a',ready:true,register_only:true,max_rows:100,same_day:false};
 assert.equal(api.roomBatchReady(ready,'property-a'),true);assert.equal(api.roomBatchReady({...ready,same_day:true},'property-a'),true);assert.equal(api.roomBatchReady({...ready,same_day:undefined},'property-a'),false);assert.equal(api.roomBatchReady(ready,'property-b'),false);assert.equal(api.roomBatchReady(null,'property-a'),false);
 const response={batch_id:a.batchId,record_type:'historical_register_only',count:1,billed:100.05,written_received:'80.00',replayed:false};
 assert.deepEqual(api.confirmRoomBatchResponse(response,a),{batchId:a.batchId,count:1,replayed:false});
 assert.equal(api.confirmRoomBatchResponse({...response,replayed:true},a).replayed,true);
 for(const wrong of [{...response,count:2},{...response,billed:'101.05'},{...response,record_type:'live'},{...response,batch_id:'other'},{...response,replayed:'false'}])assert.throws(()=>api.confirmRoomBatchResponse(wrong,a));
});
test('Import UI requires the authorized capability and explicit confirmation; no browser persistence',()=>{
 const s=fs.readFileSync('assets/owner-pro-settings.js','utf8'),start=s.indexOf("A.form('history-room-prepare'"),end=s.indexOf('const canPosImport=',start),section=s.slice(start,end);
 assert.ok(start>=0&&end>start,'Room import action source must be present');
 assert.match(section,/A\.confirm\(/);assert.match(section,/p_confirm:true/);assert.match(section,/bite_historical_room_bulk_ready/);assert.match(section,/A\.mutate\('historical-room-bulk'/);
 assert.match(section,/A\.current\(draft\.scope\)/);assert.doesNotMatch(section,/localStorage|sessionStorage/);
});

test('Itemized POS groups original lines and counts the bill once, not per item',async()=>{
 const head='BILL-01,30/11/2026,Original walk-in,dine_in,2,100.05,80.05,2026-12-01,UPI,';
 const lines=[head+'1,Tea,2,30',head+'2,Snack,1,40.05'];
 const text=csv('pos_items',lines),v=api.validate('pos_items',text,now);
 assert.equal(v.fileValidated,true);assert.equal(v.count,1);assert.equal(v.lineCount,2);assert.equal(v.totals.billed,10005);assert.equal(v.totals.received,8005);
 assert.deepEqual(api.comparisonKeys('pos_items',text,now),[{line:2,day:'2026-11-30',amount:10005}]);
 assert.doesNotMatch(JSON.stringify(v),/Original walk-in|Snack/);
 for(const bad of [[lines[0]],[...lines,lines[1]],[lines[0],lines[1].replace('80.05','70.05')],[lines[0],lines[1].replace(',2,Snack',',3,Snack')],[lines[0],lines[1].replace(',1,40.05',',1,40.06')]])assert.equal(api.validate('pos_items',csv('pos_items',bad),now).fileValidated,false);
 const args={text,today:now,restaurantId:'restaurant-a',userId:'owner-a',source:'Paper-POS',cryptoApi:require('node:crypto').webcrypto};
 const a=await api.preparePosBatch(args);assert.deepEqual(a,await api.preparePosBatch({...args,source:' paper-pos '}));assert.equal(a.rows.length,1);assert.equal(a.rows[0].items.length,2);assert.equal(a.rows[0].items[1].unit_price,'40.05');
 assert.notEqual((await api.preparePosBatch({...args,restaurantId:'restaurant-b'})).batchId,a.batchId);
 assert.equal(api.posBatchReady({version:1,restaurant_id:'restaurant-a',ready:true,register_only:true,max_rows:100,itemized:true},'restaurant-a'),true);
 assert.equal(api.posBatchReady(null,'restaurant-a'),false);
 await assert.rejects(api.preparePosBatch({...args,text:csv('pos_items',[lines[0]])}));
});
test('Itemized POS import requires capability, owner confirmation, and verified response',()=>{
 const s=fs.readFileSync('assets/owner-pro-settings.js','utf8');
 assert.match(s,/history-pos-prepare/);assert.match(s,/bite_historical_pos_bulk_ready/);assert.match(s,/bite_historical_pos_bulk_import/);assert.match(s,/A\.mutate\('historical-pos-bulk'/);
});

test('unpaid expense batch retains original dates, exact paise and stable sorted retry identity',async()=>{
 const a='EXP1,2026-11-20,Hotel,Gas,Original gas bill,100.05,0,,,',b='EXP2,2026-11-25,Restaurant,Other,Original repair bill,50.10,0,,,';
 const args={today:now,propertyId:'p',restaurantId:'r',userId:'u',source:'Paper-2026',cryptoApi:require('node:crypto').webcrypto};
 const v=await api.prepareUnpaidExpenseBatch({...args,text:csv('expense',[a,b])});
 assert.deepEqual(v,await api.prepareUnpaidExpenseBatch({...args,text:csv('expense',[b,a]),source:' paper-2026 '}));
 assert.equal(v.totals.expense,15015);assert.equal(v.rows[0].expense_date,'2026-11-20');assert.equal(v.rows[0].paid_amount,'0.00');
 await assert.rejects(api.prepareUnpaidExpenseBatch({...args,text:csv('expense',[a.replace('100.05,0,,,','100.05,10,2026-11-20,Cash,Drawer')])}),/unpaid/);
 await assert.rejects(api.prepareUnpaidExpenseBatch({...args,restaurantId:null,text:csv('expense',[b])}));
 assert.equal(api.unpaidExpenseReady({version:1,property_id:'p',restaurant_id:'r',ready:true,unpaid_only:true,max_rows:100},'p','r'),true);
 assert.equal(api.unpaidExpenseReady({version:1,property_id:'p',restaurant_id:'other',ready:true,unpaid_only:true,max_rows:100},'p','r'),false);
 const response={batch_id:v.batchId,record_type:'canonical_unpaid_expenses',count:2,billed:'150.15',paid:0,bill_ids:['a','b'],replayed:false};
 assert.deepEqual(api.confirmUnpaidExpenseResponse(response,v),{batchId:v.batchId,count:2,replayed:false});
 assert.throws(()=>api.confirmUnpaidExpenseResponse({...response,paid:10},v));assert.throws(()=>api.confirmUnpaidExpenseResponse({...response,bill_ids:['a','a']},v));
});
test('unpaid expense posting requires reviewed owner confirmation and live capability',()=>{
 const s=fs.readFileSync('assets/owner-pro-settings.js','utf8'),part=s.slice(s.indexOf('const canUnpaidExpenseImport'),s.indexOf("A.on('history-csv-template'"));
 assert.match(part,/A\.can\('perm:expenses'\)/);assert.match(part,/A\.confirm\(/);assert.match(part,/p_confirm:true/);assert.match(part,/owner_historical_unpaid_expenses_ready/);assert.match(part,/A\.current\(draft\.scope\)/);assert.doesNotMatch(part,/localStorage|sessionStorage/);
});

test('timed same-day room batch requires explicit server capability and preserves original times',async()=>{
 const {webcrypto}=require('node:crypto');
 const text=csv('room',['R1,2026-11-01,2026-11-01,08:00,10:30,101,Guest A,1,500,0,,','R2,2026-11-01,2026-11-01,10:30,12:00,101,Guest B,1,400,0,,']);
 const args={text,today:now,propertyId:'property-a',userId:'owner-a',source:'Paper-2026',cryptoApi:webcrypto};
 await assert.rejects(api.prepareRoomBatch(args),/Same-day/);
 const result=await api.prepareRoomBatch({...args,sameDay:true});
 assert.equal(result.count,2);assert.equal(result.rows[0].arrival_time,'08:00');assert.equal(result.rows[1].departure_time,'12:00');assert.equal(result.totals.billed,90000);
 await assert.rejects(api.prepareRoomBatch({...args,sameDay:true,text:text.replace('10:30,12:00','09:30,12:00')}),/validated/);
});
