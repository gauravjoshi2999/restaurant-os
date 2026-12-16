import { webOrigin, rejectOrigin } from "../_shared/bite-web-origin.mjs";
// New sales are explicitly gated. Payment verification remains a separate endpoint.
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function createPaidCheckoutHandler({env,authenticate,prepare,adapter}){
 return async request=>{
  const configuredOrigin=env?.("BITE_VERIFIED_PAGES_ORIGIN");
  const origin=webOrigin(request,configuredOrigin);
  if(!origin)return rejectOrigin();
  const headers={'access-control-allow-origin':origin,'vary':'Origin',
   'access-control-allow-headers':'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
   'access-control-allow-methods':'POST, OPTIONS','cache-control':'no-store'};
  const reply=(status,data)=>Response.json(data,{status,headers});
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='POST')return reply(405,{error:'Use POST'});
  const token=request.headers.get('authorization')??'';
  if(!token.startsWith('Bearer '))return reply(401,{error:'Owner login required'});
  let body;
  try{body=await request.json();}catch{return reply(400,{error:'Invalid request'});}
  if(body?.action!=='checkout'||typeof body.property_id!=='string'||!uuid.test(body.property_id)
   ||typeof body.request_id!=='string'||!uuid.test(body.request_id)
   ||!Number.isInteger(body.catalog_version)||body.catalog_version<1||body.catalog_version>2147483647
   ||typeof body.offer_code!=='string'||!/^[a-z_0-9]{1,40}$/.test(body.offer_code)){
   return reply(400,{error:'Choose a valid subscription offer'});
  }
  let actor;
  try{actor=await authenticate(token);}catch{return reply(503,{error:'Login verification unavailable'});}
  if(!actor)return reply(401,{error:'Owner login required'});
  if(env('BITE_SUBSCRIPTION_LIVE_SALES_ENABLED')!=='true'
   ||!env('BITE_SUBSCRIPTION_CASHFREE_LIVE_APP_ID')||!env('BITE_SUBSCRIPTION_CASHFREE_LIVE_SECRET_KEY')){
   return reply(503,{error:'Paid subscription checkout is not available'});
  }
  let result;
  try{
   result=await prepare({p_property:body.property_id.toLowerCase(),p_actor:actor,
    p_request:body.request_id.toLowerCase(),p_catalog_version:body.catalog_version,p_offer_code:body.offer_code});
  }catch{return reply(503,{error:'Could not prepare checkout. Retry the same request.'});}
  if(result.error?.code==='42501')return reply(403,{error:'Active property Owner required'});
  if(result.error?.code==='22023')return reply(409,{error:'Offer unavailable or another checkout needs verification'});
  if(result.error?.code==='P0001')return reply(409,{error:'Update the property billing phone before checkout'});
  const quote=result.data;
  if(result.error||typeof quote?.attempt_id!=='string'||!uuid.test(quote.attempt_id)
   ||!Number.isSafeInteger(quote.amount_paise)||quote.amount_paise<100||quote.currency!=='INR'){
   return reply(503,{error:'Could not load subscription quote'});
  }
  const base={environment:'production',attempt_id:quote.attempt_id,amount_paise:quote.amount_paise,currency:'INR'};
  if(quote.status!=='pending')return reply(200,{...base,status:'check_payment'});
  try{
   const session=await adapter.createSession(quote,quote.billing_contact);
   if(session.status==='check_payment')return reply(200,{...base,status:'check_payment'});
   if(session.status!=='ready'||session.attempt_id!==quote.attempt_id||session.amount_paise!==quote.amount_paise
    ||session.currency!=='INR'||typeof session.payment_session_id!=='string'||!session.payment_session_id){
    return reply(503,{...base,error:'Checkout could not be confirmed. Retry the same request.'});
   }
   return reply(200,{...base,status:'ready',order_id:session.order_id,payment_session_id:session.payment_session_id,expires_at:session.expires_at});
  }catch{return reply(503,{...base,error:'Checkout could not be confirmed. Retry the same request.'});}
 };
}
