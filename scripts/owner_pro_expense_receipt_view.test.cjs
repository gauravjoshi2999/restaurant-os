'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
// Exact production helper with synthetic rows and deferred Storage responses.
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-operations.js'),'utf8');
const method=source.split('\n').find(line=>line.startsWith('  async function expenseDetail(id){'));
assert(method,'expense detail helper not found');
function setup(){
 const row=id=>({id,title:'Expense '+id,day:'2026-12-01',amountPaise:100,payments:[],receipt:{path:'synthetic/'+id,type:'application/pdf',name:id+'.pdf'}});
 const O={expenses:[row('a'),row('b')]},pending=new Map(),dialogs=[];
 let scopeKey='a';
 const A={view:'expenses',_modalSequence:0,_navigationSequence:0,scope:()=>({key:scopeKey}),assertCurrent(s){if(s.key!==scopeKey)throw Error('stale scope');},
  ctx:{sb:{storage:{from:()=>({createSignedUrl(p,ttl){assert.equal(ttl,120);return new Promise(resolve=>pending.set(p,resolve));}})}}},
  date:String,modal(o){dialogs.push(o);this._modalSequence++;},note:String,panel:()=>'',badge:()=>''};
 const context={A,O,E:String,M:String,detail:()=>'',expenseAmount:()=>0,expenseDue:()=>0,table:()=>'',CT:(a,b)=>b,methodLabel:String,paymentCorrection:()=>false,rowActions:String,B:()=>'',canDeleteExpense:()=>false};
 const open=vm.runInNewContext('let expenseDetailSequence=0; '+method+'; expenseDetail',context);
 const finish=(id,error=null)=>pending.get('synthetic/'+id)({data:{signedUrl:'https://example.invalid/synthetic/'+id},error});
 return {A,O,dialogs,open,finish,switchScope(){scopeKey='b';}};
}
test('P005/P126 valid signed receipt renders in current expense dialog',async()=>{const h=setup(),p=h.open('a');h.finish('a');await p;assert.equal(h.dialogs.length,1);assert.match(h.dialogs[0].body,/https:\/\/example.invalid\/synthetic\/a/);});
test('P005/P126 signed receipt URL is not retained in cached expense data',async()=>{const h=setup(),p=h.open('a');h.finish('a');await p;assert.equal(h.O.expenses[0].receipt.data,undefined);});
test('P005/P126 delayed first expense cannot replace newer expense dialog',async()=>{const h=setup(),first=h.open('a'),second=h.open('b');h.finish('b');await second;h.finish('a');await first;assert.deepEqual(h.dialogs.map(x=>x.subtitle),['b']);});
test('P005/P126 earlier response cannot open while newer receipt is still pending',async()=>{const h=setup(),first=h.open('a'),second=h.open('b');h.finish('a');await first;const count=h.dialogs.length;h.finish('b');await second;assert.equal(count,0);assert.deepEqual(h.dialogs.map(x=>x.subtitle),['b']);});
test('P005/P126 dismissed dialog cannot reopen on late receipt response',async()=>{const h=setup(),p=h.open('a');h.A._modalSequence++;h.finish('a');await p;assert.equal(h.dialogs.length,0);});
test('P005/P126 navigation away and back invalidates earlier receipt response',async()=>{const h=setup(),p=h.open('a');h.A._navigationSequence+=2;h.finish('a');await p;assert.equal(h.dialogs.length,0);});
test('P005/P126 replaced expense row invalidates signed URL response',async()=>{const h=setup(),p=h.open('a');h.O.expenses[0]={...h.O.expenses[0],receipt:{path:'synthetic/replaced'}};h.finish('a');await p;assert.equal(h.dialogs.length,0);});
test('P005/P126 property change still rejects signed receipt response',async()=>{const h=setup(),p=h.open('a');h.switchScope();h.finish('a');await assert.rejects(p,/stale scope/);assert.equal(h.dialogs.length,0);});
test('P005/P126 current Storage failure does not open a receipt dialog',async()=>{const h=setup(),p=h.open('a');h.finish('a',Error('storage denied'));await assert.rejects(p,/storage denied/);assert.equal(h.dialogs.length,0);});
test('P005/P126 expense without attachment remains readable',async()=>{const h=setup();delete h.O.expenses[0].receipt;await h.open('a');assert.deepEqual(h.dialogs.map(x=>x.subtitle),['a']);});
