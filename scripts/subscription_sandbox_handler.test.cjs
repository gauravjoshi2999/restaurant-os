const {test} = require('node:test');
const assert = require('node:assert/strict');

const property = '10000000-0000-4000-8000-000000000001';
const requestId = '10000000-0000-4000-8000-000000000002';
const actor = '10000000-0000-4000-8000-000000000003';
const attemptId = '10000000-0000-4000-8000-000000000004';
const instant = Date.parse('2026-11-28T12:00:00Z');
const expiry = '2026-11-28T12:20:00.000Z';
const orderId = 'bite_st_' + attemptId.replaceAll('-', '');
const endpoint = 'https://sandbox.cashfree.com/pg/orders';
const providerOrder = {
 order_id: orderId, order_amount: 1499, order_currency: 'INR',
 order_status: 'ACTIVE', order_expiry_time: expiry, payment_session_id: 'sandbox-fixture'
};
const attempt = {attempt_id: attemptId, amount_paise: 149900, currency: 'INR', expires_at: expiry};

async function handler(overrides={}) {
 const {createSandboxHandler}=await import('../supabase/functions/bite-subscription-sandbox/handler.mjs');
 return createSandboxHandler({
  env: key => ({
   BITE_SUBSCRIPTION_SANDBOX_ENABLED: 'true',
   BITE_SUBSCRIPTION_CASHFREE_TEST_APP_ID: 'fixture-test-id',
   BITE_SUBSCRIPTION_CASHFREE_TEST_SECRET_KEY: 'fixture-test-secret'
  })[key],
  authenticate: async () => actor,
  prepare: async () => ({data:attempt}),
  fetchProvider: async () => assert.fail('Unexpected provider call'),
  now: () => instant,
  ...overrides
 });
}

function request(overrides={}, authorization='Bearer owner-fixture') {
 return new Request('http://localhost/subscription-sandbox', {
  method:'POST', headers:{authorization},
  body:JSON.stringify({property_id:property,request_id:requestId,catalog_version:1,offer_code:'starter_year',...overrides})
 });
}

test('the live Owner frontend can preflight a subscription sandbox request',async()=>{
 const edge=await handler({env:()=>undefined});
 const preflight=await edge(new Request('http://localhost/subscription-sandbox',{
  method:'OPTIONS',headers:{origin:'https://gauravjoshi2999.github.io','access-control-request-method':'POST'}
 }));
 assert.equal(preflight.status,204);
 assert.equal(preflight.headers.get('access-control-allow-origin'),'https://gauravjoshi2999.github.io');
 assert.match(preflight.headers.get('access-control-allow-headers'),/authorization/);
 const denied=await edge(request());
 assert.equal(denied.status,503);
 assert.equal(denied.headers.get('access-control-allow-origin'),'https://gauravjoshi2999.github.io');
});

test('sandbox authenticates owner and sends the server price with a stable provider request',async()=>{
 const calls=[];
 const edge=await handler({
  prepare: async input => {
   assert.deepEqual(input,{p_property:property,p_request:requestId,p_actor:actor,p_catalog_version:1,p_offer_code:'starter_year'});
   return {data:attempt};
  },
  fetchProvider: async (url, options) => {
   assert.equal(url,endpoint);
   assert.equal(options.headers['x-idempotency-key'],attemptId);
   assert.equal(options.redirect,'error');
   calls.push(JSON.parse(options.body));
   return Response.json(providerOrder);
  }
 });
 for(let i=0;i<2;i++){
  const response=await edge(request({price:1,actor_id:'untrusted'}));
  assert.equal(response.status,200);
  assert.equal((await response.json()).environment,'sandbox');
 }
 assert.equal(calls[0].order_amount,1499);
 assert.equal(calls[0].order_id,orderId);
 assert.deepEqual(calls[0],calls[1]);
});

