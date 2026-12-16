/* Hotel/property workspaces inside the existing Bite Owner app. No payment gateway. */
(function(root){
 'use strict';
 const C=root.BiteCapabilities;
 const titles={'hotel-register':'Check-in','reservations':'Reservations','rooms':'Rooms','guests':'Guest register','folios':'Guest Bills','housekeeping':'Housekeeping','business-modules':'Business Modules','room-service':'Room service','daily-book':'Daily Book','checkouts':'Checkouts','website-outlet-setup':'Restaurant outlet setup'};
 let ctx,properties=[],data=empty(),workspaceReady=false,selectedFolio=null,loadVersion=0,poll=null,setupStep=1,setupDraft=null,activeWrites=0,reportFrom='',reportTo='',hotelReportPeriod=null;
 let foodFolio=null,foodMenu=[],foodCart=new Map(),foodQuery='';
 let roomFilters={floor:'',type:''},reservationView='upcoming',reservationPeriod=null;
 let housekeepingDisplay={propertyId:null,enabled:false,loaded:false,saving:false,error:''},housekeepingRequest=0;
 function empty(){return {rooms:[],guests:[],stays:[],groups:[],folios:[],entries:[],audit:[],members:[],expenses:[]}}
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=n=>'₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2});
 const shortDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(String(s||''))?String(s).slice(8)+'/'+String(s).slice(5,7)+'/'+String(s).slice(2,4):String(s||'');
 const today=()=>root.BiteOwner.day();
 const datePlus=n=>{const d=new Date(today()+'T12:00:00+05:30');d.setDate(d.getDate()+n);return root.BiteOwner.day(d)};
 const prop=()=>ctx?.getAccess().property||null;
 const has=cap=>C.has(prop(),cap);
 const identity=()=>[ctx?.getUser()?.id,prop()?.id].join(':');
 const restaurantAccess=()=>!!ctx?.getAccess().restaurantId;
 const housekeepingVisible=()=>!!(prop()&&housekeepingDisplay.propertyId===prop().id&&housekeepingDisplay.loaded&&housekeepingDisplay.enabled);
 const propertyExpenseEntry=()=>!!prop()&&prop().business_type!=='restaurant'&&prop().permissions?.includes('expense_entry');
 const expenseOnly=()=>propertyExpenseEntry()&&!has('expenses');
 const stageAbcSetup=()=>ctx?.getAccess()?.stagingVerifiedOwner===true&&ctx.getAccess().role==='owner'&&prop()?.role==='owner'&&prop()?.id==='9dfa5c78-a4a4-4c7f-a57a-cd2e4d1eb1ca';
 const allowed=()=>{
  let routes=prop()?.role==='cashier'?['overview','pos',...(has('room_service')?['room-service']:[])]:C.routes(prop(),restaurantAccess())?.filter(id=>id!=='housekeeping'||housekeepingVisible());
  if(expenseOnly()&&!routes?.includes('expenses'))routes=[...(routes||[]),'expenses'];
  if(stageAbcSetup()&&!routes?.includes('website-outlet-setup'))routes=[...(routes||[]),'website-outlet-setup'];
  return routes;
 };
 const $=id=>document.getElementById(id);
 const btn=(action,label,id='',extra='')=>`<button type="button" class="btn secondary" data-hotel-action="${action}" data-id="${esc(id)}" ${extra}>${esc(label)}</button>`;
 const field=(name,label,type='text',value='',extra='')=>`<label class="bh-field"><span>${esc(label)}</span><input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
 const select=(name,label,options,extra='')=>`<label class="bh-field"><span>${esc(label)}</span><select name="${name}" ${extra}>${options}</select></label>`;
 const option=(value,label,selected=false)=>`<option value="${esc(value)}" ${selected?'selected':''}>${esc(label)}</option>`;
 const notice=()=>'<p class="bh-message" role="status" aria-live="polite"></p>';
 function hotelSubnav(title){
  if(prop()?.business_type!=='hybrid'||!has('hotel_rooms'))return '';
  const byTitle={'Check-in':'hotel-register','Hotel Register':'hotel-register','Rooms':'rooms','Reservations':'reservations','Guests':'guests','Guest register':'guests','Housekeeping':'housekeeping','Guest Bills':'folios','Guest Bill':'folios','Checkouts':'checkouts'};
  const page=byTitle[title];
  const routes=['rooms','hotel-register','reservations','guests','housekeeping','folios','checkouts'];
  if(!routes.includes(page))return '';
  const labels={rooms:'Room board','hotel-register':'Check-in',reservations:'Reservations',guests:'Register',housekeeping:'Housekeeping',folios:'Bills',checkouts:'Checkout'};
  const pages=new Set(allowed());
  return '<nav class="bh-hotel-tabs" aria-label="Hotel workspace sections">'+routes.filter(id=>pages.has(id)).map(id=>
   '<button type="button" data-hotel-action="route" data-id="'+id+'"'+(page===id?' aria-current="page"':'')+'>'+esc(labels[id])+'</button>'
  ).join('')+'</nav>';
 }
 const header=(title,detail,actions='')=>`<div class="bh-heading"><div><p class="bh-eyebrow">${esc(prop()?.name||'Bite Partner')}</p><h1>${esc(title)}</h1><p>${esc(detail)}</p></div><div class="bh-actions">${actions}</div></div>`+hotelSubnav(title);
 const stateCard=(text)=>`<div class="bh-empty">${esc(text)}</div>`;
 function renderHousekeepingPreference(){
  const settings=$('settings'),p=prop();
  if(!settings)return;
  let card=$('biteHousekeepingVisibilitySetting');
  if(!p||!has('hotel_rooms')||!p.can_configure){
   card?.remove();return;
  }
  if(!card){
   card=document.createElement('article');
   card.id='biteHousekeepingVisibilitySetting';
   card.className='card bh-housekeeping-setting';
   card.innerHTML='<div class="bh-housekeeping-setting-title"><h2>Housekeeping display</h2><p>Turn this off to make vacant rooms available immediately after checkout. Turn it on to track cleaning and room readiness.</p></div><label class="bh-housekeeping-option" for="biteShowHousekeeping"><input id="biteShowHousekeeping" type="checkbox" name="show_housekeeping"><span><strong>Show Housekeeping</strong><small>Use cleaning tasks, inspection and room-readiness controls.</small></span></label><p class="bh-housekeeping-setting-note" role="status" aria-live="polite"></p><button type="button" id="biteHousekeepingRetry" class="btn secondary" hidden>Retry loading setting</button>';
   settings.prepend(card);
  }
  const field=card.querySelector('#biteShowHousekeeping');
  field.checked=housekeepingDisplay.saving&&typeof housekeepingDisplay.pendingEnabled==='boolean'?housekeepingDisplay.pendingEnabled:housekeepingVisible();
  field.disabled=housekeepingDisplay.propertyId!==p.id||!housekeepingDisplay.loaded||housekeepingDisplay.saving;
  const retry=card.querySelector('#biteHousekeepingRetry');
  retry.hidden=!housekeepingDisplay.error||housekeepingDisplay.saving;
  const note=card.querySelector('.bh-housekeeping-setting-note');
  note.textContent=housekeepingDisplay.saving?'Saving for this property…':
   housekeepingDisplay.error?'Could not load or save this setting. Housekeeping remains hidden here until the connection works.':
   !housekeepingDisplay.loaded?'Loading the property setting…':
   housekeepingVisible()?'Housekeeping is visible for this property.':'Housekeeping is hidden. You can turn it on whenever needed.';
 }
 async function loadHousekeepingDisplay(propertyId){
  const request=++housekeepingRequest;
  housekeepingDisplay={propertyId,enabled:false,loaded:false,saving:false,error:''};
  renderHousekeepingPreference();
  let data,resultError;
  try{
   const result=await ctx.sb.from('bite_property_ui_preferences')
    .select('show_housekeeping').eq('property_id',propertyId).maybeSingle();
   data=result.data;resultError=result.error;
  }catch(e){resultError=e}
  if(request!==housekeepingRequest||prop()?.id!==propertyId)return;
  housekeepingDisplay.loaded=!resultError;
  housekeepingDisplay.enabled=!resultError&&data?.show_housekeeping===true;
  housekeepingDisplay.error=resultError?String(resultError.message||'Connection error'):'';
  applyShell();
  renderHome();
  root.dispatchEvent(new Event('bite:owner-summary'));
 }
 async function saveHousekeepingDisplay(enabled){
  const p=prop();
  if(!p?.can_configure||!has('hotel_rooms')||housekeepingDisplay.propertyId!==p.id||
     !housekeepingDisplay.loaded||housekeepingDisplay.saving)return;
  const propertyId=p.id,original=housekeepingDisplay.enabled;
  housekeepingDisplay.saving=true;housekeepingDisplay.pendingEnabled=enabled;housekeepingDisplay.error='';
  renderHousekeepingPreference();
  try{
   const result=await ctx.sb.from('bite_property_ui_preferences')
    .upsert({property_id:propertyId,show_housekeeping:enabled},{onConflict:'property_id'})
    .select('show_housekeeping').single();
   if(result.error)throw result.error;
   if(prop()?.id!==propertyId)return;
   housekeepingDisplay.enabled=result.data?.show_housekeeping===true;
  }catch(e){
   if(prop()?.id!==propertyId)return;
   housekeepingDisplay.enabled=original;
   housekeepingDisplay.error=String(e.message||'Save failed');
  }finally{
   if(prop()?.id===propertyId){
    housekeepingDisplay.saving=false;housekeepingDisplay.pendingEnabled=null;applyShell();
    renderHome();
    root.dispatchEvent(new Event('bite:owner-summary'));
   }
  }
 }
 function init(context){
  ctx=context;root.BiteOwnerSubscription?.init(context);root.BiteOwnerAccess?.init(context);root.BiteOwnerOperations?.init(context);root.BiteGuestDocuments?.init(context);root.BiteHotelAccounts?.init(context);root.BiteGuestRegister?.init(context);
  const content=document.querySelector('#mainApp .main>.content');if(!content)return;
  for(const [id,title] of Object.entries(titles)){
   if(!$(id)){const s=document.createElement('section');s.id=id;s.className='page bh-workspace';s.hidden=true;s.setAttribute('aria-label',title);content.append(s)}
  }
  const home=document.createElement('div');home.id='biteHotelHome';home.className='bh-workspace';home.hidden=true;$('overview')?.prepend(home);
  const nav=document.querySelector('#mainApp .nav');
  if(nav&&!$('biteHotelNav')){
   const g=document.createElement('div');g.id='biteHotelNav';g.className='nav-group';g.hidden=true;
   g.innerHTML='<div class="nav-label">HOTEL OPERATIONS</div>'+C.hotel.map(([id,label])=>`<button type="button" data-page="${id}"><span class="nav-icon" aria-hidden="true">${id==='rooms'?'▤':'▧'}</span><span class="nav-text">${esc(label)}</span></button>`).join('');
   nav.prepend(g);g.addEventListener('click',e=>{const b=e.target.closest('button[data-page]');if(b)void ctx.navigate(b.dataset.page)});
  }
  if(!$('bitePropertySelect')){
   const holder=document.createElement('label');holder.className='bh-property-switch';holder.hidden=true;holder.innerHTML='<span class="sr-only">Current property</span><select id="bitePropertySelect" aria-label="Current property"></select>';
   document.querySelector('#mainApp .main>.top')?.append(holder);
   $('bitePropertySelect').addEventListener('change',async e=>{const id=e.target.value;try{await ctx.switchProperty(id)}catch(err){e.target.value=prop()?.id||'';showError(err)}});
  }
  const settings=$('settings');if(settings){
   settings.addEventListener('change',e=>{if(e.target?.id==='biteShowHousekeeping')void saveHousekeepingDisplay(e.target.checked)});
   settings.addEventListener('click',e=>{if(e.target?.id==='biteHousekeepingRetry'&&prop()?.id)void loadHousekeepingDisplay(prop().id)});
  }
  if(settings&&!$('biteModulesShortcut')){
   const box=document.createElement('div');box.id='biteModulesShortcut';box.className='card bh-module-shortcut';
   box.innerHTML='<div><strong>Business modules</strong><p>Property type, rooms, restaurant modules and access.</p></div>'+btn('modules','Manage modules');settings.prepend(box);
  }
  const alert=document.createElement('button');alert.id='biteHotelOrderAlert';alert.type='button';alert.hidden=true;alert.className='bh-order-alert';alert.addEventListener('click',()=>void ctx.navigate('orders'));
  document.querySelector('#mainApp .main>.top')?.append(alert);
  content.addEventListener('click',handleClick);content.addEventListener('submit',handleSubmit);
  content.addEventListener('input',e=>{
   const search=e.target.closest('[data-hotel-search]');if(search)filterCards(search);
   const foodSearch=e.target.closest('[data-bh-food-search]');if(foodSearch){foodQuery=foodSearch.value.toLocaleLowerCase().trim();$('bhFoodPicker')?.querySelectorAll('[data-food-row]').forEach(row=>{row.hidden=!row.dataset.foodRow.includes(foodQuery)});}
   const form=e.target.closest('#bhCheckinForm');if(form){if(form.__haSteps)form.__haSteps.invalidate();else{form.dataset.reviewed='';form.querySelector('.bh-review')?.remove()}if(!pendingRegistration().length)$('hotel-register').querySelector('.ha-draft-choice')?.remove();persistDraft(form)}
  });
  content.addEventListener('change',e=>{
   const filter=e.target.closest?.('[data-room-filter]');
   if(!filter||!filter.closest('#rooms')||!has('hotel_rooms'))return;
   const key=filter.dataset.roomFilter;
   if(key!=='floor'&&key!=='type')return;
   roomFilters[key]=filter.value;
   applyRoomFilters($('rooms'));
  });
  root.addEventListener('online',()=>{if(has('hotel_rooms')){const form=document.querySelector('#hotel-register.active #bhCheckinForm');if(form)void refreshRegistration(form).catch(()=>{});else void reload().catch(showError)}});
  startPolling();
 }
 function startPolling(){if(!poll)poll=root.setInterval(()=>{if(document.visibilityState==='visible'&&!!prop()&&!document.querySelector('#website-outlet-setup.active')&&!root.BiteGuestDocuments?.busy()&&!root.BiteHotelAccounts?.busy()&&!root.BiteGuestRegister?.busy()&&!$('bhFoodPicker')&&!document.querySelector('.bh-workspace form:focus-within')&&!document.querySelector('#hotel-register.active #bhCheckinForm'))void reload().catch(()=>{});syncOrderBadge()},30000)}
 async function loadContext(){
  const {data:rows,error}=await ctx.sb.rpc('bite_owner_context');
  if(error){
   // Deploy compatibility: only an absent new RPC permits the legacy shell.
   if(['PGRST202','42883'].includes(error.code)){properties=[];return []}
   throw error;
  }
  properties=Array.isArray(rows)?rows:[];
  return properties;
 }
 function preferredProperty(userId){
  let saved;try{saved=localStorage.getItem('bite_property_v1:'+userId)}catch{}
  const selected=properties.find(p=>p.id===saved);
  // Reload can interrupt the caller after a successful switch. Clear only
  // when the fresh server context confirms the exact saved property.
  if(selected)try{const key='bite_new_property_request:'+userId;const pending=JSON.parse(localStorage.getItem(key)||'null');if(pending?.propertyId===selected.id)localStorage.removeItem(key)}catch{}
  return selected||properties[0]||null;
 }
 function setProperty(property){
  root.BiteOwnerSubscription?.clear();
  reservationPeriod=null;reservationView='upcoming';roomFilters={floor:'',type:''};
  root.BiteOwnerOperations?.clear();root.BiteGuestDocuments?.clear();root.BiteHotelAccounts?.clear();root.BiteGuestRegister?.clear();loadVersion++;data=empty();workspaceReady=false;selectedFolio=null;foodFolio=null;foodMenu=[];foodCart=new Map();setupDraft=null;setupStep=1;reportFrom='';reportTo='';hotelReportPeriod=null;
  if(property)try{localStorage.setItem('bite_property_v1:'+ctx.getUser().id,property.id)}catch{}
  startPolling();
  // Clear the old property immediately, before any new network response.
  for(const id of Object.keys(titles))if($(id))$(id).replaceChildren();
  applyShell();
 }
 // Staging-only setup flag is derived from the verified role RPC in loadAccessContext.
 function stagingPropertySetup(access){return access?.role==='owner'&&!access.property&&access.stagingPropertySetup===true}
 function routeList(access){return access.role==='owner'?(access.property?allowed():access.needsProperty?['overview','business-modules','settings']:stagingPropertySetup(access)?['overview','orders','pos','menu','tables','khata','cashbook','owner-settlements','expenses','purchases','inventory','hr','reports','settings','business-modules']:null):null}
 function applyShell(){
  const p=prop(),owner=ctx.getAccess().role==='owner';
  if(!owner||!p){++housekeepingRequest;housekeepingDisplay={propertyId:null,enabled:false,loaded:false,saving:false,error:''};$('biteHousekeepingVisibilitySetting')?.remove();delete document.body.dataset.businessType;delete document.body.dataset.universalOwner;delete document.body.dataset.restaurantAccess;if($('biteHotelHome'))$('biteHotelHome').hidden=true;
   if($('bitePropertySelect')){$('bitePropertySelect').replaceChildren();$('bitePropertySelect').closest('label').hidden=true}
   if($('biteModulesShortcut'))$('biteModulesShortcut').hidden=!stagingPropertySetup(ctx.getAccess());
   document.body.dataset.ownerOnboarding=String(owner&&ctx.getAccess().needsProperty===true);
   if(owner&&ctx.getAccess().needsProperty)document.querySelectorAll('#mainApp .nav button[data-page]').forEach(b=>{b.hidden=true;b.style.display='none'});
   return}
  if(housekeepingDisplay.propertyId!==p.id)void loadHousekeepingDisplay(p.id);
  document.body.dataset.businessType=p.business_type;document.body.dataset.universalOwner='true';
  delete document.body.dataset.ownerOnboarding;
  document.body.dataset.restaurantAccess=String(restaurantAccess());
  const pages=allowed();
  document.querySelectorAll('#mainApp .nav button[data-page]').forEach(b=>{const ok=pages.includes(b.dataset.page);b.hidden=!ok;b.style.display=ok?'flex':'none'});
  document.querySelectorAll('#mainApp .nav-group').forEach(g=>{const visible=[...g.querySelectorAll('button')].some(b=>!b.hidden);g.hidden=!visible;g.style.display=visible?'':'none'});
  if($('biteModulesShortcut'))$('biteModulesShortcut').hidden=!p.can_configure;
  const select=$('bitePropertySelect');if(select){select.innerHTML=properties.map(x=>option(x.id,x.name,x.id===p.id)).join('');select.closest('label').hidden=!properties.length}
  if($('ownerSidebarRestaurant'))$('ownerSidebarRestaurant').textContent=p.name;
  if($('accountRole'))$('accountRole').textContent=p.role.toUpperCase().replaceAll('_',' ');
  if($('biteHotelHome'))$('biteHotelHome').hidden=!has('hotel_rooms')&&restaurantAccess();
  renderHousekeepingPreference();
  if(p.role==='cashier')renderHome();
  // The restaurant home remains the canonical food workspace in hybrid mode.
  document.querySelectorAll('#overview [data-owner-dashboard]').forEach(e=>{if(p.business_type==='hotel'||p.role==='cashier')e.style.setProperty('display','none','important')});
  root.dispatchEvent(new Event('bite:capabilities'));
  syncOrderBadge();
 }
 function dashboardSnapshot(){
  const property=prop();
  if(!property)return null;
  const canHotel=has('hotel_rooms'),canOrders=has('online_food_orders')&&restaurantAccess();
  const snapshot={ready:!canHotel||workspaceReady,hotel:canHotel,restaurant:canOrders,
   occupied:null,available:null,arrivals:null,departures:null,cleaning:null,openFolios:null,newOrders:null};
  if(canHotel&&workspaceReady){
   const rooms=data.rooms.filter(r=>r.active);
   const active=data.stays.filter(s=>s.status==='in_house');
   const todayString=today();
   const occupiedRoomIds=new Set(active.map(s=>s.room_id));
   snapshot.occupied=rooms.filter(r=>r.occupied||occupiedRoomIds.has(r.id)).length;
   snapshot.available=rooms.filter(r=>roomState(r)==='ready').length;
   snapshot.cleaning=rooms.filter(r=>['dirty','cleaning'].includes(r.housekeeping)).length;
   snapshot.arrivals=data.stays.filter(s=>s.status==='reserved'&&s.arrival<=todayString).length;
   snapshot.departures=checkoutDue().length;
   snapshot.openFolios=data.folios.filter(f=>f.status==='open').length;
  }
  if(canOrders){
   const state=ctx?.getState()||{},orders=state.orders||[],rid=ctx.getAccess().restaurantId;
   const verified=root.BiteOwnerOrderBurst?.paidOrderIds;
   if(typeof verified==='function'){
    const paid=verified(state.financials||[],rid);
    snapshot.newOrders=orders.filter(o=>o.restaurant===rid&&!o.isDemo&&o.status==='Received'&&paid.has(o.id)&&/own platform|website|web/i.test(String(o.channel||''))&&!/^POS/i.test(String(o.channel||''))).length;
   }
  }
  return snapshot;
 }
 function syncOrderBadge(){
  const e=$('biteHotelOrderAlert');if(!e)return;
  const state=ctx?.getState()||{},orders=state.orders||[],rid=ctx.getAccess().restaurantId,paid=root.BiteOwnerOrderBurst?.paidOrderIds(state.financials||[],rid)||new Set();
  const count=orders.filter(o=>o.restaurant===rid&&!o.isDemo&&o.status==='Received'&&paid.has(o.id)&&/own platform|website|web/i.test(String(o.channel||''))&&!/^POS/i.test(String(o.channel||''))).length;
  e.hidden=!count||!has('online_food_orders');e.textContent=count+' new food order'+(count===1?'':'s');
 }
 async function reload(redraw=true){
  const p=prop();if(!p)return;
  const version=++loadVersion,pid=p.id;
  if(p.role!=='owner'){
   const latest=await ctx.sb.rpc('bite_owner_context');if(latest.error)throw latest.error;
   if(version!==loadVersion||prop()?.id!==pid)return;
   const fresh=(latest.data||[]).find(x=>x.id===pid);
   if(!fresh){data=empty();workspaceReady=false;root.BiteGuestDocuments?.clear();root.BiteCheckinFlow?.clear();root.BiteHotelAccounts?.clear();root.BiteGuestRegister?.clear();for(const id of Object.keys(titles))$(id)?.replaceChildren();throw Error('The owner has revoked this hotel access. Sign out to change account.');}
   if(p.capabilities?.includes('guest_register')&&!fresh.capabilities?.includes('guest_register')){root.BiteGuestDocuments?.clear();root.BiteCheckinFlow?.clear();root.BiteGuestRegister?.clear();}
   Object.assign(p,fresh);applyShell();
  }
  const {data:rows,error}=await ctx.sb.rpc('bite_hotel_workspace',{p_property:pid});
  if(version!==loadVersion||prop()?.id!==pid)return;
  if(error){if(error.code==='42501'){data=empty();workspaceReady=false;for(const id of Object.keys(titles))$(id)?.replaceChildren();root.BiteOwnerOperations?.clear();root.BiteGuestDocuments?.clear();root.BiteGuestRegister?.clear()}throw error;}
  data={...empty(),...rows};workspaceReady=true;renderHome();root.BiteOwnerAccess?.apply();
  if(typeof root.dispatchEvent==='function')root.dispatchEvent(new Event('bite:owner-summary'));
  const active=document.querySelector('#mainApp .page.active')?.id;
  if(redraw!==false&&active&&handles(active)&&!document.querySelector('#'+active+' form:focus-within')&&!document.querySelector('#hotel-register.active #bhCheckinForm'))renderPage(active);
  return true;
 }
 function handles(id){if(id==='business-modules'&&stagingPropertySetup(ctx?.getAccess()))return true;return (!!prop()||ctx?.getAccess().needsProperty)&&(!!titles[id]||(id==='expenses'&&expenseOnly())||(!restaurantAccess()&&['reports','settings','hr','expenses','overview'].includes(id)))}
 async function open(id){
  if(!routeList(ctx.getAccess())?.includes(id))throw Error('Is property/role ko is section ki permission nahi hai.');
  if(titles[id])$('pageTitle').textContent=titles[id];
  const target=$(id);if(target&&id!=='overview')target.innerHTML=header(titles[id]||id,'Loading current property…')+notice();
  try{
   if(id==='website-outlet-setup'){await renderStageOutletSetup();return}
   if(id!=='business-modules'&&prop())await reload();
   renderPage(id);
  }catch(e){if(target)target.innerHTML=header(titles[id]||id,'Data load nahi hua.')+stateCard(e.message)+btn('retry','Retry',id);throw e}
 }
 function reservationRows(stays,view,now){
  const match={
   upcoming:s=>s.status==='reserved'&&String(s.departure||'')>now,
   arrivals:s=>s.status==='reserved'&&String(s.arrival||'')<=now,
   cancelled:s=>s.status==='cancelled'||s.status==='no_show',
   all:()=>true
  }[view]||(()=>false);
  return [...(stays||[])].filter(match).sort((a,b)=>String(a.arrival||'').localeCompare(String(b.arrival||'')));
 }
 function reservationAvailability(rooms,stays,from,to,now,property={},type=''){
  const guard=root.BiteCheckinGuard;if(!guard?.validDate(from)||!guard.validDate(to)||from<now||to<=from)throw Error('Choose an arrival today or later and a checkout after arrival.');
  return (rooms||[]).filter(r=>r.active&&(!type||String(r.room_type||'Unspecified')===type)).map(r=>({room:r,reason:guard.roomAvailability(r,stays||[],from,to,'reserve','',now,property)}));
 }
 function renderReservationAvailability(target){
  const mount=target.querySelector('[data-h11-availability]');if(!mount||!reservationPeriod?.opened)return;
  try{
   const rows=reservationAvailability(data.rooms,data.stays,reservationPeriod.from,reservationPeriod.to,today(),prop(),reservationPeriod.type);
   mount.innerHTML='<section class="bh-panel bh-h11-results"><h2>Availability · '+esc(shortDate(reservationPeriod.from))+' – '+esc(shortDate(reservationPeriod.to))+'</h2><p>'+rows.filter(x=>!x.reason).length+' of '+rows.length+' rooms available for reservation. Availability is checked again on confirmation.</p>'+rows.map(({room,reason})=>'<article class="bh-record"><div><strong>Room '+esc(room.number)+' · '+esc(room.room_type||'Room')+'</strong><p>'+esc(reason||'Available for these dates')+'</p></div><span class="bh-chip '+(reason?'reserved':'ready')+'">'+(reason?'Unavailable':'Available')+'</span></article>').join('')+(!rows.length?stateCard('No rooms match that type.'):'' )+'</section>';
  }catch(e){mount.textContent=e.message||String(e)}
 }
 function roomState(room){
  if(!room.active)return 'inactive';
  if(room.occupied||data.stays.some(s=>s.room_id===room.id&&s.status==='in_house'))return 'occupied';
  if(room.housekeeping==='blocked'||housekeepingVisible()&&room.housekeeping!=='ready')return room.housekeeping;
  if(data.stays.some(s=>s.room_id===room.id&&s.status==='reserved'&&s.arrival<=today()&&s.departure>today()))return 'reserved';
  return 'ready';
 }

 // PDF H04–H05: one read-only room detail from the canonical property workspace.
 // Room actions reuse the existing stay, guest bill and check-in workflows.
 function roomDetailMarkup(room){
  if(!workspaceReady||!room||!data.rooms.some(r=>r.id===room.id)||!has('hotel_rooms'))
   throw Error('Room information is unavailable. Refresh the Rooms board.');
  const state=roomState(room),hk=housekeepingVisible(),now=today();
  const label={occupied:'Occupied',ready:'Available today',reserved:'Reserved',dirty:'Needs cleaning',cleaning:'Cleaning',blocked:'Blocked',inactive:'Inactive'}[state]||state;
  const inHouse=data.stays.find(s=>s.room_id===room.id&&s.status==='in_house');
  const nextBooking=[...data.stays].filter(s=>s.room_id===room.id&&s.status==='reserved'&&s.departure>now)
   .sort((a,b)=>String(a.arrival).localeCompare(String(b.arrival)))[0];
  const stay=inHouse||nextBooking||null;
  const guest=data.guests.find(g=>g.id===stay?.guest_id);
  const folio=data.folios.find(f=>f.stay_id===stay?.id);
  const group=data.groups.find(g=>g.id===stay?.group_id);
  const groupRooms=group?data.stays.filter(s=>s.group_id===group.id&&['in_house','reserved'].includes(s.status))
   .map(s=>data.rooms.find(r=>r.id===s.room_id)?.number).filter(Boolean):[];
  const canEdit=['owner','manager'].includes(prop().role);
  const canCharge=!!(inHouse&&folio?.status==='open'&&['owner','manager','receptionist'].includes(prop().role)&&has('folios'));
  const canFood=canCharge&&has('charge_to_room')&&restaurantAccess()&&['owner','manager'].includes(prop().role);
  const rawBalance=folio?.totals?.balance;
  const validBalance=typeof rawBalance==='number'?Number.isFinite(rawBalance):
   typeof rawBalance==='string'&&rawBalance.trim()!==''&&Number.isFinite(Number(rawBalance));
  const balance=validBalance?Number(rawBalance):NaN,verified=!!folio?.totals&&validBalance;
  const due=verified?(balance>0?'Due':balance<0?'Credit to review':'No balance due'):'Balance unavailable';
  const dates=stay?esc(shortDate(stay.arrival))+' – '+esc(shortDate(stay.departure)):'';
  const note=String(room.status_note||'').trim(),showNote=note&&(hk||!/clean|housekeep|dnd|do not disturb/i.test(note));
  return '<section class="bh-room-detail" aria-label="Room '+esc(room.number)+' detail">'+
   '<div class="bh-room-detail-hero"><div><span class="bh-room-eyebrow">ROOM DETAIL · '+esc(label)+'</span><h2>Room '+esc(room.number)+'</h2><p>'+esc(room.room_type)+(room.floor?' · Floor '+esc(room.floor):'')+'</p></div><span class="bh-chip '+esc(state)+'">'+esc(label)+'</span></div>'+
   (showNote?'<p class="bh-room-detail-note">'+esc(note)+'</p>':'')+
   (stay?'<div class="bh-room-detail-stay"><div><small>'+esc(inHouse?'CURRENT STAY':'UPCOMING RESERVATION')+'</small><strong>'+esc(guest?.full_name||'Guest details unavailable')+'</strong><span>'+dates+'</span></div>'+
    (group?'<div><small>FAMILY / GROUP</small><strong>'+esc(group.name)+'</strong><span>Linked rooms: '+esc(groupRooms.join(', ')||'Unavailable')+'</span></div>':'')+
    (folio&&has('folios')?'<div><small>GUEST BILL</small><strong>'+(verified?money(Math.abs(balance)):'—')+'</strong><span>'+esc(due)+' · '+esc(folio.status||'Status unavailable')+'</span></div>':'')+'</div>':
    '<p class="bh-room-detail-empty">'+esc(state==='ready'?'No active stay in this room. Confirm the dates and availability before check-in.':state==='occupied'?'Room is occupied, but its linked stay is not available. Refresh before making changes.':'No current stay is linked to this room.')+'</p>')+
   (nextBooking&&inHouse?'<p class="bh-note">Next reservation: '+esc(shortDate(nextBooking.arrival))+' – '+esc(shortDate(nextBooking.departure))+'. Check date availability before extending the current stay.</p>':'')+
   '<div class="bh-room-detail-actions">'+
   (state==='ready'&&has('guest_register')?btn('room-detail-checkin','＋ New check-in',room.id):'')+
   (folio&&has('folios')?btn('folio','Open guest bill',folio.id):'')+
   (canFood?btn('room-detail-food','＋ Add food',folio.id):'')+
   (canCharge?btn('room-detail-extra','＋ Hotel extra',folio.id):'')+
   (inHouse?btn('stay-options','Manage stay',inHouse.id):'')+
   (inHouse&&folio&&has('folios')?btn('folio','Review checkout',folio.id):'')+
   (nextBooking?btn('route','Reservations','reservations'):'')+
   (hk&&room.active&&['owner','manager','receptionist'].includes(prop().role)?btn('room-status','Update room readiness',room.id):'')+
   (canEdit?btn('edit-room','Edit room setup',room.id):'')+
   btn('close-editor','Close')+'</div>'+
   '<p class="bh-note">Room status is current, not a guarantee of availability for future dates. Saved guest bills and payment history remain attached to their original stays.</p></section>';
 }

 function renderHome(){
  const home=$('biteHotelHome');if(!home)return;
  if(prop()?.role==='cashier'){home.hidden=false;home.innerHTML=header('Cashier billing','Create a food bill or charge an occupied room.',btn('route','New POS bill','pos'));return}
  if(!has('hotel_rooms')){home.hidden=restaurantAccess();if(!restaurantAccess())home.innerHTML=header('Restaurant setup','Your restaurant needs approval and an outlet assignment before orders or billing can start.')+'<article class="bh-panel"><h2>'+esc(prop()?.name||'Your business')+'</h2><p>Review your business details, then contact Bite to connect the approved restaurant account.</p><div class="bh-actions">'+(prop()?.can_configure?btn('modules','Review business modules'):'')+'<a class="btn secondary" href="contact.html" target="_blank" rel="noopener">Contact Bite</a></div></article>';return}
  home.hidden=false;
  const active=data.stays.filter(s=>s.status==='in_house'),rooms=data.rooms.filter(r=>r.active),dirty=rooms.filter(r=>['dirty','cleaning'].includes(r.housekeeping)),due=active.filter(s=>s.departure<=today()),arrivals=data.stays.filter(s=>s.status==='reserved'&&s.arrival<=today());
  const balance=data.folios.reduce((n,f)=>n+Number(f.totals?.balance||0),0);
  home.innerHTML=header('Aaj ka front desk','Arrivals, ready rooms aur guest balances — ek jagah.',has('guest_register')?btn('register','＋ New check-in'):'')+
   '<div class="bh-metrics">'+[['Occupied',active.length+' / '+rooms.length],['Ready',rooms.filter(r=>roomState(r)==='ready').length],...(housekeepingVisible()?[['Needs cleaning',dirty.length]]:[]),['Folio balance',money(balance)]].map(([k,v])=>`<div class="bh-metric"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('')+'</div>'+
   '<div class="bh-home-grid"><article class="bh-panel"><h2>Arrivals & checkouts</h2>'+ (arrivals.length||due.length?[...due.map(s=>stayCard(s,'Checkout due')),...arrivals.map(s=>stayCard(s,'Arrival'))].join(''):stateCard('No arrivals or checkouts due.'))+'</article>'+(housekeepingVisible()?'<article class="bh-panel"><h2>Room readiness</h2>'+rooms.slice(0,8).map(r=>`<div class="bh-room-line"><strong>${esc(r.number)}</strong><span>${esc(r.room_type)}</span><span class="bh-chip ${roomState(r)}">${esc(roomState(r))}</span></div>`).join('')+(!rooms.length?stateCard('Add your rooms to start. No sample rooms have been created.'):'')+btn('route','View rooms','rooms')+'</article>':'')+'</div>'+
   (prop().tax_profile?.gstin&&!prop().tax_profile?.reviewed?'<p class="bh-note">Tax setup needs review. Draft statements do not certify GST compliance. Configure rates in Business Modules.</p>':'');
 }
 function checkoutDue(){
  if(!has('folios')||!has('reservations'))return [];
  return data.stays.filter(s=>s.status==='in_house'&&s.departure<=today())
   .sort((a,b)=>String(a.expected_checkout_at||a.departure).localeCompare(String(b.expected_checkout_at||b.departure)));
 }
 function renderCheckouts(){
  const due=checkoutDue(),target=$('checkouts');if(!target)return;
  target.innerHTML=header('Checkouts','Today and overdue departures · open a guest bill to review food, room rent and payments.')+
   '<div class="bh-metrics"><div class="bh-metric"><span>Checkout due</span><strong>'+due.length+'</strong></div></div>'+notice()+
   searchBox('Search guest or room')+due.map(s=>stayCard(s,s.departure<today()?'Overdue checkout':'Checkout today')).join('')+
   (!due.length?stateCard('No guest checkout is due today.'):'');
 }
 // Current saved reservation acknowledgement: read only, no new ledger entry.
 function reservationReceipt(workspace,property,stayId,allowUnpaid=false){
  const fail=()=>{throw Error('Booking receipt unavailable. Review reservation and Guest Bills first.')};
  if(!property?.id||!property.name||!['owner','manager'].includes(property.role)||!workspace)fail();
  const {stays=[],rooms=[],guests=[],groups=[],folios=[],entries=[]}=workspace;
  const scoped=x=>x&&x.property_id===property.id;
  const lead=stays.find(s=>s.id===stayId&&scoped(s));
  if(!lead||lead.status!=='reserved')fail();
  const group=lead.group_id?groups.find(g=>g.id===lead.group_id&&scoped(g)):null;
  if(lead.group_id&&!group)fail();
  const units=group?stays.filter(s=>s.group_id===group.id):[lead];
  if(!units.length||units.some(s=>!scoped(s)||s.status!=='reserved'))fail();
  const guest=guests.find(g=>g.id===(group?.payer_guest_id||lead.guest_id)&&scoped(g));
  if(!guest?.full_name)fail();
  const decimal=(v,scale)=>{
   if(typeof v!=='number'&&typeof v!=='string')fail();
   const m=/^(\d+)(?:\.(\d+))?$/.exec(String(v));
   if(!m||(m[2]||'').length>scale)fail();
   return BigInt(m[1]+(m[2]||'').padEnd(scale,'0'));
  };
  const day=v=>{
   if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))fail();
   const t=Date.parse(v+'T00:00:00Z');
   if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==v)fail();
   return t;
  };
  const amount=n=>{if(n>BigInt(Number.MAX_SAFE_INTEGER)||n<0n)fail();return Number(n)/100;};
  let quote=0n,advance=0n,pending=0n;
  const folioIds=new Set(),roomIds=new Set(),lines=[];
  for(const unit of units){
   const room=rooms.find(r=>r.id===unit.room_id&&scoped(r));
   const matches=folios.filter(f=>f.stay_id===unit.id&&scoped(f));
   if(!room||room.number==null||roomIds.has(room.id)||matches.length!==1||matches[0].status!=='open'||folioIds.has(matches[0].id))fail();
   const f=matches[0];roomIds.add(room.id);folioIds.add(f.id);
   const nights=(day(unit.departure)-day(unit.arrival))/86400000;
   if(!Number.isInteger(nights)||nights<1||nights>365)fail();
   const base=decimal(unit.nightly_rate,2)*BigInt(nights),rate=decimal(unit.room_tax_rate,3);
   if(rate>100000n)fail();
   const charge=base+(base*rate+50000n)/100000n;
   let received=0n,unverified=0n;
   const recorded=entries.filter(e=>e.folio_id===f.id),ids=new Set();
   for(const entry of recorded){
    if(!scoped(entry)||!entry.id||ids.has(entry.id))fail();ids.add(entry.id);
    if(entry.status==='void')continue;
    // Do not reinterpret refunds, applied security or folio adjustments.
    if(['refund','payment','deposit_apply','charge','discount','reversal'].includes(entry.kind))fail();
    if(entry.kind!=='advance')continue;
    if(entry.status!=='confirmed'&&entry.status!=='pending')fail();
    const value=decimal(entry.amount,2);
    if(entry.status==='confirmed')received+=value;else unverified+=value;
   }
   if(received+unverified>charge||!f.totals||decimal(f.totals.paid,2)!==received||decimal(f.totals.charges,2)!==0n)fail();
   quote+=charge;advance+=received;pending+=unverified;
   const totalPending=f.totals.pending==null?null:decimal(f.totals.pending,2);
   lines.push({stayId:unit.id,folioId:f.id,room:String(room.number),arrival:unit.arrival,departure:unit.departure,nights,amount:amount(charge),remaining:totalPending===null||totalPending<unverified?null:amount(charge>received+totalPending?charge-received-totalPending:0n)});
  }
  if((!allowUnpaid&&advance<=0n)||advance>quote)throw Error('No confirmed booking advance is available for this receipt. Verify the payment in Guest Bills.');
  return {property:property.name,guest:guest.full_name,group:!!group,rooms:lines.sort((a,b)=>a.room.localeCompare(b.room,'en',{numeric:true})),total:amount(quote),advance:amount(advance),pending:amount(pending),balance:amount(quote-advance)};
 }
 function reservationReceiptMarkup(r){
  return '<section class="bh-form"><h2>Booking advance receipt</h2><p><strong>'+esc(r.property)+'</strong></p><p>Received from: '+esc(r.guest)+'</p>'+
   r.rooms.map(x=>'<div class="bh-room-line"><span>Room '+esc(x.room)+' · '+esc(x.arrival)+' → '+esc(x.departure)+' · '+x.nights+' night(s)</span><strong>'+money(x.amount)+'</strong></div>').join('')+
   '<div class="bh-room-line"><span>Total accommodation quote</span><strong>'+money(r.total)+'</strong></div><div class="bh-room-line"><span>Confirmed advance received</span><strong>'+money(r.advance)+'</strong></div><div class="bh-room-line"><span>Balance payable</span><strong>'+money(r.balance)+'</strong></div>'+
   (r.pending?'<p>Pending verification: '+money(r.pending)+' (not included in received amount).</p>':'')+
   '<p>Current booking advance acknowledgement. Not a tax invoice. No new payment recorded.</p></section>';
 }
 function showReservationReceipt(r){
  const scope=identity();
  const text=[r.property,'BOOKING ADVANCE RECEIPT','Guest: '+r.guest,...r.rooms.map(x=>'Room '+x.room+' | '+x.arrival+' to '+x.departure+' | '+x.nights+' night(s)'), 'Total accommodation quote: '+money(r.total),'Confirmed advance received: '+money(r.advance),'Balance payable: '+money(r.balance),...(r.pending?['Pending verification: '+money(r.pending)+' (not received)']:[]),'Current booking acknowledgement - not a tax invoice.'].join('\n');
  editor(reservationReceiptMarkup(r)+'<div class="bh-actions"><button type="button" class="btn" data-booking-print>Print / Save PDF</button><button type="button" class="btn secondary" data-booking-copy>Copy for WhatsApp</button>'+btn('close-editor','Close')+'</div>'+notice());
  const box=$('bhActionEditor'),current=()=>box?.isConnected&&identity()===scope&&has('folios')&&['owner','manager'].includes(prop()?.role);
  box.querySelector('[data-booking-print]').addEventListener('click',()=>{
   if(!current())return;
   const win=root.open('','_blank');if(!win){box.querySelector('.bh-message').textContent='Allow popups to print the receipt.';return;}
   win.opener=null;
   win.document.write('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Booking advance receipt</title><style>body{font:15px/1.6 system-ui;color:#20232d;max-width:640px;margin:30px auto;padding:20px}h2{border-bottom:2px solid #e9563b;padding-bottom:12px}.bh-room-line{display:flex;justify-content:space-between;gap:20px;padding:12px 0;border-bottom:1px solid #ddd}button{padding:10px}@media print{button{display:none}}</style></head><body>'+reservationReceiptMarkup(r)+'<button onclick="window.print()">Print / Save PDF</button></body></html>');win.document.close();
  });
  box.querySelector('[data-booking-copy]').addEventListener('click',async()=>{
   if(!current())return;
   try{await navigator.clipboard.writeText(text);if(current())box.querySelector('.bh-message').textContent='Copied. Share only with the booking guest.';}
   catch{if(current()){const area=document.createElement('textarea');area.readOnly=true;area.value=text;box.append(area);area.select();box.querySelector('.bh-message').textContent='Select and copy the booking summary.';}}
  });
 }
 // Draft only: the operator reviews the destination and sends in WhatsApp.
 function bookingWelcome(workspace,property,stayId){
  const fail=()=>{throw Error('Welcome message unavailable. Open a current reservation with its lead guest.')};
  if(!property?.id||!property.name||!['owner','manager'].includes(property.role)||!workspace)fail();
  const scoped=x=>x&&x.property_id===property.id;
  const {stays=[],rooms=[],guests=[],groups=[]}=workspace;
  const lead=stays.find(s=>s.id===stayId&&scoped(s)&&s.status==='reserved');
  if(!lead)fail();
  const group=lead.group_id?groups.find(g=>g.id===lead.group_id&&scoped(g)):null;
  if(lead.group_id&&!group)fail();
  const units=group?stays.filter(s=>s.group_id===group.id):[lead];
  if(!units.length||units.some(s=>!scoped(s)||s.status!=='reserved'||s.arrival!==lead.arrival||s.departure!==lead.departure))fail();
  const guest=guests.find(g=>g.id===(group?.payer_guest_id||lead.guest_id)&&scoped(g));
  if(!guest?.full_name)fail();
  const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
  if(!validDate(lead.arrival)||!validDate(lead.departure)||lead.departure<=lead.arrival)fail();
  const numbers=units.map(s=>rooms.find(r=>r.id===s.room_id&&scoped(r))?.number);
  if(numbers.some(n=>n==null)||new Set(numbers).size!==numbers.length)fail();
  const raw=String(guest.phone||'').trim().replace(/[\s()-]/g,'');
  const phone=/^\+[1-9]\d{7,14}$/.test(raw)?raw.slice(1):/^[6-9]\d{9}$/.test(raw)&&/^(india|indian|bharat|भारत)$/i.test(String(guest.country||'').trim())?'91'+raw:/^91[6-9]\d{9}$/.test(raw)?raw:'';
  const address=String(property.address||'').trim();
  const maharaniPalace=property.name.trim().toLowerCase()==='hotel maharani palace'&&
   address.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()==='opposite old collectry rajsamand';
  const map=maharaniPalace?
   'https://www.google.com/maps/place/FabHotel+Maharani+Palace/@25.0626914,73.8771579,17z/data=!4m9!3m8!1s0x39686b6531e4bb27:0xf5631280ab332ebb!5m2!4m1!1i2!8m2!3d25.0626914!4d73.8771579!16s%2Fg%2F11f4wsxkm_':
   address?'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(property.name+', '+address):'';
  const fmt=v=>new Intl.DateTimeFormat('en-GB',{dateStyle:'long',timeZone:'UTC'}).format(new Date(v+'T00:00:00Z'));
  const base=['Welcome to '+property.name+'!','','Dear '+guest.full_name+',','We look forward to hosting you.','Check-in: '+fmt(lead.arrival),'Check-out: '+fmt(lead.departure),'Rooms: '+numbers.map(String).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).join(', '),...(address?['Address: '+address]:[]),'Please carry valid government-issued photo identification for registration upon arrival.','','Warm regards,','Team '+property.name].join('\n');
  return {phone,map,base};
 }
 function bookingMapsUrl(location){
  let url;try{url=new URL(String(location).trim())}catch{throw Error('Enter the verified hotel Google Maps link.')}
  const h=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||url.port||!((['www.google.com','google.com','maps.google.com'].includes(h)&&/^\/maps(?:\/|$)/.test(url.pathname))||(h==='maps.app.goo.gl'&&url.pathname.length>1)))throw Error('Use an HTTPS Google Maps location link.');
  if(url.href.length>2048)throw Error('Use a shorter hotel Maps link.');
  return url.href;
 }
 function bookingWelcomeText(draft,location){
  return draft.base+'\n\nHotel location: '+bookingMapsUrl(location);
 }
 // Manual external launch is not evidence that WhatsApp opened or delivered.
 function requestBookingWhatsApp(draft,location,consent,openWindow){
  if(consent!==true)throw Error('Guest contact permission is required.');
  if(!draft||typeof draft.phone!=='string'||!/^[1-9]\d{7,14}$/.test(draft.phone))throw Error('Guest WhatsApp number unavailable.');
  const message=bookingWelcomeText(draft,location);
  try{
   openWindow('https://wa.me/'+draft.phone+'?text='+encodeURIComponent(message),'_blank','noopener,noreferrer');
   return 'requested_not_confirmed';
  }catch{return 'manual_copy';}
 }
 function bookingMapStorageKey(userId,propertyId){
  if(!userId||!propertyId)return '';
  return 'bite_booking_map:'+encodeURIComponent(userId)+':'+encodeURIComponent(propertyId);
 }
 function readSavedBookingMap(userId,propertyId){
  const key=bookingMapStorageKey(userId,propertyId);
  if(!key)return '';
  try{const value=root.localStorage.getItem(key);return value?bookingMapsUrl(value):'';}catch{return '';}
 }
 function saveBookingMap(userId,propertyId,location){
  const key=bookingMapStorageKey(userId,propertyId);
  if(!key)throw Error('Owner session unavailable.');
  const url=location?bookingMapsUrl(location):'';
  if(url)root.localStorage.setItem(key,url);else root.localStorage.removeItem(key);
  return url;
 }
 function showBookingWelcome(draft,stayId){
  const scope=identity();
  editor('<section class="bh-form"><h2>Welcome message</h2><p>Review the hotel location and guest number before opening WhatsApp. No message is sent automatically.</p><label class="bh-field"><span>Verified hotel Maps link</span><input type="url" data-welcome-map value="'+esc(draft.map)+'" placeholder="Paste the hotel Google Maps link"></label><p class="bh-note">The suggested search link may not identify the exact hotel. Open it and verify or replace it with the correct pin.</p><div class="bh-actions"><button type="button" class="btn secondary" data-welcome-location>Open location</button></div><label class="bh-check"><input type="checkbox" data-welcome-confirm> I verified the hotel location and have permission to contact this guest.</label><label class="bh-field"><span>Message preview</span><textarea rows="12" readonly data-welcome-text></textarea></label><p>Guest WhatsApp number: '+esc(draft.phone?'+'+draft.phone:'Not verified — update guest contact or copy manually')+'</p><div class="bh-actions"><button type="button" class="btn secondary" data-welcome-copy disabled>Copy message</button><button type="button" class="btn" data-welcome-send disabled>Open WhatsApp</button>'+btn('close-editor','Close')+'</div>'+notice()+'</section>');
  const box=$('bhActionEditor'),field=box.querySelector('[data-welcome-map]'),check=box.querySelector('[data-welcome-confirm]'),preview=box.querySelector('[data-welcome-text]'),copy=box.querySelector('[data-welcome-copy]'),send=box.querySelector('[data-welcome-send]'),msg=box.querySelector('.bh-message');
  const current=()=>{
   if(!workspaceReady||!box.isConnected||$('bhActionEditor')!==box||!$('reservations')?.classList.contains('active')||identity()!==scope||!has('reservations')||!['owner','manager'].includes(prop()?.role))return false;
   try{const latest=bookingWelcome(data,prop(),stayId);return latest.phone===draft.phone&&latest.base===draft.base&&latest.map===draft.map;}catch{return false;}
  };
  function requireCurrent(){
   if(current())return true;
   check.checked=false;preview.value='';copy.disabled=send.disabled=true;
   msg.textContent='Booking or access changed. Reopen the reservation before sharing.';
   return false;
  }
  function refresh(){if(!requireCurrent())return;let value='';try{value=bookingWelcomeText(draft,field.value)}catch{}preview.value=value||draft.base;copy.disabled=!value||!check.checked;send.disabled=copy.disabled||!draft.phone;}
  field.addEventListener('input',()=>{check.checked=false;refresh()});check.addEventListener('change',refresh);refresh();
  box.querySelector('[data-welcome-location]').addEventListener('click',()=>{if(!requireCurrent())return;try{bookingWelcomeText(draft,field.value);root.open(new URL(field.value).href,'_blank','noopener,noreferrer')}catch(e){msg.textContent=e.message}});
  copy.addEventListener('click',async()=>{if(!requireCurrent()||!check.checked)return;try{await navigator.clipboard.writeText(bookingWelcomeText(draft,field.value));if(requireCurrent())msg.textContent='Copied. Send only to the confirmed booking guest.'}catch(e){if(requireCurrent()){preview.select();msg.textContent='Select and copy the message manually.'}}});
  send.addEventListener('click',()=>{if(!requireCurrent()||!check.checked||!draft.phone)return;try{const outcome=requestBookingWhatsApp(draft,field.value,check.checked,(...args)=>root.open(...args));if(outcome==='manual_copy'){preview.select();msg.textContent='WhatsApp could not be opened. Copy the message manually; no delivery is confirmed.';}else msg.textContent='WhatsApp opened or requested. Check the recipient and tap Send there.';}catch(e){msg.textContent=e.message}});
 }
 // Only open copies belonging to the guest on this saved reservation.
 function reservationDocumentGuest(workspace,property,stayId){
  if(!property?.id||!workspace||!['owner','manager','receptionist'].includes(property.role))return null;
  const stay=workspace.stays?.find(s=>s.id===stayId&&s.property_id===property.id&&s.status==='reserved');
  if(!stay)return null;
  return workspace.guests?.find(g=>g.id===stay.guest_id&&g.property_id===property.id)?.id||null;
 }
 function canOpenReservationDocuments(stayId){
  return workspaceReady&&has('reservations')&&has('guest_register')&&root.BiteOwnerAccess?.can('guest_entry')!==false&&!!root.BiteGuestDocuments?.open&&!!reservationDocumentGuest(data,prop(),stayId);
 }
 // Exact accommodation rent allocation, before applicable tax.
 function packageRoomRates(raw,arrival,departure,roomIds){
  const valid=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
  if(!valid(arrival)||!valid(departure))throw Error('Choose valid booking dates.');
  const nights=(Date.parse(departure)-Date.parse(arrival))/86400000;
  if(!Number.isInteger(nights)||nights<1||nights>365||!Array.isArray(roomIds)||!roomIds.length||roomIds.length>50||new Set(roomIds).size!==roomIds.length)throw Error('Choose valid dates and distinct rooms.');
  const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(raw).trim());
  if(!m||m[1].length>12)throw Error('Enter a valid package rent with up to two decimals.');
  const cents=BigInt(m[1]+(m[2]||'').padEnd(2,'0'));
  if(cents%BigInt(nights)!==0n)throw Error('This amount cannot be split into exact nightly rates. Enter individual nightly rates; the total will not be rounded silently.');
  const perNight=cents/BigInt(nights),count=BigInt(roomIds.length),base=perNight/count,remainder=perNight%count;
  if(base+(remainder?1n:0n)>999999999999n)throw Error('Package nightly rent exceeds the allowed limit.');
  return roomIds.map((id,index)=>({room_id:id,nightly_rate:Number(base+(BigInt(index)<remainder?1n:0n))/100}));
 }
 // Find an exactly representable inclusive package using only authoritative, read-only quotes.
 // No tax slab is assumed, no amount is rounded or booked without a matching server total.
 async function inclusivePackageQuote(raw,arrival,departure,roomIds,quoteRates){
  const cents=value=>{
   const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value).trim());
   if(!m||m[1].length>12)throw Error('Invalid package or server amount.');
   const n=Number(BigInt(m[1]+(m[2]||'').padEnd(2,'0')));
   if(!Number.isSafeInteger(n))throw Error('Amount exceeds safe calculation range.');
   return n;
  };
  const target=cents(raw);
  packageRoomRates('0',arrival,departure,roomIds);
  if(typeof quoteRates!=='function')throw Error('Server quote is unavailable.');
  const nights=(Date.parse(departure)-Date.parse(arrival))/86400000;
  const max=Math.min(Math.floor(target/nights),999999999999*roomIds.length);
  let lo=0,hi=max,probe=max;
  const seen=new Set();
  for(let attempt=0;attempt<12&&lo<=hi;attempt++){
   if(seen.has(probe))break;
   seen.add(probe);
   const rent=(BigInt(probe)*BigInt(nights)).toString().padStart(3,'0');
   const rates=packageRoomRates(rent.slice(0,-2)+'.'+rent.slice(-2),arrival,departure,roomIds);
   const quote=await quoteRates(rates);
   if(!quote||typeof quote.hash!=='string'||!quote.hash)throw Error('Verified booking quote unavailable.');
   const total=cents(quote.total);
   if(total===target)return {rates,quote};
   if(total<target)lo=probe+1;else hi=probe-1;
   if(lo>hi)break;
   const guess=total>0?Number(BigInt(probe)*BigInt(target)/BigInt(total)):hi;
   probe=guess>=lo&&guess<=hi&&!seen.has(guess)?guess:lo+Math.floor((hi-lo)/2);
  }
  throw Error('The exact inclusive package could not be verified with equal nightly allocation. Review another package amount or individual room rates. No booking was saved.');
 }
 function reservationAdvanceRoom(stayId){
  if(!has('reservations')||!has('folios')||root.BiteOwnerAccess?.can('payment_entry')===false||!['owner','manager'].includes(prop()?.role))throw Error('Booking payment access required.');
  const room=reservationReceipt(data,prop(),stayId,true).rooms.find(r=>r.stayId===stayId);
  if(!room||room.remaining===null)throw Error('Room payment totals unavailable. Refresh and review Guest Bills.');
  return room;
 }
 function showReservationAdvance(stayId){
  const r=reservationAdvanceRoom(stayId);
  const pendingKey='bite_property_request:'+identity()+':payment:'+r.folioId;
  let pending;try{pending=JSON.parse(localStorage.getItem(pendingKey)||'null')}catch{throw Error('Unconfirmed payment request unreadable. Review Guest Bills first.')}
  if(r.remaining<=0&&!pending)throw Error('No further booking advance can be recorded for this room.');
  editor('<form class="bh-form" data-hotel-form="reservation-advance" data-stay-id="'+esc(stayId)+'" data-folio-id="'+esc(r.folioId)+'" data-action="payment"><h2>Record booking advance</h2><p>Room '+esc(r.room)+' · Remaining advance capacity '+money(r.remaining)+'</p><p>Record only actual money received. For a group, this amount belongs to this room; the group receipt includes it once.</p>'+field('amount','Advance received (₹)','number','','required min="0.01" step="0.01" inputmode="decimal"')+select('method','Payment method',['Cash','UPI','Card','Bank Transfer','Other'].map(m=>option(m,m)).join(''))+field('description','Description','text','Booking advance','required maxlength="250"')+field('reference','Payment reference','text','','maxlength="100"')+'<p class="bh-note">Online transfers are pending until verified in Guest Bills. This does not initiate a new payment.</p>'+notice()+'<div class="bh-actions">'+btn('close-editor','Back')+'<button class="btn" type="submit">Save advance</button></div></form>');
  const form=$('bhActionEditor').querySelector('form');root.BiteHotelAccounts?.decoratePayment(form);
  if(pending){const values=JSON.parse(pending.signature);for(const key of ['amount','description','reference','method','account_note'])if(form.elements[key]&&values[key]!=null)form.elements[key].value=values[key];form.querySelector('.bh-message').textContent='Previous response unconfirmed. Retry uses the same request.';}
  else form.elements.amount.max=r.remaining.toFixed(2);
 }
 function stayCard(s,tag='',receiptAction=false){
  const g=data.guests.find(g=>g.id===s.guest_id),r=data.rooms.find(r=>r.id===s.room_id),f=data.folios.find(f=>f.stay_id===s.id),group=data.groups.find(g=>g.id===s.group_id);
  return `<article class="bh-record" data-hotel-search-card="${esc([g?.full_name,g?.phone,r?.number,s.status,group?.name].join(' ').toLowerCase())}"><div><strong>${esc(g?.full_name||'Guest')}</strong><span class="bh-chip ${esc(s.status)}">${esc(tag||s.status)}</span><p>Room ${esc(r?.number||'—')} · ${esc(s.arrival)}${s.arrival_time?' · '+esc(String(s.arrival_time).slice(0,5)):''} → ${esc(s.departure)}${group?'<br>Group: '+esc(group.name)+' · individual room folio':''}</p></div><div class="bh-actions">${s.status==='reserved'?(s.arrival<=today()?btn('checkin','Check in',s.id):'')+btn('reservation-modify','Modify reservation',s.id):''}${f?btn('folio','View folio',f.id):''}${['reserved','in_house'].includes(s.status)?btn('stay-options','Manage stay',s.id):''}${receiptAction&&s.status==='reserved'&&has('folios')&&['owner','manager'].includes(prop()?.role)?btn('booking-advance-receipt',group?'Group advance receipt':'Advance receipt',s.id)+(root.BiteOwnerAccess?.can('payment_entry')!==false?btn('reservation-advance','Record advance',s.id):''):''}${receiptAction&&s.status==='reserved'&&has('reservations')&&['owner','manager'].includes(prop()?.role)?btn('booking-welcome','Welcome message',s.id):''}${receiptAction&&canOpenReservationDocuments(s.id)?btn('reservation-documents','Guest ID copies',s.id):''}</div></article>`;
 }
 function mountPublicPresence(target){
  const p=prop();if(!target||p?.role!=='owner'||!root.BitePublicPresence)return;
  target.querySelector('#biteLegacyPublicPresence')?.remove();const host=document.createElement('section');host.id='biteLegacyPublicPresence';host.className='bh-panel';target.prepend(host);const scope=identity();
  const isCurrent=()=>identity()===scope&&prop()?.role==='owner'&&ctx.getAccess().role==='owner';
  const ordinary=()=>{if(isCurrent()&&host.isConnected)root.BitePublicPresence.mount(host,{client:ctx.sb,propertyId:p.id,ownerId:ctx.getUser()?.id,isCurrent});};
  if(['hotel','hybrid'].includes(p.business_type)&&root.BiteHotelCutoverPreparationReview)void root.BiteHotelCutoverPreparationReview.mountIfEligible(host,{client:ctx.sb,propertyId:p.id,role:'owner',isCurrent},ordinary);else ordinary();
 }
 function renderPage(id){
  if(!prop()&&id!=='business-modules'){void ctx.navigate('business-modules');return}
  if(id==='overview'){if(!prop()){void ctx.navigate('business-modules');return}renderHome();return}
  if(id==='business-modules'){renderSetup();return}
  if(id==='website-outlet-setup'){void renderStageOutletSetup();return}
  const target=$(id);if(!target)return;
  if(id==='room-service'){root.BiteOwnerOperations?.tasks(target,'room_service');return}
  if(id==='daily-book'){void root.BiteHotelAccounts?.renderDailyBook(target);return}
  if(id==='hotel-register'){renderRegister();return}
  if(id==='checkouts'){renderCheckouts();return}
  if(id==='housekeeping'&&!housekeepingVisible()){void ctx.navigate('rooms');return;}
  if(id==='rooms'||id==='housekeeping'){
   const hk=housekeepingVisible(),canEdit=['owner','manager'].includes(prop().role);
   const active=data.rooms.filter(r=>r.active),occupied=active.filter(r=>roomState(r)==='occupied').length,available=active.filter(r=>roomState(r)==='ready').length,reserved=active.filter(r=>roomState(r)==='reserved').length,other=Math.max(0,active.length-occupied-available-reserved);
   const statusLabel=status=>({occupied:'Occupied',ready:hk?'Ready':'Available',reserved:'Reserved',dirty:hk?'Needs cleaning':'Not ready',cleaning:hk?'Cleaning':'Not ready',blocked:'Unavailable',inactive:'Inactive'}[status]||String(status).replaceAll('_',' '));
   const floors=[...new Set(data.rooms.map(r=>String(r.floor||'').trim()||'Unspecified'))].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
   const types=[...new Set(data.rooms.map(r=>String(r.room_type||'Unspecified').trim()||'Unspecified'))].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
   if(roomFilters.floor&&!floors.includes(roomFilters.floor))roomFilters.floor='';
   if(roomFilters.type&&!types.includes(roomFilters.type))roomFilters.type='';
   const roomToolbar=id==='rooms'&&data.rooms.length?'<div class="bh-room-filter-bar" aria-label="Filter rooms by floor or type">'+
    '<label>Floor<select data-room-filter="floor" aria-label="Filter rooms by floor">'+option('','All floors',!roomFilters.floor)+floors.map(v=>option(v,v,roomFilters.floor===v)).join('')+'</select></label>'+
    '<label>Room type<select data-room-filter="type" aria-label="Filter rooms by type">'+option('','All room types',!roomFilters.type)+types.map(v=>option(v,v,roomFilters.type===v)).join('')+'</select></label>'+
    btn('clear-room-filters','Clear filters')+'<span data-room-filter-result role="status"></span></div>':'';

   const cards=data.rooms.map(r=>{
    const status=roomState(r),stay=data.stays.find(st=>st.room_id===r.id&&(st.status==='in_house'||st.status==='reserved'&&st.arrival<=today()&&st.departure>today())),guest=data.guests.find(g=>g.id===stay?.guest_id),note=String(r.status_note||'').trim();
    return '<article class="bh-panel bh-room-card" data-room-state="'+esc(status)+'" data-room-floor="'+esc(String(r.floor||'').trim()||'Unspecified')+'" data-room-type="'+esc(String(r.room_type||'Unspecified').trim()||'Unspecified')+'"><div class="bh-room-title"><div><span class="bh-room-eyebrow">ROOM</span>'+(stay?'<button type="button" class="bh-room-open" data-hotel-action="room-guest" data-id="'+esc(stay.id)+'" aria-label="Open Room '+esc(r.number)+' guest">'+esc(r.number)+'</button>':'<h2>'+esc(r.number)+'</h2>')+'</div><span class="bh-chip '+esc(status)+'">'+esc(statusLabel(status))+'</span></div>'+
     (guest?'<p class="bh-room-guest">'+esc(guest.full_name)+'</p>':'')+'<p class="bh-room-subtitle">'+esc(r.room_type)+(r.floor?' · Floor '+esc(r.floor):'')+'</p>'+
     (note&&(hk||!/clean|housekeep|dnd|do not disturb/i.test(note))?'<p class="bh-room-note">'+esc(note)+'</p>':'')+
     (hk&&r.do_not_disturb?'<p class="bh-room-note">Do Not Disturb active</p>':'')+
     (hk&&r.cleaning_requested?'<p class="bh-room-note">Stayover cleaning requested</p>':'')+
     '<div class="bh-actions bh-room-actions">'+btn('room-details','View details',r.id)+(hk&&r.active?btn('room-privacy','Guest privacy / cleaning',r.id)+btn('room-status','Room status',r.id):'')+
     (canEdit?btn('edit-room','Edit room',r.id):'')+'</div></article>';
   }).join('');
   target.innerHTML=header(id==='rooms'?'Rooms':'Housekeeping',
    hk?'Room availability and cleaning status.':'Manage rooms here. Enter rent and guest count at check-in.',
    canEdit?btn('new-room','+ Add room'):'')+notice()+
    '<div class="bh-room-overview" aria-label="Rooms overview"><span><strong>'+occupied+'</strong> Occupied</span><span><strong>'+available+'</strong> '+(hk?'Ready':'Available')+'</span><span><strong>'+reserved+'</strong> Reserved today</span><span><strong>'+other+'</strong> Other / unavailable</span><span><strong>'+active.length+'</strong> Total rooms</span></div>'+
    roomToolbar+'<div class="bh-room-grid">'+cards+'</div>'+(roomToolbar?'<p class="bh-empty bh-room-filter-empty" data-room-filter-empty hidden>No rooms match these filters. Clear filters to see all rooms.</p>':'')+(!data.rooms.length?stateCard('No rooms yet. Add a room number and type to begin.'):'' );
   if(id==='rooms')applyRoomFilters(target);
   if(hk)root.BiteOwnerOperations?.decorateRooms(target);
   return;
  }
  if(id==='reservations'){
   const rows=reservationRows(data.stays,reservationView,today());
   const tabs=[['upcoming','Upcoming'],['arrivals','Arrivals'],['cancelled','Cancelled / No-show'],['all','All records']].map(([value,label])=>btn('reservation-filter',label,value,'aria-pressed="'+(reservationView===value)+'"')).join('');
   const period=reservationPeriod||{from:today(),to:datePlus(7),type:'',opened:false};
   const types=[...new Set(data.rooms.filter(r=>r.active).map(r=>String(r.room_type||'Unspecified')))].sort();
   target.innerHTML=header('Reservations','Upcoming bookings and available rooms.',btn('group-booking','Group booking'))+notice()+
    '<form data-hotel-form="reservation-availability" class="bh-panel bh-form bh-h11-period"><h2>Availability period</h2><div class="bh-form-grid">'+field('availability_from','Arrival','date',period.from,'required min="'+esc(today())+'"')+field('availability_to','Checkout','date',period.to,'required')+select('availability_type','Room type',option('','All room types',!period.type)+types.map(t=>option(t,t,t===period.type)).join(''))+'</div><div class="bh-actions"><button type="submit" class="btn secondary">Open availability</button>'+btn('reservation-new','＋ New reservation')+'</div>'+notice()+'</form><div data-h11-availability></div>'+
    '<nav class="bh-actions bh-reservation-filters" aria-label="Reservation views">'+tabs+'</nav>'+
    searchBox('Search guest, room or status')+rows.map(s=>stayCard(s,'',true)).join('')+
    (!rows.length?stateCard(reservationView==='upcoming'?'No upcoming reservations. Choose Arrivals or All records to review other stays.':reservationView==='arrivals'?'No arrivals awaiting check-in.':reservationView==='cancelled'?'No cancelled or no-show reservations.':'No stays saved for this property.'):'' );
   renderReservationAvailability(target);
   return;
  }
  if(id==='guests'&&root.BiteGuestRegister){root.BiteGuestRegister.render(target);return}
  if(id==='guests'){
   target.innerHTML=header('Guests','Returning guest profiles remain separate from individual stays.')+searchBox('Search name or phone')+data.guests.map(g=>`<article class="bh-record" data-hotel-search-card="${esc([g.full_name,g.phone].join(' ').toLowerCase())}"><div><strong>${esc(g.full_name)}</strong><p>${esc(g.phone)} · ${esc(g.country)}</p></div><div class="bh-actions">${btn('guest-use','New stay',g.id)}${btn('edit-guest','Edit details',g.id)}${root.BiteGuestDocuments?.button(g.id)||''}</div></article>`).join('')+(!data.guests.length?stateCard('No guest profiles yet.'):'' );return;
  }
  if(id==='folios'){renderFolios();return}
  if(id==='reports'){renderReports(target);return}
  if(id==='settings'){
   target.innerHTML=header('Settings','Manage this property and its enabled business modules.')+`<article class="bh-panel"><h2>${esc(prop().name)}</h2><p>${esc(prop().address)}</p><p>${esc(prop().phone)}</p>${prop().can_configure?btn('modules','Business Modules'):stateCard('Only the property owner can change modules.')}</article>`;root.BiteOwnerOperations?.settings(target);root.BiteHotelAccounts?.settings(target);renderHousekeepingPreference();root.BiteOwnerAccess?.settings(target);mountPublicPresence(target);return;
  }
  if(id==='hr'){renderStaffAccess(target);root.BiteHotelAccounts?.mountStaffLedger?.(target);return}
  if(id==='expenses'){
   if(expenseOnly()){
    target.innerHTML=header('Record expense','Enter a payment already made for this property.')+
     '<form class="bh-panel bh-form" data-hotel-form="expense">'+
     field('description','What was paid for?','text','','required maxlength="250"')+
     field('amount','Amount (₹)','number','','required min="0.01" step="0.01" inputmode="decimal"')+
     field('expense_date','Date paid','date',today(),'required max="'+today()+'"')+
     select('method','Paid by',['Cash','UPI','Card','Bank Transfer','Other'].map(method=>option(method,method)).join(''))+
     notice()+'<button class="btn" type="submit">Record expense</button></form>';
    return;
   }
   const expKey='hotel:'+(ctx?.getUser?.()?.id||'')+':'+(prop()?.id||'');
   const rendered=root.BiteV3ExpenseView?.renderHotel?.(target,{
    key:expKey,records:data.expenses,today:today(),propertyLabel:prop()?.name,
    canWrite:['owner','manager'].includes(prop()?.role),
    onChange:()=>{if(prop()?.id===expKey.split(':').at(-1))renderPage('expenses')}
   });
   if(rendered)return;
   target.innerHTML=header('Expenses','Property expenses do not count as guest payments.')+notice()+data.expenses.map(e=>`<article class="bh-record"><div><strong>${esc(e.description)}</strong><p>${esc(e.expense_date)} · ${esc(e.method)}</p></div><strong>${money(e.amount)}</strong></article>`).join('')+`<form class="bh-panel bh-form" data-hotel-form="expense">${field('description','Expense','text','','required maxlength="250"')}${field('amount','Amount (₹)','number','','required min="0.01" step="0.01"')}${field('expense_date','Date','date',today(),'required')}${select('method','Paid by',['Cash','UPI','Card','Bank Transfer','Other'].map(m=>option(m,m)).join(''))}${notice()}<button class="btn" type="submit">Record expense</button></form>`;return;
  }
 }
 function renderStaffAccess(target,embedded=false){
  if(root.BiteOwnerAccess){root.BiteOwnerAccess.renderStaff(target,embedded);return}
  target.innerHTML=(embedded?'<h2>Property account access</h2>':header('Staff','Manage property access here. Attendance and payroll stay in their existing workspace.'))+notice()+data.members.map(m=>`<article class="bh-record"><div><strong>${esc(m.display_name||m.email||m.role)}</strong><p>${esc(m.email||'')} · ${esc(m.role)} · ${m.active?'Active':'Revoked'}</p></div>${m.role!=='owner'&&m.active?btn('revoke-member','Revoke access',m.user_id):''}</article>`).join('')+(prop().can_configure?`<form class="bh-panel bh-form" data-hotel-form="member"><h2>Staff account access</h2>${field('email','Staff email (registered account) *','email','','required maxlength="254" autocomplete="off"')}${select('role','Role',['manager','receptionist','cashier','housekeeping','accountant'].map(r=>option(r,r)).join(''))}${select('active','Access',option('true','Active')+option('false','Revoke'))}<p class="bh-note">The staff member signs up with this email first. Verify the email with them before granting access. Restaurant POS also needs its approved outlet assignment. This does not send an invitation.</p>${notice()}<button class="btn" type="submit">Save access</button></form>`:stateCard('Owner manages staff account access.'));
 }
 function searchBox(label){return `<label class="bh-field bh-search"><span>${esc(label)}</span><input type="search" data-hotel-search placeholder="Type to search…" autocomplete="off"></label>`}
 function filterCards(input){const q=input.value.trim().toLowerCase();input.closest('.page').querySelectorAll('[data-hotel-search-card]').forEach(e=>{e.hidden=!e.dataset.hotelSearchCard.includes(q)})}
 function applyRoomFilters(target){
  if(!target||!has('hotel_rooms'))return;
  const cards=[...target.querySelectorAll('.bh-room-card[data-room-floor][data-room-type]')];
  let shown=0;
  for(const card of cards){
   const keep=(!roomFilters.floor||roomFilters.floor===card.dataset.roomFloor)&&(!roomFilters.type||roomFilters.type===card.dataset.roomType);
   card.hidden=!keep;
   if(keep)card.style.removeProperty('display');
   else card.style.setProperty('display','none','important');
   if(keep)shown++;
  }
  const result=target.querySelector('[data-room-filter-result]');
  if(result)result.textContent='Showing '+shown+' of '+cards.length+' configured rooms';
  const empty=target.querySelector('[data-room-filter-empty]');
  if(empty)empty.hidden=shown>0||!cards.length;
 }
 async function finishRegistration(folioId,message){
  selectedFolio=has('folios')?folioId||null:null;
  if(has('folios')){await ctx.navigate('folios');return;}
  const key=identity();
  await ctx.navigate('reservations');
  if(key!==identity())return;
  const target=$('reservations');
  if(!target?.classList.contains('active'))return;
  const status=document.createElement('p');
  status.className='bh-note';status.setAttribute('role','status');status.textContent=message;
  target.prepend(status);
 }
 function pendingRegistration(){
  const out=[],prefix='bite_property_request:'+identity()+':';
  try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(!key?.startsWith(prefix))continue;const action=key.slice(prefix.length).split(':')[0];if(!['guest_save','reserve','checkin'].includes(action))continue;const attempt=JSON.parse(localStorage.getItem(key)||'null');if(attempt?.id)out.push({key,action,attempt})}}catch{}
  return out;
 }
 let registrationRefresh=0;
 async function refreshRegistration(form){
  const key=identity(),request=++registrationRefresh;
  const result=await ctx.sb.rpc('bite_hotel_workspace',{p_property:prop().id});if(result.error)throw result.error;
  if(key!==identity()||request!==registrationRefresh||!form?.isConnected)return;
  Object.assign(data,result.data);root.BiteCheckinGuard?.rooms(form);return data;
 }
 async function resolveRegistration(cancel=false){
  const key=identity(),form=$('bhCheckinForm');await refreshRegistration(form);if(key!==identity())throw Error('Property changed. Reopen check-in.');
  let raw;try{raw=JSON.parse(localStorage.getItem('bite_register_draft:'+key)||'null')}catch{}if(!raw?.fields||typeof raw.fields!=='object'||Array.isArray(raw.fields))raw={savedAt:Date.now(),fields:{}};const resolved=[];
  for(const item of pendingRegistration()){
   let found=(data.checkin_attempts||[]).find(row=>row.request_id===item.attempt.id);
   if(!found&&cancel){const status=await command('abandon_checkin',{id:item.attempt.id});if(key!==identity())throw Error('Property changed. Reopen check-in.');if(status.found)found=status;else if(status.cancelled)localStorage.removeItem(item.key)}
   if(found){
    if(found.action==='guest_save')raw.fields.guest_id=found.id;
    if(['reserve','checkin'].includes(found.action))raw.fields.stay_id=found.id;
    resolved.push(item.key);
   }
  }
  await refreshRegistration(form);if(key!==identity())throw Error('Property changed. Reopen check-in.');
  raw.savedAt=Date.now();localStorage.setItem('bite_register_draft:'+key,JSON.stringify(raw));for(const item of resolved)localStorage.removeItem(item);return raw;
 }
 function renderRegister(guestId='',resume=false,reservationId=''){
  const target=$('hotel-register'),version=data.register_version;
  const unavailable=()=>{target.innerHTML=header('Check-in','')+'<div class="bh-panel ha-checkin-unavailable" role="alert"><h2>Check-in temporarily unavailable</h2><p>The current guest register could not load completely. No check-in has been submitted. Your saved draft remains available.</p><div class="bh-actions">'+btn('retry','Retry check-in','hotel-register')+'<button type="button" class="btn secondary" data-checkin-reload>Reload app</button></div></div>';target.querySelector('[data-checkin-reload]').onclick=()=>root.location.reload();};
  // Only an explicitly advertised legacy contract may use the legacy form.
  // A missing capability/version or incomplete modern client must never silently downgrade.
  if(version!==0&&version!==1){unavailable();return}
  if(version===1&&(!root.BiteHotelAccounts?.decorateRegister||!root.BiteHotelAccounts?.mountRegisterSteps||!root.BiteCheckinFlow?.decorate||!root.BiteCheckinGuard?.decorate||!root.BiteOwnerOperations?.registerFields)){unavailable();return}
  let raw;try{raw=JSON.parse(localStorage.getItem('bite_register_draft:'+identity())||'null')}catch{}
  const state=root.BiteCheckinGuard?.draftState(raw,data.stays)||{kind:raw?.fields?'draft':'none',fields:raw?.fields};
  if(state.kind==='stale')try{localStorage.removeItem('bite_register_draft:'+identity())}catch{}
  let draft=resume&&['draft','reserved'].includes(state.kind)?{...state.fields}:{};
  if(guestId)draft={guest_id:guestId};
  if(reservationId){const saved=data.stays.find(s=>s.id===reservationId&&s.status==='reserved');if(!saved)throw Error('Reservation no longer available.');draft={stay_id:saved.id,mode:saved.arrival>today()?'reserve':'checkin',adults:saved.adults,children:saved.children,booking_source:saved.booking_source,booking_reference:saved.booking_reference};}
  if(draft.stay_id){
   const stay=data.stays.find(s=>s.id===draft.stay_id),reg=stay?.registration||{},savedGuest=data.guests.find(g=>g.id===stay?.guest_id);
   if(stay){draft={guest_id:stay.guest_id,room_id:stay.room_id,arrival:stay.arrival,departure:stay.departure,arrival_time:String(stay.arrival_time||'').slice(0,5),...draft,male:reg.male??stay.adults,female:reg.female??0,children:stay.children,nightly_rate:stay.nightly_rate,arrived_from:reg.arrived_from||'',next_destination:reg.next_destination||'',transport:reg.transport||'Bus',vehicle_number:reg.vehicle_number||'',id_front_id:reg.id_front||'',id_back_id:reg.id_back||'',additional_ids:JSON.stringify(reg.additional_ids||[]),foreign_details:JSON.stringify(reg.foreign_details||null),...Object.fromEntries(['full_name','phone','country','email','address','id_type','id_last4'].map(k=>[k,savedGuest?.[k]||'']))};}
  }
  const pending=pendingRegistration().length>0,offer=!guestId&&!resume&&!reservationId&&(['draft','reserved'].includes(state.kind)||pending);
  const banner=offer?'<aside class="ha-draft-choice" role="status"><strong>'+(pending?'Earlier check-in needs verification':state.kind==='reserved'?'An earlier reservation is saved':'You have an unfinished check-in')+'</strong><p>'+esc(state.fields?.full_name||'Guest details')+' · Choose Resume to continue that entry. New check-ins start with empty guest details.</p><div class="bh-actions">'+btn('resume-register',pending?'Verify & resume':'Resume draft')+btn('fresh-register','Start fresh')+'</div></aside>':'';

  const g=data.guests.find(g=>g.id===draft.guest_id);
  $('hotel-register').innerHTML=header('Check-in','',root.BiteGuestRegister?'<button type="button" class="btn secondary" data-gr-action="register">Guest register</button>'+(has('folios')?'<button type="button" class="ha-text-button" data-gr-action="open-past">Past records</button>':'')+'<button type="button" class="ha-text-button" data-gr-action="close-checkin">Close check-in ×</button>':'')+banner+
   `<form id="bhCheckinForm" class="bh-form bh-panel" data-hotel-form="register" data-stay-id="${esc(draft.stay_id||'')}">
   <h2>1 · Guest</h2>${field('guest_search','Search returning guest by name / phone','search','','autocomplete="off" data-guest-search')}${select('guest_id','Returning guest',option('','New guest')+data.guests.map(g=>option(g.id,g.full_name+' · '+g.phone,g.id===draft.guest_id)).join(''),'data-guest-picker')}
   <div class="bh-form-grid">${field('full_name','Guest name *','text',g?.full_name||draft.full_name||'','required maxlength="120" autocomplete="name"')}${field('phone','Phone *','tel',g?.phone||draft.phone||'','required minlength="7" maxlength="20" inputmode="tel"')}${field('country','Nationality / country *','text',g?.country||draft.country||'India','required maxlength="60"')}${field('email','Email (optional)','email',g?.email||draft.email||'','maxlength="120"')}${field('address','Address','text',g?.address||draft.address||'','maxlength="500"')}${field('id_type','Identity type','text',g?.id_type||draft.id_type||'','maxlength="40"')}${field('id_last4','ID last 4 characters only','text',g?.id_last4||draft.id_last4||'','maxlength="4" autocomplete="off"')}</div>
   <p class="bh-note">Retain only necessary guest information. For a foreign guest, complete the required FRRO reporting separately; Bite does not submit Form III.</p>
   <h2>2 · Stay & room</h2><div class="bh-form-grid">${field('arrival','Arrival *','date',draft.arrival||today(),'required')}${field('departure','Departure *','date',draft.departure||datePlus(1),'required')}${field('adults','Adults *','number',draft.adults||1,'required min="1" max="20"')}${field('children','Children','number',draft.children||0,'required min="0" max="20"')}${select('room_id','Room *',option('','Choose a room')+data.rooms.filter(r=>r.active&&r.housekeeping!=='blocked').map(r=>option(r.id,r.number+' · '+r.room_type+' · '+money(r.nightly_rate)+'/night · '+roomState(r),r.id===draft.room_id)).join(''),'required')}${field('compliance_note','Compliance / arrival note','text',draft.compliance_note||'','maxlength="250"')}</div>
   ${select('mode','On confirmation',option('checkin','Check in now',draft.mode!=='reserve')+option('reserve','Reserve for later',draft.mode==='reserve'))}
   <p class="bh-note">Availability and room readiness are checked again by the server. No payment is collected by this form.</p>${notice()}<div class="bh-form-actions">${btn('save-draft','Save draft')}<button type="submit" class="btn">Review check-in</button></div></form>`;
  try{
   root.BiteOwnerOperations?.registerFields($('bhCheckinForm'),draft,g);
   root.BiteHotelAccounts?.decorateRegister($('bhCheckinForm'),draft,g);
   root.BiteFamilyCheckin?.decorate($('bhCheckinForm'),draft,data);
   root.BiteHotelAccounts?.mountRegisterSteps($('bhCheckinForm'),draft);
   const form=$('bhCheckinForm');
   if(version===1&&(form.dataset.enhanced!=='true'||!form.__haSteps||!form.__haSelectGuest||!form.querySelector('.ha-checkin-progress'))){unavailable();return}
   if(version===0)form.insertAdjacentHTML('afterbegin','<p class="bh-note" role="status">Legacy register compatibility mode. Refresh the app for the current guest register.</p>');
  }catch(error){if(version===1){unavailable();return}throw error}
  $('bhCheckinForm').querySelector('[data-guest-picker]').addEventListener('change',e=>{
   const f=$('bhCheckinForm'),g=data.guests.find(g=>g.id===e.target.value);
   if(e.target.disabled)return;
   if(g&&f.elements.is_oci)f.elements.is_oci.checked=!!g.is_oci;
   if(g)for(const key of ['full_name','phone','country','email','address','id_type','id_last4'])f.elements[key].value=g[key]||'';
   f.dataset.stayId='';f.dataset.reviewed='';f.querySelector('.bh-review')?.remove();persistDraft(f);
  });
  // The modern controller owns its combobox and selected guest; do not rebuild its hidden picker on each name edit.
  if(version===0)$('bhCheckinForm').querySelector('[data-guest-search]')?.addEventListener('input',e=>{
   const q=e.target.value.trim().toLowerCase(),picker=$('bhCheckinForm').elements.guest_id,selected=picker.value;
   picker.innerHTML=option('','New guest')+data.guests.filter(g=>g.id===selected||[g.full_name,g.phone].join(' ').toLowerCase().includes(q)).slice(0,30).map(g=>option(g.id,g.full_name+' · '+g.phone,g.id===selected)).join('');
  });
  if(draft.stay_id){
   const form=$('bhCheckinForm');form.elements.guest_id.disabled=true;
   for(const key of ['full_name','phone','country','email','address','id_type','id_last4','guest_search'])if(form.elements[key])form.elements[key].readOnly=true;
   form.querySelector('.bh-message').textContent='Reservation already saved. You can correct its room/dates before retrying check-in. Guest corrections are in Guests.';
  }
  if(guestId)$('bhCheckinForm').__haSelectGuest?.(guestId);
  if(pending&&!resume){$('bhCheckinForm').inert=true;$('bhCheckinForm').setAttribute('aria-label','Resume or start fresh before entering another guest');}
 }
 function persistDraft(form){
  try{const fields=Object.fromEntries(Array.from(new FormData(form)).filter(([,value])=>typeof value==='string'));root.BiteFamilyCheckin?.saveDraft(form,fields);fields.guest_id=form.elements.guest_id.value;fields.stay_id=form.dataset.stayId||'';fields.correcting_guest=form.dataset.correctingGuest||'';localStorage.setItem('bite_register_draft:'+identity(),JSON.stringify({savedAt:Date.now(),fields}));return true}catch{return false}
 }
 function linkedPOSSource(entry,folioId,restaurantId,order){
  return !!(entry&&entry.kind==='charge'&&entry.folio_id===folioId&&entry.source_order_id&&restaurantId&&order?.id===entry.source_order_id&&order.restaurant_id===restaurantId&&!order.is_demo&&String(order.channel||'').startsWith('POS - '));
 }
 const canReadLinkedPOS=()=>has('folios')&&has('restaurant_pos')&&restaurantAccess()&&['owner','manager'].includes(prop()?.role);
 async function openOriginalPOS(entryId,button){
  if(!canReadLinkedPOS()||!workspaceReady)throw Error('Original POS access is not available in this workspace.');
  const scope=identity(),rid=ctx.getAccess().restaurantId,folioId=selectedFolio;
  const entry=data.entries.find(e=>e.id===entryId&&e.folio_id===folioId&&e.kind==='charge'&&e.source_order_id);
  if(!entry)throw Error('This food charge is not linked to the open guest bill.');
  const stillCurrent=()=>scope===identity()&&rid===ctx.getAccess().restaurantId&&folioId===selectedFolio&&button.isConnected&&$('folios')?.classList.contains('active')&&canReadLinkedPOS();
  const orderResult=await ctx.sb.from('orders').select('id,restaurant_id,order_code,channel,is_demo,amount,waived_off_amount,status,order_date').eq('restaurant_id',rid).eq('id',entry.source_order_id).maybeSingle();
  if(!stillCurrent())return;
  if(orderResult.error)throw orderResult.error;
  const order=orderResult.data;
  if(!linkedPOSSource(entry,folioId,rid,order))throw Error('Original POS bill is unavailable or not in this restaurant. The linked guest charge is unchanged.');
  const result=await ctx.sb.from('order_items').select('order_id,item_name,quantity,unit_price,line_total').eq('order_id',order.id).order('created_at',{ascending:true});
  if(!stillCurrent())return;
  if(result.error)throw result.error;
  const rows=(result.data||[]).filter(i=>i.order_id===order.id);
  if(!rows.length)throw Error('Original POS items could not be loaded. Please retry.');
  const amount=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))?money(Number(value)):'Unavailable';
  editor('<section class="bh-original-pos" aria-label="Original POS bill"><h2>Original POS bill</h2><p><strong>'+esc(order.order_code||order.id)+'</strong> · '+esc(order.status||'Status unavailable')+'</p><p>'+esc(order.order_date?new Date(order.order_date).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'Date unavailable')+'</p>'+rows.map(i=>'<div class="bh-guest-bill-line"><div><strong>'+esc(i.item_name)+'</strong><small>'+esc(i.quantity)+' × '+amount(i.unit_price)+'</small></div><strong>'+amount(i.line_total)+'</strong></div>').join('')+'<div class="bh-guest-bill-line"><strong>Original POS amount</strong><strong>'+amount(order.amount)+'</strong></div><div class="bh-guest-bill-line"><span>Recorded POS waiver / discount</span><strong>'+amount(order.waived_off_amount??0)+'</strong></div><div class="bh-guest-bill-line"><strong>Linked room food charge</strong><strong>'+amount(entry.amount)+'</strong></div><p class="bh-note">Linked to this guest bill. This is the original food sale, not a new bill or payment. Collect and correct through the guest bill.</p>'+btn('close-editor','Back to guest bill')+'</section>');
 }
 function simpleEntryLabel(e){
  if(e.kind==='charge'&&e.source_order_id)return 'Restaurant food';
  if(e.kind==='charge'&&e.category==='room')return 'Room rent';
  if(e.kind==='charge')return e.description||'Other charge';
  if(e.kind==='payment'||e.kind==='advance')return 'Payment received'+(e.method?' · '+e.method:'');
  if(e.kind==='discount')return 'Discount';
  if(e.kind==='reversal')return 'Charge cancelled';
  if(e.kind==='deposit_hold')return 'Security deposit received';
  if(e.kind==='deposit_return')return 'Security deposit returned';
  if(e.kind==='deposit_apply')return 'Security deposit used';
  if(e.kind==='refund')return 'Refund recorded';
  return e.description||'Bill adjustment';
 }
 function renderFolios(){
  const target=$('folios'),f=data.folios.find(x=>x.id===selectedFolio);
  if(!f){
   const sorted=[...data.folios].sort((a,b)=>{
    const sa=data.stays.find(s=>s.id===a.stay_id),sb=data.stays.find(s=>s.id===b.stay_id);
    return Number(sb?.status==='in_house')-Number(sa?.status==='in_house');
   });
   target.innerHTML=header('Guest Bills','Select a room or guest to view everything on one bill.')+notice()+(root.BiteHotelBilling?.creditNav()||'')+
    searchBox('Search guest name or room number')+
    sorted.map(x=>{
     const s=data.stays.find(s=>s.id===x.stay_id),g=data.guests.find(g=>g.id===s?.guest_id),r=data.rooms.find(r=>r.id===s?.room_id),due=Number(x.totals?.balance||0);
     return '<article class="bh-record bh-guest-list" data-hotel-search-card="'+esc([g?.full_name,g?.phone,r?.number].join(' ').toLowerCase())+'"><div><strong>'+esc(g?.full_name||'Guest')+'</strong><p>Room '+esc(r?.number||'—')+' · '+esc(s?.status==='in_house'?'Staying':s?.status==='cancelled'?'Cancelled':x.status==='open'?'Open bill':'Checked out')+'</p><p>'+esc(due>0?'To collect':due<0?'Credit / refund due':'All paid')+'</p></div><strong>'+money(Math.abs(due))+'</strong>'+btn('folio','View bill',x.id)+'</article>';
    }).join('')+(!sorted.length?stateCard('No guest bills yet. Create a guest check-in first.'):'' );
   return;
  }
  const s=data.stays.find(s=>s.id===f.stay_id),g=data.guests.find(g=>g.id===s?.guest_id),r=data.rooms.find(r=>r.id===s?.room_id),t=f.totals||{},entries=data.entries.filter(e=>e.folio_id===f.id);
  const cancelledUnissued=s?.status==='cancelled'&&!f.invoice_snapshot;
  const writable=f.status==='open'&&['owner','manager','receptionist'].includes(prop().role);
  const manager=writable&&['owner','manager'].includes(prop().role);
  const canFood=writable&&s?.status==='in_house'&&has('charge_to_room')&&restaurantAccess()&&['owner','manager'].includes(prop().role);
  const balance=Number(t.balance||0),pending=Number(t.pending||0),held=Number(t.deposit_held||0),paid=Number(t.paid||0);
  const canCheckout=writable&&s?.status==='in_house'&&root.BiteOwnerAccess?.can('checkout')!==false;
  const checkoutHint=pending>0?'Verify the pending receipt before checkout.':held>0?'Apply or return the security deposit before checkout.':balance<0?'Review the guest credit before checkout.':'';
  const enhancedCheckout=root.BiteHotelAccounts?.enabled?.();
  const checkoutAction=canCheckout?'<div class="bh-folio-checkout">'+btn('checkout','Checkout',f.id,!enhancedCheckout&&(balance!==0||pending>0||held>0)?'disabled':'')+
   '<span>'+esc(balance>0?'To collect':balance<0?'Guest credit':'Balance')+' <strong>'+money(Math.abs(balance))+'</strong></span></div>'+
   (checkoutHint||(!enhancedCheckout&&balance>0)?'<p class="bh-checkout-hint">'+esc(checkoutHint||'Receive the outstanding payment before checkout.')+'</p>':''):'';
  const actualCheckout=root.BiteHotelAccounts?.checkoutTime(s?.checked_out_at);
  const card='<section class="bh-guest-bill-top"><div class="bh-guest-identity"><div><p class="bh-guest-bill-overline">Room '+esc(r?.number||'—')+' · Guest bill</p><h2>'+esc(g?.full_name||'Guest')+'</h2></div><span class="bh-chip '+(s?.status==='in_house'?'in_house':'')+'">'+esc(s?.status==='in_house'?'Checked in':s?.status==='cancelled'?'Cancelled':f.status==='open'?'Open bill':'Checked out')+'</span></div><p class="bh-stay-dates">'+esc(shortDate(s?.arrival))+' – '+esc(shortDate(s?.departure))+'</p>'+(actualCheckout?'<p class="bh-stay-dates" data-actual-checkout>Actual checkout '+esc(actualCheckout)+'</p>':'')+checkoutAction+'</section>';
  const summary='<section class="bh-guest-bill-summary" aria-label="Guest bill summary"><div><span>Total room + food bill</span><strong>'+money(t.charges)+'</strong></div><div><span>Received & verified</span><strong>−'+money(paid)+'</strong></div><div class="bh-guest-bill-due"><span>'+esc(balance>0?'Amount due':balance<0?'Credit / refund due':pending>0?'Receipt review pending':held>0?'Deposit review pending':'Fully paid')+'</span><strong>'+money(Math.abs(balance))+'</strong></div></section>';
  const foreignGuest=!!(g&&(g.is_oci||!['india','indian','bharat','भारत'].includes(String(g.country||'India').trim().toLowerCase())));
  const pendingReceipt=entries.find(e=>e.status==='pending'&&['payment','advance','deposit_hold'].includes(e.kind));
  const flags=(foreignGuest?'<p class="bh-note">Foreign / OCI guest reporting is available under More services.</p>':'')+
   (pending>0?'<section class="bh-bill-attention" role="status"><div><strong>'+money(pending)+' payment verification pending</strong><p>UPI / card / bank receipt verify hone ke baad hi payment received mein judega.</p></div>'+
    (manager&&pendingReceipt?btn('verify-payment','Verify receipt',pendingReceipt.id):'')+'</section>':'')+
   (held>0?'<p class="bh-note">Security deposit '+money(held)+' is separate from payment. Resolve it under Manager options.</p>':'');
  const primary=writable?'<section class="bh-guest-bill-steps"><h2>Guest actions</h2><div class="bh-guest-bill-buttons">'+
   (canFood?btn('food-menu','＋ Add food',f.id):'')+
   (balance>0?btn('entry','Receive payment','payment'):'')+
   btn('preview','View bill',f.id)+btn('share','Share bill',f.id)+
   (g&&has('guest_register')&&root.BiteOwnerAccess?.can('guest_entry')!==false?btn('edit-guest','Edit guest profile',g.id):'')+
   '</div><details class="bh-guest-more"><summary>More guest actions</summary><div class="bh-actions" data-guest-more></div></details>'+
   (writable&&!canFood&&s?.status==='in_house'&&!has('charge_to_room')?'<p class="bh-note">Food billing needs Hotel + Restaurant / Charge to Room enabled.</p>':'')+'</section>':
   (cancelledUnissued?'<p class="bh-note">Cancelled check-in. See the original charges and any reversal below.</p>':
   '<section class="bh-guest-bill-steps"><div class="bh-guest-bill-buttons">'+btn('preview','View bill',f.id)+btn('share','Share bill',f.id)+(f.invoice_snapshot?.splits||[]).map((x,i)=>btn('split-preview','Print '+x.guest.name,String(i))).join('')+'</div></section>');
  const activity=entries.map(e=>{
   const amount=Number(e.amount||0)+Number(e.tax_amount||0),negative=e.status!=='pending'&&['payment','advance','discount','reversal','deposit_apply'].includes(e.kind);
   const foodItems=e.source_order_id&&(e.source_items||[]).length?'<div class="bh-guest-food-lines">'+e.source_items.map(i=>'<span>'+esc(i.quantity)+' × '+esc(i.name)+' · '+money(Number(i.quantity)*Number(i.unit_price))+'</span>').join('')+'</div>':'';
   const label=e.kind==='charge'&&e.category!=='room'&&!e.source_order_id?'Other charge':simpleEntryLabel(e);
   const desc=String(e.description||'').trim();
   return '<div class="bh-guest-bill-line'+(e.status==='pending'?' is-pending':'')+'"><div><strong>'+esc(label)+'</strong>'+foodItems+
    (e.kind==='charge'&&!e.source_order_id&&desc.length>2?'<small>'+esc(desc)+'</small>':'')+
    '<small>'+esc(e.status==='confirmed'?'Confirmed':e.status==='pending'?'Awaiting verification':e.status||'')+'</small>'+(e.kind==='charge'&&e.source_order_id&&canReadLinkedPOS()?btn('original-pos','Open original POS bill',e.id):'')+'</div><strong>'+ (negative?'−':'')+money(amount)+'</strong></div>';
  }).join('');
  const adjustments=entries.map(e=>
   '<div class="bh-advanced-entry"><span>'+esc(e.description)+' · '+money(Number(e.amount||0)+Number(e.tax_amount||0))+'</span>'+
   (manager&&e.status==='pending'?btn('verify-payment','Confirm receipt',e.id)+btn('void-payment','Not received',e.id):'')+
   (manager&&e.kind==='charge'&&!entries.some(x=>x.reversal_of===e.id)?btn('reverse',e.source_order_id?'Cancel food charge':'Correct charge',e.id):'')+'</div>'
  ).join('');
  const advanced=(writable?'<details class="bh-guest-advanced"><summary>Manager tools & corrections</summary><p class="bh-note">Use only for corrections, deposits, refunds or separate payer statements. Changes are recorded in the audit trail.</p><div class="bh-actions">'+
   btn('entry','Other charge','charge')+btn('entry','Security deposit','deposit_hold')+btn('entry','Return deposit','deposit_return')+btn('entry','Apply deposit','deposit_apply')+
   (manager?btn('entry','Discount','discount')+btn('entry','Record refund already paid','refund')+btn('split-bill','Split payer statements',f.id):'')+
   (f.invoice_snapshot?.splits||[]).map((x,i)=>btn('split-preview','Print '+x.guest.name,String(i))).join('')+
   '</div><h3>Original ledger and corrections</h3>'+adjustments+'</details>':'');
  target.innerHTML=header('Guest Bill','Room charges, food and payment in one bill.',btn('folio-list','← All guest bills'))+
   card+summary+flags+(f.payer_split?'<p class="bh-note">Payers: '+esc(f.payer_split.first_name)+' '+esc(f.payer_split.first_percent)+'% / '+esc(f.payer_split.second_name)+' '+esc(100-f.payer_split.first_percent)+'%</p>':'')+notice()+
   primary+'<div id="bhFolioEditor"></div>'+
   '<section class="bh-guest-bill-activity"><h2>Bill details</h2>'+(activity||stateCard('Room and food charges will appear here.'))+'</section>'+advanced;
  root.BiteOwnerOperations?.decorateFolio(target,f,s,g);
  root.BiteHotelAccounts?.decorateFolio(target,f,s);
  const more=target.querySelector('[data-guest-more]');
  if(more&&!more.children.length)more.closest('details').remove();
  const guestOperations=target.querySelector('#biteGuestOperations');
  if(guestOperations){
   const disclosure=document.createElement('details');
   disclosure.className='bh-guest-advanced';
   const summary=document.createElement('summary');
   summary.textContent='Other services & refunds';
   target.append(disclosure);disclosure.append(summary,guestOperations);
   guestOperations.classList.remove('bh-panel');
  }
 }
 function renderFoodPicker(){
  const mount=$('bhFolioEditor');
  if(!mount||selectedFolio!==foodFolio)return;
  const f=data.folios.find(x=>x.id===foodFolio),s=data.stays.find(x=>x.id===f?.stay_id),room=data.rooms.find(x=>x.id===s?.room_id);
  const picked=foodMenu.filter(x=>(foodCart.get(x.id)||0)>0);
  const total=picked.reduce((sum,item)=>sum+(foodCart.get(item.id)||0)*Number(item.price),0);
  const rows=foodMenu.map(item=>{
   const qty=foodCart.get(item.id)||0;
   return '<div class="bh-guest-food-row" data-food-row="'+esc(item.name.toLocaleLowerCase())+'"><div><strong>'+esc(item.name)+'</strong><small>'+money(item.price)+'</small></div><div class="bh-guest-qty">'+btn('food-minus','−',item.id,qty===0?'disabled':'')+'<span aria-label="Quantity">'+qty+'</span>'+btn('food-plus','+',item.id)+'</div></div>';
  }).join('');
  mount.innerHTML='<section id="bhFoodPicker" class="bh-guest-food-picker"><div class="bh-food-picker-heading"><div><h2>Add food to Room '+esc(room?.number||'—')+'</h2><p>Menu se select karein. Payment checkout par hoga.</p></div>'+btn('food-close','Close')+'</div>'+
   '<label class="bh-field"><span>Find a dish</span><input type="search" data-bh-food-search placeholder="Search roti, paneer, tea…" value="'+esc(foodQuery)+'" autocomplete="off"></label>'+
   '<details class="bh-panel" data-bh-custom-food><summary>+ Custom food item</summary><div class="bh-form-grid">'+field('custom_food_name','Item name','text','','maxlength="120"')+field('custom_food_qty','Quantity','number',1,'min="1" max="999" step="1" inputmode="numeric"')+field('custom_food_price','Price per item (₹)','number','','min="0.01" max="99999999" step="0.01" inputmode="decimal"')+'</div>'+btn('food-custom-add','Add item')+'<p data-custom-food-error role="status"></p></details>'+
   '<div class="bh-guest-food-list">'+(rows||stateCard('No menu items. Add a custom food item above.'))+'</div>'+
   '<div class="bh-guest-food-bottom"><strong>'+picked.reduce((n,x)=>n+(foodCart.get(x.id)||0),0)+' items · '+money(total)+'</strong>'+
   btn('food-save','Add selected food to guest bill','',!picked.length?'disabled':'')+'</div>'+notice()+'</section>';
  const search=mount.querySelector('[data-bh-food-search]');
  if(search&&foodQuery)search.dispatchEvent(new Event('input',{bubbles:true}));
 }
 async function openFoodPicker(){
  const folioId=selectedFolio,propertyId=prop()?.id,restaurantId=ctx.getAccess().restaurantId;
  const folio=data.folios.find(x=>x.id===folioId),stay=data.stays.find(s=>s.id===folio?.stay_id);
  if(!folio||folio.status!=='open'||stay?.status!=='in_house'||!has('charge_to_room')||!restaurantId)throw Error('Guest must be checked in and Hotel + Restaurant room billing enabled.');
  if(!['owner','manager'].includes(prop().role))throw Error('Only an authorized restaurant-linked owner or manager can add menu food.');
  $('bhActionEditor')?.remove();
  const mount=$('bhFolioEditor');mount.innerHTML='<section class="bh-panel" role="status">Loading restaurant menu…</section>';
  const response=await ctx.sb.from('menu_items').select('id,name,price,category_id').eq('restaurant_id',restaurantId).eq('is_available',true).order('name');
  if(prop()?.id!==propertyId||selectedFolio!==folioId)return;
  if(response.error){mount.innerHTML='';throw response.error;}
  foodMenu=(response.data||[]).filter(x=>x.id&&x.name&&Number.isFinite(Number(x.price))&&Number(x.price)>=0);
  foodCart=new Map();foodFolio=folioId;foodQuery='';
  renderFoodPicker();
  $('bhFoodPicker')?.scrollIntoView({block:'nearest',behavior:'smooth'});
 }
 async function postFoodToBill(){
  if(!foodFolio||selectedFolio!==foodFolio)throw Error('Guest bill changed. Reopen the food menu.');
  const f=data.folios.find(x=>x.id===foodFolio),s=data.stays.find(x=>x.id===f?.stay_id),room=data.rooms.find(x=>x.id===s?.room_id);
  if(f?.status!=='open'||s?.status!=='in_house')throw Error('This guest is no longer checked in.');
  const items=foodMenu.filter(x=>(foodCart.get(x.id)||0)>0).map(x=>({name:x.name,quantity:foodCart.get(x.id),unit_price:Number(x.price)}));
  if(!items.length)throw Error('Choose at least one food item.');
  const total=items.reduce((n,x)=>n+Math.round(x.quantity*x.unit_price*100)/100,0);
  if(!root.confirm('Room '+(room?.number||'—')+' mein '+money(total)+' ka food add karna hai? Payment abhi record nahi hoga.'))return;
  const result=await command('room_pos',{folio_id:foodFolio,restaurant_id:ctx.getAccess().restaurantId,items,fulfilment:'served',service_note:'',channel:'POS - Counter',discount:0,discount_reason:''});
  foodFolio=null;foodCart=new Map();foodMenu=[];foodQuery='';
  $('bhFoodPicker')?.remove();
  try{await reload();const message=$('folios')?.querySelector('.bh-message');if(message)message.textContent='Food added to guest bill. Restaurant sale is linked once; collect money at checkout.';}
  catch(error){root.alert('Food was saved, but the bill refresh failed. Refresh this page; do not add the same food again. '+error.message)}
  return result;
 }
 function reportEntries(){const from=reportFrom||today(),to=reportTo||today();return data.entries.filter(e=>{const d=root.BiteOwner.day(e.created_at);return d>=from&&d<=to})}
 function renderReports(target){
  const picker=root.BiteV3Period;
  const chosen=picker?.normalize(hotelReportPeriod||(
   reportFrom&&reportTo?(reportFrom===reportTo?{mode:'day',day:reportFrom}:{mode:'range',from:reportFrom,to:reportTo}):
    {mode:'day',day:today()}),today());
  const from=chosen?.from||reportFrom||today(),to=chosen?.to||reportTo||today(),entries=reportEntries(),t=C.hotelTotals(entries),held=C.hotelTotals(data.entries.filter(e=>root.BiteOwner.day(e.created_at)<=to)).deposits,balance=data.folios.reduce((n,f)=>n+Number(f.totals?.balance||0),0);
  const methods=['Cash','UPI','Card','Bank Transfer','Other'].map(method=>({method,amount:entries.filter(e=>e.status==='confirmed'&&e.method===method).reduce((n,e)=>n+(['payment','advance','deposit_hold'].includes(e.kind)?Number(e.amount):['refund','deposit_return'].includes(e.kind)?-Number(e.amount):0),0)}));
  const expenses=data.expenses.filter(e=>e.expense_date>=from&&e.expense_date<=to).reduce((n,e)=>n+Number(e.amount),0);
  target.innerHTML=header('Hotel reports','Room and incidental charges, recorded collections and deposit liabilities stay separate.',btn('report-export','Export Excel'))+
   '<div id="bhReportPeriod" aria-label="Hotel report period"></div>'+
   '<div class="bh-metrics">'+[['Room charges (incl. tax)',money(t.room)],['Incidentals (incl. tax)',money(t.incidentals)],['Recorded collections',money(t.collections)],['Deposit held at end date',money(held)],['Pending in period',money(t.pending)],['Current folio balance',money(balance)]].map(([k,v])=>`<div class="bh-metric"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('')+'</div>'+
   `<p class="bh-note">${money(t.foodOnFolios)} food posted in this period references existing POS sales. Do not add it again to restaurant sales. Deposits and cash collections are not sales. These are ledger record dates and current verification states, not a bank settlement statement.</p>`+
   '<article class="bh-panel"><h2>Recorded money by method</h2>'+methods.map(m=>`<div class="bh-room-line"><strong>${m.method}</strong><span>${money(m.amount)}</span></div>`).join('')+`<p>Property expenses in period: ${money(expenses)}. Restaurant expenses stay in the existing restaurant reports.</p><p class="bh-note">Use the combined closing below to save a snapshot or explicitly lock the hotel and restaurant journals for a day. Online payment processing continues.</p></article>`+
   '<div id="bhOperationalReports"></div><article class="bh-panel"><h2>Recent audit activity</h2>'+data.audit.map(a=>`<div class="bh-room-line"><strong>${esc(a.action)}</strong><span>${esc(new Date(a.created_at).toLocaleString('en-IN'))}</span></div>`).join('')+(!data.audit.length?stateCard('No activity yet.'):'' )+'</article>';
  if(picker)picker.mount(target.querySelector('#bhReportPeriod'),{value:chosen,today,
   basis:'Hotel ledger: actual record date · Guest charges kept separate from receipts',
   isCurrent:()=>!!prop()?.id&&target.isConnected,
   onApply:async next=>{
    hotelReportPeriod=next;reportFrom=next.from;reportTo=next.to;
    renderReports(target);
   }});
  void loadOperationalReports().catch(showError);
 }
 let auditQuery='',auditBefore=null;
 async function loadOperationalReports(){
  const mount=$('bhOperationalReports'),p=prop(),from=reportFrom||today(),to=reportTo||today();if(!mount)return;
  mount.innerHTML=stateCard('Loading combined ledger…');
  const r=await ctx.sb.rpc('bite_property_report',{p_property:p.id,p_from:from,p_to:to});
  if(!mount.isConnected||prop()?.id!==p.id||from!==(reportFrom||today())||to!==(reportTo||today()))return;
  if(r.error){mount.innerHTML=stateCard('Combined report unavailable: '+r.error.message);return}
  const v=r.data;mount.innerHTML='<article class="bh-panel"><h2>Combined property ledger</h2><div class="bh-metrics">'+[['Room charges',v.room_revenue],['Incidentals',v.incidentals_revenue],['Food sales (source orders once)',v.food_revenue],['Total recorded sales',v.total_revenue],['Net drawer cash movement',v.cash_movement]].map(([k,n])=>'<div class="bh-metric"><span>'+esc(k)+'</span><strong>'+money(n)+'</strong></div>').join('')+'</div><p class="bh-note">Food transfers are collection references, not another sale. Deposit movements affect cash, not revenue. Gateway settlements remain in the existing payment reports.</p>'+v.methods.map(m=>'<div class="bh-room-line"><strong>'+esc(m.payment_method)+'</strong><span>'+money(m.net)+'</span></div>').join('')+(from===to&&['owner','manager'].includes(p.role)?btn('close-shift','Review combined closing'):'')+(v.closings||[]).map(c=>'<div class="bh-record"><div><strong>Closed '+esc(c.shift_date)+(c.locked?' · Journals locked':' · Snapshot')+'</strong><p>Expected '+money(c.expected_cash)+' · Counted '+money(c.counted_cash)+' · Difference '+money(c.difference)+'</p><p>'+esc(c.notes)+'</p>'+(from===to&&(c.lock_review||c.snapshot).source_hash!==v.source_hash?'<p class="bh-note">Entries changed after this snapshot. Review the later cash movements.</p>':'')+'</div></div>').join('')+'</article><form class="bh-panel bh-form" data-hotel-form="audit-search"><h2>Search audit history</h2>'+field('query','Action or entity identifier','search',auditQuery,'maxlength="100"')+'<button class="btn" type="submit">Search all history</button></form><div id="bhAuditResults"></div>';
 }
 async function searchAudit(more){
  const p=prop(),mount=$('bhAuditResults');if(!mount)return;
  const r=await ctx.sb.rpc('bite_unified_audit',{p_property:p.id,p_query:auditQuery,p_cursor:more?auditBefore:null});if(r.error)throw r.error;if(!mount.isConnected||p.id!==prop()?.id)return;
  mount.querySelector('[data-hotel-action=audit-more]')?.remove();if(!more)mount.replaceChildren();
  const rows=r.data?.rows||[];mount.insertAdjacentHTML('beforeend',rows.map(a=>'<article class="bh-record"><div><strong>'+esc(a.source||'Property')+' · '+esc(a.action)+'</strong><p>'+esc(a.actor_name||'Staff / system')+' · '+esc(new Date(a.created_at).toLocaleString('en-IN'))+'</p><small>'+esc(a.entity_id||'')+'</small></div></article>').join('')||stateCard('No matching actions.'));
  auditBefore=r.data?.next_cursor||null;if(auditBefore)mount.insertAdjacentHTML('beforeend',btn('audit-more','Load older actions'));
 }
 // Staging-only onboarding for the already created Abc property. No provider calls.
 async function renderStageOutletSetup(){
  const target=$('website-outlet-setup');
  if(!target||!stageAbcSetup())throw Error('Designated staging Owner required');
  const scope=identity(),pid=prop().id;
  const panel=document.createElement('section');panel.className='bh-panel';
  target.innerHTML=header('Restaurant outlet setup','Abc · staging only. Keep public listing and payments disabled.');
  target.append(panel);panel.textContent='Checking actual application…';
  const current=()=>stageAbcSetup()&&identity()===scope&&panel.isConnected&&target.classList.contains('active');
  try{
   const response=await ctx.sb.rpc('bite_website_outlet_setup_v1',{p_property:pid});
   if(!current())return;
   if(response.error)throw response.error;
   const s=response.data,a=s?.application;
   if(s?.version!==1||s.property_id!==pid||!Array.isArray(s.items)||typeof s.mapped!=='boolean'||a?.published===true)throw Error('Outlet setup response could not be verified.');
   const reloadButton=btn('stage-outlet-refresh','Refresh status');
   if(s.mapped){
    panel.innerHTML='<h2>Outlet mapped</h2><p>'+esc(a?.name)+' · approved, unpublished.</p><p>Reload the Owner workspace after the server-controlled Professional presentation is enabled. No live payment or public listing is activated here.</p>'+reloadButton;
    return;
   }
   if(!a){
    panel.innerHTML='<h2>1. Submit restaurant application</h2><p>Enter the actual details for this isolated test property. This submits for review only; it does not approve or publish.</p><form data-stage-outlet-form="application" class="bh-form">'+field('name','Restaurant name','text',prop().name,'required minlength="2" maxlength="120"')+field('city','City','text','','required maxlength="100"')+field('address','Address','text',prop().address||'','required minlength="3" maxlength="500"')+field('phone','Contact phone','tel',prop().phone||'','required minlength="10" maxlength="20"')+field('contact_person','Contact person (optional)','text','','maxlength="120"')+'<label class="bh-check"><input type="checkbox" required> I confirm these details and the isolated staging application.</label>'+notice()+'<button type="submit" class="btn">Submit for Admin review</button></form>'+reloadButton;
   }else if(a.status==='pending'){
    panel.innerHTML='<h2>2. Pending restaurant application</h2><p>'+esc(a.name)+' · Not published</p><p>Pickup: '+(a.pickup===true?'Enabled':'Not configured')+'. Confirm pickup readiness before separate Admin approval.</p><h3>Available menu items</h3>'+ (s.items.map(m=>'<p>'+esc(m.name)+' · '+money(m.price)+' · '+esc(m.dietary_type||'not specified')+(m.available?'':' · unavailable')+'</p>').join('')||'<p>No menu items yet.</p>')+'<form data-stage-outlet-form="menu" class="bh-form">'+field('name','Actual item name','text','','required maxlength="120"')+field('price','Price (₹)','number','','required min="0" max="999999.99" step="0.01"')+select('dietary_type','Food type',option('veg','Vegetarian')+option('egg','Egg')+option('nonveg','Non-vegetarian'),'required')+notice()+'<button type="submit" class="btn">Save menu item</button></form><p>When the menu and profile are ready, sign out and sign in with the existing separate Super Admin account. Approve only; do not publish.</p>'+reloadButton;
   }else{
    panel.innerHTML='<h2>Review status: '+esc(a.status)+'</h2><p>Do not create a second outlet. Review the existing application with the authorized Admin.</p>'+reloadButton;
   }
   const form=panel.querySelector('[data-stage-outlet-form]');if(!form)return;
   form.addEventListener('submit',async event=>{
    event.preventDefault();if(!current())return;
    const button=form.querySelector('button[type="submit"]'),msg=form.querySelector('.bh-message');
    if(button.disabled)return;button.disabled=true;activeWrites++;
    const raw=Object.fromEntries(new FormData(form));msg.textContent='Saving…';
    try{
     if(form.dataset.stageOutletForm==='application'){
      const payload={name:String(raw.name).trim(),city:String(raw.city).trim(),address:String(raw.address).trim(),phone:String(raw.phone).trim(),contact_person:String(raw.contact_person||'').trim()};
      if(!root.confirm('Submit this restaurant application for separate Admin review? No public listing or payment.')){msg.textContent='Cancelled.';return;}
      if(!current())return;
      const result=await command('outlet_application',payload);
      if(result?.confirmed!==true||result.status!=='pending'||!result.id)throw Error('Submission result unknown. Refresh status before retry.');
     }else{
      if(!a||a.status!=='pending'||a.published)throw Error('Pending application required.');
      const payload={name:String(raw.name).trim(),price:Number(raw.price),dietary_type:String(raw.dietary_type)};
      if(!payload.name||!Number.isFinite(payload.price)||payload.price<0||payload.price>999999.99||!['veg','egg','nonveg'].includes(payload.dietary_type))throw Error('Enter a valid menu item.');
      const key='bite_stage_pending_menu:'+scope+':'+a.id,signature=JSON.stringify(payload);
      let attempt=JSON.parse(localStorage.getItem(key)||'null');
      if(attempt&&attempt.signature!==signature)throw Error('Previous menu request pending. Restore the exact item details before retry.');
      if(!attempt){attempt={id:crypto.randomUUID(),signature};localStorage.setItem(key,JSON.stringify(attempt));}
      const result=await ctx.sb.rpc('bite_website_pending_menu_add_v1',{p_property:pid,p_restaurant:a.id,p_payload:payload,p_request:attempt.id});
      if(result.error){if(['42501','22023','P0001'].includes(result.error.code))localStorage.removeItem(key);throw result.error;}
      if(result.data?.confirmed!==true||result.data.restaurant_id!==a.id||!result.data.id)throw Error('Menu response unknown. Retry the same details.');
      localStorage.removeItem(key);
     }
     if(current())await renderStageOutletSetup();
    }catch(e){if(current())msg.textContent=e.message||'Request not confirmed. Refresh or retry the same details.';}
    finally{activeWrites=Math.max(0,activeWrites-1);button.disabled=false;}
   });
  }catch(e){if(current())panel.innerHTML='<p class="bh-message" role="status">'+esc(e.message||'Setup could not be verified.')+'</p>'+btn('stage-outlet-refresh','Retry status');}
 }
 function renderSetup(){
  if(!setupDraft){const p=prop();setupDraft={name:p?.name||'',business_type:p?.business_type||'restaurant',address:p?.address||'',phone:p?.phone||'',capabilities:[...(p?.configured_capabilities||p?.capabilities||C.defaults.restaurant)],tax_profile:p?.tax_profile||{reviewed:false}}}
  const d=setupDraft;
  $('business-modules').innerHTML=header('Business Modules','Existing menus, orders and financial history stay linked to their original records.',btn('new-property','＋ Add property'))+
   `<p class="bh-steps" aria-label="Setup progress">${['Business type','Details','Modules','Review & save'].map((s,i)=>`<span ${setupStep===i+1?'aria-current="step"':''}>${i+1} · ${s}</span>`).join('')}</p><form class="bh-panel bh-form" data-hotel-form="setup" data-step="${setupStep}">`+
   (setupStep===1?'<h2>Choose your business type</h2><div class="bh-type-grid">'+[['restaurant','Restaurant Only','Orders, POS and one menu catalogue'],['hotel','Hotel Only','Rooms, guest register and folios'],['hybrid','Hotel + Restaurant','One property with linked room charges']].map(([v,label,desc])=>`<label class="bh-type-card"><input type="radio" name="business_type" value="${v}" ${d.business_type===v?'checked':''} required><strong>${label}</strong><span>${desc}</span></label>`).join('')+'</div>':'')+
   (setupStep===2?'<h2>Business details</h2><div class="bh-form-grid">'+field('name','Property name *','text',d.name,'required maxlength="120"')+field('address','Address','text',d.address,'maxlength="500"')+field('phone','Contact phone','tel',d.phone,'maxlength="20"')+'</div><p class="bh-note">Rooms and rates are configured in Rooms. Restaurant menu and pricing remain in the existing Menu workspace.</p>':'')+
   (setupStep===3?'<h2>Module preview</h2><div class="bh-modules">'+C.defaults.hybrid.map(c=>`<label><input type="checkbox" name="capabilities" value="${c}" ${d.capabilities.includes(c)?'checked':''}><span>${esc(c.replaceAll('_',' '))}</span></label>`).join('')+'</div><h3>Tax configuration</h3><p class="bh-note">Confirm these settings with your accountant. No screenshot tax rates are applied automatically.</p><div class="bh-form-grid">'+field('gstin','GSTIN (if registered)','text',d.tax_profile.gstin||'','maxlength="15"')+field('room_rate','Room tax %','number',d.tax_profile.room_rate||0,'min="0" max="100" step="0.001"')+field('incidental_rate','Incidental tax %','number',d.tax_profile.incidental_rate||0,'min="0" max="100" step="0.001"')+'</div><label class="bh-check"><input type="checkbox" name="tax_reviewed" '+(d.tax_profile.reviewed?'checked':'')+'> Rates and tax registration reviewed for this property</label>':'')+
   (setupStep===4?`<h2>Review & save</h2><p><strong>${esc(d.name)}</strong> · ${esc(d.business_type)}</p><p>${esc(d.address)}</p><p>Enabled: ${esc(d.capabilities.map(c=>c.replaceAll('_',' ')).join(', '))}</p><p>Mobile: ${esc(C.tabs({...d,can_configure:true},restaurantAccess()).map(t=>t.label).join(' · '))}</p><p class="bh-note">The server blocks unsafe disabling while stays, balances, deposits, food orders or refunds are unresolved. No history is erased. Restaurant publication still uses its existing approval process.</p>`:'')+
   notice()+`<div class="bh-form-actions">${setupStep>1?btn('setup-back','Back'):''}<button type="submit" class="btn">${setupStep===4?'Save configuration':'Continue'}</button></div></form>`;
 }
 async function command(action,payload){
  if(navigator.onLine===false)throw Error('Offline. Draft stays on this device; this action has not been confirmed. Reconnect and retry.');
  const key='bite_property_request:'+identity()+':'+action+':'+(payload.id||payload.folio_id||'new');
  let attempt;try{attempt=JSON.parse(localStorage.getItem(key)||'null')}catch{throw Error('Saved request unreadable. Contact support before repeating this action.')}
  const canonical=value=>JSON.stringify((function sort(v){return Array.isArray(v)?v.map(sort):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sort(v[k])])):v})(value));
  const signature=canonical(payload);
  if(attempt&&canonical(JSON.parse(attempt.signature))!==signature)throw Error('Pichhla request verification pending hai. Wahi details restore karke Retry karein.');
  if(!attempt){attempt={id:crypto.randomUUID(),signature};try{localStorage.setItem(key,JSON.stringify(attempt))}catch{throw Error('Safe retry storage unavailable. Action was not sent.')}}
  try{
   activeWrites++;
   const response=action.startsWith('front_desk_')?
    await ctx.sb.rpc('bite_front_desk_command',{p_property:prop().id,p_action:action.slice('front_desk_'.length),p_payload:payload,p_request:attempt.id}):
    action==='reserve'&&payload.checkin_deposit?
    await ctx.sb.rpc('bite_booking_with_deposit',{p_property:prop().id,p_booking_kind:'single',p_payload:payload,p_request:attempt.id}):
    await ctx.sb.rpc('bite_property_command',{p_property:prop().id,p_action:action,p_payload:payload,p_request:attempt.id});
   if(response.error){if(['P0001','42501','P0002'].includes(response.error.code)||/^(22|23)/.test(response.error.code||''))localStorage.removeItem(key);throw response.error}
   localStorage.removeItem(key);return response.data;
  }catch(error){const failure=Error(error.message||'Response unknown. Same details ke saath retry karein; action dobara na banayein.');if(error.details)failure.details=error.details;throw failure}finally{activeWrites=Math.max(0,activeWrites-1)}
 }
 function showError(error){const active=document.querySelector('.page.active');const msg=active?.querySelector('.bh-message');if(msg)msg.textContent=error.message||String(error);else root.alert(error.message||String(error))}
 function editor(html){const page=document.querySelector('.page.active');const mount=page?.querySelector('#bhFolioEditor')||page;const old=$('bhActionEditor');old?.remove();const box=document.createElement('div');box.id='bhActionEditor';box.className='bh-panel';box.innerHTML=html;mount.append(box);box.scrollIntoView({block:'nearest',behavior:'smooth'});box.querySelector('input,select,button')?.focus()}
 function entryForm(action,entryId=''){
  if(action==='payment'){
   const f=data.folios.find(x=>x.id===selectedFolio),due=Number(f?.totals?.balance||0);
   if(!f||f.status!=='open'||due<=0)throw Error('There is no unpaid guest bill to collect.');
   editor('<form class="bh-form bh-guest-payment-form" data-hotel-form="entry" data-action="payment"><h2>Record guest payment</h2><p>Enter only the money actually received.</p>'+
    field('amount','Amount received (₹)','number',due.toFixed(2),'required min="0.01" max="'+due.toFixed(2)+'" step="0.01" inputmode="decimal"')+
    select('method','Paid using',['Cash','UPI','Card','Bank Transfer','Other'].map(x=>option(x,x)).join(''))+
    field('description','Note','text','Guest bill payment','required maxlength="250"')+
    field('reference','Payment reference (optional)','text','','maxlength="100"')+
    '<p class="bh-note">Cash is recorded here. UPI, card and bank transfer need receipt verification by owner / manager before checkout. No online payment is initiated on this screen.</p>'+notice()+
    '<div class="bh-actions">'+btn('close-editor','Cancel')+'<button class="btn" type="submit">Save received payment</button></div></form>');
   root.BiteHotelAccounts?.decoratePayment($('bhActionEditor')?.querySelector('form'));
   return;
  }
  const labels={charge:'Add incidental charge',payment:'Guest payment',deposit_hold:'Record held deposit',deposit_return:'Record returned deposit',deposit_apply:'Apply held deposit to bill',discount:'Authorized discount',refund:'Record credit refund already returned',reverse:'Reverse incorrect charge',payment_confirm:'Verify bank receipt',payment_void:'Mark pending transfer not received'};
  editor(`<form class="bh-form" data-hotel-form="entry" data-action="${esc(action)}" data-entry-id="${esc(entryId)}"><h2>${labels[action]}</h2>${!['reverse','payment_confirm','payment_void'].includes(action)?field('amount','Amount (₹) *','number','','required min="0.01" step="0.01" inputmode="decimal"'):''}${field('description','Description / reason *','text','','required maxlength="250"')}${['payment','deposit_hold','deposit_return','refund'].includes(action)?select('method','Collection / return method',['Cash','UPI','Card','Bank Transfer','Other'].map(m=>option(m,m)).join('')):''}${field('reference',action==='payment_confirm'?'Verified bank/provider reference *':'Reference (optional)','text','',action==='payment_confirm'?'required maxlength="100"':'maxlength="100"')}<p class="bh-note">UPI, card and bank receipts stay Pending until the owner/manager verifies receipt. This records front-desk transactions; it does not charge a card or trigger a gateway refund.</p>${notice()}<div class="bh-actions">${btn('close-editor','Cancel')}<button class="btn" type="submit">Confirm</button></div></form>`);
  root.BiteHotelAccounts?.decoratePayment($('bhActionEditor')?.querySelector('form'));
  try{const pending=JSON.parse(localStorage.getItem('bite_property_request:'+identity()+':'+action+':'+(entryId||selectedFolio))||'null');if(pending){const values=JSON.parse(pending.signature),form=$('bhActionEditor').querySelector('form');for(const key of ['amount','description','reference','method'])if(form.elements[key]&&values[key]!=null)form.elements[key].value=values[key];form.querySelector('.bh-message').textContent='Previous response unconfirmed. Details restored; Retry uses the same request.'}}catch{}
 }
 async function handleClick(event){
  const b=event.target.closest('[data-hotel-action]');if(!b||b.disabled)return;
  const {hotelAction:action,id}=b.dataset;b.disabled=true;
  try{
   if(action==='route'||action==='retry')await ctx.navigate(id);
   else if(action==='stage-outlet-refresh'){await renderStageOutletSetup()}
   else if(action==='modules'){setupDraft=null;setupStep=1;await ctx.navigate('business-modules')}
   else if(action==='register')await ctx.navigate('hotel-register');
   else if(action==='report-export'){const rows=[['Date','Entry','Category','Description','Amount','Tax','Status','Method','Reference'],...reportEntries().map(e=>[root.BiteOwner.day(e.created_at),e.kind,e.category,e.description,Number(e.amount),Number(e.tax_amount||0),e.status,e.method||'',e.reference||''])];root.BiteExports.download(root.BiteExports.workbook(rows),'bite-hotel-ledger-'+(reportFrom||today())+'.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}
   else if(action==='audit-more'){await searchAudit(true)}
   else if(action==='close-shift'){
    const date=reportFrom||today(),r=await ctx.sb.rpc('bite_property_report',{p_property:prop().id,p_from:date,p_to:date});if(r.error)throw r.error;
    editor(`<form class="bh-form" data-hotel-form="close-shift"><h2>Combined closing snapshot · ${esc(date)}</h2><input type="hidden" name="shift_date" value="${esc(date)}"><input type="hidden" name="source_hash" value="${esc(r.data.source_hash)}">${field('opening_cash','Combined opening cash','number',0,'required min="0" step="0.01"')}${field('counted_cash','Combined counted cash','number','','required min="0" step="0.01"')}${field('notes','Difference / shift notes','text','','maxlength="500"')}<p>Recorded cash movement: ${money(r.data.cash_movement)}. Expected = opening + movement. Deposits are liabilities, not revenue.</p><p class="bh-note">This creates one immutable combined closing snapshot. Choose a snapshot for review only, or lock hotel and restaurant journals for this date. A lock cannot be undone here; record corrections on a later open day. Online payment activation continues.</p><label class="bh-check"><input type="checkbox" name="lock_journals"> Lock hotel and restaurant journals for this date</label>${notice()}<button class="btn" type="submit">Review & record closing</button></form>`);
   }
   else if(action==='split-bill'){
    const f=data.folios.find(f=>f.id===id),v=f.payer_split||{};editor(`<form class="bh-form" data-hotel-form="split-bill"><h2>Split itemized payer statements</h2>${field('first_name','First payer name','text',v.first_name||'','required maxlength="120"')}${field('second_name','Second payer name','text',v.second_name||'','required maxlength="120"')}${field('first_percent','First payer share (%)','number',v.first_percent||50,'required min="0.01" max="99.99" step="0.01"')}<p class="bh-note">Each charge is partitioned in paise; the second payer receives the remainder. After settlement, print both itemized statements. Collections remain on the original folio; these are not separate payment receipts.</p>${notice()}<button class="btn" type="submit">Save payer split</button></form>`);
   }
   else if(action==='split-preview')printStatement(selectedFolio,Number(id));
   else if(action==='group-booking'){
    editor(`<form class="bh-form" data-hotel-form="group"><h2>Group reservation</h2>${field('name','Group name *','text','','required maxlength="120"')}${select('guest_id','Shared payer / lead guest',option('','New lead guest')+data.guests.map(g=>option(g.id,g.full_name+' · '+g.phone)).join(''))}<div class="bh-form-grid">${field('full_name','New lead guest name','text','','maxlength="120"')}${field('phone','New lead guest phone','tel','','maxlength="20"')}${field('arrival','Arrival *','date',today(),'required')}${field('departure','Departure *','date',datePlus(1),'required')}</div><h3>Rooms & occupancy</h3>${field('package_rent','Total rent for all rooms & nights (before applicable GST, optional)','number','','min="0" step="0.01" inputmode="decimal"')}<p class="bh-note">Enter package rent to split across selected rooms, or leave blank and enter each nightly rate. Review the exact allocation before saving.</p>${data.rooms.filter(r=>r.active&&r.housekeeping!=='blocked').map(r=>`<div class="bh-panel"><label class="bh-check"><input type="checkbox" name="room_ids" value="${esc(r.id)}"> Room ${esc(r.number)}</label><div class="bh-form-grid">${field('adults_'+r.id,'Adults in this room','number',1,'min="1" max="20"')}${field('children_'+r.id,'Children in this room','number',0,'min="0" max="20"')}${field('rate_'+r.id,'Agreed room rent / night (₹)','number','','min="0" step="0.01"')}</div></div>`).join('')}<p class="bh-note">All rooms reserve together, or none do. Each room keeps its own folio and invoice linked to this shared payer. Check rooms in individually after readiness inspection.</p>${notice()}<div class="bh-actions">${btn('close-editor','Cancel')}<button type="submit" class="btn">Reserve selected rooms</button></div></form>`);
   }
   else if(action==='reservation-new'){
    if(!has('guest_register'))throw Error('Check-in permission is required.');
    const filter=$('reservations')?.querySelector('[data-hotel-form="reservation-availability"]');
    const from=filter?.elements.availability_from.value||today(),to=filter?.elements.availability_to.value||datePlus(1);
    if(!root.BiteCheckinGuard?.validDate(from)||!root.BiteCheckinGuard.validDate(to)||from<today()||to<=from)throw Error('Choose valid future stay dates first.');
    const before=identity();await ctx.navigate('hotel-register');if(before!==identity())return;
    const form=$('bhCheckinForm');if(!form||form.inert||form.dataset.stayId||$('hotel-register').querySelector('.ha-draft-choice')){if(form)form.querySelector('.bh-message').textContent='An existing draft needs your decision before starting a reservation.';return}
    if(form.elements.mode){form.elements.mode.value='reserve';form.elements.arrival.value=from;form.elements.departure.value=to;root.BiteCheckinGuard?.rooms(form);form.querySelector('.bh-message').textContent='Reservation for '+from+' to '+to+'. No room is booked until confirmation.';}
   }
   else if(action==='reservation-advance'){
     const scope=identity(),fresh=await reload(false);if(!fresh||scope!==identity()||!$('reservations')?.classList.contains('active'))return;
     showReservationAdvance(id);
   }
   else if(action==='reservation-documents'){
     if(!canOpenReservationDocuments(id)||root.BiteGuestDocuments.busy())throw Error('Guest document access is required.');
     const scope=identity(),fresh=await reload(false);if(!fresh||scope!==identity()||!$('reservations')?.classList.contains('active'))return;
     if(!canOpenReservationDocuments(id))throw Error('Reservation or document access has changed.');
     await root.BiteGuestDocuments.open(reservationDocumentGuest(data,prop(),id));
   }
   else if(action==='booking-welcome'){
     if(!has('reservations')||!['owner','manager'].includes(prop()?.role))throw Error('Reservation access required.');
     const scope=identity(),fresh=await reload(false);if(!fresh||scope!==identity()||!$('reservations')?.classList.contains('active'))return;
     if(!has('reservations'))throw Error('Reservation access required.');
     showBookingWelcome(bookingWelcome(data,prop(),id),id);
   }
   else if(action==='booking-advance-receipt'){
     if(!has('reservations')||!has('folios')||!['owner','manager'].includes(prop()?.role))throw Error('Booking payment access is required.');
     const scope=identity();const fresh=await reload(false);if(!fresh||scope!==identity()||!$('reservations')?.classList.contains('active'))return;
     if(!has('reservations')||!has('folios'))throw Error('Booking payment access is required.');
     showReservationReceipt(reservationReceipt(data,prop(),id));
    }
    else if(action==='reservation-filter'){
    if(!['upcoming','arrivals','cancelled','all'].includes(id))throw Error('Choose a valid reservation view.');
    reservationView=id;renderPage('reservations');
   }
   else if(action==='clear-room-filters'){
    roomFilters={floor:'',type:''};renderPage('rooms');
   }
   else if(action==='room-details'){
    const room=data.rooms.find(r=>r.id===id);if(!room||!has('hotel_rooms')||!workspaceReady)throw Error('Room data is not available. Reload the Rooms board.');
    editor(roomDetailMarkup(room));
   }
   else if(action==='room-detail-checkin'){
    const room=data.rooms.find(r=>r.id===id);
    if(!room||!has('guest_register')||roomState(room)!=='ready')throw Error('This room is not available for your check-in access. Refresh Rooms and choose another.');
    const hasPending=pendingRegistration().length>0;
    await ctx.navigate('hotel-register');
    const form=$('bhCheckinForm');
    if(form&&!hasPending&&!form.dataset.stayId&&!form.elements.full_name?.value?.trim()&&!form.elements.phone?.value?.trim()&&form.elements.room_id&&
       [...form.elements.room_id.options].some(option=>option.value===id)){
     form.elements.room_id.value=id;
     form.elements.room_id.dispatchEvent(new Event('change',{bubbles:true}));
    }
   }
   else if(action==='room-detail-food'||action==='room-detail-extra'){
    const folio=data.folios.find(f=>f.id===id),stay=data.stays.find(s=>s.id===folio?.stay_id);
    if(!folio||folio.status!=='open'||stay?.status!=='in_house'||!has('folios'))throw Error('This active guest bill is no longer available. Reopen Rooms.');
    if(!['owner','manager','receptionist'].includes(prop().role))throw Error('You cannot add charges to this bill.');
    selectedFolio=id;
    await ctx.navigate('folios');
    if(action==='room-detail-food')await openFoodPicker();
    else entryForm('charge');
   }
   else if(action==='room-guest'){const st=data.stays.find(st=>st.id===id),bf=data.folios.find(bf=>bf.stay_id===st?.id);if(bf){selectedFolio=bf.id;await ctx.navigate('folios')}}
   else if(action==='add-guest-room'){const st=data.stays.find(st=>st.id===id);if(!st)return;await ctx.navigate('hotel-register');renderRegister(st.guest_id);const form=$('bhCheckinForm');root.BiteHotelBilling?.linkRoom(form,st);}
   else if(action==='folio'){selectedFolio=id;await ctx.navigate('folios')}
   else if(action==='folio-list'){selectedFolio=null;foodFolio=null;renderFolios()}
   else if(action==='original-pos')await openOriginalPOS(id,b);
   else if(action==='food-menu')await openFoodPicker();
   else if(action==='food-custom-add'){const panel=b.closest('[data-bh-custom-food]'),msg=panel?.querySelector('[data-custom-food-error]');if(!panel||!msg||!foodFolio||selectedFolio!==foodFolio||!['owner','manager'].includes(prop()?.role)||!has('charge_to_room'))throw Error('Open an active guest bill first.');const name=panel.querySelector('[name=custom_food_name]').value.trim(),qty=Number(panel.querySelector('[name=custom_food_qty]').value),price=Number(panel.querySelector('[name=custom_food_price]').value);if(!name||name.length>120||!Number.isInteger(qty)||qty<1||qty>999||!Number.isFinite(price)||price<=0||price>99999999||Math.abs(price*100-Math.round(price*100))>0.00001){msg.textContent='Enter item name, quantity and a valid price.';return}const customId='custom-'+crypto.randomUUID();foodMenu.push({id:customId,name,price:Math.round(price*100)/100});foodCart.set(customId,qty);foodQuery='';renderFoodPicker()}
   else if(action==='food-plus'||action==='food-minus'){if(!foodMenu.some(x=>x.id===id))throw Error('Dish not found. Reopen menu.');const old=foodCart.get(id)||0,next=Math.max(0,Math.min(999,old+(action==='food-plus'?1:-1)));if(next)foodCart.set(id,next);else foodCart.delete(id);renderFoodPicker()}
   else if(action==='food-close'){foodFolio=null;foodMenu=[];foodCart=new Map();$('bhFoodPicker')?.remove()}
   else if(action==='food-save')await postFoodToBill();
   else if(action==='resume-register'){const raw=await resolveRegistration(false),stay=data.stays.find(s=>s.id===raw.fields.stay_id);if(stay&&['in_house','checked_out'].includes(stay.status)){localStorage.removeItem('bite_register_draft:'+identity());await finishRegistration(data.folios.find(f=>f.stay_id===stay.id)?.id,'Guest entry already saved.')}else renderRegister('',true)}
   else if(action==='fresh-register'){if(pendingRegistration().length)await resolveRegistration(true);localStorage.removeItem('bite_register_draft:'+identity());renderRegister()}
   else if(action==='room-release'){await command('room_status',{id,status:'ready'});$('bhActionEditor')?.remove();await refreshRegistration($('bhCheckinForm'))}
   else if(action==='guest-use'){await ctx.navigate('hotel-register');renderRegister(id)}
   else if(action==='save-draft'){const f=$('bhCheckinForm');f.querySelector('.bh-message').textContent=persistDraft(f)?'Draft saved on this device. Not checked in.':'Draft could not be saved.'}
   else if(action==='close-editor')$('bhActionEditor')?.remove();
   else if(action==='revoke-member'){const m=data.members.find(m=>m.user_id===id);if(m&&root.confirm('Revoke '+(m.email||m.display_name)+' access to this property now?')){const r=await ctx.sb.rpc('bite_save_staff_access',{p_property:prop().id,p_user:id,p_email:m.email||'',p_role:m.role,p_active:false,p_permissions:m.permissions||[]});if(r.error)throw r.error;await reload();const active=document.querySelector('.page.active')?.id;if(active==='hr'&&!restaurantAccess())renderStaffAccess($('hr'));else await augmentPage('hr')}}
   else if(action==='entry')entryForm(id);
   else if(action==='reverse'||action==='verify-payment')entryForm(action==='reverse'?'reverse':'payment_confirm',id);
   else if(action==='void-payment')entryForm('payment_void',id);
   else if(action==='checkout'){
    if(!root.confirm('Guest ka bill aur payment check kar liya? Ab checkout karke final bill save karein?'))return;
    await command('checkout',{folio_id:id});await reload();renderFolios();
   }else if(action==='checkin'){
    if(!has('guest_register'))throw Error('Check-in permission is required.');
    const before=identity(),fresh=await reload(false);if(before!==identity()||!fresh)return;
    const stay=data.stays.find(s=>s.id===id&&s.status==='reserved');if(!stay)throw Error('Reservation no longer available. Refresh the list.');
    await ctx.navigate('hotel-register');if(before!==identity()||!$('hotel-register')?.classList.contains('active'))return;
    const form=$('bhCheckinForm');if(!form||form.inert||form.dataset.stayId||$('hotel-register').querySelector('.ha-draft-choice')||pendingRegistration().length){if(form)form.querySelector('.bh-message').textContent='Resolve the earlier draft before opening another reservation.';return;}
    renderRegister('',false,id);
   }
   else if(action==='preview'){if(root.BiteHotelBilling)await root.BiteHotelBilling.preview(id);else printStatement(id);}
   else if(action==='share')await shareStatement(id);
   else if(action==='setup-back'){setupStep=Math.max(1,setupStep-1);renderSetup()}
   else if(action==='new-property')editor(`<form class="bh-form" data-hotel-form="property"><h2>Add property</h2>${field('name','Property name *','text','','required maxlength="120"')}${select('type','Business type',option('hotel','Hotel Only')+option('hybrid','Hotel + Restaurant')+option('restaurant','Restaurant Only'))}<p class="bh-note">A new restaurant needs its existing Admin approval and verified outlet association before restaurant POS or marketplace access is available.</p>${notice()}<div class="bh-actions">${btn('close-editor','Cancel')}<button type="submit" class="btn">Create property</button></div></form>`);
   else if(action==='new-room'||action==='edit-room'){
    const r=data.rooms.find(r=>r.id===id)||{};
    editor(`<form class="bh-form" data-hotel-form="room" data-room-id="${esc(r.id||'')}"><h2>${r.id?'Edit room':'Add room'}</h2><div class="bh-form-grid">${field('number','Room number *','text',r.number||'','required maxlength="20"')}${field('room_type','Room type *','text',r.room_type||'Deluxe','required maxlength="60"')}${field('floor','Floor','text',r.floor||'','maxlength="30"')}${select('active','Availability',option('true','Active',r.active!==false)+option('false','Deactivate',r.active===false))}</div>${notice()}<div class="bh-actions">${btn('close-editor','Cancel')}<button class="btn" type="submit">Save room</button></div></form>`);
   }else if(action==='room-privacy'){
    if(!housekeepingVisible())throw Error('Housekeeping is off. Enable it in Settings before using cleaning controls.');
    const r=data.rooms.find(r=>r.id===id);editor(`<form class="bh-form" data-hotel-form="room-privacy" data-room-id="${esc(id)}"><h2>Guest privacy & stayover service</h2><label class="bh-check"><input name="do_not_disturb" type="checkbox" ${r.do_not_disturb?'checked':''}> Do Not Disturb</label><label class="bh-check"><input name="cleaning_requested" type="checkbox" ${r.cleaning_requested?'checked':''}> Stayover cleaning requested</label>${field('note','Guest / service note','text',r.status_note||'','maxlength="250"')}<p>DND prevents starting cleaning until permission is confirmed and DND is cleared.</p>${notice()}<button type="submit" class="btn">Save guest preference</button></form>`);
   }else if(action==='room-status'){
    if(!housekeepingVisible())throw Error('Housekeeping is off. Enable it in Settings to manage room readiness.');
    editor(`<form class="bh-form" data-hotel-form="room-status" data-room-id="${esc(id)}"><h2>Update room status</h2>${select('status','Status',['dirty','cleaning',...(['owner','manager','receptionist'].includes(prop().role)?['ready']:[]),...(['owner','manager'].includes(prop().role)?['blocked']:[])].map(s=>option(s,s)).join(''))}${field('note','Reason / cleaning note','text','','maxlength="250"')}${notice()}<div class="bh-actions">${btn('close-editor','Cancel')}<button class="btn" type="submit">Update status</button></div></form>`);
   }else if(action==='reservation-modify'){
    if(!has('reservations'))throw Error('Reservation access required.');
    const s=data.stays.find(x=>x.id===id&&x.status==='reserved');if(!s)throw Error('Reservation is no longer active.');
    editor(`<form class="bh-form" data-hotel-form="reservation-modify" data-stay-id="${esc(id)}"><h2>Modify reservation</h2><p>Room ${esc(data.rooms.find(r=>r.id===s.room_id)?.number||'—')} · ${esc(s.arrival)} → ${esc(s.departure)}</p><div class="bh-form-grid">${field('arrival','New arrival','date',s.arrival,'required')}${field('departure','New checkout','date',s.departure,'required')}${select('room_id','Room',option('','Choose room')+data.rooms.filter(r=>r.active&&r.housekeeping!=='blocked').map(r=>option(r.id,r.number+' · '+r.room_type,r.id===s.room_id)).join(''),'required')}</div><p class="bh-note">Review the server price and availability before changing this room reservation. The original agreed rate is retained. No new payment or refund is sent.</p>${notice()}<div class="bh-actions">${btn('close-editor','Back')}<button class="btn" type="submit">Review price & availability</button></div></form>`);
   }else if(action==='stay-options'){
    const s=data.stays.find(s=>s.id===id);if(!s)return;
    const f=data.folios.find(f=>f.stay_id===id&&f.status==='open');
    editor(`<form class="bh-form" data-hotel-form="stay data-stay-id="${esc(id)}"><h2>Manage stay</h2>${s.status==='in_house'&&f?`<div class="bh-actions">${btn('early-checkout','Guest left early',f.id)}${canCancelCheckin(s,f)?btn('cancel-checkin','Cancel mistaken check-in',s.id):''}</div>`:''}${select('action','Action',(s.status==='in_house'?option('extend','Extend stay')+option('move','Move room'):option('cancel','Cancel reservation')+option('no_show','Mark no-show')))}${field('departure','New departure (for extension)','date',datePlus(2))}${['owner','manager'].includes(prop().role)&&s.status==='in_house'?field('nightly_rate','Extension nightly rate (₹)','number',s.nightly_rate,'min="0" step="0.01"'):''}${select('room_id','New room (for move)',option('','Choose')+data.rooms.filter(r=>r.active&&r.id!==s.room_id).map(r=>option(r.id,r.number+' · '+roomState(r))).join(''))}<p class="bh-note">Extension uses the displayed agreed rate; only a manager can authorize a new rate for added nights. Advances/deposits must be resolved before cancellation.</p>${notice()}<div class="bh-actions">${btn('close-editor','Cancel')}<button class="btn" type="submit">Review & apply</button></div></form>`);
   }else if(action==='early-checkout'){
    const f=data.folios.find(x=>x.id===id&&x.status==='open'),stay=data.stays.find(s=>s.id===f?.stay_id);
    if(stay?.status!=='in_house'||!has('folios'))throw Error('Open an active stay to review its departure.');
    const scope=identity();selectedFolio=f.id;await ctx.navigate('folios');
    if(scope!==identity()||selectedFolio!==f.id||!$('folios')?.classList.contains('active'))return;
    editor('<section class="bh-form"><h2>Guest left early</h2><p>Review room charges and any unused-night credit, then resolve pending receipts, deposits and refunds before checkout.</p><div class="bh-actions">'+
     (stay.policy_snapshot?.reviewed&&['owner','manager'].includes(prop().role)?'<button type="button" class="btn secondary" data-ops-action="policy-review" data-id="'+esc(f.id)+'">Review checkout policy</button>':'')+
     (root.BiteOwnerAccess?.can('checkout')!==false?'<button type="button" class="btn" data-ha-action="checkout" data-id="'+esc(f.id)+'">Continue to checkout</button>':'')+'</div></section>');
   }else if(action==='cancel-checkin'){
    const stay=data.stays.find(s=>s.id===id),folio=data.folios.find(f=>f.stay_id===id);
    if(!canCancelCheckin(stay,folio))throw Error('Review the Guest Bill and use early checkout for this stay.');
    const room=data.rooms.find(r=>r.id===stay.room_id);
    editor('<form class="bh-form" data-hotel-form="cancel-checkin" data-stay-id="'+esc(id)+'"><h2>Cancel mistaken check-in</h2><p>Room '+esc(room?.number||'—')+'. The register will keep the cancellation. Unpaid room charges will be reversed and the room will be marked for inspection.</p>'+
     field('reason','Reason for cancellation','text','','required minlength="3" maxlength="250"')+notice()+
     '<div class="bh-actions">'+btn('close-editor','Back')+'<button type="submit" class="btn">Confirm cancellation</button></div></form>');
   }else if(action==='edit-guest'){
    openGuestEditor(id);
   }
  }catch(e){showError(e)}finally{b.disabled=false}
 }
 function canCancelCheckin(stay,folio){
  return stay?.status==='in_house'&&stay.booking_source!=='external_booking'&&
   !!stay.checked_in_at&&root.BiteOwner.day(new Date(stay.checked_in_at))===today()&&folio?.status==='open'&&
   has('folios')&&has('guest_register')&&['owner','manager'].includes(prop()?.role)&&root.BiteOwnerAccess?.can('stay_manage')!==false&&
   !data.entries.some(entry=>entry.folio_id===folio.id&&(entry.status!=='confirmed'||entry.category!=='room'||!['charge','reversal'].includes(entry.kind)||entry.source_order_id))&&
   !(data.refund_requests||[]).some(refund=>refund.folio_id===folio.id)&&
   !(data.tasks||[]).some(task=>task.stay_id===stay.id&&task.kind==='room_service');
 }
 const guestDetailsFields=new Map([
  ['full_name',['Guest name','text','required maxlength="120"']],
  ['phone',['Mobile','tel','required minlength="7" maxlength="20"']],
  ['country',['Country','text','required maxlength="60"']],
  ['email',['Email','email','maxlength="120"']],
  ['address',['Permanent address','text','maxlength="500"']],
  ['id_type',['ID type','text','maxlength="40"']],
  ['id_last4',['ID last 4','text','maxlength="4"']]
 ]);
 function openGuestEditor(id,stayId=''){
    if(!has('guest_register')||root.BiteOwnerAccess?.can('guest_entry')===false)throw Error('Guest entry permission is required.');
    const g=data.guests.find(g=>g.id===id);if(!g)throw Error('Guest profile is unavailable. Refresh the register.');
    const stay=stayId?data.stays.find(s=>s.id===stayId&&s.guest_id===id):null;
    if(stayId&&!stay)throw Error('Stay is unavailable. Refresh the register.');
    const snapshot=stay?.registration?.guest_snapshot??null,values={...g,...snapshot};
    editor(`<form class="bh-form" data-hotel-form="${stay?'register-correction':'guest'}" data-guest-id="${esc(id)}" data-stay-id="${esc(stayId)}"><h2>${stay?'Correct this register entry':'Correct saved guest profile'}</h2><p>${stay?'The correction applies to this stay’s register only. Use Edit guest profile to correct future bookings and draft invoices.':'These details are used for future check-ins. Existing register entries with a snapshot and issued invoices keep their saved details.'}</p>${[...guestDetailsFields].map(([key,[label,type,attributes]])=>field(key,label,type,values[key]??'',attributes)).join('')}${stay?field('reason','Reason for correction','text','','required minlength="3" maxlength="250"'):''}${notice()}<div class="bh-actions">${btn('close-editor','Cancel')}<button class="btn" type="submit">Save correction</button></div></form>`);
    if(stay)$('bhActionEditor').querySelector('form').__expectedGuestSnapshot=snapshot;
 }
 async function handleSubmit(event){
  const form=event.target.closest('[data-hotel-form]');if(!form)return;event.preventDefault();
  if(form.dataset.hotelForm==='register'&&form.__haSteps?.advance())return;
  const button=form.querySelector('button[type="submit"]');if(button.disabled)return;button.disabled=true;
  const f=Object.fromEntries(new FormData(form)),type=form.dataset.hotelForm;const message=form.querySelector('.bh-message');if(message)message.textContent='Saving…';
  if(type==='register'){form.inert=true;form.setAttribute('aria-busy','true');if(message)message.textContent=form.dataset.reviewed==='true'?'Checking booking status…':'Checking room availability…'}
  try{
   if(type==='reservation-advance'){
    const scope=identity(),fresh=await reload(false);if(!fresh||scope!==identity()||!form.isConnected||!$('reservations')?.classList.contains('active'))return;
    const room=reservationAdvanceRoom(form.dataset.stayId);
    if(room.folioId!==form.dataset.folioId)throw Error('Booking has changed. Reopen the reservation.');
    const amount=Number(f.amount),cents=Math.round(amount*100);
    if(!Number.isSafeInteger(cents)||cents<=0||Math.abs(cents-amount*100)>0.00001||!['Cash','UPI','Card','Bank Transfer','Other'].includes(f.method))throw Error('Enter a valid received amount and method.');
    const pendingKey='bite_property_request:'+scope+':payment:'+room.folioId;
    if(!localStorage.getItem(pendingKey)&&cents>Math.round(room.remaining*100))throw Error('Advance exceeds the remaining room amount.');
    if(!root.confirm('Record '+money(amount)+' for Room '+room.room+' using '+f.method+'? Only record money actually received.'))return;
    if(scope!==identity()||!form.isConnected)return;
    await command('payment',{...f,folio_id:room.folioId,amount});
    if(scope!==identity())return;await reload(false);
    if(scope!==identity()||!$('reservations')?.classList.contains('active'))return;
    renderPage('reservations');const status=document.createElement('p');status.className='bh-note';status.setAttribute('role','status');status.textContent=['UPI','Card','Bank Transfer'].includes(f.method)?'Advance recorded. Verify the bank receipt in Guest Bills before issuing the receipt.':'Advance recorded. Open Advance receipt to review and print.';$('reservations').prepend(status);return;
   }
   if(type==='reservation-availability'){
    const before=identity(),from=f.availability_from,to=f.availability_to,type=f.availability_type||'';
    reservationAvailability(data.rooms,data.stays,from,to,today(),prop(),type);
    const fresh=await reload(false);if(before!==identity()||!form.isConnected||!$('reservations')?.classList.contains('active'))return;
    if(!fresh)throw Error('Availability refresh was interrupted. Please try again.');
    reservationPeriod={from,to,type,opened:true};renderPage('reservations');return;
   }else if(type==='audit-search'){auditQuery=f.query||'';auditBefore=null;await searchAudit(false)}else if(type==='report-filter'){root.BiteOwner.range(f.from,f.to);reportFrom=f.from;reportTo=f.to;const mount=$('biteHotelReports')||$('reports');renderReports(mount)}else if(type==='setup'){
    const step=Number(form.dataset.step);
    if(step===1){if(setupDraft.business_type!==f.business_type)setupDraft.capabilities=[...C.defaults[f.business_type]];setupDraft.business_type=f.business_type}
    if(step===2)Object.assign(setupDraft,{name:f.name,address:f.address,phone:f.phone});
    if(step===3){setupDraft.capabilities=C.validateModules(new FormData(form).getAll('capabilities'));setupDraft.tax_profile={reviewed:f.tax_reviewed==='on',gstin:f.gstin,room_rate:Number(f.room_rate||0),incidental_rate:Number(f.incidental_rate||0)}}
    if(step<4){setupStep++;renderSetup()}
    else{
     if(!prop()){
      const key='bite_initial_property:'+ctx.getUser().id;let attempt=JSON.parse(localStorage.getItem(key)||'null');
      if(!attempt){attempt={id:crypto.randomUUID(),name:setupDraft.name,type:setupDraft.business_type};localStorage.setItem(key,JSON.stringify(attempt))}
      if(attempt.name!==setupDraft.name||attempt.type!==setupDraft.business_type)throw Error('Earlier property creation pending. Restore its name and type.');
      const r=await ctx.sb.rpc('bite_create_property',{p_name:attempt.name,p_type:attempt.type,p_request:attempt.id});if(r.error)throw r.error;
      await loadContext();ctx.getAccess().properties=properties;ctx.getAccess().property=properties.find(p=>p.id===r.data);ctx.getAccess().needsProperty=false;localStorage.removeItem(key);localStorage.setItem('bite_property_v1:'+ctx.getUser().id,r.data);
     }
     const pid=prop().id;await command('config',setupDraft);await loadContext();ctx.getAccess().properties=properties;ctx.getAccess().property=properties.find(p=>p.id===pid);applyShell();await ctx.navigate('overview');
    }
   }else if(type==='property'){
    const ownerId=ctx.getUser().id,originProperty=ctx.getAccess().property?.id;
    const key='bite_new_property_request:'+ownerId;let attempt=JSON.parse(localStorage.getItem(key)||'null');
    if(attempt&&attempt.signature!==JSON.stringify(f))throw Error('Previous property request pending. Restore its name/type.');
    if(!attempt){attempt={id:crypto.randomUUID(),signature:JSON.stringify(f)};localStorage.setItem(key,JSON.stringify(attempt))}
    const current=()=>ctx.getUser()?.id===ownerId&&ctx.getAccess().property?.id===originProperty&&form.isConnected;
    const result=await ctx.sb.rpc('bite_create_property',{p_name:f.name,p_type:f.type,p_request:attempt.id});if(result.error)throw result.error;
    if(!current())return;
    if(!result.data||(attempt.propertyId&&attempt.propertyId!==result.data))throw Error('Property creation result could not be verified. Retry the same request.');
    attempt.propertyId=result.data;localStorage.setItem(key,JSON.stringify(attempt));
    await loadContext();if(!current())return;
    if(!properties.some(p=>p.id===result.data))throw Error('Property saved; access refresh pending. Retry the same request.');
    ctx.getAccess().properties=properties;await ctx.switchProperty(result.data);
    if(ctx.getUser()?.id===ownerId)localStorage.removeItem(key);
   }else if(type==='group'){
    const ids=new FormData(form).getAll('room_ids');if(!ids.length)throw Error('Select at least one room.');
    const packageMode=!!f.package_rent?.trim();
    if(packageMode&&!['owner','manager'].includes(prop()?.role))throw Error('Owner or manager must review package pricing.');
    if(!packageMode&&ids.some(id=>!f['rate_'+id]?.trim()))throw Error('Enter the agreed rent for each selected room.');
    const allocation=packageMode?packageRoomRates(f.package_rent,f.arrival,f.departure,ids):ids.map(id=>({room_id:id,nightly_rate:Number(f['rate_'+id])}));
    const rooms=allocation.map(unit=>({...unit,adults:Number(f['adults_'+unit.room_id]),children:Number(f['children_'+unit.room_id])}));
    if(packageMode){
     if(ids.some(id=>f['rate_'+id]?.trim()))throw Error('Choose either package rent or individual nightly rates, not both.');
     const nights=(Date.parse(f.departure)-Date.parse(f.arrival))/86400000;
     const lines=rooms.map(unit=>'Room '+(data.rooms.find(r=>r.id===unit.room_id)?.number||'')+' : '+money(unit.nightly_rate)+' / night');
     if(!root.confirm('Review accommodation rent before GST\n'+lines.join('\n')+'\n'+nights+' night(s) · total '+money(Number(f.package_rent))+' before applicable tax.\nThe server checks availability. Continue?'))return;
    }
    let guest_id=f.guest_id;
    if(!guest_id){if(!f.full_name?.trim()||!f.phone?.trim())throw Error('Enter a lead guest name and phone.');const g=await command('guest_save',{full_name:f.full_name,phone:f.phone,country:'India'});guest_id=g.id;const o=document.createElement('option');o.value=guest_id;o.textContent=f.full_name;form.elements.guest_id.append(o);form.elements.guest_id.value=guest_id;}
    await command('reserve_group',{name:f.name,guest_id,arrival:f.arrival,departure:f.departure,rooms});await reload();renderPage('reservations');
   }else if(type==='register'){
    root.BiteHotelAccounts?.prepareRegister(form,f);
    const family=root.BiteFamilyCheckin?.plan(form,f,data)||null,deposit=form.dataset.stayId?null:root.BiteHotelAccounts?.depositPayload(f)||null;
    if(form.dataset.stayId){
     await reload();
     const existing=data.stays.find(s=>s.id===form.dataset.stayId);
     if(existing?.status==='in_house'||existing?.status==='checked_out'){await finishRegistration(data.folios.find(x=>x.stay_id===existing.id)?.id,'Guest entry already saved.');return}
    }
    if(form.dataset.reviewed!=='true'){
     if(!f.room_id)throw Error('Choose a room');if(f.departure<=f.arrival)throw Error('Departure must be after arrival.');
     const propertyKey=identity();
     const r=data.rooms.find(r=>r.id===f.room_id),n=Math.round((new Date(f.departure)-new Date(f.arrival))/86400000);
     const operations=root.BiteOwnerOperations;
     const [quote,familyQuotes]=await Promise.all([
      operations.reservationQuote(f,form.dataset.stayId),
      Promise.all((family?.rooms||[]).map(unit=>operations.reservationQuote({...f,room_id:unit.room_id,adults:unit.adults,children:unit.children,nightly_rate:unit.nightly_rate},'')))
     ]);
     if(propertyKey!==identity()||!form.isConnected)return;
     form.dataset.quoteHash=quote.quote_hash;
     let familyReview='',familyPayload=null;const roomQuotes=[];
     if(family){
      const details=[];
      for(const [i,unit] of family.rooms.entries()){
       const quoted=familyQuotes[i];
       details.push({...unit,quote_hash:quoted.quote_hash});roomQuotes.push(quoted.total);
       const room=data.rooms.find(r=>r.id===unit.room_id);
       familyReview+='<p>Room '+esc(room?.number||'?')+' · '+unit.adults+' adults · '+unit.children+' children · rent '+money(quoted.room)+' · tax '+money(quoted.room_tax)+' · early/other '+money(Number(quoted.early_fee||0)+Number(quoted.early_tax||0))+' · <strong>'+money(quoted.total)+'</strong></p>';
      }
      familyPayload={...family,rooms:details,...(deposit?{checkin_deposit:deposit}:{})};
      form.dataset.familyPayload=JSON.stringify(familyPayload);
      familyReview='<h3>Family booking · '+details.length+' rooms</h3>'+familyReview+
        '<p>One atomic '+(f.mode==='reserve'?'reservation':'check-in')+'. Each room has its own Guest Bill; a combined statement totals them. Assign food to a selected room via POS only once.</p>';
     }else delete form.dataset.familyPayload;
     const people=[f.full_name,...(root.BiteCheckinFlow?.additional(form)||[]).map(person=>person.name)];
     const online=['UPI','Card','Bank Transfer'].includes(f.advance_method),advance=Number(f.advance_amount||0),paidStatus=f.advance_method==='Cash'||(online&&f.advance_verified==='on');
     const storedFolio=form.dataset.stayId?data.folios.find(x=>x.stay_id===form.dataset.stayId):null;
     const storedAdvances=(data.entries||[]).filter(e=>storedFolio&&e.folio_id===storedFolio.id&&e.kind==='advance');
     const confirmed=form.dataset.stayId?storedAdvances.filter(e=>e.status==='confirmed').map(e=>e.amount):paidStatus?[advance]:[];
     const pending=form.dataset.stayId?storedAdvances.filter(e=>e.status==='pending').map(e=>e.amount):paidStatus?[]:[advance];
     const sumMoney=values=>{let cents=0;for(const raw of values){if(typeof raw!=='number'&&!(typeof raw==='string'&&/^\d+(?:\.\d+)?$/.test(raw.trim())))return 'Unavailable';const value=Number(raw),part=Math.round(value*100);if(!Number.isSafeInteger(part)||value<0||Math.abs(value*100-part)>0.00001)return 'Unavailable';cents+=part;if(!Number.isSafeInteger(cents))return 'Unavailable';}return money(cents/100)};
     const roomNumbers=family?family.rooms.map(unit=>data.rooms.find(item=>item.id===unit.room_id)?.number||'—').join(', '):r?.number||'—';
     const guests=family?family.rooms.reduce((total,unit)=>total+unit.adults+unit.children,0):Number(f.adults||0)+Number(f.children||0);
     const review=document.createElement('div');review.className='bh-review bh-payment-review';
     review.innerHTML='<h2>Confirm details</h2><section class="bh-review-guest"><strong>'+esc(f.full_name)+' · '+guests+' guests</strong><p>'+esc(f.phone||'')+'</p><details><summary>Guest details</summary><p>'+esc(f.address||'')+'</p><p>'+esc(f.arrived_from||'')+' → '+esc(f.next_destination||'')+' · '+esc(f.transport||'')+(f.vehicle_number?' · '+esc(f.vehicle_number):'')+'</p></details><p>Rooms '+esc(roomNumbers)+' · '+esc(f.arrival)+' → '+esc(f.departure)+' · '+n+' night(s)</p>'+(f.arrival_time?'<p>Arrival: '+esc(f.arrival)+' · '+esc(f.arrival_time)+' ('+esc(prop().timezone||'Asia/Kolkata')+')</p>':'')+'</section><div class="bh-review-line"><span>Room quote · Agreed total:</span><strong>'+sumMoney(family?roomQuotes:[quote.total])+'</strong></div>'+
      (family?'<details><summary>Room-wise quote</summary><div class="bf-family-review">'+familyReview+'</div></details>':'<p>Room '+sumMoney([quote.room])+' · tax '+sumMoney([quote.room_tax])+' · early arrival '+sumMoney([quote.early_fee??0,quote.early_tax??0])+'</p>')+
      '<p>Booking source: '+esc(({walk_in:'Walk-in',phone:'Phone reservation',external_booking:'Online booking platform'})[f.booking_source||data.stays.find(s=>s.id===form.dataset.stayId)?.booking_source]||'Walk-in')+
      (f.booking_reference?' · '+esc(f.booking_reference):'')+'</p>'+
      '<div class="bh-review-line"><span>Advance received'+(form.dataset.stayId?'':' (on confirmation)')+'</span><strong>'+sumMoney(confirmed)+'</strong></div>'+
      '<div class="bh-review-line"><span>Pending receipt verification</span><strong>'+sumMoney(pending)+'</strong></div>'+
      (!form.dataset.stayId&&advance>0?'<p>'+esc(f.advance_method||'Cash')+(online&&f.advance_account?' · '+esc(f.advance_account):'')+' · '+(paidStatus?(online?'Verified receipt':'Cash reported received'):'Not counted as received')+'</p>':'')+
      '<section class="bh-review-deposit"><strong>Refundable security deposit</strong><p>'+(deposit?sumMoney([deposit.amount])+' · '+esc(deposit.method)+' · '+(deposit.method==='Cash'||deposit.verified?'Separate held receipt on confirmation':'Pending verification, not received'):'No new refundable deposit entered. Existing deposits remain in Guest Bill.')+'</p><p>Deposit is not room sales or advance.</p></section>'+
      '<details><summary>Guest IDs</summary><p>'+people.map(esc).join(', ')+'</p></details>'+
      '<div class="ha-review-edits"><button type="button" class="btn secondary" data-review-edit="guest">Edit guest</button><button type="button" class="btn secondary" data-review-back>Edit rooms</button><button type="button" class="btn secondary" data-review-edit="ids">Edit IDs</button></div>';
     review.querySelector('[data-review-back]').addEventListener('click',()=>{if(form.dataset.haStepView!=='all'&&form.__haSteps){form.__haSteps.edit('rooms');return}const heading=form.querySelector('[data-h07-rooms]');if(heading){heading.focus({preventScroll:true});heading.scrollIntoView({block:'start'})}else form.elements.room_id.focus()});
     for(const edit of review.querySelectorAll('[data-review-edit]'))edit.addEventListener('click',()=>{const next=edit.dataset.reviewEdit;if(form.dataset.haStepView!=='all')form.__haSteps?.edit(next);else form.querySelector('[data-ha-step="'+next+'"]')?.scrollIntoView({block:'start'})});
     form.querySelector('.bh-form-actions').before(review);form.dataset.reviewed='true';button.textContent=f.mode==='reserve'?'Confirm reservation':'Confirm check-in';if(message)message.textContent='';form.inert=false;form.__haSteps?.showReview();return;
    }
    let guestId=f.guest_id;
    if(!form.dataset.stayId){const g=await command('guest_save',{...Object.fromEntries(['full_name','phone','country','email','address','id_type','id_last4'].map(k=>[k,f[k]])),is_oci:f.is_oci==='on',...(guestId?{id:guestId}:{})});guestId=g.id;if(!f.guest_id){const op=document.createElement('option');op.value=guestId;op.textContent=f.full_name;form.elements.guest_id.append(op)}form.elements.guest_id.value=guestId;persistDraft(form)}
    const savedDocs=!form.dataset.stayId?await root.BiteHotelAccounts?.saveDocuments(guestId,form):null;
    if(savedDocs)persistDraft(form);
    if(family){
     let payload;try{payload=JSON.parse(form.dataset.familyPayload||'null')}catch{}
     if(!payload||!Array.isArray(payload.rooms)||payload.rooms.length<2)throw Error('Family quote needs review. Review rooms again before confirming.');
     const details=root.BiteHotelAccounts?.registration(form,f,savedDocs)||{};
     const sent={...payload,guest_id:guestId,...(details.registration?{registration:details.registration}:{})};
     const response=await root.BiteFamilyCheckin.commit(sent,prop().id,identity(),ctx.sb);
     const first=response.booking?.stays?.[0];
     if(!first?.folio_id)throw Error('Booking response needs verification. Retry the same family details; do not make another booking.');
     await reload();
     localStorage.removeItem('bite_register_draft:'+identity());
     root.BiteFamilyCheckin.clearAttempt(response.requestKey);
     await finishRegistration(first.folio_id,f.mode==='checkin'?'Family check-in saved.':'Family reservation saved.');
     return;
    }
    let stayId=form.dataset.stayId,folioId,checkinDone=false;
    if(!stayId){const s=await command('reserve',{guest_id:guestId,room_id:f.room_id,arrival:f.arrival,departure:f.departure,adults:Number(f.adults),children:Number(f.children),compliance_note:f.compliance_note,booking_source:f.booking_source||'walk_in',booking_reference:f.booking_reference||'',advance_amount:Number(f.advance_amount||0),advance_method:f.advance_method||'Cash',advance_reference:f.advance_reference||'',advance_verified:f.advance_verified==='on',booking_mode:f.mode,quote_hash:form.dataset.quoteHash,...(deposit?{checkin_deposit:deposit}:{}),...(root.BiteHotelAccounts?.registration(form,f,savedDocs)||{})});stayId=s.id;folioId=s.folio_id;checkinDone=s.checkin_completed===true;form.dataset.stayId=stayId;persistDraft(form)}
    else{await command('reservation_edit',{id:stayId,room_id:f.room_id,arrival:f.arrival,departure:f.departure,adults:Number(f.adults),children:Number(f.children),...(f.arrival_time!==undefined?{arrival_time:f.arrival_time,terms_at_checkin:true}:{})})}
    if(f.mode==='checkin'&&!checkinDone){const s=await command('checkin',{id:stayId});folioId=s.folio_id}
    localStorage.removeItem('bite_register_draft:'+identity());await finishRegistration(folioId,f.mode==='checkin'?'Check-in saved.':'Reservation saved.');
   }else{
    let action,payload;
    if(type==='room'){action='room_save';payload={...f,id:form.dataset.roomId||null,active:f.active==='true'}}
    if(type==='close-shift'){action='close_shift';payload={...f,opening_cash:Number(f.opening_cash),counted_cash:Number(f.counted_cash),lock_journals:f.lock_journals==='on'};if(!root.confirm(f.lock_journals==='on'?'Lock hotel and restaurant journals for this day? Later corrections must use an open day. Online payment activation continues.':'Record the reviewed combined closing snapshot?'))return}
    if(type==='split-bill'){action='split_bill';payload={...f,folio_id:selectedFolio,first_percent:Number(f.first_percent)}}
    if(type==='room-privacy'){action='room_privacy';payload={...f,id:form.dataset.roomId,do_not_disturb:f.do_not_disturb==='on',cleaning_requested:f.cleaning_requested==='on'}}
    if(type==='room-status'){action='room_status';payload={...f,id:form.dataset.roomId}}
    if(type==='guest'){action='guest_save';payload={...f,id:form.dataset.guestId}}
    if(type==='register-correction'){
     action='front_desk_correct_guest';
     payload={id:form.dataset.stayId,reason:f.reason.trim(),expected_snapshot:form.__expectedGuestSnapshot,
      guest:Object.fromEntries([...guestDetailsFields.keys()].map(key=>[key,f[key].trim()]))};
    }
    if(type==='cancel-checkin'){
     action='front_desk_cancel_checkin';payload={id:form.dataset.stayId,reason:f.reason.trim()};
    }
    if(type==='entry'){action=form.dataset.action;payload={...f,folio_id:selectedFolio,...(f.amount?{amount:Number(f.amount)}:{}),...(form.dataset.entryId?{id:form.dataset.entryId}:{})}}
    if(type==='reservation-modify'){
     const before=identity(),fresh=await reload(false);if(before!==identity()||!form.isConnected)return;if(!fresh)throw Error('Booking refresh interrupted. Try again.');
     const stay=data.stays.find(s=>s.id===form.dataset.stayId&&s.status==='reserved');if(!stay)throw Error('Reservation is no longer active.');
     const guard=root.BiteCheckinGuard;if(!guard?.validDate(f.arrival)||!guard.validDate(f.departure)||f.arrival<today()||f.departure<=f.arrival)throw Error('Choose arrival today or later and checkout after arrival.');
     if(f.room_id===stay.room_id&&f.arrival===stay.arrival&&f.departure===stay.departure)throw Error('Change the room or dates to review a modification.');
     const original={room_id:stay.room_id,arrival:stay.arrival,departure:stay.departure,adults:stay.adults,children:stay.children,mode:'reserve'};
     const proposed={...original,room_id:f.room_id,arrival:f.arrival,departure:f.departure};
     const oldQuote=await root.BiteOwnerOperations.reservationQuote(original,stay.id),newQuote=await root.BiteOwnerOperations.reservationQuote(proposed,stay.id);
     if(before!==identity()||!form.isConnected)return;
     const paise=value=>{if(value===null||value===undefined||value===''||!Number.isFinite(Number(value))||Number(value)<0||!Number.isSafeInteger(Math.round(Number(value)*100))||Math.abs(Number(value)*100-Math.round(Number(value)*100))>0.00001)throw Error('Server quote unavailable. No booking change sent.');return Math.round(Number(value)*100)};
     const oldTotal=paise(oldQuote.total),newTotal=paise(newQuote.total),difference=newTotal-oldTotal;
     const roomLabel=id=>data.rooms.find(r=>r.id===id)?.number||'—';
     if(!root.confirm('Modify reservation?\nCurrent: Room '+roomLabel(original.room_id)+' · '+original.arrival+' → '+original.departure+' · '+money(oldTotal/100)+'\nProposed: Room '+roomLabel(proposed.room_id)+' · '+proposed.arrival+' → '+proposed.departure+' · '+money(newTotal/100)+'\nQuote difference: '+(difference<0?'-':'+')+money(Math.abs(difference)/100)+'\nServer will recheck availability. No payment or refund will be initiated.'))return;
     if(before!==identity()||!form.isConnected)return;
     action='reservation_edit';payload={id:stay.id,room_id:proposed.room_id,arrival:proposed.arrival,departure:proposed.departure,adults:proposed.adults,children:proposed.children};
    }
    if(type==='stay'){
     action=f.action;payload={id:form.dataset.stayId,...(action==='move'?{room_id:f.room_id}:action==='extend'?{departure:f.departure,...(f.nightly_rate!==undefined?{nightly_rate:Number(f.nightly_rate)}:{})}:{})};
     if(['cancel','no_show'].includes(action)){
      const before=identity(),fresh=await reload(false);if(before!==identity()||!form.isConnected)return;if(!fresh)throw Error('Could not refresh booking. Try again.');
      const stay=data.stays.find(s=>s.id===payload.id&&s.status==='reserved');if(!stay)throw Error('Reservation is no longer active. Reopen the booking.');
      const folio=data.folios.find(x=>x.stay_id===stay.id);const totals=folio?.totals;if(!totals)throw Error('Guest bill could not be verified. Open the folio before cancelling.');
      const format=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))?money(Number(value)):'Unavailable';
      const summary='Room '+(data.rooms.find(r=>r.id===stay.room_id)?.number||'—')+' · '+stay.arrival+' → '+stay.departure+'\nRecorded applied payments: '+format(totals.paid)+'\nPending receipts: '+format(totals.pending)+'\nDeposit held: '+format(totals.deposit_held)+'\nGuest bill balance: '+format(totals.balance)+'\nThis does NOT send or confirm a refund. Resolve outstanding receipts and deposits in Guest Bill. Server checks still apply.';
      if(!root.confirm((action==='cancel'?'Cancel reservation?':'Mark no-show?')+'\n\n'+summary))return;
      if(before!==identity()||!form.isConnected)return;
     }
    }
    if(type==='member'){action='member';payload={...f,active:f.active==='true'}}
    if(type==='expense'){
     action='expense';payload={...f,amount:Number(f.amount)};
     if(expenseOnly()){
      const key=identity();
      await command(action,payload);
      if(key===identity()&&form.isConnected){form.reset();message.textContent='Expense saved.';}
      return;
     }
    }
    if(!action)throw Error('Unknown action');await command(action,payload);await reload();
    const active=document.querySelector('.page.active')?.id;if(active){if(handles(active))renderPage(active);else await augmentPage(active)}
    if(['guest','register-correction','cancel-checkin'].includes(type)&&active){
     const status=document.createElement('p');status.className='bh-note';status.setAttribute('role','status');
     status.textContent=type==='cancel-checkin'?'Check-in cancelled. The entry remains in the register.':'Guest correction saved.';
     $(active)?.prepend(status);
    }
   }
  }catch(e){
   form.inert=false;
   if(type==='register'&&!e.field&&/room.*(reserved|unavailable|occupied|ready|blocked|timing)|earlier stay/i.test(e.message||'')){
    form.__haSteps?.invalidate();
    try{await refreshRegistration(form)}catch{}e.field='room_id';
   }
   if(!root.BiteHotelAccounts?.showRegisterError(form,e)&&message)message.textContent=e.message||String(e);
  }finally{form.inert=false;form.removeAttribute('aria-busy');button.disabled=false}

 }
 function statement(id){
  const f=data.folios.find(f=>f.id===id);if(!f)throw Error('Folio not loaded');
  if(f.invoice_snapshot)return f.invoice_snapshot;
  const s=data.stays.find(s=>s.id===f.stay_id),g=data.guests.find(g=>g.id===s?.guest_id);
  return {number:'DRAFT — not issued',property:prop(),guest:{name:g?.full_name||'Guest',address:g?.address||''},stay:s,room:data.rooms.find(r=>r.id===s?.room_id),entries:data.entries.filter(e=>e.folio_id===id),totals:f.totals,tax_profile:f.bill_tax_profile||prop().tax_profile};
 }
 function printStatement(id,splitIndex=null){
  const all=statement(id),s=splitIndex===null?all:all.splits?.[splitIndex];if(!s)throw Error('Split statement unavailable');if(splitIndex===null&&root.BiteHotelAccounts?.enabled())return root.BiteHotelAccounts.printStatement(s);const win=root.open('','_blank');if(!win)throw Error('Allow popups for invoice preview.');
  const taxLabel=s.tax_profile?.reviewed&&s.tax_profile?.gstin?'Tax configuration reviewed':'Guest statement — tax configuration pending review';
  win.document.write(`<!doctype html><html><head><title>${esc(s.number)}</title><meta name="viewport" content="width=device-width"><style>body{font:15px/1.5 system-ui;margin:30px;color:#17202a}h1{margin-bottom:0}table{border-collapse:collapse;width:100%;margin:24px 0}td,th{text-align:left;border-bottom:1px solid #ddd;padding:8px}button{padding:12px}@media print{button{display:none}}</style></head><body><h1>${esc(s.property.name)}</h1><p>${esc(s.property.address||'')}<br>${esc(s.property.phone||'')}</p><h2>${esc(s.number)}</h2><p>${esc(taxLabel)}${s.tax_profile?.gstin?' · GSTIN '+esc(s.tax_profile.gstin):''}</p><p>${esc(s.guest.name)}<br>${esc(s.guest.address||'')}</p>${s.allocation_note?'<p>'+esc(s.allocation_note)+'</p>':''}<p>Room ${esc(s.room?.number||'—')} · ${esc(s.stay?.arrival||'')} → ${esc(s.stay?.departure||'')}</p><table><thead><tr><th>Entry</th><th>Status</th><th>Amount</th></tr></thead><tbody>${s.entries.map(e=>`<tr><td>${esc(e.description)}<br><small>${esc(e.kind)}</small>${(e.source_items||[]).map(i=>'<br><small>'+esc(i.quantity)+' × '+esc(i.name)+' · '+money(i.unit_price)+'</small>').join('')}</td><td>${esc(e.status)}</td><td>${money(Number(e.amount)+Number(e.tax_amount||0))}</td></tr>`).join('')}</tbody></table><p>Charges: ${money(s.totals.charges)} · Applied payments: ${money(s.totals.paid)}<br><strong>Balance: ${money(s.totals.balance)}</strong> · Deposit held: ${money(s.totals.deposit_held)}</p><button onclick="window.print()">Print / Save PDF</button></body></html>`);win.document.close();win.opener=null;
 }
 async function shareStatement(id){
  if(root.BiteOwnerOperations){await root.BiteOwnerOperations.share(id);return}
  const s=statement(id),text=s.property.name+'\n'+s.number+'\nGuest: '+s.guest.name+'\nCharges: '+money(s.totals.charges)+'\nPayments: '+money(s.totals.paid)+'\nBalance: '+money(s.totals.balance);
  if(navigator.share)await navigator.share({title:s.property.name+' guest statement',text});
  else if(navigator.clipboard){await navigator.clipboard.writeText(text);const m=document.querySelector('.page.active .bh-message');if(m)m.textContent='Statement summary copied. Share only with the authorized guest.'}
  else editor('<h2>Share statement</h2><label class="bh-field"><span>Copy this guest summary</span><textarea readonly>'+esc(text)+'</textarea></label>'+btn('close-editor','Close'));
 }
 async function roomTargets(){const r=await ctx.sb.rpc('bite_room_charge_targets',{p_property:prop()?.id});if(r.error)throw r.error;return r.data||[]}
 async function preparePOS(){
  $('biteRoomPOSTender')?.remove();delete $('orderModal').dataset.roomCharge;
  $('bitePOSOrderType')?.remove();
  if(!restaurantAccess())return;
  const type=document.createElement('div');type.id='bitePOSOrderType';type.className='bh-workspace';
  type.innerHTML=select('bite_order_type','Order type',option('POS - Counter','Counter',true)+(has('dine_in')?option('POS - Dine-in','Dine-in'):'')+(has('takeaway')?option('POS - Takeaway','Takeaway'):''))+`<label class="bh-field" id="bitePOSTableField" hidden><span>Table (optional)</span><select name="bite_table_id"><option value="">No table assigned</option>${(ctx.getState().restaurantTables||[]).filter(t=>t.is_active!==false).map(t=>option(t.id,t.table_name)).join('')}</select></label>`;
  $('posPaymentSection').prepend(type);type.querySelector('[name=bite_order_type]').addEventListener('change',e=>{$('orderChannel').value=e.target.value;$('orderChannel').dispatchEvent(new Event('change'));$('bitePOSTableField').hidden=e.target.value!=='POS - Dine-in';if(e.target.value!=='POS - Dine-in')type.querySelector('[name=bite_table_id]').value=''});
  root.BitePOSVisits?.syncPropertyType?.();
  if(!has('charge_to_room'))return;
  const box=document.createElement('div');box.id='biteRoomPOSTender';box.className='bh-workspace';
  box.innerHTML=`${select('bite_tender','Food bill payment',option('pay_now','Pay now / usual POS')+option('room','Charge to room'))}<div id="biteRoomPOSPicker" hidden><label class="bh-field"><span>Verify room and guest</span><select id="biteRoomPOSFolio" name="bite_room_folio"><option value="">Loading occupied rooms…</option></select></label><p class="bh-note">No money collected here. The existing POS sale and its guest folio charge are saved together once.</p>${has('room_service')?select('bite_fulfilment','Fulfilment',option('served','Served now')+option('room_service','Prepare and deliver to room'))+field('bite_service_note','Room-service instructions','text','','maxlength="250"'):''}${['owner','manager'].includes(prop().role)?field('bite_food_discount','Room food discount (₹)','number',0,'min="0" step="0.01"')+field('bite_discount_reason','Discount reason','text','','maxlength="100"'):''}</div>`;
  $('posPaymentSection').prepend(box);box.querySelector('[name=bite_tender]').addEventListener('change',e=>{
   const room=e.target.value==='room';$('orderModal').dataset.roomCharge=String(room);$('biteRoomPOSPicker').hidden=!room;
  });
  try{const targets=await roomTargets();if(!box.isConnected)return;$('biteRoomPOSFolio').innerHTML=option('','Choose occupied room & guest')+targets.map(t=>option(t.folio_id,'Room '+t.room+' · '+t.guest)).join('')}
  catch(e){if(box.isConnected){$('biteRoomPOSFolio').innerHTML=option('','Room list unavailable — close and retry');box.querySelector('.bh-note').textContent=e.message}}
 }
 function roomPOSSelected(){return has('charge_to_room')&&$('orderForm')?.elements.bite_tender?.value==='room'}
 async function createRoomPOS(items){
  const folio_id=$('biteRoomPOSFolio')?.value;if(!folio_id)throw Error('Choose and verify the occupied room and guest.');
  if($('posReplaceOrderId')?.value)throw Error('A correction bill cannot be transferred to a room.');
  const total=items.reduce((n,i)=>n+Math.round(i.quantity*i.unit_price*100)/100,0);
  const text=$('biteRoomPOSFolio').selectedOptions[0]?.textContent;
  const discount=Number($('orderForm').elements.bite_food_discount?.value||0);
  const cents=Math.round(discount*100),reason=String($('orderForm').elements.bite_discount_reason?.value||'').trim();
  if(!Number.isFinite(total)||total<0||!Number.isFinite(discount)||discount<0||!Number.isSafeInteger(cents)||Math.abs(discount*100-cents)>0.00001||cents>Math.round(total*100))
   throw Error('Room food discount must be a valid amount up to bill total.');
  if(cents>0&&!reason)throw Error('Enter the room food discount reason.');
  if(!root.confirm(text+'\nFood charge '+money(total-discount)+(discount?' (discount '+money(discount)+')':'')+'\nPost once to this guest folio?'))throw Error('Room charge cancelled. Bill draft is preserved.');
  return command('room_pos',{folio_id,restaurant_id:ctx.getAccess().restaurantId,items,fulfilment:$('orderForm').elements.bite_fulfilment?.value||'served',service_note:$('orderForm').elements.bite_service_note?.value||'',channel:$('orderChannel').value,discount,discount_reason:reason});
 }
 function createPOSSale(items,fields){const visit=root.BitePOSVisits?.selected?.();return command('pos_sale',{restaurant_id:ctx.getAccess().restaurantId,items,channel:fields.get('channel'),customer_name:fields.get('customer_name')||'',customer_phone:fields.get('customer_phone')||'',paid_amount:Number(fields.get('paid_amount')||0),payment_method:fields.get('payment_method'),reference:fields.get('payment_reference')||'',table_id:fields.get('bite_table_id')||null,...(visit&&['POS - Dine-in','POS - Takeaway'].includes(fields.get('channel'))?{pos_visit_type:visit.visitType,guest_count:visit.guestCount}:{})})}
 function postedOrder(id){return data.entries.find(e=>e.source_order_id===id)||null}
 async function augmentPage(id){
  if(!prop())return;
  if(id==='settings'&&restaurantAccess()){await reload();root.BiteOwnerOperations?.settings($('settings'));root.BiteHotelAccounts?.settings($('settings'));renderHousekeepingPreference();root.BiteOwnerAccess?.settings($('settings'));mountPublicPresence($('settings'))}
  root.BiteOwnerAccess?.apply?.($(''+id)||document);
  if(!restaurantAccess())return;
  if(id==='hr'&&prop().can_configure){await reload();let box=$('bitePropertyStaffAccess');if(!box){box=document.createElement('div');box.id='bitePropertyStaffAccess';box.className='bh-workspace bh-panel';$('hr').append(box)}renderStaffAccess(box,true)}
  if(id==='hr')root.BiteHotelAccounts?.mountStaffLedger?.($('hr'));
  if(id==='reports'&&has('folios')){await reload();let box=$('biteHotelReports');if(!box){box=document.createElement('div');box.id='biteHotelReports';box.className='bh-workspace';$('reports').append(box)}renderReports(box)}
 }
 function clear(){$('biteLegacyPublicPresence')?.remove();root.BiteOwnerSubscription?.clear();roomFilters={floor:'',type:''};reservationView='upcoming';reservationPeriod=null;root.BiteOwnerAccess?.clear();++housekeepingRequest;housekeepingDisplay={propertyId:null,enabled:false,loaded:false,saving:false,error:''};$('biteHousekeepingVisibilitySetting')?.remove();root.BiteOwnerOperations?.clear();root.BiteGuestDocuments?.clear();root.BiteHotelAccounts?.clear();root.BiteGuestRegister?.clear();loadVersion++;data=empty();workspaceReady=false;properties=[];selectedFolio=null;foodFolio=null;foodMenu=[];foodCart=new Map();if(poll){root.clearInterval(poll);poll=null}try{localStorage.removeItem('bite_register_draft:'+identity())}catch{}delete document.body.dataset.businessType;delete document.body.dataset.universalOwner;delete document.body.dataset.restaurantAccess;if($('biteHotelHome'))$('biteHotelHome').hidden=true}
 async function refreshContext(switchOutlet=false){const id=prop()?.id;await loadContext();ctx.getAccess().properties=properties;ctx.getAccess().property=properties.find(p=>p.id===id)||null;applyShell();if(switchOutlet)await ctx.switchProperty(id)}
 root.BiteHospitality={header,reservationRows,reservationAvailability,reservationReceipt,bookingWelcome,bookingWelcomeText,requestBookingWhatsApp,bookingMapsUrl,readSavedBookingMap,saveBookingMap,reservationDocumentGuest,packageRoomRates,inclusivePackageQuote,linkedPOSSource,useGuest:async id=>{await ctx.navigate('hotel-register');renderRegister(id)},openGuestEditor,registrationPending:()=>pendingRegistration().length>0,discardRegistrationDraft:()=>{if(pendingRegistration().length)throw Error('Verify the pending check-in request first.');localStorage.removeItem('bite_register_draft:'+identity())},redraw:()=>{const id=document.querySelector('.page.active')?.id;if(id&&handles(id))renderPage(id)},editor,refreshContext,getWorkspace:()=>data,refreshRegistration,persistRegistration:persistDraft,dashboardSnapshot,checkoutDue,housekeepingVisible,init,loadContext,preferredProperty,setProperty,routeList,applyShell,reload,handles,open,titles,prop,has,roomTargets,command,syncOrderBadge,clear,augmentPage,preparePOS,roomPOSSelected,createRoomPOS,createPOSSale,postedOrder,statement,printStatement,openFolio:async id=>{selectedFolio=id;await ctx.navigate('folios')},navigate:id=>ctx.navigate(id),busy:()=>activeWrites>0||!!root.BiteGuestDocuments?.busy()||!!root.BiteHotelAccounts?.busy()||!!root.BiteGuestRegister?.busy(),
  getTabs:()=>C.tabs(prop(),restaurantAccess()).filter(t=>t.page==='more'||allowed()?.includes(t.page)),getMore:()=>[...(stageAbcSetup()?[['website-outlet-setup','Restaurant outlet setup','membership']]:[]),...C.hotel,...C.restaurant,...C.common,['settings','Settings','membership']].filter(r=>allowed()?.includes(r[0])).map(([page,label])=>[page,page==='expenses'&&expenseOnly()?'Record expense':label,'Open '+label,'›'])};
})(typeof window!=='undefined'?window:globalThis);
