const {test}=require('node:test');
const assert=require('node:assert/strict');
const owner='12000000-0000-4000-8000-000000000001';
const property='12000000-0000-4000-8000-000000000002';
const attempt='12000000-0000-4000-8000-000000000003';
const quote={attempt_id:attempt,amount_paise:149900,currency:'INR',status:'pending'};
const order={order_id:'bite_sub_'+attempt.replaceAll('-',''),order_currency:'INR',order_amount:1499,
 cf_order_id:'742',customer_details:{customer_id:'bite_owner_'+owner.replaceAll('-','')},order_status:'PAID'};
const success={order_id:order.order_id,cf_payment_id:'36',payment_status:'SUCCESS',payment_amount:1499,
 payment_currency:'INR',order_amount:1499,is_captured:true};
const failed={...success,cf_payment_id:'37',payment_status:'FAILED',is_captured:false};
const env=k=>k.includes('CASHFREE')?'fixture':undefined;
async function verify({first=order,last=first,list=[success],headers={},status=200,asWorker=false}={}){
 const {createPaidCashfreeAdapter}=await import('../supabase/functions/_shared/paid-subscription-cashfree.mjs');
 const calls=[],writes=[];
 const adapter=createPaidCashfreeAdapter({env,fetchProvider:async(url,opt)=>{
  calls.push([url,opt.method||'GET']);
  if(url.endsWith('/payments'))return Response.json(list,{status,headers});
  return Response.json(calls.length===1?first:last);
 }});
 const ops={adapter,record:async args=>{writes.push(['paid',args]);return {data:{attempt_id:attempt}};},
  close:async args=>{writes.push(['closed',args]);return {data:true};}};
 let reply;
 if(asWorker){
  const {createReconciliationHandler}=await import('../supabase/functions/bite-paid-subscription-reconcile/handler.mjs');
  const worker=createReconciliationHandler({...ops,authorize:async()=>({data:true}),observe:async()=>({error:null}),
   loadBatch:async()=>({data:[{...quote,owner_id:owner,property_id:property}]})});
  reply=await worker(new Request('https://fixture',{method:'POST',headers:{
   'x-bite-subscription-ts':'1795970000','x-bite-subscription-signature':'b'.repeat(64)}}));
 }else{
  const {createPaidVerificationHandler}=await import('../supabase/functions/bite-paid-subscription-verify/handler.mjs');
  const handler=createPaidVerificationHandler({...ops,authenticate:async()=>owner,loadAttempt:async()=>({data:quote})});
  reply=await handler(new Request('https://fixture',{method:'POST',headers:{authorization:'Bearer fixture'},
   body:JSON.stringify({action:'verify',property_id:property,attempt_id:attempt,owner_id:'ignored'})}));
 }
 assert.ok(calls.length>0 && calls.length<=3 && calls.every(([url,m])=>m==='GET' &&
   [order.order_id,order.order_id+'/payments'].includes(url.split('/orders/')[1])));
 return {response:await reply.json(),writes,calls};
}
const expired={...order,order_status:'EXPIRED'};
const cases=[
 ['wrong owner',{first:{...order,customer_details:{customer_id:'different'}}}],
 ['uncaptured success',{list:[{...success,is_captured:false}]}],
 ['missing capture evidence',{list:[{...success,is_captured:undefined}]}],
 ['wrong order amount',{list:[{...success,order_amount:'1499.01'}]}],
 ['conflicting currency',{list:[{...success,order_currency:'USD'}]}],
 ['duplicate payment identity',{list:[success,{...failed,cf_payment_id:36}]}],
 ['invalid provider payment identity',{list:[{...success,cf_payment_id:'0'}]}],
 ['partial transport response',{first:expired,status:206,list:[]}],
 ['incomplete payment page',{first:expired,list:[],headers:{link:'<more>; rel="next"'}}],
 ['bounded list exceeded',{first:expired,list:Array.from({length:100},(_,i)=>({...failed,cf_payment_id:String(i+1)}))}],
 ['captured failure',{first:expired,list:[{...failed,is_captured:true}]}],
 ['wrong amount on failed attempt',{first:expired,list:[{...failed,payment_amount:1}]}],
 ['missing terminal attempt identity',{first:expired,list:[{...failed,cf_payment_id:undefined}]}],
 ['order paid during inspection',{first:expired,list:[],last:order}],
 ['order changed during inspection',{last:{...order,cf_order_id:'743'}}],
 ['missing final owner',{last:{...order,customer_details:null}}],
 ['unexpected status',{first:expired,list:[{...failed,payment_status:'PENDING'}]}]
];
for(const [label,options] of cases)test('subscription evidence / '+label,async()=>{
 for (const asWorker of [false,true]){
  const {response,writes}=await verify({...options,asWorker});
  assert.equal(writes.length,0);
  assert.equal(asWorker?response.review===1:response.status==='awaiting_review'||!!response.error,true);
 }
});
test('subscription evidence / stable captured success and stable unpaid stay distinct',async()=>{
 for (const asWorker of [false,true])for(const paid of [true,false]){
  const {response,writes,calls}=await verify({asWorker,first:paid?order:expired,list:paid?[failed,success]:[failed]});
  assert.equal(calls.length,3);
  assert.equal(writes.length,1);
  assert.equal(writes[0][0],paid?'paid':'closed');
  assert.equal(writes[0][1].p_actor,owner);
  assert.equal(asWorker?response[paid?'verified':'closed']:response.status,asWorker?1:paid?'verified':'closed_unpaid');
 }
});
test('receipt retry must be scoped to the requested checkout',async()=>{
 const {createPaidVerificationHandler}=await import('../supabase/functions/bite-paid-subscription-verify/handler.mjs');
 const handler=createPaidVerificationHandler({env,authenticate:async()=>owner,
  loadAttempt:async()=>({data:{...quote,status:'paid',receipt:{attempt_id:'other'}}})});
 const result=await handler(new Request('https://fixture',{method:'POST',headers:{authorization:'Bearer fixture'},
  body:JSON.stringify({action:'verify',property_id:property,attempt_id:attempt})}));
 assert.equal(result.status,503);
 assert.ok(!(await result.json()).receipt);
});
test('conflict retry cannot expose a session for a mismatched billing owner',async()=>{
 const {createPaidCashfreeAdapter}=await import('../supabase/functions/_shared/paid-subscription-cashfree.mjs');
 const now=Date.parse('2026-01-01T12:00:00Z'), expiry=new Date(now+3600000).toISOString();
 const calls=[];
 const adapter=createPaidCashfreeAdapter({env:k=>k.includes('ENABLED')?'true':env(k),now:()=>now,
  fetchProvider:async(url,options)=>{
   calls.push(options.method||'GET');
   if(options.method==='POST')return new Response(null,{status:409});
   return Response.json({...order,customer_details:{customer_id:'other'},order_status:'ACTIVE',
    order_expiry_time:expiry,payment_session_id:'synthetic'});
  }});
 await assert.rejects(adapter.createSession({...quote,expires_at:expiry},
   {...order.customer_details,customer_phone:'9000000000'}),/mismatch/);
 assert.deepEqual(calls,['POST','GET']);
});
