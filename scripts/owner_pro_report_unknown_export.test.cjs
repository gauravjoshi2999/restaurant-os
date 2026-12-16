const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-restaurant.js'),'utf8');
const lines=src.split('\n');
const report=lines.find(l=>l.startsWith('function reportData(){'));
const handler=lines.find(l=>l.startsWith("on('r-report-export',"));
assert.ok(report&&handler,'extract actual report filter and CSV handler');
const fact=(id,source,day,kind,amountPaise,method='')=>({sourceId:id,source,day,kind,amountPaise,method});
const unknown=(id,source,day)=>({id,source,day});
function run({ledger=[],unknownSales=[],filters={}}={}){
 const R={features:{staged_owner_only:false},ledger,unknownSales,filters:{reportFrom:'2026-11-01',reportTo:'2026-11-30',...filters},sales:[]};
 const actions={},downloads=[];
 const A={csv:rows=>JSON.parse(JSON.stringify(rows)),download:(name,rows)=>downloads.push({name,rows})};
 vm.runInNewContext(report+'\n'+handler,{A,R,businessDay:()=> '2026-12-05',on:(id,fn)=>actions[id]=fn});
 actions['r-report-export']();assert.equal(downloads.length,1);return downloads[0];
}
const header=['Date','Source','Record ID','Kind','Amount INR','Method'];
test('known sale, collection, refund and negative adjustment retain exact paise',()=>{
 const ledger=[fact('a','pos','2026-11-03','sale',10001),fact('a','pos','2026-11-04','collection',10001,'cash'),fact('a','pos','2026-11-05','refund',2501,'cash'),fact('a','pos','2026-11-05','sale-adjustment',-2501)];
 const d=run({ledger});assert.equal(d.name,'bite-restaurant-report-2026-11-01-2026-11-30.csv');
 assert.deepEqual(d.rows,[header,...ledger.map(r=>[r.day,r.source,r.sourceId,r.kind,r.amountPaise/100,r.method])]);
});
test('a known zero sale remains numeric zero',()=>{
 const d=run({ledger:[fact('void','pos','2026-11-03','sale',0)]});assert.deepEqual(d.rows[1],['2026-11-03','pos','void','sale',0,'']);
});
test('unknown-only report retains record with explicit unknown sale kind and blank amount',()=>{
 const d=run({unknownSales:[unknown('missing','pos','2026-11-01')]});assert.deepEqual(d.rows,[header,['2026-11-01','pos','missing','sale-unknown','','']]);
});
test('mixed report includes both POS and online unknown sales without dropping valid collection',()=>{
 const d=run({ledger:[fact('p','pos','2026-11-03','collection',22000,'upi')],unknownSales:[unknown('p','pos','2026-11-02'),unknown('o','online','2026-11-04')]});
 assert.deepEqual(d.rows,[header,['2026-11-03','pos','p','collection',220,'upi'],['2026-11-02','pos','p','sale-unknown','',''],['2026-11-04','online','o','sale-unknown','','']]);
});
test('unknown records use the exact selected source and inclusive dates',()=>{
 const d=run({filters:{reportSource:'online'},unknownSales:[unknown('before','online','2026-10-31'),unknown('first','online','2026-11-01'),unknown('pos','pos','2026-11-02'),unknown('last','online','2026-11-30'),unknown('after','online','2026-12-01')]});
 assert.deepEqual(d.rows,[header,['2026-11-01','online','first','sale-unknown','',''],['2026-11-30','online','last','sale-unknown','','']]);
});
test('out-of-period or other-source unknown records do not change the selected report',()=>{
 const d=run({filters:{reportSource:'pos'},unknownSales:[unknown('old','pos','2026-10-31'),unknown('other','online','2026-11-01')]});assert.deepEqual(d.rows,[header]);
});
test('missing amount on a known ledger row is not converted to a zero collection or refund',()=>{
 const d=run({ledger:[fact('a','pos','2026-11-03','collection',null,'cash'),fact('a','pos','2026-11-04','refund',null,'cash')]});
 assert.deepEqual(d.rows,[header,['2026-11-03','pos','a','collection','','cash'],['2026-11-04','pos','a','refund','','cash']]);
});
