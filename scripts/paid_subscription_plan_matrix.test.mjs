import assert from 'node:assert/strict';
import {createPaidCashfreeAdapter} from '../supabase/functions/_shared/paid-subscription-cashfree.mjs';
const matrix=[['starter_year',149900],['plus_month',39900],['plus_year',399900],['pro_month',69900],['pro_year',699900],['pos_recharge_500',19900]];
const clock=Date.parse('2026-12-07T08:00:00Z');
let checks=0;
function check(fn){return Promise.resolve().then(fn).then(()=>checks++);}
for(const [index,[code,amount]] of matrix.entries()){
  const quote={attempt_id:'21111111-0000-4000-8000-'+String(index+1).padStart(12,'0'),amount_paise:amount,currency:'INR',status:'pending',expires_at:new Date(clock+20*60000).toISOString()};
  const id='bite_sub_'+quote.attempt_id.replaceAll('-','');
  const order={order_id:id,order_currency:'INR',order_amount:amount/100,order_status:'ACTIVE',payment_session_id:'synthetic_session',order_expiry_time:quote.expires_at};
  const payment={order_id:id,payment_currency:'INR',payment_amount:amount/100,payment_status:'SUCCESS',cf_payment_id:String(700001+index)};
  let enabled=true, mode='active', calls=[];
  const adapter=createPaidCashfreeAdapter({now:()=>clock,env:key=>key==='BITE_SUBSCRIPTION_LIVE_SALES_ENABLED'?String(enabled):'synthetic',fetchProvider:async(url,options)=>{
    calls.push({url,options});
    assert.ok(url.startsWith('https://api.cashfree.com/pg/orders'));
    if(mode==='404') return Response.json({}, {status:404});
    if(options.method==='POST'){
      const b=JSON.parse(options.body);
      assert.equal(b.order_id,id);assert.equal(b.order_amount,amount/100);assert.equal(b.order_currency,'INR');
      assert.equal(options.headers['x-idempotency-key'],quote.attempt_id);
      if(mode==='conflict')return Response.json({}, {status:409});
      return Response.json(order);
    }
    if(url.endsWith('/payments')){
      if(mode==='wrong_amount')return Response.json([{...payment,payment_amount:amount/100+1}]);
      if(mode==='duplicate_success')return Response.json([payment,{...payment,cf_payment_id:'99999'}]);
      if(mode==='expired_pending')return Response.json([{...payment,payment_status:'PENDING'}]);
      if(mode==='expired_failed')return Response.json([{...payment,payment_status:'FAILED'}]);
      if(mode==='expired_success')return Response.json([payment]);
      if(mode==='wrong_order')return Response.json([{...payment,order_id:'another'}]);
      return Response.json([payment]);
    }
    return Response.json({...order,order_status:mode.startsWith('expired')?'EXPIRED':['active','conflict'].includes(mode)?'ACTIVE':'PAID'});
  }});
  const contact={customer_id:'synthetic_owner',customer_phone:'9999999999'};
  const before=checks;
  await check(async()=>{mode='active';const r=await adapter.createSession(quote,contact);assert.equal(r.status,'ready');assert.equal(r.amount_paise,amount);assert.equal(r.order_id,id);});
  await check(async()=>{mode='conflict';const n=calls.length;assert.equal((await adapter.createSession(quote,contact)).status,'ready');assert.equal(calls.length-n,2);assert.equal(calls.at(-1).url,'https://api.cashfree.com/pg/orders/'+id);});
  await check(async()=>{mode='active';assert.deepEqual(await adapter.verify(quote),{status:'awaiting_payment'});});
  await check(async()=>{mode='paid';assert.deepEqual(await adapter.verify(quote),{status:'verified',provider_payment_id:payment.cf_payment_id,amount_paise:amount,currency:'INR'});});
  await check(async()=>{mode='wrong_amount';assert.equal((await adapter.verify(quote)).status,'awaiting_review');});
  await check(async()=>{mode='duplicate_success';assert.equal((await adapter.verify(quote)).status,'awaiting_review');});
  await check(async()=>{mode='expired_pending';assert.equal((await adapter.verify(quote)).status,'awaiting_review');});
  await check(async()=>{mode='expired_failed';assert.equal((await adapter.verify(quote)).status,'closed_unpaid');});
  await check(async()=>{mode='expired_success';assert.equal((await adapter.verify(quote)).status,'awaiting_review');});
  await check(async()=>{mode='wrong_order';await assert.rejects(adapter.verify(quote),/Invalid subscription payment list/);});
  await check(async()=>{mode='404';await assert.rejects(adapter.verify(quote),/provider unavailable/);});
  await check(async()=>{mode='paid';enabled=false;const n=calls.length;await assert.rejects(adapter.createSession(quote,contact),/disabled/);assert.equal(calls.length,n);assert.equal((await adapter.verify(quote)).status,'verified');enabled=true;});
  console.log('PASS '+code+' INR '+amount/100+': '+(checks-before)+'/12 provider-adapter assertions');
}
assert.equal(checks,72);
console.log('TOTAL '+checks+'/72 PASS; simulated provider fetch only; no real payments or network');
