const {test}=require('node:test');
const assert=require('node:assert/strict');
const property='10000000-0000-4000-8000-000000000001';
const actor='10000000-0000-4000-8000-000000000002';
const attempt='10000000-0000-4000-8000-000000000003';
const quote={attempt_id:attempt,amount_paise:149900,currency:'INR',status:'pending'};
const receipt={attempt_id:attempt,verified_at:'2026-11-29T17:20:00Z',offer:{offer_code:'starter_year'}};
const scope={p_property:property,p_actor:actor,p_attempt:attempt};
function request(body={},authorization='Bearer fixture'){
 return new Request('https://fixture/verify',{method:'POST',headers:{authorization},body:JSON.stringify({action:'verify',property_id:property,attempt_id:attempt,...body})});
}
async function handler(overrides={}){
 const {createPaidVerificationHandler}=await import('../supabase/functions/bite-paid-subscription-verify/handler.mjs');
 return createPaidVerificationHandler({authenticate:async()=>actor,loadAttempt:async()=>({data:quote}),
 record:async()=>assert.fail('Unexpected write'),close:async()=>assert.fail('Unexpected close'),
 adapter:{verify:async()=>assert.fail('Unexpected gateway lookup')},...overrides});
}
test('unauthenticated, invalid and non-owner requests never call provider',async()=>{
 assert.equal((await (await handler())(request({},''))).status,401);
 assert.equal((await (await handler({authenticate:async()=>null}))(request())).status,401);
 assert.equal((await (await handler())(request({attempt_id:'bad'}))).status,400);
 assert.equal((await (await handler({loadAttempt:async()=>({error:{code:'42501'}})}))(request())).status,403);
});
test('only frozen quote and verified provider evidence can record a receipt',async()=>{
 const edge=await handler({
  loadAttempt:async args=>{assert.deepEqual(args,scope);return {data:quote};},
  adapter:{verify:async input=>{assert.deepEqual(input,quote);return {status:'verified',amount_paise:149900,currency:'INR',provider_payment_id:'123'};}},
  record:async args=>{assert.deepEqual(args,{...scope,p_payment_id:'123',p_amount_paise:149900,p_currency:'INR'});return {data:receipt};}
 });
 const response=await edge(request({actor_id:'fake',amount_paise:1,provider_payment_id:'999'}));
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{environment:'production',status:'verified',receipt});
});
test('paid retry returns existing receipt without contacting Cashfree',async()=>{
 const edge=await handler({loadAttempt:async()=>({data:{...quote,status:'paid',receipt}})});
 assert.deepEqual(await (await edge(request())).json(),{environment:'production',status:'verified',receipt});
});
test('pending and unresolved evidence does not mutate subscription ledger',async()=>{
 for(const status of ['awaiting_payment','awaiting_review']){
  const edge=await handler({adapter:{verify:async()=>({status})}});
  assert.equal((await (await edge(request())).json()).status,status);
 }
 const edge=await handler({adapter:{verify:async()=>({status:'verified',amount_paise:1,currency:'INR',provider_payment_id:'123'})}});
 assert.equal((await edge(request())).status,409);
});
test('confirmed terminal unpaid evidence closes only original attempt',async()=>{
 const edge=await handler({adapter:{verify:async()=>({status:'closed_unpaid'})},close:async args=>{
  assert.deepEqual(args,scope);return {data:true};
 }});
 assert.equal((await (await edge(request())).json()).status,'closed_unpaid');
 const race=await handler({adapter:{verify:async()=>({status:'closed_unpaid'})},close:async()=>({data:false})});
 assert.equal((await race(request())).status,409);
});
test('failed ledger writes remain retryable, no false receipt',async()=>{
 const edge=await handler({adapter:{verify:async()=>({status:'verified',amount_paise:149900,currency:'INR',provider_payment_id:'123'})},record:async()=>({error:{code:'XX000'}})});
 assert.equal((await edge(request())).status,503);
});
