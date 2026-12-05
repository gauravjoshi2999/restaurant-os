'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/owner-historical-entries.js','utf8');
function setup(overrides={}){
 const values={history_date:'2026-11-10',customer_name:'Synthetic guest',channel:'POS - Counter',paid_amount:'100',history_pos_received_date:'2026-11-12',history_pos_method:'UPI',payment_date:'2026-12-01',payment_method:'Cash',...overrides};
 const writes=[],cache=new Map(),button={disabled:false},status={textContent:'',classList:{toggle(){}}};
 const item={querySelector(s){return {value:{'.item-name':'Tea','.item-quantity':'2','.item-price':'50'}[s]}}};
 const form={id:'orderForm',dataset:{},elements:{namedItem:n=>Object.hasOwn(values,n)?{value:values[n]}:null},querySelector(s){if(s==='[data-bhe-calendar]')return {};if(s==='[data-bhe-status]')return status;if(s==='button[type=submit]')return button;return null},querySelectorAll(){return [item]}};
 let submit;
 const document={querySelector:()=>null,getElementById:()=>null,body:{},addEventListener(n,fn){if(n==='submit')submit=fn;}};
 const window={document,BiteOwner:{day:()=> '2026-12-01'},BitePOSVisits:{selected:()=>({visitType:'takeaway'})},crypto:{randomUUID:()=> 'synthetic-request'},BitePOS:{finishOrder:async()=>{}}};
 const sb={from(table){assert.equal(table,'bite_owner_historical_entries');return {insert(payload){writes.push(JSON.parse(JSON.stringify(payload)));return {select(){return {single:async()=>({data:{id:'synthetic-id'},error:null})}}}}}}};
 vm.runInNewContext(source,{window,document,MutationObserver:class{observe(){}},localStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)},console});
 window.BiteOwnerHistory.init({sb,getUser:()=>({id:'synthetic-owner'}),getAccess:()=>({restaurantId:'synthetic-restaurant'})});
 return {writes,status,async save(){submit({target:form,preventDefault(){},stopImmediatePropagation(){}});await new Promise(resolve=>setImmediate(resolve));}};
}
test('historical POS preserves explicit receipt date and method, never the live defaults',async()=>{
 const t=setup();await t.save();assert.equal(t.writes.length,1);
 assert.equal(t.writes[0].record_date,'2026-11-10');assert.equal(t.writes[0].received_date,'2026-11-12');assert.equal(t.writes[0].payment_method,'UPI');
 assert.equal(t.writes[0].amount,100);assert.equal(t.writes[0].received_amount,100);assert.match(t.status.textContent,/saved online/);
});
test('a previous-year bill can record a later original payment without a live collection',async()=>{
 const t=setup({history_date:'2025-11-30',history_pos_received_date:'2026-01-01',history_pos_method:'Bank Transfer',paid_amount:'40'});await t.save();
 assert.equal(t.writes.length,1);assert.equal(t.writes[0].record_date,'2025-11-30');assert.equal(t.writes[0].received_date,'2026-01-01');assert.equal(t.writes[0].received_amount,40);
});
test('missing/invalid receipt details or an unknown amount do not insert old rows',async()=>{
 for(const overrides of [{history_pos_received_date:''},{history_pos_received_date:'2026-12-02'},{history_pos_received_date:'2026-02-30'},{history_pos_method:''},{paid_amount:''},{paid_amount:'101'}]){
  const t=setup(overrides);await t.save();assert.equal(t.writes.length,0);assert.match(t.status.textContent,/Save failed/);
 }
});
test('an explicitly unpaid historical bill records no receipt date or method',async()=>{
 const t=setup({paid_amount:'0',history_pos_received_date:'',history_pos_method:''});await t.save();assert.equal(t.writes.length,1);
 assert.equal(t.writes[0].received_amount,0);assert.equal(t.writes[0].received_date,null);assert.equal(t.writes[0].payment_method,null);
});
test('historical payment fields stay separate from live payment and balance controls',()=>{
 const css=fs.readFileSync('assets/owner-historical-entries.css','utf8');
 assert.match(css,/#orderForm\[data-historical-entry="true"\] #posPaymentDetails/);
 assert.match(source,/if\(!historical\)field.value=''/);
 assert.match(source,/Receipt date not recorded/);
});
