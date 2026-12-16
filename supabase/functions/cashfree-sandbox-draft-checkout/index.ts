import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.49.8";
const cors={"access-control-allow-origin":"https://gauravjoshi2999.github.io","access-control-allow-headers":"authorization,apikey,content-type,x-client-info,x-supabase-api-version","access-control-allow-methods":"POST,OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store",...cors}});
const money=(value:unknown)=>{
 if(typeof value!=="number"&&(typeof value!=="string"||!/^\d+(?:\.\d{1,2})?$/.test(value)))return null;
 const amount=Number(value),paise=Math.round(amount*100);
 return Number.isSafeInteger(paise)&&paise>=100&&paise<=100000000&&Math.abs(amount*100-paise)<0.000001?paise:null;
};
const columns="id,customer_id,payable_amount,payment_status,fulfillment_status";
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const auth=req.headers.get("authorization")||"";if(!auth.startsWith("Bearer "))return reply({error:"Login required"},401);
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const client=createClient(url,anon,{global:{headers:{Authorization:auth}}});
 const {data:{user}}=await client.auth.getUser();if(!user)return reply({error:"Invalid session"},401);
 const {draft_id}=await req.json().catch(()=>({}));if(typeof draft_id!=="string"||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(draft_id))return reply({error:"Invalid draft"},400);
 const admin=createClient(url,service);
 const {data:draft,error}=await admin.from("bite_sandbox_order_drafts").select(columns).eq("id",draft_id).maybeSingle();
 if(error||!draft||draft.id!==draft_id||draft.customer_id!==user.id)return reply({error:"Draft not found"},404);
 if(draft.fulfillment_status!=="Awaiting Payment"||!["unpaid","pending","failed"].includes(draft.payment_status))return reply({error:"Draft cannot start a new payment session"},409);
 const app=Deno.env.get("CASHFREE_TEST_APP_ID"),secret=Deno.env.get("CASHFREE_TEST_SECRET_KEY");if(!app||!secret)return reply({error:"Sandbox credentials unavailable"},503);
 const cfId="bite_draft_"+draft.id.replaceAll("-","");
 const expected=money(draft.payable_amount);
 if(expected===null)return reply({error:"Invalid amount"},422);
 const amount=expected/100;
 const payload={order_id:cfId,order_amount:amount,order_currency:"INR",customer_details:{customer_id:user.id,customer_phone:"9999999999"},order_note:"Bite restaurant sandbox order (not live)"};
 let res:Response;
 try{res=await fetch("https://sandbox.cashfree.com/pg/orders",{method:"POST",headers:{"Content-Type":"application/json","x-api-version":"2023-08-01","x-client-id":app,"x-client-secret":secret,"x-idempotency-key":draft.id},body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});}
 catch{return reply({error:"Sandbox session status uncertain; verify the same draft before retrying"},502);}
 const data=await res.json().catch(()=>({}));
 if(!res.ok)return reply({error:"Sandbox session failed",provider_status:res.status},502);
 if(!data||typeof data!=="object"||data.order_id!==cfId||data.order_currency!=="INR"||
    money(data.order_amount)!==expected||
    typeof data.payment_session_id!=="string"||!data.payment_session_id.trim())
  return reply({error:"Sandbox provider session did not match the selected draft"},502);
 // Never return a session if its durable pending state cannot be confirmed.
 // The canonical provider reference/idempotency key is unchanged on retry.
 const {data:pending,error:pendingError}=await admin.from("bite_sandbox_order_drafts")
  .update({payment_status:"pending"}).eq("id",draft.id).eq("customer_id",user.id)
  .eq("payable_amount",draft.payable_amount).eq("fulfillment_status","Awaiting Payment")
  .in("payment_status",["unpaid","pending","failed"]).select(columns).maybeSingle();
 if(pendingError)return reply({error:"Sandbox state unavailable; verify the same draft before retrying"},503);
 if(!pending||pending.id!==draft.id||pending.customer_id!==user.id||money(pending.payable_amount)!==expected||pending.fulfillment_status!=="Awaiting Payment"||pending.payment_status!=="pending")
  return reply({error:"Sandbox draft changed; check status before retrying"},409);
 return reply({order_id:cfId,payment_session_id:data.payment_session_id,amount,environment:"sandbox"});
});