test('subscription sandbox can reuse the existing Cashfree order test credentials',async()=>{
 const existing = {CASHFREE_TEST_APP_ID:'order-test-id',CASHFREE_TEST_SECRET_KEY:'order-test-secret'};
 const enabled = {...existing,BITE_SUBSCRIPTION_SANDBOX_ENABLED:'true'};
 const dedicated = {...enabled,BITE_SUBSCRIPTION_CASHFREE_TEST_APP_ID:'dedicated-id',
  BITE_SUBSCRIPTION_CASHFREE_TEST_SECRET_KEY:'dedicated-secret'};
 for(const [settings,expected] of [[enabled,['order-test-id','order-test-secret']],[dedicated,['dedicated-id','dedicated-secret']]]){
  const edge=await handler({env:key=>settings[key],fetchProvider:async(url,options)=>{
   assert.equal(url,endpoint);
   assert.deepEqual([options.headers['x-client-id'],options.headers['x-client-secret']],expected);
   return Response.json(providerOrder);
  }});
  assert.equal((await edge(request())).status,200);
 }
 for(const settings of [existing,{...enabled,BITE_SUBSCRIPTION_CASHFREE_TEST_APP_ID:'partial'},
  {BITE_SUBSCRIPTION_SANDBOX_ENABLED:'true',CASHFREE_APP_ID:'live-id',CASHFREE_SECRET_KEY:'live-secret'}]){
  const edge=await handler({env:key=>settings[key]});
  assert.equal((await edge(request())).status,503);
 }
});

test('hosted sandbox requires an authorized Owner pilot before any checkout activity',async()=>{
 const keys={CASHFREE_TEST_APP_ID:'order-test-id',CASHFREE_TEST_SECRET_KEY:'order-test-secret'};
 const env=key=>keys[key];
 const allow=async args=>{
  assert.deepEqual(args,{p_property:property,p_actor:actor});
  return {data:true};
 };
 const edge=await handler({env,pilotAllowed:allow,fetchProvider:async url=>{
  assert.equal(url,endpoint);
  return Response.json(providerOrder);
 }});
 assert.equal((await edge(request())).status,200);
 for(const action of ['checkout','status','verify']){
  const deny=await handler({env,pilotAllowed:async()=>({data:false}),
   prepare:async()=>assert.fail('Denied pilot reached checkout'),
   receipt:async()=>assert.fail('Denied pilot reached receipt verification'),
   subscription:async()=>assert.fail('Denied pilot reached subscription status')});
  assert.equal((await deny(request({action,attempt_id:attemptId}))).status,403);
 }
 const paused=await handler({env:key=>key==='BITE_SUBSCRIPTION_SANDBOX_ENABLED'?'false':env(key),
  pilotAllowed:async()=>assert.fail('Explicit pause must bypass the pilot lookup')});
 assert.equal((await paused(request())).status,503);
});

test('disabled, expired and unauthorized attempts cannot request a provider order',async()=>{
 assert.equal((await (await handler({env:()=>undefined}))(request())).status,503);
 assert.equal((await (await handler())(request({},''))).status,401);
 assert.equal((await (await handler({authenticate:async()=>null}))(request())).status,401);
 assert.equal((await (await handler({prepare:async()=>({error:{code:'42501'}})}))(request())).status,403);
 assert.equal((await (await handler({prepare:async()=>({error:{code:'22023'}})}))(request())).status,409);
 const expired=await handler({now:()=>Date.parse(expiry)});
 const result=await expired(request());
 assert.equal(result.status,200);
 assert.deepEqual(await result.json(),{environment:'sandbox',status:'check_payment',attempt_id:attemptId});
});

test('provider conflict reuses the same order and withholds unverified sessions',async()=>{
 let urls=[];
 const retry=await handler({fetchProvider:async(url)=>{
  urls.push(url);
  return urls.length===1?new Response(null,{status:409}):Response.json(providerOrder);
 }});
 assert.equal((await retry(request())).status,200);
 assert.deepEqual(urls,[endpoint,endpoint+'/'+orderId]);
 const incorrect=await handler({fetchProvider:async()=>Response.json({...providerOrder,order_amount:1})});
 assert.equal((await incorrect(request())).status,503);
 for(const order_status of ['PAID','EXPIRED','TERMINATED']){
  const closed=await handler({fetchProvider:async()=>Response.json({...providerOrder,order_status})});
  const result=await closed(request());
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{environment:'sandbox',status:'check_payment',attempt_id:attemptId});
 }
});

