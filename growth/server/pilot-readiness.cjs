'use strict';
// G12 offline candidate only. No deployment, production trust root or live authorizer.
const DAY=86400000, MAX=500;
const BASELINE='429b76eae7cada15aabdd5d52fa546feaab727c7';
const GROUPS=Object.freeze(['H01-host','P140-recovery','V1-release','G04-onboarding','G06-G07-publication','G08-referral','G09-contributor','G10-support','G11-admin','G02-G05-crosscut','pilot-controls','pilot-observation']);
const PRE=GROUPS.slice(0,-1);
const need=(v,c)=>{if(!v)throw Error(c);};
const int=v=>Number.isSafeInteger(v)&&v>=0;
const stamp=v=>int(v)&&v<=8640000000000000-100*DAY;
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const rate=(n,d)=>d?{numerator:n,denominator:d,value:n/d}:null;
function distinct(a,field){need(Array.isArray(a)&&a.length<=MAX,'bounded rows');const ids=new Set();for(const x of a){need(x&&key(x[field])&&!ids.has(x[field]),'duplicate or invalid identity');ids.add(x[field]);}return a;}
function unavailable(reason){return {status:'unverified',reason,metrics:null};}
function measurePilot(input){
 if(input?.mode!=='synthetic'||input.complete!==true)return unavailable('No complete synthetic evidence bundle');
 try{
  const {start,enrolEnd,asOf,observedThrough,businesses,referrals,interventions,costs,fraud,support}=input;
  need([start,enrolEnd,asOf,observedThrough].every(stamp)&&start<enrolEnd&&enrolEnd<=observedThrough&&observedThrough<=asOf&&enrolEnd-start<=30*DAY,'period');
  const within=t=>stamp(t)&&t>=start&&t<observedThrough;
  const rows=distinct(businesses,'business');distinct(rows,'property');const by=new Map(rows.map(r=>[r.business,r]));
  for(const r of rows){need(r.identity_verified===true&&r.consent===true&&within(r.registered_at)&&r.registered_at<enrolEnd,'roster');for(const k of ['activated_at','qualified_paid_at'])need(r[k]===null||within(r[k])&&r[k]>=r.registered_at,'event chronology');need(Array.isArray(r.activity_days)&&r.activity_days.length<=MAX,'activity');const seen=new Set();for(const t of r.activity_days){need(within(t)&&r.activated_at!==null&&t>=r.activated_at&&!seen.has(t),'activity');seen.add(t);}}
  const active=rows.filter(r=>r.activated_at!==null),paid=active.filter(r=>r.qualified_paid_at!==null);
  const retention={};for(const n of [7,30,90]){const mature=active.filter(r=>r.activated_at+(n+1)*DAY<=observedThrough);const retained=mature.filter(r=>r.activity_days.some(t=>t>=r.activated_at+n*DAY&&t<r.activated_at+(n+1)*DAY));retention[n]={...{eligible:mature.length,not_elapsed:active.length-mature.length},rate:rate(retained.length,mature.length)};}
  const invited=distinct(referrals,'referred');for(const r of invited){const a=by.get(r.referrer),b=by.get(r.referred);need(a&&b&&a!==b&&a.activated_at!==null&&b.activated_at!==null&&r.verified===true&&within(r.qualified_at)&&a.activated_at<b.registered_at&&r.qualified_at>=b.activated_at,'referral evidence');}
  function events(list,kind){for(const e of distinct(list,'id')){need(by.has(e.business)&&within(e.at)&&e.verified===true,kind);}return list;}
  events(interventions,'intervention');events(fraud,'fraud');events(support,'support');
  for(const e of fraud)need(['open','resolved'].includes(e.status),'fraud status');for(const e of support)need(['open','resolved'].includes(e.status)&&['normal','priority','critical'].includes(e.severity),'support status');
  let incremental=0;for(const e of events(costs,'cost')){need(int(e.paise),'cost');incremental+=e.paise;need(int(incremental),'cost overflow');}
  return {status:'synthetic',metrics:{registered:rows.length,activated:active.length,eligible_paid:paid.length,activation:rate(active.length,rows.length),conversion:rate(paid.length,active.length),retention,k:rate(invited.length,active.length),interventions:interventions.length,incremental_cost_paise:incremental,open_fraud:fraud.filter(x=>x.status==='open').length,open_critical_support:support.filter(x=>x.status==='open'&&x.severity==='critical').length,open_support:support.filter(x=>x.status==='open').length}};
 }catch{return unavailable('Invalid, inconsistent or incomplete synthetic source');}
}
// The policy is a fixture, not approved real thresholds. Retention is elapsed day N, 24h window.
function validPolicy(policy){
 if(policy?.fixture!==true||!int(policy.minRegistered)||policy.minRegistered<1||policy.minRegistered>MAX||!int(policy.maxInterventions)||!int(policy.maxOpenSupport))return false;
 return ['minActivation','minConversion','minD7','minD30','minD90'].every(k=>typeof policy[k]==='number'&&Number.isFinite(policy[k])&&policy[k]>=0&&policy[k]<=1);
}
function stopPilot(m,policy){return m.incremental_cost_paise!==0||m.open_fraud!==0||m.open_critical_support!==0||m.open_support>policy.maxOpenSupport||m.interventions>policy.maxInterventions;}
function passesPilot(report,policy){
 const m=report?.status==='synthetic'?report.metrics:null;
 return !!m&&validPolicy(policy)&&!stopPilot(m,policy)&&m.registered>=policy.minRegistered&&m.activation!==null&&m.activation.value>=policy.minActivation&&m.conversion!==null&&m.conversion.value>=policy.minConversion&&[7,30,90].every(n=>m.retention[n].not_elapsed===0&&m.retention[n].rate!==null&&m.retention[n].rate.value>=policy['minD'+n]);
}
function checkIntegration(snapshot){
 const names=['funnel','websites','referrals','contributors','support','consent'];
 return snapshot?.mode==='synthetic'&&snapshot.release?.decision==='NO-GO'&&snapshot.release.activation==='OFF'&&snapshot.actualFinancialMutation===false&&snapshot.actualMessagesSent===false&&names.every(k=>snapshot.sections?.[k]?.status==='synthetic'&&snapshot.sections[k].metrics!==null);
}
// Evidence must be exact-candidate, scoped, unexpired fixture evidence. Never accept a real GO here.
function evaluateReadiness({mode,candidate,now,evidence=[],pilot,policy,snapshot}={}){
 const blocked=[...GROUPS];const result={baseline:BASELINE,decision:'NO-GO',activation:'OFF',actualAuthorization:false,simulation:null,blocked,metrics:null};
 if(mode!=='synthetic'||!sha(candidate)||!stamp(now))return result;
 try{
  need(Array.isArray(evidence)&&evidence.length<=GROUPS.length,'evidence');const map=new Map();for(const e of evidence){need(e&&GROUPS.includes(e.group)&&!map.has(e.group),'evidence key');map.set(e.group,e);}
  const ok=g=>{const e=map.get(g);return e?.environment==='synthetic'&&e.candidate===candidate&&e.status==='pass'&&key(e.ref)&&stamp(e.verified_at)&&stamp(e.expires_at)&&e.verified_at<=now&&now<e.expires_at;};
  const pending=PRE.filter(g=>!ok(g));if(!checkIntegration(snapshot)&&!pending.includes('G11-admin'))pending.push('G11-admin');
  if(!validPolicy(policy)&&!pending.includes('pilot-controls'))pending.push('pilot-controls');
  const report=pilot&&stamp(pilot.asOf)&&pilot.asOf>now?unavailable('Future observation'):measurePilot(pilot);result.metrics=report;const safeObservation=report.status==='synthetic'&&validPolicy(policy)&&!stopPilot(report.metrics,policy);const mature=safeObservation&&report.metrics.activated>0&&report.metrics.retention[90].not_elapsed===0;const performancePass=safeObservation&&passesPilot(report,policy);const stop=pilot!==undefined&&(!safeObservation||mature&&!performancePass);const pilotPass=ok('pilot-observation')&&performancePass;
  result.blocked=[...pending,...(!pilotPass?['pilot-observation']:[])];
  result.simulation=pending.length||stop?'NO-GO':pilotPass?'GO':'CONTROLLED PILOT ONLY';
  result.stopPilot=stop;
  return result;
 }catch{return result;}
}
module.exports={BASELINE,GROUPS,measurePilot,checkIntegration,evaluateReadiness};
