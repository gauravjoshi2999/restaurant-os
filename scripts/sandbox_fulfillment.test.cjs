'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const source=stripTypeScriptTypes(fs.readFileSync('supabase/functions/cashfree-sandbox-verify-draft/index.ts','utf8').replace(/^import .*;\n/gm,''),{mode:'strip'});
const draftId='11111111-1111-4111-8111-111111111111',cfId='bite_draft_'+draftId.replaceAll('-','');
async function attempt({paymentStatus='unpaid',fulfillment='Awaiting Payment',provider='PAID',providerFields={},otherUser=false,writeError=false,zeroRows=false,concurrent=null,networkError=false,readError=false,draftAmount=150}={}){
 const draft={id:draftId,customer_id:otherUser?'different-user':'test-user',payable_amount:draftAmount,payment_status:paymentStatus,fulfillment_status:fulfillment};
 const calls=[],requests=[];let handler;
 const query=()=>{let payload=null,filters=[];const qb={
  select(){return qb},eq(k,v){filters.push([k,v]);return qb},update(x){payload=x;return qb},
  async maybeSingle(){
   if(payload){calls.push({payload,filters});if(writeError)return{data:null,error:{message:'write failed'}};if(concurrent)Object.assign(draft,concurrent);if(zeroRows||!filters.every(([k,v])=>draft[k]===v))return{data:null,error:null};Object.assign(draft,payload);}
   else if(readError)return{data:null,error:{message:'read failed'}};
   return{data:filters.every(([k,v])=>draft[k]===v)?{...draft}:null,error:null};
  }
 };return qb;};
 const createClient=(_url,key)=>key==='anon'?{auth:{getUser:async()=>({data:{user:{id:'test-user'}}})}}:{from(name){assert.equal(name,'bite_sandbox_order_drafts');return query();}};
 const Deno={env:{get:k=>({SUPABASE_URL:'url',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service',CASHFREE_TEST_APP_ID:'app',CASHFREE_TEST_SECRET_KEY:'secret'})[k]},serve:x=>{handler=x}};
 const fetch=async(url,opts)=>{requests.push({url,opts});if(networkError)throw Error('synthetic timeout');return{status:provider==='NOT_CREATED'?404:200,ok:true,json:async()=>({order_id:cfId,order_currency:'INR',order_amount:150,order_status:provider,...providerFields})};};
 vm.runInNewContext(source,{Deno,createClient,fetch,Request,Response,AbortSignal,JSON,Math,Number,String,Date,console});
 const response=await handler(new Request('https://example.invalid',{method:'POST',headers:{authorization:'Bearer test-token'},body:JSON.stringify({draft_id:draftId})}));
 return{http:response.status,data:await response.json(),draft,calls,requests,cache:response.headers.get('cache-control')};
}
test('Cashfree PAID records fresh or stranded sandbox draft and owner queue atomically',async()=>{
 for(const paymentStatus of ['unpaid','pending','failed','sandbox_paid']){const x=await attempt({paymentStatus});assert.equal(x.http,200);assert.equal(x.data.verified,true);assert.equal(x.cache,'no-store');assert.equal(x.draft.payment_status,'sandbox_paid');assert.equal(x.draft.fulfillment_status,'Received');assert.equal(x.calls.length,1);assert.deepEqual(JSON.parse(JSON.stringify(x.calls[0].payload)),{payment_status:'sandbox_paid',fulfillment_status:'Received'});assert.ok(x.calls[0].filters.some(([k,v])=>k==='customer_id'&&v==='test-user'));assert.equal(x.requests[0].url,'https://sandbox.cashfree.com/pg/orders/'+cfId);}
});
test('verification never rewinds an already-processed sandbox order',async()=>{
 for(const fulfillment of ['Received','Accepted','Rejected','Ready','Completed']){const x=await attempt({paymentStatus:'sandbox_paid',fulfillment});assert.equal(x.data.verified,true);assert.equal(x.draft.fulfillment_status,fulfillment);assert.equal(x.calls.length,0);}
 const race=await attempt({concurrent:{payment_status:'sandbox_paid',fulfillment_status:'Completed'}});assert.equal(race.data.verified,true);assert.equal(race.draft.fulfillment_status,'Completed');
});
test('unpaid Cashfree cannot become received or paid',async()=>{
 for(const provider of ['ACTIVE','EXPIRED','NOT_CREATED']){const x=await attempt({provider});assert.equal(x.data.verified,false);assert.equal(x.draft.payment_status,'unpaid');assert.equal(x.draft.fulfillment_status,'Awaiting Payment');assert.equal(x.calls.length,0);}
});
test('another customer cannot confirm someone else sandbox draft',async()=>{const x=await attempt({otherUser:true});assert.equal(x.http,404);assert.equal(x.calls.length,0);assert.equal(x.requests.length,0);});
test('sandbox verifier rejects malformed non-finite, mismatched or fractional-paise amounts before any write',async()=>{
 for(const order_amount of [undefined,null,true,'NaN','Infinity',Infinity,{},[],150.0001,149.99,'150.000',' 150 ']){const x=await attempt({providerFields:{order_amount}});assert.equal(x.http,409,String(order_amount));assert.notEqual(x.data.verified,true);assert.equal(x.calls.length,0);assert.equal(x.draft.payment_status,'unpaid');}
 for(const providerFields of [{order_id:'different'},{order_currency:'USD'}]){const x=await attempt({providerFields});assert.equal(x.http,409);assert.equal(x.calls.length,0);}
 const ok=await attempt({providerFields:{order_amount:'150.00'}});assert.equal(ok.data.verified,true);
});
test('sandbox verifier withholds verified status on write failure, zero-row race or inconsistent current state',async()=>{
 for(const opts of [{writeError:true},{zeroRows:true},{concurrent:{payable_amount:151}},{concurrent:{customer_id:'other'}},{concurrent:{fulfillment_status:'Completed'}},{readError:true}]){const x=await attempt(opts);assert.equal(x.http,503);assert.notEqual(x.data.verified,true);}
 const invalid=await attempt({fulfillment:'Completed'});assert.equal(invalid.http,409);assert.equal(invalid.calls.length,0);
 const timeout=await attempt({networkError:true});assert.equal(timeout.http,502);assert.equal(timeout.calls.length,0);
});
