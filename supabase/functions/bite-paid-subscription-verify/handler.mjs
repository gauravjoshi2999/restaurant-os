import { webOrigin, rejectOrigin } from "../_shared/bite-web-origin.mjs";
// The paid verification endpoint accepts an attempt ID, not payment evidence.
// Only the server reads the frozen quote and asks Cashfree to verify it.
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function createPaidVerificationHandler({authenticate,loadAttempt,record,close,adapter,subscriptionStatus,env=()=>undefined}){
 return async request=>{
  const configuredOrigin=env?.("BITE_VERIFIED_PAGES_ORIGIN");
  const origin=webOrigin(request,configuredOrigin);
  if(!origin)return rejectOrigin();
  const cors = {
   'access-control-allow-origin':origin,'vary':'Origin',
   'access-control-allow-headers':'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
   'access-control-allow-methods':'POST, OPTIONS',
   'cache-control':'no-store'
  };
  function reply(status,data){return Response.json(data,{status,headers:cors});}
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(request.method!=='POST')return reply(405,{error:'Use POST'});
  const token=request.headers.get('authorization')??'';
  if(!token.startsWith('Bearer '))return reply(401,{error:'Owner login required'});
  let body;
  try{body=await request.json();}catch{return reply(400,{error:'Invalid request'});}
  const reading=body?.action==='status';
  if((!reading&&body?.action!=='verify')||typeof body.property_id!=='string'||!uuid.test(body.property_id)
    ||(!reading&&(typeof body.attempt_id!=='string'||!uuid.test(body.attempt_id)))){
   return reply(400,{error:'Choose a property and subscription checkout'});
  }
  try{
   const actor=await authenticate(token);
   if(!actor)return reply(401,{error:'Owner login required'});
   const propertyScope={p_property:body.property_id.toLowerCase(),p_actor:actor};
   if(reading){
    const state=await subscriptionStatus(propertyScope);
    if(state.error?.code==='42501')return reply(403,{error:'Active property Owner required'});
    if(state.error||!state.data)return reply(503,{error:'Subscription status unavailable'});
    const available=env('BITE_SUBSCRIPTION_LIVE_SALES_ENABLED')==='true'&&!!env('BITE_SUBSCRIPTION_CASHFREE_LIVE_APP_ID')&&!!env('BITE_SUBSCRIPTION_CASHFREE_LIVE_SECRET_KEY');
    return reply(200,{environment:'production',sales_available:available,subscription:{...state.data,available_offer_codes:available?state.data.available_offer_codes:[]}});
   }
   const scope={...propertyScope,p_attempt:body.attempt_id.toLowerCase()};
   const stored=await loadAttempt(scope);
   if(stored.error?.code==='42501')return reply(403,{error:'Active property Owner required'});
   const quote=stored.data;
   if(stored.error||quote?.attempt_id!==scope.p_attempt||quote.currency!=='INR'
     ||!Number.isSafeInteger(quote.amount_paise)||quote.amount_paise<100){
    return reply(503,{error:'Could not load subscription checkout'});
   }
   if(quote.status==='paid'){
    if(!quote.receipt)return reply(503,{error:'Payment receipt requires review'});
    return reply(200,{environment:'production',status:'verified',receipt:quote.receipt});
   }
   if(quote.status==='closed')return reply(200,{environment:'production',status:'closed_unpaid'});
   if(quote.status!=='pending')return reply(409,{error:'Subscription checkout requires review'});
   const evidence=await adapter.verify(quote);
   if(evidence.status==='verified'){
    if(evidence.amount_paise!==quote.amount_paise||evidence.currency!==quote.currency
      ||typeof evidence.provider_payment_id!=='string'||!/^\d{1,32}$/.test(evidence.provider_payment_id)){
     return reply(409,{error:'Payment evidence requires review'});
    }
    const saved=await record({...scope,p_payment_id:evidence.provider_payment_id,
       p_amount_paise:quote.amount_paise,p_currency:quote.currency});
    if(saved.error?.code==='42501')return reply(403,{error:'Active property Owner required'});
    if(saved.error?.code==='22023')return reply(409,{error:'Payment evidence requires review'});
    if(saved.error||saved.data?.attempt_id!==scope.p_attempt)return reply(503,{error:'Receipt could not be saved. Retry verification.'});
    return reply(200,{environment:'production',status:'verified',receipt:saved.data});
   }
   if(evidence.status==='closed_unpaid'){
    const closed=await close(scope);
    if(closed.error?.code==='42501')return reply(403,{error:'Active property Owner required'});
    if(closed.error||closed.data!==true)return reply(409,{error:'Checkout changed. Verify again.'});
    return reply(200,{environment:'production',status:'closed_unpaid'});
   }
   return reply(200,{environment:'production',status:evidence.status==='awaiting_payment'?'awaiting_payment':'awaiting_review'});
  }catch{return reply(503,{error:'Subscription verification unavailable. Retry the same checkout.'});}
 };
}
