import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.49.8";
import {createPaidCashfreeAdapter} from "../_shared/paid-subscription-cashfree.mjs";
import {createReconciliationHandler} from "./handler.mjs";
const env=(k:string)=>Deno.env.get(k);
const client=()=>createClient(env("SUPABASE_URL")??"",env("SUPABASE_SERVICE_ROLE_KEY")??"",{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(createReconciliationHandler({
 adapter:createPaidCashfreeAdapter({env}),
 authorize:async(args:Record<string,unknown>)=>await client().rpc("bite_verify_subscription_dispatch",args),
 loadBatch:async()=>await client().rpc("bite_pending_subscription_reconciliation"),
 record:async(args:Record<string,unknown>)=>await client().rpc("bite_record_paid_subscription",args),
 close:async(args:Record<string,unknown>)=>await client().rpc("bite_close_unpaid_subscription",args),
 observe:async(args:Record<string,unknown>)=>await client().rpc("bite_observe_subscription_reconciliation",args)
}));
