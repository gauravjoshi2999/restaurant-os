import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.49.8";
const cors={"access-control-allow-origin":"https://gauravjoshi2999.github.io","access-control-allow-headers":"authorization,apikey,content-type,x-client-info,x-supabase-api-version","access-control-allow-methods":"POST,OPTIONS"};
const reply=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers:{"content-type":"application/json","cache-control":"no-store",...cors}});
const columns="id,customer_id,payable_amount,payment_status,fulfillment_status,sandbox_refunded_paise,sandbox_refund_revision";
const money=(value:unknown)=>{
 if(typeof value!=="number"&&(typeof value!=="string"||!/^\d+(?:\.\d{1,2})?$/.test(value)))return null;
 const amount=Number(value),paise=Math.round(amount*100);
 return Number.isSafeInteger(paise)&&paise>0&&Math.abs(amount*100-paise)<0.000001?paise:null;
};
const actionable=["Received","Accepted","Rejected","Ready","Completed"];
const refundStates=["sandbox_refund_pending","sandbox_partially_refunded","sandbox_refunded","sandbox_refund_review"];
const paidStates=["sandbox_paid",...refundStates];
const providerId=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(v)?v:
 typeof v==="number"&&Number.isSafeInteger(v)&&v>0?String(v):null;
const refundResult=(row:any)=>({status:row.payment_status.toUpperCase(),verified:false,history_checked:true,refunded_paise:row.sandbox_refunded_paise,draft_id:row.id});
// Only a complete read-only snapshot tied to the unique successful payment may
// advance refund evidence. No create-refund API is called by this endpoint.
async function refundSnapshot(orderId:string,expected:number,headers:Record<string,string>){
 const get=async(path:string)=>{
  const r=await fetch("https://sandbox.cashfree.com/pg/orders/"+encodeURIComponent(orderId)+path,{method:"GET",headers,redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error("Provider read failed");
  const body=await r.json();if(!Array.isArray(body)||body.length>100)throw Error("Invalid provider list");
  return body;
 };
 const refunds=await get("/refunds");
 if(!refunds.length)return {success:0,pending:0};
 const payments=await get("/payments");
 const ids=new Set<string>();let paidId:string|null=null;
 for(const p of payments){
  const id=providerId(p?.cf_payment_id);
  if(!id||ids.has(id)||p.order_id!==orderId||typeof p.payment_status!=="string")throw Error("Invalid payment proof");
  ids.add(id);
  if(p.payment_status==="SUCCESS"){
   if(paidId||p.payment_currency!=="INR"||money(p.payment_amount)!==expected)throw Error("Ambiguous paid payment");
   paidId=id;
  }
 }
 if(!paidId)throw Error("Missing paid payment proof");
 const seen=new Set<string>(),merchantSeen=new Set<string>();let success=0,pending=0;
 for(const r of refunds){
  const id=providerId(r?.cf_refund_id),paymentId=providerId(r?.cf_payment_id),merchantId=providerId(r?.refund_id),amount=money(r?.refund_amount);
  if(!id||seen.has(id)||(merchantId&&merchantSeen.has(merchantId))||!paymentId||!ids.has(paymentId)||
    r.order_id!==orderId||r.refund_currency!=="INR"||amount===null||amount>expected||
    !["SUCCESS","PENDING","ONHOLD","FAILED","CANCELLED"].includes(r.refund_status))throw Error("Invalid or duplicate refund proof");
  seen.add(id);if(merchantId)merchantSeen.add(merchantId);
  // Automatic refunds of other unsuccessful attempts are not a refund of this sale.
  if(paymentId!==paidId)continue;
  if(r.refund_status==="SUCCESS")success+=amount;
  if(["PENDING","ONHOLD"].includes(r.refund_status))pending+=amount;
  if(!Number.isSafeInteger(success+pending)||success+pending>expected)throw Error("Refund total exceeds paid amount");
 }
 return {success,pending};
}

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const auth=req.headers.get("authorization")||"";if(!auth.startsWith("Bearer "))return reply({error:"Login required"},401);
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});
 const {data:{user}}=await userClient.auth.getUser();if(!user)return reply({error:"Invalid login"},401);
 const {draft_id,history_only}=await req.json().catch(()=>({}));if(typeof draft_id!=="string"||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(draft_id))return reply({error:"Invalid draft"},400);
 const admin=createClient(url,service);
 const read=()=>admin.from("bite_sandbox_order_drafts").select(columns).eq("id",draft_id).eq("customer_id",user.id).maybeSingle();
 const {data:draft,error:readError}=await read();
 if(readError)return reply({error:"Sandbox draft unavailable"},503);
 if(!draft||draft.id!==draft_id||draft.customer_id!==user.id)return reply({error:"Draft not found"},404);
 const expected=money(draft.payable_amount);
 if(expected===null||!Number.isSafeInteger(draft.sandbox_refunded_paise)||draft.sandbox_refunded_paise<0||draft.sandbox_refunded_paise>expected||!Number.isSafeInteger(draft.sandbox_refund_revision)||draft.sandbox_refund_revision<0)return reply({error:"Invalid sandbox draft amount or refund evidence"},409);
 if(history_only===true&&!paidStates.includes(draft.payment_status))return reply({error:"Only verified test orders can refresh refund history"},409);
 if(draft.payment_status==="sandbox_refunded")return draft.sandbox_refunded_paise===expected?reply(refundResult(draft)):reply({error:"Invalid recorded refund"},409);
 const app=Deno.env.get("CASHFREE_TEST_APP_ID"),secret=Deno.env.get("CASHFREE_TEST_SECRET_KEY");if(!app||!secret)return reply({error:"Sandbox credentials unavailable"},503);
 const cfId="bite_draft_"+draft.id.replaceAll("-","");
 const headers={"x-api-version":"2023-08-01","x-client-id":app,"x-client-secret":secret};
 let res:Response;
 try{res=await fetch("https://sandbox.cashfree.com/pg/orders/"+encodeURIComponent(cfId),{method:"GET",headers,redirect:"error",signal:AbortSignal.timeout(12000)});}
 catch{return reply({error:"Sandbox verification temporarily unavailable"},502);}
 if(res.status===404)return reply({status:"NOT_CREATED",verified:false});
 if(!res.ok)return reply({error:"Cashfree verification failed"},502);
 const cf=await res.json().catch(()=>null);
 if(!cf||typeof cf!=="object"||cf.order_id!==cfId||cf.order_currency!=="INR"||money(cf.order_amount)!==expected)return reply({error:"Payment amount or identity mismatch"},409);
 if(typeof cf.order_status!=="string"||!cf.order_status.trim())return reply({error:"Invalid sandbox provider status"},502);
 if(cf.order_status!=="PAID")return reply({status:cf.order_status,verified:false});
 let snapshot;
 try{snapshot=await refundSnapshot(cfId,expected,headers);}
 catch{return reply({error:"Sandbox refund proof unavailable; check the same order again"},502);}
 if(snapshot.success<draft.sandbox_refunded_paise)return reply({error:"Refund evidence changed; requires review"},409);
 if(snapshot.success>0||snapshot.pending>0||refundStates.includes(draft.payment_status)){
  // Once a refund was observed, never reopen fulfillment on an empty/stale list.
  // An unresolved or cancelled pending refund is held for review, not called paid.
  const state=snapshot.success===expected?"sandbox_refunded":snapshot.pending>0?"sandbox_refund_pending":
   snapshot.success>0?"sandbox_partially_refunded":"sandbox_refund_review";
  if(draft.payment_status===state&&draft.sandbox_refunded_paise===snapshot.success){
   const {data:latest,error:latestError}=await read();
   if(latestError||!latest||latest.id!==draft.id||latest.customer_id!==user.id||money(latest.payable_amount)!==expected||latest.payment_status!==state||latest.sandbox_refund_revision!==draft.sandbox_refund_revision||latest.sandbox_refunded_paise!==snapshot.success)
    return reply({error:"Sandbox refund state changed; refresh same order"},409);
   return reply(refundResult(latest));
  }
  const {data:updated,error:updateError}=await admin.from("bite_sandbox_order_drafts")
   .update({payment_status:state,sandbox_refunded_paise:snapshot.success,sandbox_refund_revision:draft.sandbox_refund_revision+1})
   .eq("id",draft.id).eq("customer_id",user.id).eq("payable_amount",draft.payable_amount)
   .eq("payment_status",draft.payment_status).eq("sandbox_refunded_paise",draft.sandbox_refunded_paise)
   .eq("sandbox_refund_revision",draft.sandbox_refund_revision).select(columns).maybeSingle();
  if(updateError)return reply({error:"Sandbox refund state could not be recorded"},503);
  if(!updated||updated.id!==draft.id||updated.customer_id!==user.id||money(updated.payable_amount)!==expected||
    updated.payment_status!==state||updated.sandbox_refunded_paise!==snapshot.success||updated.sandbox_refund_revision!==draft.sandbox_refund_revision+1)
    return reply({error:"Sandbox refund state changed; refresh same order"},409);
  return reply(refundResult(updated));
 }
 const confirmed=(row:any)=>row?.id===draft.id&&row?.customer_id===user.id&&money(row?.payable_amount)===expected&&row?.payment_status==="sandbox_paid"&&actionable.includes(row?.fulfillment_status);
 if(history_only===true||confirmed(draft)){
  const {data:latest,error:latestError}=await read();
  if(latestError||!confirmed(latest)||latest.sandbox_refund_revision!==draft.sandbox_refund_revision||latest.sandbox_refunded_paise!==0)
   return reply({error:"Test order state changed; refresh same order"},409);
  return reply({status:"SANDBOX_PAID",verified:true,history_checked:true,draft_id:draft.id});
 }
 // Repair a paid-but-awaiting draft or record a new verified payment in one
 // conditional update. Never rewind a concurrently accepted/completed order.
 if(!confirmed(draft)){
  if(draft.fulfillment_status!=="Awaiting Payment"||!["unpaid","pending","failed","sandbox_paid"].includes(draft.payment_status))return reply({error:"Sandbox draft state requires review"},409);
  const {data:updated,error:updateError}=await admin.from("bite_sandbox_order_drafts")
   .update({payment_status:"sandbox_paid",fulfillment_status:"Received"})
   .eq("id",draft.id).eq("customer_id",user.id).eq("payable_amount",draft.payable_amount)
   .eq("payment_status",draft.payment_status).eq("sandbox_refund_revision",draft.sandbox_refund_revision).eq("fulfillment_status","Awaiting Payment").select(columns).maybeSingle();
  if(updateError)return reply({error:"Could not record sandbox payment and owner queue"},503);
  if(!confirmed(updated)){
   const {data:current,error:currentError}=await read();
   if(currentError||!confirmed(current))return reply({error:"Sandbox payment state not confirmed; verify same draft again"},503);
  }
 }
 const {data:latest,error:latestError}=await read();
 if(latestError||!confirmed(latest)||latest.sandbox_refund_revision!==draft.sandbox_refund_revision||latest.sandbox_refunded_paise!==0)
  return reply({error:"Sandbox payment state changed; verify same draft again"},409);
 return reply({status:"SANDBOX_PAID",verified:true,history_checked:true,draft_id:draft.id});
});
