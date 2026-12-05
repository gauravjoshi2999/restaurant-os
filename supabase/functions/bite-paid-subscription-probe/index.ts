import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.49.8";
import {createGatewayProbe} from "./handler.mjs";
const env=(k:string)=>Deno.env.get(k);
Deno.serve(createGatewayProbe({env,authorize:async(args:Record<string,unknown>)=>{
 const sb=createClient(env("SUPABASE_URL")??"",env("SUPABASE_SERVICE_ROLE_KEY")??"",{auth:{persistSession:false,autoRefreshToken:false}});
 return await sb.rpc("bite_verify_subscription_dispatch",args);
}}));
