'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const raw=fs.readFileSync('supabase/functions/bite-live-verify-checkout/index.ts','utf8').replace(/^import .*;\s*$/gm,'');
const script=stripTypeScriptTypes(raw,{mode:'strip'});
const id='4f6d750d-740d-4abc-a3de-8c705971205f',ref='bite_live_'+id.replaceAll('-','');
async function run({providerStatus='EXPIRED',race=null,initial='awaiting_payment',readError=false,wrongOwner=false,wrongAmount=false,finalizeError=false,unstarted=false}={}){
 let handle,reads=0,providerReads=0,finalizes=0,updates=0;
 const row={id,customer_id:wrongOwner?'other':'fixture-user',status:initial,provider_order_id:unstarted?null:ref,provider_attempted_at:unstarted?null:'2026-12-02T00:00:00Z',activated_order_id:initial==='activated'?'existing-order':null,amount:150,currency:'INR'};
 function builder(){let patch=null,filters={};const q={select(){return q;},eq(k,v){filters[k]=v;return q;},update(v){patch=v;return q;},async maybeSingle(){return execute();},then(resolve,reject){return execute().then(resolve,reject);}};
 async function execute(){if(!patch){reads++;if(readError&&reads>1)return{data:null,error:{message:'read failed'}};}if(Object.entries(filters).some(([k,v])=>row[k]!==v))return{data:null,error:null};if(patch){updates++;Object.assign(row,patch);}return{data:{...row},error:null};}return q;}
 const client={auth:{getUser:async()=>({data:{user:{id:'fixture-user'}},error:null})},from:()=>builder(),rpc:async(name,args)=>{assert.equal(name,'bite_finalize_verified_live_checkout');assert.equal(args.p_intent_id,id);finalizes++;if(finalizeError||!['payment_verified','activated'].includes(row.status))return{data:null,error:{message:'not verified'}};row.status='activated';row.activated_order_id||='new-order';return{data:row.activated_order_id,error:null};}};
 const ctx={Deno:{env:{get:k=>k==='SUPABASE_URL'?'https://example.invalid':'synthetic-fixture'},serve:fn=>handle=fn},createClient:()=>client,Response,Request,AbortSignal,Date,JSON,Number,String,Math,fetch:async(url,opts)=>{assert.equal(url,'https://api.cashfree.com/pg/orders/'+ref);assert.ok(!opts.method||opts.method==='GET');providerReads++;if(race){row.status=race;row.activated_order_id=race==='activated'?'existing-order':null;}return Response.json({order_id:ref,order_currency:'INR',order_amount:wrongAmount?149:150,order_status:providerStatus});}};
 vm.createContext(ctx);vm.runInContext(script,ctx);const result=await handle(new Request('https://example.invalid/verify',{method:'POST',headers:{authorization:'Bearer synthetic-fixture','content-type':'application/json'},body:JSON.stringify({intent_id:id})}));return{http:result.status,body:await result.json(),row,reads,providerReads,finalizes,updates};
}
test('stale expiry cannot hide an already activated order',async()=>{const r=await run({race:'activated'});assert.equal(r.body.status,'activated');assert.equal(r.body.order_id,'existing-order');assert.equal(r.updates,0);assert.equal(r.finalizes,0);});
test('stale expiry cannot hide a concurrent verified payment',async()=>{const r=await run({race:'payment_verified'});assert.equal(r.body.status,'activated');assert.equal(r.finalizes,1);assert.equal(r.updates,0);});
test('provider PAID plus concurrent expiry remains unresolved, never a retry-payment signal',async()=>{const r=await run({providerStatus:'PAID',race:'expired'});assert.equal(r.http,503);assert.equal(r.body.status,'payment_check_required');assert.equal(r.body.verified,true);assert.equal(r.finalizes,0);assert.equal(r.updates,0);});
test('lost race plus database reread failure does not tell the customer to pay again',async()=>{const r=await run({race:'activated',readError:true});assert.equal(r.http,503);assert.notEqual(r.body.status,'expired');});
test('confirmed expiry after compare-and-set still expires normally',async()=>{const r=await run();assert.equal(r.http,200);assert.equal(r.body.status,'expired');assert.equal(r.row.status,'expired');assert.equal(r.updates,1);});
test('normal verified payment finalizes one canonical order',async()=>{const r=await run({providerStatus:'PAID'});assert.equal(r.body.status,'activated');assert.equal(r.finalizes,1);assert.equal(r.updates,1);});
test('concurrent verified PAID path resumes canonical finalizer',async()=>{const r=await run({providerStatus:'PAID',race:'payment_verified'});assert.equal(r.body.status,'activated');assert.equal(r.finalizes,1);assert.equal(r.updates,0);});
test('other customer and wrong amount never mutate or finalize',async()=>{for(const opts of [{wrongOwner:true},{wrongAmount:true,providerStatus:'PAID'}]){const r=await run(opts);assert.ok([404,409].includes(r.http));assert.equal(r.updates,0);assert.equal(r.finalizes,0);}});
test('expired provider-attempted checkout is rechecked before clearing pending',async()=>{const r=await run({initial:'expired',providerStatus:'PAID'});assert.equal(r.http,503);assert.equal(r.body.status,'payment_check_required');assert.equal(r.body.verified,true);assert.equal(r.providerReads,1);assert.equal(r.updates,0);assert.equal(r.finalizes,0);});
test('expired provider-attempted checkout with ACTIVE provider remains unresolved',async()=>{const r=await run({initial:'expired',providerStatus:'ACTIVE'});assert.equal(r.http,503);assert.equal(r.body.status,'payment_check_required');assert.equal(r.providerReads,1);});
test('expired provider-attempted checkout with confirmed terminal state is safe to report expired',async()=>{const r=await run({initial:'expired',providerStatus:'TERMINATED'});assert.equal(r.http,200);assert.equal(r.body.status,'expired');assert.equal(r.providerReads,1);assert.equal(r.updates,0);});
test('expired unstarted checkout does not require provider call',async()=>{const r=await run({initial:'expired',unstarted:true});assert.equal(r.http,200);assert.equal(r.body.status,'expired');assert.equal(r.providerReads,0);});
