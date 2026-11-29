const {test}=require('node:test');
const assert=require('node:assert/strict');
const property='10000000-0000-4000-8000-000000000001';
const actor='10000000-0000-4000-8000-000000000002';
const requestId='10000000-0000-4000-8000-000000000003';
const attempt='10000000-0000-4000-8000-000000000004';
const quote={attempt_id:attempt,amount_paise:149900,currency:'INR',status:'pending',billing_contact:{customer_id:'owner_fixture',customer_phone:'9876543210'}};
const session={status:'ready',attempt_id:attempt,amount_paise:149900,currency:'INR',order_id:'fixture_order',payment_session_id:'fixture_session',expires_at:'2026-11-29T17:20:00Z'};
const settings={BITE_SUBSCRIPTION_LIVE_SALES_ENABLED:'true',BITE_SUBSCRIPTION_CASHFREE_LIVE_APP_ID:'fixture-id',BITE_SUBSCRIPTION_CASHFREE_LIVE_SECRET_KEY:'fixture-secret'};
function req(body={},authorization='Bearer fixture'){
 return new Request('https://fixture/checkout',{method:'POST',headers:{authorization},body:JSON.stringify({action:'checkout',property_id:property,request_id:requestId,catalog_version:1,offer_code:'starter_year',...body})});
}
async function handler(overrides={}){
 const {createPaidCheckoutHandler}=await import('../supabase/functions/bite-paid-subscription-checkout/handler.mjs');
 return createPaidCheckoutHandler({env:k=>settings[k],authenticate:async()=>actor,prepare:async()=>assert.fail('Unexpected quote'),
 adapter:{createSession:async()=>assert.fail('Unexpected gateway')},...overrides});
}
test('new sales off, missing dedicated credentials, invalid inputs and unauthenticated requests cannot create a quote',async()=>{
 for(const env of [()=>undefined,k=>k==='BITE_SUBSCRIPTION_LIVE_SALES_ENABLED'?'true':undefined]){
  assert.equal((await (await handler({env}))(req())).status,503);
 }
 assert.equal((await (await handler())(req({},''))).status,401);
 assert.equal((await (await handler())(req({catalog_version:0}))).status,400);
 assert.equal((await (await handler({authenticate:async()=>null}))(req())).status,401);
});
test('checkout ignores browser price, identity and contact and returns only server-confirmed session',async()=>{
 const edge=await handler({prepare:async args=>{
  assert.deepEqual(args,{p_property:property,p_actor:actor,p_request:requestId,p_catalog_version:1,p_offer_code:'starter_year'});
  return {data:quote};
 },adapter:{createSession:async(q,c)=>{assert.deepEqual(q,quote);assert.deepEqual(c,quote.billing_contact);return session;}}});
 const response=await edge(req({amount_paise:1,actor_id:'fake',customer_phone:'1111111111'}));
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data.amount_paise,149900);
 assert.equal(data.payment_session_id,'fixture_session');
 assert.equal(data.billing_contact,undefined);
});
test('denied owner, unavailable offer and invalid billing contact never reach provider',async()=>{
 for(const [code,status] of [['42501',403],['22023',409],['P0001',409]]){
  assert.equal((await (await handler({prepare:async()=>({error:{code}})}))(req())).status,status);
 }
});
test('already settled or expired attempt goes to verification, not a new checkout',async()=>{
 for(const status of ['paid','closed']){
  const edge=await handler({prepare:async()=>({data:{...quote,status}})});
  assert.equal((await (await edge(req())).json()).status,'check_payment');
 }
 const edge=await handler({prepare:async()=>({data:quote}),adapter:{createSession:async()=>({status:'check_payment'})}});
 assert.equal((await (await edge(req())).json()).status,'check_payment');
});
test('provider failures retain attempt reference without leaking contact or false success',async()=>{
 const edge=await handler({prepare:async()=>({data:quote}),adapter:{createSession:async()=>{throw Error('provider failed');}}});
 const r=await edge(req());
 assert.equal(r.status,503);
 const data=await r.json();assert.equal(data.attempt_id,attempt);assert.equal(data.billing_contact,undefined);
});
