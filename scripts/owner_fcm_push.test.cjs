'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const workflow=fs.readFileSync('.github/workflows/bite-android-signed-manual.yml','utf8');
const register=fs.readFileSync('supabase/functions/bite-owner-push-register/index.ts','utf8');
const dispatch=fs.readFileSync('supabase/functions/bite-owner-push-dispatch/index.ts','utf8');
test('FCM token registration requires authenticated owner membership matching restaurant',()=>{
 assert.match(register,/auth\.getUser\(/);
 assert.match(register,/eq\("user_id",user\.id\)/);
 assert.match(register,/eq\("restaurant_id",restaurantId\)/);
 assert.match(register,/eq\("role","owner"\)/);
 assert.match(register,/if\(!membership\)return respond\(\{error:/);
 assert.match(register,/onConflict:"fcm_token"/);
 assert.match(register,/action==="unregister"/);
});
test('Push dispatcher requires private secret and checks live paid-platform order before send',()=>{
 assert.match(dispatch,/BITE_PUSH_DISPATCH_SECRET/);
 assert.match(dispatch,/safeEqual\(configured,supplied\)/);
 assert.match(dispatch,/bite_verify_owner_push_dispatch/);
 assert.match(dispatch,/bite_verify_owner_push_dispatch_secret/);
 assert.match(dispatch,/db\.rpc\(verifier,\{candidate:supplied\}\)/);
 assert.match(dispatch,/FIREBASE_SERVICE_ACCOUNT_JSON/);
 assert.match(dispatch,/orders"\)/);
 assert.match(dispatch,/order_code/);
 assert.doesNotMatch(dispatch,/status,channel,is_demo,code["']/);

 assert.match(dispatch,/order\.status!=="Received"/);
 assert.match(dispatch,/order\.is_demo===true/);
 assert.match(dispatch,/finance\?\.payment_status!=="paid"/);
 assert.match(dispatch,/eq\("role","owner"\)/);
 assert.match(dispatch,/ids\.length!==1/);
 assert.match(dispatch,/service_role|SUPABASE_SERVICE_ROLE_KEY/);
 assert.doesNotMatch(dispatch,/customer_phone|customer_address|delivery_address/);
});
test('Partner token registration is voluntary, refreshes only for owner and revokes on logout',()=>{
 assert.match(html,/async function syncOwnerPushToken\(force=false\)/);
 assert.match(html,/access\.role!=='owner'/);
 assert.match(html,/auth\.session\.user\.id!==userId/);
 assert.match(html,/if\(!isCurrent\(\)\|\|authError/);
 assert.match(html,/body:\{restaurant_id:restaurantId,fcm_token:token/);
 assert.match(html,/bite-owner-push-register/);
 const logout=html.slice(html.indexOf('async function logout(){'),html.indexOf('async function loadCloudData()',html.indexOf('async function logout(){')));
 assert.match(logout,/action:'unregister'/);
 assert.match(logout,/push\.disable\(\)/);
 assert.match(logout,/sb\.auth\.signOut\(\)/);
});
test('Signed APK build never includes FCM without explicit Firebase config secret',()=>{
 assert.match(workflow,/patch_bite_fcm\.py/);
 assert.match(workflow,/BITE_FIREBASE_GOOGLE_SERVICES_JSON_BASE64:.*secrets\./);
 assert.doesNotMatch(workflow,/FIREBASE_SERVICE_ACCOUNT_JSON/);
});

const pushTest=fs.readFileSync('supabase/functions/bite-owner-push-test/index.ts','utf8');
test('Lock-screen push test is owner authenticated, rate-limited and contains no fake order',()=>{
 assert.match(pushTest,/auth\.getUser\(token\)/);
 assert.match(pushTest,/owners\.length!==1/);
 assert.match(pushTest,/owners\[0\]\.user_id!==user\.id/);
 assert.match(pushTest,/last_test_at/);
 assert.match(pushTest,/EdgeRuntime\.waitUntil/);
 assert.match(pushTest,/setTimeout\(resolve,8000\)/);
 assert.match(pushTest,/test notification/);
 assert.doesNotMatch(pushTest,/orders"\)/);
});
test('Owner Overview hides diagnostic push controls while backend push remains intact',()=>{
 const overview=html.split('<section class="page active" id="overview">')[1].split('<section class="page" id="orders">')[0];
 assert.match(overview,/id="ownerPriorityOrders"/);
 assert.doesNotMatch(overview,/Test alert|Test lock-screen push|Notification sound settings|id="orderSoundToggle"/);
 assert.match(html,/sb\.functions\.invoke\('bite-owner-push-test'/);
 assert.match(html,/function sendOwnerOrderNotification\(order,restaurant\)/);
});

test('Repeated push test shows cooldown rather than blaming Firebase or owner login',()=>{
 assert.match(pushTest,/code:"test_cooldown"/);
 assert.match(pushTest,/retry_after_seconds:retryAfterSeconds/);
 assert.match(pushTest,/No registered Bite Partner device/);
 const testHandler=html.slice(html.indexOf('async function testOwnerLockScreenPush(){'),html.indexOf('function testOwnerOrderAlert(){'));
 assert.match(testHandler,/ownerPushTestSending/);
 assert.match(testHandler,/status===429/);
 assert.match(testHandler,/ownerPushTestCooldownUntil/);
 assert.match(testHandler,/refreshOwnerPushTestButton/);
 assert.doesNotMatch(testHandler,/Push test send nahi hua\. Firebase\/owner login check karein/);
});

const androidPatch=fs.readFileSync('android-app/patch_bite_fcm.py','utf8');
test('Action-ready FCM is gated to new APK; older APKs keep background notifications',()=>{
 assert.match(dispatch,/supports_order_actions/);
 assert.match(dispatch,/nativeActions=device.supports_order_actions===true/);
 assert.match(dispatch,/data:dataFields/);
 assert.match(dispatch,/event_type:prepaidApproved\?"bite_payment_confirmed":"bite_order"/);
 assert.match(register,/supports_order_actions:supportsActions/);
});
test('Android notification buttons open Partner and require unlock + owner verification',()=>{
 assert.match(androidPatch,/setAuthenticationRequired\(true\)/);
 assert.match(androidPatch,/activityIntent\(id,restaurant,"Accepted"\)/);
 assert.match(androidPatch,/activityIntent\(id,restaurant,"Rejected"\)/);
 assert.match(androidPatch,/consumeOrderAction/);
 assert.match(androidPatch,/setIntent\(intent\)/);
 assert.match(html,/bite_owner_notification_order_action/);
 assert.match(html,/pending.restaurant_id!==access.restaurantId/);
 assert.match(html,/Reject reason likhna zaroori hai/);
});

test('Real order push uses the actual orders.order_code field (not nonexistent code)',()=>{
 assert.match(dispatch,/\.select\("id,restaurant_id,status,channel,is_demo,order_code"\)/);
 assert.doesNotMatch(dispatch,/is_demo,code"/);
 assert.match(dispatch,/\.eq\("id",ev\.order_id\)\.eq\("restaurant_id",ev\.restaurant_id\)/);
 assert.match(dispatch,/order\.status!=="Received"/,'Older completed orders must never fire again');
 assert.match(dispatch,/finance\?\.payment_status!=="paid"/,'Unpaid orders cannot trigger owner push');
});

function pushSyncHarness(){
 const start=html.indexOf('let ownerPushToken=null'),end=html.indexOf("document.addEventListener('visibilitychange'",start);
 assert(start>0&&end>start,'Actual native token-sync function remains extractable');
 let session=async()=>({data:{session:{user:{id:'owner-a'}}},error:null}),enable=async()=>({token:'synthetic-fcm-token-'.repeat(3),supports_order_actions:true}),register=async()=>({data:{registered:true},error:null});
 const calls=[],context={currentUser:{id:'owner-a'},access:{role:'owner',restaurantId:'restaurant-a',property:{id:'property-a'}},Date,console:{warn(){}},window:{Capacitor:{Plugins:{BiteOwnerPush:{enable:async()=>{calls.push({kind:'enable'});return enable();}}}}},sb:{auth:{getSession:async()=>{calls.push({kind:'session'});return session();}},functions:{invoke:async(name,args)=>{calls.push({kind:'register',name,args:JSON.parse(JSON.stringify(args))});return register();}}}};
 vm.runInNewContext(html.slice(start,end)+'\n;globalThis.readPushSyncState=()=>({token:ownerPushToken,restaurantId:ownerPushRestaurantId,busy:ownerPushSyncBusy,lastSync:lastOwnerPushSync});',context);
 return{context,calls,setSession:fn=>session=fn,setEnable:fn=>enable=fn,setRegister:fn=>register=fn};
}
function pushDeferred(){let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};}
test('actual native sync cannot register after user, restaurant, property or Owner-role changes during session/enable await',async()=>{
 const changes=[c=>{c.currentUser={id:'owner-b'};},c=>{c.access.restaurantId='restaurant-b';},c=>{c.access.property.id='property-b';},c=>{c.access.role='manager';}];
 for(const stage of ['session','enable'])for(const change of changes){
  const h=pushSyncHarness(),wait=pushDeferred();if(stage==='session')h.setSession(()=>wait.promise);else h.setEnable(()=>wait.promise);
  const pending=h.context.syncOwnerPushToken(true);await Promise.resolve();await Promise.resolve();change(h.context);
  wait.resolve(stage==='session'?{data:{session:{user:{id:'owner-a'}}},error:null}:{token:'synthetic-fcm-token-'.repeat(3),supports_order_actions:true});
  assert.equal(await pending,false,stage);assert.equal(h.calls.filter(c=>c.kind==='register').length,0,stage+' must not send register');
  if(stage==='session')assert.equal(h.calls.filter(c=>c.kind==='enable').length,0,'stale session must not enable native push');
  assert.equal(h.context.readPushSyncState().token,null);assert.equal(h.context.readPushSyncState().busy,false);
 }
});
test('actual native sync uses captured outlet and never records token state from a stale registration response',async()=>{
 const h=pushSyncHarness(),wait=pushDeferred();h.setRegister(()=>wait.promise);const pending=h.context.syncOwnerPushToken(true);
 for(let i=0;i<8&&!h.calls.some(c=>c.kind==='register');i++)await Promise.resolve();
 const call=h.calls.find(c=>c.kind==='register');assert(call);assert.equal(call.args.body.restaurant_id,'restaurant-a');h.context.access.restaurantId='restaurant-b';wait.resolve({data:{registered:true},error:null});
 assert.equal(await pending,false);assert.equal(h.context.readPushSyncState().token,null);assert.equal(h.context.readPushSyncState().restaurantId,null);assert.equal(h.context.readPushSyncState().lastSync,0);
 const ok=pushSyncHarness();assert.equal(await ok.context.syncOwnerPushToken(true),true);assert.equal(ok.context.readPushSyncState().restaurantId,'restaurant-a');assert.equal(ok.calls.filter(c=>c.kind==='register').length,1);
});

test('P082 new paid notification body carries read-only Open, distinct from Accept and Reject',()=>{
 assert.match(androidPatch,/\.setContentIntent\(activityIntent\(id,restaurant,isApproval\?"Approval":\(isOrder\|\|isPaymentConfirmed\)\?"Open":null\)\)/);
 assert.match(androidPatch,/\("Open"\.equals\(action\)\|\|"Accepted"\.equals\(action\)\|\|"Rejected"\.equals\(action\)\)/);
 assert.match(html,/if\(pending\.action==='Open'&&professional\)\{await openTarget\('all'\);return;\}/);
});

test('P082 payment-confirmed FCM routes read-only and preserves background open envelopes',()=>{
 assert.match(androidPatch,/boolean isPaymentConfirmed="bite_payment_confirmed"\.equals\(data\.get\("event_type"\)\)/);
 assert.match(androidPatch,/if\(\(isOrder\|\|isPaymentConfirmed\)&&\(id==null\|\|restaurant==null/);
 const orderActions=androidPatch.match(/if\(isOrder\)\{([^{}]+)\}/)?.[1]||'';
 assert.match(orderActions,/builder\.setOnlyAlertOnce\(true\);\s*NotificationCompat\.Action accept/);
 assert.match(orderActions,/builder\.addAction\(accept\)\.addAction\(reject\)/);
 assert.equal(androidPatch.match(/builder\.addAction\(accept\)/g)?.length,1);
 const bridge=androidPatch.slice(androidPatch.indexOf('public void consumeOrderAction'),androidPatch.indexOf('// A pre-payment request'));
 const generic=bridge.slice(bridge.indexOf('// Background FCM notification payloads'));
 assert.match(generic,/"bite_order"\.equals\(event\)\|\|"bite_payment_confirmed"\.equals\(event\)/);
 assert.match(generic,/validFcmNotificationId\(orderId\)&&validFcmNotificationId\(restaurantId\)/);
 assert.match(generic,/result\.put\("action","Open"\)/);
 assert.doesNotMatch(generic,/result\.put\("action",action\)/);
 assert.match(generic,/clearFcmNotificationTarget\(intent\)/);
 assert.match(androidPatch,/"orders"\.equals\(intent\.getStringExtra\("screen"\)\)&&"bite_approval_request"\.equals\(intent\.getStringExtra\("event_type"\)\)/);
});
