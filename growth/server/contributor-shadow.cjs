'use strict';
// G09 synthetic-only Work & Earn candidate. No database, endpoint, real contracts or payout.
const {randomBytes,createHash}=require('node:crypto');
const DAY=86400000,MAX=1000000000;
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const text=(x,max)=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!/[\x00-\x1f\x7f]/.test(x);
const amount=x=>Number.isSafeInteger(x)&&x>=0&&x<=MAX;
const stamp=x=>Number.isSafeInteger(x)&&x>=0;
const clone=x=>structuredClone(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
const need=(ok,code)=>{if(!ok)throw Error(code);};
const roles=['technology','qa','expert','advisor','growth'];
const allowedScopes=['public-fork','synthetic-fixture','redacted-docs'];
const stage=['accepted','in_progress','changes_requested'];
function createContributorShadow({mode,config,authenticate,evidence,now=Date.now,random=()=>randomBytes(32).toString('hex')}={}){
 const enabled=mode==='synthetic'&&config?.fixture===true&&id(config.founder)&&id(config.agreementVersion)&&digest(config.agreementDigest)&&amount(config.budget)&&[authenticate,evidence,now,random].every(x=>typeof x==='function');
 const cfg=enabled?clone(config):null;
 let s={people:new Map(),invites:new Map(),tasks:new Map(),requests:new Map(),receiptOwners:new Map(),modules:new Set(),reserved:0,journal:[],audit:[]},tail=Promise.resolve();
 function run(fn){const p=tail.then(()=>{need(enabled,'disabled');return fn();});tail=p.catch(()=>{});return p;}
 async function actor(session){const a=await authenticate(session);need(a&&id(a.id)&&(a.role==='founder'&&a.id===cfg.founder||a.role==='contributor'&&a.id!==cfg.founder),'denied');return a;}
 async function proof(kind,ref){need(id(ref),'evidence');const p=await evidence(kind,ref);need(p?.fixture===true&&p.verified===true,'evidence');return p;}
 const active=(d,u)=>{const p=d.people.get(u);need(p?.status==='active'&&p.version===cfg.agreementVersion&&p.digest===cfg.agreementDigest,'agreement_or_exit');return p;};
 const task=(d,i)=>{const t=d.tasks.get(i);need(t,'task');return t;};
 const exact=(t,q)=>need(q.revision===t.revision,'stale_revision');
 const owned=(t,a)=>need(t.contributor===a.id,'denied');
 function log(d,a,q,t,n){d.audit.push({actor:a.id,action:q.action,task:t?.id||null,revision:t?.revision??null,at:n});}
 function signed(d,t,kind,delta,n,ref){if(delta)d.journal.push({task:t.id,contributor:t.contributor,kind,delta_paise:delta,at:n,reference:ref});}
 function taskSummary(t,n){return {id:t.id,title:t.title,scope:t.scope,criteria:clone(t.criteria),status:t.status,revision:t.revision,deadline:t.deadline,review_due:t.reviewDue,payment_due:t.paymentDue,review_overdue:t.status==='submitted'&&n>t.reviewDue,shadow_payment_overdue:t.status==='accepted_work'&&n>t.paymentDue,fixed_paise:t.fixed,shadow_fixed_earned_paise:t.earned,shadow_module_bonus_paise:t.bonusValue,bonus_terms:t.bonus?clone(t.bonus):null,ip_status:t.ip,artifact:t.artifact,review_reason:t.reason,dispute:t.dispute,access_scope:t.scopeAccess,actual_payable_paise:0,actual_paid_paise:0};}
 function statement(d,a,n){const own=a.role==='founder'?Array.from(d.tasks.values()):Array.from(d.tasks.values()).filter(t=>t.contributor===a.id);const rows=own.map(t=>taskSummary(t,n));const p=d.people.get(a.id);return {mode:'synthetic',role:a.role,profile:a.role==='founder'?null:p?{status:p.status,role:p.role,agreement_version:p.version,agreement_receipt:p.agreement,portfolio_opt_in:p.portfolio,work_access:p.status==='active'?'scoped synthetic only':'revoked'}:null,tasks:rows,shadow_fixed_earned_paise:rows.reduce((z,t)=>z+t.shadow_fixed_earned_paise,0),shadow_module_bonus_paise:rows.reduce((z,t)=>z+t.shadow_module_bonus_paise,0),actual_payable_paise:0,actual_paid_paise:0,tax_status:'not evaluated; no tax or payment obligation',journal:clone(d.journal.filter(j=>a.role==='founder'||j.contributor===a.id)),...(a.role==='founder'?{fixture_budget_paise:cfg.budget,reserved_paise:d.reserved,audit:clone(d.audit)}:{})};}
 async function dispatch(session,q){return run(async()=>{
  const a=await actor(session),n=now();need(stamp(n)&&q&&id(q.request)&&id(q.action),'request');
  const founder=a.role==='founder',readOnly=q.action==='statement';
  if(readOnly){need(founder||s.people.has(a.id),'denied');return statement(s,a,n);}
  if(!founder&&!['join','dispute','portfolio_off','exit'].includes(q.action))active(s,a.id);
  const k=a.id+':'+q.request,body=JSON.stringify(q),prior=s.requests.get(k);if(prior){need(prior.body===body,'request_conflict');if(q.action==='join')active(s,a.id);return clone(prior.result);}
  const d=clone(s);let t,result;
  const owner=()=>need(founder,'denied'),contributor=()=>need(!founder,'denied');
  const target=()=>{t=task(d,q.task);exact(t,q);return t;};
  switch(q.action){
  case 'invite': {
   owner();need(id(q.person)&&q.person!==cfg.founder&&roles.includes(q.role)&&!d.people.has(q.person)&&!Array.from(d.invites.values()).some(i=>i.person===q.person&&!i.used&&i.expires>=n),'invite');need(stamp(q.expires)&&q.expires>n&&q.expires-n<=30*DAY,'expiry');const token=random();need(digest(token)&&!d.invites.has(hash(token)),'token');d.invites.set(hash(token),{person:q.person,role:q.role,expires:q.expires,used:false});result={token,expires:q.expires};break;
  }
  case 'join': {
   contributor();need(digest(q.token),'invite');const i=d.invites.get(hash(q.token));need(i&&!i.used&&i.person===a.id&&n<=i.expires&&!d.people.has(a.id),'invite');const p=await proof('agreement',q.evidence);need(p.person===a.id&&p.founder===cfg.founder&&p.version===cfg.agreementVersion&&p.digest===cfg.agreementDigest&&p.bothSigned===true&&p.legalReviewed===true&&p.noEquity===true&&p.noPartnership===true&&p.noRecruitment===true&&p.noFee===true,'agreement');i.used=true;d.people.set(a.id,{role:i.role,status:'active',version:p.version,digest:p.digest,agreement:q.evidence,portfolio:false});result={status:'active',role:i.role};break;
  }
  case 'offer': {
   owner();active(d,q.person);need(id(q.task)&&!d.tasks.has(q.task)&&text(q.title,120)&&text(q.scope,500)&&Array.isArray(q.criteria)&&q.criteria.length>=1&&q.criteria.length<=10&&q.criteria.every(x=>text(x,200))&&new Set(q.criteria).size===q.criteria.length&&sha(q.baseSha)&&allowedScopes.includes(q.access)&&amount(q.fixed)&&stamp(q.deadline)&&q.deadline>n&&Number.isInteger(q.reviewDays)&&q.reviewDays>=1&&q.reviewDays<=30&&Number.isInteger(q.payDays)&&q.payDays>=1&&q.payDays<=30&&Number.isInteger(q.revisions)&&q.revisions>=0&&q.revisions<=5,'work_order');
   let b=null;if(q.bonus!==undefined&&q.bonus!==null){const x=q.bonus;need(id(x.sku)&&id(x.version)&&!d.modules.has(x.sku)&&stamp(x.start)&&stamp(x.end)&&x.start>=n&&x.end>x.start&&x.end-x.start<=366*DAY&&Number.isInteger(x.rateBps)&&x.rateBps>0&&x.rateBps<=10000&&amount(x.cap)&&x.cap>0,'bonus_terms');b={sku:x.sku,version:x.version,start:x.start,end:x.end,rateBps:x.rateBps,cap:x.cap};}
   need(q.fixed>0||b!==null,'no_unpaid_work');need(d.reserved+q.fixed+(b?.cap||0)<=cfg.budget,'budget');const p=await proof('work_order',q.evidence);const terms={task:q.task,person:q.person,title:q.title,scope:q.scope,criteria:q.criteria,baseSha:q.baseSha,access:q.access,fixed:q.fixed,deadline:q.deadline,reviewDays:q.reviewDays,payDays:q.payDays,revisions:q.revisions,bonus:b};need(p.person===q.person&&p.founder===cfg.founder&&p.version===cfg.agreementVersion&&p.termsDigest===hash(JSON.stringify(terms))&&p.bothSigned===true&&p.budgetConfirmed===true&&(!b||p.moduleTermsSigned===true),'work_order_signature');
   d.reserved+=q.fixed+(b?.cap||0);if(b)d.modules.add(b.sku);t={id:q.task,contributor:q.person,title:q.title,scope:q.scope,criteria:clone(q.criteria),baseSha:q.baseSha,scopeAccess:q.access,fixed:q.fixed,bonus:b,deadline:q.deadline,reviewDays:q.reviewDays,payDays:q.payDays,revisions:q.revisions,usedRevisions:0,revision:1,status:'offered',workOrder:q.evidence,earned:0,bonusValue:0,receipts:new Map(),ip:'unverified',artifact:null,reviewDue:null,paymentDue:null,reason:null,dispute:null};d.tasks.set(t.id,t);break;
  }
  case 'accept':case 'decline':{
   contributor();target();owned(t,a);need(t.status==='offered'&&n<=t.deadline,'transition');t.status=q.action==='accept'?'accepted':'declined';if(q.action==='decline'){d.reserved-=t.fixed+(t.bonus?.cap||0);if(t.bonus)d.modules.delete(t.bonus.sku);}t.revision++;break;
  }
  case 'start':{contributor();target();owned(t,a);need(t.status==='accepted','transition');t.status='in_progress';t.revision++;break;}
  case 'submit':{
   contributor();target();owned(t,a);need(stage.includes(t.status)&&sha(q.sha)&&q.sha!==t.baseSha&&id(q.evidence),'submission');const p=await proof('submission',q.evidence);need(p.task===t.id&&p.person===a.id&&p.sha===q.sha&&p.forkOnly===true&&p.syntheticTests===true&&p.provenanceListed===true&&p.handoverListed===true,'submission_evidence');t.artifact=q.sha;t.submission=q.evidence;t.status='submitted';t.reviewDue=n+t.reviewDays*DAY;t.reason=null;t.revision++;break;
  }
  case 'review':{
   owner();target();need(t.status==='submitted'&&q.sha===t.artifact&&Array.isArray(q.results)&&q.results.length===t.criteria.length&&q.results.every(x=>typeof x==='boolean')&&text(q.reason,500),'review');
   if(q.results.every(Boolean)){t.status='accepted_work';t.earned=t.fixed;t.paymentDue=n+t.payDays*DAY;signed(d,t,'fixed_acceptance',t.fixed,n,t.submission);}else{need(t.usedRevisions<t.revisions,'dispute_or_new_agreement_required');t.usedRevisions++;t.status='changes_requested';}t.reason=q.reason;t.revision++;break;
  }
  case 'verify_ip':{
   owner();target();need(t.status==='accepted_work'&&t.ip!=='verified','transition');const p=await proof('ip',q.evidence);need(p.task===t.id&&p.person===t.contributor&&p.founder===cfg.founder&&p.sha===t.artifact&&p.signedSchedule===true&&p.provenanceClear===true&&p.backgroundRightsClear===true&&p.licenseCompatible===true&&p.considerationSatisfied===true&&['assignment','commercial_license'].includes(p.rights)&&p.effective===true,'ip_rights');t.ip='verified';t.ipReceipt=q.evidence;t.revision++;break;
  }
  case 'bonus':{
   owner();target();need(t.status==='accepted_work'&&t.ip==='verified'&&t.bonus,'bonus_unavailable');const p=await proof('module_receipt',q.evidence),b=t.bonus;need(id(p.receiptId)&&p.sku===b.sku&&p.termsVersion===b.version&&p.settled===true&&p.allocated===true&&p.currency==='INR'&&stamp(p.receivedAt)&&p.receivedAt>=b.start&&p.receivedAt<b.end&&p.receivedAt<=n&&Number.isInteger(p.revision)&&p.revision>=1&&[p.cash,p.refund,p.tax,p.fee].every(amount)&&p.refund<=p.cash&&p.tax<=p.cash-p.refund&&p.fee<=p.cash,'receipt');
   const old=t.receipts.get(p.receiptId),holder=d.receiptOwners.get(p.receiptId);need(!holder||holder===t.id,'receipt_duplicate');const row={revision:p.revision,receivedAt:p.receivedAt,cash:p.cash,refund:p.refund,tax:p.tax,fee:p.fee};if(old){need(p.revision>=old.revision&&p.cash===old.cash&&p.receivedAt===old.receivedAt&&p.refund>=old.refund,'receipt_stale');if(p.revision===old.revision){need(JSON.stringify(row)===JSON.stringify(old),'receipt_conflict');break;}}
   t.receipts.set(p.receiptId,row);d.receiptOwners.set(p.receiptId,t.id);const net=Array.from(t.receipts.values()).reduce((z,r)=>z+BigInt(r.cash)-BigInt(r.refund)-BigInt(r.tax)-BigInt(r.fee),0n);const nonneg=net>0n?net:0n;const gross=(nonneg*BigInt(b.rateBps)+5000n)/10000n;const next=Number(gross>BigInt(b.cap)?BigInt(b.cap):gross);signed(d,t,'module_adjustment',next-t.bonusValue,n,p.receiptId+':'+p.revision);t.bonusValue=next;t.revision++;break;
  }
  case 'dispute':{contributor();target();owned(t,a);need(!t.dispute&&['submitted','changes_requested','accepted_work','exit_review'].includes(t.status)&&text(q.reason,500),'dispute');t.dispute={reason:q.reason,status:'open'};t.revision++;break;}
  case 'resolve_dispute':{owner();target();need(t.dispute?.status==='open'&&text(q.reason,500),'dispute');t.dispute={...t.dispute,status:'reviewed',response:q.reason};t.revision++;break;}
  case 'exit':{
   need(founder||q.person===a.id,'denied');const p=d.people.get(q.person);need(p?.status==='active'&&text(q.reason,500),'exit');p.status='exiting';p.portfolio=false;for(const i of d.invites.values())if(i.person===q.person)i.used=true;for(const x of d.tasks.values())if(x.contributor===q.person){if(x.status==='offered'){x.status='declined';d.reserved-=x.fixed+(x.bonus?.cap||0);if(x.bonus)d.modules.delete(x.bonus.sku);}else if(stage.includes(x.status))x.status='exit_review';x.revision++;}result={status:'exiting',work_access:'revoked',actual_payable_paise:0};break;
  }
  case 'finish_exit':{
   owner();const p=d.people.get(q.person);need(p?.status==='exiting','exit');const e=await proof('exit',q.evidence);need(e.person===q.person&&e.inventoryRecorded===true&&e.handoverRequested===true,'exit_evidence');p.status='exited';p.exitReceipt=q.evidence;result={status:'exited',work_access:'revoked',actual_payable_paise:0};break;
  }
  case 'portfolio_on':{contributor();const p=active(d,a.id);const x=await proof('portfolio',q.evidence);const w=task(d,x.task);owned(w,a);need(w.status==='accepted_work'&&w.ip==='verified'&&x.person===a.id&&x.ownerApproved===true&&x.noPrivateData===true&&x.factualCredit===true&&q.consent===true,'portfolio');p.portfolio=true;result={opt_in:true};break;}
  case 'portfolio_off':{contributor();const p=d.people.get(a.id);need(p,'denied');p.portfolio=false;result={opt_in:false};break;}
  default:throw Error('denied');
  }
  log(d,a,q,t,n);result=result||taskSummary(t,n);d.requests.set(k,{body,result:clone(result)});s=d;return clone(result);
 });}
 return Object.freeze({enabled,dispatch});
}
module.exports={createContributorShadow};
