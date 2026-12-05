// Read-only production gateway diagnostic. Only a signed server may invoke it.
export function createGatewayProbe({authorize,env,fetchProvider=fetch,newId=()=>crypto.randomUUID().replaceAll('-','')}){
 const reply=(status,data)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
 return async request=>{
  if(request.method!=='POST')return reply(405,{error:'Use POST'});
  const ts=request.headers.get('x-bite-subscription-ts')??'',sig=request.headers.get('x-bite-subscription-signature')??'';
  if(!/^\d{10}$/.test(ts)||!(/^[a-f0-9]{64}$/.test(sig)))return reply(401,{error:'Signed server request required'});
  try{
   const auth=await authorize({p_timestamp:Number(ts),p_signature:sig});
   if(auth.error||auth.data!==true)return reply(401,{error:'Invalid signature'});
   const app=env('BITE_SUBSCRIPTION_CASHFREE_LIVE_APP_ID'),secret=env('BITE_SUBSCRIPTION_CASHFREE_LIVE_SECRET_KEY');
   const sales_switch=env('BITE_SUBSCRIPTION_LIVE_SALES_ENABLED')==='true';
   if(!app||!secret)return reply(503,{gateway_configured:false,sales_switch});
   // Random nonexistent identifier. GET only; never creates an order or initiates a payment.
   const r=await fetchProvider('https://api.cashfree.com/pg/orders/bite_probe_'+newId(),{
    method:'GET',headers:{'x-client-id':app,'x-client-secret':secret,'x-api-version':'2023-08-01'},
    redirect:'error',signal:AbortSignal.timeout(12000)
   });
   const body=await r.json().catch(()=>null);
   const code=typeof body?.code==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(body.code)?body.code:null;
   const order_not_found=r.status===404&&code==='order_not_found';
   return reply(200,{gateway_configured:true,sales_switch,provider_http_status:r.status,provider_code:code,order_not_found});
  }catch{return reply(503,{error:'Read-only gateway probe unavailable'});}
 };
}
