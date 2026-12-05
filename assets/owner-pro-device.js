/* Existing Partner notification controls for the authenticated Owner workspace.
 * Aggregate diagnostics only; no FCM token, device identifier or service credential is retained here. */
(function(root){
'use strict';
root.BiteOwnerProfessional.register('devices',function(A){
  const D=A.dom,E=A.e;
  let epoch=0,timer=null,dialogSequence=0;
  const S={scope:null,health:null,healthAt:null,healthError:'',healthBusy:false,testBusy:false,test:null,cooldownUntil:0,dialog:null,testIntent:null};
  const localize=text=>A.localize?.(text)??text;
  const native=()=>root.Capacitor?.Plugins?.BiteOwnerPush;
  const remaining=()=>Math.max(0,Math.ceil((S.cooldownUntil-Date.now())/1000));
  function owner(scope=A.scope()){
    const access=A.ctx.getAccess();
    return A.can('settings')&&!access.isPlatformAdmin&&!!scope.userId&&!!scope.restaurantId&&
      (access.memberships||[]).some(m=>m.restaurant_id===scope.restaurantId&&m.role==='owner');
  }
  function assertSettings(scope,expectedEpoch=epoch){
    A.assertCurrent(scope);
    if(expectedEpoch!==epoch)throw Object.assign(Error('Workspace बदल गया है।'),{code:'BITE_STALE_SCOPE'});
    if(!A.can('settings'))throw Error('इस device setting के लिए वर्तमान Owner access चाहिए।');
  }
  function assertOwner(scope,expectedEpoch=epoch){
    assertSettings(scope,expectedEpoch);
    if(!owner(scope))throw Error('इस restaurant की verified Owner membership चाहिए।');
  }
  function stopTimer(){if(timer!==null){root.clearTimeout(timer);timer=null;}}
  function clear(){
    epoch++;stopTimer();
    Object.assign(S,{scope:null,health:null,healthAt:null,healthError:'',healthBusy:false,testBusy:false,test:null,cooldownUntil:0,dialog:null,testIntent:null});
  }
  function activate(scope=A.scope()){
    assertSettings(scope);
    if(S.scope?.key!==scope.key){clear();S.scope=scope;}
    return scope;
  }
  async function load(scope){if(S.scope?.key!==scope.key){clear();S.scope=scope;}}
  function current(scope,expectedEpoch){return expectedEpoch===epoch&&A.current(scope)&&owner(scope);}
  function nativeSummary(){
    const bridge=native();
    if(typeof bridge?.enable!=='function')return 'इस device में Partner phone push की सुविधा नहीं मिली। Browser में यह सामान्य है; phone push के लिए signed Bite Partner APK चाहिए।';
    return typeof bridge.openNotificationSettings==='function'?'इस device में Partner phone push और Android notification settings shortcut उपलब्ध हैं। Permission की वास्तविक स्थिति Android में जाँचें।':'Partner phone push की सुविधा उपलब्ध है। Notification settings shortcut के लिए नया APK चाहिए; Android settings से permission और sound देखें।';
  }
  function guidance(){
    const settings=A.note('Android Settings → Apps → Bite Partner → Notifications → New restaurant orders में permission, sound और lock-screen visibility जाँचें। Browser का sound और Android phone push अलग settings हैं।');
    // OS permission is not inferred from a bridge or registered server device.
    // A restaurant Owner can continue from the persisted Orders screen.
    const fallback=owner()?A.note(A.s?.uiLanguage==='en'
      ? 'If notifications are blocked or silent, open Orders and refresh when connected to review confirmed pending orders. Lock-screen alerts and sound are not guaranteed.'
      : 'Notifications बंद हों या आवाज़ न आए तो Orders खोलें। इंटरनेट मिलने पर refresh करके confirmed pending orders देखें। Lock-screen alert और आवाज़ की गारंटी नहीं है।','warning'):'';
    return settings+fallback;
  }
  function nextTest(seconds, short=false){
    if(A.s?.uiLanguage==='en')return short?`Next test in ${seconds}s`:`You can start another test in ${seconds} seconds.`;
    return short?'अगला test '+seconds+'s बाद':'अगला test '+seconds+' seconds बाद किया जा सकता है।';
  }
  function testLabel(){return S.testBusy?'Test request की पुष्टि बाकी…':remaining()>0?nextTest(remaining(),true):'Lock-screen push test';}
  function testButton(){
    return A.btn(testLabel(),'device-test-open',{},'secondary','bell').replace('<button ','<button data-device-test-button'+(S.testBusy||remaining()>0?' disabled aria-disabled="true"':'')+' ');
  }
  function healthSummary(){
    if(!S.health)return S.healthError?A.note(S.healthError,'warning'):A.note('Push health अभी जाँची नहीं गई है। Health check कोई notification नहीं भेजता।');
    const h=S.health;
    return '<div class="metrics">'+A.metric('Active Partner devices',h.devices.enabled,'Server registration')+A.metric('FCM को submitted',h.outbox.submitted_to_fcm,'Phone delivery verified नहीं')+A.metric('Pending events',h.outbox.queued+h.outbox.retry+h.outbox.processing,'Sampled push history')+'</div>'+
      A.note('Phone delivery NOT VERIFIED. FCM को submit होना Android पर notification दिखने का प्रमाण नहीं है।');
  }
  function panelContent(){
    if(!A.can('settings'))return '';
    const scope=A.scope(),same=S.scope?.key===scope.key;
    return A.panel('फ़ोन notifications और push',A.note(nativeSummary())+(same?healthSummary():A.note('इस workspace की push health अभी जाँची नहीं गई है।'))+(!owner(scope)?A.note('Server push health और test के लिए इस property से जुड़ा restaurant outlet और उसकी Owner membership चाहिए।'):'')+guidance(),
      A.btn('Phone notification settings','device-settings',{},'secondary','settings')+(owner(scope)?A.btn(S.healthBusy?'Health पढ़ रहे हैं…':'Push health जाँचें','device-health',{},'secondary','refresh').replace('<button ','<button '+(S.healthBusy?'disabled aria-disabled="true" ':'') )+testButton():''));
  }
  function panel(){const html=panelContent();return html?'<div data-device-panel>'+html+'</div>':'';}
  function show(kind,title,body,footer=''){
    const ticket=++dialogSequence;S.dialog={kind,ticket};
    A.modal({title,body,footer:footer||A.btn('बंद करें','close-modal',{},'secondary'),onClose(){if(S.dialog?.ticket===ticket){S.dialog=null;S.testIntent=null;}}});
    return ticket;
  }
  function paint(){if(S.scope&&A.current(S.scope))for(const node of D.querySelectorAll?.('[data-device-panel]')||[])node.innerHTML=panelContent();}
  function updateCountdown(){
    const seconds=remaining();
    for(const button of D.querySelectorAll?.('[data-device-test-button]')||[]){
      button.disabled=S.testBusy||seconds>0;button.setAttribute('aria-disabled',String(button.disabled));
      const label=button.querySelector?.('span:last-child');if(label)label.textContent=localize(testLabel());
    }
    for(const node of D.querySelectorAll?.('[data-device-cooldown]')||[]){
      const message=seconds>0?nextTest(seconds):'Cooldown पूरा हुआ। नया test शुरू करने के लिए settings panel का बटन दबाएँ।';
      node.textContent=localize(message);
    }
  }
  function scheduleCountdown(){
    stopTimer();updateCountdown();
    if(remaining()>0&&S.scope&&A.current(S.scope)&&owner(S.scope))timer=root.setTimeout(()=>{timer=null;scheduleCountdown();},1000);
  }
  function cleanHealth(data){
    const d=data?.devices,o=data?.outbox,count=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
    if(!['FCM_DEVICE_REGISTERED','NO_ACTIVE_PARTNER_DEVICE'].includes(data?.status)||!d||!o||data.delivered_to_phone!=='NOT_VERIFIED'||
      !['registered','enabled','supports_order_actions','seen_within_48h'].every(k=>count(d[k],30))||
      !['sampled_events','submitted_to_fcm','failed','queued','retry','processing','no_devices'].every(k=>count(o[k],100))||
      d.enabled>d.registered||d.supports_order_actions>d.enabled||d.seen_within_48h>d.enabled||
      ['submitted_to_fcm','failed','queued','retry','processing','no_devices'].reduce((n,k)=>n+o[k],0)>o.sampled_events||
      (data.status==='FCM_DEVICE_REGISTERED')!==(d.enabled>0))throw Error('Push diagnostic का सुरक्षित format verify नहीं हुआ।');
    return {status:data.status,devices:Object.fromEntries(['registered','enabled','supports_order_actions','seen_within_48h'].map(k=>[k,d[k]])),outbox:Object.fromEntries(['sampled_events','submitted_to_fcm','failed','queued','retry','processing','no_devices'].map(k=>[k,o[k]])),delivered_to_phone:'NOT_VERIFIED'};
  }
  function healthBody(){
    const h=S.health;
    if(!h)return A.note(S.healthError||'Server से current outlet की aggregate device और push-event स्थिति पढ़ रहे हैं…',S.healthError?'warning':'info')+guidance();
    return healthSummary()+'<div class="grid cols-2">'+A.panel('Device registration','<div class="detail-grid">'+[
      ['Registered devices',h.devices.registered],['Active devices',h.devices.enabled],['Order-action support',h.devices.supports_order_actions],['पिछले 48h में देखे',h.devices.seen_within_48h]
    ].map(([label,value])=>'<div class="detail-item"><span>'+E(localize(label))+'</span><strong>'+value+'</strong></div>').join('')+'</div>')+
      A.panel('हाल के push events','<div class="detail-grid">'+[['Sampled events',h.outbox.sampled_events],['FCM submitted',h.outbox.submitted_to_fcm],['Failed',h.outbox.failed],['Queued / retry / processing',h.outbox.queued+h.outbox.retry+h.outbox.processing],['No device',h.outbox.no_devices]].map(([label,value])=>'<div class="detail-item"><span>'+E(localize(label))+'</span><strong>'+value+'</strong></div>').join('')+'</div>')+'</div>'+
      A.note(h.devices.enabled?'यह server पर Owner के registered devices का aggregate है। इससे इस browser या phone की permission पुष्ट नहीं होती।':'कोई active Partner device registered नहीं मिला। Signed Partner APK खोलें और notification permission जाँचें।')+A.note(nativeSummary())+guidance();
  }
  async function openSettings(){
    const scope=activate(),token=epoch,bridge=native();
    if(typeof bridge?.openNotificationSettings!=='function'){show('settings','Android notification settings',A.note(nativeSummary())+guidance());return false;}
    try{assertSettings(scope,token);await bridge.openNotificationSettings();assertSettings(scope,token);A.toast('Android notification settings खोली गई हैं। Permission और sound वहीं जाँचें।');return true;}
    catch(error){if(token!==epoch||!A.current(scope))return false;assertSettings(scope,token);show('settings','Notification settings हाथ से खोलें',A.note('Android shortcut नहीं खुला। नीचे का रास्ता इस्तेमाल करें।','warning')+guidance());return false;}
  }
  async function checkHealth(){
    const scope=activate(),token=epoch;assertOwner(scope,token);if(S.healthBusy)return false;
    S.healthBusy=true;S.healthError='';let ticket=show('health','Push health · read-only',A.note('Server से इस restaurant के device और push-event counts पढ़ रहे हैं…'));paint();
    try{
      assertOwner(scope,token);const result=await A.ctx.sb.functions.invoke('bite-owner-push-health',{body:{restaurant_id:scope.restaurantId}});assertOwner(scope,token);
      if(result.error)throw Error('Push health check उपलब्ध नहीं है। Partner login, internet और notification permission जाँचें।');
      const health=cleanHealth(result.data);assertOwner(scope,token);S.health=health;S.healthAt=Date.now();
      if(S.dialog?.ticket===ticket)ticket=show('health','Push health · read-only',healthBody());return health;
    }catch(error){
      if(!current(scope,token))return false;
      S.health=null;S.healthAt=null;S.healthError='Push health की पुष्टि नहीं हो सकी। Partner login और internet जाँचकर फिर कोशिश करें।';
      if(S.dialog?.ticket===ticket)show('health','Push health उपलब्ध नहीं',healthBody());return false;
    }finally{if(current(scope,token)){S.healthBusy=false;paint();}}
  }
  function testBody(){
    const result=S.test;
    if(!result)return A.note('यह वास्तविक test notification आपके इस restaurant के registered Partner device(s) के लिए schedule करेगा। कोई customer order या payment नहीं बनेगा।')+A.note('पुष्टि मिलने पर phone lock करें और लगभग 8 seconds बाद notification स्वयं जाँचें। यह स्क्रीन phone delivery की पुष्टि नहीं कर सकती।')+A.note(nativeSummary());
    let message=result.message;
    if(result.kind==='scheduled'){
      message=A.s?.uiLanguage==='en'
        ? `Test scheduled for ${result.devices} registered ${result.devices===1?'device':'devices'}. Lock the phone and check for a notification after about ${result.delay} seconds.`
        : result.devices+' registered device(s) के लिए test server ने schedule किया है। अब phone lock करें; लगभग '+result.delay+' seconds बाद notification स्वयं जाँचें।';
    }
    return A.note(message,result.kind==='scheduled'?'success':result.kind==='unconfirmed'?'warning':'info')+
      (result.kind==='scheduled'?A.note('Scheduled का अर्थ request server ने स्वीकार की है। Firebase submission या phone delivery की पुष्टि इस response में नहीं है।'):'')+
      (remaining()>0?'<div class="small muted" data-device-cooldown>'+E(nextTest(remaining()))+'</div>':'')+guidance();
  }
  function openTest(){
    const scope=activate(),token=epoch;assertOwner(scope,token);
    if(S.testBusy||remaining()>0){show('test','Lock-screen test की स्थिति',testBody());scheduleCountdown();return false;}
    S.test=null;S.testIntent={scope,epoch:token};
    show('test','Test notification schedule करें?',testBody(),A.btn('अभी नहीं','close-modal',{},'secondary')+A.btn('हाँ, test schedule करें','device-test-send',{},'primary','bell'));
    return true;
  }
  async function errorDetails(result,scope,token){
    const error=result.error;let details=result.data,status=Number(error?.context?.status||error?.status||0);
    if(error?.context?.json){try{assertOwner(scope,token);const parsed=await error.context.json();assertOwner(scope,token);details=parsed||details;}catch(problem){assertOwner(scope,token);}}
    return {status,code:['test_cooldown','no_device'].includes(details?.code)?details.code:'',retry:Math.min(60,Math.max(1,Number(details?.retry_after_seconds)||60))};
  }
  async function sendTest(){
    const intent=S.testIntent;if(!intent||S.dialog?.kind!=='test')return false;
    const scope=intent.scope,token=intent.epoch;assertOwner(scope,token);
    if(S.testBusy||remaining()>0)return false;
    S.testIntent=null;S.testBusy=true;S.test={kind:'pending',message:'Test request की server पुष्टि का इंतज़ार है…'};
    let ticket=show('test','Lock-screen test',testBody()),sent=false;paint();
    try{
      if(typeof native()?.enable==='function'&&typeof A.ctx.syncOwnerPushTokenForScope==='function'){
        assertOwner(scope,token);await A.ctx.syncOwnerPushTokenForScope(scope);assertOwner(scope,token);
      }
      assertOwner(scope,token);S.cooldownUntil=Date.now()+60000;sent=true;
      const result=await A.ctx.sb.functions.invoke('bite-owner-push-test',{body:{restaurant_id:scope.restaurantId}});assertOwner(scope,token);
      if(result.error){
        const info=await errorDetails(result,scope,token);assertOwner(scope,token);
        if(info.status===429||info.code==='test_cooldown'){
          S.cooldownUntil=Date.now()+info.retry*1000;S.test={kind:'cooldown',message:'Server cooldown सक्रिय है। पहले test की notification phone पर जाँचें; नया test अभी नहीं भेजा गया।'};
        }else if(info.status===409||info.code==='no_device'){
          S.cooldownUntil=0;S.test={kind:'unavailable',message:'कोई active registered Partner device नहीं मिला। Signed Partner APK खोलकर notification permission जाँचें।'};
        }else if(info.status===401||info.status===403){
          S.cooldownUntil=0;S.test={kind:'unavailable',message:'Restaurant Owner session की पुष्टि नहीं हुई। Partner app में सही Owner account और restaurant फिर जाँचें।'};
        }else if([400,405,413,503].includes(info.status)){
          S.cooldownUntil=0;S.test={kind:'unavailable',message:'Test request server ने स्वीकार नहीं की। Connection और Partner configuration जाँचकर फिर कोशिश करें।'};
        }else{S.cooldownUntil=Date.now()+60000;S.test={kind:'unconfirmed',message:'Test schedule होने की पुष्टि नहीं मिली। दोबारा भेजने से पहले 60 seconds रुकें और phone जाँचें।'};}
      }else{
        const data=result.data;
        if(data?.scheduled!==true||!Number.isSafeInteger(data.delay_seconds)||data.delay_seconds<1||data.delay_seconds>120||!Number.isSafeInteger(data.device_count)||data.device_count<1||data.device_count>100)throw Error('Unconfirmed test response');
        S.cooldownUntil=Date.now()+60000;
        S.test={kind:'scheduled',devices:data.device_count,delay:data.delay_seconds};
      }
      if(S.dialog?.ticket===ticket)ticket=show('test','Lock-screen test की स्थिति',testBody());return S.test.kind==='scheduled';
    }catch(error){
      if(!current(scope,token))return false;
      S.test={kind:'unconfirmed',message:sent?'Server response की पुष्टि नहीं मिली। Test schedule हुआ हो सकता है; 60 seconds रुककर phone जाँचें।':'Device registration की पुष्टि नहीं हुई। Test request नहीं भेजी गई; Partner app और login फिर जाँचें।'};
      S.cooldownUntil=sent?Date.now()+60000:0;
      if(S.dialog?.ticket===ticket)show('test','Lock-screen test की स्थिति',testBody());return false;
    }finally{if(current(scope,token)){S.testBusy=false;paint();scheduleCountdown();}}
  }
  A.on('device-settings',openSettings,'settings');
  A.on('device-health',checkHealth,'settings');
  A.on('device-test-open',openTest,'settings');
  A.on('device-test-send',sendTest,'settings');
  A.devices={panel};
  return {load,clear,leave(){stopTimer();return true;}};
});
})(window);
