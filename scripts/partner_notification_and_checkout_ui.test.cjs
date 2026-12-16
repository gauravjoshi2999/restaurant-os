'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const owner=fs.readFileSync('index.html','utf8');
const customer=fs.readFileSync('customer.html','utf8');

function nativeOrderAction(action='Accepted',restaurantId='22222222-2222-4222-8222-222222222222'){
 const orderId='11111111-1111-4111-8111-111111111111';
 const orders=[{id:orderId,restaurant:restaurantId,status:'Received',code:'BITE-TEST'}];
 const operations=[],tabs=[],prompts=[];
 const ctx={
  window:{Capacitor:{Plugins:{BiteOwnerPush:{consumeOrderAction:async()=>({
   order_id:orderId,restaurant_id:restaurantId,action
  })}}}},
  access:{role:'owner',restaurantId},
  currentUser:{id:'33333333-3333-4333-8333-333333333333'},state:{orders},
  loadCloudData:async()=>{},
  sb:{rpc:async(name,args)=>{operations.push({name,args});orders[0].status=action;return{data:{ok:true,status:action}}}},
  showOrderLiveToast:()=>{},showPage:()=>{},setOrderStatus:tab=>tabs.push(tab),
  confirm:()=>{throw Error('Accept action must not require a second confirmation');},
  prompt:message=>{prompts.push(message);return 'Not available';},console
 };
 const start=owner.indexOf('let ownerNativeActionBusy=false;');
 const end=owner.indexOf("window.addEventListener('focus'",start);
 assert(start>=0&&end>start);
 vm.createContext(ctx);
 vm.runInContext(owner.slice(start,end),ctx);
 return {ctx,operations,tabs,prompts,orderId};
}

test('one Android Accept action calls the authenticated server exactly once and opens Accepted orders',async()=>{
 const t=nativeOrderAction();
 await t.ctx.handlePendingNativeOwnerAction();
 assert.equal(t.operations.length,1);
 assert.equal(t.operations[0].name,'bite_owner_notification_order_action');
 assert.equal(t.operations[0].args.p_action,'Accepted');
 assert.equal(t.operations[0].args.p_reason,null);
 assert.deepEqual(t.tabs,['Accepted']);
 assert.equal(t.prompts.length,0);
});
test('Android Reject still requires a reason and never silently rejects',async()=>{
 const t=nativeOrderAction('Rejected');
 await t.ctx.handlePendingNativeOwnerAction();
 assert.equal(t.prompts.length,1);
 assert.equal(t.operations.length,1);
 assert.equal(t.operations[0].args.p_reason,'Not available');
});
test('notification remains restaurant scoped and never bypasses owner RPC authorization',()=>{
 assert.match(owner,/pending.restaurant_id!==access.restaurantId/);
 assert.match(owner,/bite_owner_notification_order_action/);
 assert.match(owner,/payment_not_verified/);
 assert.match(owner,/id="ownerNotificationSoundSettings"/);
 assert.match(owner,/openNotificationSettings/);
});

function paymentControls(){
 const nodes=new Map();
 const get=id=>{
  if(!nodes.has(id)){
   const classes=new Set(['hidden']);
   nodes.set(id,{
    disabled:false,textContent:'',dataset:{},
    setAttribute(){},
    classList:{
     toggle(name,enabled){if(enabled)classes.add(name);else classes.delete(name);},
     contains:name=>classes.has(name)
    }
   });
  }
  return nodes.get(id);
 };
 const code=customer.slice(
  customer.indexOf('function syncCheckoutPaymentButton(){'),
  customer.indexOf('async function refreshCheckoutPaymentReadiness()')
 );
 const ctx={
  pendingLiveCheckout:{id:'checkout-new',started:false,verifyOnly:false},
  checkoutPaymentBusy:true,checkoutPaymentReady:true,
  BITE_SANDBOX_CHECKOUT:false,window:{BiteCheckoutUX:{}},
  $:get,document:{querySelectorAll:()=>[]}
 };
 vm.createContext(ctx);vm.runInContext(code,ctx);
 return {ctx,get};
}
test('new Cashfree checkout hides old-checkout cancellation during gateway handoff',()=>{
 const t=paymentControls();
 t.ctx.syncCheckoutPaymentButton();
 assert.equal(t.get('quickCancelCheckout').classList.contains('hidden'),true);
 assert.equal(t.get('checkPendingPaymentBtn').classList.contains('hidden'),true);
 assert.equal(t.get('placeOrderBtn').textContent,'Opening secure payment…');
 t.ctx.checkoutPaymentBusy=false;
 t.ctx.pendingLiveCheckout.started=true;
 t.ctx.syncCheckoutPaymentButton();
 assert.equal(t.get('quickCancelCheckout').classList.contains('hidden'),false,
  'Recovery actions remain available if the provider returns without a confirmed payment');
});

