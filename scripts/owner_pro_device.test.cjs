'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-device.js'),'utf8');
const safeHealth=()=>({status:'FCM_DEVICE_REGISTERED',devices:{registered:2,enabled:1,supports_order_actions:1,seen_within_48h:1},outbox:{sampled_events:5,submitted_to_fcm:2,failed:1,queued:1,retry:1,processing:0,no_devices:0},delivered_to_phone:'NOT_VERIFIED'});
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};}
function setup({bridge,restaurantId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',role='owner',permitted=true}={}){
 let factory,now=Date.parse('2026-11-30T06:30:00Z'),alive=true,memberRole=role,allowed=permitted,response={data:safeHealth(),error:null},sync=async()=>true,timerId=0;
 const scope={userId:'11111111-1111-4111-8111-111111111111',propertyId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',restaurantId,key:'scope-a',version:1},calls=[],timers=new Map(),toasts=[];
 const E=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const A={actions:{},actionMeta:{},dom:{querySelectorAll:()=>[]},can:()=>alive&&allowed,scope:()=>({...scope}),current:s=>alive&&s.key===scope.key&&s.userId===scope.userId&&s.restaurantId===scope.restaurantId,assertCurrent(s){if(!A.current(s))throw Object.assign(Error('stale scope'),{code:'BITE_STALE_SCOPE'});},ctx:{getAccess:()=>({isPlatformAdmin:false,memberships:memberRole&&scope.restaurantId?[{restaurant_id:scope.restaurantId,role:memberRole}]:[]}),sb:{functions:{invoke:async(name,args)=>{calls.push({name,args:JSON.parse(JSON.stringify(args))});return typeof response==='function'?response(name,args):response;}}},syncOwnerPushTokenForScope:async s=>{calls.push({sync:{...s}});return sync(s);}},e:E,
  note:(text,tone)=>'<aside class="'+(tone||'info')+'">'+E(text)+'</aside>',metric:(label,value,note)=>'<div>'+E(label)+' '+E(value)+' '+E(note)+'</div>',panel:(title,body,actions='')=>'<section><h2>'+E(title)+'</h2>'+body+actions+'</section>',btn:(label,action)=>'<button type="button" data-act="'+action+'"><span>'+E(label)+'</span></button>',
  on(id,fn,required){A.actions[id]=fn;A.actionMeta[id]={required};},modal(options){A.lastModal?.onClose?.();A.lastModal=options;},close(){A.lastModal?.onClose?.();A.lastModal=null;},toast:s=>toasts.push(s),refresh(){A.refreshCount=(A.refreshCount||0)+1;}
 };
 class Clock extends Date{static now(){return now;}}
 const root={BiteOwnerProfessional:{register(name,f){assert.equal(name,'devices');factory=f;}},Capacitor:{Plugins:bridge?{BiteOwnerPush:bridge}:{}},setTimeout(fn){const id=++timerId;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);}};
 vm.runInNewContext(source,{window:root,Date:Clock,Math,Number,String,Array,Object,Error,Map,Set,JSON,Promise});const resource=factory(A);
 return{A,resource,calls,scope,toasts,timers,setResponse:r=>response=r,setRole:r=>memberRole=r,setAllowed:v=>allowed=v,setSync:fn=>sync=fn,advance:ms=>now+=ms,destroy:()=>{alive=false;resource.clear();}};
}
test('device resource load and panel make no RPC, test push, token access or native permission request',async()=>{
 const h=setup({bridge:{enable(){assert.fail('Native enable called on load');}}});await h.resource.load(h.scope);const html=h.A.devices.panel();
 assert.equal(h.calls.length,0);assert.match(html,/device-settings/);assert.match(html,/device-health/);assert.match(html,/device-test-open/);
 assert.deepEqual(Object.keys(h.A.actions),['device-settings','device-health','device-test-open','device-test-send']);
 for(const m of Object.values(h.A.actionMeta))assert.equal(m.required,'settings');
 assert(!/service_role|fcm_token/.test(JSON.stringify(h.A.devices)));
});
test('web or older APK shows manual Android guidance without fabricating permission',async()=>{
 const h=setup();assert.equal(await h.A.actions['device-settings'](),false);assert.equal(h.calls.length,0);
 assert.match(h.A.lastModal.body,/Android Settings/);assert.match(h.A.lastModal.body,/Browser/);assert.doesNotMatch(h.A.lastModal.body,/permission granted|notifications enabled/i);
});
test('native settings await is scope checked and does not report stale success',async()=>{
 const pending=deferred();let opens=0;const h=setup({bridge:{enable(){},openNotificationSettings:async()=>{opens++;await pending.promise;}}});
 const first=h.A.actions['device-settings']();h.scope.key='new-scope';pending.resolve();assert.equal(await first,false);assert.equal(opens,1);assert.equal(h.toasts.length,0);
 const success=setup({bridge:{enable(){},openNotificationSettings:async()=>true}});assert.equal(await success.A.actions['device-settings'](),true);assert.match(success.toasts[0],/Android/);
});
test('health reads one exact outlet, whitelists aggregate data, and never equates FCM submitted with phone delivery',async()=>{
 const h=setup(),health={...safeHealth(),fcm_token:'PRIVATE-TOKEN',device_id:'PRIVATE-DEVICE',note:'PRIVATE-NOTE'};h.setResponse({data:health,error:null});
 const result=await h.A.actions['device-health']();assert.equal(h.calls.length,1);assert.deepEqual(h.calls[0],{name:'bite-owner-push-health',args:{body:{restaurant_id:h.scope.restaurantId}}});
 assert.equal(result.delivered_to_phone,'NOT_VERIFIED');assert.doesNotMatch(JSON.stringify(result)+h.A.lastModal.body+h.A.devices.panel(),/PRIVATE-/);
 assert.match(h.A.lastModal.body,/Phone delivery NOT VERIFIED/);assert.match(h.A.lastModal.body,/FCM submitted/);assert.equal(h.calls.filter(c=>c.sync).length,0);
});
test('invalid diagnostic counts or delivery assertion fail closed without displaying raw response',async()=>{
 for(const data of [{...safeHealth(),delivered_to_phone:'DELIVERED'}, {...safeHealth(),devices:{...safeHealth().devices,enabled:31}}, {...safeHealth(),outbox:{...safeHealth().outbox,sampled_events:1}}]){
  const h=setup();h.setResponse({data:{...data,secret:'PRIVATE'},error:null});assert.equal(await h.A.actions['device-health'](),false);
  assert.match(h.A.lastModal.body,/पुष्टि नहीं/);assert.doesNotMatch(h.A.lastModal.body,/PRIVATE|FCM_DEVICE_REGISTERED|DELIVERED/);
 }
});
test('duplicate health requests are suppressed and stale response cannot replace new workspace',async()=>{
 const h=setup(),pending=deferred();h.setResponse(()=>pending.promise);const first=h.A.actions['device-health']();assert.equal(await h.A.actions['device-health'](),false);assert.equal(h.calls.length,1);
 h.scope.key='different';pending.resolve({data:safeHealth(),error:null});assert.equal(await first,false);assert.doesNotMatch(h.A.lastModal.body,/Active Partner devices/);h.resource.clear();
});
test('only current property-setting Owner with restaurant Owner membership can diagnose or test',async()=>{
 for(const opts of [{role:'manager'},{role:'staff'},{role:null},{restaurantId:null},{permitted:false}]){
  const h=setup(opts);await assert.rejects(()=>h.A.actions['device-health'](),/Owner/);assert.throws(()=>h.A.actions['device-test-open'](),/Owner/);assert.equal(h.calls.length,0);
 }
});
test('test send requires explicit open-and-confirm intent and never runs from load or closing dialog',async()=>{
 const h=setup();await h.resource.load(h.scope);assert.equal(await h.A.actions['device-test-send'](),false);assert.equal(h.calls.length,0);
 h.A.actions['device-test-open']();assert.equal(h.calls.length,0);assert.match(h.A.lastModal.body,/वास्तविक test notification/);h.A.close();assert.equal(await h.A.actions['device-test-send'](),false);assert.equal(h.calls.length,0);
});
test('explicit test awaits scoped token sync, sends only restaurant ID, and enforces a 60-second retry window',async()=>{
 const h=setup({bridge:{enable(){assert.fail('Token read belongs to scoped existing adapter');}}});h.setResponse({data:{scheduled:true,delay_seconds:8,device_count:2,fcm_token:'PRIVATE'},error:null});
 h.A.actions['device-test-open']();assert.equal(await h.A.actions['device-test-send'](),true);
 assert.equal(h.calls.filter(c=>c.sync).length,1);assert.equal(h.calls[0].sync.restaurantId,h.scope.restaurantId);
 assert.deepEqual(h.calls[1],{name:'bite-owner-push-test',args:{body:{restaurant_id:h.scope.restaurantId}}});
 assert.match(h.A.lastModal.body,/schedule किया/);assert.match(h.A.lastModal.body,/phone delivery की पुष्टि इस response में नहीं/);assert.doesNotMatch(h.A.lastModal.body,/PRIVATE/);
 assert.equal(h.A.actions['device-test-open'](),false);assert.equal(await h.A.actions['device-test-send'](),false);h.advance(59999);assert.equal(h.A.actions['device-test-open'](),false);assert.equal(h.calls.length,2);
 h.advance(1);assert.equal(h.A.actions['device-test-open'](),true);assert.equal(await h.A.actions['device-test-send'](),true);assert.equal(h.calls.filter(c=>c.name==='bite-owner-push-test').length,2);
 h.resource.clear();assert.equal(h.timers.size,0);
});
test('Owner or outlet change during optional registration prevents any push-test request',async()=>{
 for(const change of [h=>{h.scope.restaurantId='different';},h=>h.setRole('manager'),h=>h.setAllowed(false)]){
  const h=setup({bridge:{enable(){}}}),pending=deferred();h.setSync(()=>pending.promise);h.A.actions['device-test-open']();const first=h.A.actions['device-test-send']();change(h);pending.resolve(true);assert.equal(await first,false);assert.equal(h.calls.filter(c=>c.name).length,0);h.resource.clear();
 }
});
test('provider cooldown is bounded and displayed separately from successful scheduling',async()=>{
 const h=setup();h.setResponse({data:null,error:{context:{status:429,json:async()=>({code:'test_cooldown',retry_after_seconds:999,secret:'PRIVATE'})}}});h.A.actions['device-test-open']();assert.equal(await h.A.actions['device-test-send'](),false);
 assert.match(h.A.lastModal.body,/Server cooldown/);assert.match(h.A.lastModal.body,/60 seconds/);assert.doesNotMatch(h.A.lastModal.body,/PRIVATE|test server ने schedule/);assert.equal(h.A.actions['device-test-open'](),false);assert.equal(h.calls.length,1);
});
test('no device, expired auth and unavailable server produce specific non-success states',async()=>{
 for(const [status,code,expected]of [[409,'no_device',/active registered Partner device नहीं/],[401,'',/Owner session/],[403,'',/Owner session/],[503,'',/server ने स्वीकार नहीं/]]){
  const h=setup();h.setResponse({data:{code,error:'PRIVATE DETAILS'},error:{context:{status,json:async()=>({code,error:'PRIVATE DETAILS'})}}});h.A.actions['device-test-open']();assert.equal(await h.A.actions['device-test-send'](),false);
  assert.match(h.A.lastModal.body,expected);assert.doesNotMatch(h.A.lastModal.body,/PRIVATE DETAILS|test server ने schedule/);assert.equal(h.timers.size,0);
 }
});
test('unknown transport or malformed success keeps an honest unconfirmed cooldown and suppresses repeat',async()=>{
 for(const result of [()=>Promise.reject(Error('PRIVATE transport detail')),{data:{scheduled:false,error:'PRIVATE'},error:null}]){
  const h=setup();h.setResponse(result);h.A.actions['device-test-open']();assert.equal(await h.A.actions['device-test-send'](),false);assert.match(h.A.lastModal.body,/पुष्टि नहीं मिली/);assert.doesNotMatch(h.A.lastModal.body,/PRIVATE|test server ने schedule/);assert.equal(h.A.actions['device-test-open'](),false);assert.equal(h.calls.length,1);h.resource.clear();
 }
});
test('scope change while parsing an error response cannot publish a cooldown into another property',async()=>{
 const h=setup(),pending=deferred();h.setResponse({data:null,error:{context:{status:429,json:()=>pending.promise}}});h.A.actions['device-test-open']();const first=h.A.actions['device-test-send']();await Promise.resolve();await Promise.resolve();h.scope.key='new-property';pending.resolve({code:'test_cooldown',retry_after_seconds:10});assert.equal(await first,false);assert.doesNotMatch(h.A.lastModal.body,/Server cooldown/);h.resource.clear();
});

test('English notification settings retain the selected language across test responses, cooldown and a language switch',async()=>{
 const h=setup(),a=h.A;
 const locale=require('../assets/owner-pro-i18n.js');
 a.s={uiLanguage:'en'};
 a.localize=value=>locale.translate(value,a.s.uiLanguage);
 const note=a.note;
 a.note=(message,tone)=>note(a.localize(message),tone);
 assert.match(a.devices.panel(),/Notification status has not been checked for this workspace/);
 h.setResponse({data:{scheduled:true,delay_seconds:8,device_count:2}});
 await a.actions['device-test-open']();
 assert.equal(await a.actions['device-test-send'](),true);
 assert.match(a.lastModal.body,/2 registered devices/);
 assert.match(a.lastModal.body,/about 8 seconds/);
 assert.match(a.lastModal.body,/in 60 seconds/);
 assert.doesNotMatch(a.lastModal.body,/[\u0900-\u097f]/u);
 h.advance(1000);
 assert.match(a.devices.panel(),/Next test in 59s/);
 a.s.uiLanguage='hi';
 await a.actions['device-test-open']();
 assert.match(a.lastModal.body,/अगला test 59 seconds बाद/);
 assert.doesNotMatch(a.lastModal.body,/Test scheduled for/);
});

test('P136 notification denial guidance keeps the durable Orders fallback available without sending a push',async()=>{
 const h=setup(),a=h.A;a.s={uiLanguage:'en'};
 const english=a.devices.panel();assert.match(english,/If notifications are blocked or silent/);assert.match(english,/open Orders and refresh when connected/);assert.match(english,/sound are not guaranteed/);
 await a.actions['device-settings']();assert.match(a.lastModal.body,/open Orders and refresh/);
 a.s.uiLanguage='hi';assert.match(a.devices.panel(),/Orders खोलें/);assert.match(a.devices.panel(),/गारंटी नहीं/);assert.equal(h.calls.length,0);
 const hotel=setup({restaurantId:null});hotel.A.s={uiLanguage:'en'};assert.doesNotMatch(hotel.A.devices.panel(),/open Orders and refresh/);assert.equal(hotel.calls.length,0);
});
