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