const verifyRequest = () => request({action:'verify',attempt_id:attemptId,cf_payment_id:'0000'});
const verifiedPayment = {
 cf_payment_id:'100200300',order_id:orderId,payment_status:'SUCCESS',payment_currency:'INR',payment_amount:1499
};
const receipt = {offer:{offer_code:'starter_year',pos_bill_limit:1000},verified_at:expiry};

test('paid sandbox order records a single provider-confirmed receipt, then reuses it',async()=>{
 let recorded=null, calls=0, writes=0;
 const edge=await handler({
  receipt: async args=>{
   assert.equal(args.p_actor,actor);
   assert.equal(args.p_property,property);
   assert.equal(args.p_attempt,attemptId);
   if(args.p_payment_id){
    assert.equal(args.p_payment_id,verifiedPayment.cf_payment_id);
    assert.equal(args.p_amount_paise,149900);
    assert.equal(args.p_currency,'INR');
    recorded=receipt;
    writes++;
   }
   return {data:{...attempt,receipt:recorded}};
  },
  fetchProvider:async url=>{
   calls++;
   if(url===endpoint+'/'+orderId)return Response.json({...providerOrder,order_status:'PAID'});
   assert.equal(url,endpoint+'/'+orderId+'/payments');
   return Response.json([verifiedPayment]);
  }
 });
 const first=await edge(verifyRequest());
 const retry=await edge(verifyRequest());
 assert.equal(first.status,200);
 assert.deepEqual(await first.json(),{environment:'sandbox',status:'verified',receipt});
 assert.deepEqual(await retry.json(),{environment:'sandbox',status:'verified',receipt});
 assert.equal(calls,2);
 assert.equal(writes,1);
});

test('pending, ambiguous, insufficient and unauthorized sandbox payments create no receipt',async()=>{
 const getReceipt=async args=>{
  assert.equal(args.p_payment_id,undefined);
  return {data:{...attempt,receipt:null}};
 };
 const pending=await handler({
  receipt:getReceipt,fetchProvider:async url=>{
   assert.equal(url,endpoint+'/'+orderId);
   return Response.json(providerOrder);
  }
 });
 assert.deepEqual(await (await pending(verifyRequest())).json(),{environment:'sandbox',status:'awaiting_payment'});
 for(const payments of [
  [{...verifiedPayment,payment_status:'FAILED'}],
  [{...verifiedPayment,payment_amount:1}],
  [verifiedPayment,{...verifiedPayment,cf_payment_id:'222'}],
  [{...verifiedPayment,order_id:'another_order'}]
 ]){
  const edge=await handler({
   receipt:getReceipt,
   fetchProvider:async url=>Response.json(url.endsWith('/payments')?payments:{...providerOrder,order_status:'PAID'})
  });
  assert.equal((await edge(verifyRequest())).status,409);
 }
 const denied=await handler({receipt:async()=>({error:{code:'42501'}})});
 assert.equal((await denied(verifyRequest())).status,403);
});

test('an expired order allows replacement only when no payment still needs reconciliation',async()=>{
 for(const [payments,status] of [
  [[{payment_status:'FAILED'}],'expired'],
  [[{payment_status:'PENDING'}],'awaiting_payment'],
  [[{payment_status:'SUCCESS'}],'awaiting_payment']
 ]){
  const edge=await handler({
   receipt:async args=>{
    assert.equal(args.p_payment_id,undefined);
    return {data:{...attempt,receipt:null}};
   },
   fetchProvider:async url=>Response.json(url.endsWith('/payments')?payments:{...providerOrder,order_status:'EXPIRED'})
  });
  assert.deepEqual(await (await edge(verifyRequest())).json(),{environment:'sandbox',status});
 }
});
