/* Public plan presentation and property-scoped trial usage in the existing Owner shell. */
(function(root){
 'use strict';
 const tiers=[['Starter','starter'],['Plus','plus'],['Pro','pro']];
 const offerCodes=['starter_year','plus_month','plus_year','pro_month','pro_year','pos_recharge_500'];
 const format=new Intl.NumberFormat('en-IN',{maximumFractionDigits:2});
 const dateFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=n=>'₹'+format.format(n);
 const empty=()=>({key:'',status:'idle',value:null,loadedAt:0});
 let sandboxPanel=null,paidPanel=null,historyPanel=null,sandboxCashfree=null,suspendedPlans=null;
 let ctx,usage=empty(),catalog=empty(),generation=0,dialog=null,menu=null,opener=null,tab='usage',cycle='year';
 const trialPending=new Set();
 const doc=()=>root.document;
 function eligibleTrial(data,propertyId){const q=data?.staging_setup,o=q?.trial_offer;return data?.status==='not_enrolled'&&q?.property_id===propertyId&&q?.trial_enrollment_available===true&&q?.purchase_enabled===false&&['approved','not_required'].includes(q.mapping)&&o?.version==='approved_trial_v1'&&o.days===30&&o.pos_bill_limit===300&&o.room_limit===15&&o.amount_paise===0;}
 function owner(){
  const access=ctx?.getAccess(),user=ctx?.getUser(),property=access?.property;
  return access?.role==='owner'&&property?.role==='owner'&&user?.id&&property?.id?{property,key:user.id+':'+property.id}:null;
 }
 function normalize(data){
  if(data?.staging_setup!==undefined){
   const setup=data.staging_setup;
   if(setup?.version!==1||typeof setup.property_id!=='string'||!['not_required','approved','pending_review','not_mapped','review_required'].includes(setup.mapping)||
    !['trial','paid','expired','not_enrolled','not_started','limit_reached','review_required'].includes(setup.entitlement)||typeof setup.new_pos_entitlement!=='boolean'||setup.purchase_enabled!==false)throw Error('Invalid staging entitlement status');
  }
  if(data?.status==='not_enrolled'&&!data.staging_setup)return {status:data.status};
  if(['not_enrolled','not_started'].includes(data?.status))return {status:data.status,staging_setup:data.staging_setup};
  if(!['trial','expired'].includes(data?.status)||typeof data.ends_at!=='string'||!Number.isFinite(Date.parse(data.ends_at))||
   !['pos_bills_used','pos_bill_limit','pos_bills_remaining','active_rooms','room_limit'].every(k=>Number.isSafeInteger(data[k])&&data[k]>=0))throw Error('Trial usage unavailable');
  return data;
 }
 function trialNotices(data,property,now=Date.now()){
  if(!property||!data||!['trial','expired'].includes(data.status))return [];
  const days=Math.ceil((Date.parse(data.ends_at)-now)/86400000);
  const alerts=[];
  if(data.status==='expired'||days<=0)alerts.push({id:'subscription:expiry',kind:'subscription',title:'Trial ended',subtitle:property.name,tab:'plans'});
  else if(days<=7)alerts.push({id:'subscription:expiry',kind:'subscription',title:'Trial ends in '+days+' '+(days===1?'day':'days'),subtitle:property.name,tab:'plans'});
  if(data.status==='trial'&&days>0&&property.business_type!=='hotel'&&data.pos_bills_remaining<=50){
   const count=data.pos_bills_remaining;
   alerts.push({id:'subscription:usage',kind:'subscription',title:count===0?'Trial POS bill allowance used':count+' POS '+(count===1?'bill':'bills')+' left',subtitle:property.name,tab:'usage'});
  }
  return alerts;
 }
 function notices(){
  const scope=owner();
  return scope&&usage.key===scope.key&&usage.status==='ready'?trialNotices(usage.value,scope.property):[];
 }
 function paint(){
  paintHome();
  if(dialog?.open&&tab==='usage')renderDialog();
  root.BiteOwnerReferenceV3?.refreshHome?.();
 }
 async function refresh(force=false){
  const scope=owner();
  if(!scope){clear();return;}
  if(usage.key!==scope.key){clear();usage={...empty(),key:scope.key};}
  if(usage.status==='loading'||(!force&&usage.loadedAt&&Date.now()-usage.loadedAt<60000))return;
  const version=++generation;
  usage={...usage,status:'loading'};
  let timer;
  try{
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Trial request timed out')),8000);});
   const {data,error}=await Promise.race([ctx.sb.rpc('bite_property_trial_usage',{p_property:scope.property.id}),deadline]);
   if(error)throw error;
   if(version!==generation||owner()?.key!==scope.key)return;
   const value=normalize(data);
   if(value.staging_setup&&value.staging_setup.property_id!==scope.property.id)throw Error('Property scope mismatch');
   usage={key:scope.key,status:'ready',loadedAt:Date.now(),value};
  }catch{
   if(version!==generation||owner()?.key!==scope.key)return;
   usage={key:scope.key,status:'error',loadedAt:Date.now(),value:null};
  }finally{clearTimeout(timer);}
  paint();
 }
 function normalizeCatalog(data){
  if(data?.version!==1||!Array.isArray(data.offers)||data.offers.length!==offerCodes.length)throw Error('Invalid plan catalog');
  const offers=Object.fromEntries(data.offers.map(offer=>[offer.offer_code,{...offer,catalog_version:data.version,tier:offer.offer_code==='pos_recharge_500'?null:offer.offer_code.split('_')[0]}]));
  const positive=n=>Number.isSafeInteger(n)&&n>0;
  for(const code of offerCodes){
   const offer=offers[code];
   if(offer?.currency!=='INR'||!positive(offer.amount_paise))throw Error('Invalid offer price');
   if(code==='pos_recharge_500'){
    if(!positive(offer.extra_pos_bills))throw Error('Invalid recharge allowance');
   }else if(offer.billing_months!==(code.endsWith('_month')?1:12)||!positive(offer.room_limit)||
    !(code.startsWith('starter_')?positive(offer.pos_bill_limit):offer.pos_bill_limit===null)||
    offer.hotel_checkout_unlimited!==true)throw Error('Invalid plan allowances');
  }
  return offers;
 }
 async function loadCatalog(){
  const scope=owner();
  if(!scope||catalog.status==='loading'||catalog.status==='ready'&&catalog.key===scope.key&&Date.now()-catalog.loadedAt<60000)return;
  const request={...empty(),key:scope.key,status:'loading'};
  catalog=request;
  if(dialog?.open&&tab==='plans')renderDialog();
  let timer;
  try{
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Catalog request timed out')),8000);});
   const {data,error}=await Promise.race([ctx.sb.rpc('bite_owner_subscription_catalog',{p_property:scope.property.id}),timeout]);
   if(error)throw error;
   request.value=normalizeCatalog(data);
   request.loadedAt=Date.now();
   request.status='ready';
  }catch{request.status='error';}
  finally{clearTimeout(timer);}
  if(catalog===request&&owner()?.key===scope.key&&dialog?.open&&tab==='plans')renderDialog();
 }
 function paintHome(){
  if(!doc())return;
  const scope=owner(),overview=doc().getElementById('overview'),home=doc().getElementById('biteV3Home');
  const mobile=root.matchMedia?.('(max-width: 760px)')?.matches;
  const target=mobile?home:overview;
  let banner=doc().getElementById('biteSubscriptionReminder');
  const expiry=notices().find(n=>n.id==='subscription:expiry');
  if(!target||!expiry){banner?.remove();return;}
  if(!banner){
   banner=doc().createElement('button');banner.id='biteSubscriptionReminder';banner.type='button';
   banner.addEventListener('click',()=>open('plans'));
  }
  if(banner.parentNode!==target)target.prepend(banner);
  banner.innerHTML='<strong>'+esc(expiry.title)+'</strong><span>View plans</span>';
 }
 function closeMenu(){
  if(!menu)return;
  if(menu._focus)menu._focus.setAttribute('aria-expanded','false');
  menu.remove();menu=null;
 }
 function propertyMenu(anchor){
  const scope=owner();if(!scope)return;
  if(menu){closeMenu();return;}
  menu=doc().createElement('section');menu.id='biteSubscriptionMenu';menu.setAttribute('aria-label','Property options');menu._focus=anchor;
  const options=[...(doc().getElementById('bitePropertySelect')?.options||[])].filter(o=>o.value&&o.value!==scope.property.id);
  menu.innerHTML='<button type="button" data-sub-open>Subscription &amp; usage</button>'+
   options.map(o=>'<button type="button" data-sub-property="'+esc(o.value)+'">'+esc(o.textContent)+'</button>').join('')+'<p role="status" hidden></p>';
  anchor.setAttribute('aria-expanded','true');anchor.setAttribute('aria-controls',menu.id);
  anchor.closest('.top')?.append(menu);
  menu.addEventListener('click',async e=>{
   const button=e.target.closest('button');if(!button||owner()?.key!==scope.key)return;
   if(button.hasAttribute('data-sub-open')){closeMenu();open('usage',anchor);return;}
   button.disabled=true;
   try{await ctx.switchProperty(button.dataset.subProperty);closeMenu();}
   catch{if(button.isConnected){button.disabled=false;const message=menu.querySelector('p');message.hidden=false;message.textContent='Could not switch property. Try again.';}}
  });
  menu.querySelector('button').focus();
 }
 function metric(label,used,limit){
  return '<div><dt>'+label+'</dt><dd>'+format.format(used)+' / '+format.format(limit)+'</dd><progress aria-label="'+label+'" max="'+Math.max(1,limit)+'" value="'+Math.min(used,limit)+'"></progress></div>';
 }
 function usageHtml(property){
  const data=usage.value;
  let detail='<p role="status">Loading trial usage…</p>';
  if(usage.status==='error')detail='<p role="status">Could not load trial usage.</p><button type="button" data-sub-retry>Retry</button>';
  if(usage.status==='ready'){
   if(data.status==='not_enrolled')detail='<p>This property has no trial yet.</p>';
   else if(data.status==='not_started')detail='<p>The recorded trial has not started.</p>';
   else{
    const days=Math.max(1,Math.ceil((Date.parse(data.ends_at)-Date.now())/86400000));
    const expired=data.status==='expired'||Date.parse(data.ends_at)<=Date.now();
    detail='<section class="bs-usage"><h3>30-day trial</h3><strong>'+(expired?'Trial ended':days+' '+(days===1?'day':'days')+' left')+'</strong><p>'+(expired?'Trial ended ':'Trial ends ')+dateFormat.format(new Date(data.ends_at))+' IST.</p><dl>'+
     (property.business_type==='hotel'?'':metric('POS bills',data.pos_bills_used,data.pos_bill_limit))+
     (property.business_type==='restaurant'?'':metric('Active rooms',data.active_rooms,data.room_limit))+'</dl>'+
     (!expired&&property.business_type!=='hotel'?'<p>'+format.format(data.pos_bills_remaining)+' POS bills left</p>':'')+'</section>';
   }
  }
  if(usage.status==='ready'&&data.staging_setup){
   const setup=data.staging_setup;
   const mapping={not_required:'Hotel only — outlet mapping not required',approved:'Approved and linked',pending_review:'Awaiting separate Admin review',not_mapped:'No approved outlet linked',review_required:'Mapping requires review'}[setup.mapping];
   const entitlement={trial:'Recorded trial allowance',paid:'Verified paid allowance',expired:'Recorded entitlement expired',not_enrolled:'Not enrolled',not_started:'Not started',limit_reached:'Allowance exhausted',review_required:'Entitlement requires review'}[setup.entitlement];
   detail+='<section class="bs-usage"><h3>Setup readiness (staging)</h3><dl><div><dt>Property / outlet</dt><dd>'+esc(mapping)+'</dd></div><div><dt>Entitlement</dt><dd>'+esc(entitlement)+'</dd></div></dl><p>'+ (setup.new_pos_entitlement?'POS entitlement and mapping confirmed; other operational checks still apply.':'New POS allowance / mapping not confirmed. Do not issue a new bill from this status.')+'</p><p>New subscription purchases are not enabled in staging. Existing-stay checkout is separate.</p></section>';
   if(eligibleTrial(data,property.id))detail+='<section class="bs-usage"><h3>Approved free trial</h3><p>30 days · 300 POS bills · 15 active rooms · ₹0. Start once; no automatic renewal or payment.</p><button class="bs-primary" type="button" data-sub-start-trial'+(trialPending.has(owner()?.key)?' disabled':'')+'>Review and start free trial</button></section>';
   return detail+'<button type="button" data-sub-tab="history">Billing history</button>';
  }
  return detail+'<button class="bs-primary" type="button" data-sub-tab="plans">View plans</button><button type="button" data-sub-tab="history">Billing history</button>';
 }
 async function startTrial(){
  const scope=owner();if(!scope||usage.key!==scope.key||usage.status!=='ready'||!eligibleTrial(usage.value,scope.property.id)||trialPending.has(scope.key))return;
  if(!root.confirm('Start the one-time 30-day free trial for '+scope.property.name+'? 300 POS bills, 15 active rooms, ₹0. No automatic payment.'))return;
  if(owner()?.key!==scope.key)return;
  trialPending.add(scope.key);renderDialog();
  try{
   const {data,error}=await ctx.sb.rpc('bite_website_start_trial_v1',{p_property:scope.property.id,p_offer:'approved_trial_v1',p_request:root.crypto.randomUUID()});
   if(owner()?.key!==scope.key)return;if(error)throw error;
   const value=normalize(data);if(value.status!=='trial'||value.staging_setup?.property_id!==scope.property.id)throw Error('Trial state not confirmed');
   generation++;usage={key:scope.key,status:'ready',loadedAt:Date.now(),value};
  }catch{if(owner()?.key===scope.key){generation++;usage={key:scope.key,status:'error',loadedAt:0,value:null};}}
  finally{trialPending.delete(scope.key);if(owner()?.key===scope.key)paint();}
 }
 function plansHtml(){
  if(catalog.status==='error')return '<p role="status">Could not load subscription plans.</p><button type="button" data-sub-catalog-retry>Retry</button>';
  if(catalog.status!=='ready')return '<p role="status">Loading subscription plans…</p>';
  const offers=catalog.value,recharge=offers.pos_recharge_500;
  return '<div class="bs-cycle" role="group" aria-label="Billing period">'+['month','year'].map(option=>'<button type="button" data-sub-cycle="'+option+'" aria-pressed="'+(cycle===option)+'">'+(option==='month'?'Monthly':'Yearly')+'</button>').join('')+'</div>'+
   '<div class="bs-plans">'+tiers.map(([name,tier])=>{const plan=offers[tier+'_'+cycle]??offers[tier+'_year'];
    return '<article><div><h3>'+name+'</h3><strong>'+money(plan.amount_paise/100)+' / '+(plan.billing_months===1?'month':'year')+'</strong></div>'+
     '<p>'+(plan.pos_bill_limit?format.format(plan.pos_bill_limit)+' POS bills / year':'Unlimited POS bills')+' · '+plan.room_limit+' rooms'+(!offers[tier+'_month']?' · Yearly only':'')+'</p></article>';
   }).join('')+'</div>'+
   '<details><summary>POS bill recharge <strong>'+money(recharge.amount_paise/100)+' · '+recharge.extra_pos_bills+' bills</strong></summary><p>Adds extra standard POS bills to an eligible plan. Purchase availability depends on your active plan.</p></details>'+
   '<details><summary>Custom plan</summary><p>More than 60 rooms or multiple properties. Pricing is quoted per business.</p></details>'+
   '<p class="bs-note">Hotel checkout invoices are unlimited on active hotel plans.</p>'+
   '<p class="bs-note">Displayed plan prices are final payable amounts.</p>';
 }
 function sandboxCheckout(scope){
  const property=scope.property;
  const area=document.createElement('section');
  area.setAttribute('aria-label','Test subscription payments');
  area.className='bh-subscription-purchase';
  area.innerHTML='<h3>Subscription plans</h3><p class="bh-note">Sandbox · test payments</p><p role="status" data-subscription-status></p><p data-subscription-summary></p><label class="bh-field" hidden><span>Choose a plan or recharge</span><select aria-label="Choose a plan or recharge"></select></label><div class="bh-actions"><button type="button" class="btn" data-subscription-pay hidden></button><button type="button" class="btn secondary" data-subscription-verify hidden>Check payment</button></div>';
  const isCurrent=()=>sandboxPanel===area&&dialog?.open&&owner()?.key===scope.key;
  const status=area.querySelector('[data-subscription-status]'),summary=area.querySelector('[data-subscription-summary]');
  const picker=area.querySelector('select'),pay=area.querySelector('[data-subscription-pay]'),verify=area.querySelector('[data-subscription-verify]');
  const storageKey='bite_sandbox_subscription:'+scope.key;
  const name={starter:'Starter',plus:'Plus',pro:'Pro'};
  const endDate=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'});
  let pending,plan,offers=[],busy=false;
  const sameCatalogPrice=offer=>offer.catalog_version===1&&catalog.value?.[offer.offer_code]?.amount_paise===offer.amount_paise;
  try{pending=JSON.parse(localStorage.getItem(storageKey)||'null');}catch{}
  function remember(value){
   if(value)localStorage.setItem(storageKey,JSON.stringify(value));else localStorage.removeItem(storageKey);
   pending=value;
  }
  async function request(action,fields={}){
   const {data,error}=await ctx.sb.functions.invoke('bite-subscription-sandbox',{body:{action,property_id:property.id,...fields}});
   if(error||data?.environment!=='sandbox')throw Error('Sandbox subscription request failed');
   return data;
  }
  function render(){
   const selected=offers.find(offer=>offer.offer_code===picker.value);
   const current=name[plan?.tier];
   const bits=[];
   if(plan?.status==='active'&&current){
    bits.push(current+' until '+endDate.format(new Date(plan.ends_at)));
    if(property.business_type!=='hotel')bits.push(plan.pos_bills_remaining===null?'Unlimited POS bills':plan.pos_bills_remaining+' POS bills left');
    if(property.business_type!=='restaurant')bits.push(plan.room_limit+' rooms');
   }else if(plan?.status==='expired')bits.push('Plan expired');
   if(plan?.next_tier)bits.push(name[plan.next_tier]+' starts '+endDate.format(new Date(plan.next_starts_at)));
   if(plan?.recharge_bills_saved)bits.push(plan.recharge_bills_saved+' unused recharge bills');
   summary.textContent=bits.join(' · ');
   picker.closest('label').hidden=!!pending||!offers.length;
   pay.hidden=pending?pending.check_only===true:!selected;
   pay.textContent=pending?'Continue test payment':!selected?'':selected.extra_pos_bills?'Recharge':(plan.tier===selected.tier?'Renew ':'Choose ')+name[selected.tier];
   verify.hidden=!pending?.attempt_id;
  }
  async function load(){
   const data=await request('status');
   if(!isCurrent())return;
   plan=data.subscription;
   offers=Array.isArray(plan?.offers)?plan.offers.filter(offer=>offer.tier
    ?!!name[offer.tier]&&!plan.next_tier
    :property.business_type!=='hotel'&&plan.tier==='starter'&&offer.extra_pos_bills>0).filter(sameCatalogPrice):[];
   picker.replaceChildren(...offers.map(offer=>new Option(offer.tier
    ?name[offer.tier]+' · '+money(offer.amount_paise/100)+(offer.billing_months===12?'/year':'/month')+' · '+offer.room_limit+' rooms'+(property.business_type==='hotel'?'':' · '+(offer.pos_bill_limit===null?'Unlimited':offer.pos_bill_limit)+' POS bills')
    :money(offer.amount_paise/100)+' · '+offer.extra_pos_bills+' extra POS bills',offer.offer_code)));
   render();
  }
  async function checkPayment(){
   const result=await request('verify',{attempt_id:pending.attempt_id});
   if(!isCurrent())return;
   if(result.status==='verified'){
    remember(null);render();status.textContent='Test payment verified.';await load();
   }else if(result.status==='expired'){
    remember(null);render();status.textContent='Test payment expired. You can start again.';
   }else status.textContent='Payment is awaiting confirmation.';
  }
  async function openPayment(){
   if(!pending){
    const chosen=offers.find(offer=>offer.offer_code===picker.value);
    if(!chosen)return;
    const verb=chosen.extra_pos_bills?'Recharge':plan?.tier===chosen.tier?'Renew':'Purchase';
    if(!root.confirm(verb+' for '+money(chosen.amount_paise/100)+' in Cashfree sandbox?'))return;
    remember({request_id:crypto.randomUUID(),catalog_version:chosen.catalog_version,offer_code:chosen.offer_code});
   }
   const session=await request('checkout',{request_id:pending.request_id,catalog_version:pending.catalog_version,offer_code:pending.offer_code});
   if(!isCurrent())return;
   if(!session.attempt_id)throw Error('Sandbox attempt unavailable');
   if(session.status==='check_payment'){
    remember({...pending,attempt_id:session.attempt_id,check_only:true});
    return checkPayment();
   }
   if(typeof session.payment_session_id!=='string'||!session.payment_session_id)throw Error('Sandbox session unavailable');
   if(session.amount*100!==catalog.value?.[pending.offer_code]?.amount_paise){
    remember({...pending,attempt_id:session.attempt_id,check_only:true});
    status.textContent='Test payment amount differs from the catalog. Check the existing payment status.';
    return;
   }
   remember({...pending,attempt_id:session.attempt_id});
   render();
   await loadSandboxCashfree();
   if(!isCurrent())return;
   const plans=dialog;
   // Cashfree appends its overlay outside the native dialog's top layer.
   suspendedPlans=plans;
   plans.close();
   try {
    await root.Cashfree({mode:'sandbox'}).checkout({paymentSessionId:session.payment_session_id,redirectTarget:'_modal'});
   }finally{
    if(suspendedPlans===plans)suspendedPlans=null;
    if(dialog===plans&&sandboxPanel===area&&owner()?.key===scope.key){
     if(!plans.open)plans.showModal();
     await checkPayment();
    }
   }
  }
  async function update(action){
   if(busy||!isCurrent())return;
   busy=true;area.setAttribute('aria-busy','true');pay.disabled=true;verify.disabled=true;
   status.textContent='Connecting to sandbox…';
   try{await action();}
   catch{if(isCurrent())status.textContent=pending?'Could not confirm the test payment. Retry the same attempt.':'Subscription sandbox is unavailable.';}
   finally{
    busy=false;
    if(isCurrent()){area.removeAttribute('aria-busy');pay.disabled=false;verify.disabled=false;render();}
   }
  }
  picker.addEventListener('change',render);
  pay.addEventListener('click',()=>void update(openPayment));
  verify.addEventListener('click',()=>void update(checkPayment));
  void load().then(()=>{if(isCurrent()&&pending)status.textContent='A test payment is saved for verification.';})
   .catch(()=>{if(isCurrent()){status.textContent='Subscription sandbox is unavailable.';render();}});
  return area;
 }
 function paidOffers(state,offers,businessType){
  if(!state||!Array.isArray(state.available_offer_codes))return [];
  return state.available_offer_codes.map(code=>offers?.[code]).filter(o=>o&&(o.extra_pos_bills
   ?businessType!=='hotel'&&state.active_term?.offer?.tier==='starter'
   :!state.next_term&&(!o.room_limit||state.active_rooms<=o.room_limit)));
 }
 function paidCheckout(scope){
  const area=doc().createElement('section');
  area.className='bh-subscription-purchase';
  area.setAttribute('aria-label','Paid subscription');
  area.innerHTML='<h3>Manage subscription</h3><p data-paid-summary></p><p role="status" data-paid-status>Checking payment availability…</p><label class="bh-field" hidden><span>Choose a plan</span><select aria-label="Choose a paid plan"></select></label><div class="bh-actions"><button type="button" class="btn" data-paid-pay hidden>Pay now</button><button type="button" class="btn secondary" data-paid-check hidden>Check payment</button><button type="button" data-paid-refresh>Refresh</button></div>';
  const summary=area.querySelector('[data-paid-summary]'),message=area.querySelector('[data-paid-status]');
  const picker=area.querySelector('select'),pay=area.querySelector('[data-paid-pay]'),check=area.querySelector('[data-paid-check]'),retry=area.querySelector('[data-paid-refresh]');
  const current=()=>paidPanel===area&&owner()?.key===scope.key&&tab==='plans'&&(dialog?.open||suspendedPlans===dialog);
  const key='bite_paid_subscription:'+scope.key;
  let state=null,available=false,busy=false,pending=null,options=[],lastPaidReadAt=0;
  try{pending=JSON.parse(root.localStorage.getItem(key)||'null');}catch{}
  function remember(value){
   pending=value;
   try{if(value)root.localStorage.setItem(key,JSON.stringify(value));else root.localStorage.removeItem(key);}catch{}
  }
  const offerName=o=>o.extra_pos_bills?'POS recharge':tiers.find(t=>t[1]===o.tier)?.[0]||'Plan';
  async function call(name,action,fields={}){
   const {data,error}=await ctx.sb.functions.invoke(name,{body:{action,property_id:scope.property.id,...fields}});
   if(error||data?.environment!=='production')throw Error('Subscription service unavailable');
   return data;
  }
  function paintPaid(){
   const term=state?.active_term,offer=term?.offer;
   const bits=[];
   if(state?.status==='active'&&offer){
    bits.push(offerName(offer)+' until '+dateFormat.format(new Date(term.ends_at))+' IST');
    if(scope.property.business_type!=='hotel')bits.push(offer.pos_bill_limit===null?'Unlimited POS bills':Math.max(0,offer.pos_bill_limit-term.included_pos_bills_used)+' included bills left');
    if(scope.property.business_type!=='restaurant')bits.push(state.active_rooms+' / '+offer.room_limit+' rooms');
   }else if(state?.status==='expired')bits.push('Paid plan expired');
   if(state?.next_term?.offer)bits.push(offerName(state.next_term.offer)+' scheduled '+dateFormat.format(new Date(state.next_term.starts_at))+' IST');
   if(state?.recharge_balance>0)bits.push(state.recharge_balance+' recharge bills left');
   summary.textContent=bits.join(' · ');
   picker.closest('label').hidden=!available||!!pending||!options.length||!!state?.pending_other_owner;
   pay.hidden=!available||!!state?.pending_other_owner||(pending?pending.check_only===true:!options.length);
   pay.textContent=pending?'Continue payment':'Pay '+(picker.value&&catalog.value?.[picker.value]?money(catalog.value[picker.value].amount_paise/100):'now');
   check.hidden=!pending?.attempt_id;
   for(const button of [pay,check,retry])button.disabled=busy;
  }
  async function load(automatic=false){
   lastPaidReadAt=Date.now();
   const selected=picker.value,previousAttempt=pending?.attempt_id;
   if(!automatic){available=false;paintPaid();}
   const result=await call('bite-paid-subscription-verify','status');
   if(!current())return;
   state=result.subscription;
   if(!state||!Array.isArray(state.available_offer_codes))throw Error('Invalid subscription status');
   available=result.sales_available===true;
   if(state.pending_checkout){
    const recovered=state.pending_checkout;
    remember({...recovered,check_only:pending?.attempt_id===recovered.attempt_id&&pending?.check_only===true});
   }else if(pending?.attempt_id)remember(null);
   options=paidOffers(state,catalog.value,scope.property.business_type);
   picker.replaceChildren(...options.map(o=>new Option(offerName(o)+' · '+money(o.amount_paise/100)+(o.extra_pos_bills?' / '+o.extra_pos_bills+' bills':o.billing_months===12?' / year':' / month'),o.offer_code)));
   if(options.some(o=>o.offer_code===selected))picker.value=selected;
   message.textContent=state.pending_other_owner?'An existing checkout needs the initiating Owner.':pending?'A previous payment is saved. Continue or check payment.':previousAttempt&&automatic?'Previous checkout is no longer pending. See the recorded plan status; do not infer payment success from this alone.':available?'Choose a plan. The displayed amount is the final payable price.':'New paid purchases are currently unavailable.';
   if(automatic)message.textContent+=' · Bite status refreshed '+dateFormat.format(new Date())+' IST. Provider confirmation is separate.';
   paintPaid();
  }
  async function verify(){
   if(!pending?.attempt_id)return;
   const result=await call('bite-paid-subscription-verify','verify',{attempt_id:pending.attempt_id});
   if(!current())return;
   if(result.status==='verified'||result.status==='closed_unpaid'){
    remember(null);await load();
    if(current())message.textContent=result.status==='verified'?'Payment verified. Your subscription has been recorded.':'Unpaid checkout closed. You can choose a plan again.';
   }else message.textContent=result.status==='awaiting_review'?'Payment needs review. Do not pay again.':'Payment is awaiting confirmation.';
  }
  async function checkout(){
   if(!available||state?.pending_other_owner)return;
   if(!pending){
    const chosen=options.find(o=>o.offer_code===picker.value);
    if(!chosen||!root.confirm('Pay '+money(chosen.amount_paise/100)+' for '+offerName(chosen)+'? This is a real payment.'))return;
    remember({request_id:root.crypto.randomUUID(),catalog_version:chosen.catalog_version,offer_code:chosen.offer_code,amount_paise:chosen.amount_paise});
   }
   const request=pending;
   const result=await call('bite-paid-subscription-checkout','checkout',{request_id:request.request_id,catalog_version:request.catalog_version,offer_code:request.offer_code});
   if(!current())return;
   if(typeof result.attempt_id!=='string')throw Error('Missing checkout reference');
   const amountMatches=result.amount_paise===request.amount_paise&&result.currency==='INR';
   remember({...request,attempt_id:result.attempt_id,check_only:!amountMatches||result.status==='check_payment'});
   if(!amountMatches){message.textContent='Checkout price differs. Check the existing payment; do not pay again.';return;}
   if(result.status==='check_payment')return verify();
   if(result.status!=='ready'||typeof result.payment_session_id!=='string'||!result.payment_session_id)throw Error('Payment session unavailable');
   await loadSandboxCashfree();
   if(!current())return;
   const plans=dialog;suspendedPlans=plans;plans.close();
   try{await root.Cashfree({mode:'production'}).checkout({paymentSessionId:result.payment_session_id,redirectTarget:'_modal'});}
   finally{
    if(suspendedPlans===plans)suspendedPlans=null;
    if(dialog===plans&&paidPanel===area&&owner()?.key===scope.key){
     if(!plans.open)plans.showModal();
     await verify();
    }
   }
  }
  async function run(action){
   if(busy||!current())return;
   busy=true;paintPaid();area.setAttribute('aria-busy','true');
   try{await action();}
   catch{if(current()){available=false;message.textContent='Could not confirm subscription status. Refresh or check your existing payment before paying again.';}}
   finally{busy=false;if(current()){area.removeAttribute('aria-busy');paintPaid();}}
  }
  picker.addEventListener('change',paintPaid);
  pay.addEventListener('click',()=>void run(checkout));
  check.addEventListener('click',()=>void run(verify));
  retry.addEventListener('click',()=>void run(load));
  // Only read the existing owner-scoped status endpoint automatically. Never
  // initiate checkout, verify against the provider or grant a plan on a timer.
  area._biteRefreshRecordedStatus=()=>{
   if(!current()||!dialog?.open||suspendedPlans===dialog||!area.isConnected||busy||doc()?.visibilityState!=='visible'||root.navigator?.onLine===false||
      doc()?.activeElement===picker||Date.now()-lastPaidReadAt<10000)return;
   void run(()=>load(true));
  };
  // Start after the dialog and panel are mounted.
  Promise.resolve().then(()=>run(load));
  return area;
 }
 function loadSandboxCashfree(){
  if(typeof root.Cashfree==='function')return Promise.resolve();
  if(!sandboxCashfree){
   sandboxCashfree=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://sdk.cashfree.com/js/v3/cashfree.js';
    const fail=()=>{clearTimeout(timeout);script.remove();reject(Error('Cashfree SDK unavailable'));};
    const timeout=setTimeout(fail,12000);
    script.onload=()=>{clearTimeout(timeout);if(typeof root.Cashfree==='function')resolve();else fail();};
    script.onerror=fail;
    document.head.append(script);
   }).catch(error=>{sandboxCashfree=null;throw error;});
  }
  return sandboxCashfree;
 }
 // Billing history is a read-only projection of the canonical paid ledger.
 // Downloading a previously verified receipt never creates a payment or bill.
 function normalizeReceiptHistory(data,propertyId){
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const validDate=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
  if(data?.version!==1||data.property_id!==propertyId||typeof data.has_more!=='boolean'||!Array.isArray(data.receipts)||
     data.receipts.length>20||(data.has_more&&data.receipts.length!==20))throw Error('Receipt history unavailable');
  const seen=new Set();
  for(const r of data.receipts){
   if(!r||typeof r.receipt_id!=='string'||!uuid.test(r.receipt_id)||seen.has(r.receipt_id)||
      !offerCodes.includes(r.offer_code)||r.currency!=='INR'||!Number.isSafeInteger(r.amount_paise)||r.amount_paise<=0||
      !validDate(r.verified_at)||!((r.starts_at===null&&r.ends_at===null)||
       (validDate(r.starts_at)&&validDate(r.ends_at)&&Date.parse(r.ends_at)>Date.parse(r.starts_at))))
    throw Error('Receipt history requires review');
   seen.add(r.receipt_id);
  }
  return data;
 }
 function receiptOfferName(code){
  return ({starter_year:'Starter - annual',plus_month:'Plus - monthly',plus_year:'Plus - annual',pro_month:'Pro - monthly',pro_year:'Pro - annual',pos_recharge_500:'POS recharge - 500 bills'})[code]||'Subscription';
 }
 function receiptPeriod(r){
  return r.starts_at&&r.ends_at?dateFormat.format(new Date(r.starts_at))+' - '+dateFormat.format(new Date(r.ends_at))+' IST':
   r.offer_code==='pos_recharge_500'?'POS recharge (no new plan term)':'Plan term not recorded; contact support.';
 }
 function receiptText(r,propertyName){
  return ['BITE - Payment receipt (not a tax invoice)','Property: '+String(propertyName||'').replace(/[\r\n]/g,' '),
   'Receipt ID: '+r.receipt_id,'Payment: Verified','Offer: '+receiptOfferName(r.offer_code),
   'Amount: INR '+(r.amount_paise/100).toFixed(2),'Verified at: '+dateFormat.format(new Date(r.verified_at))+' IST',
   'Term: '+receiptPeriod(r),'Copy of the existing Bite receipt. No new payment or usage recorded.'].join('\n');
 }
 function paidHistory(scope){
  const area=doc().createElement('section');
  area.className='bh-subscription-purchase';
  area.setAttribute('aria-label','Verified subscription receipts');
  area.innerHTML='<p role="status" data-history-status>Loading verified receipts…</p><div data-history-rows></div><div class="bh-actions"><button type="button" data-history-latest>Latest / refresh</button><button type="button" data-history-older hidden>Older receipts</button></div>';
  const status=area.querySelector('[data-history-status]'),list=area.querySelector('[data-history-rows]'),
   latest=area.querySelector('[data-history-latest]'),older=area.querySelector('[data-history-older]');
  const current=()=>historyPanel===area&&owner()?.key===scope.key&&tab==='history'&&dialog?.open&&area.isConnected;
  let page=null,cursor=null,busy=false,lastReadAt=0;
  const stamp=v=>dateFormat.format(new Date(v))+' IST';
  function paint(){
   if(!current())return;
   latest.disabled=busy;
   older.hidden=!page?.has_more;
   older.disabled=busy;
   if(!page)return;
   list.innerHTML=page.receipts.length?page.receipts.map(r=>
    '<article class="bh-subscription-purchase"><h3>'+esc(receiptOfferName(r.offer_code))+'</h3><p><strong>'+esc(money(r.amount_paise/100))+'</strong> · Payment verified</p><p>Verified: '+esc(stamp(r.verified_at))+'</p><p>'+esc(receiptPeriod(r))+'</p><small>Receipt ID: '+esc(r.receipt_id)+'</small><div class="bh-actions"><button type="button" data-history-download="'+esc(r.receipt_id)+'">Download receipt</button></div></article>').join(''):
    '<p>No verified paid receipts'+(cursor?' on this page':' for this property')+'. Pending or failed payments are not receipts.</p>';
  }
  async function load(next=null,automatic=false){
   if(!current()||busy)return;
   busy=true;lastReadAt=Date.now();
   if(!automatic)status.textContent='Loading verified receipts…';
   latest.disabled=true;older.disabled=true;
   try{
    const result=await ctx.sb.rpc('bite_owner_subscription_receipt_history_v1',{
     p_property:scope.property.id,p_before_at:next?.at??null,p_before_id:next?.id??null});
    if(!current())return;
    if(result.error)throw result.error;
    const loaded=normalizeReceiptHistory(result.data,scope.property.id);
    const changed=JSON.stringify(page)!==JSON.stringify(loaded)||JSON.stringify(cursor)!==JSON.stringify(next);
    page=loaded;cursor=next;
    if(changed)paint();
    status.textContent='Verified receipts · Updated '+stamp(new Date().toISOString());
   }catch{
    // Fail closed: revoked/expired access or a malformed response must not
    // leave previously loaded financial records downloadable in this view.
    if(current()){page=null;cursor=null;list.replaceChildren();status.textContent='Verified receipt history is unavailable. Refresh to try again.';}
   }finally{busy=false;if(current()){latest.disabled=false;older.hidden=!page?.has_more;older.disabled=false;}}
  }
  latest.addEventListener('click',()=>void load(null));
  older.addEventListener('click',()=>{
   const last=page?.receipts?.[page.receipts.length-1];
   if(page?.has_more&&last)void load({at:last.verified_at,id:last.receipt_id});
  });
  list.addEventListener('click',e=>{
   const button=e.target.closest('[data-history-download]');
   if(!button||!current())return;
   const r=page?.receipts?.find(x=>x.receipt_id===button.dataset.historyDownload);
   if(!r)return;
   try{
    const blob=new root.Blob([receiptText(r,scope.property.name)],{type:'text/plain;charset=utf-8'});
    const url=root.URL.createObjectURL(blob),a=doc().createElement('a');
    a.href=url;a.download='BITE-receipt-'+r.receipt_id+'.txt';a.hidden=true;doc().body.append(a);
    try{a.click();status.textContent='Receipt download requested. Reprint the same receipt without paying again.';}
    finally{a.remove();root.setTimeout(()=>root.URL.revokeObjectURL(url),60000);}
   }catch{status.textContent='Download unavailable on this device. The original receipt remains unchanged.';}
  });
  area._biteRefreshReceiptHistory=()=>{
   if(!current()||busy||cursor||doc()?.visibilityState!=='visible'||root.navigator?.onLine===false||Date.now()-lastReadAt<10000)return;
   void load(null,true);
  };
  Promise.resolve().then(()=>load(null));
  return area;
 }
 function renderDialog(){
  const scope=owner();if(!dialog||!scope)return;
  if(tab==='plans'&&usage.key===scope.key&&usage.value?.staging_setup?.purchase_enabled===false)tab='usage';
  dialog.querySelector('h2').textContent=tab==='plans'?'Choose a plan':tab==='history'?'Billing history':'Subscription & usage';
  dialog.querySelector('[data-sub-property-name]').textContent=scope.property.name;
  dialog.querySelector('[data-sub-back]').hidden=tab==='usage';
  const body=dialog.querySelector('[data-sub-content]');
  body.innerHTML=tab==='plans'?plansHtml():tab==='history'?'':usageHtml(scope.property);
  historyPanel=null;
  if(tab==='history'){historyPanel=paidHistory(scope);body.append(historyPanel);}
  if(tab==='plans'&&catalog.status==='ready'&&(doc().documentElement.dataset.biteSubscriptionSandbox==='true'||new URLSearchParams(root.location?.search).get('subscription_sandbox')==='1')){
   if(!sandboxPanel)sandboxPanel=sandboxCheckout(scope);
   body.append(sandboxPanel);
  }else if(tab==='plans'&&catalog.status==='ready'){
   if(!paidPanel)paidPanel=paidCheckout(scope);
   body.append(paidPanel);
  }else if(tab!=='plans'){
   paidPanel=null;
  }
 }
 function open(view='usage',anchor=doc()?.activeElement){
  if(!owner()||!doc()||(dialog&&suspendedPlans===dialog))return;
  closeMenu();
  if(!dialog){
   dialog=doc().createElement('dialog');dialog.id='biteOwnerSubscription';dialog.setAttribute('aria-labelledby','biteSubscriptionTitle');
   dialog.innerHTML='<header><button type="button" data-sub-back>Back</button><button type="button" data-sub-close aria-label="Close subscription">×</button></header><h2 id="biteSubscriptionTitle"></h2><p data-sub-property-name></p><div data-sub-content></div>';
   doc().body.append(dialog);
   const panel=dialog;
   panel.addEventListener('close',()=>{if(dialog!==panel||panel.open||suspendedPlans===panel)return;sandboxPanel=null;paidPanel=null;historyPanel=null;if(opener?.isConnected)opener.focus();opener=null;});
   dialog.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.hasAttribute('data-sub-close')){dialog.close();return;}
    if(b.hasAttribute('data-sub-start-trial')){void startTrial();return;}
    if(b.hasAttribute('data-sub-retry')){usage.loadedAt=0;void refresh(true);renderDialog();return;}
    if(b.hasAttribute('data-sub-catalog-retry')){void loadCatalog();dialog.querySelector('h2').focus();return;}
    if(b.dataset.subCycle){cycle=b.dataset.subCycle;renderDialog();dialog.querySelector('[data-sub-cycle="'+cycle+'"]')?.focus();return;}
    if(b.dataset.subTab||b.hasAttribute('data-sub-back')){
     tab=b.dataset.subTab||'usage';renderDialog();dialog.querySelector('h2').focus();
     if(tab==='plans')void loadCatalog();
    }
   });
   dialog.querySelector('h2').tabIndex=-1;
  }
  if(!dialog.open){opener=anchor;cycle='year';}
  tab=view;
  renderDialog();
  if(!dialog.open)dialog.showModal();
  dialog.querySelector('h2').focus();
  if(tab==='plans')void loadCatalog();
  void refresh();
 }
 function clear(){
  generation++;usage=empty();catalog=empty();sandboxPanel=null;paidPanel=null;historyPanel=null;suspendedPlans=null;closeMenu();
  if(dialog){const panel=dialog;dialog=null;opener=null;if(panel.open)panel.close();panel.remove();}
  doc()?.getElementById('biteSubscriptionReminder')?.remove();
  const button=doc()?.getElementById('biteDesktopSubscription');if(button)button.hidden=true;
 }
 function sync(){
  const scope=owner(),header=doc()?.querySelector('#mainApp>.main>.top');
  if(!scope){if(usage.key||dialog||menu)clear();return;}
  if(header){
   let desktop=doc().getElementById('biteDesktopSubscription');
   if(!desktop){
    desktop=doc().createElement('button');desktop.id='biteDesktopSubscription';desktop.type='button';desktop.setAttribute('aria-expanded','false');
    desktop.addEventListener('click',()=>propertyMenu(desktop));header.append(desktop);
   }
   if(usage.key&&usage.key!==scope.key)clear();
   desktop.hidden=false;desktop.textContent=scope.property.name;
   desktop.setAttribute('aria-label',scope.property.name+' property menu');
  }
  void refresh();
 }
 function init(context){
  ctx=context;
  root.addEventListener('bite:capabilities',sync);
  root.addEventListener('bite:owner-summary',sync);
  doc().addEventListener('click',e=>{if(menu&&!menu.contains(e.target)&&!menu._focus.contains(e.target))closeMenu();});
  doc().addEventListener('keydown',e=>{if(menu&&e.key==='Escape'){const anchor=menu._focus;closeMenu();anchor.focus();}});
  root.addEventListener('resize',paintHome);
  const refreshPaid=()=>{paidPanel?._biteRefreshRecordedStatus?.();historyPanel?._biteRefreshReceiptHistory?.();};
  root.setInterval?.(refreshPaid,60000);
  root.addEventListener('focus',refreshPaid);
  doc().addEventListener('visibilitychange',()=>{if(doc().visibilityState==='visible')refreshPaid();});
 }
 const api={init,clear,propertyMenu,paintHome,notices,open,normalize,trialNotices,normalizeCatalog,paidOffers,normalizeReceiptHistory,receiptText,eligibleTrial};
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.BiteOwnerSubscription=api;
})(typeof window!=='undefined'?window:globalThis);
