'use strict';
// P104/P113: exact split/variance scenario on legacy and Professional review code.
// Synthetic cash rows and UI boundaries only. No command/RPC or real money.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const cash=require('../assets/owner-cash-closing.js');
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-operations.js'),'utf8');
function slice(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>=0&&b>a,'production source anchors required');return source.slice(a,b);}
const sum=source.split('\n').find(l=>l.includes('const clone=x=>JSON.parse(JSON.stringify(x)), sum='));assert(sum);
const calculations=slice('  const cashDirection=','  function cashAllowed('),proof=slice('  function currentCashProof(','  A.on(\'op-cash-live\''),review=slice("  A.form('op-cash-review',d=>{","  A.on('op-cash-view'");
const day='2026-11-30',row=(id,amountPaise,method='cash',kind='collection',direction='in',depositApplied=false)=>({id,day,amountPaise,method,kind,direction,depositApplied});
const split=()=>[row('cashbook:cash',500000),row('cashbook:upi',772000,'upi')];
function fixture(rows=split()){
 const original=structuredClone(rows),snapshot={sourceHash:'a'.repeat(32),openingPaise:0,closingVersion:0};let submit,modalCount=0,toast='';
 const O={ready:true,cashDay:day,cashClosings:[],legacyCashLocks:[],cashSnapshots:{[day]:snapshot}};
 const A={form:(name,fn)=>{assert.equal(name,'op-cash-review');submit=fn;},scope:()=>({key:'synthetic-scope'}),modal:()=>{modalCount++;},note:()=>'',toast:t=>{toast=t;}};
 const context={O,I:{cashLedger:new Map([[day,rows]])},DAY:day,BUSINESS_DAY:day,window:{BiteCashClosing:cash},A,cashReview:null,token:()=> 'synthetic-review',detail:()=>'',M:String,E:String,F:()=>'',form:()=>''};
 vm.createContext(context);vm.runInContext(sum+'\n'+calculations+proof+review,context);
 return {O,snapshot,rows,original,read:()=>context.cashReview,expected:()=>vm.runInContext('cashExpected(DAY)',context),run:(extra={})=>submit({day,opening:'0',counted:'5000',note:'',...extra}),modalCount:()=>modalCount,toast:()=>toast};
}
test('P104 exact INR 5000 cash and INR 7720 UPI: physical drawer and digital totals stay separate',()=>{const f=fixture();const legacy=f.rows.map(r=>({direction:r.direction,payment_method:r.method==='cash'?'Cash':'UPI',amount:(r.amountPaise/100).toFixed(2)}));const totals=cash.totals(legacy),prior=cash.preview(legacy,'0','5000','');assert.equal(totals.methods.UPI.in,772000);assert.equal(totals.in,1272000);assert.equal(prior.expected_cash,5000);assert.equal(f.expected(),500000);f.run();assert.equal(f.read().payload.expectedPaise,500000);assert.equal(f.read().payload.countedPaise,500000);assert.deepEqual(f.rows,f.original);});
test('P113 INR 100 shortage is retained in reviewed cash count with explicit reason',()=>{const f=fixture();f.run({counted:'4900',note:'Physical count short'});assert.equal(f.read().payload.countedPaise-f.read().payload.expectedPaise,-10000);assert.equal(f.read().payload.note,'Physical count short');assert.deepEqual(f.rows,f.original);});
test('P113 unexplained INR 100 variance does not open final review',()=>{const f=fixture();assert.equal(f.run({counted:'4900'}),false);assert.equal(f.read(),null);assert.equal(f.modalCount(),0);assert.match(f.toast(),/variance/);});
test('P104 applied deposit and noncash sale are excluded from drawer movement',()=>{const f=fixture([...split(),row('apply',50000,'cash','collection','in',true),row('sale',1272000,'cash','sale','noncash')]);f.run();assert.equal(f.read().proof.delta,500000);});
test('P104 duplicate source ID fails closed instead of counting the same receipt twice',()=>{const f=fixture([...split(),{...split()[0]}]);assert.equal(f.run({counted:'10000'}),false);assert.equal(f.read(),null);assert.equal(f.modalCount(),0);assert.match(f.toast(),/duplicate entry/);});
test('P104 missing source identity cannot create a reviewed closing',()=>{const f=fixture([row('',500000),split()[1]]);assert.equal(f.run(),false);assert.equal(f.read(),null);assert.match(f.toast(),/missing or duplicate/);});
test('P104 different receipts with identical amounts remain separate legitimate cash entries',()=>{const f=fixture([row('cashbook:one',250000),row('cashbook:two',250000),split()[1]]);f.run();assert.equal(f.read().proof.delta,500000);});
test('P113 missing authoritative source hash cannot approve a cash review',()=>{const f=fixture();delete f.snapshot.sourceHash;assert.equal(f.run(),false);assert.equal(f.read(),null);assert.match(f.toast(),/could not be verified/);});
