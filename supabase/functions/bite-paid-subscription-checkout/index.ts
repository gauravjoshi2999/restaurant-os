import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.49.8";
import {createPaidCashfreeAdapter} from "../_shared/paid-subscription-cashfree.mjs";
import {createPaidCheckoutHandler} from "./handler.mjs";
const env=(name:string)=>Deno.env.get(name);
const url=env("SUPABASE_URL")??"";
Deno.serve(createPaidCheckoutHandler({
 env,adapter:createPaidCashfreeAdapter({env}),
 async authenticate(authorization:string){
  const client=createClient(url,env("SUPABASE_ANON_KEY")??"",{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await client.auth.getUser();
  return error?null:data.user?.id??null;
 },
 async prepare(args:Record<string,unknown>){
  const client=createClient(url,env("SUPABASE_SERVICE_ROLE_KEY")??"",{auth:{persistSession:false,autoRefreshToken:false}});
  return await client.rpc("bite_prepare_paid_subscription_checkout",args);
 }
}));
