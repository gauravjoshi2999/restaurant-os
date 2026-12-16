'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const owner=fs.readFileSync('assets/owner-pro-restaurant.js','utf8');
const admin=fs.readFileSync('assets/super-admin-workspace.js','utf8');
const html=fs.readFileSync('index.html','utf8');
function excerpt(s,a,b){const x=s.indexOf(a),y=s.indexOf(b,x+a.length);assert.ok(x>=0&&y>x);return s.slice(x,y);}
function ownerEvidence(job,lang='en'){
 const ctx={A:{s:{uiLanguage:lang}},T:(hi,en)=>lang==='en'?en:hi,e:x=>String(x),Date,Number};
 return vm.runInNewContext(excerpt(owner,'function onlineRefundEvidence(r){','function cancelableOnlineStatus(o){')+'\nonlineRefundEvidence(job)',{...ctx,job});
}
const at='2026-12-14T01:00:00Z';
test('Owner inline refund displays verified provider status and last checked, without claiming bank credit',()=>{
 const s=ownerEvidence({status:'succeeded',providerStatus:'SUCCESS',providerCheckedAt:at});
 assert.match(s,/Cashfree processed refund; bank credit is not independently confirmed/);assert.match(s,/Last checked:/);
 assert.match(owner,/const requests=R\.refunds\.filter\(r=>r\.type==='online'&&r\.billId===o\.id\)/);
 assert.match(owner,/providerStatus:r\.provider_status,providerCheckedAt:r\.provider_checked_at/);
 assert.match(owner,/\$\{onlineRefundEvidence\(r\)\}/);
});
test('Owner never upgrades missing or conflicting provider evidence to processed',()=>{
 for(const j of [{status:'succeeded',providerStatus:'SUCCESS'},{status:'pending_approval',providerStatus:'SUCCESS',providerCheckedAt:at},{status:'succeeded',providerStatus:'SUCCESS',providerCheckedAt:'invalid'}])assert.match(ownerEvidence(j),/Provider confirmation pending/);
 assert.match(ownerEvidence({status:'pending_approval',providerStatus:'NOT_INITIATED',providerCheckedAt:at}),/Not initiated at Cashfree/);
 assert.match(ownerEvidence({status:'submitted',providerStatus:'PENDING',providerCheckedAt:at}),/Refund in progress/);
 assert.match(ownerEvidence({status:'failed',providerStatus:'FAILED',providerCheckedAt:at}),/Refund needs attention/);
 assert.match(ownerEvidence({status:'succeeded',providerStatus:'SUCCESS',providerCheckedAt:at},'hi'),/बैंक क्रेडिट/);
});
function adminHarness(){
 const job={id:'job',order_id:'order',restaurant_id:'outlet',customer_id:'customer',status:'pending_approval'};
 const o={id:'order',restaurant_id:'outlet',customer_id:'customer',channel:'Own Platform',is_demo:false};
 const f={order_id:'order',restaurant_id:'outlet',channel:'Own Platform',is_demo:false,payment_status:'paid'};
 let rendered=0,reads=[],status={textContent:''},authorized=true;
 const next={bite_refund_jobs:{...job,status:'succeeded',provider_status:'SUCCESS',provider_checked_at:at},orders:o,order_financials:{...f,payment_status:'refunded'}};
 const box={detail:{kind:'refunds',id:'job',job,o,f},serial:1,refundReadEpoch:0,current:'financials',tab:'refunds',decidingRefund:false,providerChecking:false,refundDetailRead:null,
 document:{visibilityState:'visible',activeElement:null},root:{navigator:{onLine:true}},valid:t=>authorized&&t===box.serial,$:()=>status,
 renderOrder:()=>{rendered++;},checked:async p=>{const r=await p;if(r.error)throw r.error;return r.data;},
 ctx:{sb:{from(table){reads.push(table);const builder={select(){return this},eq(){return this},single(){return Promise.resolve(next[table]).then(data=>({data}))},maybeSingle(){return this.single()}};return builder}}}};
 vm.createContext(box);vm.runInContext(excerpt(admin,'async function refreshRefundDetail(){','function renderRestaurant(){')+'\nthis.refresh=refreshRefundDetail;',box);
 return {box,next,status,reads,rendered:()=>rendered,deny:()=>{authorized=false}};
}
test('Admin visible refund detail refresh reads canonical job/order/financials and redraws only changes',async()=>{
 const h=adminHarness();await h.box.refresh();assert.equal(h.box.detail.job.status,'succeeded');assert.equal(h.rendered(),1);assert.equal(h.reads.length,3);assert.match(h.status.textContent,/auto-updated/);await h.box.refresh();assert.equal(h.rendered(),1);
});
test('Admin refresh does not poll hidden/offline/unauthorized pages or while approval/provider action is active',async()=>{
 for(const mode of ['hidden','offline','unauthorized','decidingRefund','providerChecking','other-tab','loading','form']){
  const h=adminHarness();if(mode==='hidden')h.box.document.visibilityState='hidden';else if(mode==='offline')h.box.root.navigator.onLine=false;else if(mode==='unauthorized')h.deny();else if(mode==='other-tab')h.box.tab='payments';else if(mode==='loading')h.box.detail.loading=true;else if(mode==='form')h.box.document.activeElement={closest:()=>({})};else h.box[mode]=true;
  await h.box.refresh();assert.equal(h.reads.length,0,mode);
 }
});
test('Admin scope mismatch or failed read leaves last displayed refund unchanged',async()=>{
 const h=adminHarness();h.next.bite_refund_jobs={...h.next.bite_refund_jobs,restaurant_id:'wrong'};await h.box.refresh();assert.equal(h.box.detail.job.status,'pending_approval');assert.equal(h.rendered(),0);assert.match(h.status.textContent,/last loaded records/);
});
test('Admin in-flight refresh coalesces and discards stale result after navigation or manual action',async()=>{
 for(const mode of ['navigation','manual-action','signout']){
  const h=adminHarness();let resolve;h.next.bite_refund_jobs=new Promise(r=>resolve=r);const first=h.box.refresh();await h.box.refresh();assert.equal(h.reads.length,3);if(mode==='navigation')h.box.serial++;else if(mode==='manual-action')h.box.refundReadEpoch++;else h.deny();resolve({id:'job',order_id:'order',restaurant_id:'outlet',customer_id:'customer',status:'succeeded'});await first;assert.equal(h.rendered(),0);assert.equal(h.box.detail.job.status,'pending_approval');assert.equal(h.box.refundDetailRead,null);
 }
});
test('Existing refresh hooks and cache-busted assets wire only the new read-only detail scope',()=>{
 assert.match(admin,/if\(detail\?\.kind==='refunds'\)return refreshRefundDetail\(\)/);assert.match(admin,/refundReadEpoch\+\+;decidingRefund=true/);assert.match(admin,/refundReadEpoch\+\+;providerChecking=true/);
 const refresh=excerpt(admin,'async function refreshRefundDetail(){','function renderRestaurant(){');assert.doesNotMatch(refresh,/\.rpc\(|\.invoke\(|\.update\(|\.insert\(|\.delete\(/);
 assert.match(html,/assets\/super-admin-workspace\.js\?v=20261215-financial-detail-refresh1-stageoutlet1/);assert.match(html,/assets\/owner-pro-restaurant\.js\?v=20261215-gst-source-integration1/);
});
