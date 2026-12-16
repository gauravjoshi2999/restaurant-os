const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-restaurant.js'),'utf8');
const start=src.indexOf('async function openPayment('),end=src.indexOf("\non('r-gst-settings',",start);
assert.ok(start>=0&&end>start,'extract actual POS payment review');
const source=src.slice(start,end);
function fixture(price=10000){
 const line={id:'line',menuId:'tea',name:'Tea',qty:1,unitPricePaise:10000,variant:'Regular',addons:[],optionChoiceIds:[],note:''};
 const d={service:'dine-in',tableId:'t1',roomId:'',folioId:'',stayId:'',guest:'Guest A',discountPaise:0,lines:[line]};
 const R={features:{taxable_pos:false},draft:d,quote:null,quoting:false},scope={restaurantId:'r',propertyId:'p'},calls=[],modals=[],confirms=[];
 const quote={quote_token:'quote',lines:[{...line,unitPricePaise:price}]};
 let resolve;const first=new Promise(r=>{resolve=r;});
 const A={_navigationSequence:1,scope:()=>scope,assertCurrent:s=>assert.equal(s,scope),current:s=>s===scope,can:()=>true,
  rpc:(name,payload)=>{calls.push({name,payload});return calls.length===1?first:Promise.resolve(quote);},
  modal:m=>modals.push(m),confirm:m=>confirms.push(m),badge:()=>'',field:()=>'',btn:()=>''};
 const ctx={A,R,feature:()=>true,draft:()=>R.draft,quoteLines:x=>x.lines.map(l=>({menu_item_id:l.menuId,quantity:l.qty,option_choice_ids:l.optionChoiceIds,note:l.note})),
  lineFromQuote:l=>({...l}),priceLineKey:l=>JSON.stringify([l.menuId,[...l.optionChoiceIds].sort(),l.note.trim()]),T:(_h,e)=>e,e:String,mp:String,
  sums:x=>({discount:x.discountPaise,total:x.lines.reduce((s,l)=>s+l.qty*l.unitPricePaise,0)-x.discountPaise}),
  paymentMethods:[{value:'cash'},{value:'room'}],serviceName:String,tenderFields:()=>'',checked:()=>''};
 const open=vm.runInNewContext(source+'\nopenPayment',ctx);
 return {d,R,A,calls,modals,confirms,open,finish:()=>resolve(quote),quote};
}
for(const [name,change] of [
 ['service',f=>{f.d.service='room-service';}],
 ['room and folio',f=>{f.d.roomId='room2';f.d.folioId='folio2';f.d.stayId='stay2';}],
 ['table',f=>{f.d.tableId='t2';}],
 ['guest',f=>{f.d.guest='Guest B';}],
 ['discount',f=>{f.d.discountPaise=100;}],
 ['navigation',f=>{f.A._navigationSequence++;}]
])test('ignores late payment quote after '+name+' changes',async()=>{
 const f=fixture(),pending=f.open('cash');change(f);const current=JSON.stringify(f.d);f.finish();
 assert.equal(await pending,false);assert.equal(f.R.quote,null);assert.equal(f.modals.length,0);assert.equal(f.confirms.length,0);assert.equal(JSON.stringify(f.d),current);assert.equal(f.R.quoting,false);
});
test('stale price consent cannot re-quote a changed draft',async()=>{
 const f=fixture(12000),pending=f.open('cash');f.finish();assert.equal(await pending,false);assert.equal(f.confirms.length,1);
 f.d.guest='Guest B';assert.equal(await f.confirms[0].onConfirm(),false);assert.equal(f.calls.length,1);assert.equal(f.modals.length,0);assert.equal(f.R.quote,null);
});
test('unchanged payment review opens once with the returned quote',async()=>{
 const f=fixture(),pending=f.open('cash');f.finish();assert.equal(await pending,true);assert.equal(f.calls.length,1);assert.equal(f.modals.length,1);assert.equal(f.R.quote,f.quote);assert.equal(f.R.quoting,false);
});
test('unchanged price consent opens a fresh payment review',async()=>{
 const f=fixture(12000),pending=f.open('cash');f.finish();assert.equal(await pending,false);assert.equal(f.confirms.length,1);
 assert.equal(await f.confirms[0].onConfirm(),true);assert.equal(f.calls.length,2);assert.equal(f.modals.length,1);assert.equal(f.d.lines[0].unitPricePaise,12000);
});
