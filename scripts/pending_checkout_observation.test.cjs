'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const helper=import('../supabase/functions/bite-auto-refund/checkout-observation.mjs');
const iid='11111111-1111-4111-8111-111111111111',
 customer='22222222-2222-4222-8222-222222222222',restaurant='33333333-3333-4333-8333-333333333333';
const cfId='bite_live_'+iid.replaceAll('-','');
const old='2026-11-09T03:37:06.520Z',now=Date.parse('2026-11-24T15:30:00Z');
const base={id:iid,customer_id:customer,restaurant_id:restaurant,amount:'174.00',currency:'INR',
 status:'awaiting_payment',provider_order_id:cfId,activated_order_id:null,created_at:old};
function fixture(o={}){
 const rows=o.rows??[{...base,...o.intent}],calls=[],reads=[];
 const db={from(table){
  assert.equal(table,'bite_live_checkout_intents','Observation must never read or mutate refund/financial/config tables');
  const state={table,filters:[],sort:[]};reads.push(state);
  const q={select(v){state.fields=v;return q;},eq(k,v){state.filters.push([k,v]);return q;},
   lt(k,v){state.before=[k,v];return q;},order(k,v){state.sort.push([k,v]);return q;},
   async range(a,b){state.range=[a,b];return {data:rows.slice(a,b+1),error:o.dbError?{}:null};},
   async maybeSingle(){const id=state.filters.find(([k])=>k==='id')?.[1];
    return {data:rows.find(r=>r.id===id)?{...rows.find(r=>r.id===id),...o.fresh}:null,error:null};}
  };
  return q;
 },rpc(){throw Error('Observation cannot call an RPC');}};
 const providerFetch=async(url,options)=>{
  calls.push({url,options});
  assert.equal(options.method,'GET');assert.equal(options.redirect,'error');
  if(o.networkError)throw Error('Provider timeout with private raw payload');
  const id=decodeURIComponent(url.split('/orders/')[1].split('/')[0]);
  const local=rows.find(r=>'bite_live_'+r.id.replaceAll('-','')===id)||base;
  const data=url.endsWith('/payments')?(o.payments??[]):{
   order_id:id,order_amount:local.amount,order_currency:'INR',order_status:'EXPIRED',
   customer_details:{customer_id:local.customer_id,customer_phone:'PRIVATE_PHONE'},
   payment_session_id:'PRIVATE_SESSION',...o.providerOrder};
  return new Response(JSON.stringify(data),{status:url.endsWith('/payments')?(o.paymentHttp??200):(o.orderHttp??200)});
 };
 return {db,providerFetch,calls,reads,run:async(offset=0)=>(await helper).observePendingCheckouts({
  db,providerFetch,appId:'PRIVATE_APP',secret:'PRIVATE_SECRET',offset,now})};
}
const success={cf_payment_id:'12345',order_id:cfId,payment_amount:174,payment_currency:'INR',payment_status:'SUCCESS'};

