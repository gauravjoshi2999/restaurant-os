import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { createPaidCashfreeAdapter } from "../_shared/paid-subscription-cashfree.mjs";
import { createPaidVerificationHandler } from "./handler.mjs";
const env=(name:string)=>Deno.env.get(name);
const url=env("SUPABASE_URL")??"";
function service(){
 return createClient(url,env("SUPABASE_SERVICE_ROLE_KEY")??"",{auth:{persistSession:false,autoRefreshToken:false}});
}
Deno.serve(createPaidVerificationHandler({
 env,adapter:createPaidCashfreeAdapter({env}),
 async subscriptionStatus(args:Record<string,unknown>){return await service().rpc("bite_paid_subscription_status",args);},
 async authenticate(authorization:string){
  const client=createClient(url,env("SUPABASE_ANON_KEY")??"",{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await client.auth.getUser();
  return error?null:data.user?.id??null;
 },
 async loadAttempt(args:Record<string,unknown>){return await service().rpc("bite_read_paid_subscription_attempt",args);},
 async record(args:Record<string,unknown>){return await service().rpc("bite_record_paid_subscription",args);},
 async close(args:Record<string,unknown>){return await service().rpc("bite_close_unpaid_subscription",args);}
}));
