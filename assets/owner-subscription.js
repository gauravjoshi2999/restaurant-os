/* Public plan presentation and property-scoped trial usage in the existing Owner shell. */
(function(root){
 'use strict';
 const plans=[
  {name:'Starter',year:1499,bills:1000,rooms:15},
  {name:'Plus',month:399,year:3999,rooms:30},
  {name:'Pro',month:699,year:6999,rooms:60}
 ];
 const recharge={bills:500,price:199};
 const format=new Intl.NumberFormat('en-IN');
 const dateFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=n=>'₹'+format.format(n);
 const empty=()=>({key:'',status:'idle',value:null,loadedAt:0});
 let ctx,usage=empty(),generation=0,dialog=null,menu=null,opener=null,tab='usage',cycle='year';
 const doc=()=>root.document;
 function owner(){
  const access=ctx?.getAccess(),user=ctx?.getUser(),property=access?.property;
  return access?.role==='owner'&&property?.role==='owner'&&user?.id&&property?.id?{property,key:user.id+':'+property.id}:null;
 }
 function normalize(data){
  if(data?.status==='not_enrolled')return {status:data.status};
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
   usage={key:scope.key,status:'ready',loadedAt:Date.now(),value:normalize(data)};
  }catch{
   if(version!==generation||owner()?.key!==scope.key)return;
   usage={key:scope.key,status:'error',loadedAt:Date.now(),value:null};
  }finally{clearTimeout(timer);}
  paint();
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
   else{
    const days=Math.max(1,Math.ceil((Date.parse(data.ends_at)-Date.now())/86400000));
    const expired=data.status==='expired'||Date.parse(data.ends_at)<=Date.now();
    detail='<section class="bs-usage"><h3>30-day trial</h3><strong>'+(expired?'Trial ended':days+' '+(days===1?'day':'days')+' left')+'</strong><p>'+(expired?'Trial ended ':'Trial ends ')+dateFormat.format(new Date(data.ends_at))+' IST.</p><dl>'+
     (property.business_type==='hotel'?'':metric('POS bills',data.pos_bills_used,data.pos_bill_limit))+
     (property.business_type==='restaurant'?'':metric('Active rooms',data.active_rooms,data.room_limit))+'</dl>'+
     (!expired&&property.business_type!=='hotel'?'<p>'+format.format(data.pos_bills_remaining)+' POS bills left</p>':'')+'</section>';
   }
  }
  return detail+'<button class="bs-primary" type="button" data-sub-tab="plans">View plans</button><button type="button" data-sub-tab="history">Billing history</button>';
 }
 function plansHtml(){
  return '<div class="bs-cycle" role="group" aria-label="Billing period">'+['month','year'].map(option=>'<button type="button" data-sub-cycle="'+option+'" aria-pressed="'+(cycle===option)+'">'+(option==='month'?'Monthly':'Yearly')+'</button>').join('')+'</div>'+
   '<div class="bs-plans">'+plans.map(plan=>{const selected=plan[cycle]??plan.year;
    const period=cycle==='month'&&plan.month?'month':'year';
    return '<article><div><h3>'+plan.name+'</h3><strong>'+money(selected)+' / '+period+'</strong></div>'+
     '<p>'+(plan.bills?format.format(plan.bills)+' POS bills / year':'Unlimited POS bills')+' · '+plan.rooms+' rooms'+(!plan.month?' · Yearly only':'')+'</p></article>';
   }).join('')+'</div>'+
   '<details><summary>POS bill recharge <strong>'+money(recharge.price)+' · '+recharge.bills+' bills</strong></summary><p>Adds extra standard POS bills to an eligible plan. Recharge purchases are currently unavailable.</p></details>'+
   '<details><summary>Custom plan</summary><p>More than 60 rooms or multiple properties. Pricing is quoted per business.</p></details>'+
   '<p class="bs-note">Hotel checkout invoices are unlimited on active hotel plans.</p>'+
   '<p class="bs-note">Paid checkout is currently unavailable. Applicable taxes will be shown at checkout.</p>';
 }
 function renderDialog(){
  const scope=owner();if(!dialog||!scope)return;
  dialog.querySelector('h2').textContent=tab==='plans'?'Choose a plan':tab==='history'?'Billing history':'Subscription & usage';
  dialog.querySelector('[data-sub-property-name]').textContent=scope.property.name;
  dialog.querySelector('[data-sub-back]').hidden=tab==='usage';
  const body=dialog.querySelector('[data-sub-content]');
  body.innerHTML=tab==='plans'?plansHtml():tab==='history'?'<p>Paid subscription receipts are currently unavailable.</p>':usageHtml(scope.property);
 }
 function open(view='usage',anchor=doc()?.activeElement){
  if(!owner()||!doc())return;
  closeMenu();
  if(!dialog){
   dialog=doc().createElement('dialog');dialog.id='biteOwnerSubscription';dialog.setAttribute('aria-labelledby','biteSubscriptionTitle');
   dialog.innerHTML='<header><button type="button" data-sub-back>Back</button><button type="button" data-sub-close aria-label="Close subscription">×</button></header><h2 id="biteSubscriptionTitle"></h2><p data-sub-property-name></p><div data-sub-content></div>';
   doc().body.append(dialog);
   const panel=dialog;
   panel.addEventListener('close',()=>{if(dialog!==panel)return;if(opener?.isConnected)opener.focus();opener=null;});
   dialog.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.hasAttribute('data-sub-close')){dialog.close();return;}
    if(b.hasAttribute('data-sub-retry')){usage.loadedAt=0;void refresh(true);renderDialog();return;}
    if(b.dataset.subCycle){cycle=b.dataset.subCycle;renderDialog();dialog.querySelector('[data-sub-cycle="'+cycle+'"]')?.focus();return;}
    if(b.dataset.subTab||b.hasAttribute('data-sub-back')){
     tab=b.dataset.subTab||'usage';renderDialog();dialog.querySelector('h2').focus();
    }
   });
   dialog.querySelector('h2').tabIndex=-1;
  }
  if(!dialog.open){opener=anchor;cycle='year';}
  tab=view;
  renderDialog();
  if(!dialog.open)dialog.showModal();
  dialog.querySelector('h2').focus();
  void refresh();
 }
 function clear(){
  generation++;usage=empty();closeMenu();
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
 }
 const api={init,clear,propertyMenu,paintHome,notices,open,normalize,trialNotices};
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.BiteOwnerSubscription=api;
})(typeof window!=='undefined'?window:globalThis);
