// Server-only provider adapter. Never import this into the Owner browser bundle.
// This module does not activate a plan, accept a browser's payment evidence,
// or expose a callable endpoint. Its caller must authenticate and load the
// frozen property-scoped quote from the paid ledger.
const endpoint = 'https://api.cashfree.com/pg/orders';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const terminal = new Set(['FAILED','USER_DROPPED','NOT_ATTEMPTED','VOID','CANCELLED']);
function paise(value) {
 if (typeof value !== 'number' && typeof value !== 'string') return null;
 const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
 if (!match) return null;
 const n = Number(match[1])*100 + Number((match[2]||'').padEnd(2,'0'));
 return Number.isSafeInteger(n) ? n : null;
}
function quoteInfo(quote) {
 if (!uuid.test(quote?.attempt_id ?? '') || !Number.isSafeInteger(quote.amount_paise)
     || quote.amount_paise < 100 || quote.currency !== 'INR') throw new Error('Invalid frozen subscription quote');
 return {id:'bite_sub_'+quote.attempt_id.replaceAll('-',''), amount:quote.amount_paise};
}
function matches(order, q) {
 return order?.order_id === q.id && order.order_currency === 'INR' && paise(order.order_amount) === q.amount;
}
function paymentMatches(payment, q) {
 return payment?.order_id === q.id && payment.payment_currency === 'INR' && paise(payment.payment_amount) === q.amount;
}
function paymentId(value) {
 if (typeof value !== 'string' && !Number.isSafeInteger(value)) return null;
 return /^[0-9]{1,32}$/.test(String(value)) ? String(value) : null;
}
export function createPaidCashfreeAdapter({env, fetchProvider=fetch, now=Date.now}) {
 function credentials() {
  const app=env('BITE_SUBSCRIPTION_CASHFREE_LIVE_APP_ID');
  const secret=env('BITE_SUBSCRIPTION_CASHFREE_LIVE_SECRET_KEY');
  if (!app || !secret) throw new Error('Paid subscription gateway is not configured');
  return {'content-type':'application/json','x-api-version':'2023-08-01','x-client-id':app,'x-client-secret':secret};
 }
 async function provider(url, headers, options={}) {
  const response=await fetchProvider(url,{...options,headers:{...headers,...options.headers},
    redirect:'error',signal:AbortSignal.timeout(12000)});
  if (response.status===409 && options.method==='POST') return {conflict:true};
  if (!response.ok) throw new Error('Subscription provider unavailable; retry the same attempt');
  return {data:await response.json()};
 }
 return {
  async createSession(quote, contact) {
   if (env('BITE_SUBSCRIPTION_LIVE_SALES_ENABLED') !== 'true') throw new Error('Paid subscription sales are disabled');
   const q=quoteInfo(quote);
   if (quote.status !== 'pending') return {status:'check_payment'};
   const expiry=Date.parse(quote.expires_at);
   if (!Number.isFinite(expiry) || expiry <= now()+5*60000) return {status:'check_payment'};
   // Contact must come from the authenticated Owner's billing profile, not a
   // synthetic sandbox number or arbitrary browser-supplied identity.
   if (typeof contact?.customer_id!=='string' || !/^[a-zA-Z0-9_-]{1,50}$/.test(contact.customer_id)
       || typeof contact.customer_phone!=='string' || !/^[6-9][0-9]{9}$/.test(contact.customer_phone)) {
    throw new Error('Valid Owner billing contact required');
   }
   const headers=credentials();
   const body={order_id:q.id,order_amount:q.amount/100,order_currency:'INR',
     order_expiry_time:new Date(expiry).toISOString(),
     customer_details:{customer_id:contact.customer_id,customer_phone:contact.customer_phone}};
   let result=await provider(endpoint,headers,{method:'POST',headers:{'x-idempotency-key':quote.attempt_id},body:JSON.stringify(body)});
   if (result.conflict) result=await provider(endpoint+'/'+q.id,headers);
   const order=result.data;
   if (!matches(order,q)) throw new Error('Subscription provider order mismatch');
   if (['PAID','EXPIRED','TERMINATED'].includes(order.order_status)) return {status:'check_payment'};
   const providerExpiry=Date.parse(order.order_expiry_time);
   if (order.order_status!=='ACTIVE' || typeof order.payment_session_id!=='string' || !order.payment_session_id
       || !Number.isFinite(providerExpiry) || providerExpiry<=now()+5*60000 || providerExpiry>expiry) {
    throw new Error('Subscription provider session cannot be confirmed');
   }
   return {status:'ready',attempt_id:quote.attempt_id,order_id:q.id,amount_paise:q.amount,currency:'INR',
     payment_session_id:order.payment_session_id,expires_at:order.order_expiry_time};
  },
  // Closing new sales must not prevent verification of already-created orders.
  async verify(quote) {
   const q=quoteInfo(quote),headers=credentials(),url=endpoint+'/'+q.id;
   const {data:order}=await provider(url,headers);
   if (!matches(order,q)) throw new Error('Subscription provider order mismatch');
   if (order.order_status==='ACTIVE') return {status:'awaiting_payment'};
   if (!['PAID','EXPIRED','TERMINATED'].includes(order.order_status)) return {status:'awaiting_review'};
   const {data:payments}=await provider(url+'/payments',headers);
   if (!Array.isArray(payments) || payments.some(p=>p?.order_id!==q.id)) throw new Error('Invalid subscription payment list');
   const successful=payments.filter(p=>p.payment_status==='SUCCESS');
   if (order.order_status==='PAID') {
    const p=successful[0],id=paymentId(p?.cf_payment_id);
    if (successful.length!==1 || !id || !paymentMatches(p,q)
        || payments.some(other=>other!==p && !terminal.has(other.payment_status))) {
     return {status:'awaiting_review'};
    }
    return {status:'verified',provider_payment_id:id,amount_paise:q.amount,currency:'INR'};
   }
   if (payments.every(p=>terminal.has(p.payment_status))) return {status:'closed_unpaid'};
   return {status:'awaiting_review'};
  }
 };
}
