const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const html=fs.readFileSync('customer.html','utf8');
const source=html.split('// BITE CHECKOUT PAYMENT START')[1].split('// BITE CHECKOUT PAYMENT END')[0];
function setup(options={}){
 const calls=[],nodes={};
 let restaurantApproved=options.confirmationOnly!==true;
 const values={checkoutName:'Test customer',checkoutPhone:'9999999999',savedAddress:'saved-address',addressPostal:'313324',customerNote:'',...options.values};
 const element=id=>nodes[id]??=( {value:values[id]||'',dataset:{},disabled:false,textContent:'',remove(){},setAttribute(){},classList:{add(){},remove(){},toggle(){}}});
 const verify=[...(options.verify||[{status:'activated',order_id:'verified-order'}])];
 let displayedOrders=0,writes=0,returnedToMenu=0;
 const db={upsert:async()=>{writes++;return{};},select:()=>db,eq:()=>db,single:async()=>({data:{postal_code:options.savedPostal||'313324'}}),update:()=>{writes++;return db;},then:resolve=>resolve({})};
 const context={
  window:{matchMedia:()=>({matches:!!options.mobile}),BiteOrderConfirmation:{
   watch(){},view:()=>restaurantApproved?{state:'approved',label:'Confirmed'}:{state:'pending',label:'Restaurant confirmation · 02:59'},
   async request(sb,id){calls.push({kind:'confirmation',id});return {intent_id:id,state:'pending'};},
   async assertApproved(){if(!restaurantApproved)throw Error('Restaurant confirmation ka wait karein.');},
   async cancel(){return{state:'cancelled'};},stop(){}
  }},checkoutRequestKey:null,appliedCheckoutCoupon:null,checkoutQuotedTotal:150,crypto:{randomUUID:()=>'request-key-1'},
  $:element,document:{querySelectorAll:()=>[]},BITE_SANDBOX_CHECKOUT:!!options.sandbox,
  sb:{auth:{getSession:async()=>({data:{session:{user:{id:'test-customer'}}}})},from:()=>db,rpc:async(name,args)=>{calls.push({kind:'rpc',name,args});return{data:'checkout-1'};},functions:{invoke:async(name,args)=>{
   calls.push({kind:'function',name,args});
   if(name==='bite-live-create-session'&&args.body.action==='readiness')return options.unavailable?{error:{message:'disabled'}}:{data:{ready:true,provider:'cashfree',environment:'production'}};
   if(name==='bite-live-create-session'&&options.rejectedSession)return{error:{context:{json:async()=>({status:options.rejectedSession})}}};
   if(name==='bite-live-create-session'||name==='cashfree-sandbox-draft-checkout')return{data:{payment_session_id:'test-session',amount:options.paymentAmount??150,currency:'INR',issued_at:new Date().toISOString(),expires_at:new Date(Date.now()+20*60*1000).toISOString()}};
   if(name==='bite-live-verify-checkout'){const result=verify.shift()||{status:'awaiting_payment'};return result.error?{error:{message:'network'}}:{data:result};}
   if(name==='bite-live-cancel-checkout'&&options.cancelResult)return{data:options.cancelResult};
   if(name==='cashfree-sandbox-verify-draft')return{data:{verified:true}};
   throw Error('Unexpected API '+name);
  }}},
  Cashfree:({mode})=>({checkout:async args=>{calls.push({kind:'sdk',mode,args});if(options.sdkThrows)throw Error('Window closed');return{paymentDetails:{paymentStatus:'SUCCESS'}};}}),
  checkoutMode:()=>options.delivery?'delivery':'pickup',cartEntries:()=>[['dish-1',1]],cartInstructionSnapshot:()=>({note:values.customerNote||'',tooLong:!!options.overlongInstructions}),getCheckoutDeliveryZone:async()=>{if(options.outsideArea)throw Error('Outside delivery area');},
  activeRestaurant:{id:'restaurant-1'},checkoutAddresses:[],addressPin:null,cart:{'dish-1':1},renderCart(){},closeCheckoutAndReturnToMenu(){returnedToMenu++;},showCustomerView(){displayedOrders++;},loadMyOrders:async()=>{},
  localStorage:{setItem(){}},biteRefreshSandboxStatus(){},Date,console
 };
 vm.createContext(context);vm.runInContext(source,context);
 return {context,calls,nodes,element,get writes(){return writes;},get displayedOrders(){return displayedOrders;},get returnedToMenu(){return returnedToMenu;},
  submit:async()=>{
   const before=vm.runInContext('pendingLiveCheckout?.id||null',context);
   await context.submitCustomerOrder();
   const after=vm.runInContext('pendingLiveCheckout?.id||null',context);
   // Existing Cashfree tests fast-forward a *separately verified owner approval*;
   // dedicated tests below exercise the real two-click owner-confirmation gate.
   if(!options.confirmationOnly&&!options.sandbox&&!before&&after)await context.submitCustomerOrder();
  },
  approve:()=>{restaurantApproved=true;context.syncCheckoutPaymentButton();},
  expireApproval:()=>{restaurantApproved=false;context.syncCheckoutPaymentButton();},
  refresh:()=>context.refreshCheckoutPaymentReadiness()};
}
test('new customer request waits for restaurant and does not invoke payment provider',async()=>{
 const t=setup({confirmationOnly:true});await t.submit();
 assert.equal(t.calls.filter(x=>x.kind==='rpc').length,1);
 assert.equal(t.calls.filter(x=>x.kind==='confirmation').length,1);
 assert.equal(t.calls.filter(x=>x.kind==='sdk').length,0);
 assert.equal(t.calls.filter(x=>x.name==='bite-live-create-session'&&!x.args?.body?.action).length,0);
 assert.equal(t.element('placeOrderBtn').disabled,true);
 t.approve();
 assert.equal(t.element('placeOrderBtn').disabled,false);
 await t.submit();
 assert.equal(t.calls.filter(x=>x.kind==='sdk').length,1);
});
test('production mobile checkout stays in Bite modal with a freshly issued session',async()=>{
 const t=setup({mobile:true});await t.submit();
 const sdk=t.calls.find(x=>x.kind==='sdk');
 assert.equal(sdk.mode,'production');
 assert.equal(sdk.args.redirectTarget,'_modal','Android Chrome must not strand customers on an old external Cashfree tab');
 assert.equal(t.displayedOrders,1);
});
test('expired payment session is withheld from the SDK even if backend returns it',async()=>{
 const t=setup({mobile:true});
 const fn=t.context.sb.functions.invoke;
 t.context.sb.functions.invoke=async(name,args)=>{
  const res=await fn(name,args);
  if(name==='bite-live-create-session'&&!args.body.action&&res.data?.payment_session_id){
   res.data.expires_at=new Date(Date.now()+1000).toISOString();
  }
  return res;
 };
 await t.submit();
 assert.equal(t.calls.some(x=>x.kind==='sdk'),false,'expired token may not be opened');
});
test('normal checkout unlocks only after authenticated production readiness',async()=>{
 const t=setup();t.context.syncCheckoutPaymentButton();assert.equal(t.element('placeOrderBtn').disabled,true);
 assert.equal(await t.refresh(),true);assert.equal(t.element('placeOrderBtn').disabled,false);assert.equal(t.element('placeOrderBtn').textContent,'Request restaurant confirmation');
});
test('provider unavailable blocks every profile, address, checkout and SDK write',async()=>{
 const t=setup({unavailable:true});await t.submit();assert.equal(t.writes,0);assert.equal(t.calls.filter(c=>c.kind==='rpc'||c.kind==='sdk').length,0);assert.equal(t.element('placeOrderBtn').disabled,true);
});
test('overlong dish instructions block checkout before any profile, order or payment write',async()=>{
 const t=setup({overlongInstructions:true});await t.submit();
 assert.equal(t.writes,0);
 assert.equal(t.calls.some(c=>c.kind==='rpc'||c.kind==='sdk'),false);
 assert.match(t.element('checkoutError').textContent,/500 characters/);
});
test('outside delivery area cannot prepare a payment or write customer data',async()=>{
 const t=setup({delivery:true,outsideArea:true});await t.submit();assert.equal(t.writes,0);assert.equal(t.calls.some(c=>c.kind==='rpc'||c.kind==='sdk'),false);assert.match(t.element('checkoutError').textContent,/Outside delivery area/);
});
test('normal link uses a priced intent and server verification before showing an order',async()=>{
 const t=setup();await t.submit();assert.equal(t.calls.find(c=>c.kind==='rpc').name,'bite_prepare_checkout_v2');assert.equal(t.calls.find(c=>c.kind==='sdk').mode,'production');assert.equal(t.calls.some(c=>c.name==='bite-live-verify-checkout'),true);assert.equal(t.displayedOrders,1);
});
test('SDK success alone cannot create a paid-order success screen',async()=>{
 const t=setup({verify:[{status:'awaiting_payment'}]});await t.submit();assert.equal(t.displayedOrders,0);assert.equal(t.element('placeOrderBtn').textContent,'Check payment status');assert.equal(t.returnedToMenu,1,'unpaid Cashfree returns directly to menu without checkout overlay');
});
test('an uncertain verification retry checks the same intent without taking another payment',async()=>{
 const t=setup({verify:[{error:true},{status:'activated',order_id:'verified-order'}]});await t.submit();assert.equal(t.element('placeOrderBtn').textContent,'Check payment status');await t.submit();assert.equal(t.calls.filter(c=>c.kind==='rpc').length,1);assert.equal(t.calls.filter(c=>c.kind==='sdk').length,1);assert.equal(t.displayedOrders,1);
});
test('expired SDK session is consumed once; subsequent click checks provider before a new attempt',async()=>{
 const t=setup({sdkThrows:true,verify:[{status:'awaiting_payment'},{status:'awaiting_payment'},{status:'activated',order_id:'verified-order'}]});
 await t.submit();
 assert.equal(vm.runInContext('pendingLiveCheckout?.session',t.context),null,'SDK session must be consumed before redirect');
 assert.equal(t.element('placeOrderBtn').textContent,'Check payment status');
 await t.submit();
 assert.equal(t.calls.filter(c=>c.kind==='sdk').length,1,'status check never pays again');
 assert.equal(t.calls.filter(c=>c.kind==='rpc').length,1);
 await t.submit();
 assert.equal(t.calls.filter(c=>c.kind==='sdk').length,1,'verified payment must not reopen previous session');
 assert.equal(t.displayedOrders,1);
});

