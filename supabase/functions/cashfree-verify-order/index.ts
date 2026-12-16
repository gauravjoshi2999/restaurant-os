import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.49.8";
import {webOrigin,rejectOrigin,LEGACY_ORIGIN} from "../_shared/bite-web-origin.mjs";
import {verifyLegacyCashfree} from "../_shared/legacy-cashfree-guard.mjs";
Deno.serve(async req=>{
 const origin=webOrigin(req,Deno.env.get("BITE_VERIFIED_PAGES_ORIGIN"));
 if(!origin)return rejectOrigin();
 const headers={"content-type":"application/json","cache-control":"no-store","vary":"Origin","access-control-allow-origin":origin,"access-control-allow-headers":"authorization, apikey, content-type, x-client-info, x-supabase-api-version","access-control-allow-methods":"POST, OPTIONS"};
 const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 if(origin!==LEGACY_ORIGIN&&Deno.env.get("BITE_DURABLE_CHECKOUT_GUARD_ENABLED")!=="true")return json({error:"Website payment safety gate not enabled",status:"payment_check_required"},503);
 const auth=req.headers.get("authorization")||"";
 if(!auth.startsWith("Bearer "))return json({error:"Authentication required"},401);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return json({error:"Server configuration unavailable"},503);
 const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});
 const {data:{user},error}=await userClient.auth.getUser();if(error||!user)return json({error:"Invalid session"},401);
 let payload;try{payload=await req.json()}catch{return json({error:"Invalid JSON"},400)}
 const r=await verifyLegacyCashfree({db:createClient(url,service),orderId:payload?.order_id,customerId:user.id,providerFetch:fetch,appId:Deno.env.get("CASHFREE_APP_ID"),secret:Deno.env.get("CASHFREE_SECRET_KEY")});
 return json(r.body,r.http);
});
