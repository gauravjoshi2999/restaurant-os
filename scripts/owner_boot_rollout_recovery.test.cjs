'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync('index.html','utf8'),core=fs.readFileSync('assets/owner-pro-core.js','utf8');
const a=html.indexOf('async function activateSession(user)'),b=html.indexOf('async function loadAccessContext()',a),p=core.indexOf('  async function rolloutEnabled(context,request)'),q=core.indexOf('  async function sync(options',p);
assert.ok(a>=0&&b>a&&p>=0&&q>p);
const boot=html.slice(a,b),pref=core.slice(p,q);
class QueryFixture{constructor(s){this.params=String(s||"").replace(/^[?#]/,"").split("&").map(x=>x.split("="))}get(k){return this.params.find(x=>x[0]===k)?.[1]??null}}
function deferred(){let resolve;return{promise:new Promise(r=>resolve=r),resolve}}
async function testBoot(source,{restored=false,route="",rollout=true,stale=false}={}){
 const access={property:{id:"p"},role:"owner"},events=[],errors=[],els=new Map();let locked=restored;const slow=deferred();
 const element=id=>{if(!els.has(id))els.set(id,{style:{},classList:{add(){}},hidden:true});return els.get(id)};
 const document={body:{classList:{contains:()=>locked,add:()=>{locked=true},remove:()=>{locked=false;events.push("reveal")}}},getElementById:element,querySelector:()=>null,querySelectorAll:()=>[]};
 const location={search:route,hash:""};
 const window={location,matchMedia:()=>({matches:true}),scrollTo(){},BiteOwnerSession:{watchBoot(){}},BiteOwnerProfessional:{clear(){},async sync(o){events.push("professional");if(stale)access.property.id="other";if(rollout)o?.onRender?.();return rollout},preloadPOS(){}},BiteCapabilities:{has:()=>true}};
 const wrapper=new Function("document","window","location","access","events","slow","errors","URLSearchParams",`let currentUser=null,ownerPushHealthRequest=0,ownerPushHealthBusy=false;async function loadAccessContext(){} function shouldDeferOwnerOverview(){return true} function applyRoleUI(){} function loadCloudData(){events.push('legacy');return slow.promise} function showPage(id){events.push(id)} function startRealtimeOrderUpdates(){events.push('realtime')} function startOwnerCancellationAlerts(){} function syncOwnerPushToken(){} function handlePendingNativeOwnerAction(){} function handlePendingNativeApprovalOpen(){} function showAuthError(e){errors.push(e)} ${source}\nreturn activateSession({id:'synthetic',app_metadata:{}})`);
 const promise=wrapper(document,window,location,access,events,slow,errors,QueryFixture);for(let i=0;i<25;i++)await Promise.resolve();const before={events:[...events],locked};slow.resolve();await promise;return {before,after:{events,locked,errors}};
}
async function testPref(source,error,data,request=1){const fn=new Function("isLocalPreview","syncRequest",source+"\nreturn rolloutEnabled;")(()=>false,1);try{return await fn({getAccess:()=>({property:{id:"p"}}),sb:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({error,data})})})})}},request)}catch(e){return "error:"+e.code}}
for(const [label,opts,want] of [['direct login',{},false],['restored login',{restored:true},false],['legacy fallback',{rollout:false},true],['POS deep link',{route:'?bite_page=pos'},true],['stale property',{stale:true},true]])test('P134 '+label,async()=>{const r=await testBoot(boot,opts);assert.equal(r.before.locked,want);assert.deepEqual(r.after.errors,[]);if(!want)assert.ok(r.before.events.includes('professional'));});
for(const [label,error,data,request,want] of [['network',{code:'FETCH_ERROR'},null,1,'error:FETCH_ERROR'],['professional',null,{owner_workspace:'professional'},1,true],['missing preference',null,null,1,false],['missing schema',{code:'42P01'},null,1,false],['permission denied',{code:'42501'},null,1,'error:42501'],['stale request',null,{owner_workspace:'professional'},2,false]])test('P134 rollout '+label,async()=>assert.equal(await testPref(pref,error,data,request),want));
