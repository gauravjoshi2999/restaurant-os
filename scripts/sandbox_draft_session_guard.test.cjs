'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const source=stripTypeScriptTypes(fs.readFileSync('supabase/functions/cashfree-sandbox-draft-checkout/index.ts','utf8').replace(/^import .*;\n/gm,''),{mode:'strip'});
const id='11111111-1111-4111-8111-111111111111',cfId='bite_draft_'+id.replaceAll('-','');
async function run({status='unpaid',foreign=false,auth=true,provider={},providerFailure=false,dbError=false,concurrentPaid=false,inputId=id}={}){
 const draft={id,customer_id:foreign?'another-user':'test-user',payment_status:status,payable_amount:150};
 let handler;const calls=[];const requests=[];
 const createClient=(_url,key)=>key==='anon'?{auth:{getUser:async()=>({data:{user:auth?{id:'test-user'}:null}})}}:{from(name){
  assert.equal(name,'bite_sandbox_order_drafts');
  let payload=null;const predicates=[];const q={select(){return q},eq(k,v){predicates.push([k,[v]]);return q},in(k,v){predicates.push([k,v]);return q},
   update(x){payload=x;return q},async maybeSingle(){
    if(payload){calls.push(payload);if(dbError)return {data:null,error:{message:'synthetic write failure'}};
     if(concurrentPaid)draft.payment_status='sandbox_paid';
     if(!predicates.every(([k,v])=>v.includes(draft[k])))return {data:null,error:null};
     Object.assign(draft,payload);return {data:{id:draft.id,payment_status:draft.payment_status},error:null};}
    return {data:{...draft},error:null};}
  };return q;
 }};
 const Deno={env:{get:k=>({SUPABASE_URL:'url',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service',CASHFREE_TEST_APP_ID:'app',CASHFREE_TEST_SECRET_KEY:'secret'})[k]},serve:x=>handler=x};
 const fetch=async(url,opts)=>{requests.push({url,body:JSON.parse(opts.body),key:opts.headers['x-idempotency-key']});if(providerFailure)throw Error('synthetic network failure');return {ok:true,status:200,json:async()=>({order_id:cfId,order_currency:'INR',order_amount:150,payment_session_id:'synthetic-session',...provider})};};
 vm.runInNewContext(source,{Deno,createClient,fetch,Request,Response,AbortSignal,JSON,Math,Number,String,Date,console});
 const response=await handler(new Request('https://example.invalid',{method:'POST',headers:{authorization:'Bearer test'},body:JSON.stringify({draft_id:inputId})}));
 return {http:response.status,body:await response.json(),draft,calls,requests,cache:response.headers.get('cache-control')};
}
test('sandbox session only after matched durable pending draft and stable idempotency key',async()=>{
 for(const status of ['unpaid','pending','failed']){const x=await run({status});assert.equal(x.http,200);assert.equal(x.body.environment,'sandbox');assert.equal(x.body.order_id,cfId);assert.equal(x.draft.payment_status,'pending');assert.equal(x.cache,'no-store');assert.equal(x.requests[0].url,'https://sandbox.cashfree.com/pg/orders');assert.equal(x.requests[0].key,id);assert.equal(x.requests[0].body.customer_details.customer_phone,'9999999999');}
});
test('provider mismatch, missing session or timeout does not write or return session',async()=>{
 for(const opts of [{provider:{order_id:'wrong'}},{provider:{order_currency:'USD'}},{provider:{order_amount:151}},{provider:{payment_session_id:''}},{providerFailure:true}]){const x=await run(opts);assert.equal(x.http,502);assert.equal(x.calls.length,0);assert.equal(x.body.payment_session_id,undefined);assert.equal(x.draft.payment_status,'unpaid');}
});
test('pending state failure cannot expose provider session; paid race never rewinds status',async()=>{
 const a=await run({dbError:true});assert.equal(a.http,503);assert.equal(a.body.payment_session_id,undefined);
 const b=await run({concurrentPaid:true});assert.equal(b.http,409);assert.equal(b.draft.payment_status,'sandbox_paid');assert.equal(b.body.payment_session_id,undefined);
});
test('foreign, invalid, signed-out and paid drafts never contact provider',async()=>{
 for(const [opts,http] of [[{foreign:true},404],[{inputId:'-'.repeat(36)},400],[{auth:false},401],[{status:'sandbox_paid'},409]]){const x=await run(opts);assert.equal(x.http,http);assert.equal(x.requests.length,0);assert.equal(x.calls.length,0);}
});