test('stale pending checkouts are selected oldest-first, six per batch, without any write API',async()=>{
 const rows=Array.from({length:7},(_,i)=>({...base,id:'11111111-1111-4111-8111-'+String(i+1).padStart(12,'0'),provider_order_id:null}));
 const f=fixture({rows}),a=await f.run(),b=await f.run(6);
 assert.equal(a.examined,6);assert.equal(b.examined,1);assert.equal(f.calls.length,14);
 const query=f.reads[0];
 assert.deepEqual(query.filters,[['status','awaiting_payment']]);
 assert.deepEqual(query.sort,[['created_at',{ascending:true}],['id',{ascending:true}]]);
 assert.deepEqual(query.range,[0,5]);
 assert.deepEqual(query.before,['created_at',new Date(now-30*60000).toISOString()]);
 assert.ok(f.calls.every(c=>/^https:\/\/api\.cashfree\.com\/pg\/orders\/bite_live_[0-9a-f]{32}(\/payments)?$/.test(c.url)));
});
test('missing stored reference probes the existing canonical ID and only returns aggregate evidence',async()=>{
 const f=fixture({intent:{provider_order_id:null}}),r=await f.run();
 assert.equal(r.reference_missing,1);assert.equal(r.order_statuses.EXPIRED,1);
 assert.equal(r.orders_with_no_payment_attempts,1);assert.equal(r.payment_attempts,0);
 const output=JSON.stringify(r);
 for(const privateValue of [iid,customer,restaurant,cfId,'PRIVATE_PHONE','PRIVATE_SESSION','PRIVATE_APP','PRIVATE_SECRET'])
  assert.equal(output.includes(privateValue),false);
 assert.equal(r.no_action_taken,true);assert.equal(r.order_activated,false);
 assert.equal(r.charge_sent,false);assert.equal(r.refund_sent,false);
 assert.equal(r.bank_credit_independently_verified,false);
});
test('provider PAID plus one matching SUCCESS is observed without activating, charging or refunding',async()=>{
 const f=fixture({providerOrder:{order_status:'PAID'},payments:[success]}),r=await f.run();
 assert.equal(r.order_statuses.PAID,1);assert.equal(r.payment_statuses.SUCCESS,1);
 assert.equal(r.paid_without_matching_success,0);assert.equal(r.order_activated,false);
 assert.equal(f.calls.length,2);assert.ok(f.calls.every(c=>c.options.method==='GET'));
});
test('contradictory, duplicate-success and missing-success evidence is flagged for investigation',async()=>{
 const active=await fixture({providerOrder:{order_status:'ACTIVE'},payments:[success]}).run();
 assert.equal(active.success_without_paid_order,1);
 const duplicate=await fixture({providerOrder:{order_status:'PAID'},payments:[success,{...success,cf_payment_id:'12346'}]}).run();
 assert.equal(duplicate.multiple_successes,1);assert.equal(duplicate.paid_without_matching_success,1);
 const absent=await fixture({providerOrder:{order_status:'PAID'}}).run();
 assert.equal(absent.paid_without_matching_success,1);
});
test('404, provider failures and network timeouts never become an unpaid or successful verdict',async()=>{
 const f=fixture({orderHttp:404}),r=await f.run();
 assert.equal(r.provider_not_found,1);assert.equal(f.calls.length,1);
 assert.equal(Object.values(r.order_statuses).reduce((a,b)=>a+b,0),0);
 assert.equal(r.payment_statuses.SUCCESS,0);assert.equal('unpaid' in r,false);
 assert.equal((await fixture({orderHttp:503}).run()).provider_unavailable,1);
 assert.equal((await fixture({networkError:true}).run()).provider_unavailable,1);
});
test('provider identity, amount, customer, currency and unknown status mismatches fail closed',async()=>{
 for(const providerOrder of [{order_id:'other'},{order_amount:173},{order_currency:'USD'},
  {customer_details:{customer_id:'foreign'}},{customer_details:null},{order_status:'ARBITRARY_STATUS'}]){
  const f=fixture({providerOrder}),r=await f.run();
  assert.equal(r.provider_mismatch,1);assert.equal(f.calls.length,1);
  assert.equal(Object.values(r.order_statuses).reduce((a,b)=>a+b,0),0);
 }
});
test('malformed, activated, recent, foreign-reference and invalid-money intents never contact Cashfree',async()=>{
 for(const intent of [{id:'bad'},{customer_id:'bad'},{restaurant_id:'bad'},
  {status:'activated'},{activated_order_id:iid},{currency:'USD'},{amount:0},{amount:-1},
  {amount:'174.001'},{amount:true},{provider_order_id:'../other'},
  {created_at:new Date(now).toISOString()}]){
  const f=fixture({intent}),r=await f.run();assert.equal(r.invalid_intent,1);assert.equal(f.calls.length,0);
 }
});
test('changed tenant, customer, amount or checkout state invalidates an in-flight observation',async()=>{
 for(const fresh of [{restaurant_id:customer},{customer_id:restaurant},{amount:175},
  {status:'activated'},{provider_order_id:null},{activated_order_id:iid}]){
  const r=await fixture({fresh}).run();assert.equal(r.changed_during_check,1);
  assert.equal(Object.values(r.order_statuses).reduce((a,b)=>a+b,0),0);
 }
});
test('unavailable payments remain unknown while a matched order status is retained separately',async()=>{
 const r=await fixture({paymentHttp:503}).run();
 assert.equal(r.order_statuses.EXPIRED,1);assert.equal(r.payment_lookup_unavailable,1);
 assert.equal(r.orders_with_no_payment_attempts,0);assert.equal(r.payment_attempts,0);
});
test('malformed payments, duplicate IDs and foreign payment evidence cannot establish success',async()=>{
 for(const payments of [{data:[success]},[{...success,order_id:'other'}],
  [{...success,payment_amount:173}],[{...success,payment_currency:'USD'}],
  [{...success,cf_payment_id:'bad'}],[{...success,payment_status:'MYSTERY'}],[success,success]]){
  const r=await fixture({payments}).run();assert.equal(r.payment_response_mismatch,1);
  assert.equal(r.payment_statuses.SUCCESS,0);assert.equal(r.payment_attempts,0);
 }
});
test('each documented unsuccessful or pending payment status stays distinct',async()=>{
 const statuses=['NOT_ATTEMPTED','FAILED','USER_DROPPED','VOID','CANCELLED','PENDING'];
 const r=await fixture({payments:statuses.map((s,i)=>({...success,cf_payment_id:String(i+1),payment_status:s}))}).run();
 for(const status of statuses)assert.equal(r.payment_statuses[status],1);
 assert.equal(r.payment_statuses.SUCCESS,0);assert.equal(r.payment_attempts,6);
});
test('invalid offsets, credentials and failed database reads stop before provider requests',async()=>{
 for(const offset of [-1,0.5,'0',10001]){
  const f=fixture();await assert.rejects(f.run(offset),/offset/);assert.equal(f.calls.length,0);
 }
 const f=fixture({dbError:true});await assert.rejects(f.run(),/unavailable/);assert.equal(f.calls.length,0);
 await assert.rejects((await helper).observePendingCheckouts({db:f.db,providerFetch:f.providerFetch,appId:'',secret:''}),/unavailable/);
});

