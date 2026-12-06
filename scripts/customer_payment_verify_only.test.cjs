'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../customer.html'),'utf8');
function extract(a,b){const i=html.indexOf(a),j=html.indexOf(b,i);assert(i>=0&&j>i);return html.slice(i,j);}
const source=extract('function syncCheckoutPaymentButton(){','window.BiteCustomerConfirmationOpen=')+extract('async function continueLiveCheckout(){','// Authenticated server-side cancellation');
function fixture({approved=false,verifyOnly=true,createdAt=new Date().toISOString(),amountReviewRequired=null,status='awaiting_payment'}={}){
 const nodes=new Map(),calls={approval:0,verify:0,ready:0,session:0,sdk:0,finish:0,save:0};
 const pending={id:'old-intent',confirmationRequired:true,started:true,verifyOnly,session:null,intentCreatedAt:createdAt,amountReviewRequired,expectedAmount:150};
 const $=id=>{if(!nodes.has(id))nodes.set(id,{disabled:false,textContent:'',setAttribute(){},classList:{toggle(){}},remove(){}});return nodes.get(id);};
 const ctx={pendingLiveCheckout:pending,bitePaymentAccountSequence:1,checkoutPaymentBusy:false,checkoutPaymentReady:true,BITE_SANDBOX_CHECKOUT:false,$,document:{querySelectorAll:()=>[]},
  window:{BiteOrderConfirmation:{watch(){},view:()=>({state:approved?'approved':'payment_expired',label:'Payment window expired'}),async assertApproved(){calls.approval++;if(!approved)throw Error('Restaurant approval expired');}},BiteCustomerExtras:{savePendingCheckout(){calls.save++;}}},
  sb:{functions:{async invoke(){calls.session++;throw Error('Unexpected new payment session');}}},bitePaymentContextCurrent:(seq,id)=>seq===1&&ctx.pendingLiveCheckout?.id===id,
  async verifyPendingLiveCheckout(){calls.verify++;return {status,order_id:'original-order'};},async finishVerifiedCheckout(result){assert.equal(result.order_id,'original-order');calls.finish++;},async refreshCheckoutPaymentReadiness(){calls.ready++;return true;},Cashfree(){calls.sdk++;throw Error('Unexpected SDK');},checkoutRequestKey:'key',checkoutQuotedTotal:150,appliedCheckoutCoupon:null};
 vm.createContext(ctx);vm.runInContext(source+'\nthis.resume=continueLiveCheckout;this.sync=syncCheckoutPaymentButton;',ctx);
 return {ctx,pending,calls,$,sync:ctx.sync,resume:ctx.resume};
}
function noPayment(f){assert.equal(f.calls.ready,0);assert.equal(f.calls.session,0);assert.equal(f.calls.sdk,0);}
test('P071 expired approval does not disable read-only recovery or falsely say no payment yet',()=>{
 const f=fixture();f.sync();assert.equal(f.$('placeOrderBtn').disabled,false);assert.equal(f.$('placeOrderBtn').textContent,'Check payment status');assert.match(f.$('checkoutPaymentNote').textContent,/do not pay again/i);
});
test('P071 expired approval allows activated original payment recovery without a new session',async()=>{
 const f=fixture({status:'activated'});await f.resume();assert.equal(f.calls.verify,1);assert.equal(f.calls.finish,1);assert.equal(f.calls.approval,0);noPayment(f);
});
test('P072 repeated unresolved status checks stay verify-only even when approval is valid',async()=>{
 const f=fixture({approved:true});await f.resume();assert.equal(f.pending.verifyOnly,true);await f.resume();assert.equal(f.pending.verifyOnly,true);assert.equal(f.calls.verify,2);assert.equal(f.calls.approval,0);noPayment(f);
});
test('P075 verify-only recovery takes precedence over stale price-review amount',async()=>{
 const f=fixture({approved:true,amountReviewRequired:170});f.sync();assert.equal(f.$('placeOrderBtn').textContent,'Check payment status');await f.resume();assert.equal(f.pending.amountReviewRequired,170);assert.equal(f.pending.expectedAmount,150);assert.equal(f.pending.verifyOnly,true);noPayment(f);
});
test('P075 old verify-only checkout can still reconcile the original activated payment',async()=>{
 const f=fixture({createdAt:new Date(Date.now()-25*60*1000).toISOString(),status:'activated'});await f.resume();assert.equal(f.calls.verify,1);assert.equal(f.calls.finish,1);noPayment(f);
});
test('P072 new unapproved payment is still blocked before any payment or verification request',async()=>{
 const f=fixture({verifyOnly:false});f.pending.started=false;f.sync();assert.equal(f.$('placeOrderBtn').disabled,true);await assert.rejects(f.resume(),/approval expired/);assert.equal(f.calls.approval,1);assert.equal(f.calls.verify,0);noPayment(f);
});
