'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const helper=import('../supabase/functions/cashfree-webhook/refund-event-sync.mjs');
const jid='60000000-0000-0000-0000-000000000001',rid='20000000-0000-0000-0000-000000000001',
 cust='30000000-0000-0000-0000-000000000001',oid='10000000-0000-0000-0000-000000000001',
 iid='40000000-0000-0000-0000-000000000001',cfId='bite_live_40000000000000000000000000000001',refId='bite_rf_60000000000000000000000000000001';
const event={type:'REFUND_STATUS_WEBHOOK',data:{order:{order_id:cfId},refund:{refund_id:refId}}};
const exact={order_id:cfId,refund_id:refId,refund_amount:119,refund_currency:'INR',refund_status:'SUCCESS'};
const paid={order_id:cfId,order_amount:119,order_currency:'INR',order_status:'PAID'};
const unrelated={...exact,refund_id:'different_refund'};
const pending={...exact,refund_status:'PENDING'};
const wrongAmount={...exact,refund_amount:118.99};
function fixture(response){
 const job={id:jid,order_id:oid,restaurant_id:rid,customer_id:cust,amount:119,status:'pending_approval',provider_refund_id:refId};
 const rows={orders:{id:oid,restaurant_id:rid,customer_id:cust,amount:119,is_demo:false,channel:'Own Platform'},
  bite_live_checkout_intents:{id:iid,activated_order_id:oid,restaurant_id:rid,customer_id:cust,amount:119,currency:'INR',status:'activated',provider_order_id:cfId},
  order_financials:{order_id:oid,restaurant_id:rid,customer_payable_amount:119,currency:'INR',payment_status:'paid',refund_amount_actual:0}};
 const calls=[],writes=[];
 const db={from(table){return {select(){return {eq(){return {limit:async()=>({data:[job]}),maybeSingle:async()=>({data:rows[table]})}}}}};},
  async rpc(name,args){writes.push({name,args});return {data:'succeeded',error:null}}};
 const providerFetch=async(url,opts)=>{calls.push({url,method:opts.method});return {ok:true,json:async()=>url.endsWith('/refunds/'+refId)?response:paid};};
 return {db,providerFetch,calls,writes};
}
async function exercise(response,valid){
 const {syncVerifiedRefund}=await helper;const f=fixture(response);
 const run=()=>syncVerifiedRefund({event,db:f.db,providerFetch:f.providerFetch,appId:'synthetic',secret:'synthetic'});
 if(valid){const result=await run();assert.equal(result.status,'succeeded');assert.deepEqual(f.writes,[{name:'bite_record_verified_refund_observation',args:{p_job_id:jid,p_provider_refund_id:refId,p_status:'SUCCESS',p_amount:119,p_currency:'INR'}}]);}
 else{await assert.rejects(run(),/Cashfree exact refund evidence (mismatch|ambiguous)/);assert.equal(f.writes.length,0);}
 assert.equal(f.calls.length,2);assert.ok(f.calls.every(c=>c.method==='GET'));
}
for(const [name,response,valid] of [
 ['exact object',exact,true],['single exact array record',[exact],true],['one exact match among unrelated records',[unrelated,exact],true],
 ['missing exact record',[unrelated],false],['duplicate identical success',[exact,{...exact}],false],
 ['conflicting same-reference pending after success',[exact,pending],false],['conflicting same-reference pending before success',[pending,exact],false],
 ['same-reference wrong amount after success',[exact,wrongAmount],false]
])test('P139 provider refund reference uniqueness: '+name,()=>exercise(response,valid));
