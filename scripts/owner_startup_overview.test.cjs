'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const start=html.indexOf('async function activateSession('),end=html.indexOf('\nasync function loadAccessContext()',start);
const ui=html.indexOf('function shouldDeferOwnerOverview()'),uiEnd=html.indexOf('\nasync function logout()',ui);
assert(start>=0&&end>start&&ui>=0&&uiEnd>ui);
const source=html.slice(start,end)+'\n'+html.slice(ui,uiEnd);
function harness({role='owner',property=true,professional=true,modulePresent=true,search='',password=false}={}){
 const calls=[],nodes=new Map(),element=()=>({style:{setProperty(){}},classList:{add(){},remove(){}},remove(){},hidden:false});
 const body={dataset:{},classList:{remove(v){calls.push('splash:'+v);}}};
 const document={body,getElementById(id){if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);},querySelector(){return null;},querySelectorAll(){return [];}};
 const location={search,hash:''},access={role,isPlatformAdmin:role==='super_admin',property:property?{id:'synthetic-property',capabilities:['restaurant_pos']}:null,restaurantId:'synthetic-outlet',needsProperty:false};
 const window={location,scrollTo(){},matchMedia:()=>({matches:true}),BiteHospitality:{applyShell(){}},BiteCapabilities:{has:()=>true}};
 if(modulePresent)window.BiteOwnerProfessional={clear(){calls.push('clear');},async sync(){calls.push('professional');return professional;}};
 const c={window,document,location,access,URLSearchParams,currentUser:null,ownerReviewScope:null,ownerPushHealthRequest:0,ownerPushHealthBusy:false,BiteOwner:{activatePage(){calls.push('activate-page');}},async loadAccessContext(){calls.push('access');},async loadCloudData(){calls.push('cloud');},async showPage(id){calls.push('page:'+id);},startRealtimeOrderUpdates(){calls.push('realtime');},startOwnerCancellationAlerts(){calls.push('cancellations');},async syncOwnerPushToken(){calls.push('push');},async handlePendingNativeOwnerAction(){},async handlePendingNativeApprovalOpen(){},showAuthError(message){calls.push('auth-error:'+message);}};
 vm.createContext(c);vm.runInContext(source,c);
 return {c,calls,run:()=>c.activateSession({id:'synthetic-user',app_metadata:{must_change_password:password}})};
}
test('Professional startup avoids hidden Overview request and keeps legacy cloud baseline and alerts',async()=>{
 const h=harness();await h.run();assert.equal(h.calls.filter(v=>v==='page:overview').length,0);
 for(const k of ['access','activate-page','cloud','professional','splash:bite-session-check','realtime','cancellations','push'])assert.ok(h.calls.includes(k),k);
 assert.ok(h.calls.indexOf('cloud')<h.calls.indexOf('professional'));
 assert.ok(h.calls.indexOf('professional')<h.calls.indexOf('splash:bite-session-check'));
 assert.ok(!h.calls.some(v=>v.startsWith('auth-error:')));
});
test('Legacy fallback opens once after rollout is checked; direct POS deep link remains intact',async()=>{
 const h=harness({professional:false,search:'?bite_page=pos'});await h.run();
 assert.equal(h.calls.filter(v=>v==='page:overview').length,1);
 assert.ok(h.calls.indexOf('professional')<h.calls.indexOf('page:overview'));
 assert.ok(h.calls.indexOf('page:overview')<h.calls.indexOf('splash:bite-session-check'));
 assert.ok(h.calls.includes('page:pos'));
 const pos=harness({search:'?bite_page=pos'});await pos.run();assert.ok(pos.calls.includes('page:pos'));assert.ok(!pos.calls.includes('page:overview'));
});
test('Existing paths for unlinked owners, missing module, Admin and forced password remain available',async()=>{
 for(const opts of [{property:false},{modulePresent:false},{role:'super_admin'}]){
  const h=harness(opts);await h.run();assert.equal(h.calls.filter(v=>v==='page:overview').length,1);assert.ok(h.calls.indexOf('page:overview')<h.calls.indexOf('cloud'));
 }
 const h=harness({password:true});await h.run();assert.ok(!h.calls.includes('cloud'));assert.ok(!h.calls.includes('professional'));assert.ok(!h.calls.includes('realtime'));
});
test('Do not load legacy overview when a late rollout reply belongs to a different property',async()=>{
 const h=harness();h.c.window.BiteOwnerProfessional.sync=async()=>{h.c.access.property={id:'changed-property'};return false;};await h.run();assert.ok(!h.calls.includes('page:overview'));
});
