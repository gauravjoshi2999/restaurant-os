// Server-only, staged durable checkout integration. Never import into browser.
const pending=()=>({status:'payment_check_required'});
const terminal=new Set(['EXPIRED','TERMINATED']);
const unpaid=new Set(['FAILED','USER_DROPPED','NOT_ATTEMPTED']);
const money=value=>{
 if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+(?:\.\d{1,2})?$/.test(value)))return null;
 const amount=Number(value),paise=Math.round(amount*100);
 return Number.isSafeInteger(paise)&&paise>0&&Math.abs(amount*100-paise)<0.000001?paise:null;
};
const exact=(value,amount)=>{const expected=money(amount);return expected!==null&&money(value)===expected;};
const refFor=i=>'bite_live_'+i.id.replaceAll('-','');
// Cashfree's payment entity supplies a transaction identity, order ID,
// currency and order amount. Missing/malformed or duplicate identities
// cannot certify a complete terminal attempt list. Do not use payment_amount
// as order_amount: payment discounts/fees can differ.
const paymentId=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0?String(value):typeof value==='string'&&/^[1-9]\d{0,39}$/.test(value)?value:null;
function terminalAttempts(i,attempts){
 if(!Array.isArray(attempts))return false;
 const ids=new Set();
 for(const a of attempts){
  const id=paymentId(a?.cf_payment_id);
  if(!id||ids.has(id)||a.order_id!==refFor(i)||a.payment_currency!=='INR'||!exact(a.order_amount,i.amount)||!unpaid.has(a.payment_status))return false;
  ids.add(id);
 }
 return true;
}
export function durableCheckoutEnabled(env){return env.get('BITE_DURABLE_CHECKOUT_GUARD_ENABLED')==='true';}
export async function claimDurableCheckout(db,i){
 try{
  const {data,error}=await db.rpc('bite_claim_live_checkout_v1',{p_customer:i.customer_id,p_intent:i.id,p_expected_attempt:i.provider_attempted_at??null,p_expected_reference:i.provider_order_id??null});
  if(error||!data||typeof data.status!=='string')return pending();
  if(data.status==='claimed'&&typeof data.claimed_at==='string'&&Number.isFinite(Date.parse(data.claimed_at)))return data;
  if(['previous_payment_unresolved','previous_order_review'].includes(data.status)&&/^[0-9a-f-]{36}$/i.test(String(data.intent_id||'')))return {status:data.status,intent_id:data.intent_id};
  return pending();
 }catch{return pending();}
}
export function matchingProviderOrder(i,order){
 return !!order&&order.order_id===refFor(i)&&(!i.provider_order_id||i.provider_order_id===order.order_id)&&i.currency==='INR'&&order.order_currency==='INR'&&exact(order.order_amount,i.amount);
}
export async function recordDurablePaidConflict(db,i,order){
 if(!matchingProviderOrder(i,order)||order.order_status!=='PAID')return false;
 try{const {data,error}=await db.rpc('bite_record_live_checkout_paid_conflict_v1',{p_customer:i.customer_id,p_intent:i.id,p_provider_reference:order.order_id,p_amount:order.order_amount,p_currency:order.order_currency});return !error&&data===true;}catch{return false;}
}
// Terminal order state alone is insufficient. Fetch complete payment attempts
// with the same provider API version/credentials; never use browser evidence.
// A 404, malformed response, unknown or pending status cannot release a claim.
export async function reconcileDurableUnpaid({db,intent:i,order,headers,providerFetch=fetch}){
 if(!matchingProviderOrder(i,order)||!terminal.has(order.order_status)||(!i.provider_order_id&&!i.provider_attempted_at))return pending();
 const url='https://api.cashfree.com/pg/orders/'+encodeURIComponent(refFor(i));
 try{
  const response=await providerFetch(url+'/payments',{headers,signal:AbortSignal.timeout(10000)});
  if(!response.ok)return pending();
  const attempts=await response.json();
  if(!terminalAttempts(i,attempts))return pending();
  // A PATCH response can be stale; obtain fresh provider order truth after
  // the attempts read. Late PAID evidence invalidates any prior unpaid proof.
  const latestResponse=await providerFetch(url,{headers,signal:AbortSignal.timeout(10000)});
  if(!latestResponse.ok)return pending();
  const latest=await latestResponse.json();
  if(!matchingProviderOrder(i,latest))return pending();
  if(latest.order_status==='PAID'){await recordDurablePaidConflict(db,i,latest);return pending();}
  if(!terminal.has(latest.order_status))return pending();
  const {data,error}=await db.rpc('bite_record_live_checkout_unpaid_v1',{p_customer:i.customer_id,p_intent:i.id,p_expected_attempt:i.provider_attempted_at??null,p_expected_reference:i.provider_order_id??null,p_provider_reference:latest.order_id,p_amount:latest.order_amount,p_currency:latest.order_currency,p_order_state:latest.order_status,p_payment_states:attempts.map(a=>a.payment_status)});
  if(error||!data)return pending();
  if(data.status==='expired'&&data.verified_unpaid===true)return data;
  if(data.status==='activated'&&data.order_id)return data;
  return pending();
 }catch{return pending();}
}
export async function reconcileDurablePaid({db,intent:i,order}){
 if(!matchingProviderOrder(i,order)||order.order_status!=='PAID'||(!i.provider_order_id&&!i.provider_attempted_at))return pending();
 try{
  if(i.status==='expired'){await recordDurablePaidConflict(db,i,order);return pending();}
  if(i.status==='awaiting_payment'){
   const {data,error}=await db.from('bite_live_checkout_intents').update({status:'payment_verified',provider_order_id:order.order_id,updated_at:new Date().toISOString()}).eq('id',i.id).eq('customer_id',i.customer_id).eq('status','awaiting_payment').select('id').maybeSingle();
   if(error)return pending();
   if(!data){
    const {data:latest,error:le}=await db.from('bite_live_checkout_intents').select('status,activated_order_id,provider_order_id').eq('id',i.id).eq('customer_id',i.customer_id).maybeSingle();
    if(le||!latest)return pending();
    if(latest.status==='expired'){await recordDurablePaidConflict(db,i,order);return pending();}
    if(latest.provider_order_id!==order.order_id)return pending();
    if(latest.status==='activated'&&latest.activated_order_id)return {status:'activated',order_id:latest.activated_order_id,verified:true};
    if(latest.status!=='payment_verified')return pending();
   }
  }else if(i.status==='activated'&&i.activated_order_id)return {status:'activated',order_id:i.activated_order_id,verified:true};
  else if(i.status!=='payment_verified')return pending();
  const {data:orderId,error}=await db.rpc('bite_finalize_verified_live_checkout',{p_intent_id:i.id});
  return error||!orderId?{status:'payment_verified',verified:true}:{status:'activated',order_id:orderId,verified:true};
 }catch{return pending();}
}
