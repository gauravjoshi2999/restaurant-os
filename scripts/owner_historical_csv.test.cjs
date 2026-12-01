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
 assert.match(source,/result\.fileValidated&&\['room','pos'\]\.includes\(v\.kind\)/);
 assert.match(source,/Existing payment records have not been matched/);
 assert.throws(()=>api.comparisonKeys('expense',csv('expense',['E1,2026-11-01,Hotel,Gas,Invoice,10,0,,,']),now));
});
