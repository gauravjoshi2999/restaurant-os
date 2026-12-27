const {test}=require('node:test');
const assert=require('node:assert/strict');
const endpoint='https://api.cashfree.com/pg/orders';
const attempt='11111111-2222-4333-8444-555555555555';
const orderId='bite_sub_'+attempt.replaceAll('-','');
const expiry='2026-11-29T17:20:00.000Z';
const owner='11111111-2222-4333-8444-666666666666';
const quote={attempt_id:attempt,owner_id:owner,amount_paise:149900,currency:'INR',status:'pending',expires_at:expiry};
const contact={customer_id:'bite_owner_'+owner.replaceAll('-',''),customer_phone:'9876543210'};
const order={order_id:orderId,cf_order_id:'741',customer_details:{customer_id:contact.customer_id},order_amount:1499,order_currency:'INR',order_status:'ACTIVE',order_expiry_time:expiry,payment_session_id:'fixture'};
const paid={order_id:orderId,order_amount:1499,is_captured:true,payment_amount:1499,payment_currency:'INR',payment_status:'SUCCESS',cf_payment_id:'123456'};
const settings={BITE_SUBSCRIPTION_LIVE_SALES_ENABLED:'true',BITE_SUBSCRIPTION_CASHFREE_LIVE_APP_ID:'fixture-id',BITE_SUBSCRIPTION_CASHFREE_LIVE_SECRET_KEY:'fixture-secret'};
async function adapter(fetchProvider,env=settings) {
 const {createPaidCashfreeAdapter}=await import('../supabase/functions/_shared/paid-subscription-cashfree.mjs');
 return createPaidCashfreeAdapter({env:key=>env[key],fetchProvider,now:()=>Date.parse('2026-11-29T17:00:00Z')});
}
test('paid sales default off and never fall back to customer or sandbox credentials',async()=>{
 const fail=()=>assert.fail('Provider called');
 for(const env of [{},{...settings,BITE_SUBSCRIPTION_LIVE_SALES_ENABLED:'false'},
 {BITE_SUBSCRIPTION_LIVE_SALES_ENABLED:'true',CASHFREE_APP_ID:'customer',CASHFREE_SECRET_KEY:'secret'}]){
  const a=await adapter(fail,env);
  await assert.rejects(a.createSession(quote,contact));
 }
});
test('frozen amount, distinct order ID and stable idempotency survive retry',async()=>{
 const calls=[];
 const a=await adapter(async(url,options)=>{
  assert.equal(url,endpoint);
  assert.equal(options.headers['x-idempotency-key'],attempt);
  assert.equal(options.redirect,'error');
  calls.push(JSON.parse(options.body));
  return Response.json(order);
 });
 for(let i=0;i<2;i++)assert.equal((await a.createSession(quote,contact)).status,'ready');
 assert.deepEqual(calls[0],calls[1]);
 assert.equal(calls[0].order_amount,1499);
 assert.equal(calls[0].order_id,orderId);
});
test('expired, already paid, invalid contact and malformed provider sessions cannot create new payable sessions',async()=>{
 const a=await adapter(()=>assert.fail('Provider called'));
 assert.equal((await a.createSession({...quote,status:'paid'},contact)).status,'check_payment');
 assert.equal((await a.createSession({...quote,expires_at:'2026-11-29T17:01:00Z'},contact)).status,'check_payment');
 await assert.rejects(a.createSession(quote,{customer_id:'bite_owner_'+owner.replaceAll('-',''),customer_phone:'000'}));
 for(const bad of [{customer_details:{customer_id:'unrelated'}},{order_amount:1},{order_amount:null},{order_id:'bite_st_wrong'},{payment_session_id:''},{order_expiry_time:'2026-11-29T17:30:00Z'}]){
  const b=await adapter(async()=>Response.json({...order,...bad}));
  await assert.rejects(b.createSession(quote,contact));
 }
});
test('provider conflict reloads only the same order',async()=>{
 const urls=[];
 const a=await adapter(async url=>{
  urls.push(url);return urls.length===1?new Response(null,{status:409}):Response.json(order);
 });
 assert.equal((await a.createSession(quote,contact)).status,'ready');
 assert.deepEqual(urls,[endpoint,endpoint+'/'+orderId]);
});
test('paused sales still verify an existing matching provider payment',async()=>{
 const a=await adapter(async url=>Response.json(url.endsWith('/payments')?[paid]:{...order,order_status:'PAID'}),
 {...settings,BITE_SUBSCRIPTION_LIVE_SALES_ENABLED:'false'});
 assert.deepEqual(await a.verify(quote),{status:'verified',provider_payment_id:'123456',amount_paise:149900,currency:'INR'});
});
test('ambiguous, incorrect or unresolved payment evidence never verifies',async()=>{
 for(const payments of [[],[{...paid,payment_amount:1}],[{...paid,payment_currency:'USD'}],
 [paid,{...paid,cf_payment_id:'2'}],[paid,{...paid,payment_status:'PENDING'}],
 [{...paid,cf_payment_id:Number.MAX_SAFE_INTEGER+1}]]){
  const a=await adapter(async url=>Response.json(url.endsWith('/payments')?payments:{...order,order_status:'PAID'}));
  assert.equal((await a.verify(quote)).status,'awaiting_review');
 }
 const a=await adapter(async url=>Response.json(url.endsWith('/payments')?[{...paid,order_id:'wrong'}]:{...order,order_status:'PAID'}));
 await assert.rejects(a.verify(quote));
});
test('expired provider order closes only without unresolved payments; transport failures never close',async()=>{
 for(const [payments,expected] of [[[],'closed_unpaid'],[[{...paid,payment_status:'FAILED',is_captured:false}],'closed_unpaid'],[[{...paid,payment_status:'PENDING'}],'awaiting_review'],[[paid],'awaiting_review']]){
  const a=await adapter(async url=>Response.json(url.endsWith('/payments')?payments:{...order,order_status:'EXPIRED'}));
  assert.equal((await a.verify(quote)).status,expected);
 }
 const a=await adapter(async()=>new Response(null,{status:503}));
 await assert.rejects(a.verify(quote));
});
