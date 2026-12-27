// A signed server-only reconciliation worker. Never creates a provider order or charges money.
export function createReconciliationHandler({authorize,loadBatch,adapter,record,close,observe,configuration=()=>({gateway_configured:true,sales_switch:false})}){
 const reply=(status,data)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
 return async request=>{
  if(request.method!=='POST')return reply(405,{error:'Use POST'});
  const ts=request.headers.get('x-bite-subscription-ts')??'';
  const sig=request.headers.get('x-bite-subscription-signature')??'';
  if(!/^\d{10}$/.test(ts)||!(/^[a-f0-9]{64}$/.test(sig)))return reply(401,{error:'Scheduler signature required'});
  try{
   const auth=await authorize({p_timestamp:Number(ts),p_signature:sig});
   if(auth.error||auth.data!==true)return reply(401,{error:'Invalid scheduler signature'});
   const readiness=configuration();
   if(readiness.gateway_configured!==true)return reply(503,{error:'Subscription gateway credentials unavailable',gateway_configured:false,sales_switch:readiness.sales_switch===true});
   const batch=await loadBatch();
   if(batch.error||!Array.isArray(batch.data)||batch.data.length>10)return reply(503,{error:'Reconciliation queue unavailable'});
   const totals={checked:0,verified:0,closed:0,review:0,waiting:0};
   for(const row of batch.data){
    let outcome='review';
    try{
     const scope={p_property:row.property_id,p_actor:row.owner_id,p_attempt:row.attempt_id};
     const evidence=await adapter.verify(row);
     if(evidence.status==='verified'&&evidence.amount_paise===row.amount_paise&&evidence.currency===row.currency&&typeof evidence.provider_payment_id==='string'&&/^[1-9]\d{0,31}$/.test(evidence.provider_payment_id)){
      const r=await record({...scope,p_payment_id:evidence.provider_payment_id,p_amount_paise:row.amount_paise,p_currency:row.currency});
      if(!r.error&&r.data?.attempt_id===row.attempt_id)outcome='verified';
     }else if(evidence.status==='closed_unpaid'){
      const r=await close(scope);
      if(!r.error&&r.data===true)outcome='closed';
     }else if(evidence.status==='awaiting_payment')outcome='waiting';
    }catch{/* Transport errors, including missing provider orders, are not proof of nonpayment. */}
    // Do not report success when the retry/backoff record was lost.
    const observation=await observe({p_attempt:row.attempt_id,p_outcome:outcome});
    if(!observation || observation.error) return reply(503,{error:'Reconciliation observation unavailable'});
    totals.checked++;totals[outcome]++;
   }
   return reply(200,{...totals,gateway_configured:true,sales_switch:readiness.sales_switch===true});
  }catch{return reply(503,{error:'Reconciliation unavailable'});}
 };
}
