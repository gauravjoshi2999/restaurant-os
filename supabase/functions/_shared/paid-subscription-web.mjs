// Existing property, Owner and provider guards remain authoritative.
// Origin routing is not an identity/entitlement check. The live Pages sales switch
// defaults closed and does not prevent verification of an existing attempt.
import { LEGACY_ORIGIN, webOrigin } from "./bite-web-origin.mjs";

export function subscriptionWebHeaders(request,env){
 const origin=webOrigin(request,env('BITE_VERIFIED_PAGES_ORIGIN'));
 if(!origin)return null;
 return {'access-control-allow-origin':origin,
  'access-control-allow-headers':'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'access-control-allow-methods':'POST, OPTIONS','cache-control':'no-store','vary':'Origin'};
}

export function paidSubscriptionSalesAvailable(origin,env){
 return env('BITE_SUBSCRIPTION_LIVE_SALES_ENABLED')==='true'
  && !!env('BITE_SUBSCRIPTION_CASHFREE_LIVE_APP_ID') && !!env('BITE_SUBSCRIPTION_CASHFREE_LIVE_SECRET_KEY')
  && (origin===LEGACY_ORIGIN||env('BITE_SUBSCRIPTION_PAGES_SALES_ENABLED')==='true');
}
