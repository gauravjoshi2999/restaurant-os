/* Staged guest-only Smart Room surface. Existing public food and receipt link remain independent. */
(function(root){
'use strict';
const tokenPattern=/^[a-f0-9]{64}$/,keyPattern=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validKey=x=>typeof x==='string'&&keyPattern.test(x);
const validLine=x=>x&&validKey(x.menu_item_id)&&Number.isInteger(x.quantity)&&x.quantity>=1&&x.quantity<=20&&Array.isArray(x.option_choice_ids)&&x.option_choice_ids.every(validKey)&&(x.note===undefined||(typeof x.note==='string'&&x.note.length<=100));
function addLine(lines,line){
 if(!validLine(line))throw Error('Select a valid item and quantity from 1 to 20.');
 const normalized={menu_item_id:line.menu_item_id,quantity:line.quantity,option_choice_ids:[...new Set(line.option_choice_ids)].sort(),note:String(line.note||'').trim()};
 if(normalized.note.length>100)throw Error('Cooking note must be at most 100 characters.');
 const same=x=>x.menu_item_id===normalized.menu_item_id&&JSON.stringify(x.option_choice_ids)===JSON.stringify(normalized.option_choice_ids)&&x.note===normalized.note;
 const match=lines.findIndex(same);
 if(match>=0){const quantity=lines[match].quantity+normalized.quantity;if(quantity>20)throw Error('Quantity must be at most 20 per selection.');return lines.map((x,i)=>i===match?{...x,quantity}:x);}
 if(lines.length>=30)throw Error('Review your current cart first.');
 return [...lines,normalized];
}
const services={water:'Drinking water',assistance:'Assistance',housekeeping:'Housekeeping',checkout:'Request checkout'};
function validAttempt(saved){return !!saved&&validKey(saved.key)&&(
 (saved.kind==='service'&&typeof saved.service==='string'&&Object.hasOwn(services,saved.service)&&typeof saved.note==='string'&&saved.note.length<=250)||
 ((saved.kind===undefined||saved.kind==='food')&&validKey(saved.restaurant)&&Array.isArray(saved.lines)&&saved.lines.length>0&&saved.lines.length<=30&&saved.lines.every(validLine)&&typeof saved.quoteToken==='string'&&/^[a-f0-9]{32}$/.test(saved.quoteToken)));}
function readSavedAttempt(storage,key){
 try{
  const raw=storage.getItem(key);
  if(raw===null)return {status:'empty',attempt:null};
  const saved=JSON.parse(raw);
  if(validAttempt(saved))return {status:'pending',attempt:saved};
 }catch{}
 // Never silently replace a damaged or unreadable pending request with a fresh key.
 return {status:'blocked',attempt:null};
}
const recoveryWarning='Previous request information cannot be verified. Do not place another request. Ask reception to check the existing request.';
const state={token:'',sequence:0,view:null,requests:[],assistance:[],outlet:null,lines:[],quote:null,attempt:null,storageKey:null,recoveryBlocked:false,busy:false,mutation:null,readBarrier:null};
let sb,dialog,content,status,returnFocus,timer;
const current=(seq,token)=>seq===state.sequence&&token===state.token&&dialog?.open&&document.visibilityState!=='hidden';
const money=x=>'₹'+Number(x).toFixed(2);
const label=s=>({requested:'Requested',in_progress:'Preparing',ready:'Ready',completed:'Delivered',cancelled:'Rejected / cancelled'}[s]||'Checking');
function safeError(){return 'Unable to verify the latest hotel request. Check your connection or contact reception.';}
async function rpc(name,args){let timer;try{const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(safeError())),15000);});const r=await Promise.race([sb.rpc(name,args),deadline]);if(r.error){const e=Error(safeError());e.code=r.error.code;throw e;}return r.data;}finally{clearTimeout(timer);}}
function persist(){
 if(!state.storageKey||state.recoveryBlocked)return false;
 try{if(state.attempt)root.sessionStorage.setItem(state.storageKey,JSON.stringify(state.attempt));else root.sessionStorage.removeItem(state.storageKey);return true;}catch{return false;}
}
async function restoreAttempt(seq,token){
 if(!current(seq,token))return;
 state.recoveryBlocked=true;
 if(!root.crypto?.subtle)return;
 try{const bytes=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));if(!current(seq,token))return;
  state.storageKey='bite-room-pending:'+Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
  const recovery=readSavedAttempt(root.sessionStorage,state.storageKey);
  state.recoveryBlocked=recovery.status==='blocked';
  if(recovery.status==='pending')state.attempt=recovery.attempt;
 }catch{if(current(seq,token))state.recoveryBlocked=true;}
}
function clearView(){content.replaceChildren();state.view=null;state.requests=[];state.assistance=[];state.quote=null;}
function billSummary(bill){
 const keys=['charges','paid','balance','deposit_held'];
 if(!bill||typeof bill!=='object'||keys.some(k=>typeof bill[k]!=='number'||!Number.isFinite(bill[k])||Math.abs(bill[k])>Number.MAX_SAFE_INTEGER/100))return '';
 const row=(name,key)=>'<p>'+name+' <strong>'+money(bill[key])+'</strong></p>';
 return '<section class="bite-guest-refund"><h3>Current room bill</h3><p>Confirmed charges only. Pending requests are shown separately below.</p>'+row('Total charges','charges')+row('Paid / applied advance','paid')+row(bill.balance<0?'Credit balance':'Balance due','balance')+row('Refundable deposit held','deposit_held')+'<p>Reception confirms the final checkout invoice.</p></section>';
}
function checkoutNotice(v){
 const at=Date.parse(v.checkout_at),remaining=at-Date.parse(v.server_now);
 if(!Number.isFinite(remaining)||remaining<=0)return '';
 const date=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}).format(at);
 return '<section class="bite-guest-refund" role="status"><strong>Checkout · चेकआउट '+esc(date)+' IST</strong>'+
  (remaining<=1800000?'<p>Checking out soon? Request checkout below or call reception to extend your stay.</p><p lang="hi">चेकआउट का समय पास है। ठहराव बढ़ाने के लिए रिसेप्शन से बात करें।</p>':'')+'</section>';
}
const ui={page:'home',lang:'en',query:''};
const tr=(en,hi)=>ui.lang==='hi'?hi:en;
const screenNames=()=>({home:tr('Home','होम'),menu:tr('Food','खाना'),orders:tr('Orders','अनुरोध'),bill:tr('My stay','मेरा ठहराव'),services:tr('Services','सेवाएँ')});
const serviceLabel=k=>({water:tr('Drinking water','पीने का पानी'),assistance:tr('Reception assistance','रिसेप्शन सहायता'),housekeeping:tr('Housekeeping','कमरे की सफ़ाई'),checkout:tr('Request checkout','चेकआउट अनुरोध')}[k]||services[k]||'Service');
const srIcons={'home': '<svg class="sr-nav-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/></svg>', 'menu': '<svg class="sr-nav-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v8m0 2v8M18 3c-3 2-4 5-4 8h4m0-8v18"/></svg>', 'orders': '<svg class="sr-nav-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="3"/><path d="M9 4V2m6 2V2M9 10h6M9 14h6m-6 4h3"/></svg>', 'bill': '<svg class="sr-nav-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19v-8m18 8v-6a2 2 0 0 0-2-2H3m0 5h18M5 11V6h6a3 3 0 0 1 3 3v2"/></svg>', 'services': '<svg class="sr-nav-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18h18M5 15a7 7 0 1 1 14 0H5Zm7-9V3m-2 0h4"/></svg>'};
const navTab=(page,label)=>'<button type="button" data-sr="nav" data-page="'+page+'"><span class="sr-nav-glyph">'+srIcons[page]+'</span><span class="sr-nav-label">'+esc(label)+'</span></button>';
const tab=(page,label,extra='')=>'<button type="button" data-sr="nav" data-page="'+page+'" '+extra+'>'+esc(label)+'</button>';
const pushUI={token:'',key:null,enabled:false,pending:false,message:''};
function supportsGuestPush(){return !!(root.isSecureContext&&root.navigator?.serviceWorker&&root.PushManager&&root.Notification);}
function pushPanel(){
 const available=supportsGuestPush();
 const message=pushUI.message||tr('Get a discreet alert when your request changes, even when this page is closed.','पेज बंद होने पर भी अनुरोध बदलने की सूचना पाएँ।');
 const action=!available?'':pushUI.enabled?'push-off':pushUI.key?'push-on':'push-check';
 return '<aside class="sr-card sr-push"><strong>'+tr('Request notifications','अनुरोध की सूचनाएँ')+'</strong><p role="status">'+esc(available?message:tr('This browser does not support background alerts. Reopen your private stay link to check status.','इस ब्राउज़र में बैकग्राउंड सूचनाएँ उपलब्ध नहीं हैं। स्थिति के लिए निजी लिंक खोलें।'))+'</p>'+(action?'<button class="sr-outline" type="button" data-sr="'+action+'" '+(pushUI.pending?'disabled':'')+'>'+esc(pushUI.enabled?tr('Turn off alerts','सूचनाएँ बंद करें'):pushUI.key?tr('Allow notifications','सूचनाओं की अनुमति दें'):tr('Set up alerts','सूचनाएँ सेट करें'))+'</button>':'')+'</aside>';
}
function updatePushPanel(token){
 if(state.token!==token||pushUI.token!==token||!state.view)return;
 const panel=content.querySelector('.sr-push');if(panel)panel.outerHTML=pushPanel();
}
async function guestPushRegistration(){
 const worker=new URL('assets/guest-push/sw.js',root.location.href);
 worker.hash='';worker.search='';
 const reg=await root.navigator.serviceWorker.register(worker.href,{scope:new URL('./',worker).pathname});
 // The guest page is deliberately outside the worker scope; navigator.serviceWorker.ready
 // would wait for a controlling registration that must never control Owner or guest pages.
 if(!reg.active)await new Promise((resolve,reject)=>{
  const deadline=Date.now()+10000;
  const poll=()=>{if(reg.active)return resolve();if(Date.now()>=deadline)return reject(Error('Worker unavailable'));setTimeout(poll,100);};poll();
 });
 return reg;
}
function decodePushKey(key){
 if(typeof key!=='string'||!/^[A-Za-z0-9_-]{87}$/.test(key))throw Error('Invalid push key');
 const bytes=Uint8Array.from(root.atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='),x=>x.charCodeAt(0));
 if(bytes.length!==65||bytes[0]!==4)throw Error('Invalid push key');return bytes;
}
async function changeGuestPush(action){
 const token=state.token;
 if(!state.view||!supportsGuestPush()||pushUI.pending)return;
 if(pushUI.token!==token)Object.assign(pushUI,{token,key:null,enabled:false,pending:false,message:''});
 pushUI.pending=true;updatePushPanel(token);
 try{
  // Permission must be requested directly from explicit guest interaction.
  if(action==='push-on'){
   if(!pushUI.key)throw Error('Configuration unavailable');
   const permission=await root.Notification.requestPermission();
   if(state.token!==token)return;
   if(permission!=='granted'){pushUI.message=tr('Notifications were not allowed. Keep or reopen your private stay link.','सूचना की अनुमति नहीं मिली। निजी लिंक से स्थिति देखें।');return;}
  }
  if(state.token!==token)return;
  const reg=await guestPushRegistration();
  const existing=await reg.pushManager.getSubscription();
  if(action==='push-off'){
   if(existing){const removed=await rpc('bite_guest_push_set_v1',{p_token:token,p_endpoint:existing.endpoint,p_enable:false});if(removed===true)await existing.unsubscribe();}
   if(state.token!==token)return;
   pushUI.enabled=false;pushUI.message=tr('Alerts are off for this device.','इस डिवाइस की सूचनाएँ बंद हैं।');return;
  }
  if(action==='push-check'){
   const config=await rpc('bite_guest_push_config_v1',{p_token:token,p_endpoint:existing?.endpoint||null});
   if(state.token!==token)return;
   if(!config?.enabled){pushUI.key=null;pushUI.message=tr('Background alerts are not enabled at this hotel yet. Check your private stay link for updates.','होटल में अभी बैकग्राउंड सूचनाएँ चालू नहीं हैं। निजी लिंक से स्थिति देखें।');return;}
   decodePushKey(config.public_key);pushUI.key=config.public_key;pushUI.enabled=!!config.subscribed;
   pushUI.message=pushUI.enabled?tr('Alerts are enabled on this device.','इस डिवाइस पर सूचनाएँ चालू हैं।'):tr('Tap Allow notifications to receive alerts.','सूचनाएँ पाने के लिए अनुमति दें।');return;
  }
  const sub=existing||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodePushKey(pushUI.key)});
  try{await rpc('bite_guest_push_set_v1',{p_token:token,p_endpoint:sub.endpoint,p_enable:true});}
  catch(e){if(!existing)await sub.unsubscribe().catch(()=>{});throw e;}
  if(state.token!==token)return;
  pushUI.enabled=true;pushUI.message=tr('Alerts are enabled on this device.','इस डिवाइस पर सूचनाएँ चालू हैं।');
 }catch{
  if(state.token===token)pushUI.message=tr('Could not verify alerts. Check your private link or contact reception.','सूचनाओं की पुष्टि नहीं हुई। निजी लिंक देखें या रिसेप्शन से संपर्क करें।');
 }finally{if(pushUI.token===token){pushUI.pending=false;updatePushPanel(token);}}
}
function displayPage(){
 if(!content)return;
 for(const node of content.querySelectorAll('[data-sr-page]'))node.hidden=node.dataset.srPage!==ui.page;
 for(const node of content.querySelectorAll('[data-sr="nav"]'))node.setAttribute('aria-current',node.dataset.page===ui.page?'page':'false');
 if(ui.page==='menu')applyMenuSearch();
}
function applyMenuSearch(){
 const query=ui.query.trim().toLocaleLowerCase();
 for(const node of content.querySelectorAll('[data-sr-item]'))node.hidden=!node.textContent.toLocaleLowerCase().includes(query);
}
function render(){
 if(!state.view)return;
 const v=state.view,outlets=v.outlets||[],out=outlets.find(x=>x.id===state.outlet)||outlets[0];state.outlet=out?.id||null;
 const foodEnabled=!!(out&&v.food_enabled);
 if(!foodEnabled&&ui.page==='menu')ui.page='home';
 const allowed=Array.isArray(v.services)?v.services.filter(x=>Object.hasOwn(services,x)):[];
 const locked=state.recoveryBlocked||!!state.attempt;
 const orderState=s=>({requested:tr('Awaiting confirmation','स्वीकृति लंबित'),in_progress:tr('Preparing','तैयार हो रहा है'),ready:tr('Ready for delivery','डिलीवरी के लिए तैयार'),completed:tr('Delivered','पहुँच गया'),cancelled:tr('Rejected / cancelled','अस्वीकृत / रद्द')}[s]||label(s));
 const orders=state.requests.map(x=>'<article class="sr-card sr-order"><div class="sr-row"><strong>'+esc(orderState(x.status))+'</strong><span class="sr-pill">'+money(x.quoted_total)+'</span></div><p>'+esc((x.items||[]).map(z=>z.quantity+'× '+z.item_name).join(', '))+'</p><div class="sr-track" aria-hidden="true">'+['requested','in_progress','ready','completed'].map((k,i)=>'<i class="'+(x.status!=='cancelled'&&i<=['requested','in_progress','ready','completed'].indexOf(x.status)?'on':'')+'"></i>').join('')+'</div><small>'+esc(x.posted?tr('Posted to room bill','कमरे के बिल में जुड़ा'):x.status==='cancelled'?tr('Not posted','बिल में नहीं जुड़ा'):tr('Pending — not a final charge','अभी अंतिम शुल्क नहीं'))+'</small>'+(x.reason?'<p role="status">'+esc(x.reason)+'</p>':'')+'</article>').join('');
 const serviceRows=state.assistance.map(x=>'<article class="sr-card sr-order"><div class="sr-row"><strong>'+esc(serviceLabel(x.service))+'</strong><span class="sr-pill">'+esc(x.status==='completed'?tr('Completed','पूरा हुआ'):x.status==='in_progress'?tr('In progress','काम जारी'):orderState(x.status))+'</span></div><p>'+esc(x.note||'')+'</p><small>'+tr('No charge','निःशुल्क')+(x.overdue?' · '+tr('Awaiting staff','स्टाफ की प्रतीक्षा'):'')+'</small>'+(x.resolution?'<p>'+esc(x.resolution)+'</p>':'')+'</article>').join('');
 const pending=state.requests.filter(x=>!['completed','cancelled'].includes(x.status)).length+state.assistance.filter(x=>!['completed','cancelled'].includes(x.status)).length;
 const banner='<header class="sr-hero"><div class="sr-row"><small>'+tr('WELCOME TO','आपका स्वागत है')+'</small><button data-sr="language" type="button" class="sr-lang" aria-label="Change language">'+(ui.lang==='en'?'हिंदी':'English')+'</button></div><h2>'+esc(v.property.name)+'</h2><p>'+tr('Your private hotel concierge','आपकी निजी होटल सेवाएँ')+'</p><div class="sr-row"><strong>'+tr('Room ','कमरा ')+esc(v.room_number)+'</strong><span class="sr-pill">'+tr('Active stay','चालू ठहराव')+'</span></div></header>';
 const phone=String(v.property.phone||'').replace(/[ ()-]/g,'');
 const call=/^\+?\d{7,15}$/.test(phone)?'<a class="sr-call" href="tel:'+esc(phone)+'">'+tr('Call reception','रिसेप्शन को कॉल')+'</a>':'';
 let recovery='';
 if(state.recoveryBlocked)recovery='<aside class="sr-warning" role="alert">'+esc(recoveryWarning)+'</aside>';
 else if(state.attempt)recovery='<aside class="sr-warning"><p>'+tr('Previous request needs confirmation. Retry the same request; avoid duplicates.','पिछला अनुरोध जाँचें। उसी अनुरोध को दोबारा भेजें।')+'</p><button data-sr="retry" type="button">'+tr('Retry same request','वही अनुरोध फिर भेजें')+'</button></aside>';
 const serviceTile=(k,sub)=>'<button class="sr-tile" data-sr="choose-service" data-service="'+esc(k)+'" type="button"><strong>'+esc(serviceLabel(k))+'</strong><small>'+esc(sub)+'</small></button>';
 const home='<section data-sr-page="home"><div class="sr-section-head"><h3>'+tr('How may we help?','हम आपकी क्या सहायता करें?')+'</h3></div><div class="sr-tiles">'+(foodEnabled?tab('menu',tr('Order food','खाना मँगाएँ'),'class="sr-tile sr-food"'): '')+
 allowed.filter(k=>k!=='checkout').map(k=>serviceTile(k,k==='water'?tr('Deliver to your room','कमरे तक सेवा'):k==='housekeeping'?tr('Request cleaning','सफ़ाई का अनुरोध'):tr('Speak with our team','होटल से सहायता'))).join('')+
 tab('bill',tr('Room bill & checkout','कमरे का बिल और चेकआउट'),'class="sr-tile"')+tab('orders',tr('Track requests','अनुरोध की स्थिति')+' · '+pending,'class="sr-tile"')+'</div>'+checkoutNotice(v)+call+'</section>';
 const menuCards=foodEnabled?(out.menu||[]).map(x=>'<button type="button" class="sr-menu-item" data-sr="pick-item" data-id="'+esc(x.id)+'" data-sr-item><span><strong>'+esc(x.name)+'</strong><small>'+tr('View / customize','चुनें / अपनी पसंद')+'</small></span><b>'+money(x.price)+'</b></button>').join(''):'';
 let form='';
 if(foodEnabled&&!locked){form='<label>'+tr('Hotel restaurant','होटल रेस्टोरेंट')+'<select id="biteSRRestaurant">'+outlets.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===out.id?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label><label>'+tr('Search menu','मेनू खोजें')+'<input id="biteSRSearch" type="search" maxlength="100" placeholder="'+tr('Search dishes','खाने का नाम')+'" value="'+esc(ui.query)+'"></label><div class="sr-menu-list">'+menuCards+'</div><section class="sr-card" id="srCustomize"><h3>'+tr('Customize your selection','अपनी पसंद चुनें')+'</h3><label>'+tr('Choose food','खाना चुनें')+'<select id="biteSRItem">'+(out.menu||[]).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+' · '+money(x.price)+'</option>').join('')+'</select></label><div id="biteSROptions"></div><label>'+tr('Quantity','मात्रा')+'<input id="biteSRQuantity" type="number" min="1" max="20" value="1" inputmode="numeric"></label><label>'+tr('Cooking note (optional)','खाने की पसंद (वैकल्पिक)')+'<input id="biteSRNote" maxlength="100"></label><button data-sr="add" type="button">'+tr('Add item','कार्ट में जोड़ें')+'</button></section><section class="sr-card"><h3>'+tr('Your cart','आपका कार्ट')+'</h3>'+state.lines.map((x,j)=>'<div class="sr-row sr-cart"><span>'+esc(x.quantity)+'× '+esc((out.menu||[]).find(m=>m.id===x.menu_item_id)?.name||'Menu item')+'</span><button class="sr-outline" type="button" data-sr="remove" data-index="'+j+'">'+tr('Remove','हटाएँ')+'</button></div>').join('')+(state.lines.length?'<button data-sr="quote" type="button">'+tr('Review price','कीमत जाँचें')+'</button>':'<p>'+tr('Choose an item from the menu.','मेनू से खाना चुनें।')+'</p>')+'</section>'+
 (state.quote?'<section class="sr-card sr-quote"><h3>'+tr('Review your request','ऑर्डर की समीक्षा')+'</h3>'+state.quote.lines.map(x=>'<p>'+esc(x.quantity)+'× '+esc(x.item_name)+' · '+esc((x.options||[]).map(o=>o.name).join(', '))+' · '+money(x.line_total)+'</p>').join('')+'<div class="sr-row"><b>'+tr('Total','कुल')+'</b><strong>'+money(state.quote.food_subtotal)+'</strong></div><p>'+tr('Charged only after confirmed delivery.','डिलीवरी की पुष्टि के बाद ही बिल में जुड़ेगा।')+'</p><button data-sr="submit" type="button">'+tr('Send food request','ऑर्डर भेजें')+'</button></section>':'');}
 const freeForm=!locked&&allowed.length?'<label>'+tr('Service','सेवा')+'<select id="biteSRService">'+allowed.map(x=>'<option value="'+esc(x)+'">'+esc(serviceLabel(x))+'</option>').join('')+'</select></label><label>'+tr('Request details (optional)','विवरण (वैकल्पिक)')+'<textarea id="biteSRServiceNote" maxlength="250" rows="3"></textarea></label><p>'+tr('No charge. Checkout is completed by reception.','निःशुल्क। चेकआउट रिसेप्शन पूरा करेगा।')+'</p><button data-sr="service" type="button">'+tr('Send service request','अनुरोध भेजें')+'</button>':'';
 const menu='<section data-sr-page="menu"><h3>'+tr('In-room dining','कमरे में खाना')+'</h3>'+form+'</section>';
 const tasks='<section data-sr-page="orders"><div class="sr-row"><h3>'+tr('Track your requests','अपने अनुरोध देखें')+'</h3><button class="sr-outline" data-sr="refresh" type="button">'+tr('Refresh','ताज़ा करें')+'</button></div>'+'<p>'+tr('Keep this page open for live updates. If you close it, reopen your private link or contact reception.','लाइव अपडेट के लिए यह पेज खुला रखें। बंद होने पर निजी लिंक फिर खोलें या रिसेप्शन से संपर्क करें।')+'</p>'+pushPanel()+orders+serviceRows+(!orders&&!serviceRows?'<p>'+tr('No requests recorded yet.','अभी कोई अनुरोध नहीं है।')+'</p>':'')+'</section>';
 const bill='<section data-sr-page="bill"><h3>'+tr('Your stay','आपका ठहराव')+'</h3>'+checkoutNotice(v)+billSummary(v.bill)+(allowed.includes('checkout')?serviceTile('checkout',tr('Reception confirms your departure','रिसेप्शन प्रस्थान की पुष्टि करेगा')):'')+(allowed.includes('assistance')?'<button class="sr-outline" data-sr="extend" type="button">'+tr('Request stay extension','ठहराव बढ़ाने का अनुरोध')+'</button>':'')+call+'</section>';
 const servicesPage='<section data-sr-page="services"><h3>'+tr('Room assistance','कमरे की सहायता')+'</h3>'+freeForm+call+'</section>';
 const links=['home',...(foodEnabled?['menu']:[]),'orders','bill','services'];
 content.innerHTML='<div class="sr-app">'+banner+recovery+'<div class="sr-content">'+home+menu+tasks+bill+servicesPage+'</div><nav class="sr-nav" aria-label="Guest navigation">'+links.map(k=>navTab(k,screenNames()[k])).join('')+'</nav></div>';
 if(foodEnabled&&!locked)renderOptions();
 displayPage();
 for(const node of content.querySelectorAll('button,input,select,textarea'))node.disabled=state.busy;
}
function renderOptions(){
 const out=state.view?.outlets?.find(x=>x.id===state.outlet),item=out?.menu?.find(x=>x.id===content.querySelector('#biteSRItem')?.value),box=content.querySelector('#biteSROptions');
 if(!box)return;box.innerHTML=(item?.option_groups||[]).map(g=>'<fieldset><legend>'+esc(g.name)+' · choose '+esc(g.min_select)+'–'+esc(g.max_select)+'</legend>'+g.choices.map(c=>'<label><input type="checkbox" data-choice value="'+esc(c.id)+'"> '+esc(c.name)+' ('+money(c.price_delta)+')</label>').join('')+'</fieldset>').join('');
}
async function refresh({initial=false}={}){
 if(!state.token||document.visibilityState==='hidden')return;
 const seq=++state.sequence,token=state.token,startedMutation=state.mutation,startedBarrier=state.readBarrier;status.textContent='Checking hotel access…';
 try{
  const [v,requests,assistance]=await Promise.all([rpc('bite_room_guest_view_v1',{p_token:token}),rpc('bite_guest_food_list_v1',{p_token:token}),rpc('bite_guest_assistance_list_v1',{p_token:token})]);
  if(!current(seq,token))return;
  if(!v?.property?.name||!Array.isArray(v.outlets)||!Array.isArray(requests)||!Array.isArray(assistance))throw Error(safeError());
  // Ignore earlier successful reads even after a newer mutation has finished.
  if(state.readBarrier!==startedBarrier||(state.busy&&state.mutation!==startedMutation))return;
  const previousOutlet=state.view?.outlets?.find(x=>x.id===state.outlet);
  state.view=v;state.requests=requests;state.assistance=assistance;
  if(initial||!state.storageKey||state.recoveryBlocked)await restoreAttempt(seq,token);
  if(!current(seq,token)||state.readBarrier!==startedBarrier)return;
  if(!state.recoveryBlocked&&state.attempt&&(state.attempt.kind==='service'?assistance:requests).some(x=>x.request_key===state.attempt.key)){const food=state.attempt.kind!=='service';state.attempt=null;if(food){state.lines=[];state.quote=null;}persist();}
  // A pending attempt is immutable. Only an unsent cart can be invalidated by a menu refresh.
  let cartNotice='';
  if(!state.busy&&!state.attempt&&!state.recoveryBlocked&&state.lines.length){
   const nextOutlet=v.food_enabled?v.outlets.find(x=>x.id===state.outlet):null;
   const selection=state.lines.map(line=>({line,previous:previousOutlet?.menu?.find(x=>x.id===line.menu_item_id),next:nextOutlet?.menu?.find(x=>x.id===line.menu_item_id)}));
   if(selection.some(({line,next})=>!next||line.option_choice_ids.some(id=>!next.option_groups?.some(g=>g.choices?.some(c=>c.id===id))))){
    state.lines=[];state.quote=null;cartNotice='Hotel access verified. Cart cleared because the restaurant, item or option is no longer available. Choose again.';
   }else if(state.quote&&selection.some(({previous,next})=>!previous||previous.price!==next.price||JSON.stringify(previous.option_groups||[])!==JSON.stringify(next.option_groups||[]))){
    state.quote=null;cartNotice='Hotel access verified. Menu price or options changed; review the current price before sending.';
   }
  }
  // Refresh authorization and request status without erasing an unsent service
  // draft. Never carry it across an initial open, a completed submission,
  // revoked access or a service removed by the latest authoritative view.
  const serviceSelect=content.querySelector('#biteSRService'),serviceNote=content.querySelector('#biteSRServiceNote');
  const serviceDraft=!initial&&!state.busy&&!state.recoveryBlocked&&!state.attempt&&serviceSelect&&serviceNote?{service:serviceSelect.value,note:serviceNote.value}:null;
  const foodOutlet=content.querySelector('#biteSRRestaurant'),foodItem=content.querySelector('#biteSRItem'),foodQuantity=content.querySelector('#biteSRQuantity'),foodNote=content.querySelector('#biteSRNote');
  const foodDraft=!initial&&!state.busy&&!state.recoveryBlocked&&!state.attempt&&foodOutlet&&foodItem&&foodQuantity&&foodNote?{outlet:foodOutlet.value,item:foodItem.value,quantity:foodQuantity.value,note:foodNote.value,choices:Array.from(content.querySelectorAll('[data-choice]:checked'),n=>n.value)}:null;
  render();
  if(serviceDraft){
   const select=content.querySelector('#biteSRService'),note=content.querySelector('#biteSRServiceNote');
   if(select&&note&&Array.from(select.options).some(o=>o.value===serviceDraft.service)){select.value=serviceDraft.service;note.value=serviceDraft.note;}
  }
  let foodChanged=false;
  if(foodDraft){
   const outlet=content.querySelector('#biteSRRestaurant'),item=content.querySelector('#biteSRItem'),quantity=content.querySelector('#biteSRQuantity'),note=content.querySelector('#biteSRNote');
   if(outlet&&item&&quantity&&note&&outlet.value===foodDraft.outlet&&Array.from(item.options).some(o=>o.value===foodDraft.item)){
    item.value=foodDraft.item;renderOptions();
    const choices=Array.from(content.querySelectorAll('[data-choice]'));
    if(foodDraft.choices.every(id=>choices.some(n=>n.value===id))){quantity.value=foodDraft.quantity;note.value=foodDraft.note;for(const n of choices)n.checked=foodDraft.choices.includes(n.value);}
    else foodChanged=true;
   }else foodChanged=true;
  }
  status.textContent=state.recoveryBlocked?recoveryWarning:cartNotice?cartNotice:foodChanged?'Hotel access verified. Menu changed; review the food selection and options again.':'Hotel access verified.';
 }catch(e){if(!current(seq,token))return;clearView();status.textContent=e.code==='42501'?'Guest access expired or revoked. Ask reception for a new link.':safeError();content.innerHTML='<button type="button" data-sr="refresh">Retry access</button>';}
}
async function mutate(action,serviceDetails){
 if(state.busy||!state.view)return;
 if(state.recoveryBlocked){status.textContent=recoveryWarning;return;}
 const seq=state.sequence,token=state.token,operation={};
 state.mutation=operation;state.readBarrier=operation;state.busy=true;for(const node of content.querySelectorAll('button,input,select,textarea'))node.disabled=true;
 try{
  if(action==='quote'){
   if(!state.lines.length||state.attempt)return;
   const q=await rpc('bite_room_guest_quote_v1',{p_token:token,p_restaurant:state.outlet,p_lines:state.lines});
   if(!current(seq,token))return;
   if(!Array.isArray(q?.lines)||!/^[a-f0-9]{32}$/.test(q.quote_token||'')||!Number.isFinite(Number(q.food_subtotal))||Number(q.food_subtotal)<=0)throw Error('Price could not be verified.');
   state.quote=q;status.textContent='Review the server price before submitting.';
  }else{
   if(!state.attempt){
    if(!root.crypto?.randomUUID)throw Error('Secure retry key unavailable. Contact reception.');
    if(action==='service'){
     if(!state.view.services?.includes(serviceDetails?.service)||String(serviceDetails?.note||'').length>250)throw Error('Select an enabled service and check its details.');
     state.attempt={kind:'service',key:root.crypto.randomUUID(),service:serviceDetails.service,note:String(serviceDetails.note||'').trim()};
    }else{
     if(!state.quote)throw Error('Review your current price first.');
     state.attempt={kind:'food',key:root.crypto.randomUUID(),restaurant:state.outlet,lines:state.lines,quoteToken:state.quote.quote_token};
    }
   }
   if(!persist())throw Error('Safe request storage unavailable. Ask reception to verify the existing request before retrying.');
   const p=state.attempt;
   const result=p.kind==='service'?await rpc('bite_guest_assistance_submit_v1',{p_token:token,p_request:p.key,p_service:p.service,p_note:p.note}):
    await rpc('bite_guest_food_submit_v1',{p_token:token,p_restaurant:p.restaurant,p_request:p.key,p_lines:p.lines,p_quote_token:p.quoteToken});
   if(!current(seq,token))return;
   if(!result?.id||!['requested','in_progress','ready','completed','cancelled'].includes(result.status))throw Error(safeError());
   state.attempt=null;if(p.kind!=='service'){state.lines=[];state.quote=null;}ui.page='orders';persist();status.textContent='Request recorded. No new payment was collected.';
   await refresh();
  }
 }catch(e){if(current(seq,token)){
  if(e?.code==='42501'){
   // A denied operation may mean an expired stay or a disabled service. Hide
   // the old guest view until a fresh read verifies access; keep retry evidence.
   state.sequence++;clearView();status.textContent='Guest access or service could not be verified. Refresh access or contact reception.';
   content.innerHTML='<button type="button" data-sr="refresh">Retry access</button>';
  }else status.textContent=state.attempt?'Request outcome is unknown. Refresh status or retry the same request. Do not submit a duplicate.':(e.message||safeError());
 }}
 finally{if(state.mutation===operation&&state.token===token){state.mutation=null;state.busy=false;if(dialog.open&&document.visibilityState!=='hidden')render();}}
}
function close(){
 state.sequence++;state.token='';state.attempt=null;state.storageKey=null;state.recoveryBlocked=false;state.lines=[];state.outlet=null;state.mutation=null;state.busy=false;clearView();dialog.close();clearInterval(timer);delete document.body.dataset.guestStayOpen;
 if(new URLSearchParams(root.location.hash.slice(1)).has('room'))history.replaceState(null,'',root.location.pathname+root.location.search);returnFocus?.focus?.();
}
function open(token){
 if(!dialog.open){returnFocus=document.activeElement;dialog.showModal();}
 if(state.token!==token){ui.page='home';ui.query='';state.sequence++;state.token=token;state.lines=[];state.quote=null;state.attempt=null;state.outlet=null;state.storageKey=null;state.recoveryBlocked=false;state.mutation=null;state.busy=false;clearView();}
 document.body.dataset.guestStayOpen='true';const sheet=document.getElementById('biteLocationSheet');if(sheet){sheet.hidden=true;document.body.classList.remove('bite-location-locked');}
 clearInterval(timer);if(!tokenPattern.test(token)){clearView();status.textContent='Invalid guest link. Ask reception for a valid stay link.';return;}void refresh({initial:true});timer=setInterval(()=>{if(!state.busy&&dialog.open&&document.visibilityState==='visible')void refresh();},30000);
}
function guestToken(hash){
 const entries=[...new URLSearchParams(String(hash||'').replace(/^#/,''))];
 return entries.length===1&&entries[0][0]==='room'&&tokenPattern.test(entries[0][1])?entries[0][1]:null;
}
function init(client){
 sb=client;dialog=document.createElement('dialog');dialog.id='biteSmartRoomDialog';dialog.className='bite-guest-stay';dialog.setAttribute('aria-labelledby','biteSmartRoomTitle');
 dialog.innerHTML='<div class="bite-guest-stay-head"><div><small>BITE · SMART ROOM</small><h2 id="biteSmartRoomTitle">Guest services</h2></div><button type="button" data-sr-close aria-label="Close guest services">×</button></div><p role="status" aria-live="polite" data-sr-status></p><div data-sr-content></div>';
 document.body.append(dialog);content=dialog.querySelector('[data-sr-content]');status=dialog.querySelector('[data-sr-status]');dialog.querySelector('[data-sr-close]').onclick=close;
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 content.addEventListener('input',e=>{if(e.target.id==='biteSRSearch'){ui.query=e.target.value;applyMenuSearch();}});
 content.addEventListener('change',e=>{
  if(e.target.id==='biteSRRestaurant'){if(state.lines.length){status.textContent='Remove your current cart items before changing restaurant.';render();return;}state.outlet=e.target.value;state.quote=null;render();}
  if(e.target.id==='biteSRItem')renderOptions();
 });
 content.addEventListener('click',e=>{
  const target=e.target.closest('[data-sr]');if(!target||state.busy)return;const a=target.dataset.sr;
  if(['push-check','push-on','push-off'].includes(a)){void changeGuestPush(a);return;}
  if(a==='language'){ui.lang=ui.lang==='en'?'hi':'en';void refresh();return;}
  if(a==='nav'){ui.page=target.dataset.page;displayPage();return;}
  if(a==='refresh'){void refresh();return;}
  if(!state.view)return;
  if(a==='choose-service'||a==='extend'){
   if(state.recoveryBlocked||state.attempt){ui.page='orders';displayPage();return;}
   ui.page='services';displayPage();const field=content.querySelector('#biteSRService');if(field)field.value=a==='extend'?'assistance':target.dataset.service;
   if(a==='extend')content.querySelector('#biteSRServiceNote').value=tr('I would like to extend my stay. Please confirm availability and rent.','मैं ठहराव बढ़ाना चाहता हूँ। उपलब्धता और किराये की पुष्टि करें।');
   return;
  }
  if(a==='pick-item'){const item=content.querySelector('#biteSRItem');if(item){item.value=target.dataset.id;renderOptions();content.querySelector('#srCustomize')?.scrollIntoView?.({block:'nearest'});}return;}
  if(a==='remove'){state.lines=state.lines.filter((_,j)=>j!==Number(target.dataset.index));state.quote=null;render();return;}
  if(a==='add'){try{const line={menu_item_id:content.querySelector('#biteSRItem').value,quantity:Number(content.querySelector('#biteSRQuantity').value),option_choice_ids:[...content.querySelectorAll('[data-choice]:checked')].map(x=>x.value),note:content.querySelector('#biteSRNote').value};state.lines=addLine(state.lines,line);state.quote=null;render();}catch(error){status.textContent=error.message;}return;}
  if(a==='service'){void mutate(a,{service:content.querySelector('#biteSRService')?.value,note:content.querySelector('#biteSRServiceNote')?.value});return;}
  if(['quote','submit','retry'].includes(a))void mutate(a);
 });
 document.addEventListener('visibilitychange',()=>{if(!dialog.open)return;if(document.visibilityState==='hidden'){state.sequence++;clearView();status.textContent='Guest information hidden.';}else void refresh();});
 function route(){const t=guestToken(root.location.hash);if(t){if(state.token!==t)Object.assign(pushUI,{token:t,key:null,enabled:false,pending:false,message:''});open(t);}else if(dialog.open)close();}
 root.addEventListener('hashchange',route);root.addEventListener('online',()=>{if(dialog.open&&!state.busy)void refresh();});route();
}
if(typeof module!=='undefined'&&module.exports)module.exports={addLine,validAttempt,readSavedAttempt,billSummary,guestToken};else root.BiteSmartRoom={init};
})(typeof window!=='undefined'?window:globalThis);
