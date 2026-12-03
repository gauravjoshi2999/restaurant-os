import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.49.8";
const cors={"access-control-allow-origin":"https://gauravjoshi2999.github.io","access-control-allow-headers":"authorization,apikey,content-type,x-client-info,x-supabase-api-version","access-control-allow-methods":"POST,OPTIONS"};
const reply=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers:{"content-type":"application/json","cache-control":"no-store",...cors}});
const columns="id,customer_id,payable_amount,payment_status,fulfillment_status";
const money=(value:unknown)=>{
 if(typeof value!=="number"&&(typeof value!=="string"||!/^\d+(?:\.\d{1,2})?$/.test(value)))return null;
 const amount=Number(value),paise=Math.round(amount*100);
 return Number.isSafeInteger(paise)&&paise>0&&Math.abs(amount*100-paise)<0.000001?paise:null;
};
const actionable=["Received","Accepted","Rejected","Ready","Completed"];
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const auth=req.headers.get("authorization")||"";if(!auth.startsWith("Bearer "))return reply({error:"Login required"},401);
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});
 const {data:{user}}=await userClient.auth.getUser();if(!user)return reply({error:"Invalid login"},401);
 const {draft_id}=await req.json().catch(()=>({}));if(typeof draft_id!=="string"||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(draft_id))return reply({error:"Invalid draft"},400);
 const admin=createClient(url,service);
 const read=()=>admin.from("bite_sandbox_order_drafts").select(columns).eq("id",draft_id).eq("customer_id",user.id).maybeSingle();
 const {data:draft,error:readError}=await read();
 if(readError)return reply({error:"Sandbox draft unavailable"},503);
 if(!draft||draft.id!==draft_id||draft.customer_id!==user.id)return reply({error:"Draft not found"},404);
 const expected=money(draft.payable_amount);
 if(expected===null)return reply({error:"Invalid sandbox draft amount"},409);
 const app=Deno.env.get("CASHFREE_TEST_APP_ID"),secret=Deno.env.get("CASHFREE_TEST_SECRET_KEY");if(!app||!secret)return reply({error:"Sandbox credentials unavailable"},503);
 const cfId="bite_draft_"+draft.id.replaceAll("-","");
 let res:Response;
 try{res=await fetch("https://sandbox.cashfree.com/pg/orders/"+encodeURIComponent(cfId),{headers:{"x-api-version":"2023-08-01","x-client-id":app,"x-client-secret":secret},signal:AbortSignal.timeout(12000)});}
 catch{return reply({error:"Sandbox verification temporarily unavailable"},502);}
 if(res.status===404)return reply({status:"NOT_CREATED",verified:false});
 if(!res.ok)return reply({error:"Cashfree verification failed"},502);
 const cf=await res.json().catch(()=>null);
 if(!cf||typeof cf!=="object"||cf.order_id!==cfId||cf.order_currency!=="INR"||money(cf.order_amount)!==expected)return reply({error:"Payment amount or identity mismatch"},409);
 if(typeof cf.order_status!=="string"||!cf.order_status.trim())return reply({error:"Invalid sandbox provider status"},502);
 if(cf.order_status!=="PAID")return reply({status:cf.order_status,verified:false});
 const confirmed=(row:any)=>row?.id===draft.id&&row?.customer_id===user.id&&money(row?.payable_amount)===expected&&row?.payment_status==="sandbox_paid"&&actionable.includes(row?.fulfillment_status);
 // Repair a paid-but-awaiting draft or record a new verified payment in one
 // conditional update. Never rewind a concurrently accepted/completed order.
 if(!confirmed(draft)){
  if(draft.fulfillment_status!=="Awaiting Payment"||!["unpaid","pending","failed","sandbox_paid"].includes(draft.payment_status))return reply({error:"Sandbox draft state requires review"},409);
  const {data:updated,error:updateError}=await admin.from("bite_sandbox_order_drafts")
   .update({payment_status:"sandbox_paid",fulfillment_status:"Received"})
   .eq("id",draft.id).eq("customer_id",user.id).eq("payable_amount",draft.payable_amount)
   .eq("payment_status",draft.payment_status).eq("fulfillment_status","Awaiting Payment").select(columns).maybeSingle();
  if(updateError)return reply({error:"Could not record sandbox payment and owner queue"},503);
  if(!confirmed(updated)){
   const {data:current,error:currentError}=await read();
   if(currentError||!confirmed(current))return reply({error:"Sandbox payment state not confirmed; verify same draft again"},503);
  }
 }
 return reply({status:"SANDBOX_PAID",verified:true,draft_id:draft.id});
});
