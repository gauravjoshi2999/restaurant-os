import { webOrigin, rejectOrigin, LEGACY_ORIGIN } from "../_shared/bite-web-origin.mjs";
import {claimDurableCheckout,reconcileDurableUnpaid,reconcileDurablePaid,matchingProviderOrder} from "../_shared/live-checkout-durable.mjs";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.49.8";
Deno.serve(async(req)=>{
 const configuredOrigin=Deno.env.get("BITE_VERIFIED_PAGES_ORIGIN");
 const origin=webOrigin(req,configuredOrigin);
 if(!origin)return rejectOrigin();
 const cors={"access-control-allow-origin":origin,"vary":"Origin","access-control-allow-headers":"authorization, apikey, content-type, x-client-info, x-supabase-api-version","access-control-allow-methods":"POST, OPTIONS"};
 const respond=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store",...cors}});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return respond({error:"Method not allowed"},405);
 // A new browser origin cannot use payment APIs before the coordinated guard is enabled.
 if(origin!==LEGACY_ORIGIN&&Deno.env.get("BITE_DURABLE_CHECKOUT_GUARD_ENABLED")!=="true")return respond({error:"Website payment safety gate not enabled",status:"payment_check_required"},503);
 const bearer=req.headers.get("authorization")||"";
 if(!bearer.startsWith("Bearer "))return respond({error:"Authentication required"},401);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return respond({error:"Server configuration missing"},503);
 const client=createClient(url,anon,{global:{headers:{Authorization:bearer}}});
 const {data:{user},error:authError}=await client.auth.getUser();
 if(authError||!user)return respond({error:"Invalid session"},401);
 let body;try{body=await req.json()}catch{return respond({error:"Invalid JSON"},400)}
 const id=String(body?.intent_id||"");
 if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))return respond({error:"Invalid intent ID"},400);
 const db=createClient(url,service);
 const durable=(Deno.env.get("BITE_DURABLE_CHECKOUT_GUARD_ENABLED")==="true");
 const {data:intent,error:ie}=await db.from("bite_live_checkout_intents").select("id,customer_id,restaurant_id,amount,currency,status,provider_order_id,provider_attempted_at,activated_order_id,created_at").eq("id",id).maybeSingle();
 if(ie)return respond({error:"Database unavailable"},503);
 if(!intent||intent.customer_id!==user.id)return respond({error:"Checkout not found"},404);
 const unresolved=(verified:boolean)=>respond({status:"payment_check_required",verified,error:"Checkout changed during verification. Keep this checkout reference and contact support before paying again."},503);
 const finalize=async()=>{
  const {data:orderId,error:finalError}=await db.rpc("bite_finalize_verified_live_checkout",{p_intent_id:id});
  if(finalError||!orderId)return respond({status:"payment_verified",verified:true,error:"Order activation pending reconciliation"},503);
  return respond({status:"activated",order_id:orderId,verified:true});
 };
 // A failed compare-and-set means the earlier provider observation cannot be
 // returned as the current checkout state. Never clear a potentially paid cart.
 const reconcileRace=async(providerPaid:boolean,nonTerminal=false)=>{
  const {data:latest,error}=await db.from("bite_live_checkout_intents").select("status,activated_order_id").eq("id",id).eq("customer_id",user.id).maybeSingle();
  if(error||!latest)return unresolved(providerPaid);
  if(latest.status==="activated")return latest.activated_order_id?respond({status:"activated",order_id:latest.activated_order_id,verified:true}):unresolved(true);
  if(latest.status==="payment_verified")return await finalize();
  if(latest.status==="expired"&&!providerPaid&&!nonTerminal)return respond({status:"expired",verified:false});
  // PAID versus local expiry requires controlled reconciliation, not a new
  // payment, a fabricated order, or automatic resurrection of the intent.
  return unresolved(providerPaid);
 };
 if(intent.status==="activated")return intent.activated_order_id?respond({status:"activated",order_id:intent.activated_order_id}):unresolved(true);
 if(intent.status==="payment_verified")return await finalize();
 // A provider-attempted expired intent is not evidence that money did not move.
 // Repeat status checks must not undo the preceding conflict safety response.
 const recheckingExpired=intent.status==="expired"&&!!(intent.provider_order_id||intent.provider_attempted_at);
 if(intent.status!=="awaiting_payment"&&!recheckingExpired)return respond({status:intent.status,verified:false});
 const canonicalId="bite_live_"+id.replaceAll("-","");
 if(intent.provider_order_id&&intent.provider_order_id!==canonicalId)return respond({error:"Valid provider reference missing"},409);
 const originalIntent={...intent};
 intent.provider_order_id=canonicalId;
 const app=Deno.env.get("CASHFREE_APP_ID"),secret=Deno.env.get("CASHFREE_SECRET_KEY");
 if(!app||!secret)return respond({error:"Live payment provider not configured"},503);
 let response:Response;
 try{response=await fetch("https://api.cashfree.com/pg/orders/"+encodeURIComponent(intent.provider_order_id),{headers:{"x-api-version":"2023-08-01","x-client-id":app,"x-client-secret":secret},signal:AbortSignal.timeout(12000)})}
 catch{return respond({error:"Payment provider unavailable"},503)}
 if(response.status===404)return respond({error:"Provider payment reference not found. Keep this checkout reference and contact support before paying again."},503);
 if(!response.ok)return respond({error:"Payment verification unavailable"},503);
 const cf=await response.json();
 if(!matchingProviderOrder(originalIntent,cf))return respond({error:"Payment amount or currency mismatch"},409);
 if(durable&&["EXPIRED","TERMINATED"].includes(cf.order_status)){
  const result=await reconcileDurableUnpaid({db,intent:originalIntent,order:cf,headers:{"x-api-version":"2023-08-01","x-client-id":app,"x-client-secret":secret}});
  return respond(result,["expired","activated"].includes(result.status)?200:503);
 }
 if(durable&&cf.order_status==="PAID"){
  const result=await reconcileDurablePaid({db,intent:originalIntent,order:cf});
  return respond(result,result.status==="activated"?200:503);
 }
 if(["EXPIRED","TERMINATED"].includes(cf.order_status)){
  const {data:expired,error:expireError}=await db.from("bite_live_checkout_intents").update({status:"expired",updated_at:new Date().toISOString()}).eq("id",id).eq("customer_id",user.id).eq("status","awaiting_payment").select("id").maybeSingle();
  if(expireError)return respond({error:"Could not record checkout expiry"},503);
  if(!expired)return await reconcileRace(false);
  return respond({status:"expired",verified:false});
 }
 if(recheckingExpired)return await reconcileRace(cf.order_status==="PAID" ? true : false, true);
 if(cf.order_status!=="PAID")return respond({status:"awaiting_payment",verified:false});
 const {data:updated,error:ue}=await db.from("bite_live_checkout_intents").update({status:"payment_verified",provider_order_id:canonicalId,updated_at:new Date().toISOString()}).eq("id",id).eq("customer_id",user.id).eq("status","awaiting_payment").select("id,status").maybeSingle();
 if(ue)return respond({error:"Could not record verification"},503);
 if(!updated)return await reconcileRace(true);
 return await finalize();
});