test('stale production checkout cannot launch Cashfree SDK even when verification is still awaiting',async()=>{
 const t=setup({verify:[{status:'awaiting_payment'}]});
 vm.runInContext("pendingLiveCheckout={id:'checkout-1',restaurantId:'restaurant-1',intentCreatedAt:new Date(Date.now()-25*60*1000).toISOString(),session:'old-sdk-token',started:true,verifyOnly:false,expectedAmount:150}",t.context);
 await t.submit();
 assert.equal(t.calls.filter(c=>c.kind==='sdk').length,0);
 assert.equal(t.calls.filter(c=>c.kind==='function'&&c.name==='bite-live-create-session'&&!c.args.body.action).length,0);
 assert.match(t.element('checkoutError').textContent,/15 minute se purana/);
});
test('rapid repeated clicks cannot create two checkout intents',async()=>{
 const t=setup();await Promise.all([t.submit(),t.submit()]);assert.equal(t.calls.filter(c=>c.kind==='rpc').length,1);
});
test('explicit sandbox checkout stays isolated from production and restaurant success UI',async()=>{
 const t=setup({sandbox:true});await t.submit();assert.equal(t.writes,0,'Sandbox must not save profile/address data');assert.equal(t.calls.find(c=>c.kind==='rpc').name,'create_bite_sandbox_order_draft');assert.equal(t.calls.find(c=>c.kind==='sdk').mode,'sandbox');assert.equal(t.calls.some(c=>(c.name||'').startsWith('bite-live-')),false);assert.equal(t.displayedOrders,0);
});
async function readinessRequest(options={}){
 let handler,reads=0,providerCalls=0;
 const env={BITE_LIVE_CHECKOUT_ENABLED:'true',SUPABASE_URL:'https://example.supabase.co',SUPABASE_ANON_KEY:'test-anon',SUPABASE_SERVICE_ROLE_KEY:'test-service',CASHFREE_APP_ID:'test-app',CASHFREE_SECRET_KEY:'test-secret',...options.env};
 const raw=fs.readFileSync('supabase/functions/bite-live-create-session/index.ts','utf8').replace(/^import .*;\n/gm,'');
 const code=stripTypeScriptTypes(raw,{mode:'strip'});
 const context={...require('../supabase/functions/_shared/bite-web-origin.mjs'),...require('../supabase/functions/_shared/live-checkout-durable.mjs'),Deno:{env:{get:key=>env[key]},serve:fn=>handler=fn},createClient:()=>({auth:{getUser:async()=>({data:{user:options.invalidUser?null:{id:'test-user'}},error:options.invalidUser?Error('invalid'):null})},from:()=>{reads++;throw Error('Readiness must not access checkout rows');}}),fetch:async()=>{providerCalls++;throw Error('Readiness must not call provider');},Response,Date,JSON,Number,String,Math};
 vm.createContext(context);vm.runInContext(code,context);
 const response=await handler(new Request('https://example.test',{method:'POST',headers:{authorization:'Bearer test-user-token'},body:JSON.stringify({action:'readiness'})}));
 return {status:response.status,body:await response.json(),reads,providerCalls};
}
test('backend readiness authenticates and returns no credentials or business data',async()=>{
 const result=await readinessRequest();assert.equal(result.status,200);assert.deepEqual(result.body,{ready:true,provider:'cashfree',environment:'production'});assert.equal(result.reads,0);assert.equal(result.providerCalls,0);
});
test('backend readiness retains the enabled flag, valid-user and configured-key gates',async()=>{
 assert.equal((await readinessRequest({env:{BITE_LIVE_CHECKOUT_ENABLED:'false'}})).status,503);
 assert.equal((await readinessRequest({invalidUser:true})).status,401);
 assert.equal((await readinessRequest({env:{CASHFREE_SECRET_KEY:''}})).status,503);
});

