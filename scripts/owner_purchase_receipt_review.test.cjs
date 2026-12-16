const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(process.env.BITE_P115_SOURCE || path.join(__dirname,'../assets/owner-pro-operations.js'),'utf8');
const lines = source.split('\n');
const helper = lines.find(l=>l.includes('function purchaseReceiptProof(')) || '';
const open = lines.find(l=>l.includes("A.on('op-purchase-receive',"));
const submit = lines.find(l=>l.includes("if(name==='op-purchase-received')"));
assert.ok(open && submit);
function fixture(){
  const purchase={id:'purchase-a',status:'ordered',reference:'SYN-1',lines:[{id:'line-a',stockId:'rice',quantity:10,received:0},{id:'line-b',stockId:'oil',quantity:5,received:1}]};
  const O={purchases:[purchase]};
  let openReview, hidden;
  const A={on:(_name,fn)=>{openReview=fn;},modal:()=>{}};
  const context=vm.createContext({A,O,DAY:'2026-12-05',stock:id=>({name:id,unit:'kg'}),qty:v=>Math.round(Number(v||0)*1000)/1000,F:()=>'',token:()=> 'review-token',form:(_name,_body,_label,h)=>{hidden=h;return '';}});
  vm.runInContext(helper+'\n'+open,context);
  openReview({id:purchase.id});
  const data={...hidden,day:'2026-12-05',note:'Checked delivery','qty-0':'2','qty-1':'1'};
  const prepare=d=>{context.d=d;context.name='op-purchase-received';context.payload={...d};vm.runInContext(submit,context);return JSON.parse(JSON.stringify(context.payload));};
  return {purchase,O,data,prepare};
}
test('P115 unchanged review sends the exact quantities and received baseline',()=>{
  const f=fixture(),p=f.prepare(f.data);
  assert.deepEqual(p.items,[{lineId:'line-a',stockId:'rice',quantity:2,expectedReceived:0},{lineId:'line-b',stockId:'oil',quantity:1,expectedReceived:1}]);
  assert.equal(Object.hasOwn(p,'receiptProof'),false);
});
for(const [name,change] of [
  ['another receipt already posted',f=>{f.purchase.lines[0].received=2;}],
  ['purchase lines reordered',f=>{f.purchase.lines.reverse();}],
  ['stock identity changed',f=>{f.purchase.lines[0].stockId='sugar';}],
  ['ordered quantity changed',f=>{f.purchase.lines[0].quantity=12;}],
  ['new purchase line',f=>{f.purchase.lines.push({id:'line-c',stockId:'salt',quantity:2,received:0});}],
  ['purchase cancelled',f=>{f.purchase.status='cancelled';}],
  ['missing review proof',f=>{delete f.data.receiptProof;}],
  ['altered review proof',f=>{f.data.receiptProof='[]';}]
])test('P115 refuses stale or invalid review: '+name,()=>{
  const f=fixture();change(f);assert.throws(()=>f.prepare(f.data));
});
test('P115 missing purchase remains denied',()=>{
  const f=fixture();f.O.purchases=[];assert.throws(()=>f.prepare(f.data));
});
