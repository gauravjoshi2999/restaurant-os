// Server-only legacy status recovery. No payment, refund or payout initiation.
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const paise=x=>{
 if(typeof x!=='number'&&(typeof x!=='string'||!/^\d+(?:\.\d{1,2})?$/.test(x)))return null;
 const n=Number(x),p=Math.round(n*100);
 return Number.isSafeInteger(p)&&p>0&&Math.abs(n*100-p)<0.000001?p:null;
};
const exact=(x,y)=>paise(y)!==null&&paise(x)===paise(y);
const identity=x=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0?String(x):typeof x==='string'&&/^[1-9]\d{0,39}$/.test(x)?x:null;
const result=(http,body)=>({http,body});
const review=()=>result(409,{status:'payment_check_required',verified:false,error:'Payment requires reconciliation; do not pay again'});
const unavailable=()=>result(503,{status:'payment_check_required',verified:false,error:'Payment verification unavailable; do not pay again'});
const pending=()=>result(200,{status:'pending',verified:false});
// Only the authenticated Customer handler or signature-verified webhook calls this.
// The webhook derives the customer ID from the stored order, not a webhook payload.
export async function verifyLegacyCashfree({db,orderId,customerId=null,appId,secret,providerFetch=fetch}){
 if(!uuid(orderId)||(customerId!==null&&!uuid(customerId)))return result(400,{error:'Invalid order ID'});
 const id=orderId.toLowerCase(),reference='bite_'+id.replaceAll('-','');
 try{
  const {data:o,error:oe}=await db.from('orders').select('id,customer_id,restaurant_id,amount,status,channel,is_demo').eq('id',id).maybeSingle();
  if(oe)return unavailable();
  if(!o||o.id!==id||!uuid(o.customer_id)||(customerId!==null&&o.customer_id!==customerId)||o.is_demo!==false||o.channel!=='Own Platform')return result(404,{error:'Order not found'});
  const {data:f,error:fe}=await db.from('order_financials').select('id,order_id,restaurant_id,channel,customer_payable_amount,currency,payment_status,refund_amount_actual,settlement_status,is_demo').eq('order_id',id).maybeSingle();
  if(fe)return unavailable();
  if(!f||!uuid(f.id)||f.order_id!==id||f.restaurant_id!==o.restaurant_id||f.channel!=='Own Platform'||f.is_demo!==false)return result(404,{error:'Payment unavailable'});
  if(!['Received','Accepted','Preparing','Ready','Handed Over','Completed'].includes(o.status)||f.currency!=='INR'||!exact(f.customer_payable_amount,o.amount)||!['paid','pending','unpaid'].includes(f.payment_status)||!(f.refund_amount_actual===0||f.refund_amount_actual==='0'||f.refund_amount_actual==='0.00')|| (f.payment_status!=='paid'&&!['not_ready','unsettled'].includes(f.settlement_status)))return review();
  if(!appId||!secret)return unavailable();
  const url='https://api.cashfree.com/pg/orders/'+encodeURIComponent(reference),headers={'x-api-version':'2023-08-01','x-client-id':appId,'x-client-secret':secret};
  const get=async path=>providerFetch(path,{method:'GET',headers,signal:AbortSignal.timeout(10000)});
  const response=await get(url);
  if(response.status===404)return pending();
  if(!response.ok)return unavailable();
  const cf=await response.json();
  if(!cf||cf.order_id!==reference||cf.order_currency!=='INR'||!exact(cf.order_amount,f.customer_payable_amount))return review();
  if(cf.order_status!=='PAID')return pending();
  const paymentResponse=await get(url+'/payments');
  if(!paymentResponse.ok)return unavailable();
  const attempts=await paymentResponse.json();
  if(!Array.isArray(attempts))return review();
  const seen=new Set();let successes=0;
  for(const p of attempts){
   const pid=identity(p?.cf_payment_id);
   if(!pid||seen.has(pid)||p.order_id!==reference||p.payment_currency!=='INR'||!exact(p.order_amount,f.customer_payable_amount))return review();
   seen.add(pid);
   if(p.payment_status==='SUCCESS')successes++;
   else if(!['FAILED','USER_DROPPED','NOT_ATTEMPTED'].includes(p.payment_status))return review();
  }
  if(successes!==1)return review();
  const {data,error}=await db.rpc('bite_record_legacy_cashfree_verified_v1',{p_order_id:id,p_customer_id:o.customer_id,p_financial_id:f.id,p_provider_reference:reference,p_provider_amount:cf.order_amount,p_currency:'INR'});
  if(error)return unavailable();
  if(data==='paid'||data==='already_paid')return result(200,{status:'paid',verified:true,already_paid:data==='already_paid'});
  return review();
 }catch{return unavailable();}
}
