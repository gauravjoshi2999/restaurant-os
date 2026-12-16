'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('customer.html','utf8');
const from=html.indexOf('let biteSandboxHistorySequence=0;'),to=html.indexOf('\nif(BITE_SANDBOX_CHECKOUT){const orders=',from);
assert.ok(from>=0&&to>from);
function el(tag='div'){return {tag,children:[],isConnected:true,textContent:'',disabled:false,style:{},append(...items){this.children.push(...items);},replaceChildren(){this.children=[];}};}
function setup({rows,reply,accountSwitch=false}){
 const box=el(),calls=[];let uid='account1';
 const sb={auth:{getSession:async()=>({data:{session:{user:{id:uid}}}})},rpc:async name=>{assert.equal(name,'bite_my_sandbox_orders');return {data:rows};},functions:{invoke:async(name,args)=>{calls.push({name,args});if(accountSwitch)uid='account2';return reply(args.body.draft_id);}}};
 const document={getElementById:id=>id==='biteSandboxCustomerStatus'?box:null,createElement:tag=>el(tag)};
 const context={sb,document,Date,Number,Object,Error};vm.createContext(context);vm.runInContext(html.slice(from,to)+'\nthis.refresh=biteRefreshSandboxStatus;',context);
 return {box,calls,refresh:context.refresh};
}
const row=(id,state='sandbox_paid')=>({draft_id:id,created_at:'2026-12-03T14:09:14Z',payable_amount:119,delivery_type:'delivery',payment_status:state,fulfillment_status:'Received',items:[{name:'Uttapam',quantity:1}]});
test('P139 history automatically reads three orders and labels refunded without initiating payment/refund',async()=>{
 const t=setup({rows:['a','b','c','d'].map(id=>row(id)),reply:id=>({data:{status:'SANDBOX_REFUNDED',draft_id:id,history_checked:true,refunded_paise:11900}})});
 await t.refresh();assert.equal(t.calls.length,3);assert.ok(t.calls.every(c=>c.name==='cashfree-sandbox-verify-draft'&&c.args.body.history_only===true));
 assert.match(t.box.children[0].children[0].textContent,/Refunded/);assert.match(t.box.children[0].children[3].textContent,/119/);
 const older=t.box.children[3];await older.children[4].onclick();assert.equal(t.calls.length,4);assert.match(older.children[0].textContent,/Refunded/);
});
test('P139 history rejects wrong draft, unverified status and account switch without claiming success',async()=>{
 for(const options of [{reply:()=>({data:{status:'SANDBOX_REFUNDED',draft_id:'other',history_checked:true}})},{reply:()=>({data:{status:'SANDBOX_REFUNDED',draft_id:'a'}})},{reply:()=>({data:{status:'SANDBOX_REFUNDED',draft_id:'a',history_checked:true}}),accountSwitch:true}]){
  const t=setup({rows:[row('a')],...options});await t.refresh();assert.doesNotMatch(t.box.children[0].children[0].textContent,/Refunded/);
 }
});
