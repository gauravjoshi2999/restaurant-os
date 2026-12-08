'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const start=html.indexOf('async function activateSession('),end=html.indexOf('\nasync function loadAccessContext()',start);
const ui=html.indexOf('function shouldDeferOwnerOverview()'),uiEnd=html.indexOf('\nasync function logout()',ui);
assert(start>=0&&end>start&&ui>=0&&uiEnd>ui);
const source=html.slice(start,end)+'\n'+html.slice(ui,uiEnd);
function harness({role='owner',property=true,professional=true,modulePresent=true,search='',password=false,restored=true}={}){
 const calls=[],nodes=new Map(),element=()=>({style:{setProperty(){}},classList:{add(){},remove(){}},remove(){},hidden:false});
 const flags=new Set(restored?['bite-session-check']:[]);
 const body={dataset:{},classList:{contains(v){return flags.has(v);},add(v){flags.add(v);calls.push('guard:'+v);},remove(v){flags.delete(v);calls.push('splash:'+v);}}};
 const document={body,getElementById(id){if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);},querySelector(){return null;},querySelectorAll(){return [];}};
 const location={search,hash:''},access={role,isPlatformAdmin:role==='super_admin',property:property?{id:'synthetic-property',capabilities:['restaurant_pos']}:null,restaurantId:'synthetic-outlet',needsProperty:false};
 const window={location,scrollTo(){},matchMedia:()=>({matches:true}),BiteOwnerSession:{watchBoot(){calls.push('watchdog');}},BiteHospitality:{applyShell(){}},BiteCapabilities:{has:()=>true}};
 if(modulePresent)window.BiteOwnerProfessional={clear(){calls.push('clear');},async sync(options={}){calls.push('professional');if(professional)options.onRender?.();return professional;},preloadPOS(){calls.push('preload');}};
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

test('restored Professional startup reveals only the verified shell without waiting for hidden legacy data',async()=>{
 const h=harness();let finishCloud,render;
 h.c.loadCloudData=async()=>{h.calls.push('cloud');await new Promise(resolve=>finishCloud=resolve);h.calls.push('cloud-complete');};
 h.c.window.BiteOwnerProfessional.sync=async(options)=>{h.calls.push('professional');await new Promise(resolve=>render=()=>{options.onRender?.();resolve();});return true;};
 const run=h.run();await new Promise(resolve=>setImmediate(resolve));
 assert.ok(h.calls.includes('professional'),'Professional read starts before legacy completes');
 assert.ok(!h.calls.includes('splash:bite-session-check'),'guard still covers unverified shell');
 render();await new Promise(resolve=>setImmediate(resolve));
 assert.ok(h.calls.includes('splash:bite-session-check'),'verified shell visible before hidden legacy data finishes');
 assert.ok(!h.calls.includes('realtime'));assert.ok(!h.calls.includes('preload'));
 finishCloud();await run;
 assert.ok(h.calls.indexOf('splash:bite-session-check')<h.calls.indexOf('cloud-complete'));
 assert.ok(h.calls.indexOf('cloud-complete')<h.calls.indexOf('realtime'));
 assert.ok(h.calls.indexOf('realtime')<h.calls.indexOf('preload'));
});
test('late rollout callback after property change cannot reveal or start the old session',async()=>{
 const h=harness();let render;
 h.c.window.BiteOwnerProfessional.sync=async(options)=>{await new Promise(resolve=>render=()=>{options.onRender?.();resolve();});return false;};
 const run=h.run();await new Promise(resolve=>setImmediate(resolve));h.c.access.property={id:'other-property'};render();await run;
 assert.ok(!h.calls.includes('splash:bite-session-check'));assert.ok(!h.calls.includes('realtime'));assert.ok(!h.calls.includes('preload'));
});
test('restored recovery and legacy rollout fallback keep the boot guard until initialization completes',async()=>{
 for(const opts of [{professional:false},{search:'?type=recovery'},{search:'?bite_page=pos'}]){
  const h=harness(opts);let finish;
  h.c.loadCloudData=async()=>{await new Promise(resolve=>finish=resolve);};
  const run=h.run();await new Promise(resolve=>setImmediate(resolve));assert.ok(!h.calls.includes('splash:bite-session-check'));
  finish();await run;assert.ok(h.calls.includes('splash:bite-session-check'));
 }
});
test('interactive login reveals only verified Professional shell before hidden cloud data; recovery/password flow does not preload',async()=>{
 const h=harness({restored:false});let finish,render;
 h.c.loadCloudData=async()=>{await new Promise(resolve=>finish=resolve);};
 h.c.window.BiteOwnerProfessional.sync=async options=>{h.calls.push('professional');await new Promise(resolve=>render=()=>{options.onRender?.();resolve();});return true;};
 const run=h.run();await new Promise(resolve=>setImmediate(resolve));
 assert.ok(h.calls.includes('professional'));assert.ok(h.c.document.body.classList.contains('bite-session-check'));assert.ok(h.calls.includes('watchdog'));
 render();await new Promise(resolve=>setImmediate(resolve));assert.ok(!h.c.document.body.classList.contains('bite-session-check'));assert.ok(!h.calls.includes('realtime'));assert.ok(!h.calls.includes('preload'));
 finish();await run;assert.ok(h.calls.includes('realtime'));assert.ok(h.calls.includes('preload'));
 const recovery=harness({restored:false,search:'?type=recovery'});await recovery.run();assert.ok(!recovery.calls.includes('preload'));
 const password=harness({password:true});await password.run();assert.ok(!password.calls.includes('preload'));
});

test('P134 sign-out during delayed access cannot reveal old workspace',async()=>{
 const h=harness({restored:false});let finish;h.c.loadAccessContext=()=>new Promise(resolve=>finish=resolve);
 const run=h.run();h.c.currentUser=null;finish();await run;
 assert.ok(!h.calls.includes('activate-page'));assert.ok(!h.calls.includes('professional'));assert.notEqual(h.c.document.getElementById('mainApp').style.display,'block');assert.ok(!h.calls.includes('realtime'));
});
test('P134 sign-out during parallel boot prevents late reveal and old-session initialization',async()=>{
 const h=harness({restored:false});let finish,render;h.c.loadCloudData=()=>new Promise(resolve=>finish=resolve);
 h.c.window.BiteOwnerProfessional.sync=async options=>{h.calls.push('professional');await new Promise(resolve=>render=()=>{options.onRender?.();resolve();});return false;};
 const run=h.run();await new Promise(resolve=>setImmediate(resolve));assert.ok(h.calls.includes('professional'));assert.ok(h.c.document.body.classList.contains('bite-session-check'));
 h.c.currentUser=null;render();finish();await run;
 assert.ok(!h.calls.includes('splash:bite-session-check'));assert.ok(!h.calls.includes('page:overview'));assert.ok(!h.calls.includes('realtime'));assert.ok(!h.calls.includes('preload'));
});
test('P134 logout invalidates pending boot immediately, even while Auth cleanup is still pending',async()=>{
 const h=harness({restored:false});let finish,render;
 h.c.loadCloudData=()=>new Promise(resolve=>finish=resolve);
 h.c.window.BiteOwnerProfessional.sync=async options=>{h.calls.push('professional');await new Promise(resolve=>render=()=>{options.onRender?.();resolve();});return false;};
 const run=h.run();await new Promise(resolve=>setImmediate(resolve));assert.ok(h.calls.includes('professional'));assert.ok(h.c.currentUser);
 const logoutStart=html.indexOf('async function logout(){'),logoutEnd=html.indexOf('clearOwnerReviews();',logoutStart);
 assert.ok(logoutStart>=0&&logoutEnd>logoutStart);
 vm.runInContext(html.slice(logoutStart+'async function logout(){'.length,logoutEnd),h.c);
 assert.ok(h.c.currentUser,'SDK sign-out is not yet complete');render();finish();await run;
 assert.ok(!h.calls.includes('splash:bite-session-check'));assert.ok(!h.calls.includes('page:overview'));assert.ok(!h.calls.includes('realtime'));assert.ok(!h.calls.includes('preload'));
});
test('P134 actual Professional sync cannot mount after logout clears an outstanding rollout read',async()=>{
 const code=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-core.js'),'utf8');
 let finish,created=0,read=0,rendered=0;
 const access={role:'owner',property:{id:'synthetic-property'},memberships:[]},user={id:'synthetic-user',app_metadata:{}};
 const document={body:{classList:{remove(){}}},getElementById:()=>null,createElement(){created++;throw Error('Stale workspace must not mount');}};
 const root={document,location:{hostname:'example.test',search:'',hash:''}};
 const vmContext={window:root,URLSearchParams};vm.createContext(vmContext);vm.runInContext(code,vmContext);
 root.BiteOwnerProfessional.init({getAccess:()=>access,getUser:()=>user,sb:{from:()=>({select:()=>({eq:()=>({maybeSingle:()=>{read++;return new Promise(resolve=>finish=resolve);}})})})}});
 const pending=root.BiteOwnerProfessional.sync({onRender:()=>rendered++});
 assert.equal(read,1);root.BiteOwnerProfessional.clear();finish({data:{owner_workspace:'professional'},error:null});
 assert.equal(await pending,false);assert.equal(created,0);assert.equal(rendered,0);assert.equal(root.BiteOwnerProfessional.active(),false);
});