async function handlerFixture({validSignature=true,action='drain',mode='checkout_inspect',offset=0,header=true,source}={}){
 let handle;const f=fixture(),authCalls=[];
 const service={...f.db,async rpc(name,args){authCalls.push({name,args});
  assert.equal(name,'bite_verify_auto_refund_dispatch');return {data:validSignature,error:null};}};
 const context={Deno:{serve:fn=>handle=fn,env:{get:key=>({
  SUPABASE_URL:'https://test.supabase.co',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service',
  CASHFREE_APP_ID:'PRIVATE_APP',CASHFREE_SECRET_KEY:'PRIVATE_SECRET'
 })[key]}},createClient:(_url,key)=>{assert.equal(key,'service');return service;},
 observePendingCheckouts:(await helper).observePendingCheckouts,fetch:f.providerFetch,Request,Response,AbortSignal,console};
 vm.createContext(context);
 vm.runInContext(stripTypeScriptTypes((source??fs.readFileSync('supabase/functions/bite-auto-refund/index.ts','utf8')).replace(/^import .*;\n/gm,''),{mode:'strip'}),context);
 const req=new Request('https://test.supabase.co/functions/v1/bite-auto-refund',{method:'POST',
  headers:{'content-type':'application/json',...(header?{
   'x-bite-auto-refund-ts':'1795534200','x-bite-auto-refund-signature':'a'.repeat(64)}:{})},
  body:JSON.stringify({action,mode,offset})});
 const response=await handle(req);return {status:response.status,data:await response.json(),authCalls,...f};
}
test('signed internal diagnostic works without reading or enabling refund policy and cannot reach a money action',async()=>{
 const r=await handlerFixture();assert.equal(r.status,200);assert.equal(r.data.status,'checkout_observation');
 assert.equal(r.authCalls.length,1);assert.equal(r.calls.length,2);
 assert.ok(r.reads.every(q=>q.table==='bite_live_checkout_intents'));
});
test('forged, missing, customer-mode and invalid-offset requests cannot inspect pending checkouts',async()=>{
 for(const [options,status] of [[{validSignature:false},401],[{header:false},401],
  [{action:'run'},400],[{action:'preflight'},400],[{offset:-1},400]]){
  const r=await handlerFixture(options);assert.equal(r.status,status);assert.equal(r.calls.length,0);
 }
});
test('manual dispatch keeps the existing Vault signer private and adds no grants, schedules or switches',()=>{
 const sql=fs.readFileSync('supabase/readonly_checkout_observation_dispatch.sql','utf8').replace(/--[^\n]*/g,'');
 assert.match(sql,/vault\.decrypted_secrets/);assert.match(sql,/'checkout_inspect'/);
 assert.match(sql,/':drain'/);assert.match(sql,/'offset',0/);
 assert.doesNotMatch(sql,/\b(create|grant|update|delete|insert|alter|drop)\b|cron\.schedule/i);
});

