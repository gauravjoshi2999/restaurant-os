const {test}=require('node:test');const assert=require('node:assert/strict');
const signed=()=>new Request('https://fixture',{method:'POST',headers:{'x-bite-subscription-ts':'1795970000','x-bite-subscription-signature':'a'.repeat(64)}});
async function probe(overrides={}){
 const {createGatewayProbe}=await import('../supabase/functions/bite-paid-subscription-probe/handler.mjs');
 return createGatewayProbe({authorize:async()=>({data:true}),env:k=>k.endsWith('_APP_ID')?'fixture-id':k.endsWith('_SECRET_KEY')?'fixture-secret':undefined,newId:()=> 'fixture',fetchProvider:async()=>assert.fail('Unexpected gateway call'),...overrides});
}
test('unauthenticated callers cannot query provider',async()=>{const p=await probe({authorize:async()=>({data:false})});assert.equal((await p(signed())).status,401);});
test('probe uses only GET and returns sanitized readiness',async()=>{const p=await probe({fetchProvider:async(url,opts)=>{assert.equal(url,'https://api.cashfree.com/pg/orders/bite_probe_fixture');assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');return Response.json({code:'order_not_found',message:'not exposed'},{status:404});}});assert.deepEqual(await (await p(signed())).json(),{gateway_configured:true,sales_switch:false,provider_http_status:404,provider_code:'order_not_found',order_not_found:true});});
test('provider auth failure is not accepted',async()=>{const p=await probe({fetchProvider:async()=>Response.json({code:'authentication_failed'},{status:401})});assert.equal((await (await p(signed())).json()).order_not_found,false);});
