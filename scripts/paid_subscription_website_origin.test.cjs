'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const legacy='https://gauravjoshi2999.github.io', pages='https://biteos.pages.dev';
const property='10000000-0000-4000-8000-000000000001',actor='10000000-0000-4000-8000-000000000002',attempt='10000000-0000-4000-8000-000000000003',reqId='10000000-0000-4000-8000-000000000004';
function request(origin,method='POST',action='checkout',authenticated=true){
 const headers={...(origin===undefined?{}:{origin}),...(authenticated?{authorization:'Bearer fixture'}:{})};
 return new Request('https://fixture.invalid/',{method,headers,...(method==='POST'?{body:JSON.stringify({action,property_id:property,attempt_id:attempt,request_id:reqId,catalog_version:1,offer_code:'starter_year'})}:{})});
}
async function fixture(changes={},denied=false){
 const config={BITE_VERIFIED_PAGES_ORIGIN:pages,BITE_SUBSCRIPTION_LIVE_SALES_ENABLED:'true',BITE_SUBSCRIPTION_CASHFREE_LIVE_APP_ID:'fixture-id',BITE_SUBSCRIPTION_CASHFREE_LIVE_SECRET_KEY:'fixture-key',...changes};
 const counts={auth:0,quote:0,provider:0,status:0,verify:0};
 const env=k=>config[k],authenticate=async()=>{counts.auth++;return actor;};
 const {createPaidCheckoutHandler}=await import('../supabase/functions/bite-paid-subscription-checkout/handler.mjs');
 const {createPaidVerificationHandler}=await import('../supabase/functions/bite-paid-subscription-verify/handler.mjs');
 const checkout=createPaidCheckoutHandler({env,authenticate,prepare:async args=>{counts.quote++;assert.equal(args.p_actor,actor);assert.equal(args.p_property,property);return denied?{error:{code:'42501'}}:{data:{attempt_id:attempt,amount_paise:149900,currency:'INR',status:'pending',billing_contact:{}}};},adapter:{createSession:async()=>{counts.provider++;return {status:'ready',attempt_id:attempt,amount_paise:149900,currency:'INR',order_id:'fixture',payment_session_id:'fixture',expires_at:'2026-12-30T00:00:00Z'};}}});
 const verify=createPaidVerificationHandler({env,authenticate,subscriptionStatus:async args=>{counts.status++;assert.equal(args.p_actor,actor);assert.equal(args.p_property,property);return denied?{error:{code:'42501'}}:{data:{status:'not_subscribed',available_offer_codes:['starter_year']}};},loadAttempt:async()=>{counts.verify++;return {data:{attempt_id:attempt,amount_paise:149900,currency:'INR',status:'paid',receipt:{attempt_id:attempt}}};},adapter:{verify:async()=>assert.fail('Existing verified receipt must not call provider')},record:async()=>assert.fail('Unexpected financial write'),close:async()=>assert.fail('Unexpected close')});
 return {checkout,verify,counts};
}
function cors(response,origin){assert.equal(response.headers.get('access-control-allow-origin'),origin);assert.match(response.headers.get('vary'),/origin/i);assert.equal(response.headers.get('cache-control'),'no-store');}
test('both endpoints accept exact configured and legacy preflight; reject other domains before auth',async()=>{
 const f=await fixture();
 for(const h of [f.checkout,f.verify]){
  for(const origin of [legacy,pages,undefined]){const r=await h(request(origin,'OPTIONS'));assert.equal(r.status,204);cors(r,origin??legacy);}
  for(const origin of ['https://preview.biteos.pages.dev','https://other.pages.dev','https://biteos.pages.dev.evil.invalid','null','http://biteos.pages.dev','https://bite-h01-qa.pages.dev']){
   for(const method of ['OPTIONS','POST']){const r=await h(request(origin,method));assert.equal(r.status,403);assert.equal(r.headers.get('access-control-allow-origin'),null);}
  }
 }
 assert.deepEqual(f.counts,{auth:0,quote:0,provider:0,status:0,verify:0});
});
test('unset or malformed verified origin fails closed without breaking legacy',async()=>{
 for(const value of [undefined,'https://biteos.pages.dev/path','http://biteos.pages.dev','https://bite-h01-qa.pages.dev']){
  const f=await fixture({BITE_VERIFIED_PAGES_ORIGIN:value});for(const h of [f.checkout,f.verify]){
   assert.equal((await h(request(pages,'OPTIONS'))).status,403);
   assert.equal((await h(request(legacy,'OPTIONS'))).status,204);
  }
 }
});
test('new website only permits status and existing receipt verification by default, not new payment sessions',async()=>{
 const f=await fixture();
 const a=await f.checkout(request(pages));assert.equal(a.status,503);cors(a,pages);
 const b=await f.verify(request(pages,'POST','status'));assert.equal(b.status,200);cors(b,pages);const state=await b.json();assert.equal(state.sales_available,false);assert.deepEqual(state.subscription.available_offer_codes,[]);
 const c=await f.verify(request(pages,'POST','verify'));assert.equal(c.status,200);assert.equal((await c.json()).status,'verified');
 assert.equal(f.counts.quote,0);assert.equal(f.counts.provider,0);
});
test('existing legacy sessions and no-Origin callers retain existing sales and status contract',async()=>{
 const f=await fixture();
 for(const o of [legacy,undefined]){
  const c=await f.checkout(request(o));assert.equal(c.status,200);cors(c,legacy);
  const s=await f.verify(request(o,'POST','status'));assert.equal((await s.json()).sales_available,true);cors(s,legacy);
 }
 assert.equal(f.counts.quote,2);assert.equal(f.counts.provider,2);
});
test('explicit new host opt-in still requires original switch and both dedicated credentials',async()=>{
 for(const changes of [{BITE_SUBSCRIPTION_LIVE_SALES_ENABLED:'false'},{BITE_SUBSCRIPTION_CASHFREE_LIVE_APP_ID:undefined},{BITE_SUBSCRIPTION_CASHFREE_LIVE_SECRET_KEY:undefined}]){
  const f=await fixture({BITE_SUBSCRIPTION_PAGES_SALES_ENABLED:'true',...changes});assert.equal((await f.checkout(request(pages))).status,503);assert.equal((await (await f.verify(request(pages,'POST','status'))).json()).sales_available,false);assert.equal(f.counts.quote,0);assert.equal(f.counts.provider,0);
 }
 const f=await fixture({BITE_SUBSCRIPTION_PAGES_SALES_ENABLED:'true'});const r=await f.checkout(request(pages));assert.equal(r.status,200);cors(r,pages);assert.equal((await (await f.verify(request(pages,'POST','status'))).json()).sales_available,true);assert.equal(f.counts.provider,1);
});
test('new website opt-in does not bypass authentication or property-scoped ownership',async()=>{
 const f=await fixture({BITE_SUBSCRIPTION_PAGES_SALES_ENABLED:'true'},true);
 assert.equal((await f.checkout(request(pages,'POST','checkout',false))).status,401);assert.equal((await f.verify(request(pages,'POST','status',false))).status,401);assert.equal(f.counts.auth,0);
 assert.equal((await f.checkout(request(pages))).status,403);
 assert.equal((await f.verify(request(pages,'POST','status'))).status,403);
 assert.equal(f.counts.provider,0);
});