function expiredFixture(opt={}) {
 const i={...base,status:'expired',provider_attempted_at:null,provider_reconciliation_state:null,updated_at:old,...opt.source};
 const order={order_id:cfId,customer_details:{customer_id:customer},order_currency:'INR',order_amount:174,
  order_status:'TERMINATED',cf_order_id:'1101',...opt.order};
 const dropped={cf_payment_id:'901',payment_currency:'INR',order_amount:174,payment_amount:174,
  order_id:cfId,payment_status:'USER_DROPPED',...opt.payment};
 const calls=[],filters=[],rpc=[];
 const db={
  async rpc(name){rpc.push(name);assert.equal(name,'bite_verify_auto_refund_dispatch');return {data:!opt.deny};},
  from(t){
   assert.equal(t,'bite_live_checkout_intents');
   const q={async range(lo,hi){filters.push(['range',lo,hi]);return {data:opt.rows??[i]};},
    async maybeSingle(){return {data:{...i,...opt.fresh},error:opt.readError};}};
   for(const k of ['select','eq','not','is','lt','order'])q[k]=(...args)=>{filters.push([k,...args]);return q;};
   return q;
  }
 };
 const providerFetch=async(url,init)=>{
  calls.push([url,init.method,init.redirect]);
  const body=calls.length===1?order:calls.length===2?(opt.payments??[dropped]):{...order,...opt.last};
  return Response.json(body,{status:opt.http??200,headers:opt.headers});
 };
 const run=async(offset=0)=>(await helper).observePendingCheckouts({
  db,providerFetch,appId:'PRIVATE_APP',secret:'PRIVATE_SECRET',expiredOnly:true,offset,now});
 return {i,db,providerFetch,calls,filters,rpc,run,dropped};
}

