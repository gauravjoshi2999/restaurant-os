'use strict';
// Isolated G08 synthetic shadow ledger. No HTTP endpoint, database or payout.
const {randomBytes,createHash}=require('node:crypto');
const DAY=86400000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const tokenPattern=/^[a-f0-9]{64}$/;
const offers=new Set(['starter_year','plus_month','plus_year','pro_month','pro_year']);
const amount=x=>Number.isSafeInteger(x)&&x>=0&&x<=1000000000;
const stamp=x=>Number.isSafeInteger(x)&&x>=0;
const copy=x=>structuredClone(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
const need=(ok,code)=>{if(!ok)throw Error(code);};
function createShadowLedger({mode,terms,authenticate,readIdentity,readFirstReceipt,readFinance,now=Date.now,random=()=>randomBytes(32).toString('hex')}={}){
 // All numbers in this module are isolated fixture configuration, never live offers.
 const enabled=mode==='synthetic'&&terms?.fixture===true&&typeof terms.version==='string'&&terms.version.length>0&&stamp(terms.start)&&stamp(terms.end)&&terms.end>terms.start&&terms.end-terms.start<=365*DAY&&Number.isInteger(terms.inviteDays)&&terms.inviteDays>=1&&terms.inviteDays<=30&&Number.isInteger(terms.holdDays)&&terms.holdDays>=1&&terms.holdDays<=90&&Number.isInteger(terms.rateBps)&&terms.rateBps>=0&&terms.rateBps<=10000&&[terms.perReward,terms.perReferrer,terms.budget].every(amount)&&[authenticate,readIdentity,readFirstReceipt,readFinance,now,random].every(x=>typeof x==='function');
 const t=enabled?Object.freeze(copy(terms)):null, invites=new Map(),claims=new Map(),accounts=new Set(),businesses=new Set(),attempts=new Set(),payments=new Set(),reserved=new Map();let totalReserved=0,tail=Promise.resolve();
 function serial(fn){const run=tail.then(async()=>{need(enabled,'disabled');return fn();});tail=run.catch(()=>{});return run;}
 async function actor(session,role){const a=await authenticate(session);need(a?.role===role&&typeof a.id==='string'&&UUID.test(a.id),'denied');return a.id;}
 async function identity(property,user){need(typeof property==='string'&&UUID.test(property),'property');const x=await readIdentity(property);need(x?.property_id===property&&x.verified===true&&typeof x.business_key==='string'&&x.business_key.length>=1&&x.business_key.length<=128&&Array.isArray(x.owner_ids)&&x.owner_ids.every(u=>typeof u==='string'&&UUID.test(u))&&x.owner_ids.includes(user)&&stamp(x.registered_at),'identity');return x;}
 function active(n){need(stamp(n)&&n>=t.start&&n<t.end,'window');}
 function event(c,kind,delta,detail={}){c.journal.push({sequence:c.journal.length+1,at:now(),kind,delta,...detail});}
 function claimView(c){return {referral:c.id,status:'attributed',synthetic:true};}
 function view(c){return {referral:c.id,terms_version:t.version,status:c.status,hold_reason:c.status==='held'?c.reason:null,estimate_paise:c.estimate,approved_shadow_paise:c.status==='approved_shadow'?c.estimate:0,payable_paise:0,paid_paise:0,journal:copy(c.journal),synthetic:true};}
 function hold(c,reason){if(c.status!=='held'||c.reason!==reason){c.status='held';c.reason=reason;c.revision++;event(c,'hold',0,{reason});}return view(c);}
 async function issue(session,property){return serial(async()=>{const u=await actor(session,'owner'),n=now();active(n);const x=await identity(property,u);need(stamp(x.value_milestone_at)&&x.value_milestone_at<=n,'value_milestone');const token=random();need(typeof token==='string'&&tokenPattern.test(token)&&!invites.has(hash(token)),'token');invites.set(hash(token),{user:u,property,business:x.business_key,issued:n,expires:Math.min(t.end,n+t.inviteDays*DAY)});return {code:token,expires_at:invites.get(hash(token)).expires,synthetic:true};});}
 async function claim(session,property,token){return serial(async()=>{const u=await actor(session,'owner');need(typeof token==='string'&&tokenPattern.test(token),'invite');const n=now(),key=hash(token),i=invites.get(key);need(i,'invite');const old=claims.get(property);if(old){need(old.owner===u&&old.invite===key,'duplicate');return claimView(old);}active(n);need(n>=i.issued&&n<i.expires,'invite_expired');const x=await identity(property,u),ref=await identity(i.property,i.user);need(x.eligible_new_account===true&&x.registered_at>=i.issued&&x.registered_at<=n,'not_new');need(x.business_key!==i.business&&ref.business_key===i.business&&property!==i.property&&!x.owner_ids.some(z=>ref.owner_ids.includes(z)),'self_referral');need(!x.owner_ids.some(z=>accounts.has(z))&&!businesses.has(x.business_key),'duplicate');need(await readFirstReceipt(property)===null,'existing_payment_or_unverified');const c={id:hash('referral:'+property),property,owner:u,referrer:i.user,refProperty:i.property,business:x.business_key,refBusiness:i.business,invite:key,claimed:n,estimate:0,allocated:null,receipt:null,finance:null,revision:0,manualHold:false,status:'attributed',journal:[]};claims.set(property,c);for(const z of x.owner_ids)accounts.add(z);businesses.add(x.business_key);event(c,'attributed',0);return claimView(c);});}
 function receiptValid(r,c){return r&&r.source==='bite_paid_subscription_receipts'&&r.environment==='synthetic'&&typeof r.attempt_id==='string'&&UUID.test(r.attempt_id)&&r.property_id===c.property&&r.owner_id===c.owner&&typeof r.provider_payment_id==='string'&&/^\d{1,32}$/.test(r.provider_payment_id)&&r.status==='paid'&&r.term_receipt_id===r.attempt_id&&r.currency==='INR'&&offers.has(r.offer_code)&&amount(r.amount_paise)&&r.amount_paise>0&&stamp(r.verified_at)&&r.verified_at>=c.claimed&&r.verified_at<t.end&&r.verified_at<=now();}
 function financeValid(f,r){return f?.source==='reconciled_subscription_fixture'&&f.confirmed===true&&f.attempt_id===r.attempt_id&&f.provider_payment_id===r.provider_payment_id&&Number.isSafeInteger(f.revision)&&f.revision>=1&&stamp(f.settled_at)&&f.settled_at>=r.verified_at&&f.settled_at<=now()&&[f.refunded_paise,f.net_eligible_paise,f.gross_profit_paise].every(amount)&&f.refunded_paise+f.net_eligible_paise<=r.amount_paise&&f.gross_profit_paise<=f.net_eligible_paise;}
 async function reconcile(c){
  try{const x=await identity(c.property,c.owner),ref=await identity(c.refProperty,c.referrer);if(x.business_key!==c.business||ref.business_key!==c.refBusiness||x.owner_ids.some(z=>ref.owner_ids.includes(z)))return hold(c,'identity_review');if(!stamp(x.value_milestone_at)||x.value_milestone_at<x.registered_at||x.value_milestone_at>now()||!stamp(ref.value_milestone_at)||ref.value_milestone_at>now())return hold(c,'value_milestone_review');}catch{return hold(c,'identity_review');}
  let r;try{r=await readFirstReceipt(c.property);}catch{return hold(c,'receipt_unavailable');}
  if(r===null&&!c.receipt){if(c.manualHold)return hold(c,'admin_review');if(c.status!=='attributed'){c.status='attributed';c.revision++;event(c,'hold_cleared',0);}return view(c);}
  if(!receiptValid(r,c))return hold(c,'receipt_review');
  r=Object.fromEntries(['source','environment','attempt_id','property_id','owner_id','provider_payment_id','status','term_receipt_id','currency','offer_code','amount_paise','verified_at'].map(k=>[k,r[k]]));
  if(c.receipt&&JSON.stringify(c.receipt)!==JSON.stringify(r))return hold(c,'receipt_conflict');
  if(!c.receipt){if(attempts.has(r.attempt_id)||payments.has(r.provider_payment_id))return hold(c,'duplicate_payment');c.receipt=copy(r);attempts.add(r.attempt_id);payments.add(r.provider_payment_id);event(c,'verified_receipt',0);}
  let f;try{f=await readFinance(r.attempt_id,r.provider_payment_id);}catch{return hold(c,'finance_unavailable');}
  if(!financeValid(f,r))return hold(c,'settlement_or_refund_review');
  f=Object.fromEntries(['source','confirmed','attempt_id','provider_payment_id','revision','settled_at','refunded_paise','net_eligible_paise','gross_profit_paise'].map(k=>[k,f[k]]));
  const same=c.finance&&f.revision===c.finance.revision;
  if(c.finance&&(f.revision<c.finance.revision||same&&JSON.stringify(f)!==JSON.stringify(c.finance)||f.refunded_paise<c.finance.refunded_paise||f.settled_at!==c.finance.settled_at))return hold(c,'finance_conflict');
  if(same){if(c.manualHold)return hold(c,'admin_review');if(c.status==='held'){c.status=c.estimate===0?'reversed':'pending_review';c.revision++;event(c,'hold_cleared',0);}return view(c);}
  const proposed=Math.floor(f.gross_profit_paise*t.rateBps/10000);
  if(c.allocated===null){c.allocated=Math.min(proposed,t.perReward,Math.max(0,t.perReferrer-(reserved.get(c.referrer)||0)),Math.max(0,t.budget-totalReserved));reserved.set(c.referrer,(reserved.get(c.referrer)||0)+c.allocated);totalReserved+=c.allocated;}
  const next=Math.min(proposed,c.allocated,c.finance?c.estimate:c.allocated),delta=next-c.estimate;c.estimate=next;c.finance=copy(f);c.status=c.manualHold?'held':next===0?'reversed':'pending_review';c.reason=c.manualHold?'admin_review':null;c.revision++;event(c,delta<0?'reversal':c.finance.revision===1?'estimate':'reconciled',delta,{finance_revision:f.revision});return view(c);
 }
 async function refresh(session,property){return serial(async()=>{await actor(session,'admin');const c=claims.get(property);need(c,'not_found');return reconcile(c);});}
 async function review(session,property,expected,decision){return serial(async()=>{const admin=await actor(session,'admin'),c=claims.get(property);need(c&&Number.isSafeInteger(expected)&&expected===c.revision,'stale');need(['approve','hold','release'].includes(decision),'decision');if(decision==='hold'){c.manualHold=true;return hold(c,'admin_review');}if(decision==='release'){need(c.manualHold,'review_required');c.manualHold=false;c.revision++;event(c,'admin_hold_released',0,{reviewer:hash(admin)});return reconcile(c);}need(!c.manualHold,'review_required');await reconcile(c);need(c.revision===expected&&c.status==='pending_review'&&c.estimate>0&&c.finance&&now()>=c.finance.settled_at+t.holdDays*DAY,'review_required');c.status='approved_shadow';c.revision++;event(c,'admin_approved_shadow',0,{reviewer:hash(admin)});return view(c);});}
 async function statement(session){return serial(async()=>{const u=await actor(session,'owner');return [...claims.values()].filter(c=>c.referrer===u).map(c=>({referral:c.id,terms_version:t.version,status:c.status,hold_reason:c.status==='held'?c.reason:null,estimate_paise:c.estimate,approved_shadow_paise:c.status==='approved_shadow'?c.estimate:0,payable_paise:0,paid_paise:0,history:c.journal.map(({sequence,at,kind,delta})=>({sequence,at,kind,delta})),synthetic:true}));});}
 async function queue(session){return serial(async()=>{await actor(session,'admin');return [...claims.values()].map(c=>({property:c.property,revision:c.revision,...view(c)}));});}
 return Object.freeze({enabled,issue,claim,refresh,review,statement,queue});
}
module.exports={createShadowLedger};
// Adapter for synthetic copies of the three existing private paid-ledger rows.
// A future authorized server must SELECT these together, select the first eligible
// term, and supply reconciled settlement/refund evidence. No browser input here.
function projectSyntheticPaidReceipt(attempt,receipt,term){
 if(attempt===null&&receipt===null&&term===null)return null;
 need(attempt&&receipt&&term&&UUID.test(attempt.id||'')&&UUID.test(attempt.property_id||'')&&UUID.test(attempt.owner_id||'')&&receipt.attempt_id===attempt.id&&term.receipt_id===attempt.id&&term.property_id===attempt.property_id&&attempt.status==='paid'&&attempt.currency==='INR'&&offers.has(attempt.offer_code)&&amount(attempt.amount_paise)&&attempt.amount_paise>0&&typeof receipt.provider_payment_id==='string'&&/^\d{1,32}$/.test(receipt.provider_payment_id)&&typeof receipt.verified_at==='string'&&stamp(Date.parse(receipt.verified_at)),'canonical_receipt_review');
 return {source:'bite_paid_subscription_receipts',environment:'synthetic',attempt_id:attempt.id,property_id:attempt.property_id,owner_id:attempt.owner_id,provider_payment_id:receipt.provider_payment_id,status:attempt.status,term_receipt_id:term.receipt_id,currency:attempt.currency,offer_code:attempt.offer_code,amount_paise:attempt.amount_paise,verified_at:Date.parse(receipt.verified_at)};
}
module.exports.projectSyntheticPaidReceipt=projectSyntheticPaidReceipt;
