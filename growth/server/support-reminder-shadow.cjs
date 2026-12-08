'use strict';
// Synthetic-only G10. No HTTP, scheduler, persistence, messaging or real users.
const DAY=86400000;
const categories=['onboarding','product_tips'];
const milestones={setup:'onboarding',rooms:'onboarding',menu:'onboarding',demo:'product_tips',tools:'product_tips'};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const validTime=n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000-30*DAY;
const need=(x,e)=>{if(!x)throw Error(e);};
const copy=structuredClone;
function createReminderShadow({mode,terms,authenticate,readProgress,now=Date.now}={}){
 const enabled=mode==='synthetic'&&terms?.fixture===true&&typeof terms.version==='string'&&terms.version.length>0&&terms.version.length<=80&&typeof authenticate==='function'&&typeof readProgress==='function'&&typeof now==='function';
 const version=enabled?terms.version:null,consents=new Map(),jobs=new Map(),seen=new Set(),history=new Map();let tail=Promise.resolve(),lastTime=-1;
 function serial(fn){const p=tail.then(()=>{need(enabled,'disabled');return fn();});tail=p.catch(()=>{});return p;}
 async function actor(session){const a=await authenticate(session);need(a?.role==='owner'&&typeof a.id==='string'&&uuid.test(a.id)&&a.active===true,'denied');return a.id;}
 function clock(){const t=now();need(validTime(t)&&t>=lastTime,'clock');lastTime=t;return t;}
 const ck=(u,c)=>u+':'+c;
 function pref(u,c){return consents.get(ck(u,c));}
 function cancel(u,c,reason){for(const j of jobs.values())if(j.user===u&&j.category===c&&j.status==='queued'){j.status='cancelled';j.reason=reason;}}
 async function progress(u,p){const x=await readProgress(u,p);need(x?.property===p&&x.owner===u&&x.active===true&&['hotel','restaurant','hybrid'].includes(x.type)&&Array.isArray(x.completed)&&x.completed.every(k=>Object.hasOwn(milestones,k)),'progress');return x;}
 function relevant(x,k){return !(k==='rooms'&&x.type==='restaurant'||k==='menu'&&x.type==='hotel');}
 function recent(u,t){return (history.get(u)||[]).filter(x=>x>t-7*DAY&&x<=t);}
 return Object.freeze({enabled,
  consent:(s,category,optIn,acceptedVersion)=>serial(async()=>{const u=await actor(s);need(categories.includes(category)&&typeof optIn==='boolean','consent');if(optIn)need(acceptedVersion===version,'version');const old=pref(u,category);if(old?.active===optIn&&old.version===version)return copy(old);const p={category,active:optIn,version,revision:(old?.revision||0)+1,at:clock()};consents.set(ck(u,category),p);cancel(u,category,'consent_changed');return copy(p);}),
  queue:(s,property,milestone)=>serial(async()=>{const u=await actor(s),t=clock();need(typeof property==='string'&&uuid.test(property)&&Object.hasOwn(milestones,milestone),'input');const category=milestones[milestone],p=pref(u,category);need(p?.active&&p.version===version,'consent');const x=await progress(u,property);need(relevant(x,milestone)&&!x.completed.includes(milestone),'completed_or_irrelevant');const key=u+':'+property+':'+milestone;if(seen.has(key))return {status:'duplicate'};const pending=[...jobs.values()].filter(j=>j.user===u&&j.status==='queued');need(pending.length<2,'queue_cap');const j={user:u,property,milestone,category,consentRevision:p.revision,created:t,due:t+DAY,expires:t+7*DAY,status:'queued',reason:null};jobs.set(key,j);seen.add(key);return {status:'queued',milestone,due:j.due};}),
  // Explicit preview only. Recheck consent, owner scope, progress, expiry, and cadence.
  previewDue:(s)=>serial(async()=>{const u=await actor(s),t=clock(),shown=[];let times=recent(u,t);for(const j of jobs.values()){if(j.user!==u||j.status!=='queued')continue;const p=pref(u,j.category);if(!p?.active||p.version!==version||p.revision!==j.consentRevision){j.status='cancelled';j.reason='consent_changed';continue;}if(t>=j.expires){j.status='cancelled';j.reason='expired';continue;}if(t<j.due)continue;let x;try{x=await progress(u,j.property);}catch{continue;}if(!relevant(x,j.milestone)||x.completed.includes(j.milestone)){j.status='cancelled';j.reason='completed_or_irrelevant';continue;}if(times.length>=2||times.some(at=>t-at<DAY))continue;
    j.status='previewed';times.push(t);shown.push({milestone:j.milestone,category:j.category,status:'previewed',channel:'in_app',synthetic:true});
   }history.set(u,times);return shown;}),
  statement:s=>serial(async()=>{const u=await actor(s);return copy({preferences:categories.map(c=>pref(u,c)||{category:c,active:false,version,revision:0}),reminders:[...jobs.values()].filter(j=>j.user===u).map(({milestone,category,status,reason,due,expires})=>({milestone,category,status,reason,due,expires})),actualSent:0});})
 });
}
module.exports={createReminderShadow};
