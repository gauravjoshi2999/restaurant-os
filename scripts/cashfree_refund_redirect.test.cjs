'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {once}=require('node:events');
const helper=import('../supabase/functions/cashfree-webhook/refund-event-sync.mjs');
const jid='60000000-0000-0000-0000-000000000001',rid='20000000-0000-0000-0000-000000000001',
 cust='30000000-0000-0000-0000-000000000001',oid='10000000-0000-0000-0000-000000000001',
 iid='40000000-0000-0000-0000-000000000001',cfId='bite_live_40000000000000000000000000000001',refId='bite_rf_60000000000000000000000000000001';
const event={type:'REFUND_STATUS_WEBHOOK',data:{order:{order_id:cfId},refund:{refund_id:refId}}};
const paid={order_id:cfId,order_amount:119,order_currency:'INR',order_status:'PAID'};
const exact={order_id:cfId,refund_id:refId,refund_amount:119,refund_currency:'INR',refund_status:'SUCCESS'};
const orderPath='/pg/orders/'+cfId,refundPath=orderPath+'/refunds/'+refId;
const send=(res,data)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(data));};
async function listen(handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');return {server,url:'http://127.0.0.1:'+server.address().port};}
async function close(server){server.closeAllConnections();await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
function fixture(){
 const job={id:jid,order_id:oid,restaurant_id:rid,customer_id:cust,amount:119,status:'pending_approval',provider_refund_id:refId};
 const rows={orders:{id:oid,restaurant_id:rid,customer_id:cust,amount:119,is_demo:false,channel:'Own Platform'},
  bite_live_checkout_intents:{id:iid,activated_order_id:oid,restaurant_id:rid,customer_id:cust,amount:119,currency:'INR',status:'activated',provider_order_id:cfId},
  order_financials:{order_id:oid,restaurant_id:rid,customer_payable_amount:119,currency:'INR',payment_status:'paid',refund_amount_actual:0}};
 const writes=[];
 const db={from(table){return {select(){return {eq(){return {limit:async()=>({data:[job]}),maybeSingle:async()=>({data:rows[table]})}}}}};},
  async rpc(name,args){writes.push({name,args});return {data:'succeeded',error:null}}};
 return {db,writes};
}
for(const [name,redirectPath] of [['direct GET responses',null],['original order redirect',orderPath],['refund redirect',refundPath]])test('P139 loopback provider transport: '+name,async()=>{
 const {syncVerifiedRefund}=await helper;const f=fixture(),requests=[],forwarded=[];
 const other=await listen((req,res)=>{forwarded.push({method:req.method,hasSyntheticSecret:req.headers['x-client-secret']==='synthetic-only'});send(res,req.url===orderPath?paid:exact);});
 let provider;
 try{
  provider=await listen((req,res)=>{requests.push({path:req.url,method:req.method,hasSyntheticSecret:req.headers['x-client-secret']==='synthetic-only'});if(req.url===redirectPath){res.writeHead(302,{location:other.url+req.url});res.end();}else send(res,req.url===orderPath?paid:exact);});
  const providerFetch=(url,opts)=>{const u=new URL(url);assert.equal(u.origin,'https://api.cashfree.com');return fetch(provider.url+u.pathname,opts);};
  const run=()=>syncVerifiedRefund({event,db:f.db,providerFetch,appId:'synthetic',secret:'synthetic-only'});
  const outcome=await run().then(value=>({value}),error=>({error}));
  if(redirectPath){assert.deepEqual(forwarded,[],'No redirect request or credential forwarding');assert.ok(outcome.error);assert.equal(f.writes.length,0);assert.equal(requests.length,redirectPath===orderPath?1:2);}
  else{assert.equal(outcome.value?.status,'succeeded');assert.equal(f.writes.length,1);assert.equal(requests.length,2);assert.deepEqual(forwarded,[]);}
  assert.ok(requests.every(r=>r.method==='GET'&&r.hasSyntheticSecret));
 }finally{if(provider)await close(provider.server);await close(other.server);}
});
