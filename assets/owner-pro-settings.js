/* Real Owner settings, support, subscription and shell presentation. */
(function(root){
'use strict';
root.BiteOwnerProfessionalSettings=function(A,reference){
  const D=A.dom,E=A.e,F=A.field,P=A.panel,B=A.badge,btn=A.btn,nav=A.nav;
  const T=(hi,en)=>A.s.uiLanguage==='en'?en:hi;
  A.form('save-interface-language',v=>{requireOwner();if(!['hi','en'].includes(v.language))throw Error('Invalid language');const scope=A.scope();root.localStorage.setItem('bite_owner_ui_language:'+scope.userId+':'+scope.propertyId,v.language);try{root.localStorage.setItem('bite_owner_boot_language',v.language);}catch{}root.biteSetOwnerBootLanguage?.(v.language);A.s.uiLanguage=v.language;A.refresh();A.toast(T('भाषा सेव हो गई','Language saved'));},'settings');
  const S={presence:null,presenceClaim:null,presencePreview:null,cutover:null,cutoverScope:null,cutoverBlocked:false,loaded:false,preferences:null,restaurant:null,members:[],membersVerified:false,auditVerified:false,catalog:null,paid:null,paidAvailable:false,errors:{},pendingCheckout:null,subSelection:null,usage:null,history:null,tickets:[],requests:[],zones:[],audit:[],savingLogo:null};
  const footer=(label='सेव करें')=>'<div class="form-actions">'+btn('रद्द करें','close-modal',{},'secondary')+'<button class="btn primary" type="submit">'+E(label)+'</button></div>';
  const property=()=>A.ctx.getAccess().property;
  const restaurantOwner=()=>{const a=A.ctx.getAccess();return !a.isPlatformAdmin&&(a.memberships||[]).some(m=>m.restaurant_id===a.restaurantId&&m.role==='owner');};
  const requireOwner=()=>{if(!A.can('settings'))throw Error('यह setting केवल property Owner बदल सकते हैं।');};
  function ensureResult(result){if(result.error)throw result.error;return result.data;}
  async function query(builder,scope=A.scope()){A.assertCurrent(scope);const value=ensureResult(await builder);A.assertCurrent(scope);return value;}
  function changed(name,patch){A.routes[name].render=patch;}
  function errorPanel(key){return S.errors[key]?A.note(S.errors[key],'warning')+btn('फिर कोशिश करें','pro-retry',{},'secondary','refresh'):'';}
  function pendingKey(){const s=A.scope();return 'bite_pro_subscription:'+s.userId+':'+s.propertyId;}
  function readPending(){try{return JSON.parse(root.localStorage.getItem(pendingKey())||'null');}catch{throw Error('Saved payment reference पढ़ा नहीं जा रहा। नया payment शुरू न करें।');}}
  function rememberPending(value){if(value)root.localStorage.setItem(pendingKey(),JSON.stringify(value));else root.localStorage.removeItem(pendingKey());S.pendingCheckout=value;}
  async function subscriptionCall(name,action,fields={}){const scope=A.scope(),result=await A.ctx.sb.functions.invoke(name,{body:{action,property_id:scope.propertyId,...fields}});A.assertCurrent(scope);if(result.error)throw Error('Subscription service से पुष्टि नहीं मिली।');if(result.data?.environment!=='production')throw Error('Production subscription response उपलब्ध नहीं है।');return result.data;}
  const quickViews=new Set(['home','more','settings','language-settings','account-settings','property-profile','business-modules','hotel-settings','billing-settings','notification-settings','integrations']);
  // Only fetch feature-specific records when their screen consumes them.
  // Unknown/non-shell reload contexts retain the conservative full read.
  const scopedViews=Object.freeze({
    'operating-hours':['delivery-zones'],
    'access-settings':['members'],
    'subscription':['subscription','subscription-history'],
    'support':['support'],
    'change-requests':['requests'],
    'audit-log':['audit'],
    'data-tools':['audit'],
    'notifications':[]
  });
  const settingsReadKey=request=>request.view==='property-profile'?['property-public-presence']:quickViews.has(request.view)?['basic-property-settings']:['settings',request.view,request.params||{}];
  async function load(scope,request={view:A.view,params:A.p}){
    // Retain the original immutable scope for deferred history and export actions.
    scope={...scope};A.assertCurrent(scope);
    const p=property();A.s.mode=p.business_type;A.s.role=p.role;A.s.property.id=p.id;A.s.property.name=p.name;A.s.property.address=p.address||'';A.s.property.phone=p.phone||'';
    A.s.settings.checkinTime=String(p.checkin_time||'12:00').slice(0,5);A.s.settings.checkoutTime=String(p.checkout_time||'11:00').slice(0,5);
    A.s.settings.roomService=(p.capabilities||[]).includes('room_service');A.s.settings.tables=(p.capabilities||[]).includes('dine_in');A.s.settings.inventory=(p.capabilities||[]).includes('inventory');
    // Home/More only need property settings. Defer finance, support and plan requests
    // until a feature page is opened; no business command or mutation is deferred.
    const quick=quickViews.has(request.view);
    const needs=key=>!quick&&(!Object.hasOwn(scopedViews,request.view)||scopedViews[request.view].includes(key));
    const jobs=[];
    function task(key,operation){jobs.push((async()=>{try{await operation();delete S.errors[key];}catch(error){A.assertCurrent(scope);S.errors[key]=error.message||'Current records उपलब्ध नहीं हैं।';}})());}
    task('preferences',async()=>{
      const data=await A.rpc('bite_owner_professional_preferences',{p_property:p.id});
      if(data?.version!==1||!Number.isSafeInteger(data.revision)||typeof data.preferences!=='object')throw Error('Saved preferences verify नहीं हुईं।');
      S.preferences=data;Object.assign(A.s.settings,data.preferences,{housekeeping:data.housekeeping===true});if(A.ctx.getOrderSound)A.s.settings.sound=A.ctx.getOrderSound();A.s.property.pureVeg=data.preferences.pureVeg??null;if(!scope.restaurantId){A.s.property.city=data.preferences.city||'';A.s.property.email=data.preferences.contactEmail||'';}A.s.connectionPreviews=data.preferences.integrationNotes||{};
      if(A.can('settings'))await A.recoverRequest('preferences',async id=>{
        if(A.ctx.getAccess()?.stagingVerifiedOwner===true){
          const found=await A.rpc('bite_website_preference_request_exists',{p_property:p.id,p_request:id});
          A.assertCurrent(scope);
          if(typeof found!=='boolean')throw Error('Preference request status unavailable.');
          return found;
        }
        return !!(await query(A.ctx.sb.from('bite_owner_preference_events').select('request_id').eq('property_id',p.id).eq('request_id',id).maybeSingle(),scope));
      });
      if(data.preferences.logoPath){const {data:url}=A.ctx.sb.storage.from('bite-property-logos').getPublicUrl(data.preferences.logoPath);A.s.property.logo=url.publicUrl;}
    });
    if(request.view==='property-profile'&&A.can('settings')&&root.BitePublicPresence)task('public-presence',()=>loadPublicPresence(scope));
    if(scope.restaurantId)task('restaurant',async()=>{
      const r=await query(A.ctx.sb.from('restaurants').select('id,name,city,address,phone,email,contact_person,public_description,cuisine_tags,cover_image_path,cover_image_updated_at,opening_time,closing_time,is_temporarily_closed,temporary_closure_until,delivery_paused,accepts_delivery,accepts_pickup,default_delivery_fee,free_delivery_above,minimum_order_amount,estimated_prep_minutes,accepts_scheduled_delivery,scheduled_lead_minutes,scheduled_horizon_days,owner_open_weekdays,updated_at').eq('id',scope.restaurantId).single(),scope);
      if(r.id!==scope.restaurantId)throw Error('Restaurant scope invalid.');S.restaurant=r;Object.assign(A.s.property,{city:r.city||'',email:r.email||''});
      A.s.hours={open:String(r.opening_time||'').slice(0,5),close:String(r.closing_time||'').slice(0,5),days:(r.owner_open_weekdays||[1,2,3,4,5,6,7]).map(n=>['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][n-1]),online:r.is_temporarily_closed!==true};
      await A.recoverRequest('restaurant-cover',async id=>r.cover_image_path===scope.restaurantId+'/covers/'+id+'.webp');
    });
    if(scope.restaurantId&&needs('delivery-zones'))task('delivery-zones',async()=>{
      const [zones,pins]=await Promise.all([
        query(A.ctx.sb.from('restaurant_delivery_zones').select('id,restaurant_id,name,delivery_fee,minimum_order_amount,is_active,updated_at').eq('restaurant_id',scope.restaurantId).order('name'),scope),
        query(A.ctx.sb.from('restaurant_delivery_zone_pincodes').select('zone_id,restaurant_id,postal_code').eq('restaurant_id',scope.restaurantId),scope)
      ]);
      const projected=zones.map(z=>({...z,postal_codes:pins.filter(p=>p.zone_id===z.id).map(p=>p.postal_code).sort()}));
      await A.recoverRequest('delivery-zone',async id=>!!(await query(A.ctx.sb.from('bite_owner_delivery_zone_requests').select('request_id').eq('property_id',p.id).eq('restaurant_id',scope.restaurantId).eq('actor_id',scope.userId).eq('request_id',id).maybeSingle(),scope)));
      S.zones=projected;
      A.s.serviceZones=S.zones.map(z=>({id:z.id,pin:z.postal_codes.join(', '),fee:z.delivery_fee,min:z.minimum_order_amount,active:z.is_active}));
    });
    if(A.can('settings')&&!quick){
      if(needs('members'))task('members',async()=>{S.membersVerified=false;const data=await A.rpc('bite_hotel_workspace',{p_property:p.id});if(!Array.isArray(data?.members))throw Error('Staff access records unavailable.');S.members=data.members;S.membersVerified=true;});
      if(needs('subscription'))task('subscription',async()=>{
        S.catalog=null;S.usage=null;S.paid=null;S.paidAvailable=false;S.pendingCheckout=null;S.subSelection=null;
        const usage=await A.rpc('bite_property_trial_usage',{p_property:p.id});A.assertCurrent(scope);
        S.usage=root.BiteOwnerSubscription.normalize(usage);
        if(S.usage.staging_setup){if(S.usage.staging_setup.property_id!==p.id)throw Error('Property scope mismatch');delete S.errors.paid;return;}
        const catalog=await A.rpc('bite_owner_subscription_catalog',{p_property:p.id});A.assertCurrent(scope);
        S.catalog=root.BiteOwnerSubscription.normalizeCatalog(catalog);
        for(const [id,name] of [['starter','Starter'],['plus','Plus'],['pro','Pro']]){const yr=S.catalog[id+'_year'],mo=S.catalog[id+'_month'];reference.plans[id]={name,yearly:yr.amount_paise/100,monthly:mo?mo.amount_paise/100:null,rooms:yr.room_limit,bills:yr.pos_bill_limit,features:[yr.room_limit+' rooms तक',yr.pos_bill_limit==null?'Unlimited POS bills':yr.pos_bill_limit.toLocaleString('en-IN')+' POS bills / year','Hotel checkout bills unlimited']};}
        S.pendingCheckout=readPending();
        try{const data=await subscriptionCall('bite-paid-subscription-verify','status');S.paid=data.subscription;S.paidAvailable=data.sales_available===true;if(S.paid?.pending_checkout)rememberPending({...S.paid.pending_checkout,check_only:S.pendingCheckout?.attempt_id===S.paid.pending_checkout.attempt_id&&S.pendingCheckout?.check_only});else if(S.pendingCheckout?.attempt_id)rememberPending(null);delete S.errors.paid;}
        catch(error){S.paidAvailable=false;S.errors.paid=error.message;}
      });
      if(needs('audit'))task('audit',async()=>{S.auditVerified=false;S.audit=await query(A.ctx.sb.from('bite_property_audit').select('id,property_id,actor_id,action,entity_id,request_id,created_at').eq('property_id',p.id).order('created_at',{ascending:false}).limit(200),scope);A.s.audit=S.audit.map(x=>({id:x.id,actor:x.actor_id,action:x.action,entity:x.entity_id||'',time:x.created_at,detail:x.request_id?'Request '+x.request_id:''}));S.auditVerified=true;});
      if(needs('subscription-history'))task('subscription-history',async()=>{const request={};S.historyRequest=request;S.history=null;S.historyScope=null;S.receipt=null;const history=await A.rpc('bite_owner_subscription_history',{p_property:p.id});A.assertCurrent(scope);if(S.historyRequest!==request)return;if(history?.version!==1||!Array.isArray(history.receipts)||!Array.isArray(history.usage))throw Error('Subscription history verify नहीं हुई।');S.history=history;S.historyScope=scope;});
      if(restaurantOwner()&&needs('requests')){
        task('requests',async()=>{S.requests=await query(A.ctx.sb.from('restaurant_change_requests').select('id,restaurant_id,request_type,proposed_values,status,review_note,created_at,reviewed_at').eq('restaurant_id',scope.restaurantId).order('created_at',{ascending:false}).limit(100),scope);A.s.changeRequests=S.requests.map(x=>({id:x.id,type:x.request_type==='profile'?'Business profile':'Bank details',note:x.request_type==='profile'?(x.proposed_values?.name||''):'Payout details approval',status:x.status,created:x.created_at}));});

      }
      if(needs('support'))task('support',async()=>{let q=A.ctx.sb.from('owner_support_tickets').select('id,property_id,restaurant_id,owner_id,category,subject,message,status,admin_response,created_at,updated_at').eq('owner_id',scope.userId);q=scope.restaurantId?q.or('property_id.eq.'+p.id+',restaurant_id.eq.'+scope.restaurantId):q.eq('property_id',p.id);S.tickets=await query(q.order('created_at',{ascending:false}).limit(100),scope);A.s.supportTickets=S.tickets.map(x=>({id:x.id,subject:x.subject,date:x.created_at,status:x.status,module:x.category}));await A.recoverRequest('support-create',async id=>S.tickets.some(t=>t.id===id));});
    }
    await Promise.all(jobs);A.assertCurrent(scope);if(request.view==='notifications'){const names=[A.can('cap:hotel_rooms')?'hotel':null,A.can('orders')?'restaurant':null,A.can('cap:inventory')?'operations':null].filter(Boolean);const results=await Promise.allSettled(names.map(name=>A.loadModule(name,true)));results.forEach((result,index)=>{if(result.status==='rejected')S.errors['inbox-'+names[index]]=result.reason.message;else delete S.errors['inbox-'+names[index]];});}A.assertCurrent(scope);S.loaded=true;
    A.s.inbox=(root.BiteOwnerSubscription?.notices?.()||[]).map(x=>({id:x.id,title:x.title,body:x.subtitle||'',route:'subscription',kind:'subscription',read:(S.preferences?.preferences.notificationReads||[]).includes(x.id)}));
  }
  async function savePreferences(changes){
    requireOwner();if(!S.preferences)throw Error('Saved preferences पहले load करें।');
    const result=await A.idempotent('preferences',changes,id=>A.rpc('bite_save_owner_professional_preferences',{p_property:A.scope().propertyId,p_changes:changes,p_expected:S.preferences.revision,p_request:id}));
    S.preferences.revision=result.revision;Object.assign(S.preferences.preferences,changes);Object.assign(A.s.settings,changes);return result;
  }
  function config(overrides={}){const p=property();return {name:p.name,business_type:p.business_type,address:p.address||'',phone:p.phone||'',capabilities:p.configured_capabilities||p.capabilities||[],tax_profile:p.tax_profile||{reviewed:false},...overrides};}
  function disableFields(html,names,reason){
    const template=root.document.createElement('template');template.innerHTML=html;
    for(const name of names)for(const field of template.content.querySelectorAll('[name="'+name+'"]')){field.disabled=true;field.setAttribute('aria-describedby','unsupported-fields');}
    if(reason){const note=root.document.createElement('div');note.id='unsupported-fields';note.className='note warning';note.textContent=reason;template.content.prepend(note);}return template.innerHTML;
  }
  function restaurantPublicPanel(){
    const r=S.restaurant,cover=root.BiteRestaurantCovers?.choose(r,[])||{src:'assets/food/meal-1100.jpg',alt:'Bite suggested food photo',source:'bite'};
    return '<div class="grid cols-2" style="margin-top:20px">'+P('Customer-facing restaurant profile','<form data-form="save-restaurant-public"><div class="form-grid">'+F('Contact person','contact_person',r.contact_person||'',{maxlength:120})+F('Cuisine tags','cuisine_tags',(r.cuisine_tags||[]).join(', '),{maxlength:300,hint:'Comma से अलग करें, जैसे North Indian, Snacks.'})+F('Restaurant के बारे में','public_description',r.public_description||'',{type:'textarea',maxlength:1200,className:'span-2'})+'</div>'+A.note('ये details customer listing में दिखाई दे सकती हैं।')+'<div class="form-actions"><button class="btn primary" type="submit">Restaurant profile सेव करें</button></div></form>')+P('Restaurant cover photo','<div id="pro-cover-preview" style="aspect-ratio:16/9;overflow:hidden;border-radius:14px;background:var(--soft)"><img src="'+E(cover.src)+'" alt="'+E(cover.alt)+'" style="width:100%;height:100%;object-fit:cover"></div><p class="muted">'+E(cover.source==='owner'?'आपकी restaurant photo':'Bite की suggested photo')+'</p><form data-form="publish-restaurant-cover">'+F('Cover photo चुनें','cover','',{type:'file',accept:'image/jpeg,image/png,image/webp',change:'restaurant-cover-preview',required:true,hint:'JPG, PNG या WebP · अधिकतम 10 MB · कम से कम 350 × 220 · 16:9 crop.'})+'<div class="form-actions"><button class="btn primary" type="submit">Upload & publish cover</button>'+(cover.source==='owner'?btn('Bite suggested photo लगाएँ','restaurant-cover-reset',{},'secondary'):'')+'</div></form>')+'</div>';
  }
  function operatingPanel(){
    const r=S.restaurant,reopens=r.temporary_closure_until&&!Number.isNaN(Date.parse(r.temporary_closure_until))?new Date(Date.parse(r.temporary_closure_until)+19800000).toISOString().slice(0,16):'';
    const hours=P('Opening hours & availability','<form data-form="save-hours"><div class="form-grid">'+F('खुलने का समय (IST)','open',A.s.hours.open,{type:'time'})+F('बंद होने का समय (IST)','close',A.s.hours.close,{type:'time'})+'</div><div class="chips">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>'<label class="chip"><input type="checkbox" name="days" value="'+d+'"'+(A.s.hours.days.includes(d)?' checked':'')+'>'+d+'</label>').join('')+'</div>'+F('Bite online orders चालू','online',A.s.hours.online,{type:'checkbox',hint:'OFF करने पर delivery और pickup की नई marketplace requests बंद होंगी।'})+F('दोबारा खोलने का समय (IST, optional)','reopens',reopens,{type:'datetime-local'})+F('Delivery स्वीकार करें','delivery',r.accepts_delivery===true,{type:'checkbox'})+F('Pickup स्वीकार करें','pickup',r.accepts_pickup===true,{type:'checkbox'})+F('Delivery अभी pause करें','delivery_paused',r.delivery_paused===true,{type:'checkbox',hint:'Enabled pickup चालू रह सकता है।'})+'<div class="form-actions"><button class="btn primary" type="submit">समय और availability सेव करें</button></div></form>');
    const zones=S.errors['delivery-zones']?P('Delivery areas / PIN codes',errorPanel('delivery-zones')):P('Delivery areas / PIN codes',S.zones.length?'<div class="record-list">'+S.zones.map((z,i)=>'<div class="record"><div class="record-main"><div class="record-title">'+E(z.name)+' '+B(z.is_active?'Active':'Paused',z.is_active?'green':'gray')+'</div><div class="record-meta">PIN '+E(z.postal_codes.join(', '))+'<br>Delivery '+A.money(z.delivery_fee)+' · Minimum '+A.money(z.minimum_order_amount)+'</div></div>'+btn('Edit','zone-edit',{index:i},'small','edit')+btn('Remove','zone-remove',{index:i},'ghost')+'</div>').join('')+'</div>':A.empty('कोई delivery zone नहीं','Zone में 6-digit PIN codes जोड़ें।'),btn('Area जोड़ें','zone-edit',{},'secondary','plus'));
    const preferences=P('Order preferences','<form data-form="save-order-preferences"><div class="form-grid">'+F('Default delivery fee (₹)','default_delivery_fee',r.default_delivery_fee??0,{type:'number',min:0,step:0.01,required:true})+F('Minimum order (₹)','minimum_order_amount',r.minimum_order_amount??0,{type:'number',min:0,step:0.01,required:true})+F('Free delivery above food subtotal (₹)','free_delivery_above',r.free_delivery_above??'',{type:'number',min:1,max:100000,step:0.01,hint:'खाली = offer बंद। इस offer का खर्च restaurant का होगा।'})+F('Preparation time (minutes)','estimated_prep_minutes',r.estimated_prep_minutes??30,{type:'number',min:5,max:240,step:1,required:true})+F('Scheduled delivery चालू','accepts_scheduled_delivery',r.accepts_scheduled_delivery===true,{type:'checkbox',hint:'Customer का 30-minute slot restaurant acceptance के अधीन है।'})+F('Minimum notice (minutes)','scheduled_lead_minutes',r.scheduled_lead_minutes??90,{type:'number',min:30,max:480,step:30,required:true})+F('कितने दिन आगे तक','scheduled_horizon_days',r.scheduled_horizon_days??3,{type:'number',min:1,max:7,step:1,required:true})+'</div><div class="form-actions"><button class="btn primary" type="submit">Order preferences सेव करें</button>'+btn('Rush +15 min','prep-adjust',{delta:15},'secondary')+btn('Reduce 15 min','prep-adjust',{delta:-15},'secondary')+'</div>'+A.note('Quick prep buttons saved preparation time बदलते हैं। बाकी edits के लिए Save करें।')+'</form>');
    return '<div class="grid cols-2">'+hours+zones+'</div><div style="margin-top:20px">'+preferences+'</div>';
  }
  async function updateRestaurant(changes,expected=S.restaurant?.updated_at){
    requireOwner();if(S.errors.restaurant)throw Error('Current restaurant details फिर load करें।');if(!S.restaurant||!restaurantOwner())throw Error('इस outlet के Owner access की ज़रूरत है।');
    const scope=A.scope(),row=await query(A.ctx.sb.from('restaurants').update(changes).eq('id',scope.restaurantId).eq('updated_at',expected).select('id').maybeSingle(),scope);
    if(!row){const error=Error('Restaurant details दूसरे device पर बदली हैं। Refresh करके फिर सेव करें।');error.code='40001';throw error;}return row;
  }
  function releaseCoverPreview(){if(S.coverPreview)root.URL.revokeObjectURL(S.coverPreview);S.coverPreview=null;}
  const original={};for(const id of Object.keys(A.routes))if(A.routes[id].module==='shell')original[id]=A.routes[id].render;
  async function loadPresenceClaim(scope){
    S.presenceClaim=null;
    if(!S.presence?.claimRequired)return;
    try{const data=await A.rpc('bite_outlet_claim_status_v1',{p_property:scope.propertyId});A.assertCurrent(scope);S.presenceClaim=root.BitePublicPresence.claimModel(data,scope.propertyId);}catch(e){A.assertCurrent(scope);S.presenceClaim=null;}
  }
  const cutover=()=>root.BiteHotelCutoverPreparationReview;
  function cutoverScopeCurrent(scope){return A.current(scope)&&A.can('settings')&&property()?.role==='owner'&&['hotel','hybrid'].includes(property()?.business_type);}
  async function loadPublicPresence(scope){
    A.assertCurrent(scope);
    S.presence=null;S.presencePreview=null;S.presenceClaim=null;
    S.cutover=null;S.cutoverScope=scope;S.cutoverBlocked=false;
    if(cutover()&&cutoverScopeCurrent(scope)){
      try{
        const value=await cutover().probe(A.ctx.sb,scope.propertyId,'owner');
        A.assertCurrent(scope);
        if(value){
          if(!cutoverScopeCurrent(scope))throw Error('Preparation scope changed.');
          S.cutover=value;return;
        }
      }catch(_){
        A.assertCurrent(scope);S.cutoverBlocked=true;throw Error('Preparation status unavailable. Refresh before changing listing controls.');
      }
    }
    const data=await A.rpc('bite_property_public_presence_v1',{p_property:scope.propertyId});
    A.assertCurrent(scope);S.presence=root.BitePublicPresence.model(data,scope.propertyId,false);await loadPresenceClaim(scope);
  }
  function cutoverPanel(){
    if(!S.cutoverScope||!cutoverScopeCurrent(S.cutoverScope))return null;
    const x=S.cutover,review=cutover();
    const refresh=btn('Refresh preparation status','public-presence-refresh',{},'secondary');
    const explanation=A.note(T('यह केवल भविष्य की listing transition की सहमति है। वर्तमान listing, booking requests और food services इस तैयारी से नहीं बदलते।','Preparation only. Current listing, booking requests and food services do not change.'));
    if(S.cutoverBlocked)return P('Hotel cutover preparation',explanation+A.note('Preparation status unavailable or changed. Refresh before taking another action.','warning')+refresh);
    if(!review||!review.valid(x,S.cutoverScope.propertyId,'owner'))return null;
    return P('Hotel cutover preparation — not public listing',explanation+'<p>'+E(review.states[x.state])+'</p>'+A.note(x.ready?'Hotel profile and rate prerequisites available.':'Hotel readiness has not been established.')+(x.advancement_stopped?A.note(T('तैयारी रोक दी गई है। पहले दी गई सहमति वापस ले सकते हैं।','Preparation has stopped. You may still withdraw existing consent.'),'warning'):'')+review.allowed(x).map(key=>btn(review.labels[key][0],'hotel-cutover-preparation-command',{key},'secondary')).join('')+refresh);
  }
  A.on('hotel-cutover-preparation-command',({key})=>{
    requireOwner();
    const scope=A.scope(),review=cutover(),before=S.cutover;
    if(!review||S.cutoverBlocked||!S.cutoverScope||!cutoverScopeCurrent(scope)||!cutoverScopeCurrent(S.cutoverScope)||!review.valid(before,scope.propertyId,'owner')||!review.allowed(before).includes(key))throw Error('Refresh preparation status first.');
    A.confirm({title:review.labels[key][0],body:A.note(review.labels[key][1]),label:review.labels[key][0],
      onConfirm:()=>A.mutate('hotel-cutover-preparation',async()=>{
        A.assertCurrent(scope);
        if(!cutoverScopeCurrent(scope)||S.cutover!==before||S.cutoverBlocked)throw Error('Preparation scope changed. Refresh first.');
        S.cutover=null;S.cutoverBlocked=true;S.presence=null;A.refresh();
        try{
          const result=await review.write(A.ctx.sb,scope.propertyId,'owner',before,key);
          A.assertCurrent(scope);
          const verified=await review.read(A.ctx.sb,scope.propertyId,'owner');
          A.assertCurrent(scope);
          if(!cutoverScopeCurrent(scope)||verified.revision!==result.revision||verified.state!==result.state)throw Error('Preparation readback changed.');
          S.cutover=verified;S.cutoverScope=scope;S.cutoverBlocked=false;delete S.errors['public-presence'];
        }catch(err){
          A.assertCurrent(scope);S.cutover=null;S.cutoverBlocked=true;
          if(err?.code==='55000'&&cutoverScopeCurrent(scope)){
            let latest;
            try{latest=await review.read(A.ctx.sb,scope.propertyId,'owner');}catch(_){/* Leave controls hidden. */}
            A.assertCurrent(scope);
            if(cutoverScopeCurrent(scope)&&latest?.advancement_stopped){
              S.cutover=latest;S.cutoverScope=scope;S.cutoverBlocked=false;
              throw Error('Preparation stopped. Current listings and bookings are unchanged.');
            }
          }
          throw Error('Preparation action unconfirmed. Refresh and review server status; do not repeat blindly.');
        }finally{if(A.current(scope))A.refresh();}
      },{close:true,permission:'settings',success:'Preparation action verified. Public activation not performed.'})});
  },'settings');
  function publicPresencePanel(){
    const preparation=cutoverPanel();if(preparation!==null)return preparation;
    if(!A.can('settings'))return '';
    const m=S.presence;
    return P('BITE Public Presence',!m||S.errors['public-presence']||m.propertyId!==A.scope().propertyId?A.note(T('वर्तमान public status अभी verify नहीं हुआ।','Current public status is unverified.'),'warning')+btn('Refresh status','public-presence-refresh',{},'secondary'):root.BitePublicPresence.render(m,(label,key)=>btn(label,'public-presence-command',{key},'secondary'))+btn('Refresh status','public-presence-refresh',{},'secondary')+(m.hotelPreview?root.BitePublicPresence.previewForm(true)+(S.presencePreview?root.BitePublicPresence.previewMarkup(S.presencePreview):''):'')+(m.claimRequired?root.BitePublicPresence.claimMarkup(S.presenceClaim,label=>btn(label,'public-presence-claim',{},'secondary'))+(S.presenceClaim?.ticketId?btn('Help & Support','navigate',{id:'support'},'secondary'):''):''));
  }
  A.on('public-presence-claim',()=>{requireOwner();const scope=A.scope();if(!S.presence?.claimRequired||S.presence.propertyId!==scope.propertyId||!S.presenceClaim||S.presenceClaim.propertyId!==scope.propertyId||S.presenceClaim.active||S.presenceClaim.linked)throw Error('Refresh ownership review status first.');A.confirm({title:'Request ownership review',body:A.note('This creates a private support ticket only. BITE must verify ownership separately. No access, mapping or publication is granted.'),label:'Send review request',onConfirm:()=>A.mutate('outlet-claim',async()=>{const result=await A.idempotent('outlet-claim',{property:scope.propertyId},async id=>root.BitePublicPresence.claimResult(await A.rpc('bite_request_outlet_claim_v1',{p_property:scope.propertyId,p_request:id}),scope.propertyId));A.assertCurrent(scope);await loadPresenceClaim(scope);A.refresh();return result;},{close:true,permission:'settings',success:'Ownership review ticket recorded. No outlet linked.'})});},'settings');
  A.form('public-presence-preview',async v=>{requireOwner();const scope=A.scope();if(!S.presence?.hotelPreview||S.presence.propertyId!==scope.propertyId)throw Error('Refresh listing status first.');S.presencePreview=null;A.refresh();const data=await A.rpc('bite_owner_stay_preview_v1',root.BitePublicPresence.previewArgs(scope.propertyId,v));A.assertCurrent(scope);S.presencePreview=root.BitePublicPresence.previewModel(data,scope.propertyId);A.refresh();},'settings');
  A.on('public-presence-refresh',async()=>{requireOwner();const scope=A.scope();S.presence=null;S.presencePreview=null;S.cutover=null;S.cutoverScope=scope;S.cutoverBlocked=true;A.refresh();try{await loadPublicPresence(scope);delete S.errors['public-presence'];}catch(e){A.assertCurrent(scope);S.errors['public-presence']=e.message;throw e;}finally{if(A.current(scope))A.refresh();}},'settings');
  A.on('public-presence-command',({key})=>{requireOwner();const scope=A.scope(),m=S.presence,a=m?.actions.find(x=>x.key===key);if(!a||m.propertyId!==scope.propertyId||S.errors['public-presence'])throw Error('Refresh listing status first.');const payload=root.BitePublicPresence.args(m,key);A.confirm({title:a.label,body:A.note(a.description),label:a.label,onConfirm:()=>A.mutate('public-presence',async()=>{A.assertCurrent(scope);S.presence=null;S.presencePreview=null;try{await A.rpc('bite_property_listing_command_v1',payload);}finally{A.assertCurrent(scope);try{const data=await A.rpc('bite_property_public_presence_v1',{p_property:scope.propertyId});A.assertCurrent(scope);S.presence=root.BitePublicPresence.model(data,scope.propertyId,false);delete S.errors['public-presence'];}catch(e){S.errors['public-presence']=e.message;}if(A.current(scope))A.refresh();}},{close:true,permission:'settings',success:'Listing status updated. Refresh if needed.'})});},'settings');
  changed('property-profile',()=>publicPresencePanel()+errorPanel('restaurant')+errorPanel('preferences')+original['property-profile']()+A.note(S.restaurant?'Restaurant name/address में बदलाव Platform Admin approval से लागू होगा। Contact और property details की saved confirmation अलग दिखेगी।':'Property details केवल इस property पर लागू होंगी।')+(S.restaurant?restaurantPublicPanel():''));
  changed('business-modules',()=>disableFields(original['business-modules'](),A.s.mode==='hotel'?['roomService']:[],A.s.mode==='hotel'?'इस hotel में restaurant outlet और POS capability अभी जुड़ी नहीं हैं। Room-food billing के लिए approved outlet setup चाहिए।':''));
  changed('operating-hours',()=>S.errors.restaurant?errorPanel('restaurant'):!S.restaurant?A.empty('Restaurant outlet उपलब्ध नहीं है','Opening hours और delivery settings के लिए approved restaurant outlet चाहिए।'):operatingPanel());
  changed('hotel-settings',()=>disableFields(original['hotel-settings'](),['businessStart','dayUse'],'कार्यदिवस की सीमा 11:00 IST है। Same-day stay की उपलब्धता server booking contract से तय होगी।'));
  changed('billing-settings',()=>errorPanel('preferences')+disableFields(original['billing-settings'](),['invoicePrefix','foodTax'],'Invoice numbering server तय करता है। Restaurant food tax को hotel incidental tax से नहीं बदला जाता। Room tax बदलने से पहले लागू दर की समीक्षा करें।'));
  changed('notification-settings',()=>errorPanel('preferences')+P('Alert display preferences','<form data-form="save-notifications">'+[['notifications','Alerts दिखाएँ'],['sound','Order sound'],['orderAlerts','Order alerts'],['guestAlerts','Guest reminders'],['paymentAlerts','Payment reminders'],['lowStock','Low stock reminders']].map(([key,label])=>F(label,key,A.s.settings[key]===true,{type:'checkbox',...(key==='sound'?{change:'pro-order-sound'}:{})})).join('')+A.note('Sound इस device के current session पर लागू होता है। Inbox filters नीचे के event types नियंत्रित करते हैं; phone push के लिए अलग device registration चाहिए।')+footer('Preferences सेव करें')+'</form>')+(A.devices?.panel()||''));
  changed('access-settings',()=>!S.membersVerified?(errorPanel('members')||A.note('Staff access records unavailable.')):P('Staff access',S.members.length?'<div class="table-wrap"><table class="data-table permission-grid"><thead><tr><th>Staff</th><th>Role</th><th>Access</th><th>Action</th></tr></thead><tbody>'+S.members.map(m=>'<tr><td><strong>'+E(m.display_name||m.email||m.user_id)+'</strong><br><small>'+E(m.email||'')+'</small></td><td>'+E(m.role)+'</td><td>'+B(m.active?'Active':'Revoked',m.active?'green':'gray')+'</td><td>'+(m.role!=='owner'?btn('Permissions','staff-access-edit',{id:m.user_id},'secondary','shield'):'Owner')+'</td></tr>').join('')+'</tbody></table></div>':A.empty('कोई staff account नहीं','Registered account को verified email से access दें।'),btn('Account जोड़ें','staff-access-edit',{},'primary','plus'))+A.note('Property permissions और restaurant outlet membership अलग हैं। Finance और payment rights को केवल ज़रूरत के अनुसार दें।'));
  changed('account-settings',()=>'<div class="grid cols-2">'+P('Owner account','<div class="detail-grid"><div class="detail-item"><small>Display name</small><strong>'+E(A.s.ownerName)+'</strong></div><div class="detail-item"><small>Workspace role</small><strong>'+E(A.scope().role)+'</strong></div><div class="detail-item"><small>Account</small><strong>'+E(A.ctx.getUser().email||'')+'</strong></div></div><div class="divider"></div>'+btn('Sign out','owner-signout',{},'secondary'))+P('Data & access','<div class="setting-list">'+nav('Data exports','data-tools',{},'secondary','download')+nav('Staff access','access-settings',{},'secondary','shield')+nav('Business change requests','change-requests',{},'secondary','document')+'</div>')+'</div>');
  function migrationPanel(){
    if(!A.can('settings')||!root.BiteHistoricalCsv)return '';
    const kinds=[...(A.can('cap:hotel_rooms')?[{value:'room',label:T('पुराना Hotel Register','Historical hotel register')}]:[]),...(A.can('pos')?[{value:'pos',label:T('पुराने POS बिल · केवल सारांश','Historical POS bill summary')},{value:'pos_items',label:T('पुराने POS बिल · सभी आइटम','Historical POS itemized bills')}]:[]),{value:'expense',label:T('पुराने खर्च','Historical expenses')},{value:'payroll',label:T('पुराने स्टाफ भुगतान','Historical staff payments')},{value:'opening',label:T('Opening Balance','Opening balance')}];
    return P(T('पुराने डेटा की जाँच','Check existing business data'),A.note(T('Excel में template भरकर CSV UTF-8 में Save As करें। फाइल की जाँच इसी device पर होगी। Hotel, POS और पुराने Cashbook / Staff records से संभावित मिलान भी देखा जाएगा। फाइल की जाँच से कोई record save या payment post नहीं होगा। पुराने Hotel/POS की प्रतियाँ तभी सेव होंगी जब server import की अनुमति दे और Owner पुष्टि करे।','Fill the template in Excel and save as CSV UTF-8. CSV validation stays on this device. BITE also checks possible matches against existing hotel/POS and legacy cashbook/staff records. Validation does not save or post anything. Original hotel/POS snapshots can be saved only when the server enables import and the owner confirms.'))+'<div class="form-actions" style="flex-wrap:wrap">'+kinds.map(k=>btn(T('Template डाउनलोड','Download template')+' · '+k.label,'history-csv-template',{kind:k.value},'secondary','download')).join('')+'</div><form data-form="history-csv-preview"><div class="form-grid">'+F(T('रिकॉर्ड प्रकार','Record type'),'kind',kinds[0].value,{type:'select',options:kinds})+F(T('CSV फाइल','CSV file'),'csv','',{type:'file',accept:'.csv,text/csv',required:true})+'</div><p class="muted">'+E(T('तारीख YYYY-MM-DD या DD/MM/YYYY में लिखें। अधिकतम 5,000 rows / 1 MB.','Use YYYY-MM-DD or DD/MM/YYYY. Maximum 5,000 rows / 1 MB.'))+'</p><button type="submit" class="btn primary">'+E(T('फाइल जाँचें','Validate file'))+'</button></form>');
  }
  function allowedMigrationKind(kind){
    requireOwner();if(!root.BiteHistoricalCsv||!(['opening','expense','payroll'].includes(kind)||kind==='room'&&A.can('cap:hotel_rooms')||['pos','pos_items'].includes(kind)&&A.can('pos')))throw Error('This template is unavailable for the current property.');
  }
  // Hold a reviewed file only in the current dialog; never persist guest data to browser storage.
  let pendingRoomImport=null,pendingPosImport=null,pendingUnpaidExpense=null;
  const canRoomImport=()=>A.scope().role==='owner'&&A.can('settings')&&A.can('finance')&&A.can('cap:hotel_rooms')&&A.can('perm:reservations')&&A.view==='data-tools';
  A.form('history-room-prepare',async v=>{
    const draft=pendingRoomImport;
    if(!draft||v.token!==draft.token||!canRoomImport()||!A.current(draft.scope)||A._modalSequence!==draft.sequence)throw Error('Reopen the CSV preview for this property.');
    const batch=await root.BiteHistoricalCsv.prepareRoomBatch({text:draft.content,today:A.today,propertyId:draft.scope.propertyId,userId:draft.scope.userId,source:v.source,sameDay:draft.sameDay===true});
    if(!canRoomImport()||!A.current(draft.scope)||A._modalSequence!==draft.sequence||pendingRoomImport!==draft)return false;
    A.confirm({title:T('पुराना होटल रजिस्टर सेव करें?','Save historical hotel register?'),label:T('पुष्टि करके सेव करें','Confirm and save'),body:A.note(T('केवल पुराने रजिस्टर की प्रतियाँ बनेंगी। नई booking, invoice, receipt, cashbook या stock entry नहीं बनेगी।','Only historical register snapshots will be saved. No new booking, invoice, receipt, cashbook or stock posting will be created.'))+
     '<p>'+E(T('रिकॉर्ड','Records')+': '+batch.count+' · '+T('मूल बिल','Original bills')+': '+A.moneyPaise(batch.totals.billed)+' · '+T('मूल प्राप्ति','Written receipts')+': '+A.moneyPaise(batch.totals.received))+'</p>'+
     '<p>'+E(T('मूल स्रोत','Source')+': '+batch.source)+'</p>'+
     (draft.possibleCount?A.note(T('संभावित मिलान मिले हैं। Server नई duplicate entries रोक देगा; केवल ठीक उसी पुराने batch की retry स्वीकार हो सकती है।','Possible matches were found. The server rejects new conflicts; only an exact previously saved batch can replay.'),'warning'):'')+
     A.note(T('पुष्टि के बाद इस batch को edit/delete नहीं किया जा सकता। यदि response न मिले तो वही file और source key फिर इस्तेमाल करें।','The confirmed batch cannot be edited or deleted. If the response is uncertain, reuse the identical file and source key.')),
     onConfirm:async()=>{
      A.assertCurrent(draft.scope);if(!canRoomImport())throw Error('Owner import permission changed.');
      const result=await A.mutate('historical-room-bulk',async()=>{
       const ready=await A.rpc('bite_historical_room_bulk_ready',{p_property:draft.scope.propertyId});
       A.assertCurrent(draft.scope);
       if(!root.BiteHistoricalCsv.roomBatchReady(ready,draft.scope.propertyId)||!canRoomImport()||(batch.rows.some(r=>r.arrival_date===r.departure_date)&&ready.same_day!==true))throw Error('Historical import is not available for this property or stay type.');
       const response=await A.rpc('bite_historical_room_bulk_import',{p_property:draft.scope.propertyId,p_batch:batch.batchId,p_source:batch.source,p_rows:batch.rows,p_confirm:true});
       return root.BiteHistoricalCsv.confirmRoomBatchResponse(response,batch);
      },{permission:'settings',invalidate:['hotel','operations','shell']});
      if(!result||!A.current(draft.scope))return false;
      A.modal({title:T('पुराना रजिस्टर सुरक्षित हुआ','Historical register confirmed'),body:A.note(result.replayed?T('यही batch पहले सेव हुआ था। कोई duplicate नहीं बना।','This exact batch was already saved; no duplicate was created.'):T('Server ने सभी रिकॉर्ड की पुष्टि की।','The server confirmed every record.'),'success')+'<p>'+E(T('रिकॉर्ड','Records')+': '+result.count)+'</p><p>'+E(T('Batch reference','Batch reference')+': '+result.batchId)+'</p>'+A.note(T('यह accounting posting नहीं है।','These are register-only records, not accounting postings.'))});
      return false;
     }});
    return false;
  },'settings');


  const canPosImport=()=>A.scope().role==='owner'&&A.can('settings')&&A.can('finance')&&A.can('pos')&&!!A.scope().restaurantId&&restaurantOwner()&&A.view==='data-tools';
  A.form('history-pos-prepare',async v=>{
    const draft=pendingPosImport;
    if(!draft||v.token!==draft.token||!canPosImport()||!A.current(draft.scope)||A._modalSequence!==draft.sequence)throw Error('Reopen the itemized POS preview.');
    const batch=await root.BiteHistoricalCsv.preparePosBatch({text:draft.content,today:A.today,restaurantId:draft.scope.restaurantId,userId:draft.scope.userId,source:v.source});
    if(!canPosImport()||!A.current(draft.scope)||A._modalSequence!==draft.sequence||pendingPosImport!==draft)return false;
    A.confirm({title:T('पुराने POS बिल सुरक्षित करें?','Save historical POS bills?'),label:T('पुष्टि करके सेव करें','Confirm and save'),body:A.note(T('सिर्फ मूल बिल की प्रतियाँ सुरक्षित होंगी। नई बिक्री, स्टॉक, कर चालान या पेमेंट नहीं बनेगा।','Save original bill snapshots only. No live sale, stock movement, tax invoice or payment is created.'))+
     '<p>'+E(T('बिल','Bills')+': '+batch.count+' · '+T('मूल रकम','Original total')+': '+A.moneyPaise(batch.totals.billed)+' · '+T('मिली रकम','Written received')+': '+A.moneyPaise(batch.totals.received))+'</p>'+
     (draft.possibleCount?A.note(T('संभावित मिलान पाए गए। नया duplicate या अस्पष्ट मिलान server रोकेगा।','Possible matches found. The server rejects new duplicate or ambiguous records.'),'warning'):'')+
     A.note(T('ठीक उसी file और source key से ही retry करें। इन snapshots से accounting posting नहीं होती।','Retry with the identical file and source key. These snapshots do not post accounting.')),
     onConfirm:async()=>{
      A.assertCurrent(draft.scope);if(!canPosImport())throw Error('POS owner permission changed.');
      const result=await A.mutate('historical-pos-bulk',async()=>{
       const ready=await A.rpc('bite_historical_pos_bulk_ready',{p_restaurant:draft.scope.restaurantId});
       A.assertCurrent(draft.scope);
       if(!root.BiteHistoricalCsv.posBatchReady(ready,draft.scope.restaurantId)||!canPosImport())throw Error('Historical POS import unavailable.');
       const response=await A.rpc('bite_historical_pos_bulk_import',{p_restaurant:draft.scope.restaurantId,p_batch:batch.batchId,p_source:batch.source,p_rows:batch.rows,p_confirm:true});
       return root.BiteHistoricalCsv.confirmRoomBatchResponse(response,batch);
      },{permission:'settings',invalidate:['restaurant','operations','shell']});
      if(!result||!A.current(draft.scope))return false;
      A.modal({title:T('पुराने POS बिल सुरक्षित हुए','Historical POS bills confirmed'),body:A.note(result.replayed?T('यही batch पहले सुरक्षित था।','Exact batch was already saved.'):T('Server ने सभी बिल की पुष्टि की।','Server confirmed all bills.'),'success')+'<p>'+E(T('बिल','Bills')+': '+result.count)+'</p><p>'+E(T('Batch reference','Batch reference')+': '+result.batchId)+'</p>'+A.note(T('सिर्फ historical records; accounting posting नहीं।','Historical snapshots only; no accounting posting.'))});
      return false;
     }});
    return false;
  },'settings');


  const canUnpaidExpenseImport=()=>A.scope().role==='owner'&&A.can('settings')&&A.can('finance')&&A.can('perm:expenses')&&(!A.scope().restaurantId||restaurantOwner())&&A.view==='data-tools';
  const expenseBusinessDay=()=>A.businessDay||A.today;
  A.form('history-unpaid-expense-prepare',async v=>{
    const draft=pendingUnpaidExpense;
    if(!draft||v.token!==draft.token||!canUnpaidExpenseImport()||!A.current(draft.scope)||A._modalSequence!==draft.sequence)throw Error('Reopen the expense CSV preview.');
    const batch=await root.BiteHistoricalCsv.prepareUnpaidExpenseBatch({text:draft.content,today:expenseBusinessDay(),propertyId:draft.scope.propertyId,restaurantId:draft.scope.restaurantId||null,userId:draft.scope.userId,source:v.source});
    if(!canUnpaidExpenseImport()||!A.current(draft.scope)||A._modalSequence!==draft.sequence||pendingUnpaidExpense!==draft)return false;
    A.confirm({title:T('पुराने बकाया खर्च दर्ज करें?','Post historical unpaid expenses?'),label:T('पुष्टि करके दर्ज करें','Confirm and post'),body:A.note(T('ये मूल तारीख पर वास्तविक बकाया खर्च बनेंगे। पहले सुनिश्चित करें कि इनका भुगतान नहीं हुआ और ये पहले दर्ज नहीं हैं। Cash/UPI या बैंक payment नहीं बनेगा।','This creates actual unpaid expense bills on their original dates. Verify they were not paid or recorded elsewhere. No cash, UPI or bank payment is created.'))+
      '<p>'+E(T('बिल','Bills')+': '+batch.count+' · '+T('बकाया','Unpaid')+': '+A.moneyPaise(batch.totals.expense))+'</p>'+
      A.note(T('Server संभावित पुराने मिलान और बंद दिन रोकेगा। वही file और source key retry में इस्तेमाल करें।','The server rejects possible prior expense matches and closed days. Retry with the identical file and source key.'),'warning'),
      onConfirm:async()=>{
        A.assertCurrent(draft.scope);if(!canUnpaidExpenseImport())throw Error('Expense owner permission changed.');
        const result=await A.mutate('historical-unpaid-expenses',async()=>{
          const ready=await A.rpc('owner_historical_unpaid_expenses_ready',{p_property:draft.scope.propertyId,p_restaurant:draft.scope.restaurantId||null});
          A.assertCurrent(draft.scope);
          if(!root.BiteHistoricalCsv.unpaidExpenseReady(ready,draft.scope.propertyId,draft.scope.restaurantId||null)||!canUnpaidExpenseImport())throw Error('Unpaid expense import is unavailable.');
          const response=await A.rpc('owner_historical_unpaid_expenses',{p_property:draft.scope.propertyId,p_restaurant:draft.scope.restaurantId||null,p_batch:batch.batchId,p_source:batch.source,p_rows:batch.rows,p_confirm:true});
          return root.BiteHistoricalCsv.confirmUnpaidExpenseResponse(response,batch);
        },{permission:'settings',invalidate:['operations','restaurant','shell']});
        if(!result||!A.current(draft.scope))return false;
        A.modal({title:T('बकाया खर्च दर्ज हुए','Unpaid expenses confirmed'),body:A.note(result.replayed?T('यही batch पहले दर्ज हुआ था।','Exact batch was already posted.'):T('Server ने सभी खर्च की पुष्टि की।','Server confirmed every expense bill.'),'success')+'<p>'+E(T('बिल','Bills')+': '+result.count+' · '+T('Batch reference','Batch reference')+': '+result.batchId)+'</p>'+A.note(T('Expenses में मूल तारीख से देखें। कोई payment नहीं बना।','Review the original dates in Expenses. No payment was created.'))});
        return false;
      }});
    return false;
  },'settings');

  A.on('history-csv-template',({kind})=>{allowedMigrationKind(kind);A.download('bite-'+kind+'-template.csv',root.BiteHistoricalCsv.template(kind));},'settings');
  A.form('history-csv-preview',async(v)=>{
    allowedMigrationKind(v.kind);const scope=A.scope(),file=v.csv,view=A.view,modalSequence=A._modalSequence;
    if(!file||typeof file.text!=='function'||!String(file.name||'').toLowerCase().endsWith('.csv')||file.size<1||file.size>root.BiteHistoricalCsv.MAX_BYTES)throw Error('Choose a CSV file up to 1 MB. For Excel, use Save As CSV UTF-8.');
    const content=await file.text();A.assertCurrent(scope);if(A.view!==view||A._modalSequence!==modalSequence)return;allowedMigrationKind(v.kind);
    const result=root.BiteHistoricalCsv.validate(v.kind,content,A.today),m=n=>A.moneyPaise(n);
    let comparison=null,comparisonError=false;
    const current=()=>A.current(scope)&&A.view===view&&A._modalSequence===modalSequence&&A.can('settings');
    const financeCurrent=()=>current()&&A.can('finance')&&A.can('perm:expenses')&&(!scope.restaurantId||restaurantOwner())&&(v.kind!=='payroll'||A.can('staff'));
    if(result.fileValidated&&['room','pos','pos_items'].includes(v.kind)){
     try{
      const keys=root.BiteHistoricalCsv.comparisonKeys(v.kind,content,A.today);
      comparison=await root.BiteHistoricalCsv.compareExisting({client:A.ctx.sb,kind:v.kind==='pos_items'?'pos':v.kind,scopeId:v.kind==='room'?scope.propertyId:scope.restaurantId,keys,today:A.today,isCurrent:current});
     }catch{comparisonError=true;}
     if(!current())return;
     A.assertCurrent(scope);allowedMigrationKind(v.kind);
    }
    if(result.fileValidated&&['expense','payroll'].includes(v.kind)){
     if(financeCurrent()){
      try{
       const keys=root.BiteHistoricalCsv.financialComparisonKeys(v.kind,content,A.today);
       comparison=await root.BiteHistoricalCsv.compareFinancialExisting({client:A.ctx.sb,kind:v.kind,propertyId:scope.propertyId,restaurantId:scope.restaurantId||null,keys,today:A.today,isCurrent:financeCurrent});
      }catch{comparisonError=true;}
      if(!current())return;
      if(!financeCurrent()){comparison=null;comparisonError=true;}
      A.assertCurrent(scope);allowedMigrationKind(v.kind);
     }else comparisonError=true;
    }
    const comparisonHtml=comparison?A.note((comparison.legacyOnly?T('पुराने Cashbook / Staff records का संभावित मिलान: ','Legacy cashbook / staff comparison: '):T('पुराने register का मिलान: ','Historical register comparison: '))+comparison.possibleCount+T(' संभावित मिलान। यह निश्चित duplicate नहीं है।',' possible matches. These are not confirmed duplicates.'),comparison.possibleCount?'warning':'info')+(comparison.issues.length?'<ul>'+comparison.issues.map(x=>'<li>'+E('Line '+x.line+': '+x.reason)+'</li>').join('')+'</ul>':'')+(comparison.possibleCount>comparison.issues.length?'<p>'+E(T('पहले 100 संभावित मिलान दिखाए गए हैं।','First 100 possible matches shown.'))+'</p>':''):comparisonError?A.note(T('पुराने database records की जाँच नहीं हो सकी। कोई मिलान प्रमाणित नहीं हुआ।','Existing historical records could not be checked. No duplicate status is verified.'),'warning'):'';
    let importAvailable=false,sameDayAvailable=false;
    if(v.kind==='room'&&result.fileValidated&&result.count<=100&&comparison?.checked===true&&canRoomImport()){
      try{
       const ready=await A.rpc('bite_historical_room_bulk_ready',{p_property:scope.propertyId});
       importAvailable=root.BiteHistoricalCsv.roomBatchReady(ready,scope.propertyId);
       sameDayAvailable=importAvailable&&ready.same_day===true;
       if(importAvailable&&!sameDayAvailable){
        // Keep same-day import disabled unless the server confirms the timed constraint and overlap guard.
        const parsed=root.BiteHistoricalCsv.parse(content),header=parsed.shift().values;
        const ai=header.indexOf('arrival_date'),di=header.indexOf('departure_date');
        const normalizeDate=x=>x.includes('/')?x.split('/').reverse().join('-'):x;
        if(parsed.some(r=>normalizeDate(r.values[ai])===normalizeDate(r.values[di])))importAvailable=false;
       }
      }catch{importAvailable=false;}
      if(!current())return;
    }
    let posAvailable=false;
    if(v.kind==='pos_items'&&result.fileValidated&&result.count<=100&&comparison?.checked===true&&canPosImport()){
      try{const ready=await A.rpc('bite_historical_pos_bulk_ready',{p_restaurant:scope.restaurantId});posAvailable=root.BiteHistoricalCsv.posBatchReady(ready,scope.restaurantId);}catch{posAvailable=false;}
      if(!current())return;
    }
    let unpaidAvailable=false;
    if(v.kind==='expense'&&result.fileValidated&&result.count<=100&&result.totals.paid===0&&comparison?.checked===true&&canUnpaidExpenseImport()){
      try{
        root.BiteHistoricalCsv.unpaidExpenseRows(content,expenseBusinessDay());
        const ready=await A.rpc('owner_historical_unpaid_expenses_ready',{p_property:scope.propertyId,p_restaurant:scope.restaurantId||null});
        unpaidAvailable=root.BiteHistoricalCsv.unpaidExpenseReady(ready,scope.propertyId,scope.restaurantId||null);
      }catch{unpaidAvailable=false;}
      if(!current())return;
    }
    const token=importAvailable||posAvailable||unpaidAvailable?A.uid():'';
    const unpaidHtml=unpaidAvailable?'<form data-form="history-unpaid-expense-prepare"><input type="hidden" name="token" value="'+E(token)+'">'+A.note(T('सिर्फ पूर्ण बकाया bills ही दर्ज किए जा सकते हैं।','Only completely unpaid bills can be posted.'))+F(T('मूल स्रोत की पहचान','Stable source key'),'source','',{required:true,maxlength:60,placeholder:'paper-expenses-2026',pattern:'[A-Za-z0-9][A-Za-z0-9_-]{0,59}'})+'<button type="submit" class="btn primary">'+E(T('बकाया खर्च की पुष्टि','Review unpaid expense posting'))+'</button></form>':'';
    const posHtml=posAvailable?'<form data-form="history-pos-prepare"><input type="hidden" name="token" value="'+E(token)+'">'+F(T('मूल स्रोत की पहचान','Stable source key'),'source','',{required:true,maxlength:60,placeholder:'paper-pos-2026',pattern:'[A-Za-z0-9][A-Za-z0-9_-]{0,59}'})+'<button type="submit" class="btn primary">'+E(T('Import की पुष्टि खोलें','Review POS import'))+'</button></form>':'';
    const importHtml=importAvailable?'<form data-form="history-room-prepare"><input type="hidden" name="token" value="'+E(token)+'">'+A.note(T('इस file को मूल Hotel Register में सुरक्षित करने के लिए source key लिखें। वही file फिर भेजने पर यही key इस्तेमाल करें।','Enter a stable source key to prepare these original hotel-register records. Reuse the key for identical retries.'))+F(T('मूल स्रोत की पहचान','Stable source key'),'source','',{required:true,maxlength:60,placeholder:'paper-register-2026',pattern:'[A-Za-z0-9][A-Za-z0-9_-]{0,59}'})+'<button type="submit" class="btn primary">'+E(T('Import की पुष्टि खोलें','Review import'))+'</button></form>':'';
    const amounts=v.kind==='expense'?T('कुल खर्च','Expense amount')+' '+m(result.totals.expense)+' · '+T('भुगतान','Paid')+' '+m(result.totals.paid)+' · '+T('बकाया','Unpaid')+' '+m(result.totals.unpaid):v.kind==='payroll'?T('सैलरी / बोनस भुगतान','Salary / bonus paid')+' '+m(result.totals.salaryBonusPaid)+' · '+T('स्टाफ एडवांस','Staff advance paid')+' '+m(result.totals.advancePaid):v.kind==='opening'?T('Debit','Debit')+' '+m(result.totals.debit)+' · Credit '+m(result.totals.credit):T('बिल','Bills')+' '+m(result.totals.billed)+' · '+T('मिली रकम','Written received')+' '+m(result.totals.received);
    A.modal({title:T('CSV जाँच परिणाम','CSV validation result'),onClose:()=>{if(pendingRoomImport?.token===token)pendingRoomImport=null;if(pendingPosImport?.token===token)pendingPosImport=null;if(pendingUnpaidExpense?.token===token)pendingUnpaidExpense=null;},body:A.note(result.fileValidated?T('फाइल की स्थानीय जाँच सफल। अभी database import नहीं हुआ है।','File checks passed. Nothing has been imported.'):T('कुछ समस्याएँ मिलीं। मूल फाइल ठीक करके दोबारा जाँचें।','Issues found. Correct the source file and validate again.'),result.fileValidated?'success':'warning')+'<p>'+E((v.kind==='pos_items'?T('कुल बिल','Total bills'):T('कुल rows','Total rows'))+': '+result.count+' · '+(v.kind==='pos_items'?T('मान्य बिल','Valid bills'):T('मान्य rows','Valid rows'))+': '+result.validCount+' · '+T('समस्या वाले entries','Issue entries')+': '+result.issueCount)+'</p><p>'+E(T('केवल मान्य rows का योग','Valid rows only')+': '+amounts)+'</p>'+A.note(T('यह केवल preview है। Live orders/stays, POS items, tax, account mapping और अंतिम reconciliation अलग से सत्यापित होंगे।','Preview only. Live orders/stays, POS line items, tax, account mapping and final reconciliation still require verification.'))+(['expense','payroll'].includes(v.kind)?A.note(T('ये केवल फाइल के योग हैं। पुराने Cashbook और Staff का मिलान सीमित है; निजी Owner Professional खर्च, किस्तें, कर्मचारी और खाते अभी सत्यापित नहीं हैं। एडवांस सैलरी खर्च नहीं है। सैलरी भुगतान से मासिक खर्च तय नहीं होता।','These are file totals only. Legacy comparison is limited; private Owner Professional expense bills, allocations, employee and account mapping remain unverified. Advances are not salary expense. Payments do not establish monthly payroll expense.'),'warning'):'')+comparisonHtml+(result.issues.length?'<ul>'+result.issues.map(x=>'<li>'+E((x.line?'Line '+x.line+': ':'File: ')+x.errors.join(' '))+'</li>').join('')+'</ul>':'')+(result.issueCount>result.issues.length?'<p>'+E(T('पहली 100 समस्याएँ दिखाई गई हैं।','First 100 issue entries shown.'))+'</p>':'')+importHtml+posHtml+unpaidHtml+(v.kind==='pos_items'?A.note(T('एक row में एक मूल item। हर item में वही bill header दोहराएँ; line_no 1 से शुरू करें। अलग GST, discount और split payment का हिसाब अभी import नहीं होता।','One original item per row; repeat the identical bill header and start line_no at 1. Separate GST, discount and split tenders are not imported by this format.')):'' )});
    if(importAvailable)pendingRoomImport={token,content,scope,sequence:A._modalSequence,possibleCount:comparison.possibleCount,sameDay:sameDayAvailable};
    if(posAvailable)pendingPosImport={token,content,scope,sequence:A._modalSequence,possibleCount:comparison.possibleCount};
    if(unpaidAvailable)pendingUnpaidExpense={token,content,scope,sequence:A._modalSequence};
  },'settings');
  changed('data-tools',()=>migrationPanel()+'<div class="grid cols-2">'+P('Authorized exports','<p class="muted">Current property के loaded records को CSV में देखें। Private guest ID images और provider secrets export में शामिल नहीं होते।</p><div class="form-actions">'+nav('Reports और exports','reports',{},'primary','download')+btn('Activity history export','audit-export',{},'secondary')+'</div>')+P('Data protection',A.note('Business records server पर सुरक्षित रहते हैं। Demo reset और browser backup restore production में उपलब्ध नहीं हैं।')+nav('Help & support','support',{},'secondary','help'))+'</div>');
  changed('integrations',()=>original.integrations().replaceAll('Setup reviewed','Setup notes saved').replaceAll('Not connected','Status not verified').replaceAll('Setup preview','Setup details'));
  changed('support',()=>errorPanel('support')+original.support());
  changed('change-requests',()=>!restaurantOwner()?A.empty('Restaurant approval requests','इस काम के लिए mapped restaurant Owner access चाहिए।'):errorPanel('requests')+original['change-requests']());
  changed('audit-log',()=>!S.auditVerified?(errorPanel('audit')||A.note('Verified activity history unavailable.')):original['audit-log']()+A.note('यह latest 200 property audit records हैं। Domain ledger और payment events अपने detail pages में मिलेंगे।'));
  changed('notifications',()=>Object.keys(S.errors).filter(key=>key.startsWith('inbox-')).map(errorPanel).join('')+(A.s.inbox.length?original.notifications():P('Inbox',A.empty(A.s.settings.notifications===false?'Inbox alerts बंद हैं':'अभी कोई action reminder नहीं','Current permitted records refresh करने के लिए नीचे का button दबाएँ।',btn('Refresh inbox','pro-retry',{},'secondary','refresh')))));
  A.routes.support.permission='settings';A.routes['account-settings'].permission=undefined;
  A.on('property-menu',()=>{const access=A.ctx.getAccess();A.modal({title:A.s.property.name,subtitle:reference.labelMode()+' · '+A.scope().role,body:'<div class="setting-list">'+(A.can('settings')?nav('प्रॉपर्टी की जानकारी','property-profile',{},'secondary','hotel')+nav('Plan & usage','subscription',{},'secondary','spark'):'')+nav('Account','account-settings',{},'secondary','user')+'</div>'+((access.properties||[]).length>1?'<div class="divider"></div>'+F('Property बदलें','property',A.scope().propertyId,{type:'select',options:access.properties.map(p=>({value:p.id,label:p.name})),change:'property-switch'}):'')});});
  A.on('property-switch',async({value})=>{if(!A.ctx.getAccess().properties.some(p=>p.id===value))throw Error('Property access unavailable.');A.close();await A.ctx.switchProperty(value);});
  A.on('owner-signout',()=>A.confirm({title:'Sign out करें?',body:A.note('Saved records server पर बने रहेंगे।'),label:'Sign out',onConfirm:async()=>{A.close();await A.ctx.logout();return false;}}));
  A.on('role-change',()=>A.unavailable('Role account से तय होता है','दूसरा role पाने के लिए Owner को उस registered staff account की permissions बदलनी होंगी।'));
  A.on('switch-owner',()=>A.actions['role-change']());A.on('preview-role',()=>A.actions['role-change']());
  A.on('sample-alert',()=>A.unavailable('Sample alerts उपलब्ध नहीं','Notifications केवल verified business events से बनते हैं।'));
  A.on('request-reviewed',()=>A.unavailable('Platform review बाकी है','Owner अपनी business approval request को approve नहीं कर सकते।'));
  A.on('ticket-sample',()=>A.unavailable('Support reply','केवल वास्तविक support reply ticket की timeline में दिखता है।'));
  A.on('demo-reset',()=>A.actions['role-change']());A.form('backup-import',()=>A.unavailable('Production restore उपलब्ध नहीं','Approved recovery प्रक्रिया के बिना business records नहीं बदले जाते।'));
  A.on('retry-demo',()=>A.go('home'));
  A.on('notification-open',async({id})=>{const n=A.s.inbox.find(x=>x.id===id);if(!n)return;if(A.can('settings'))await savePreferences({notificationReads:[...new Set([...(S.preferences?.preferences.notificationReads||[]),id])].slice(-200)});return A.go(n.route,n.params||{});});
  A.on('notifications-read',()=>A.mutate('read-notifications',()=>savePreferences({notificationReads:A.s.inbox.map(x=>x.id).slice(-200)}),{reload:'shell',success:'सूचनाएँ पढ़ी हुई सेव हो गईं।',permission:'settings'}));
  A.form('save-notifications',v=>A.mutate('notifications',()=>savePreferences(Object.fromEntries(['notifications','sound','orderAlerts','guestAlerts','paymentAlerts','lowStock'].map(k=>[k,!!v[k]]))),{reload:'shell',success:'Preferences सेव हो गईं।',permission:'settings'}));
  A.on('pro-order-sound',async({value},input)=>{if(!A.ctx.setOrderSound){input.checked=false;throw Error('इस environment में device sound उपलब्ध नहीं है।');}const scope=A.scope(),enabled=await A.ctx.setOrderSound(value===true);A.assertCurrent(scope);A.s.settings.sound=enabled;input.checked=enabled;if(value&&!enabled)throw Error('Sound चालू नहीं हुआ। Browser/device permission जाँचें।');A.toast(enabled?'इस device पर order sound चालू है।':'इस device पर order sound बंद है।');},'settings');
  A.on('logo-preview',(_,input)=>{const file=input.files?.[0];if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>2097152)throw Error('Logo के लिए 2 MB तक JPG, PNG या WebP चुनें।');const scope=A.scope(),reader=new FileReader();S.logoReader?.abort();S.logoReader=reader;reader.onload=()=>{if(!A.current(scope)||S.logoReader!==reader)return;const target=D.getElementById('property-logo-preview');if(target)target.innerHTML='<img src="'+E(reader.result)+'" alt="Selected property logo" style="max-height:100px">';};reader.readAsDataURL(file);});
  A.form('save-property',(v,form)=>A.mutate('profile',async()=>{
    requireOwner();const scope=A.scope(),p=property(),name=String(v.name||'').trim(),address=String(v.address||'').trim();
    if(name.length<2||name.length>140||address.length>500)throw Error('Property name और address सही भरें।');
    let stages=0;
    try{
      const needsApproval=S.restaurant&&(name!==S.restaurant.name||address!==S.restaurant.address);
      if(needsApproval){
        if(!restaurantOwner())throw Error('Restaurant identity request केवल outlet Owner भेज सकते हैं।');
        await A.idempotent('profile-request',{name,address},id=>createRequest(id,'profile',{name,address}));stages++;
      }
      await A.command('config',config({name:needsApproval?p.name:name,address:needsApproval?p.address:address,phone:String(v.phone||'').trim()}));stages++;
      if(S.restaurant){
        if(!restaurantOwner())throw Error('Restaurant contact change के लिए outlet Owner access चाहिए।');
        const row=await query(A.ctx.sb.from('restaurants').update({city:String(v.city||'').trim(),phone:String(v.phone||'').trim()||null,email:String(v.email||'').trim()||null}).eq('id',scope.restaurantId).eq('updated_at',S.restaurant.updated_at).select('id').maybeSingle());
        if(!row)throw Error('Contact details दूसरे device पर बदली हैं। Refresh करें।');stages++;
      }
      const changes={pureVeg:!!v.pureVeg,...(!scope.restaurantId?{city:String(v.city||'').trim(),contactEmail:String(v.email||'').trim()}: {})};
      const file=v.logo;
      if(file?.size){
        if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>2097152)throw Error('Logo के लिए 2 MB तक JPG, PNG या WebP चुनें।');
        const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[file.type],path=scope.propertyId+'/'+A.uid()+'.'+ext;
        const result=await A.ctx.sb.storage.from('bite-property-logos').upload(path,file,{upsert:false,contentType:file.type});if(result.error)throw result.error;A.assertCurrent(scope);changes.logoPath=path;
      }
      await savePreferences(changes);stages++;
      const fresh=await A.rpc('bite_owner_context',{}),next=fresh.find(x=>x.id===scope.propertyId);if(next)Object.assign(p,{name:next.name,address:next.address,phone:next.phone});
      if(needsApproval)A.toast('Contact details सेव हुईं। Name/address request review में है।');
    }catch(error){if(stages)throw Error(T('कुछ profile बदलाव server पर सेव हो चुके हैं। Refresh करके बाकी बदलाव जाँचें। ','Some profile changes have been saved on the server. Refresh to check remaining changes. ')+error.message);throw error;}
  },{reload:'shell',success:'Profile के saved records अपडेट हो गए।',permission:'settings'}),'settings');
  A.on('mode-select',({value})=>{if(!['hotel','restaurant','hybrid'].includes(value))throw Error('Invalid business type.');if(value===A.s.mode)return;A.confirm({title:'Business type बदलें?',body:A.note(T('Saved stays, unpaid balances और active orders की server पर जाँच होगी। Type: ','The server checks saved stays, unpaid balances and active orders. Type: ')+value),label:'Review और save',onConfirm:async()=>{const result=await A.mutate('business-type',()=>A.command('config',config({business_type:value,capabilities:root.BiteCapabilities.defaults[value]})),{close:true,permission:'settings'});if(result!==false)root.location.reload();return false;}});},'settings');
  A.form('save-modules',v=>A.mutate('modules',async()=>{
    requireOwner();const p=property(),caps=new Set(p.configured_capabilities||p.capabilities||[]);
    for(const [key,cap] of [['roomService','room_service'],['tables','dine_in'],['inventory','inventory']]){if(v[key])caps.add(cap);else caps.delete(cap);}
    if(v.roomService)caps.add('charge_to_room');else caps.delete('charge_to_room');
    root.BiteCapabilities.validateModules([...caps]);
    await A.command('config',config({capabilities:[...caps]}));
    const row=await query(A.ctx.sb.from('bite_property_ui_preferences').upsert({property_id:p.id,show_housekeeping:!!v.housekeeping},{onConflict:'property_id'}).select('show_housekeeping').single());
    if(row.show_housekeeping!==!!v.housekeeping)throw Error('Housekeeping preference confirm नहीं हुई।');
    root.location.reload();
  },{permission:'settings'}),'settings');
  A.form('save-hours',v=>{const selected=Array.isArray(v.days)?v.days:v.days?[v.days]:[],scope=A.scope(),expected=S.restaurant?.updated_at;const save=()=>A.mutate('hours',async()=>{
    requireOwner();if(!restaurantOwner()||!S.restaurant)throw Error('Restaurant Owner access चाहिए।');
    const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/,open=String(v.open||''),close=String(v.close||'');
    if((open||close)&&(!time.test(open)||!time.test(close)||open===close))throw Error('Opening और closing time अलग सही भरें, या दोनों खाली रखें।');
    const names=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],days=Array.isArray(v.days)?v.days:v.days?[v.days]:[];if(days.some(d=>!names.includes(d)))throw Error('Open days invalid.');
    if(!v.delivery&&!v.pickup)throw Error('Delivery या pickup में से एक option चालू रखें। सभी orders रोकने के लिए online orders बंद करें।');
    if(S.restaurant.accepts_scheduled_delivery&&(!v.delivery||!open||!close))throw Error('Scheduled delivery पहले बंद करें, या delivery और opening hours चालू रखें।');
    let until=null;if(!v.online&&v.reopens){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v.reopens))throw Error('Reopen time सही भरें।');const date=new Date(v.reopens+':00+05:30');if(!Number.isFinite(date.getTime())||date.getTime()<=Date.now())throw Error('Reopen time future में होना चाहिए।');until=date.toISOString();}
    await updateRestaurant({opening_time:open||null,closing_time:close||null,is_temporarily_closed:!v.online,temporary_closure_until:until,delivery_paused:!!v.delivery_paused,accepts_delivery:!!v.delivery,accepts_pickup:!!v.pickup,owner_open_weekdays:[...new Set(days.map(d=>names.indexOf(d)+1))].sort()},expected);
  },{reload:'shell',close:!selected.length,success:selected.length?'Opening hours, pickup और delivery availability सेव हो गए।':'कोई खुला दिन नहीं चुना गया है; marketplace हर दिन बंद रहेगा।',permission:'settings'});if(!selected.length){A.confirm({title:'हर दिन बंद रखें?',body:A.note('कोई opening weekday नहीं चुना है। Online orders toggle चालू हो तब भी नए marketplace orders हर दिन बंद रहेंगे।','warning'),label:'हर दिन बंद रखें',onConfirm:()=>{A.assertCurrent(scope);return save();}});return;}return save();},'settings');
  A.form('save-order-preferences',v=>A.mutate('order-preferences',async()=>{
    const fee=A.paise(v.default_delivery_fee),minimum=A.paise(v.minimum_order_amount),free=String(v.free_delivery_above??'').trim()===''?null:A.paise(v.free_delivery_above),prep=Number(v.estimated_prep_minutes),lead=Number(v.scheduled_lead_minutes),horizon=Number(v.scheduled_horizon_days);
    if(fee<0||minimum<0||fee>999999999999||minimum>999999999999)throw Error('Delivery fee और minimum order सही भरें।');
    if(free!==null&&(free<100||free>10000000))throw Error('Free delivery threshold ₹1–₹1,00,000 रखें या खाली छोड़ें।');
    if(!Number.isInteger(prep)||prep<5||prep>240)throw Error('Preparation time 5–240 minutes रखें।');
    if(!Number.isInteger(lead)||lead<30||lead>480||lead%30||!Number.isInteger(horizon)||horizon<1||horizon>7)throw Error('Minimum notice 30-minute steps में 30–480 और window 1–7 days रखें।');
    if(v.accepts_scheduled_delivery&&(!S.restaurant?.accepts_delivery||!S.restaurant.opening_time||!S.restaurant.closing_time||S.restaurant.opening_time===S.restaurant.closing_time))throw Error('Scheduled delivery के लिए पहले delivery और अलग opening/closing hours सेव करें।');
    await updateRestaurant({default_delivery_fee:fee/100,minimum_order_amount:minimum/100,free_delivery_above:free===null?null:free/100,estimated_prep_minutes:prep,accepts_scheduled_delivery:!!v.accepts_scheduled_delivery,scheduled_lead_minutes:lead,scheduled_horizon_days:horizon});
  },{reload:'shell',success:'Order preferences सेव हो गईं।',permission:'settings'}),'settings');
  A.on('prep-adjust',({delta})=>A.mutate('prep-adjust',async()=>{delta=Number(delta);if(![-15,15].includes(delta))throw Error('Invalid preparation adjustment.');const current=Number(S.restaurant?.estimated_prep_minutes);if(!Number.isInteger(current))throw Error('Saved preparation time पहले load करें।');await updateRestaurant({estimated_prep_minutes:Math.max(5,Math.min(240,current+delta))});},{reload:'shell',success:'Saved preparation time अपडेट हुआ।',permission:'settings'}),'settings');
  A.form('save-restaurant-public',v=>A.mutate('restaurant-public',async()=>{const contact=String(v.contact_person||'').trim(),description=String(v.public_description||'').trim(),cuisines=String(v.cuisine_tags||'').trim();if(contact.length>120||description.length>1200||cuisines.length>300)throw Error('Profile fields अपनी दिखी हुई length limit में रखें।');await updateRestaurant({contact_person:contact||null,public_description:description||null,cuisine_tags:cuisines.split(',').map(x=>x.trim()).filter(Boolean)});},{reload:'shell',success:'Customer-facing restaurant profile सेव हो गई।',permission:'settings'}),'settings');
  A.on('restaurant-cover-preview',(_,input)=>{const file=input.files?.[0];if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10485760)throw Error('Cover के लिए 10 MB तक JPG, PNG या WebP चुनें।');releaseCoverPreview();S.coverPreview=root.URL.createObjectURL(file);const preview=D.getElementById('pro-cover-preview');if(preview)preview.innerHTML='<img src="'+E(S.coverPreview)+'" alt="Selected cover, before 16:9 crop" style="width:100%;height:100%;object-fit:cover">';},'settings');
  A.form('publish-restaurant-cover',async v=>{
    requireOwner();if(!restaurantOwner()||!S.restaurant)throw Error('Restaurant Owner access चाहिए।');if(S.coverPreparing)return false;
    const file=v.cover,scope=A.scope(),expected=S.restaurant.updated_at;if(!file?.size||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10485760)throw Error('10 MB तक JPG, PNG या WebP चुनें।');
    if(!A.ctx.compressRestaurantCover)throw Error('Cover photo processor उपलब्ध नहीं है।');S.coverPreparing=true;
    try{
      const blob=await A.ctx.compressRestaurantCover(file);A.assertCurrent(scope);
      const raw=await file.arrayBuffer();A.assertCurrent(scope);const digest=await root.crypto.subtle.digest('SHA-256',raw);A.assertCurrent(scope);
      const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join(''),preview=root.URL.createObjectURL(blob);
      A.confirm({title:'Restaurant cover publish करें?',body:'<img src="'+E(preview)+'" alt="Optimized 16:9 restaurant cover" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:14px">'+A.note('यह photo इस restaurant की customer listing और direct menu पर दिखाई देगी।'),label:'Cover publish करें',onClose:()=>root.URL.revokeObjectURL(preview),onConfirm:()=>A.mutate('restaurant-cover',()=>A.idempotent('restaurant-cover',{sha256:hash,size:file.size,type:file.type,expected},async id=>{
        A.assertCurrent(scope);if(!restaurantOwner())throw Error('Restaurant Owner access बदल गया है।');
        const path=scope.restaurantId+'/covers/'+id+'.webp',previous=await query(A.ctx.sb.from('restaurants').select('id,cover_image_path,updated_at').eq('id',scope.restaurantId).single(),scope);
        if(previous.cover_image_path===path)return previous;
        if(previous.updated_at!==expected){const error=Error('Restaurant profile दूसरे device पर बदली है। Refresh करें।');error.code='40001';throw error;}
        const uploaded=await A.ctx.sb.storage.from('bite-menu').upload(path,blob,{contentType:'image/webp',cacheControl:'3600',upsert:false});A.assertCurrent(scope);
        if(uploaded.error&&!['409','Duplicate'].includes(String(uploaded.error.statusCode||uploaded.error.code)))throw uploaded.error;
        await updateRestaurant({cover_image_path:path,cover_image_updated_at:new Date().toISOString()},expected);
        const saved=await query(A.ctx.sb.from('restaurants').select('id,cover_image_path').eq('id',scope.restaurantId).single(),scope);if(saved.cover_image_path!==path)throw Error('Cover publish की पुष्टि बाकी है। वही photo फिर retry करें।');return saved;
      }),{reload:'shell',close:true,success:'Restaurant cover publish हो गई।',permission:'settings'})});
    }finally{S.coverPreparing=false;}
  },'settings');
  A.on('restaurant-cover-reset',()=>{const scope=A.scope(),path=root.BiteRestaurantCovers?.ownCoverPath(S.restaurant),expected=S.restaurant?.updated_at;if(!path)throw Error('Owner cover photo उपलब्ध नहीं है।');A.confirm({title:'Bite suggested photo लगाएँ?',body:A.note('इस restaurant की custom cover photo की जगह Bite suggested food photo दिखाई देगी।'),label:'Suggested photo लगाएँ',onConfirm:()=>A.mutate('restaurant-cover-reset',async()=>{A.assertCurrent(scope);await updateRestaurant({cover_image_path:null,cover_image_updated_at:new Date().toISOString()},expected);},{reload:'shell',close:true,success:'Bite suggested photo live है।',permission:'settings'})});},'settings');
  A.on('zone-edit',({index})=>{if(S.errors['delivery-zones'])throw Error('PIN codes फिर load करें।');const z=S.zones[index];S.zone=z||null;A.modal({title:'Delivery area / PIN codes',body:'<form data-form="save-zone"><div class="form-grid">'+F('Area name','name',z?.name||'',{required:true,minlength:2,maxlength:80})+F('PIN codes','postal_codes',(z?.postal_codes||[]).join(', '),{type:'textarea',required:true,hint:'1–50 अलग 6-digit PIN codes, comma से अलग करें। एक PIN केवल एक zone में हो सकता है।'})+F('Delivery fee (₹)','fee',z?.delivery_fee??'',{type:'number',min:0,step:0.01,required:true})+F('Minimum order (₹)','min',z?.minimum_order_amount??'',{type:'number',min:0,step:0.01,required:true})+F('Area active','active',z?.is_active!==false,{type:'checkbox'})+'</div>'+footer()+'</form>'});},'settings');
  A.form('save-zone',v=>A.mutate('delivery-zone',async()=>{
    requireOwner();if(S.errors['delivery-zones'])throw Error('PIN codes फिर load करें।');if(!restaurantOwner())throw Error('Restaurant Owner access चाहिए।');const fee=A.paise(v.fee),minimum=A.paise(v.min);if(fee<0||minimum<0)throw Error('राशि negative नहीं हो सकती।');
    const pins=String(v.postal_codes||'').split(/[\s,]+/).filter(Boolean).sort(),payload={name:String(v.name||'').trim(),postal_codes:pins,delivery_fee_paise:fee,minimum_order_paise:minimum,is_active:!!v.active};
    if(payload.name.length<2||payload.name.length>80)throw Error('Delivery area name 2–80 characters में लिखें।');
    if(pins.length<1||pins.length>50||pins.some(p=>!/^\d{6}$/.test(p))||new Set(pins).size!==pins.length)throw Error('1–50 अलग 6-digit PIN codes भरें।');
    const args={p_property:A.scope().propertyId,p_restaurant:A.scope().restaurantId,p_action:'save',p_zone:S.zone?.id||null,p_expected:S.zone?.updated_at||null,p_payload:payload};
    await A.idempotent('delivery-zone',args,id=>A.rpc('bite_owner_delivery_zone_command',{...args,p_request:id}));
  },{reload:'shell',close:true,success:'Delivery area सेव हो गया।',permission:'settings'}),'settings');
  A.on('zone-remove',({index})=>{if(S.errors['delivery-zones'])throw Error('PIN codes फिर load करें।');const z=S.zones[index];if(!z)return;const scope=A.scope(),args={p_property:scope.propertyId,p_restaurant:scope.restaurantId,p_action:'delete',p_zone:z.id,p_expected:z.updated_at,p_payload:{}};A.confirm({title:'Delivery area हटाएँ?',body:A.note(z.name+' और इसके PIN codes की delivery configuration हटेगी। Existing order snapshots वैसे ही रहेंगे। केवल pause करना हो तो Edit में Active बंद करें।','warning'),label:'Area हटाएँ',onConfirm:()=>A.mutate('delivery-zone',async()=>{A.assertCurrent(scope);if(!restaurantOwner())throw Error('Restaurant Owner required.');return A.idempotent('delivery-zone',args,id=>A.rpc('bite_owner_delivery_zone_command',{...args,p_request:id}));},{reload:'shell',close:true,success:'Delivery area हट गया।',permission:'settings'})});},'settings');
  A.form('save-hotel-settings',v=>A.mutate('hotel-settings',async()=>{
    requireOwner();await A.command('policy_save',{policy:property().hotel_policy,checkin_time:v.checkinTime,checkout_time:v.checkoutTime});
    const r=await query(A.ctx.sb.from('bite_property_ui_preferences').upsert({property_id:A.scope().propertyId,show_housekeeping:!!v.housekeeping},{onConflict:'property_id'}).select('show_housekeeping').single());if(r.show_housekeeping!==!!v.housekeeping)throw Error('Housekeeping setting की पुष्टि बाकी है।');
    const fresh=await A.rpc('bite_owner_context',{}),p=fresh.find(p=>p.id===A.scope().propertyId);if(p)Object.assign(property(),{hotel_policy:p.hotel_policy,checkin_time:p.checkin_time,checkout_time:p.checkout_time});
  },{reload:'shell',success:'Hotel rules सेव हो गए।',permission:'settings'}),'settings');
  A.form('save-billing',v=>A.mutate('billing-settings',async()=>{
    requireOwner();const rate=Number(v.roomTax);if(!Number.isFinite(rate)||rate<0||rate>100)throw Error('Room tax rate सही भरें।');
    await A.command('config',config({tax_profile:{...(property().tax_profile||{}),reviewed:!!v.gst,gstin:String(v.gstin||'').trim().toUpperCase(),room_rate:rate}}));
    await savePreferences({invoiceSize:v.invoiceSize,receiptFooter:String(v.receiptFooter||'').trim()});
    const fresh=await A.rpc('bite_owner_context',{}),p=fresh.find(p=>p.id===A.scope().propertyId);if(p){property().tax_profile=p.tax_profile;A.s.property.gstin=p.tax_profile?.gstin||'';A.s.settings.roomTax=p.tax_profile?.room_rate??0;A.s.settings.gst=!!p.tax_profile?.reviewed;}
  },{reload:'shell',success:'Billing settings server पर सेव हुईं।',permission:'settings'}),'settings');
  const accessRights=[['guest_entry','Guest entry'],['reservation_entry','Reservations'],['checkin','Check-in'],['guest_register','Guest register / IDs'],['hotel_rooms','Room status'],['folios','Guest bills'],['stay_manage','Manage stay'],['room_manage','Manage rooms'],['reservations','Reservation list'],['room_service','Room service view'],['room_service_work','Room service tasks'],['checkout','Checkout'],['payment_entry','Payment entry'],['payment_verify','Verify payment'],['discount','Discount'],['refund','Refund review'],['reporting','Finance reports'],['expenses','Expense history'],['expense_entry','Expense entry only'],['close_day','Close cash day'],['daybook_entry','Daily book entry'],['restaurant_pos','POS view'],['restaurant_menu','Menu view'],['pos_entry','Issue POS bill'],['room_charge','Room posting'],['orders_manage','Manage orders'],['online_food_orders','Online orders'],['menu_manage','Edit menu'],['inventory','Stock view'],['stock_entry','Stock entry'],['staff_management','Staff view'],['staff_entry','Staff entry'],['salary_manage','Payroll'],['housekeeping','Cleaning view'],['housekeeping_work','Cleaning work']];
  A.on('staff-access-edit',({id})=>{
    if(!S.membersVerified)throw Error('Staff access records unavailable.');
    const member=S.members.find(m=>m.user_id===id);if(member?.role==='owner')throw Error('Owner access इस form से नहीं बदलेगा।');
    S.accessMember=member||null;const rights=new Set(member?.permissions||[]);
    A.modal({title:'Staff access',wide:true,body:'<form data-form="save-permissions"><div class="form-grid">'+F('Registered account email','email',member?.email||'',{type:'email',required:!member,readonly:!!member})+F('Role','role',member?.role||'receptionist',{type:'select',options:['manager','receptionist','cashier','housekeeping','accountant']})+F('Account active','active',member?.active!==false,{type:'checkbox'})+'</div><div class="divider"></div><div class="grid cols-2">'+accessRights.map(([key,label])=>F(label,'permissions',rights.has(key),{type:'checkbox',value:key})).join('')+'</div>'+A.note('Staff इस email से पहले register करें। यह form invitation नहीं भेजता। केवल ज़रूरी permissions चुनें।')+footer('Account access सेव करें')+'</form>'});
    D.querySelectorAll('[name=permissions]').forEach((input,i)=>{input.value=accessRights[i][0];});
  },'settings');
  A.form('save-permissions',v=>A.mutate('staff-access',async()=>{requireOwner();if(!S.membersVerified)throw Error('Staff access records unavailable.');const permissions=Array.isArray(v.permissions)?v.permissions:v.permissions?[v.permissions]:[];return A.rpc('bite_save_staff_access',{p_property:A.scope().propertyId,p_user:S.accessMember?.user_id||null,p_email:String(v.email||'').trim()||null,p_role:v.role,p_active:!!v.active,p_permissions:permissions});},{reload:'shell',close:true,success:'Staff access server पर अपडेट हो गया।',permission:'settings'}),'settings');
  A.on('connection-open',({id})=>{
    const c=[['cashfree','Cashfree','Payment status backend से verify होता है। Credentials केवल server configuration में रखें।'],['whatsapp','WhatsApp','Receipt share करने से पहले recipient और message review करें।'],['zomato','Zomato','इस workspace में marketplace connection अभी verified नहीं है।'],['swiggy','Swiggy','इस workspace में marketplace connection अभी verified नहीं है।'],['printer','Receipt printer','Browser print से 80mm या A4 layout जाँचें।'],['export','Accounting export','CSV का period और source external import से पहले जाँचें।']].find(x=>x[0]===id);if(!c)return;
    S.connection=id;A.modal({title:c[1]+' setup',body:A.note(c[2])+F('Setup note','connectionNote',A.s.connectionPreviews[id]?.note||'',{type:'textarea',maxlength:1500})+A.note('यह note connection चालू नहीं करता। Password, API key या bank credentials यहाँ न भरें।'),footer:(id==='printer'?btn('Test receipt','test-printer',{},'secondary','print'):'')+btn('Note सेव करें','connection-save',{id},'primary')});
  },'settings');
  A.on('connection-save',({id})=>A.mutate('connection-note',()=>savePreferences({integrationNotes:{...A.s.connectionPreviews,[id]:{note:D.querySelector('[name=connectionNote]')?.value||'',date:A.today}}}),{reload:'shell',close:true,success:'Setup note सेव हुआ। Connection status नहीं बदला।',permission:'settings'}),'settings');
  function subscriptionSummary(){
    if(S.paid?.status==='active'&&S.paid.active_term?.offer){const t=S.paid.active_term,o=t.offer;return {name:o.extra_pos_bills?'POS recharge':({starter:'Starter',plus:'Plus',pro:'Pro'}[o.tier]||'Paid plan'),status:'Active',started:t.starts_at,ends:t.ends_at,limit:o.pos_bill_limit,used:t.included_pos_bills_used,rooms:o.room_limit,remaining:o.pos_bill_limit===null?null:Math.max(0,o.pos_bill_limit-t.included_pos_bills_used),recharge:S.paid.recharge_balance};}
    if(S.errors.paid)return {name:'Status unavailable',status:'Check status',limit:undefined,used:undefined,rooms:undefined,remaining:undefined};
    const u=S.usage;if(u?.status==='trial'||u?.status==='expired')return {name:'30-day trial',status:u.status==='trial'?'Trial':'Trial ended',ends:u.ends_at,limit:u.pos_bill_limit,used:u.pos_bills_used,rooms:u.room_limit,remaining:u.pos_bills_remaining,recharge:0};
    return {name:S.paid?.status==='expired'?'Paid plan expired':'No active plan',status:S.paid?.status||'Not enrolled',limit:undefined,used:undefined,rooms:undefined,remaining:undefined};
  }
  const count=value=>value===null?'Unlimited':Number.isSafeInteger(value)?value.toLocaleString('en-IN'):'—';
  changed('subscription',()=>{
    const tab=reference.getSubTab(),summary=subscriptionSummary(),period=A.s.subscription.period||'yearly';
    const tabs=A.tabs([{value:'overview',label:'My plan'},{value:'plans',label:'Compare plans'},{value:'usage',label:'Usage'},{value:'history',label:'Billing history'}],tab,'sub-tab');
    const stage=S.usage?.staging_setup;
    if(stage?.property_id===A.scope().propertyId&&!S.errors.subscription){
      const eligible=root.BiteOwnerSubscription.eligibleTrial(S.usage,stage.property_id);
      return P('Subscription · staging',A.note('Existing approved property scope. No paid purchases or automatic payment in staging.')+'<div class="detail-grid"><div class="detail-item"><small>Property / outlet mapping</small><strong>'+E(stage.mapping.replaceAll('_',' '))+'</strong></div><div class="detail-item"><small>Entitlement</small><strong>'+E(stage.entitlement.replaceAll('_',' '))+'</strong></div></div>'+(S.usage.status==='trial'||S.usage.status==='expired'?'<p>'+E(summary.name)+' · '+E(summary.status)+' · '+count(summary.used)+' / '+count(summary.limit)+' POS bills · '+count(summary.rooms)+' rooms</p><p>Ends '+E(A.date(summary.ends))+'</p>':'')+(eligible?'<div class="divider"></div><p>Approved one-time free trial: 30 days · 300 POS bills · 15 active rooms · ₹0.</p>'+btn('Review and start free trial','stage-trial-review',{},'primary'):'')+btn('Refresh status','pro-retry',{},'secondary','refresh')+btn('Verified receipt history','stage-trial-history',{},'secondary'));
    }
    if(!S.catalog)return tabs+errorPanel('subscription')+A.empty('Plan data उपलब्ध नहीं','Server catalog फिर load करें।',btn('Refresh','pro-retry',{},'primary'));
    let body='';
    if(tab==='overview')body='<div class="grid cols-2">'+P('आपका plan','<div class="spread"><div><div class="eyebrow">CURRENT PLAN</div><h2>'+E(summary.name)+'</h2></div>'+B(summary.status,summary.status==='Active'||summary.status==='Trial'?'green':'orange')+'</div><p class="muted small" style="margin-top:14px">'+(summary.ends?'Period ends '+E(A.date(summary.ends)):'Current server status')+'</p><div class="divider"></div><div class="detail-grid"><div class="detail-item"><small>POS allowance</small><strong>'+count(summary.limit)+' bills</strong></div><div class="detail-item"><small>Rooms</small><strong>'+count(summary.rooms)+'</strong></div></div><div class="form-actions">'+btn('Plan बदलें','sub-tab',{value:'plans'},'primary')+btn('Status refresh','pro-retry',{},'secondary','refresh')+'</div>')+P('इस अवधि का इस्तेमाल','<div class="spread"><strong>POS bills</strong><span>'+count(summary.used)+' / '+count(summary.limit)+'</span></div><div class="progress-track"><div class="progress-fill" style="width:'+(Number.isFinite(summary.limit)&&Number.isFinite(summary.used)?Math.min(100,summary.used/Math.max(1,summary.limit)*100):0)+'%"></div></div><p class="small muted">Server count · reprints और guest-room POS bills अलग रखे जाते हैं।</p><div class="divider"></div>'+((S.paid?.active_term?.offer?.tier==='starter')?btn('₹199 · 500 extra bills','sub-recharge',{},'secondary','plus'):'')+errorPanel('paid')+(S.pendingCheckout?A.note('पहला checkout pending है। नया payment शुरू करने से पहले status जाँचें।','warning')+btn('Existing payment जाँचें','sub-retry',{},'primary'):A.note(S.paidAvailable?'Plan का displayed price final payable amount है।':'नए paid purchases अभी उपलब्ध नहीं हैं।')) )+'</div>';
    if(tab==='plans')body='<div class="toolbar">'+A.tabs([{value:'yearly',label:'Yearly'},{value:'monthly',label:'Monthly'}],period,'sub-period')+'<span class="muted small">Server catalog · final payable prices</span></div><div class="plan-grid">'+Object.entries(reference.plans).map(([id,p])=>{const price=p[period];return '<section class="plan-card '+(id==='starter'?'featured':'')+'"><h2>'+E(p.name)+'</h2>'+(id==='starter'?B('Small business','orange'):'')+'<div class="plan-price">'+(price?A.money(price):'Yearly only')+'</div><p class="small muted">'+(price?'पूरी payable amount / '+(period==='yearly'?'year':'month'):'Starter annual plan चुनें')+'</p><ul>'+p.features.map(f=>'<li>'+E(f)+'</li>').join('')+'</ul>'+btn(price?'Checkout review':'Yearly देखें',price?'sub-checkout':'sub-period',price?{id,period}:{value:'yearly'},id==='starter'?'primary':'secondary')+'</section>';}).join('')+'</div>'+(!S.paidAvailable?A.note('Catalog दिख रहा है; नया payment तभी शुरू होगा जब server sales availability confirm करे।','warning'):'');
    if(tab==='usage')body='<div class="metrics">'+A.metric('POS bills issued',count(summary.used),'Current verified period')+A.metric('Bills remaining',count(summary.remaining),'Guest-room charges excluded')+A.metric('Room allowance',count(summary.rooms),'Configured plan limit')+A.metric('Recharge bills',count(summary.recharge),'Server balance')+'</div>'+P('Usage log',errorPanel('subscription-history')+(S.history?'<div class="record-list">'+S.history.usage.map(x=>'<div class="record"><div class="record-main"><strong>'+E((x.record||x).order_id)+'</strong><div class="record-meta">'+E((x.record||x).bucket)+'</div></div>'+B('Metered once','green')+'</div>').join('')+'</div>'+A.note('Showing '+S.history.usage.length+' of '+S.history.usage_count+' paid-plan metering records.'):'Records अभी verify नहीं हुए।'),btn('Export usage','usage-export',{},'secondary','download'));
    if(tab==='history')body=P('Plan payments',errorPanel('subscription-history')+(S.history?(S.history.receipts.length?'<div class="record-list">'+S.history.receipts.map(x=>'<div class="record"><div class="record-main"><div class="record-title">'+E(x.offer_code)+'</div><div class="record-meta">'+A.date(x.verified_at)+' · '+E(x.id)+'</div></div><strong>'+A.moneyPaise(x.amount_paise)+'</strong>'+B('Verified','green')+btn('Receipt','sub-receipt',{id:x.id},'secondary')+'</div>').join('')+'</div>':A.empty('कोई verified payment नहीं','Payment confirm होने पर receipt यहाँ मिलेगी।')):'History अभी verify नहीं हुई।'));
    return tabs+body;
  });
  A.on('stage-trial-review',()=>{
    requireOwner();const scope=A.scope();if(S.errors.subscription||!root.BiteOwnerSubscription.eligibleTrial(S.usage,scope.propertyId))throw Error('Refresh verified trial eligibility first.');
    A.confirm({title:'Start free trial?',body:A.note('One-time 30 days, 300 POS bills and 15 active rooms. ₹0; no automatic payment or renewal.'),label:'Start free trial',onConfirm:()=>A.mutate('stage-trial-opt-in',async()=>{
      A.assertCurrent(scope);if(!root.BiteOwnerSubscription.eligibleTrial(S.usage,scope.propertyId))throw Error('Eligibility changed. Refresh first.');
      S.usage=null;const result=await A.rpc('bite_website_start_trial_v1',{p_property:scope.propertyId,p_offer:'approved_trial_v1',p_request:A.uid()});A.assertCurrent(scope);
      const value=root.BiteOwnerSubscription.normalize(result);if(value.status!=='trial'||value.staging_setup?.property_id!==scope.propertyId)throw Error('Trial status not confirmed. Refresh before trying again.');S.usage=value;
    },{reload:'shell',success:'Free trial recorded. No payment made.',permission:'settings'})});
  },'settings');
  A.on('stage-trial-history',()=>{requireOwner();if(S.usage?.staging_setup?.property_id!==A.scope().propertyId)throw Error('Refresh subscription status first.');root.BiteOwnerSubscription.open('history');},'settings');
  A.on('sub-tab',({value})=>{if(!['overview','plans','usage','history'].includes(value))return;reference.setSubTab(value);A.refresh();},'settings');
  A.on('sub-period',({value})=>{if(!['yearly','monthly'].includes(value))return;A.s.subscription.period=value;reference.setSubTab('plans');A.refresh();},'settings');
  function checkoutReview(code){
    const offer=S.catalog?.[code];if(!offer)throw Error('Catalog offer उपलब्ध नहीं है।');S.subSelection=offer;
    const ready=S.paidAvailable&&S.paid?.available_offer_codes?.includes(code)&&!S.paid?.pending_other_owner;
    A.modal({title:'Plan checkout review',subtitle:'Payment provider से पुष्टि के बाद plan लागू होगा',body:'<div class="hero-card"><div class="spread"><h2>'+E(offer.tier?reference.plans[offer.tier]?.name:'500 extra POS bills')+'</h2>'+B(offer.billing_months===12?'Yearly':offer.billing_months===1?'Monthly':'Pack','gray')+'</div><p>'+E(offer.room_limit?offer.room_limit+' rooms':'500 POS bills')+'</p><div class="divider"></div><div class="spread"><span>Final payable</span><strong style="font-size:30px">'+A.moneyPaise(offer.amount_paise)+'</strong></div></div><form data-form="sub-pay"><div style="height:20px"></div>'+A.note(ready?'यह वास्तविक payment है। Payment method provider checkout में चुनें।':'इस offer के लिए नया payment अभी उपलब्ध नहीं है। Existing payment की स्थिति जाँच सकते हैं।',ready?'info':'warning')+(ready?F('मैं इस plan के लिए displayed amount का payment करना चाहता/चाहती हूँ','confirm',false,{type:'checkbox',required:true})+footer('Provider checkout खोलें'):btn('बंद करें','close-modal',{},'secondary'))+'</form>'+(S.pendingCheckout?'<div class="divider"></div>'+btn('Existing payment जाँचें','sub-retry',{},'secondary'):'')});
  }
  A.on('sub-checkout',({id,period})=>checkoutReview(id+'_'+(period==='monthly'?'month':'year')),'settings');A.on('sub-recharge',()=>checkoutReview('pos_recharge_500'),'settings');
  let cashfreeScript;
  async function loadCashfree(){if(typeof root.Cashfree==='function')return;if(!cashfreeScript)cashfreeScript=new Promise((resolve,reject)=>{const script=root.document.createElement('script');script.src='https://sdk.cashfree.com/js/v3/cashfree.js';const timer=setTimeout(()=>{script.remove();reject(Error('Payment window load नहीं हुई। Same checkout की स्थिति जाँचें।'));},12000);script.onload=()=>{clearTimeout(timer);typeof root.Cashfree==='function'?resolve():reject(Error('Payment window unavailable.'));};script.onerror=()=>{clearTimeout(timer);reject(Error('Payment window unavailable.'));};root.document.head.append(script);}).catch(error=>{cashfreeScript=null;throw error;});await cashfreeScript;}
  async function verifyPending(){
    const pending=S.pendingCheckout;if(!pending?.attempt_id)throw Error('कोई confirmed checkout reference नहीं मिला। वही checkout फिर खोलें।');
    const result=await subscriptionCall('bite-paid-subscription-verify','verify',{attempt_id:pending.attempt_id});
    if(['verified','closed_unpaid'].includes(result.status)){
      rememberPending(null);await A.reload('shell');A.modal({title:result.status==='verified'?'Payment verified':'Unpaid checkout बंद हुआ',body:A.note(result.status==='verified'?'Provider evidence verify हुई और subscription record server पर सेव हुआ।':'यह checkout unpaid confirm हुआ है। अब plan दोबारा चुन सकते हैं।',result.status==='verified'?'success':'info'),footer:btn('Plan देखें','sub-finish',{},'primary')});
    }else A.modal({title:'Payment confirmation pending',body:A.note(result.status==='awaiting_review'?'Payment को review चाहिए। दोबारा payment न करें।':'Provider की पुष्टि बाकी है। Plan अभी बदला हुआ नहीं माना गया है।','warning'),footer:btn('बंद करें','close-modal',{},'secondary')+btn('Status फिर जाँचें','sub-retry',{},'primary')});
    return result;
  }
  A.form('sub-pay',v=>A.mutate('subscription-checkout',async()=>{
    const checkoutScope=A.scope();A.assertCurrent(checkoutScope);
    requireOwner();if(!v.confirm)throw Error('Payment amount और plan की पुष्टि करें।');
    const chosen=S.subSelection;if(!chosen||!S.paidAvailable||!S.paid?.available_offer_codes?.includes(chosen.offer_code)||S.paid?.pending_other_owner)throw Error('यह checkout अभी उपलब्ध नहीं है।');
    if(S.pendingCheckout?.attempt_id)return verifyPending();
    if(!S.pendingCheckout)rememberPending({request_id:A.uid(),catalog_version:chosen.catalog_version,offer_code:chosen.offer_code,amount_paise:chosen.amount_paise});
    const pending=S.pendingCheckout,result=await subscriptionCall('bite-paid-subscription-checkout','checkout',{request_id:pending.request_id,catalog_version:pending.catalog_version,offer_code:pending.offer_code});
    if(typeof result.attempt_id!=='string')throw Error('Checkout reference नहीं मिला। वही request retry करें।');
    const matched=result.amount_paise===pending.amount_paise&&result.currency==='INR';rememberPending({...pending,attempt_id:result.attempt_id,check_only:!matched||result.status==='check_payment'});
    if(!matched)throw Error('Provider amount catalog से अलग है। Existing payment जाँचें; नया payment न करें।');
    if(result.status==='check_payment')return verifyPending();
    if(result.status!=='ready'||typeof result.payment_session_id!=='string')throw Error('Payment session अभी उपलब्ध नहीं है।');
    await loadCashfree();A.assertCurrent(checkoutScope);A.close(true);await root.Cashfree({mode:'production'}).checkout({paymentSessionId:result.payment_session_id,redirectTarget:'_modal'});A.assertCurrent(checkoutScope);return verifyPending();
  },{permission:'settings'}),'settings');
  A.on('sub-retry',()=>A.mutate('subscription-verify',verifyPending,{permission:'settings'}),'settings');
  A.on('sub-abandon',()=>{A.close();A.toast('Window बंद हुई। Pending payment status server पर जाँचना बाकी हो सकता है।');},'settings');
  A.on('sub-finish',()=>{A.close();reference.setSubTab('overview');A.refresh();},'settings');
  A.on('sub-renewal',()=>A.unavailable('Renewal','अभी plan purchase अवधि के अनुसार होता है। Automatic renewal mandate इस backend में उपलब्ध नहीं है।'),'settings');
  function currentSubscriptionHistory(){requireOwner();if(!S.history||!S.historyScope||S.errors['subscription-history'])throw Error('Verified subscription history unavailable. Reload the page.');A.assertCurrent(S.historyScope);return S.history;}
  function currentSubscriptionReceipt(id){const r=currentSubscriptionHistory().receipts.find(x=>x.id===id);if(!r||r.status!=='verified'||!Number.isSafeInteger(r.amount_paise)||r.amount_paise<=0||r.currency!=='INR'||!Number.isFinite(Date.parse(r.verified_at)))throw Error('Verified receipt unavailable.');return r;}
  A.on('sub-receipt',({id})=>{
    const receipt=currentSubscriptionReceipt(id);
    const html='<div class="detail-grid"><div class="detail-item"><small>Property</small><strong>'+E(A.s.property.name)+'</strong></div><div class="detail-item"><small>Receipt reference</small><strong>'+E(receipt.id)+'</strong></div><div class="detail-item"><small>Plan / pack</small><strong>'+E(receipt.offer_code)+'</strong></div><div class="detail-item"><small>Amount paid</small><strong>'+A.moneyPaise(receipt.amount_paise)+'</strong></div><div class="detail-item"><small>Verified</small><strong>'+E(new Date(receipt.verified_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}))+' IST</strong></div><div class="detail-item"><small>Status</small><strong>Verified payment</strong></div></div>';
    const review={id,html,scope:A.scope(),history:S.history};A.modal({title:'Subscription payment receipt',body:html,footer:btn('Print / Save PDF','sub-print',{},'secondary','print')+btn('CSV डाउनलोड','sub-download',{id},'primary','download'),onClose(){if(S.receipt===review)S.receipt=null;}});S.receipt=review;
  },'settings');
  A.on('sub-print',()=>{const review=S.receipt;if(!review)throw Error('Receipt पहले खोलें।');A.assertCurrent(review.scope);currentSubscriptionReceipt(review.id);if(review.history!==S.history)throw Error('Receipt changed. Open it again.');A.print('BITE subscription payment receipt',review.html);},'settings');
  A.on('sub-download',({id})=>{const r=currentSubscriptionReceipt(id);A.download('bite-subscription-receipt.csv',A.csv([['Receipt','Offer','Amount INR','Verified at','Status'],[r.id,r.offer_code,r.amount_paise/100,r.verified_at,r.status]]));},'settings');
  A.on('usage-export',()=>{const history=currentSubscriptionHistory();A.download('bite-subscription-usage.csv',A.csv([['Order','Term','Bucket'],...history.usage.map(x=>{const r=x.record||x;return[r.order_id,r.term_id,r.bucket];})]));},'settings');
  async function createRequest(id,type,values){
    const scope=A.scope();if(!restaurantOwner())throw Error('Restaurant Owner required.');
    const result=await A.ctx.sb.from('restaurant_change_requests').insert({id,restaurant_id:scope.restaurantId,requested_by:scope.userId,request_type:type,proposed_values:values});
    if(result.error&&result.error.code!=='23505')throw result.error;
    const row=await query(A.ctx.sb.from('restaurant_change_requests').select('id,restaurant_id,requested_by,request_type,proposed_values').eq('id',id).eq('restaurant_id',scope.restaurantId).eq('requested_by',scope.userId).single(),scope);
    if(row.request_type!==type||Object.entries(values).some(([key,value])=>row.proposed_values?.[key]!==value))throw Error('Request की saved details match नहीं हुईं।');return row;
  }
  function requestForm(type='profile'){
    S.requestType=type;
    A.modal({title:'Business change request',body:'<form data-form="request-create">'+F('Request type','type',type,{type:'select',options:[{value:'profile',label:'Business name / address'},{value:'bank_details',label:'Payout bank details'}],change:'request-type'})+'<div class="form-grid">'+(type==='profile'?F('New business name','name',S.restaurant?.name||'',{required:true,maxlength:140})+F('New full address','address',S.restaurant?.address||'',{type:'textarea',required:true,maxlength:400}):F('Account holder name','account_holder_name','',{required:true,maxlength:120})+F('Bank name','bank_name','',{required:true,maxlength:120})+F('Account number','account_number','',{required:true,inputmode:'numeric',pattern:'[0-9]{9,18}',maxlength:18})+F('IFSC code','ifsc_code','',{required:true,maxlength:11})+F('UPI ID (optional)','upi_id','',{maxlength:120}))+'</div>'+A.note('Platform Admin की verification के बाद approved changes लागू होंगे।')+footer('Request review करें')+'</form>'});
  }
  A.on('request-new',()=>requestForm(),'settings');A.on('request-type',({value})=>requestForm(value),'settings');
  A.form('request-create',v=>{
    requireOwner();const type=v.type;let values;
    if(type==='profile'){values={name:String(v.name||'').trim(),address:String(v.address||'').trim()};if(values.name.length<2||values.name.length>140||!values.address||values.address.length>400)throw Error('Business name और पूरा address भरें।');}
    else if(type==='bank_details'){values=Object.fromEntries(['account_holder_name','bank_name','account_number','ifsc_code','upi_id'].map(key=>[key,String(v[key]||'').trim()]));values.ifsc_code=values.ifsc_code.toUpperCase();if(values.account_holder_name.length<2||values.bank_name.length<2||!/^\d{9,18}$/.test(values.account_number)||!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(values.ifsc_code))throw Error('Bank details और IFSC सही भरें।');}
    else throw Error('Invalid request type.');
    A.confirm({title:'Request भेजें?',body:A.note(type==='profile'?'New identity: '+values.name+' · '+values.address:'Payout account ending '+values.account_number.slice(-4)+' · '+values.bank_name+' · '+values.ifsc_code),label:'Approval request भेजें',onConfirm:()=>A.mutate('business-request',()=>A.idempotent('business-request:'+type,values,id=>createRequest(id,type,values)),{reload:'shell',close:true,success:'Request review के लिए सेव हो गई।',permission:'settings'})});
  },'settings');
  A.on('request-detail',({id})=>{
    const x=S.requests.find(x=>x.id===id);if(!x)throw Error('Request unavailable.');
    const v=x.proposed_values||{};A.modal({title:x.request_type==='profile'?'Business profile request':'Payout change request',body:'<div class="timeline"><div class="timeline-item"><h3>Request created</h3><p>'+E(x.request_type==='profile'?v.name+' · '+v.address:(v.bank_name||'Bank')+' · Account ending '+String(v.account_number||'').slice(-4))+'</p><small>'+E(A.date(x.created_at))+'</small></div><div class="timeline-item"><h3>Verification review</h3>'+B(x.status,'orange')+(x.review_note?'<p>'+E(x.review_note)+'</p>':'')+(x.reviewed_at?'<small>'+E(A.date(x.reviewed_at))+'</small>':'')+'</div></div>',footer:btn('बंद करें','close-modal',{},'secondary')});
  },'settings');
  const supportPrivacyNote=()=>A.note(T('Support Admin ticket और screenshot देख सकते हैं। Guest ID, Aadhaar, passport, password, card या bank details न भेजें। Screenshot में ऐसी जानकारी पूरी तरह छिपाएँ।','Support Admins can view the ticket and screenshot. Do not include guest IDs, Aadhaar, passports, passwords, card or bank details. Remove all such information from screenshots.'),'warning');
  const screenshotReview=()=>F(T('यदि screenshot जोड़ा है, उसमें निजी जानकारी हटा दी है','If attaching a screenshot, I removed all private information'),'screenshot_redacted',false,{type:'checkbox'});
  function reviewedSupportFile(v,form){
    const file=form?.querySelector('[name=attachment]')?.files?.[0];
    if(file?.size&&v.screenshot_redacted!=='on')throw Error(T('Screenshot से निजी जानकारी हटाने की पुष्टि करें।','Confirm that private information has been removed from the screenshot.'));
    return file;
  }
  A.on('ticket-new',()=>{requireOwner();S.createdTicket=null;A.modal({title:'नया support ticket',body:'<form data-form="ticket-create"><div class="form-grid">'+F('Module','module','Hotel',{type:'select',options:['Orders','POS','Accounts','Hotel','Technical','Other']})+F('Priority','priority','Normal',{type:'select',options:['Normal','Work blocked']})+F('Subject','subject','',{required:true,minlength:3,maxlength:120})+F('क्या हुआ?','description','',{type:'textarea',required:true,maxlength:1800,hint:'क्या दबाया, क्या दिखा और क्या होना चाहिए था।'})+F('Screenshot (optional)','attachment','',{type:'file',accept:'image/jpeg,image/png,image/webp',hint:'2 MB तक। Private screenshot केवल Owner और Support Admin देख सकते हैं।'})+'</div>'+supportPrivacyNote()+screenshotReview()+footer('Ticket बनाएँ')+'</form>'});},'settings');
  async function attachScreenshot(ticket,file){
    if(!file?.size)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>2097152)throw Error('Screenshot 2 MB तक JPG, PNG या WebP होना चाहिए।');
    const scope=A.scope(),bytes=await file.arrayBuffer();A.assertCurrent(scope);const hash=Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');A.assertCurrent(scope);
    const payload={ticket,filename:file.name,mime:file.type,size:file.size,sha256:hash};if(S.savedAttachment?.ticket===ticket&&S.savedAttachment.hash===hash)return S.savedAttachment.result;
    const result=await A.idempotent('support-attachment:'+ticket,payload,async request=>{
      const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[file.type],path=ticket+'/'+request+'.'+ext;
      const uploaded=await A.ctx.sb.storage.from('bite-support-screenshots').upload(path,file,{contentType:file.type,upsert:false});A.assertCurrent(scope);
      if(uploaded.error&&!['409','23505','Duplicate'].includes(String(uploaded.error.statusCode||uploaded.error.code)))throw uploaded.error;
      return A.rpc('bite_attach_owner_support_screenshot',{p_ticket:ticket,p_object_path:path,p_filename:file.name,p_mime_type:file.type,p_size:file.size,p_request:request});
    });S.savedAttachment={ticket,hash,result};return result;
  }
  A.form('ticket-create',(v,form)=>A.mutate('support-create',async()=>{
    requireOwner();const file=reviewedSupportFile(v,form),scope=A.scope(),fields=root.BiteOwnerSupport.normalize(v.module,v.subject,'['+v.priority+'] '+String(v.description||'').trim());
    const fingerprint=JSON.stringify(fields);if(S.createdTicket&&S.createdTicket.fingerprint!==fingerprint)throw Error('Ticket पहले सेव हो चुका है। उसे खोलकर update जोड़ें।');
    const ticket=S.createdTicket||await A.idempotent('support-create',fields,id=>A.rpc('bite_create_owner_support_ticket',{p_property:scope.propertyId,p_restaurant:scope.restaurantId,p_category:fields.category,p_subject:fields.subject,p_message:fields.message,p_request:id}));S.createdTicket={...ticket,fingerprint};
    try{await attachScreenshot(ticket.id,file);}catch(error){throw Error(T('Ticket सेव हो गया है; screenshot अभी नहीं जुड़ा। उसी file के साथ retry करें या ticket खोलें। ','Ticket saved; screenshot not attached yet. Retry the same file or open the ticket. ')+error.message);}
    return ticket;
  },{reload:'shell',close:true,success:'Support ticket सेव हो गया।',permission:'settings'}),'settings');
  A.on('ticket-open',async({id})=>{
    const ticket=S.tickets.find(x=>x.id===id);if(!ticket)throw Error('Ticket unavailable.');S.ticket=ticket;
    const scope=A.scope();A.modal({title:ticket.subject,subtitle:ticket.id,body:A.note('Ticket history load हो रही है…')});const sequence=A._modalSequence;
    const [history,messages,attachments]=await Promise.all([root.BiteOwnerSupport.readHistory(A.ctx.sb,id),query(A.ctx.sb.from('owner_support_messages').select('id,ticket_id,actor_id,action,message,created_at,result_status').eq('ticket_id',id).order('created_at'),scope),query(A.ctx.sb.from('owner_support_attachments').select('id,ticket_id,object_path,filename,mime_type,size_bytes,created_at').eq('ticket_id',id).order('created_at'),scope)]);S.ticketAttachments=attachments;await A.recoverRequest('support-attachment:'+id,async request=>attachments.some(x=>x.id===request));for(const action of ['reply','resolve','reopen'])await A.recoverRequest('ticket:'+id+':'+action,async request=>messages.some(x=>x.id===request));A.assertCurrent(scope);if(A._modalSequence!==sequence)return;
    const timeline=[{time:ticket.created_at,role:'Owner',text:ticket.message},...history.events.filter(x=>x.response).map(x=>({time:x.occurred_at,role:'Support',text:x.response})),...messages.map(x=>({time:x.created_at,role:'Owner · '+x.action,text:x.message}))].sort((x,y)=>x.time.localeCompare(y.time));
    A.modal({title:ticket.subject,subtitle:ticket.id+' · '+ticket.category,body:'<div class="spread">'+B(ticket.status,['Resolved','Closed'].includes(ticket.status)?'green':'orange')+'</div><div class="divider"></div><div class="timeline">'+timeline.map(x=>'<div class="timeline-item"><h3>'+E(x.role)+'</h3><p>'+E(x.text)+'</p><small>'+E(new Date(x.time).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}))+'</small></div>').join('')+'</div>'+(attachments.length?'<div class="divider"></div><div class="record-list">'+attachments.map(x=>'<div class="record"><div class="record-main"><strong>'+E(x.filename)+'</strong><div class="record-meta">'+Math.ceil(x.size_bytes/1024)+' KB · Private screenshot</div></div>'+btn('देखें','support-screenshot',{id:x.id},'secondary')+'</div>').join('')+'</div>':'')+(!['Closed','Resolved'].includes(ticket.status)?'<div class="divider"></div><form data-form="ticket-reply">'+F('Update जोड़ें','reply','',{type:'textarea',required:true,maxlength:2000})+F('Screenshot जोड़ें','attachment','',{type:'file',accept:'image/jpeg,image/png,image/webp',hint:'Optional · 2 MB तक private image'})+supportPrivacyNote()+screenshotReview()+footer('Update सेव करें')+'</form>':''),footer:btn(['Closed','Resolved'].includes(ticket.status)?'Reopen':'Resolve','ticket-resolve',{id},'primary')});
  },'settings');
  A.on('support-screenshot',async({id})=>{const attachment=S.ticketAttachments?.find(x=>x.id===id);if(!attachment)throw Error('Screenshot unavailable.');const scope=A.scope(),sequence=A._modalSequence,result=await A.ctx.sb.storage.from('bite-support-screenshots').createSignedUrl(attachment.object_path,120);A.assertCurrent(scope);if(A._modalSequence!==sequence)return;if(result.error||!result.data?.signedUrl)throw Error('Private screenshot अभी खुल नहीं रहा।');A.modal({title:attachment.filename,body:'<img src="'+E(result.data.signedUrl)+'" alt="Private support screenshot" style="display:block;max-width:100%;height:auto">',footer:btn('Ticket वापस खोलें','ticket-open',{id:attachment.ticket_id},'secondary')});},'settings');
  async function ticketCommand(action,message){
    const t=S.ticket;if(!t||!A.can('settings'))throw Error('Ticket unavailable.');
    return A.idempotent('ticket:'+t.id+':'+action,{action,message},id=>A.rpc('bite_owner_support_command',{p_ticket:t.id,p_action:action,p_message:message,p_expected:t.updated_at,p_request:id}));
  }
  A.form('ticket-reply',(v,form)=>A.mutate('ticket-reply',async()=>{const message=String(v.reply||'').trim();if(!message||message.length>2000)throw Error('Update 1–2000 characters में लिखें।');const ticket=S.ticket,scope=A.scope(),attachment=await attachScreenshot(ticket.id,reviewedSupportFile(v,form));if(attachment){const latest=await query(A.ctx.sb.from('owner_support_tickets').select('id,updated_at,status').eq('id',ticket.id).eq('owner_id',scope.userId).single(),scope);if(latest.status!==ticket.status)throw Error('Screenshot जुड़ गया है; ticket status बदल गया है। Ticket फिर खोलकर update review करें।');S.ticket={...ticket,updated_at:latest.updated_at};}return ticketCommand('reply',message);},{reload:'shell',close:true,success:'Owner update ticket timeline में सेव हुआ।',permission:'settings'}),'settings');
  A.on('ticket-resolve',({id})=>{const ticket=S.tickets.find(t=>t.id===id);if(!ticket)throw Error('Ticket unavailable.');S.ticket=ticket;const action=['Closed','Resolved'].includes(ticket.status)?'reopen':'resolve';A.modal({title:action==='resolve'?'Ticket resolve करें':'Ticket फिर खोलें',body:'<form data-form="ticket-state">'+F('कारण / update','message','',{type:'textarea',required:true,maxlength:2000})+'<input type="hidden" name="action" value="'+action+'">'+supportPrivacyNote()+A.note('यह status change आपके Owner account के नाम से timeline में दर्ज होगा।')+footer('Status सेव करें')+'</form>'});},'settings');
  A.form('ticket-state',v=>A.mutate('ticket-state',()=>ticketCommand(v.action,String(v.message||'').trim()),{reload:'shell',close:true,success:'Ticket status अपडेट हो गया।',permission:'settings'}),'settings');
  A.on('audit-export',()=>{if(!S.auditVerified||S.errors.audit)throw Error('Verified activity history पहले load करें।');A.download('bite-property-activity.csv',A.csv([['Time','Actor ID','Action','Entity','Request'],...S.audit.map(x=>[x.created_at,x.actor_id,x.action,x.entity_id,x.request_id])]));},'settings');
  A.on('backup-export',()=>A.go('reports'),'settings');
  A.render=function(){
    const saved=S.preferences?.preferences||{},reads=new Set(saved.notificationReads||[]),derived=A.notices().filter(n=>({order:saved.orderAlerts,guest:saved.guestAlerts,payment:saved.paymentAlerts,stock:saved.lowStock}[n.kind?.startsWith('guest')?'guest':n.kind])!==false),existing=A.s.inbox.filter(n=>n.kind==='subscription');
    A.s.inbox=(saved.notifications===false?[]:[...new Map([...existing,...derived].map(n=>[n.id,{...n,read:reads.has(n.id)}])).values()]);
    const r=A.routes[A.view]||A.routes.home,active=reference.activeNav(),unread=A.s.settings.notifications===false?0:A.s.inbox.filter(x=>!x.read).length;
    let body='';
    if(!A.allowed(A.view))body='<section class="locked"><div class="icon">'+A.icon('lock')+'</div><h2>इस screen की permission नहीं है</h2><p class="muted">आपके account का role और property access server से तय होता है।</p><div class="actions" style="justify-content:center">'+nav('Home खोलें','home',{},'primary')+'</div></section>';
    else if(!A.ready(r.module)&&!A._errors[r.module]){
      // These two pages contain only actions and may be shown while the
      // authenticated property preferences finish loading.
      if(A.view==='home'||A.view==='more')body=r.render(A.p);
      else body='<div class="pro-loading" role="status">'+E(T('जानकारी लोड हो रही है…','Loading your records…'))+'</div><div class="state-skeleton big"></div><div class="state-skeleton"></div>';
    }
    else if(A._errors[r.module])body=A.empty(T('जानकारी नहीं मिली','Unable to load records'),A._errors[r.module],btn('फिर कोशिश करें','pro-retry',{},'primary','refresh'));
    else try{body=r.render(A.p);}catch(error){A.issues.push(A.view+': '+error.message);body=A.empty('Screen load नहीं हुई',error.message,btn('फिर कोशिश करें','pro-retry',{},'primary','refresh'));}
    if(A._pageError&&!A._errors[r.module])body=A.note(A._pageError,'warning')+btn('Refresh','pro-retry',{},'secondary','refresh')+body;
    const navHTML=reference.mainNav().filter(([id])=>A.allowed(id)).map(([id,label,ic])=>'<button type="button" class="'+(active===id?'active':'')+'" data-act="navigate" data-args="'+E(JSON.stringify({id}))+'"'+(active===id?' aria-current="page"':'')+'>'+A.icon(ic)+'<span>'+label+'</span></button>').join('');
    const initials=String(A.s.ownerName||'Owner').split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
    D.getElementById('app').innerHTML='<header class="topbar"><div class="topbar-inner"><button type="button" class="brand" aria-label="BITE Home" data-act="navigate" data-args="{&quot;id&quot;:&quot;home&quot;}"><span class="wordmark">bite.</span><span class="brand-label">OWNER</span></button><button type="button" class="property-button" data-act="property-menu"><span><strong>'+E(A.s.property.name)+'</strong><small>'+E(reference.labelMode())+(A.s.property.city?' · '+E(A.s.property.city):'')+'</small></span>'+A.icon('down')+'</button><div class="top-actions"><button type="button" class="icon-btn search-header" aria-label="Search functions" data-act="global-search">'+A.icon('search')+'</button><button type="button" class="icon-btn" aria-label="Notifications" data-act="navigate" data-args="{&quot;id&quot;:&quot;notifications&quot;}">'+A.icon('bell')+(unread?'<span class="notification-count">'+unread+'</span>':'')+'</button><button type="button" class="icon-btn avatar-btn" aria-label="Account and property" data-act="property-menu"><span class="avatar">'+E(initials)+'</span></button></div></div><nav class="desktop-nav" aria-label="Main navigation">'+navHTML+'</nav></header><main id="main" class="workspace '+(r.wide?'wide':'')+'">'+(A.view!=='home'?'<div class="breadcrumb">'+btn(T('वापस','Back'),'back',{},'ghost','back')+'<span>'+E(reference.groupName?reference.groupName(r.section):reference.groups[r.section]||r.section||'Workspace')+'</span></div><div class="page-heading"><div><h1>'+E(reference.routeName?reference.routeName(A.view,r.title):r.title)+'</h1>'+(r.subtitle&&A.view!=='pos'&&A.s.uiLanguage!=='en'?'<p>'+E(r.subtitle)+'</p>':'')+'</div></div>':'')+body+'</main><nav class="mobile-nav" aria-label="Main navigation">'+navHTML+'</nav>';
    A.localizeDOM(D.getElementById('app'));
    D.documentElement.lang=A.s.uiLanguage;
    root.document.title=(reference.routeName?reference.routeName(A.view,r.title):r.title)+' · BITE Owner';if(A.busy)A.setPending(true);
  };
  return {load,readKey:settingsReadKey,readTtlMs:30000,leave(from,to){if(from==='data-tools'&&to!==from){pendingRoomImport=null;pendingPosImport=null;pendingUnpaidExpense=null;}if(from==='property-profile'&&to!==from){S.logoReader?.abort();S.logoReader=null;releaseCoverPreview();}},clear(){S.historyRequest=null;S.history=null;S.historyScope=null;S.receipt=null;pendingRoomImport=null;pendingPosImport=null;pendingUnpaidExpense=null;S.logoReader?.abort();S.logoReader=null;releaseCoverPreview();for(const key of ['presence','presenceClaim','presencePreview','restaurant','catalog','paid','preferences','pendingCheckout'])S[key]=null;for(const key of ['members','tickets','requests','zones','audit'])S[key]=[];S.loaded=false;S.membersVerified=false;S.auditVerified=false;}};
};
})(window);