test('P082 expired session leaves native notification unconsumed until authorized login',async()=>{
 const t=nativeOrderAction(),plugin=t.ctx.window.Capacitor.Plugins.BiteOwnerPush,consume=plugin.consumeOrderAction;let reads=0;
 plugin.consumeOrderAction=async()=>{reads++;return consume();};const user=t.ctx.currentUser;
 t.ctx.currentUser=null;await t.ctx.handlePendingNativeOwnerAction();assert.equal(reads,0);assert.equal(t.operations.length,0);
 t.ctx.currentUser=user;await t.ctx.handlePendingNativeOwnerAction();assert.equal(reads,1);assert.equal(t.operations.length,1);assert.deepEqual(t.tabs,['Accepted']);
});
test('P082 native paid action cannot cross a changed actor during intent retrieval',async()=>{
 const t=nativeOrderAction(),plugin=t.ctx.window.Capacitor.Plugins.BiteOwnerPush,consume=plugin.consumeOrderAction;
 plugin.consumeOrderAction=async()=>{const intent=await consume();t.ctx.currentUser={id:'different-actor'};return intent;};
 await t.ctx.handlePendingNativeOwnerAction();assert.equal(t.operations.length,0);assert.deepEqual(t.tabs,[]);
});
test('P082 native action refuses a changed role or restaurant during order refresh',async()=>{
 for(const changed of ['role','restaurant']){
  const t=nativeOrderAction();t.ctx.loadCloudData=async()=>{if(changed==='role')t.ctx.access.role='staff';else t.ctx.access.restaurantId='foreign-restaurant';};
  await t.ctx.handlePendingNativeOwnerAction();assert.equal(t.operations.length,0);assert.deepEqual(t.tabs,[]);
 }
});
test('P082 native action suppresses stale success navigation after committed RPC and session change',async()=>{
 const t=nativeOrderAction(),rpc=t.ctx.sb.rpc;const messages=[];t.ctx.showOrderLiveToast=m=>messages.push(m);
 t.ctx.sb.rpc=async(...args)=>{const result=await rpc(...args);t.ctx.currentUser=null;return result;};
 await t.ctx.handlePendingNativeOwnerAction();assert.equal(t.operations.length,1);assert.deepEqual(t.tabs,[]);assert.deepEqual(messages,[]);
});
test('P082 unpaid approval tap waits for login and drops an obsolete scoped refresh',async()=>{
 const t=nativeOrderAction(),plugin=t.ctx.window.Capacitor.Plugins.BiteOwnerPush;let reads=0,refreshes=0,pages=0;
 plugin.consumeApprovalOpen=async()=>{reads++;return {intent_id:t.orderId,restaurant_id:t.ctx.access.restaurantId};};
 t.ctx.window.BiteOwnerConfirmations={refresh:async()=>{refreshes++;}};t.ctx.showPage=async()=>{pages++;};
 const user=t.ctx.currentUser;t.ctx.currentUser=null;await t.ctx.handlePendingNativeApprovalOpen();assert.equal(reads,0);
 t.ctx.currentUser=user;t.ctx.loadCloudData=async()=>{t.ctx.currentUser={id:'different-actor'};};
 await t.ctx.handlePendingNativeApprovalOpen();assert.equal(reads,1);assert.equal(pages,0);assert.equal(refreshes,0);assert.deepEqual(t.tabs,[]);assert.equal(t.operations.length,0);
 t.ctx.currentUser=user;t.ctx.loadCloudData=async()=>{};
 await t.ctx.handlePendingNativeApprovalOpen();assert.equal(reads,2);assert.equal(pages,1);assert.equal(refreshes,1);assert.deepEqual(t.tabs,['new']);assert.equal(t.operations.length,0);
});