test('a server price change requires reviewing the new total before any SDK payment',async()=>{
 const t=setup({paymentAmount:170});await t.submit();assert.equal(t.calls.filter(c=>c.kind==='sdk').length,0);assert.match(t.element('checkoutError').textContent,/Updated total ₹170/);assert.match(t.element('placeOrderBtn').textContent,/Pay updated total/);
 await t.submit();assert.equal(t.calls.filter(c=>c.kind==='sdk').length,1);assert.equal(t.calls.filter(c=>c.kind==='rpc').length,1);
});

test('sandbox refuses a new delivery address before any persistent write or payment request',async()=>{
 const t=setup({sandbox:true,delivery:true,values:{savedAddress:'new'}});await t.submit();assert.equal(t.writes,0);assert.equal(t.calls.length,0);assert.match(t.element('checkoutError').textContent,/saved address/);
});
test('live checkout refuses an altered saved-address PIN before any profile, address or order write',async()=>{
 const t=setup({delivery:true,savedPostal:'313399'});
 await t.submit();
 assert.equal(t.writes,0,'PIN mismatch must not silently mutate saved delivery address or contact profile');
 assert.equal(t.calls.filter(c=>c.kind==='rpc'||c.kind==='sdk').length,0,'No checkout intent or Cashfree attempt');
 assert.match(t.element('checkoutError').textContent,/original PIN/);
 assert.match(t.element('checkoutError').textContent,/saved address was not changed/i);
});
test('live checkout accepts a matching saved PIN without updating address data',async()=>{
 const t=setup({delivery:true,savedPostal:'313324'});
 await t.submit();
 const rpc=t.calls.find(c=>c.kind==='rpc');
 assert.equal(rpc?.args?.p_address_id,'saved-address');
 assert.equal(t.writes,1,'Only the existing contact profile upsert is permitted; no address UPDATE');
});
test('checkout no longer updates the saved address postal code as a side effect',()=>{
 assert.doesNotMatch(source,/\.update\(\{postal_code:enteredPin/);
 assert.match(source,/selectedSavedAddressId/);
 assert.match(source,/Saved address original PIN does not match/);
});

test('sandbox cannot rewrite the PIN of a saved address',async()=>{
 const t=setup({sandbox:true,delivery:true,savedPostal:'313399'});await t.submit();assert.equal(t.writes,0);assert.equal(t.calls.length,0);assert.match(t.element('checkoutError').textContent,/original PIN/);
});
test('sandbox cannot resume a pre-existing live intent or invoke the production SDK',async()=>{
 const t=setup({sandbox:true});vm.runInContext("pendingLiveCheckout={id:'live-original',session:'production-session',started:true,verifyOnly:true}",t.context);await t.submit();assert.equal(t.calls.length,0);assert.equal(t.writes,0);assert.match(t.element('checkoutError').textContent,/Sandbox mode/);await assert.rejects(t.context.continueLiveCheckout(),/Sandbox mode/);assert.equal(t.calls.length,0);
});


test('status-only pending checkout recheck never launches Cashfree or creates another intent',async()=>{
 const t=setup({verify:[{status:'awaiting_payment'}]});
 vm.runInContext("pendingLiveCheckout={id:'checkout-1',restaurantId:'restaurant-1',started:true,session:null,verifyOnly:false,expectedAmount:150}",t.context);
 await t.context.checkPendingCustomerPayment();
 assert.equal(t.calls.filter(c=>c.name==='bite-live-verify-checkout').length,1);
 assert.equal(t.calls.filter(c=>c.name==='bite-live-create-session'||c.kind==='rpc'||c.kind==='sdk').length,0);
 assert.match(t.element('checkoutError').textContent,/Payment is not confirmed/);
 assert.match(t.element('checkoutError').textContent,/before paying again/i);
});

for(const status of ['session_stale','session_expiring'])test(`Cashfree ${status} switches checkout to repeatable status checks`,async()=>{
 const t=setup({rejectedSession:status,verify:[{status:'awaiting_payment'},{status:'awaiting_payment'}]});
 vm.runInContext("pendingLiveCheckout={id:'checkout-1',restaurantId:'restaurant-1',confirmationRequired:true,started:false,session:null,verifyOnly:false,expectedAmount:150}",t.context);
 await t.submit();
 assert.equal(t.element('placeOrderBtn').textContent,'Check payment status');
 assert.match(t.element('checkoutError').textContent,/Cancel old checkout/);
 await t.submit();
 t.expireApproval();
 assert.equal(t.element('placeOrderBtn').disabled,false);
 assert.equal(t.element('quickCancelCheckout').textContent,'Cancel old checkout · Start fresh');
 await t.submit();
 assert.equal(t.element('placeOrderBtn').textContent,'Check payment status');
 assert.match(t.element('checkoutError').textContent,/Cancel old checkout/);
 const sessionRequests=t.calls.filter(c=>c.name==='bite-live-create-session'&&!c.args.body.action);
 assert.equal(sessionRequests.length,1);
 assert.equal(t.calls.filter(c=>c.name==='bite-live-verify-checkout').length,2);
 assert.equal(t.calls.filter(c=>c.kind==='sdk'||c.kind==='rpc').length,0);
});

test('cancelling a stale approved session uses payment reconciliation',async()=>{
 const t=setup({rejectedSession:'session_stale',cancelResult:{status:'payment_verified'}});
 t.context.window.BiteCheckoutUX={};
 t.context.window.BiteOrderConfirmation.cancel=()=>assert.fail('Provider session must be reconciled before cancellation');
 vm.runInContext("pendingLiveCheckout={id:'checkout-1',restaurantId:'restaurant-1',confirmationRequired:true,started:false,session:null,verifyOnly:false,expectedAmount:150}",t.context);
 await t.submit();
 assert.equal(await t.context.cancelPendingCustomerCheckout({background:true}),false);
 assert.equal(t.calls.filter(c=>c.name==='bite-live-cancel-checkout').length,1);
 assert.equal(vm.runInContext('pendingLiveCheckout.id',t.context),'checkout-1');
});

test('automatic background reconciliation never reopens gateway or interrupts shopping when unpaid',async()=>{
 const t=setup({verify:[{status:'awaiting_payment'}]});
 vm.runInContext("pendingLiveCheckout={id:'checkout-1',restaurantId:'restaurant-1',started:true,session:null,verifyOnly:true}",t.context);
 await t.context.checkPendingCustomerPayment({background:true});
 assert.equal(t.calls.filter(c=>c.name==='bite-live-verify-checkout').length,1);
 assert.equal(t.calls.filter(c=>c.kind==='sdk'||c.kind==='rpc').length,0);
 assert.equal(t.displayedOrders,0);
 assert.equal(t.element('checkoutError').textContent,'');
 assert.equal(vm.runInContext('pendingLiveCheckout.verifyOnly',t.context),true);
});

test('late payment confirmation cannot erase a newly changed cart',async()=>{
 const t=setup({verify:[{status:'activated',order_id:'real-order'}]});
 vm.runInContext("pendingLiveCheckout={id:'checkout-1',restaurantId:'restaurant-1',cartSignature:'different-paid-cart',started:true,verifyOnly:true}",t.context);
 await t.context.checkPendingCustomerPayment({background:true});
 assert.equal(t.context.cart['dish-1'],1,'current shopping cart must survive late payment verification');
 assert.equal(t.displayedOrders,0,'no surprise My Orders navigation');
});
test('verified payment clears the cart only when it matches the paid snapshot',async()=>{
 const t=setup({verify:[{status:'activated',order_id:'real-order'}]});
 const signature=vm.runInContext("biteCheckoutCartSignature('restaurant-1',[['dish-1',1]])",t.context);
 vm.runInContext("pendingLiveCheckout={id:'checkout-1',restaurantId:'restaurant-1',cartSignature:"+JSON.stringify(signature)+",started:true,verifyOnly:true}",t.context);
 await t.context.checkPendingCustomerPayment({background:true});
 assert.deepEqual(Object.keys(t.context.cart),[],'matching paid cart must be cleared');
});
test('background reconciliation of paid checkout clears pending without forcing My Orders',async()=>{
 const t=setup({verify:[{status:'activated',order_id:'real-order'}]});
 vm.runInContext("pendingLiveCheckout={id:'checkout-1',restaurantId:'restaurant-1',started:true,session:null,verifyOnly:true}",t.context);
 await t.context.checkPendingCustomerPayment({background:true});
 assert.equal(t.displayedOrders,0,'no unrequested navigation during browser return');
 assert.equal(t.calls.filter(c=>c.kind==='sdk').length,0);
 assert.equal(vm.runInContext('pendingLiveCheckout',t.context),null);
});
test('server-activated pending checkout opens My Orders without new Cashfree payment',async()=>{
 const t=setup({verify:[{status:'activated',order_id:'real-order'}]});
 vm.runInContext("pendingLiveCheckout={id:'checkout-1',restaurantId:'restaurant-1',started:true,session:null,verifyOnly:false}",t.context);
 await t.context.checkPendingCustomerPayment();
 assert.equal(t.displayedOrders,1);
 assert.equal(t.calls.filter(c=>c.kind==='sdk'||c.kind==='rpc').length,0);
});
test('Start new order is immediate navigation, never gated by a bank-side cancellation await',()=>{
 assert.match(html,/function startNewOrderFromPending\(\)/);
 const begin=html.indexOf('function startNewOrderFromPending()');
 const end=html.indexOf('async function cancelPendingCustomerCheckout(',begin);
 const start=html.slice(begin,end);
 assert.match(start,/closeCheckoutAndReturnToMenu\(\)/);
 assert.match(start,/clearCustomerCart\(\)/);
 assert.match(start,/void cancelPendingCustomerCheckout\(\{background:true\}\)/);
 assert.doesNotMatch(start,/await cancelPendingCustomerCheckout/);
 assert.match(html,/\$\('bitePendingStartFresh'\)\.addEventListener\('click',startNewOrderFromPending\)/);
});
test('new cart never resumes an old Cashfree intent while payment status is unresolved',()=>{
 assert.match(html,/window\.BiteCheckoutUX\.freshCartRequested=true/);
 assert.match(html,/if\(pendingLiveCheckout&&window\.BiteCheckoutUX\?\.freshCartRequested\)/);
 assert.match(html,/Check earlier payment/);
 assert.match(html,/cancelPendingCustomerCheckout\(\{background:true\}\)/);
});
test('Cashfree return quietly verifies payment without reopening checkout',()=>{
 const handler=html.split('<script id="bite-live-checkout-return-handler">')[1].split('</script>')[0];
 assert.doesNotMatch(handler,/bitePaymentReturnStatus/,'Cashfree return must not create a second reminder');
 assert.match(handler,/renderPendingPaymentBanner/,'reuse the existing dismissible reminder');
 assert.match(handler,/finishVerifiedCheckout\(data,\{background:true\}\)/);
 assert.match(handler,/history\.replaceState\(null,''/);
 assert.doesNotMatch(handler,/createElement\('div'\)/,'return callback cannot create another payment banner');
 assert.doesNotMatch(handler,/position:fixed|Checkout:|Pay again/);
 assert.doesNotMatch(handler,/checkoutError.*textContent/,'no checkout form error changes during payment return');
 assert.doesNotMatch(handler,/Cashfree\(\{/,'Cashfree SDK must never reopen during return');
});
