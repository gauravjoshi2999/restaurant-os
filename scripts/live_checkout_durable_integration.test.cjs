'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const id='10000000-0000-4000-8000-000000000001',ref='bite_live_'+id.replaceAll('-','');
const intent={id,customer_id:'fixture',provider_attempted_at:'2026-12-01T00:00:00Z',provider_order_id:ref,amount:100,currency:'INR',status:'expired'};
const order={order_id:ref,order_currency:'INR',order_amount:100,order_status:'EXPIRED'};
const attempt=(patch={})=>({cf_payment_id:'123456789',order_id:ref,payment_currency:'INR',order_amount:100,payment_status:'FAILED',...patch});
async function setup({attempts=[],latest=order,paymentHttp=200,claim={status:'claimed',claimed_at:'2026-12-03T00:00:00Z'},rpcError=false}={}){
 const m=await import('../supabase/functions/_shared/live-checkout-durable.mjs');
 const calls=[],rpcs=[];
 const db={rpc:async(name,args)=>{rpcs.push({name,args});return rpcError?{error:{message:'failure'}}:{data:name.includes('claim')?claim:name.includes('paid_conflict')?true:{status:'expired',verified_unpaid:true}};}};
 const providerFetch=async(url,opts)=>{calls.push(url);assert.equal(opts.method,undefined);return url.endsWith('/payments')?Response.json(attempts,{status:paymentHttp}):Response.json(latest);};
 return {m,calls,rpcs,db,run:()=>m.reconcileDurableUnpaid({db,intent,order,headers:{},providerFetch})};
}
test('durable terminal proof requires payment list and fresh matching order',async()=>{const x=await setup({attempts:[attempt()]});assert.equal((await x.run()).verified_unpaid,true);assert.equal(x.calls.length,2);assert.equal(x.rpcs[0].name,'bite_record_live_checkout_unpaid_v1');assert.deepEqual(x.rpcs[0].args.p_payment_states,['FAILED']);assert.equal(x.rpcs[0].args.p_expected_attempt,intent.provider_attempted_at);});
test('pending, success, foreign, malformed and unavailable attempts never release',async()=>{for(const opts of [{attempts:[attempt({payment_status:'PENDING'})]},{attempts:[attempt({payment_status:'SUCCESS'})]},{attempts:[attempt({order_id:'other'})]},{attempts:{}},{attempts:[null]},{paymentHttp:404}]){const x=await setup(opts);assert.equal((await x.run()).status,'payment_check_required');assert.equal(x.rpcs.length,0);}});
test('late paid observation writes conflict, never unpaid evidence',async()=>{const x=await setup({latest:{...order,order_status:'PAID'}});assert.equal((await x.run()).status,'payment_check_required');assert.equal(x.rpcs.length,1);assert.match(x.rpcs[0].name,/paid_conflict/);});
test('wrong order amount or stale active result never records proof',async()=>{for(const latest of [{...order,order_amount:99},{...order,order_status:'ACTIVE'}]){const x=await setup({latest});assert.equal((await x.run()).status,'payment_check_required');assert.equal(x.rpcs.length,0);}});
test('RPC failure is never an unpaid result',async()=>{const x=await setup({rpcError:true});assert.equal((await x.run()).status,'payment_check_required');assert.equal(x.rpcs.length,1);});
test('durable claim forwards exact observed scope and returns the authoritative claim',async()=>{const x=await setup();assert.equal((await x.m.claimDurableCheckout(x.db,intent)).status,'claimed');assert.equal(x.rpcs[0].args.p_customer,intent.customer_id);assert.equal(x.rpcs[0].args.p_expected_reference,ref);});
test('durable claim failure cannot fall back to a direct provider attempt',async()=>{const x=await setup({rpcError:true});assert.equal((await x.m.claimDurableCheckout(x.db,intent)).status,'payment_check_required');});
test('expired PAID reconciliation does not create a second order or unpaid proof',async()=>{const x=await setup();const result=await x.m.reconcileDurablePaid({db:x.db,intent,order:{...order,order_status:'PAID'}});assert.equal(result.status,'payment_check_required');assert.equal(x.rpcs.length,1);assert.match(x.rpcs[0].name,/paid_conflict/);});

test('P139 strict positive paise rejects malformed provider amount before recording paid or unpaid proof',async()=>{
 const x=await setup();
 for(const amount of [[100],{value:100},'1e2',' 100 ','100.000',100.0001,null,true,NaN,Infinity]){
  assert.equal(x.m.matchingProviderOrder(intent,{...order,order_amount:amount}),false);
  assert.equal((await x.m.reconcileDurablePaid({db:x.db,intent,order:{...order,order_amount:amount,order_status:'PAID'}})).status,'payment_check_required');
 }
 assert.equal(x.rpcs.length,0);assert.equal(x.calls.length,0);
 assert.equal(x.m.matchingProviderOrder(intent,{...order,order_amount:'100.00'}),true);
 assert.equal(x.m.matchingProviderOrder({...intent,amount:true},{...order,order_amount:1}),false);
 assert.equal(x.m.matchingProviderOrder({...intent,amount:0},{...order,order_amount:0}),false);
 for(const amount of [[100],'1e2',100.0001]){const y=await setup({latest:{...order,order_amount:amount}});assert.equal((await y.run()).status,'payment_check_required');assert.equal(y.rpcs.length,0);}
});

test('P139 incomplete, contradictory or duplicate payment entities cannot release a provider attempt',async()=>{
 const bad=[{order_id:ref,payment_status:'FAILED'},attempt({cf_payment_id:null}),attempt({cf_payment_id:0}),attempt({cf_payment_id:1e20}),attempt({payment_currency:'USD'}),attempt({payment_currency:null}),attempt({order_amount:'1e2'}),attempt({order_amount:99}),attempt({order_amount:null})];
 for(const a of bad){const x=await setup({attempts:[a]});assert.equal((await x.run()).status,'payment_check_required');assert.equal(x.rpcs.length,0);}
 const x=await setup({attempts:[attempt({cf_payment_id:123}),attempt({cf_payment_id:'123',payment_status:'USER_DROPPED'})]});assert.equal((await x.run()).status,'payment_check_required');assert.equal(x.rpcs.length,0);
});
test('P139 distinct complete attempts support terminal proof, including explicit empty list',async()=>{
 for(const attempts of [[],[attempt({cf_payment_id:123}),attempt({cf_payment_id:'124',payment_status:'USER_DROPPED',payment_amount:99.9})]]){
  const x=await setup({attempts});assert.equal((await x.run()).verified_unpaid,true);assert.deepEqual(x.rpcs[0].args.p_payment_states,attempts.map(a=>a.payment_status));
 }
});
