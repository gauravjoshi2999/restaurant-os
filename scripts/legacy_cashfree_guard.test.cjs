const test=require('node:test'),assert=require('node:assert/strict');
const orderId='11111111-1111-4111-8111-111111111111',customer='22222222-2222-4222-8222-222222222222',restaurant='33333333-3333-4333-8333-333333333333',financial='44444444-4444-4444-8444-444444444444',other='55555555-5555-4555-8555-555555555555',ref='bite_'+orderId.replaceAll('-','');
const order={id:orderId,customer_id:customer,restaurant_id:restaurant,amount:123.45,status:'Received',is_demo:false,channel:'Own Platform'};
const fin={id:financial,order_id:orderId,restaurant_id:restaurant,channel:'Own Platform',currency:'INR',customer_payable_amount:'123.45',payment_status:'pending',refund_amount_actual:0,settlement_status:'not_ready',is_demo:false};
const cf={order_id:ref,order_status:'PAID',order_amount:123.45,order_currency:'INR'};
const success={cf_payment_id:'1234567890123456',order_id:ref,payment_currency:'INR',order_amount:123.45,payment_status:'SUCCESS'};
async function fixture(opts={}){
 const {verifyLegacyCashfree}=await import('../supabase/functions/_shared/legacy-cashfree-guard.mjs');
 const calls=[],rpcs=[],reads=[];
 const response=(body,status)=>new Response(JSON.stringify(body),{status:status||200});
 const db={from(table){let scope;reads.push(table);return{select(){return this;},eq(k,v){scope=[k,v];return this;},async maybeSingle(){assert.equal(scope[1],orderId);return{data:table==='orders'?{...order,...opts.order}:{...fin,...opts.fin},error:opts.dbError&&table==='orders'?Error('unavailable'):null};}}},async rpc(name,args){rpcs.push({name,args});return{data:opts.result??'paid',error:opts.rpcError?Error('unavailable'):null};}};
 const providerFetch=async(url,options)=>{assert.equal(options.method,'GET','read-only provider operations');assert.equal(url,'https://api.cashfree.com/pg/orders/'+ref+(calls.length?'/payments':''));calls.push(url);if(calls.length===1){if(opts.throwProvider)throw Error('offline');return response({...cf,...opts.cf},opts.orderHttp);}return response(opts.payments??[success],opts.paymentHttp);};
 const r=await verifyLegacyCashfree({db,orderId,customerId:opts.webhook?null:opts.customer??customer,appId:'synthetic',secret:'synthetic',providerFetch});
 return {r,calls,rpcs,reads};
}
test('verified legacy payment transitions only through scoped service RPC and exactly two provider GETs',async()=>{
 const f=await fixture();assert.equal(f.r.body.verified,true);assert.equal(f.calls.length,2);assert.deepEqual(f.rpcs,[{name:'bite_record_legacy_cashfree_verified_v1',args:{p_order_id:orderId,p_customer_id:customer,p_financial_id:financial,p_provider_reference:ref,p_provider_amount:123.45,p_currency:'INR'}}]);
});
test('signed webhook path uses the stored customer and identical atomic transition; duplicate is idempotent',async()=>{
 const x=await fixture({webhook:true,result:'already_paid'});assert.equal(x.r.body.already_paid,true);assert.equal(x.rpcs[0].args.p_customer_id,customer);
});
test('foreign, demo, offline channel or mismatched tenant does not reach provider',async()=>{
 for(const opts of [{customer:other},{order:{is_demo:true}},{order:{channel:'POS'}},{fin:{restaurant_id:other}},{fin:{is_demo:true}}]){const x=await fixture(opts);assert.equal(x.r.http,404);assert.equal(x.calls.length+x.rpcs.length,0);}
});
test('cancelled, failed, already refunded or inconsistent settlement cannot be overwritten',async()=>{
 for(const opts of [{order:{status:'Cancelled'}},{order:{status:'Rejected'}},{fin:{payment_status:'failed'}},{fin:{payment_status:'refunded'}},{fin:{refund_amount_actual:1}},{fin:{settlement_status:'settled'}},{fin:{currency:'USD'}}]){const x=await fixture(opts);assert.equal(x.r.http,409);assert.equal(x.calls.length+x.rpcs.length,0);}
});
test('malformed amounts, nonmatching provider identity, and unknown currency fail closed',async()=>{
 for(const amount of [null,false,'bad','123.4501',NaN,Infinity,'',123.44]){const x=await fixture({cf:{order_amount:amount}});assert.equal(x.r.http,409);assert.equal(x.rpcs.length,0);}
 for(const opts of [{cf:{order_id:'foreign'}},{cf:{order_currency:'USD'}},{fin:{customer_payable_amount:null}},{order:{amount:'NaN'}}]){const x=await fixture(opts);assert.equal(x.r.http,409);assert.equal(x.rpcs.length,0);}
});
test('missing, ambiguous, duplicate, pending or contradictory provider payment attempts cannot record payment',async()=>{
 for(const payments of [[],{},[success,success],[success,{...success,cf_payment_id:'1234567890123457'}],[{...success,cf_payment_id:null}],[{...success,payment_currency:'USD'}],[{...success,order_amount:0}],[{...success,payment_status:'PENDING'}],[success,{...success,cf_payment_id:'1234567890123457',payment_status:'PENDING'}]]){const x=await fixture({payments});assert.equal(x.r.http,409);assert.equal(x.rpcs.length,0);}
});
test('a prior failed attempt plus one successful identity is valid',async()=>{const x=await fixture({payments:[{...success,cf_payment_id:'1234567890123457',payment_status:'FAILED'},success]});assert.equal(x.r.body.verified,true);assert.equal(x.rpcs.length,1);});
test('404, provider failure, unresolved order and unavailable payment list never record payment',async()=>{
 for(const opts of [{orderHttp:404},{orderHttp:503},{throwProvider:true},{cf:{order_status:'ACTIVE'}},{paymentHttp:503},{dbError:true}]){const x=await fixture(opts);assert.notEqual(x.r.body.verified,true);assert.equal(x.rpcs.length,0);}
});
test('atomic response must affirm actual transition; cancellation/refund/tenant race cannot report success',async()=>{
 for(const opts of [{result:'review_required'},{result:'not_found'},{result:'mismatch'},{rpcError:true}]){const x=await fixture(opts);assert.equal(x.rpcs.length,1);assert.notEqual(x.r.body.verified,true);}
});
