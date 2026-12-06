'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const source=stripTypeScriptTypes(fs.readFileSync('supabase/functions/cashfree-sandbox-verify-draft/index.ts','utf8').replace(/^import .*;\n/gm,''),{mode:'strip'});
const draftId='11111111-1111-4111-8111-111111111111',cfId='bite_draft_'+draftId.replaceAll('-','');
async function attempt({paymentStatus='unpaid',fulfillment='Awaiting Payment',provider='PAID',providerFields={},otherUser=false,writeError=false,zeroRows=false,concurrent=null,networkError=false,readError=false,draftAmount=150,refunds=[],payments=[],refundError=false,historyOnly=false,refundedPaise=0,revision=0,afterProvider=null}={}){
 const draft={id:draftId,customer_id:otherUser?'different-user':'test-user',payable_amount:draftAmount,payment_status:paymentStatus,fulfillment_status:fulfillment,sandbox_refunded_paise:refundedPaise,sandbox_refund_revision:revision};
 const calls=[],requests=[];let handler;
 const query=()=>{let payload=null,filters=[];const qb={
  select(){return qb},eq(k,v){filters.push([k,v]);return qb},update(x){payload=x;return qb},
  async maybeSingle(){
   if(payload){calls.push({payload,filters});if(writeError)return{data:null,error:{message:'write failed'}};if(concurrent)Object.assign(draft,concurrent);if(zeroRows||!filters.every(([k,v])=>draft[k]===v))return{data:null,error:null};Object.assign(draft,payload);return {data:{...draft},error:null};}
   else if(readError)return{data:null,error:{message:'read failed'}};
   return{data:filters.every(([k,v])=>draft[k]===v)?{...draft}:null,error:null};
  }
 };return qb;};
 const createClient=(_url,key)=>key==='anon'?{auth:{getUser:async()=>({data:{user:{id:'test-user'}}})}}:{from(name){assert.equal(name,'bite_sandbox_order_drafts');return query();}};
 const Deno={env:{get:k=>({SUPABASE_URL:'url',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service',CASHFREE_TEST_APP_ID:'app',CASHFREE_TEST_SECRET_KEY:'secret'})[k]},serve:x=>{handler=x}};
 const fetch=async(url,opts)=>{requests.push({url,opts});if(networkError)throw Error('synthetic timeout');if(url.endsWith('/refunds'))return{status:refundError?503:200,ok:!refundError,json:async()=>{if(afterProvider)Object.assign(draft,afterProvider);return refunds;}};if(url.endsWith('/payments'))return{status:200,ok:true,json:async()=>payments};return{status:provider==='NOT_CREATED'?404:200,ok:true,json:async()=>({order_id:cfId,order_currency:'INR',order_amount:150,order_status:provider,...providerFields})};};
 vm.runInNewContext(source,{Deno,createClient,fetch,Request,Response,AbortSignal,JSON,Math,Number,String,Date,console});
 const response=await handler(new Request('https://example.invalid',{method:'POST',headers:{authorization:'Bearer test-token'},body:JSON.stringify({draft_id:draftId,history_only:historyOnly})}));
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

const paid={cf_payment_id:'payment1',order_id:cfId,payment_status:'SUCCESS',payment_currency:'INR',payment_amount:150};
const refund=(over={})=>({cf_refund_id:'refund1',refund_id:'merchant1',cf_payment_id:'payment1',order_id:cfId,refund_currency:'INR',refund_amount:150,refund_status:'SUCCESS',...over});
const history={paymentStatus:'sandbox_paid',fulfillment:'Received',historyOnly:true,payments:[paid]};
test('P139 full sandbox refund readback is GET-only and preserves original fulfillment',async()=>{
 const x=await attempt({...history,refunds:[refund()]});
 assert.equal(x.http,200);assert.equal(x.data.status,'SANDBOX_REFUNDED');assert.equal(x.data.verified,false);assert.equal(x.data.refunded_paise,15000);assert.equal(x.draft.fulfillment_status,'Received');assert.equal(x.calls.length,1);
 assert.equal(x.draft.sandbox_refund_revision,1);assert.equal(x.requests.length,3);
 assert.ok(x.requests.every(r=>r.url.startsWith('https://sandbox.cashfree.com/pg/orders/')&&r.opts.method==='GET'&&r.opts.redirect==='error'));
 const retry=await attempt({...history,paymentStatus:'sandbox_refunded',refundedPaise:15000,revision:1});
 assert.equal(retry.data.status,'SANDBOX_REFUNDED');assert.equal(retry.calls.length,0);assert.equal(retry.requests.length,0);
});
test('P139 partial and pending refunds hold fulfillment; cancelled pending never silently reopens',async()=>{
 const a=await attempt({...history,refunds:[refund({refund_amount:50})]});assert.equal(a.data.status,'SANDBOX_PARTIALLY_REFUNDED');assert.equal(a.data.refunded_paise,5000);
 const b=await attempt({...history,refunds:[refund({refund_status:'PENDING'})]});assert.equal(b.data.status,'SANDBOX_REFUND_PENDING');assert.equal(b.data.refunded_paise,0);
 const c=await attempt({...history,paymentStatus:'sandbox_refund_pending',revision:1,refunds:[refund({refund_status:'CANCELLED'})]});assert.equal(c.data.status,'SANDBOX_REFUND_REVIEW');
 const d=await attempt({...history,paymentStatus:'sandbox_partially_refunded',refundedPaise:5000,revision:1,refunds:[]});assert.equal(d.http,409);assert.equal(d.calls.length,0);
});
test('P139 invalid, duplicate, excessive or foreign refund proof never writes',async()=>{
 for(const refunds of [[refund({order_id:'foreign'})],[refund({refund_currency:'USD'})],[refund({refund_amount:150.0001})],[refund({cf_payment_id:'unknown'})],[refund(),refund()],[refund({refund_amount:80}),refund({cf_refund_id:'refund2',refund_id:'merchant2',refund_amount:80})],[refund({refund_status:'UNKNOWN'})]]){
  const x=await attempt({...history,refunds});assert.equal(x.http,502);assert.equal(x.calls.length,0);
 }
 const x=await attempt({...history,refunds:[refund()],payments:[paid,{...paid,cf_payment_id:'payment2'}]});assert.equal(x.http,502);assert.equal(x.calls.length,0);
 const y=await attempt({...history,refundError:true});assert.equal(y.http,502);assert.equal(y.calls.length,0);
});
test('P139 other failed payment automatic refund is not counted against confirmed sale',async()=>{
 const x=await attempt({...history,refunds:[refund({cf_payment_id:'failed1'})],payments:[paid,{...paid,cf_payment_id:'failed1',payment_status:'FAILED'}]});
 assert.equal(x.data.status,'SANDBOX_PAID');assert.equal(x.calls.length,0);
});
test('P139 history only cannot activate unpaid draft and refund CAS rejects stale or foreign state',async()=>{
 const unpaid=await attempt({historyOnly:true});assert.equal(unpaid.http,409);assert.equal(unpaid.requests.length,0);
 for(const concurrent of [{sandbox_refund_revision:2},{customer_id:'other'},{payable_amount:151},{payment_status:'sandbox_refunded'}]){
  const x=await attempt({...history,refunds:[refund()],concurrent});assert.equal(x.http,409);assert.notEqual(x.data.status,'SANDBOX_REFUNDED');
 }
 const x=await attempt({...history,refunds:[refund()],writeError:true});assert.equal(x.http,503);
});

test('P139 stale empty refund response cannot report a concurrently refunded draft as paid',async()=>{
 const changed={payment_status:'sandbox_refunded',sandbox_refunded_paise:15000,sandbox_refund_revision:1};
 for(const historyOnly of [true,false]){
  const x=await attempt({...history,historyOnly,afterProvider:changed});assert.equal(x.http,409);assert.notEqual(x.data.verified,true);assert.equal(x.calls.length,0);
 }
 const held=await attempt({...history,paymentStatus:'sandbox_refund_pending',revision:1,refunds:[refund({refund_status:'PENDING'})],afterProvider:{...changed,sandbox_refund_revision:2}});
 assert.equal(held.http,409);assert.equal(held.calls.length,0);
});
