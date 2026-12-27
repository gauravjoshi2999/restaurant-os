const {test}=require('node:test');
const assert=require('node:assert/strict');
const row={attempt_id:'a',property_id:'p',owner_id:'o',amount_paise:149900,currency:'INR'};
const signed=()=>new Request('https://fixture',{method:'POST',headers:{'x-bite-subscription-ts':'1795970000','x-bite-subscription-signature':'a'.repeat(64)}});
async function worker(overrides={}){
 const {createReconciliationHandler}=await import('../supabase/functions/bite-paid-subscription-reconcile/handler.mjs');
 return createReconciliationHandler({authorize:async()=>({data:true}),loadBatch:async()=>({data:[row]}),
 adapter:{verify:async()=>({status:'awaiting_payment'})},record:async()=>assert.fail('unexpected record'),
 close:async()=>assert.fail('unexpected close'),observe:async()=>({}),...overrides});
}
test('unsigned or invalid scheduler never reaches payment queue',async()=>{
 const w=await worker({authorize:async()=>({data:false}),loadBatch:async()=>assert.fail('queue accessed')});
 assert.equal((await w(new Request('https://fixture',{method:'POST'}))).status,401);
 assert.equal((await w(signed())).status,401);
});
test('verified evidence records exact property and quote',async()=>{
 const w=await worker({adapter:{verify:async()=>({status:'verified',provider_payment_id:'123',amount_paise:149900,currency:'INR'})},
 record:async args=>{assert.deepEqual(args,{p_property:'p',p_actor:'o',p_attempt:'a',p_payment_id:'123',p_amount_paise:149900,p_currency:'INR'});return {data:{attempt_id:'a'}};}});
 assert.equal((await (await w(signed())).json()).verified,1);
});
test('only terminal provider evidence closes an unpaid attempt',async()=>{
 const w=await worker({adapter:{verify:async()=>({status:'closed_unpaid'})},close:async()=>({data:true})});
 assert.equal((await (await w(signed())).json()).closed,1);
});
test('mismatched amount and transport error are review only',async()=>{
 for(const verify of [async()=>({status:'verified',amount_paise:1,currency:'INR',provider_payment_id:'123'}),async()=>{throw Error('provider unavailable');}]){
  const w=await worker({adapter:{verify}});assert.equal((await (await w(signed())).json()).review,1);
 }
});
test('pending order is observed without ledger mutation',async()=>{
 const w=await worker({observe:async args=>{assert.deepEqual(args,{p_attempt:'a',p_outcome:'waiting'});return {error:null};}});
 assert.equal((await (await w(signed())).json()).waiting,1);
});

test('signed readiness reports only configuration booleans; missing secrets stop before queue',async()=>{
 const w=await worker({configuration:()=>({gateway_configured:false,sales_switch:false}),loadBatch:async()=>assert.fail('queue accessed')});
 const r=await w(signed());assert.equal(r.status,503);
 assert.deepEqual(await r.json(),{error:'Subscription gateway credentials unavailable',gateway_configured:false,sales_switch:false});
});

test('failed outcome persistence cannot report a healthy reconciliation',async()=>{
 for(const observe of [async()=>({error:{code:'fixture'}}),async()=>{throw Error('fixture');},async()=>undefined]){
  const w=await worker({observe});
  const response=await w(signed());
  assert.equal(response.status,503);
  assert.doesNotMatch(JSON.stringify(await response.json()),/fixture/);
 }
});