test('local expiry targets only unresolved stored references, binds the private page, verifies again and never writes',async()=>{
 const f=expiredFixture(),v=await f.run(4);
 assert.equal(v.status,'expired_checkout_observation');
 assert.equal(v.no_action_taken,true);assert.equal(v.bank_credit_independently_verified,false);
 assert.equal(v.page_sha256,require('node:crypto').createHash('sha256').update(cfId+'|INR|17400').digest('hex'));
 assert.deepEqual(v.results,[{terminal:'TERMINATED',attempts:{FAILED:0,USER_DROPPED:1,NOT_ATTEMPTED:0}}]);
 for(const filter of [['eq','status','expired'],['not','provider_order_id','is',null],['is','activated_order_id',null],
  ['is','provider_reconciliation_state',null],['range',4,7]])
  assert.ok(f.filters.some(x=>JSON.stringify(x)===JSON.stringify(filter)));
 assert.deepEqual(f.calls,['','/payments',''].map(s=>['https://api.cashfree.com/pg/orders/'+cfId+s,'GET','error']));
 assert.equal(f.rpc.length,0);
 for(const s of [iid,customer,restaurant,cfId,'PRIVATE_','17400','cf_payment_id'])assert.ok(!JSON.stringify(v).includes(s));
 const empty=await expiredFixture({order:{order_status:'EXPIRED'},payments:[]}).run();
 assert.equal(empty.results[0].terminal,'EXPIRED');assert.equal(empty.results[0].attempts.USER_DROPPED,0);
 const ok=await expiredFixture({payments:['FAILED','NOT_ATTEMPTED'].map((s,i)=>({...f.dropped,cf_payment_id:i+1,payment_status:s}))}).run();
 assert.deepEqual(ok.results[0].attempts,{FAILED:1,USER_DROPPED:0,NOT_ATTEMPTED:1});
});
test('local expiry holds paid, pending, late, malformed, mismatched, incomplete, stale or ambiguous evidence',async()=>{
 const {dropped}=expiredFixture();
 for(const cfg of [{http:404},{http:503},{http:206},{headers:{link:'next'}},{payments:[dropped,dropped]},
  {payments:{}},{order:{customer_details:{}}},{order:{order_currency:'USD'}},{order:{order_amount:175}},
  {order:{order_status:'ACTIVE'}},{order:{order_status:'PAID'}},{last:{order_status:'PAID'}},
  {last:{order_status:'EXPIRED'}},{last:{order_id:'other'}},{last:{cf_order_id:'change'}},{readError:{}},
  {fresh:{customer_id:restaurant}},{fresh:{updated_at:'new'}},{fresh:{provider_attempted_at:old}},
  {fresh:{provider_reconciliation_state:'paid_conflict'}},{fresh:{status:'activated'}},
  ...['PENDING','SUCCESS','CANCELLED','VOID','other',null,['FAILED']].map(payment_status=>({payment:{payment_status}})),
  ...[{order_id:'other'},{order_amount:null},{payment_amount:1},{is_captured:true},{cf_payment_id:'0'},
   {cf_payment_id:9007199254740992},{payment_currency:'USD'},{order_currency:'USD'}].map(payment=>({payment}))]){
  const f=expiredFixture(cfg),v=await f.run();assert.ok(v.results[0].review,JSON.stringify(cfg));
  assert.ok(!v.results[0].terminal);assert.ok(f.calls.every(c=>c[1]==='GET'));assert.equal(f.rpc.length,0);
 }
});
test('local expiry rejects bad input before any provider call and bounds page size',async()=>{
 for(const source of [{status:'awaiting_payment'},{provider_order_id:null},{provider_order_id:'other'},
  {currency:'USD'},{amount:0},{activated_order_id:iid},{provider_reconciliation_state:'unpaid'},
  {created_at:new Date(now).toISOString()}]){
  const f=expiredFixture({source});assert.equal((await f.run()).results[0].review,'source');assert.equal(f.calls.length,0);
 }
 const {i}=expiredFixture();
 for(const rows of [[i,i],Array.from({length:5},(_,id)=>({...i,id}))]){
  const f=expiredFixture({rows});await assert.rejects(f.run());assert.equal(f.calls.length,0);
 }
 const f=expiredFixture({rows:[]});assert.equal((await f.run()).examined,0);assert.equal(f.calls.length,0);
});
test('local expiry uses only authenticated internal drain and returns before money paths',async()=>{
 for(const [action,deny,offset,status] of [['run',false,0,400],['preflight',false,0,400],
  ['drain',true,0,401],['drain',false,-1,400],['drain',false,0,200]]){
  const f=expiredFixture({deny});let handler;
  const ctx={Deno:{serve:fn=>handler=fn,env:{get:k=>k==='BITE_MAINTENANCE_SECRET'?undefined:'dummy'}},
   createClient:()=>f.db,observePendingCheckouts:(await helper).observePendingCheckouts,
   fetch:f.providerFetch,Request,Response,AbortSignal,console};
  vm.createContext(ctx);
  vm.runInContext(stripTypeScriptTypes(fs.readFileSync('supabase/functions/bite-auto-refund/index.ts','utf8')
    .replace(/^import .*;\n/gm,''),{mode:'strip'}),ctx);
  const res=await handler(new Request('https://test.invalid/',{method:'POST',headers:{
   'x-bite-auto-refund-ts':'1795534200','x-bite-auto-refund-signature':'a'.repeat(64)},
   body:JSON.stringify({action,mode:'expired_checkout_inspect',offset})}));
  assert.equal(res.status,status);assert.equal(f.calls.length,status===200?3:0);
  if(status===200)assert.equal((await res.json()).status,'expired_checkout_observation');
  assert.ok(f.rpc.every(k=>k==='bite_verify_auto_refund_dispatch'));
 }
});
