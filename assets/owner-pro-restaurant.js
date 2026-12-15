/* BITE Owner Professional — exact approved restaurant presentation.
 * Reference SHA256 52b67593964e882809486132a6d906211de18e0cb67c65385581ff017097176b
 * Backend rows are the source of truth; no sample seed or browser ledger. */
(function(root){'use strict';
root.BiteOwnerProfessional.register('restaurant',function(A){
'use strict';
const document=A.dom;
const R={menu:[],addons:[],optionGroups:[],customers:[],draft:null,filters:{},held:[],bills:[],tables:[],orders:[],customerRequests:[],refunds:[],reviews:[],archive:[],rooms:[],ledger:[],sales:[],raw:{},loaded:false,features:{}};
A.s.restaurant=R;
const e=A.e,mp=n=>A.moneyPaise(n),day=A.today;
const T=(hi,en)=>A.s.uiLanguage==='en'?en:hi;

// BEGIN BITE ORDER CLOCK
let orderClockTimer=null;
function clockTimestamp(value){
 return typeof value==='string'&&/T.*(?:Z|[+-]\d\d:\d\d)$/i.test(value)?Date.parse(value):NaN;
}
function orderClockSource(order,history){
 const starts=(history||[]).filter(h=>h.to_status==='Preparing').map(h=>clockTimestamp(h.changed_at)).filter(Number.isFinite);
 return {receivedAt:clockTimestamp(order.order_date),preparationStartedAt:starts.length?Math.max(...starts):null};
}
function orderClockState(order,now=Date.now()){
 if(!order?.paid||!Number.isFinite(now))return null;
 if(!['Received','Accepted','Preparing'].includes(order.originalStatus))return null;
 const preparing=order.originalStatus==='Preparing';
 const start=preparing?order.preparationStartedAt:order.receivedAt;
 const eta=order.eta;
 if(!Number.isFinite(start)||start>now||preparing&&(!Number.isInteger(eta)||eta<5||eta>120))return {kind:'unknown'};
 const delta=now-start;
 if(!preparing)return {kind:'age',seconds:Math.floor(delta/1000)};
 const remaining=eta*60000-delta;
 return {kind:remaining<0?'overdue':'remaining',seconds:remaining<0?Math.floor(-remaining/1000):Math.ceil(remaining/1000)};
}
function orderClockText(order,now=Date.now()){
 const state=orderClockState(order,now);
 if(!state)return '';
 if(state.kind==='unknown')return T('\u0938\u092e\u092f \u0909\u092a\u0932\u092c\u094d\u0927 \u0928\u0939\u0940\u0902','Timing unavailable');
 const time=Math.floor(state.seconds/60)+':'+String(state.seconds%60).padStart(2,'0');
 const label=state.kind==='age'?T('\u0906\u090f \u0939\u0941\u090f','Received ago'):state.kind==='overdue'?T('\u0905\u0928\u0941\u092e\u093e\u0928 \u0938\u0947 \u0926\u0947\u0930','Estimated overdue'):T('\u0905\u0928\u0941\u092e\u093e\u0928\u093f\u0924 \u0936\u0947\u0937','Estimated remaining');
 return label+' '+time;
}
function stopOrderClock(){if(orderClockTimer!==null){root.clearTimeout?.(orderClockTimer);orderClockTimer=null;}}
function ensureOrderClock(){
 if(orderClockTimer!==null||typeof root.setTimeout!=='function')return;
 const scope=A.scope();
 const tick=()=>{
  orderClockTimer=null;
  if(!A.current(scope)||!A.can('orders')||!R.loaded||R.scopeKey!==scope.key||!['orders','order-detail'].includes(A.view))return;
  const nodes=[...document.querySelectorAll('[data-r-order-clock]')];
  if(!nodes.length)return;
  const now=Date.now();
  for(const node of nodes){const order=R.orders.find(o=>o.id===node.dataset.rOrderClock);const label=orderClockText(order,now);if(node.textContent!==label)node.textContent=label;}
  orderClockTimer=root.setTimeout(tick,1000);
 };
 orderClockTimer=root.setTimeout(tick,1000);
}
function orderClockMarkup(order){
 const label=orderClockText(order);
 if(!label)return '';
 ensureOrderClock();
 return `<div class="small" data-r-order-clock="${e(order.id)}" style="font-weight:700;font-variant-numeric:tabular-nums">${e(label)}</div>`;
}
// END BITE ORDER CLOCK

// BEGIN BITE ORDER CONTROLS
function boundedPrep(value){return Math.max(5,Math.min(120,Math.round(value)));}
function suggestPrepMinutes(order,queue){
 if(Number.isInteger(order?.eta)&&order.eta>=5&&order.eta<=120)return order.eta;
 const lines=order?.lines||[];
 const valid=lines.length>0&&lines.every(l=>Number.isSafeInteger(l.qty)&&l.qty>0);
 const portions=valid?lines.reduce((n,l)=>Math.min(1000,n+l.qty),0):0;
 const load=(queue||[]).filter(o=>o.id!==order?.id&&o.paid===true&&o.originalStatus==='Preparing').length;
 // Transparent heuristic: existing 20-minute baseline, additional portions and current paid kitchen queue.
 return boundedPrep(20+Math.min(60,5*Math.ceil(Math.max(0,portions-4)/4))+5*Math.min(load,4));
}
function orderGesture(order){
 if(order?.paid!==true)return null;
 if(['Received','Accepted'].includes(order.originalStatus))return {direction:'left',start:100,end:0};
 if(order.originalStatus==='Preparing')return {direction:'right',start:0,end:100};
 return null;
}
function gestureComplete(order,status,direction,value){
 const gesture=orderGesture(order);
 return !!gesture&&order.originalStatus===status&&gesture.direction===direction&&String(value)===String(gesture.end);
}
function pendingRingSelection(orders,now,readAt){
 if(!Number.isFinite(readAt)||!Number.isFinite(now)||now<readAt||now-readAt>=35000)return [];
 return [...new Set((orders||[]).filter(o=>o.paid===true&&['Received','Accepted'].includes(o.originalStatus)&&typeof o.id==='string'&&/^[0-9a-f-]{36}$/i.test(o.id)).map(o=>o.id))].sort().slice(0,100);
}
// END BITE ORDER CONTROLS

function orderSwipeMarkup(order){
 const g=orderGesture(order);
 if(!g||!isOwner()||!R.features.order_preparation)return '';
 const label=g.direction==='left'?T('बाएँ स्लाइड करके स्वीकार करें','Slide left to accept'):T('दाएँ स्लाइड करके तैयार दर्ज करें','Slide right when ready');
 return A.field(label,'orderSwipe',g.start,{type:'range',min:0,max:100,step:1,change:'r-order-swipe',args:{id:order.id,status:order.originalStatus,direction:g.direction},className:'r-order-swipe',hint:T('अंत तक स्लाइड करें, फिर पुष्टि करें। बटन भी उपलब्ध है।','Slide to the end, then confirm. The button remains available.')});
}
// BEGIN BITE ETA ADJUSTMENT
function canAdjustEta(order){
 return !!order&&order.paid===true&&order.originalStatus==='Preparing'&&
 Number.isInteger(order.eta)&&order.eta>=5&&order.eta<=120&&
 typeof order.etaRevision==='string'&&Number.isFinite(Date.parse(order.etaRevision))&&
 Number.isFinite(order.preparationStartedAt);
}
function etaAdjustmentPayload(order,revision,value){
 if(!canAdjustEta(order)||revision!==order.etaRevision||value===null||value===undefined||String(value).trim()==='')return null;
 const eta=Number(value);
 if(!Number.isInteger(eta)||eta<5||eta>120||eta===order.eta)return null;
 return {id:order.id,status:'Preparing',eta,expected_updated_at:revision};
}
// END BITE ETA ADJUSTMENT
function etaAdjustMarkup(order){
 if(!R.features.order_eta_adjustment||!isOwner()||!canAdjustEta(order))return '';
 return '<div class="actions">'+A.btn(T('तैयारी समय बदलें','Adjust preparation time'),'r-order-eta-adjust',{id:order.id},'secondary')+'</div>';
}
function prepInput(order){
 const minutes=suggestPrepMinutes(order,R.orders);
 return A.note(T('समय मात्रा और चल रहे paid orders के आधार पर अनुमान है। बदल सकते हैं।','Suggested time uses portions and the current paid kitchen queue; you can change it.'))+
 A.field(T('तैयार होने का अनुमान (मिनट)','Estimated preparation (min)'),'eta',minutes,{type:'number',min:5,max:120,step:1,required:true})+
 '<div class="actions">'+A.btn('− 5 min','r-order-eta-step',{delta:-5},'secondary')+A.btn('+ 5 min','r-order-eta-step',{delta:5},'secondary')+'</div>';
}
let pendingRingTimer=null,pendingRingRunning=false,pendingRingEpoch=0;
const nativeRing=()=>root.Capacitor?.Plugins?.BiteOwnerPush;
function sendPendingRing(key,lease){
 const native=nativeRing();if(typeof native?.syncPendingOrderRing!=='function')return;
 try{const p=native.syncPendingOrderRing({key,lease_ms:lease});p?.catch?.(()=>{});}catch{}
}
function stopPendingRing(){
 pendingRingEpoch++;if(pendingRingTimer!==null)root.clearTimeout?.(pendingRingTimer);pendingRingTimer=null;
 if(pendingRingRunning){pendingRingRunning=false;sendPendingRing('',0);}
}
function ensurePendingRing(){
 if(pendingRingRunning||typeof nativeRing()?.syncPendingOrderRing!=='function'||typeof root.setTimeout!=='function')return;
 const scope=A.scope(),epoch=++pendingRingEpoch;
 pendingRingRunning=true;
 const tick=()=>{
  pendingRingTimer=null;
  if(epoch!==pendingRingEpoch)return;
  if(!A.current(scope)||!A.can('orders')||!isOwner()||!['orders','order-detail'].includes(A.view)){stopPendingRing();return;}
  const now=Date.now();
  const permitted=R.loaded&&R.scopeKey===scope.key&&A.ready('restaurant')&&!A._errors?.restaurant&&root.document?.visibilityState==='visible'&&root.navigator?.onLine!==false&&A.ctx.getOrderSound?.()===true;
  const pending=permitted?pendingRingSelection(R.orders,now,R.onlineReadAt):[];
  sendPendingRing(pending.length?scope.restaurantId+':'+pending.join(','):'',pending.length?Math.max(1,Math.min(35000,35000-(now-R.onlineReadAt))):0);
  pendingRingTimer=root.setTimeout(tick,2000);
 };
 pendingRingTimer=root.setTimeout(tick,0);
}

const actions=[],forms=[],routes=[];

const routePermissions={'pos':'pos','new-bill':'pos','held-bills':'pos','bill-detail':'pos','pos-history':'pos','pos-historical':'pos','tables':'pos','orders':'orders','order-detail':'orders','menu':'menu','menu-item':'menu','addons':'menu','reviews':'orders','restaurant-reports':'finance'};

function permitted(permission){if(!permission||A.can(permission))return true;A.modal({title:'इस काम की अनुमति नहीं है',body:A.note(T('वर्तमान role को '+({pos:'POS बिलिंग',orders:'ऑनलाइन ऑर्डर',menu:'मेन्यू बदलाव',finance:'हिसाब और रिपोर्ट'}[permission]||permission)+' की अनुमति नहीं है। Owner की permissions में यह काम अलग से दिया जा सकता है।','Your role does not permit '+({pos:'POS billing',orders:'online orders',menu:'menu changes',finance:'accounts and reports'}[permission]||permission)+'. The owner can grant this permission separately.'))});return false;}

function actionPermission(id,args={}){if(id==='r-close'||id==='r-filter-qrCategory')return '';if(id.startsWith('r-confirmation-')||['r-delivery-link','r-copy-handoff'].includes(id))return 'orders';if(id==='r-search')return A.routes[A.view]?.permission||'';if(id.startsWith('r-quick-create')||id.startsWith('r-menu-')||id.startsWith('r-addon-')||id.startsWith('r-variant-')||id.startsWith('r-photo-')||['r-filter-menuCategory','r-filter-menuChannel'].includes(id))return 'menu';if(id.startsWith('r-order-')||id.startsWith('r-review-')||['r-filter-orderStatus','r-filter-orderType','r-filter-reviewFilter'].includes(id))return 'orders';if(id.startsWith('r-report-')||id==='r-filter-reportSource')return 'finance';if(id.startsWith('r-refund')){const r=R.refunds.find(x=>x.id===args.id);return (args.type||r?.type)==='online'?'orders':'pos';}return 'pos';}

const on=(id,fn)=>{actions.push(id);A.on(id,(args,el,ev)=>{if(permitted(actionPermission(id,args)))return fn(args,el,ev);return false;});};

const form=(id,fn)=>{forms.push(id);A.form(id,(v,el,ev)=>{if(permitted(actionPermission(id,v)))return fn(v,el,ev);return false;});};

const route=(id,title,subtitle,render,opts={})=>{routes.push(id);A.route(id,{title,subtitle,section:'restaurant',icon:'food',permission:routePermissions[id],...opts},()=>R.loaded?render():A.note('सर्वर से इस property के records पढ़ रहे हैं…'));};

const arr=x=>x==null?[]:Array.isArray(x)?x:[x];

const paise=v=>Math.round((Number(v)||0)*100);

const moneyInput=n=>(n/100).toFixed(2);

const product=id=>R.menu.find(x=>x.id===id);

const blank=(context={})=>({id:A.uid('POS'),service:context.roomId?'room-service':context.channel||allowedServices()[0]||'takeaway',tableId:context.tableId||'',roomId:context.roomId||'',guest:'Walk-in',lines:[],discountPaise:0,discountReason:'',note:'',heldId:null});

const draft=()=>R.draft||(R.draft=blank(A.s.mode==='hotel'?{channel:'room-service'}:{}));

const subtotal=d=>d.lines.reduce((n,x)=>n+x.unitPricePaise*x.qty,0);

const serviceName=s=>({
 'dine-in':T('Dine-in · टेबल','Dine-in'),
 takeaway:T('Takeaway · पैकिंग','Takeaway'),
 'room-service':T('Room service · कमरा','Room service')
}[s]||s);

const methodName=s=>({cash:'Cash',upi:'UPI',card:'Card',credit:'उधार',bank:'Bank',provider:'Verified online provider'}[s]||s);

const statusName=s=>({paid:'भुगतान दर्ज',due:'उधार पर जारी',room:T('कमरे में जोड़ा','Posted to room'),refunded:'रिफंड दर्ज',partial:'आंशिक रिफंड',new:'नया','handed-over':'OTP पुष्टि बाकी',pending_approval:'मंज़ूरी बाकी',processing:'Provider प्रक्रिया में',succeeded:'Provider ने लौटाया',failed:'Provider असफल',preparing:'बन रहा है',ready:'तैयार',completed:'पूरा',cancelled:'रद्द',pending:'मंज़ूरी बाकी',approved:'मंज़ूर'}[s]||s);

const statusTone=s=>['paid','ready','completed','approved'].includes(s)?'green':['due','pending','new'].includes(s)?'orange':['cancelled','refunded'].includes(s)?'red':'gray';

const badge=s=>A.badge(statusName(s),statusTone(s));

const hidden=(name,value)=>`<input type="hidden" name="${e(name)}" value="${e(value)}">`;

const checked=(label,name,value,isChecked=false,businessLabel=false)=>`<label class="check-row"><input type="checkbox" name="${e(name)}" value="${e(value)}" ${isChecked?'checked':''}><span${businessLabel?' data-bite-user-value':''}>${e(businessLabel?label:(A.localize?.(label)??label))}</span></label>`;

const formHTML=(name,body,label='सेव करें')=>`<form data-form="${name}" class="stack">${body}<div class="form-actions">${A.btn('रद्द करें','r-close',{},'secondary')}<button type="submit" class="btn primary">${e(label)}</button></div></form>`;

const search=(key,label)=>`<label class="r-search">${A.icon('search')}<input type="search" placeholder="${e(label)}" aria-label="${e(label)}" value="${e(R.filters[key]||'')}" data-input="r-search" data-args="${e(JSON.stringify({key}))}"></label>`;

const match=(obj,key)=>!R.filters[key]||JSON.stringify(obj).toLowerCase().includes(R.filters[key].toLowerCase());
const posNorm=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
function posSearchProducts(d){
 const channel=d.service==='room-service'?'room':'pos',cat=R.filters.category||'all',query=posNorm(R.filters.posSearch);
 const candidates=R.menu.filter(p=>p.channels[channel]&&(query||cat==='all'||cat==='favourites'&&p.favourite||p.category===cat));
 if(!query)return candidates;
 const tokens=query.split(' '),score=p=>{
  const name=posNorm(p.name),code=posNorm(p.code),category=posNorm(p.category),words=(name+' '+code+' '+category).split(' ');
  if(name===query||code&&code===query)return 0;
  if(name.startsWith(query)||code&&code.startsWith(query))return 1;
  if(tokens.every(t=>words.some(w=>w.startsWith(t))))return 2;
  if(tokens.every(t=>words.some(w=>w.includes(t))))return 3;
  return 4;
 };
 return candidates.map(p=>({p,score:score(p)})).filter(x=>x.score<4).sort((a,b)=>a.score-b.score||Number(b.p.available)-Number(a.p.available)||Number(b.p.favourite)-Number(a.p.favourite)||a.p.name.localeCompare(b.p.name)).map(x=>x.p);
}
const mayQuickCreate=()=>R.features.menu_channels===true&&R.features.atomic_pos===true&&A.can('menu')&&A.can('pos')&&['owner','manager'].includes((A.ctx.getAccess().memberships||[]).find(m=>m.restaurant_id===A.scope().restaurantId)?.role);
const simplePosItem=p=>p?.available&&p.variants.length===1&&!p.optionGroups.some(g=>g.is_available);
function posSearchResults(d){
 const items=posSearchProducts(d);
 if(!posNorm(R.filters.posSearch))return null;
 return '<div class="small muted">'+e(T('सभी कैटेगरी में खोज','Searching all categories'))+' · '+items.length+'</div><div class="record-list">'+items.map(p=>'<div class="record"><div class="record-main"><strong data-bite-user-value>'+e(p.name)+'</strong><div class="record-meta">'+e(p.category)+(p.code?' · '+e(p.code):'')+'</div></div><strong>'+mp(p.pricePaise)+'</strong>'+(p.available?A.btn(T('जोड़ें','Add'),'r-quick-add',{id:p.id},'primary'):A.badge(T('उपलब्ध नहीं','Unavailable'),'gray'))+'</div>').join('')+'</div>'+(!items.length?A.note(T('मेन्यू में नहीं मिला। अधिकृत होने पर नया internal item बनाएँ।','No match. Create an internal item if authorized.')):'');
}

const tab=(key,items)=>A.tabs(items,R.filters[key]||items[0].value,'r-filter-'+key);

const initFilter=(key,refresh=true)=>on('r-filter-'+key,({value})=>{R.filters[key]=value;if(refresh)A.refresh();});

['category','menuCategory','menuChannel','billStatus','orderStatus','orderType','tableArea','heldType','archiveMonth','reviewFilter','reportSource'].forEach(x=>initFilter(x));

const gridMetrics=rows=>`<div class="metrics">${rows.map(x=>A.metric(...x)).join('')}</div>`;

const subnav=active=>`<div class="r-tab-bar">${[['pos',T('बिलिंग','Billing')],['held-bills',T('खुले बिल','Open bills')],['pos-history',T('रसीदें','Receipts')],['restaurant-reports',T('बिक्री रिपोर्ट','Sales report')]].map(([id,label])=>A.nav(label,id,{},id===active?'primary':'secondary')).join('')}</div>`;

const tableName=id=>R.tables.find(x=>x.id===id)?.name||'टेबल चुनें';

const art=p=>p.photo?`<div class="r-item-art"><img src="${e(p.photo)}" alt="${e(p.name)}" loading="lazy" decoding="async"></div>`:`<div class="r-item-art"><svg viewBox="0 0 100 80" aria-hidden="true"><ellipse cx="50" cy="65" rx="35" ry="8" fill="#dce6d9"/><path d="M18 36h64c-4 23-15 30-32 30S22 59 18 36Z" fill="#fffdf6" stroke="#a8bca5" stroke-width="1.6"/><ellipse cx="50" cy="36" rx="32" ry="11" fill="${p.category==='Beverages'||p.category==='Room essentials'?'#bf9364':'#dca66c'}"/><path d="M50 35c-9-12-18-7-11-1 4 3 8 3 11 1Zm1 0c2-14 13-13 10-5-2 4-6 6-10 5" fill="#527c4e"/><path d="M39 20c-4-5 4-7 0-12m12 12c-4-5 4-7 0-12m11 12c-4-5 4-7 0-12" fill="none" stroke="#9eb6a1" stroke-width="1.6" stroke-linecap="round"/></svg></div>`;

const pendingReceiptNotice=()=>A.hasPendingRequest?.('restaurant.bite_owner_pos_issue_v1')?A.note(T('पिछले POS बिल की पुष्टि बाकी है। दोबारा पैसा लेने से पहले पुरानी रसीद जाँचें।','A previous POS bill is unconfirmed. Check its receipt before collecting again.'))+A.btn(T('पिछली रसीद जाँचें','Check previous receipt'),'r-recover-issued-receipt',{},'secondary'):'';

const savedBills=()=>R.bills.filter(b=>b.businessDay===businessDay());

route('pos','POS बिलिंग','एक ही POS से टेबल, पैकिंग और कमरे के बिल संभालें।',()=>subnav('pos')+pendingReceiptNotice()+(R.features.gst_configuration&&isOwner()?A.btn(T('GST बिलिंग सेटिंग्स','GST billing settings'),'r-gst-settings',{},'secondary'):'')+`<div class="grid cols-2">${A.panel(T("नया बिल","New bill"),`<div class="stack">${allowedServices().map((service,i)=>A.btn((A.s.uiLanguage==='en'?({'dine-in':'Dine-in','takeaway':'Takeaway','room-service':'Room service'}[service]||service)+' bill':serviceName(service)+' बिल'),'r-start',{channel:service},i===0?'primary':'secondary',i===0?'plus':'')).join('')}</div>`)}${A.panel(T("अधूरा बिल","Current draft"),R.draft?.lines.length?`<div class="row spread"><div><strong>${e(serviceName(R.draft.service))}</strong><p class="muted">${R.draft.lines.length} ${T('आइटम','items')}</p></div><strong>${mp(sums(R.draft).total)}</strong></div>${A.nav(T("बिल जारी रखें","Continue bill"),'new-bill',{},'primary')}`:A.empty(T("वर्तमान बिल में अभी कोई व्यंजन नहीं","No items in the current bill"),T("नया बिल बनाएं या खुले बिल देखें।","Start a new bill or open a saved bill.")),A.nav(T("खुले बिल","Open bills"),'held-bills',{},'ghost'))}</div>`+gridMetrics([[T("आज के बिल","Today's bills"),savedBills().length,T("सुबह 11 से अगली सुबह 11","11 AM to 11 AM next day")],[T("खुले बिल","Open bills"),R.held.filter(x=>x.status==='held').length,T("अभी बिक्री में शामिल नहीं","Not included in sales yet")],[T("आज के बिलों की राशि","Today's bill total"),mp(savedBills().reduce((n,b)=>n+b.totalPaise,0)),T("भुगतान से अलग","Separate from collections")],[T("बिलों में उधार","Credit on bills"),mp(savedBills().reduce((n,b)=>n+b.duePaise,0)),T("बिल बनाते समय का उधार","Credit at time of billing")]])+A.panel(T("हाल की रसीदें","Recent receipts"),billList(R.bills.slice(0,5)),A.nav(T("सभी रसीदें","All receipts"),'pos-history',{},'ghost')));

function billList(rows){return `<div class="record-list">${rows.map(b=>`<div class="record"><div class="record-main"><div class="record-title">${e(b.code||b.id)} · ${e(b.guest)}</div><div class="record-meta">${A.date(b.day)} · ${e(serviceName(b.service))}</div></div><div><strong>${mp(b.totalPaise)}</strong><div>${badge(b.status)}</div></div>${A.nav(T('बिल खोलें','Open bill'),'bill-detail',{id:b.id},'ghost')}</div>`).join('')||A.empty(T('कोई बिल नहीं','No bills'),T('तारीख या फ़िल्टर बदलें।','Change the date or filter.'))}</div>`;}

route('new-bill','नया POS बिल','व्यंजन चुनें, बिल जाँचें, फिर मिले हुए भुगतान का रिकॉर्ड रखें।',()=>{
 const d=draft(),cat=R.filters.category||'all',channel=d.service==='room-service'?'room':'pos';
 if(!allowedServices().includes(d.service))return A.note('अधूरा बिल पहले चुनी सेवा का है। उसे Held सूची में सुरक्षित रखकर उपलब्ध सेवा का नया बिल शुरू करें।')+A.btn('Hold करके नया बिल','r-start',{channel:allowedServices()[0]},'primary');
 const products=posSearchProducts(d);
 const categories=[{value:'all',label:'सभी व्यंजन'},{value:'favourites',label:'पसंदीदा'},...Array.from(new Set(R.menu.filter(p=>p.channels[channel]).map(p=>p.category))).map(value=>({value,label:value}))];
 return pendingReceiptNotice()+`<div class="toolbar"><div>${A.badge(T('अभी जारी नहीं · ','Not issued · ')+(d.orderCode||T('नया बिल','New bill')),'gray')} ${A.badge(serviceName(d.service),'orange')}</div><div class="actions">${A.btn('सेवा / मेहमान','r-context',{},'secondary')}${A.nav('Held बिल','held-bills',{},'secondary')}</div></div><div class="r-workspace ${d.lines.length?'has-items':''}"><nav class="r-category" aria-label="व्यंजन कैटेगरी">${categories.map(c=>`<button type="button" class="${cat===c.value?'selected':''}" data-act="r-filter-category" data-args="${e(JSON.stringify({value:c.value}))}">${e(c.label)}</button>`).join('')}</nav><section>${search('posSearch',T('नाम या कोड से सभी व्यंजन खोजें','Search all items by name or code'))}${mayQuickCreate()?A.btn(T('+ नया आइटम (POS)','+ New internal item'),'r-quick-create',{},'secondary'):''}<div id="r-pos-results">${posSearchResults(d)??(`<div class="r-menu-grid">${products.map(p=>`<article class="r-item"><button type="button" data-act="r-item" data-args="${e(JSON.stringify({id:p.id}))}" ${p.available?'':'disabled'}>${art(p)}<span class="r-item-code">${e(p.code)} · ${p.variants.length>1?T('साइज़ चुनें','Choose size'):e(p.variants[0]?.name||'Regular')}</span><span class="r-item-name" data-bite-user-value><i class="r-veg ${p.dietary==='non_veg'?'r-nonveg':p.dietary==='egg'?'r-egg':''}" aria-label="${e(p.dietary==='non_veg'?'मांसाहारी':p.dietary==='egg'?'अंडा':'शाकाहारी')}"></i> ${e(p.name)}</span><span class="r-item-bottom"><strong class="r-item-price">${mp(p.pricePaise)}${p.variants.length>1?T(' से',' onwards'):''}</strong>${p.available?'<span class="r-add-sign">+</span>':A.badge('उपलब्ध नहीं','gray')}</span></button></article>`).join('')||A.empty('व्यंजन नहीं मिला','दूसरी कैटेगरी या नाम चुनें।')}</div>`)}</div></section><aside class="r-bill" id="r-current-bill"><div class="r-bill-head"><div class="row spread"><strong>वर्तमान बिल</strong>${A.btn('बदलें','r-context',{},'ghost')}</div><div class="small muted">${e(d.service==='dine-in'?tableName(d.tableId):d.service==='room-service'?(roomChoice(d)?.label||'कमरा चुनें'):d.guest)}</div></div><div class="r-bill-body">${d.lines.length?d.lines.map(l=>`<div class="r-line"><div class="row spread"><strong class="r-line-name">${e(l.name)}</strong><strong>${mp(l.totalPaise??Math.round(l.unitPricePaise*l.qty))}</strong></div><div class="r-line-meta">${e([l.variant,...l.addons.map(a=>a.name)].filter(Boolean).join(' · '))}${l.note?'<br>'+e(l.note):''}</div><div class="r-line-bottom"><div class="r-qty">${A.btn('−','r-qty',{id:l.id,delta:-1},'ghost')}<strong>${l.qty}</strong>${A.btn('+','r-qty',{id:l.id,delta:1},'ghost')}</div><div class="r-mini-actions">${A.btn('बदलें','r-item',{id:l.menuId,lineId:l.id},'ghost')}${A.btn('हटाएँ','r-remove-line',{id:l.id},'ghost')}</div></div></div>`).join(''):A.empty('व्यंजन जोड़ें','चुने गए व्यंजन और उनकी मात्रा यहाँ दिखेगी।')}${d.lines.length?`<div class="r-bill-total"><span>आइटम राशि</span><strong>${mp(sums(d).sub)}</strong></div><div class="r-bill-total"><span>${A.btn('छूट','r-discount',{},'ghost')}</span><strong>− ${mp(sums(d).discount)}</strong></div>${sums(d).tax?`<div class="r-bill-total"><span>सेटिंग्स के अनुसार टैक्स</span><strong>${mp(sums(d).tax)}</strong></div>`:''}<div class="r-bill-total final"><span>कुल बिल</span><strong>${mp(sums(d).total)}</strong></div><div class="form-actions">${A.btn('Hold रखें','r-hold',{},'secondary')}${A.btn('बिल बाँटें','r-split-items',{},'secondary')}${A.btn('बिल और भुगतान जाँचें','r-payment',{},'primary')}</div>`:''}</div></aside></div>${d.lines.length?`<div class="r-mobile-summary"><div><strong>${mp(sums(d).total)}</strong><small>${d.lines.reduce((n,l)=>n+l.qty,0)} आइटम · ${e(serviceName(d.service))}</small></div>${A.btn('बिल देखें','r-show-cart',{},'primary')}</div>`:''}`;
},{wide:true});

function removeLine(id){const l=draft().lines.find(l=>l.id===id);A.modal({title:'आइटम हटाने की जाँच',body:formHTML('r-line-remove',hidden('id',id)+`<p><strong>${e(l.name)}</strong> · ${l.qty} × ${mp(l.unitPricePaise)}</p>${A.field('कारण','reason','गलती से जोड़ा',{type:'select',options:['गलती से जोड़ा','मेहमान ने बदला','व्यंजन उपलब्ध नहीं','अन्य'],required:true})}`,'आइटम हटाएँ')});}

route('held-bills','खुले और Held बिल','कई अधूरे बिल सुरक्षित रखें और सही बिल वापस खोलें।',()=>subnav('held-bills')+`<div class="toolbar">${search('heldSearch','नाम, टेबल या बिल खोजें')}${A.btn('नया बिल','r-start',{},'primary','plus')}</div>`+`<div class="grid cols-3">${R.held.filter(d=>d.status==='held'&&allowedServices().includes(d.service)&&match(d,'heldSearch')).map(d=>A.panel(d.name,`<div class="row spread">${A.badge(serviceName(d.service),'gray')}<span class="small muted">${e(d.updated)}</span></div><div class="r-order-items">${d.lines.map(l=>`${l.qty} × ${e(l.name)}`).join('<br>')}</div><strong class="amount">${mp(sums(d).total)}</strong><div class="actions">${A.btn('जारी रखें','r-resume',{id:d.id},'primary')}${A.btn('रद्द करें','r-void-held',{id:d.id},'ghost')}</div>`)).join('')||A.empty('कोई Held बिल नहीं','बिलिंग के दौरान Hold रखें चुनें।')}</div>`);

const paymentMethods=[{value:'cash',label:'Cash · नकद'},{value:'upi',label:'UPI · दर्ज भुगतान'},{value:'card',label:'Card · दर्ज भुगतान'},{value:'split',label:'Split · कई तरीकों से'},{value:'credit',label:'Customer Khata · उधार'},{value:'room',label:'कमरे के बिल में जोड़ें'}];

const customerField=()=>A.field('ग्राहक का खाता','customerId','',{type:'select',required:true,options:[{value:'',label:'ग्राहक चुनें'},...R.customers.filter(c=>c.status!=='inactive').map(c=>({value:c.id,label:c.name}))]});

function tenderFields(mode){const d=draft(),s=sums(d);if(mode==='room'){const target=roomChoice(d);return (roomBound(d)?(target?hidden('roomId',target.id)+A.note(target.label+' · '+target.guestName):A.note(roomUnavailable().message)):A.field('ठहरे हुए मेहमान का कमरा','roomId',target?.id||'',{type:'select',required:true,options:[{value:'',label:'कमरा चुनें'},...roomOptions().map(r=>({value:r.id,label:r.label+' · '+r.guestName}))]}))+A.note('इस बिल की बिक्री एक बार दर्ज होगी। राशि कमरे के खाते में जाएगी; अभी कोई पैसा मिला हुआ नहीं माना जाएगा।');}if(mode==='credit')return customerField()+A.note('पूरी राशि ग्राहक के खाते में बकाया रहेगी। पैसा मिलने पर खाते में अलग रसीद दर्ज करें।');if(mode==='split')return `<div class="form-grid">${A.field('Cash (₹)','cash',moneyInput(Math.floor(s.total/200)*100),{type:'number',min:0,max:s.total/100,step:.01,input:'r-tender-total'})}${A.field('UPI (₹)','upi',moneyInput(s.total-Math.floor(s.total/200)*100),{type:'number',min:0,max:s.total/100,step:.01,input:'r-tender-total'})}${A.field('Card (₹)','card','0',{type:'number',min:0,max:s.total/100,step:.01,input:'r-tender-total'})}${A.field('बाकी राशि का ग्राहक','customerId','',{type:'select',options:[{value:'',label:'कोई बकाया नहीं'},...R.customers.map(c=>({value:c.id,label:c.name}))]})}</div>${A.field('UPI / Card का रेफ़रेंस','reference','',{required:true})}<div class="r-payment-progress" id="r-tender-progress">कुल दर्ज: ${mp(s.total)} · बाकी: ₹0</div>`;return A.field(mode==='cash'?'ग्राहक से मिले नकद (₹)':'भुगतान का रेफ़रेंस',mode==='cash'?'received':'reference',mode==='cash'?moneyInput(s.total):'',mode==='cash'?{type:'number',min:s.total/100,step:.01,required:true,input:'r-tender-total'}:{required:true})+`<div class="r-payment-progress" id="r-tender-progress">${mode==='cash'?'वापस देने हैं: ₹0':'यह केवल दर्ज भुगतान रिकॉर्ड है।'}</div>`;}

function receiptHTML(b){return `<article class="r-receipt"><div class="r-receipt-brand"><strong>bite.</strong><h3>${e(b.gstSnapshot?.seller_name||A.s.property.name)}</h3><div class="small muted">${e(b.gstSnapshot?.seller_address||A.s.property.city||'')} · ${b.gstSnapshot?.document_kind==='room_food_transfer'?T('कमरे में भोजन राशि · अलग GST invoice नहीं','Room-food transfer · not a separate tax invoice'):'बिल'}</div>${b.gstSnapshot?`<div class="small">GSTIN ${e(b.gstSnapshot.gstin)} · ${T('आपूर्ति राज्य कोड','Supply state code')} ${e(b.gstSnapshot.place_of_supply)}</div>${b.gstSnapshot.invoice_number?`<div><strong>${e(b.gstSnapshot.invoice_number)}</strong></div>`:''}`:''}</div><div class="r-receipt-meta"><div><strong>${e(b.code||b.id)}</strong><br>${A.date(b.day)}</div><div>${e(b.guest)}<br>${e(serviceName(b.service))}</div></div>${b.lines.map(l=>`<div class="r-receipt-line"><div><strong>${e(l.name)}</strong><div class="small muted">${l.qty} × ${mp(l.unitPricePaise)} · ${e(l.variant||'Regular')}${l.addons?.length?'<br>'+e(l.addons.map(a=>a.name).join(', ')):''}</div></div><strong>${mp(l.totalPaise??Math.round(l.qty*l.unitPricePaise))}</strong></div>`).join('')}<div class="r-bill-total"><span>आइटम राशि</span><strong>${mp(b.subtotalPaise)}</strong></div><div class="r-bill-total"><span>छूट ${b.discountReason?'· '+e(b.discountReason):''}</span><strong>− ${mp(b.discountPaise||0)}</strong></div>${b.gstSnapshot?`<div class="r-bill-total"><span>${T('कर-योग्य राशि','Taxable amount')}</span><strong>${mp(fromMoney(b.gstSnapshot.taxable_amount))}</strong></div><div class="r-bill-total"><span>CGST ${Number(b.gstSnapshot.rate)/2}%</span><strong>${mp(fromMoney(b.gstSnapshot.cgst))}</strong></div><div class="r-bill-total"><span>SGST ${Number(b.gstSnapshot.rate)/2}%</span><strong>${mp(fromMoney(b.gstSnapshot.sgst))}</strong></div>`:''}<div class="r-bill-total final"><span>कुल</span><strong>${mp(b.totalPaise)}</strong></div>${b.payments.map(p=>`<div class="r-bill-total"><span>${e(methodName(p.method))}</span><strong>${mp(p.amountPaise)}</strong></div>`).join('')}${b.changePaise?`<div class="r-bill-total"><span>नकद वापस</span><strong>${mp(b.changePaise)}</strong></div>`:''}${b.duePaise?`<div class="r-bill-total"><span>${b.dueAtIssueKnown?'बिल बनते समय खाते में भेजा':'इस बिल में दर्ज बाकी'}</span><strong>${mp(b.duePaise)}</strong></div>`:''}${b.roomId?`<div class="r-bill-total"><span>कमरे के खाते में</span><strong>${e(roomOptions().find(r=>r.id===b.roomId)?.label||b.roomId)}</strong></div>`:''}${b.refundPaise?`<div class="r-bill-total danger-text"><span>दर्ज रिफंड</span><strong>${mp(b.refundPaise)}</strong></div>`:''}<div class="divider"></div>${badge(b.status)}<p class="small muted" style="margin-top:18px">दर्ज बिक्री और भुगतान का रिकॉर्ड। UPI / Card भुगतान की पुष्टि अपने खाते से करें।</p></article>`;}

route('bill-detail','बिल और रसीद','मूल बिल, भुगतान के हिस्से और बाद के बदलाव साथ देखें।',()=>{const b=(A.p.id?R.bills.find(x=>x.id===A.p.id):R.bills[0]);if(!b)return A.empty('रसीद नहीं मिली','पहले एक बिल जारी करें।',A.nav('POS खोलें','pos'));const refunds=R.refunds.filter(x=>x.billId===b.id);return `<div class="toolbar"><div>${badge(b.status)} ${A.badge('सर्वर से दर्ज रिकॉर्ड','gray')}</div><div class="actions">${A.btn('प्रिंट / PDF','r-print',{id:b.id},'secondary','print')}${A.btn('रसीद डाउनलोड','r-download-receipt',{id:b.id},'secondary','download')}${b.payments.length?A.btn('रिफंड की जाँच','r-refund',{id:b.id,type:'pos'},'ghost'):b.customerId?A.nav('ग्राहक खाता','customer-ledger',{id:b.customerId},'ghost'):A.nav('कमरे का बिल',(b.stayId||roomOptions().find(r=>r.id===b.roomId)?.stayId)?'hotel-folio':'guest-bills',{id:b.stayId||roomOptions().find(r=>r.id===b.roomId)?.stayId},'ghost')}</div></div><div class="grid cols-2"><div>${receiptHTML(b)}</div><div class="stack">${A.panel('भुगतान का पूरा रिकॉर्ड',`<div class="record-list">${b.payments.map(p=>`<div class="record"><div class="record-main"><strong>${e(methodName(p.method))}</strong><div class="record-meta">${A.date(p.date)} · ${e(p.reference||'रेफ़रेंस नहीं दिया गया')}</div></div><strong>${mp(p.amountPaise)}</strong></div>`).join('')||A.note(b.service==='room-service'?'भोजन कमरे के खाते में पोस्ट है। POS पर भुगतान नहीं लिया गया।':'अभी कोई भुगतान प्राप्त नहीं माना गया। बाकी राशि ग्राहक खाते में है।')}</div>`)}${b.customerId&&A.ops?.customerBalance?A.panel('ग्राहक खाते की अभी की बाकी',`<strong class="amount">${mp(A.ops.customerBalance(b.customerId))}</strong><p class="small muted">ग्राहक के सभी बिल और खाते में मिली राशि के बाद। पुराने बिल की रसीद अपनी मूल स्थिति रखती है।</p>`,A.nav('खाता खोलें','customer-ledger',{id:b.customerId},'secondary')):''}${A.panel('बदलाव और रिफंड',refunds.map(r=>`<div class="record"><div class="record-main"><strong>${mp(r.amountPaise)} · ${badge(r.status)}</strong><div class="record-meta">${e(r.reason)}</div></div>${r.status==='pending'&&isOwner()?A.btn('जाँचें','r-refund-review',{id:r.id},'secondary'):''}</div>`).join('')||A.note('इस बिल पर कोई रिफंड अनुरोध नहीं है।'))}${A.nav('बिलों की सूची','pos-history',{},'secondary')}</div></div>`;});

function historyRows(){const f=R.filters.billStatus||'all';return R.bills.filter(b=>(f==='all'||b.status===f)&&match(b,'billSearch')&&b.day>=(R.filters.billFrom||day)&&b.day<=(R.filters.billTo||day));}

route('pos-history','काउंटर की रसीदें','तारीख, भुगतान स्थिति और मेहमान के अनुसार सही बिल खोजें।',()=>{const rows=historyRows();return subnav('pos-history')+`<form data-form="r-bill-range" class="toolbar">${A.field('से','from',R.filters.billFrom||day,{type:'date',required:true})}${A.field('तक','to',R.filters.billTo||day,{type:'date',required:true})}<button type="submit" class="btn secondary">तारीख लगाएँ</button>${A.nav('पुराने आयातित रिकॉर्ड','pos-historical',{},'ghost')}</form><div class="toolbar">${tab('billStatus',[{value:'all',label:'सभी'},{value:'paid',label:'भुगतान दर्ज'},{value:'due',label:'उधार के बिल'},{value:'room',label:'कमरे में'},{value:'partial',label:'आंशिक रिफंड'},{value:'refunded',label:'रिफंड'}])}${search('billSearch','बिल, मेहमान या टेबल खोजें')}</div>`+A.panel('रसीदों की सूची',billList(rows),A.btn('सूची CSV','r-export-bills',{},'ghost'));});

route('pos-historical','पुराने काउंटर रिकॉर्ड','पहले के रिकॉर्ड अलग रहें; आज की बिक्री या वसूली दोबारा न बने।',()=>A.note('पुराने आयातित दर्ज रिकॉर्ड केवल संदर्भ हैं। यहाँ कोई भुगतान या नई बिक्री दर्ज नहीं होगी।')+`<div class="toolbar">${search('archiveSearch','पुराना बिल या नाम खोजें')}${tab('archiveMonth',[{value:'all',label:'सभी महीने'},...Array.from(new Set(R.archive.map(b=>b.day.slice(0,7)))).sort().reverse().map(value=>({value,label:new Date(value+'-15T12:00:00').toLocaleDateString(A.s.uiLanguage==='en'?'en-IN':'hi-IN',{month:'long',year:'numeric'})}))])}</div>`+A.panel('पुरानी बिल सूची',`<div class="record-list">${R.archive.filter(b=>match(b,'archiveSearch')&&(!(R.filters.archiveMonth&&R.filters.archiveMonth!=='all')||b.day.startsWith(R.filters.archiveMonth))).map(b=>`<div class="record"><div class="record-main"><strong>${e(b.code||b.id)} · ${e(b.guest)}</strong><div class="record-meta">${A.date(b.day)} · ${e(b.source)}</div></div><strong>${mp(b.amountPaise)}</strong>${A.btn('देखें','r-archive-view',{id:b.id},'ghost')}</div>`).join('')}</div>`,A.nav('वर्तमान रसीदें','pos-history',{},'ghost')));

function refundTarget(id,type){return type==='online'?R.orders.find(x=>x.id===id):R.bills.find(x=>x.id===id);}

function refundable(b,type){return Math.max(0,(type==='online'?b.totalPaise:b.payments.reduce((n,p)=>n+p.amountPaise,0))-Number(b.refundPaise||0)-R.refunds.filter(r=>r.billId===b.id&&r.status==='pending').reduce((n,r)=>n+r.amountPaise,0));}

const channels=[['pos','काउंटर / टेबल'],['online','Bite ऑनलाइन'],['qr','सार्वजनिक QR मेन्यू'],['room','Room service']];

const menuNav=active=>`<div class="r-tab-bar">${[['menu','व्यंजन'],['addons','अतिरिक्त चीज़ें'],['qr-menu','ग्राहक मेन्यू प्रीव्यू']].map(([id,label])=>A.nav(label,id,{},id===active?'primary':'secondary')).join('')}</div>`;

route('menu','मेन्यू और उपलब्धता','कीमत, साइज़ और सही बिक्री चैनल अलग-अलग संभालें।',()=>{
 resetMenuPhoto();menuEditor=null;
 const cats=['all',...new Set(R.menu.map(p=>p.category))],channel=R.filters.menuChannel||'all',category=R.filters.menuCategory||'all';
 const rows=R.menu.filter(p=>match(p,'menuSearch')&&(category==='all'||p.category===category)&&(channel==='all'||channel==='roomOnly'?(channel==='all'||p.channels.room&&!p.channels.pos&&!p.channels.online&&!p.channels.qr):p.channels[channel]));
 return menuNav('menu')+gridMetrics([['कुल व्यंजन',R.menu.length,'सभी चैनल'],['अभी उपलब्ध',R.menu.filter(p=>p.available).length,'बंद आइटम नए बिल में नहीं जुड़ते'],['सिर्फ कमरे के लिए',R.menu.filter(p=>p.channels.room&&!p.channels.pos&&!p.channels.online&&!p.channels.qr).length,'सार्वजनिक मेन्यू से अलग'],['Online मेन्यू',R.menu.filter(p=>p.channels.online&&p.available).length,'मूल Bite ऑनलाइन मेन्यू']])+`<div class="toolbar">${search('menuSearch','नाम या आइटम कोड खोजें')}${A.nav('नया व्यंजन','menu-item',{id:'new'},'primary','plus')}</div><div class="toolbar">${A.field('कैटेगरी','menuCategory',category,{type:'select',options:cats.map(c=>({value:c,label:c==='all'?'सभी कैटेगरी':c})),change:'r-menu-category'})}${tab('menuChannel',[{value:'all',label:'सभी चैनल'},...channels.map(([value,label])=>({value,label})),{value:'roomOnly',label:'सिर्फ कमरे के लिए'}])}</div><div class="r-catalog-grid">${rows.map(p=>`<article class="r-catalog-card">${art(p)}<div class="r-catalog-content"><div class="row spread"><span class="r-item-code">${e(p.code)} · ${e(p.category)}</span>${A.badge(p.available?'उपलब्ध':'बंद',p.available?'green':'gray')}</div><h3><i class="r-veg ${p.dietary==='non_veg'?'r-nonveg':p.dietary==='egg'?'r-egg':''}" aria-label="${e(p.dietary==='non_veg'?'मांसाहारी':p.dietary==='egg'?'अंडा':'शाकाहारी')}"></i> <span data-bite-user-value>${e(p.name)}</span></h3><p class="small muted">${p.variants.map(v=>e(v.name)+' '+mp(v.pricePaise)).join(' · ')}</p><div class="chips">${channels.filter(([id])=>p.channels[id]).map(([,label])=>A.badge(label,'gray')).join('')||A.badge('सभी चैनल बंद','orange')}</div><div class="actions">${A.nav('पूरा एडिट करें','menu-item',{id:p.id},'secondary','edit')}${A.btn(p.available?'अभी बंद करें':'उपलब्ध करें','r-menu-availability',{id:p.id},'ghost')}</div></div></article>`).join('')||A.empty('व्यंजन नहीं मिला','फ़िल्टर बदलें या नया व्यंजन जोड़ें।')}</div>`;
});

let menuEditor=null,photoSelection=0;
function resetMenuPhoto(){photoSelection++;if(R.photoURL)URL.revokeObjectURL(R.photoURL);R.photoURL=null;R.photoFile=null;R.photoRemove=false;}

function getEditor(){const id=A.p.id||'new';if(menuEditor?.sourceId===id)return menuEditor;resetMenuPhoto();const p=product(id);menuEditor={sourceId:id,data:p?JSON.parse(JSON.stringify(p)):{id:A.uid('ITEM'),code:'',name:'',category:'Main course',description:'',available:true,favourite:false,photo:'',channels:{pos:true,online:true,qr:true,room:true},addonIds:[],variants:[{id:A.uid('VAR'),name:'Regular',pricePaise:0}]}};return menuEditor;}

function variantRow(v){return `<div class="r-edit-row" data-variant-row>${hidden('variantIds',v.id)}${A.field('साइज़ / सर्विंग','vn_'+v.id,v.name,{required:true,placeholder:'Regular / Family'})}${A.field('कीमत (₹)','vp_'+v.id,moneyInput(v.pricePaise),{type:'number',min:0.01,max:99999,step:.01,required:true})}${A.btn('×','r-variant-remove',{},'ghost')}</div>`;}

route('menu-item','व्यंजन की जानकारी','नाम से लेकर चैनल और साइज़ तक पूरा रिकॉर्ड बदलें।',()=>{const p=getEditor().data;return `<div class="toolbar">${A.nav('मेन्यू पर लौटें','menu',{},'ghost')}${A.badge('दर्ज मेन्यू जानकारी','gray')}</div><form data-form="r-menu-save" class="stack">${hidden('id',p.id)}<div class="grid cols-2"><div class="stack">${A.panel('नाम और पहचान',`<div class="form-grid">${A.field('व्यंजन का नाम','name',p.name,{required:true,maxlength:80})}${A.field('आइटम कोड','code',p.code,{required:true,maxlength:12,placeholder:'P01'})}${A.field('कैटेगरी','category',p.category,{required:true,placeholder:'Main course / Room essentials'})}${A.field('खाने का प्रकार','dietary',p.dietary||'veg',{type:'select',options:[{value:'veg',label:'शाकाहारी'},{value:'egg',label:'अंडा'},{value:'non_veg',label:'मांसाहारी'}]})}${A.field('छोटा विवरण','description',p.description,{type:'textarea',rows:3,maxlength:240})}</div>${checked('अभी उपलब्ध है','available','yes',p.available)}${checked('पसंदीदा सूची में रखें','favourite','yes',p.favourite)}`)}${A.panel('साइज़ और कीमत',`<p class="small muted">हर साइज़ की अलग कीमत। कम से कम एक साइज़ आवश्यक है।</p><div id="r-variant-rows">${p.variants.map(variantRow).join('')}</div>${A.btn('साइज़ जोड़ें','r-variant-add',{},'secondary','plus')}`)}${A.panel('जोड़ी जा सकने वाली अतिरिक्त चीज़ें',R.addons.map(a=>checked(a.name+' · '+mp(a.pricePaise)+(a.available?'':T(' · अभी बंद',' · Disabled')),'addonIds',a.id,p.addonIds.includes(a.id),true)).join(''),A.nav('Add-ons सेटअप','addons',{},'ghost'))}</div><div class="stack">${A.panel('कहाँ दिखाई दे',`<div class="r-channel-grid">${channels.map(([id,label])=>checked(label,'channel_'+id,'yes',p.channels[id])).join('')}</div>${A.note('केवल कमरे में चाय, टोस्ट या लोकल आइटम देने के लिए सिर्फ Room service चुनें। ऐसे आइटम ऑनलाइन और सार्वजनिक मेन्यू में नहीं दिखेंगे।')}`)}${A.panel('व्यंजन की तस्वीर',`<div id="r-photo-preview">${p.photo?`<img class="r-photo" src="${e(p.photo)}" alt="चुनी तस्वीर">`:art(p)}</div>${A.field('इस डिवाइस से तस्वीर चुनें','photo','',{type:'file',accept:'image/jpeg,image/png,image/webp',change:'r-photo-file',hint:'JPEG, PNG या WebP · अधिकतम 5 MB · सेव और पुष्टि के बाद सार्वजनिक publish'})}${checked('मेरे पास यह तस्वीर सार्वजनिक publish करने के अधिकार हैं।','photoRights','yes')}${A.btn('तस्वीर हटाएँ','r-photo-remove',{},'ghost')}`)}${A.note('बदलाव सेव करने के बाद नए बिल और ग्राहक मेन्यू में दिखेंगे। पहले से जारी रसीदों की कीमत नहीं बदलेगी।')}</div></div><div class="form-actions">${A.nav('रद्द करें','menu',{},'secondary')}<button type="submit" class="btn primary">व्यंजन सेव करें</button></div></form>`;});

route('addons','अतिरिक्त चीज़ें','एक ही add-on कई व्यंजनों से जुड़ सकता है।',()=>menuNav('addons')+A.panel('Add-on मास्टर',`<div class="record-list">${R.addons.map(a=>`<div class="record"><div class="record-main"><strong>${e(a.name)}</strong><div class="record-meta">${R.menu.filter(p=>p.addonIds.includes(a.id)).length} व्यंजनों से जुड़ा · ${mp(a.pricePaise)}</div></div>${A.badge(a.available?'उपलब्ध':'बंद',a.available?'green':'gray')}<div class="actions">${A.btn('बदलें','r-addon-edit',{id:a.id},'secondary')}${A.btn(a.available?'बंद करें':'उपलब्ध करें','r-addon-toggle',{id:a.id},'ghost')}</div></div>`).join('')}</div>`,A.btn('Add-on जोड़ें','r-addon-edit',{},'primary','plus'))+A.note('Add-on बंद होने पर नए POS बिल में नहीं जुड़ता। किसी व्यंजन से जोड़ने के लिए उसका पूरा एडिट खोलें।'));

const tableHeld=id=>R.held.filter(x=>x.status==='held'&&x.tableId===id&&x.service==='dine-in');

const tableDraft=id=>R.draft?.service==='dine-in'&&R.draft.tableId===id&&R.draft.lines.length?R.draft:null;

const tableAmount=id=>activeTableBills(id).reduce((n,b)=>n+(b.totalPaise??0),0)+tableHeld(id).reduce((n,b)=>n+sums(b).total,0)+(tableDraft(id)&&!tableHeld(id).some(h=>h.id===R.draft.heldId)?sums(R.draft).total:0);

route('tables','टेबल और खुले बिल','कौन बैठा है, कितना बिल बना है और किस टेबल पर ले जाना है।',()=>{const area=R.filters.tableArea||'all';return `<div class="toolbar">${tab('tableArea',[{value:'all',label:'सभी जगह'},...Array.from(new Set(R.tables.map(t=>t.area))).map(value=>({value,label:value}))])}${A.btn('टेबल जोड़ें','r-table-edit',{},'primary','plus')}</div><div class="chips">${A.badge('खाली','green')}${A.badge('खुला बिल','orange')}${A.badge('रिज़र्व','blue')}</div><div class="r-floor">${R.tables.filter(t=>area==='all'||t.area===area).map(t=>{const h=tableHeld(t.id),d=tableDraft(t.id),busy=h.length||d||activeTableBills(t.id).length;return `<button class="r-table ${busy?'busy':t.reserved?'reserved':''}" type="button" data-act="r-table-open" data-args="${e(JSON.stringify({id:t.id}))}"><div class="row spread"><strong data-bite-user-value>${e(t.name)}</strong>${A.badge(busy?'खुला बिल':t.reserved?'रिज़र्व':'खाली',busy?'orange':t.reserved?'blue':'green')}</div><div class="r-table-shape">${t.seats}</div><div class="row spread"><span class="small muted">${e(t.area)} · ${t.seats} ${T('सीट',t.seats===1?'seat':'seats')}</span><strong>${busy?mp(tableAmount(t.id)):'—'}</strong></div></button>`;}).join('')}</div>`;});

const onlineType=t=>t==='Pickup'?'खुद लेने आएँगे':'स्थानीय डिलीवरी';

route('orders','Bite ऑनलाइन ऑर्डर','स्वीकार करने से लेकर तैयार होने और हैंडओवर तक साफ़ क्रम।',()=>{
 ensurePendingRing();const state=R.filters.orderStatus||'active',type=R.filters.orderType||'all',rows=R.orders.filter(o=>match(o,'orderSearch')&&(type==='all'||o.type===type)&&(state==='all'||state==='active'&&['new','preparing','ready','handed-over'].includes(o.status)||o.status===state));
 return A.note('यहाँ BITE के वास्तविक ऑनलाइन requests और orders दिखते हैं। भुगतान की पुष्टि trusted provider से आती है।')+`<div class="toolbar">${search('orderSearch','ऑर्डर ID या मेहमान खोजें')}${A.btn('ऑनलाइन ऑर्डर सहायता','r-order-create',{},'secondary','plus')}</div><div class="toolbar">${tab('orderStatus',[{value:'active',label:'चल रहे',count:R.orders.filter(o=>['new','preparing','ready','handed-over'].includes(o.status)).length},{value:'completed',label:'पूरे'},{value:'cancelled',label:'रद्द'},{value:'all',label:'सभी'}])}${tab('orderType',[{value:'all',label:'सभी प्रकार'},{value:'Pickup',label:'Pickup'},{value:'Delivery',label:'Delivery'}])}</div>${['active','all'].includes(state)?`<div class="r-order-board">${[['new','नए ऑर्डर'],['preparing','बन रहे हैं'],['ready','हैंडओवर के लिए तैयार']].map(([id,label])=>`<section class="r-order-column"><header><span>${label}</span>${A.badge(rows.filter(o=>o.status===id||(id==='ready'&&o.status==='handed-over')).length,'gray')}</header>${rows.filter(o=>o.status===id||(id==='ready'&&o.status==='handed-over')).map(orderCard).join('')||A.empty('यह कतार खाली है','अगला ऑर्डर यहाँ दिखेगा।')}</section>`).join('')}</div>`:''}${(state!=='active')?A.panel('ऑर्डर इतिहास',`<div class="grid cols-3">${rows.filter(o=>!['new','preparing','ready','handed-over'].includes(o.status)).map(orderCard).join('')||A.empty('कोई इतिहास नहीं','पूरा या रद्द ऑर्डर यहाँ आएगा।')}</div>`):''}`;
},{wide:true});

function onlineRefundEvidence(r){
 const checked=Date.parse(r.providerCheckedAt||'');
 const p=String(r.providerStatus||'').toUpperCase();
 let label=T('Provider की पुष्टि बाकी','Provider confirmation pending');
 if(Number.isFinite(checked)){
  if(p==='SUCCESS'&&r.status==='succeeded')label=T('Cashfree ने रिफंड प्रोसेस किया; बैंक क्रेडिट की पुष्टि अलग है','Cashfree processed refund; bank credit is not independently confirmed');
  else if(['PENDING','PENDING_APPROVAL','ONHOLD'].includes(p))label=T('Provider पर रिफंड प्रक्रिया में','Refund in progress at provider');
  else if(p==='NOT_INITIATED')label=T('अंतिम जाँच में Cashfree पर रिफंड शुरू नहीं हुआ','Not initiated at Cashfree as of last check');
  else if(['FAILED','CANCELLED','REJECTED'].includes(p))label=T('रिफंड की समीक्षा आवश्यक','Refund needs attention');
 }
 const stamp=Number.isFinite(checked)?new Date(checked).toLocaleString(A.s.uiLanguage==='en'?'en-IN':'hi-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}):T('अभी दर्ज नहीं','Not recorded');
 return '<div class="record-meta" data-bite-refund-evidence>'+e(label)+'</div><div class="record-meta">'+e(T('अंतिम जाँच: ','Last checked: ')+stamp)+'</div>';
}
function cancelableOnlineStatus(o){return ['Received','Accepted','Preparing','Ready'].includes(o?.originalStatus);}
route('order-detail','ऑर्डर का पूरा विवरण','तैयारी, भुगतान और हैंडओवर की जानकारी साथ रखें।',()=>{ensurePendingRing();const o=(A.p.id?R.orders.find(x=>x.id===A.p.id):R.orders[0]);if(!o)return A.empty('ऑर्डर नहीं मिला','ऑर्डर सूची में वापस जाएँ।',A.nav('ऑर्डर सूची','orders'));const requests=R.refunds.filter(r=>r.type==='online'&&r.billId===o.id);return `<div class="toolbar"><div>${badge(o.status)} ${A.badge(o.paid?'Bite · भुगतान पुष्ट':'भुगतान की पुष्टि नहीं',o.paid?'green':'orange')}</div><div class="actions">${isOwner()&&['new','preparing','ready'].includes(o.status)?A.btn(o.status==='new'?'स्वीकार करें':o.status==='preparing'?'तैयार करें':'हैंडओवर जाँचें','r-order-next',{id:o.id},'primary'):''}${isOwner()&&cancelableOnlineStatus(o)?A.btn('ऑर्डर रद्द / अस्वीकार','r-order-cancel',{id:o.id},'ghost'):''}${A.nav('ऑर्डर सूची','orders',{},'secondary')}</div></div><div class="grid cols-2"><div class="stack">${A.panel(o.code||o.id,`<div class="detail-grid"><div class="detail-item"><span>मेहमान</span><strong>${e(o.guest)}</strong></div><div class="detail-item"><span>तरीका</span><strong>${onlineType(o.type)}</strong></div><div class="detail-item"><span>दर्ज भुगतान</span><strong>${mp(o.totalPaise)}</strong></div><div class="detail-item"><span>तैयारी समय</span><strong>${o.eta?o.eta+' मिनट':'अभी तय करें'}</strong></div></div>${orderClockMarkup(o)}${orderSwipeMarkup(o)}${etaAdjustMarkup(o)}${o.note?'<div class="note info"><span data-bite-user-value>'+e(o.note)+'</span></div>':''}<div class="record-list">${o.lines.map(l=>`<div class="record"><div class="record-main"><strong>${l.qty} × ${e(l.name)}</strong><div class="record-meta">${e(l.variant||'Regular')}${l.note?' · '+e(l.note):''}</div></div><strong>${mp(l.totalPaise??Math.round(l.unitPricePaise*l.qty))}</strong></div>`).join('')}</div><div class="r-bill-total final"><span>ऑर्डर कुल</span><strong>${mp(o.totalPaise)}</strong></div>`)}${A.panel('रिफंड की स्थिति',`<p class="small muted">ऑर्डर रद्द करना और पैसा वापस दर्ज करना अलग कदम हैं।</p>${['Handed Over','Completed','Delivered'].includes(o.originalStatus)?A.note(T('हैंडओवर के बाद सीधे रद्द नहीं कर सकते। समस्या होने पर अधिकृत refund review / support का उपयोग करें।','After handover, direct cancellation is unavailable. Use authorized refund review / support for any issue.')):''}${requests.map(r=>`<div class="record"><div class="record-main"><strong>${mp(r.amountPaise)} · ${r.status==='succeeded'?A.badge(T('Bite में रिफंड दर्ज','Refund recorded in Bite'),'green'):badge(r.status)}</strong><div class="record-meta">${e(r.reason)}</div>${onlineRefundEvidence(r)}</div>${r.status==='pending'&&isOwner()?A.btn('मंज़ूरी जाँचें','r-refund-review',{id:r.id},'secondary'):''}</div>`).join('')||A.note('कोई रिफंड अनुरोध नहीं है।')}`,A.btn('Provider refund स्थिति','r-refund',{id:o.id,type:'online'},'ghost'))}</div><div class="stack">${A.panel('कार्रवाई का क्रम',`<div class="timeline">${o.history.map(h=>`<div class="timeline-item"><strong>${e(h.text)}</strong><div class="small muted">${e(h.time)}</div></div>`).join('')}</div>`)}${A.panel('ऑर्डर के बाद',A.note(o.status==='completed'?'पूरा होने की स्थिति सर्वर पर दर्ज है। डिलीवरी सत्यापन मूल हैंडओवर से आता है।':o.status==='cancelled'?'यह ऑर्डर आगे तैयार नहीं किया जाएगा। लंबित रिफंड की स्थिति provider workflow से आएगी।':'Pickup में प्राप्त करने वाले की जाँच और Delivery में स्थानीय हैंडओवर का रिकॉर्ड रखा जाएगा।')+A.btn('ऑर्डर सारांश डाउनलोड','r-order-export',{id:o.id},'secondary','download'))}</div></div>`;});

initFilter('qrCategory');

route('qr-menu','ग्राहक मेन्यू प्रीव्यू','सार्वजनिक मेन्यू में वही आइटम दिखें जो आपने चुने हैं।',()=>{const cat=R.filters.qrCategory||'all',items=R.menu.filter(p=>p.channels.qr&&p.available&&(cat==='all'||p.category===cat)&&match(p,'qrSearch'));return menuNav('qr-menu')+`<div class="toolbar"><a class="btn secondary" href="menu-qr.html?restaurant=${e(A.scope().restaurantId)}" target="_blank" rel="noopener noreferrer">सार्वजनिक मेन्यू खोलें</a><a class="btn primary" href="menu-qr-card.html?restaurant=${e(A.scope().restaurantId)}" target="_blank" rel="noopener noreferrer">स्थायी QR कार्ड / प्रिंट</a></div>`+A.note('QR केवल मेन्यू दिखाने के लिए है। यहाँ से ऑर्डर, भुगतान या टेबल बुकिंग नहीं होती। Public QR page पर उपलब्ध मेन्यू ही दिखना चाहिए।')+`<div class="r-menu-preview"><header class="r-menu-banner"><span class="small">BITE · MENU PREVIEW</span><h2>${e(A.s.property.name)}</h2><p class="muted">सार्वजनिक मेन्यू · ${e(A.s.property.city)}</p>${A.badge('केवल देखने के लिए','green')}</header><div class="r-menu-preview-list">${search('qrSearch','व्यंजन खोजें')}<div style="margin:15px 0">${tab('qrCategory',[{value:'all',label:'सभी'},...Array.from(new Set(R.menu.filter(p=>p.channels.qr).map(p=>p.category))).map(value=>({value,label:value}))])}</div>${items.map(p=>`<article class="r-preview-item"><div><h3><i class="r-veg ${p.dietary==='non_veg'?'r-nonveg':p.dietary==='egg'?'r-egg':''}" aria-label="${e(p.dietary==='non_veg'?'मांसाहारी':p.dietary==='egg'?'अंडा':'शाकाहारी')}"></i> <span data-bite-user-value>${e(p.name)}</span></h3><p class="small muted">${e(p.description)}</p><strong>${mp(p.pricePaise)}${p.variants.length>1?T(' से',' onwards'):''}</strong><p class="small muted">${p.variants.map(v=>e(v.name)+' '+mp(v.pricePaise)).join(' · ')}</p></div>${art(p)}</article>`).join('')||A.empty('व्यंजन नहीं मिला','दूसरा नाम या कैटेगरी चुनें।')}<p class="small muted">दर्ज कीमतें · खाने के बारे में स्टाफ से पूछें।</p></div></div>`;});

route('reviews','ग्राहकों की राय','ग्राहकों की प्रतिक्रिया पढ़ें और उत्तर का ड्राफ्ट बनाएँ।',()=>{const filter=R.filters.reviewFilter||'all',rows=R.reviews.filter(r=>filter==='all'||filter==='unanswered'&&!r.reply&&!r.publishedReply||filter==='answered'&&r.reply);return gridMetrics([['औसत रेटिंग',(R.reviews.reduce((n,r)=>n+r.stars,0)/Math.max(1,R.reviews.length)).toFixed(1)+' / 5','प्रकाशित प्रतिक्रियाएँ'],['कुल राय',R.reviews.length,'इस स्क्रीन में'],['उत्तर बाकी',R.reviews.filter(r=>!r.reply&&!r.publishedReply).length,'कोई बाहरी संदेश नहीं भेजा जाता']])+tab('reviewFilter',[{value:'all',label:'सभी'},{value:'unanswered',label:'उत्तर बाकी'},{value:'answered',label:'ड्राफ्ट तैयार'}])+`<div class="grid cols-2">${rows.map(r=>A.panel(r.guest,`<div class="row spread"><span class="r-stars" aria-label="${r.stars} में से 5 सितारे">${'★'.repeat(r.stars)}${'☆'.repeat(5-r.stars)}</span><span class="small muted">${A.date(r.date)}</span></div><p>${e(r.text)}</p>${r.publishedReply?`<div class="r-review-reply"><strong class="small">प्रकाशित उत्तर</strong><p>${e(r.publishedReply)}</p></div>`:''}${r.reply?`<div class="r-review-reply"><strong class="small">मालिक के उत्तर का ड्राफ्ट</strong><p>${e(r.reply)}</p>${A.badge('प्रकाशित नहीं हुआ','gray')}</div>`:r.publishedReply?'':A.note('इस प्रतिक्रिया का उत्तर अभी नहीं लिखा गया है।')}`,A.btn(r.reply?'ड्राफ्ट बदलें':'उत्तर लिखें','r-review-reply',{id:r.id},'secondary'))).join('')||A.empty('कोई प्रतिक्रिया नहीं','दूसरा फ़िल्टर चुनें।')}</div>`;});

const sumAmount=rows=>rows.reduce((n,r)=>n+r.amountPaise,0);

route('restaurant-reports','रेस्टोरेंट बिक्री रिपोर्ट','बिक्री, मिले पैसे, रिफंड और कमरे में भेजी राशि अलग देखें।',()=>{const d=reportData(),group={};d.sales.forEach(s=>(s.items||[]).forEach(l=>{const item=group[l.menuId]||(group[l.menuId]={name:l.name,qty:0,amountPaise:0});item.qty+=l.qty;item.amountPaise+=l.totalPaise??l.qty*l.unitPricePaise;}));const items=Object.values(group).sort((a,b)=>b.amountPaise-a.amountPaise),max=Math.max(1,...items.map(x=>x.amountPaise)),tenders=['cash','upi','card','bank','provider'].map(method=>({method,amountPaise:sumAmount(d.collections.filter(c=>c.method===method))}));return subnav('restaurant-reports')+(R.features.staged_owner_only?A.note(T('केवल आंतरिक POS रिकॉर्ड। Online payment, refund review और historical import अभी इस staging रिपोर्ट में शामिल नहीं हैं।','Internal POS records only. Online payments, refund review and historical imports are not included in this staging report.')):'')+(d.unknownSales.length?A.note('कुछ पुराने records में food sale की मूल जानकारी नहीं है। पूरा कुल उपलब्ध नहीं है; unknown को शून्य नहीं माना गया।'):'')+`<form data-form="r-report-range" class="toolbar">${A.field('से','from',d.from,{type:'date',required:true})}${A.field('तक','to',d.to,{type:'date',required:true})}<button type="submit" class="btn secondary">रिपोर्ट दिखाएँ</button>${A.btn('यही रिकॉर्ड CSV','r-report-export',{},'primary','download')}</form>${R.features.staged_owner_only?'':tab('reportSource',[{value:'all',label:'POS + Online'},{value:'pos',label:'काउंटर POS'},{value:'online',label:'Bite ऑनलाइन'}])}`+gridMetrics([['Food billed',d.unknownSales.length?'—':mp(sumAmount(d.saleRows)),T('दर्ज GST सहित · 11 AM business day','Includes separately recorded GST · 11 AM business day')],[T('दर्ज POS GST','Recorded POS GST'),d.taxRows.length?mp(sumAmount(d.taxRows)):'—',T('सिर्फ मूल tax snapshots · वैधानिक return नहीं','Original tax snapshots only · not a statutory return')],['बिल पर दर्ज भुगतान',mp(sumAmount(d.collections)),'इस अवधि के POS / Online receipts'],['रिफंड आउटफ्लो',mp(sumAmount(d.refunds)),'अलग मंज़ूर रिकॉर्ड'],['कमरे में जोड़ी राशि',mp(d.sales.filter(s=>s.roomId).reduce((n,s)=>n+s.amountPaise,0)),'POS बिक्री का हिस्सा; दूसरा revenue नहीं']])+`<div class="grid cols-2">${A.panel('व्यंजन के अनुसार',items.length?`<div class="r-analytics-bars">${items.slice(0,8).map(x=>`<div class="r-analytics-bar"><div><strong>${e(x.name)}</strong><div class="small muted">${x.qty} आइटम</div></div><div class="r-analytics-track"><span style="width:${x.amountPaise/max*100}%"></span></div><strong>${mp(x.amountPaise)}</strong></div>`).join('')}</div><p class="small muted">आइटम की मूल राशि है। POS की रद्द sale का adjustment उसके refund दिन पर है; online provider refund का food हिस्सा अनुमान से नहीं बाँटा गया।</p>`:A.empty('इस अवधि में आइटम बिक्री नहीं','दूसरी तारीख या स्रोत चुनें।'))}${A.panel('प्राप्त भुगतान के तरीके',`<div class="record-list">${tenders.map(t=>`<div class="record"><div class="record-main"><strong>${e(methodName(t.method))}</strong></div><strong>${mp(t.amountPaise)}</strong></div>`).join('')}</div>${A.note('Held बिल, उधार और कमरे में भेजी राशि अभी collection नहीं हैं। ग्राहक खाते या होटल में बाद की वसूली दिन के हिसाब में दिखेगी।')}`,A.nav('दिन का पूरा हिसाब','daily-book',{},'ghost'))}</div>`+A.panel('रिपोर्ट में शामिल रिकॉर्ड',`<div class="table-wrap"><table class="data-table"><thead><tr><th>तारीख / रेफ़रेंस</th><th>स्रोत</th><th>प्रकार</th><th>राशि</th><th>मूल रिकॉर्ड</th></tr></thead><tbody>${d.rows.map(x=>`<tr><td><strong>${e(x.ref)}</strong><div class="small muted">${A.date(x.day)}</div></td><td>${x.source==='pos'?'POS':'Bite online'}</td><td>${e({sale:'बिक्री','sale-adjustment':'बिक्री में बदलाव',collection:'भुगतान मिला',refund:'रिफंड'}[x.kind]||x.kind)}</td><td>${mp(x.amountPaise)}</td><td>${x.source==='pos'?A.nav('बिल देखें','bill-detail',{id:x.ref},'ghost'):A.nav('ऑर्डर देखें','order-detail',{id:x.ref},'ghost')}</td></tr>`).join('')||'<tr><td colspan="5">इस अवधि में कोई रिकॉर्ड नहीं।</td></tr>'}</tbody></table></div>`)+A.note('Food बिक्री restaurant की food value है। Provider payment में delivery, tax और platform discounts भी हो सकते हैं; यह restaurant settlement नहीं है। Provider refunds अलग दिखते हैं, उनका food हिस्सा अनुमान से नहीं घटाया गया।');
},{permission:'finance'});

/* Actual scoped reads and guarded commands. Ephemeral cart state never means saved. */
const copy=v=>JSON.parse(JSON.stringify(v));
const isOwner=()=>{const s=A.scope();return (A.ctx.getAccess().memberships||[]).some(m=>m.restaurant_id===s.restaurantId&&m.role==='owner');};
const requireOwner=()=>{if(isOwner())return true;A.unavailable('मालिक की अनुमति चाहिए','यह कार्रवाई restaurant Owner के लिए है। वर्तमान staff permission इससे अधिक अधिकार नहीं देती।');return false;};
const allowedServices=()=>A.can('cap:restaurant_pos')?[...(A.can('cap:dine_in')?['dine-in']:[]),...(A.can('cap:takeaway')?['takeaway']:[]),...(A.can('cap:room_service')&&A.can('cap:charge_to_room')?['room-service']:[])]:[];
// Legacy production targets have stay_id and folio_id but no room_id.
const roomOptions=()=> (R.roomTargetsLoaded?R.rooms:(A.hotelRooms?.()||[])).filter(r=>r.id&&r.stayId&&r.folioId);
const roomBound=d=>d.service==='room-service'&&(d.roomLocked===true||!!(d.stayId&&d.folioId));
const boundRoom=d=>{
 if(!roomBound(d))return null;
 const matches=roomOptions().filter(r=>r.stayId===d.stayId&&r.folioId===d.folioId&&(!d.roomId||!r.roomId||r.roomId===d.roomId)&&(!d.roomNumber||!r.number||String(r.number)===String(d.roomNumber)));
 return matches.length===1?matches[0]:null;
};
const roomChoice=d=>roomBound(d)?boundRoom(d):roomOptions().find(r=>r.id===d.roomId||r.roomId&&r.roomId===d.roomId);
const roomUnavailable=()=>Error(T('इस मेहमान का चालू कमरा या खाता नहीं मिला। होटल से उसी मेहमान का बिल फिर खोलें।','This guest no longer has a matching active room account. Reopen the bill from the guest stay.'));
// Tax is applied only from the reviewed server quote, never a guessed rate.
const gstQuoteRate=d=>{
 const g=d===R.draft?R.quote?.gst:null;if(!g)return 0;
 const rate=Number(g.rate);
 if(![5,18].includes(rate)||g.price_basis!=='exclusive'||g.supply_mode!=='intra_state')throw Error(T('GST की समीक्षा फिर करें।','Review the supported GST configuration again.'));
 return rate;
};
const sums=d=>{const sub=subtotal(d),discount=Math.min(sub,Number(d.discountPaise||0)),rate=gstQuoteRate(d),net=sub-discount,tax=Math.floor((net*rate+50)/100);if(!Number.isSafeInteger(net)||net<0||!Number.isSafeInteger(tax))throw Error('Invalid bill amount');return {sub,discount,rate,net,tax,cgst:Math.floor((tax+1)/2),sgst:Math.floor(tax/2),total:net+tax};};
const gstReview=d=>{const s=sums(d);return s.rate?{rate:s.rate,taxable_amount:s.net/100,tax_amount:s.tax/100,cgst:s.cgst/100,sgst:s.sgst/100,total:s.total/100}:null;};
const save=()=>{R.dirty=true;R.quote=null;A.refresh();};
const closeSave=()=>{A.close();save();};
const parseMoney=v=>A.paise?A.paise(v):(()=>{const s=String(v).trim();if(!/^\d+(?:\.\d{1,2})?$/.test(s))throw Error('राशि दो decimal तक भरें।');const [x,y='']=s.split('.');return Number(x)*100+Number(y.padEnd(2,'0'));})();
const fromMoney=v=>v===null||v===undefined||v===''?null:parseMoney(v);
const decimal=p=>{if(!Number.isSafeInteger(p))throw Error('अमान्य राशि।');return (p/100).toFixed(2);};
const methodDB=x=>({cash:'Cash',upi:'UPI',card:'Card',bank:'Bank Transfer'}[x]||x);
const localDay=v=>root.BiteOwner?.day?.(new Date(v))||new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(v));
const today=()=>root.BiteOwner?.day?.()||A.today;
const businessDay=v=>!v&&A.businessDay?A.businessDay:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date((v?new Date(v).getTime():Date.now())-11*3600000));
const feature=(name,title='यह कार्रवाई अभी उपलब्ध नहीं है')=>{if(R.features[name])return true;A.unavailable(title,'इस workspace के लिए नया database contract लागू होने की पुष्टि नहीं हुई है। पुराने records सुरक्षित हैं; request नहीं भेजी गई।');return false;};
const request=(name,payload,send)=>A.idempotent('restaurant.'+name,payload,send);
const actualRPC=(name,payload,extra={})=>{const s=A.scope();return request(name,payload,id=>A.rpc(name,{p_restaurant_id:s.restaurantId,p_property_id:s.propertyId,p_request_id:id,p_payload:payload,...extra}));};
const commit=(name,operation,success,options={})=>A.mutate('restaurant:'+name,operation,{reload:'restaurant',success,close:true,...options});
const paymentParts=b=>(b.payments||[]).reduce((sum,p)=>sum+p.amountPaise,0);
function clear(){stopOrderClock();stopPendingRing();R.onlineReadAt=null;for(const key of ['menu','addons','optionGroups','customers','held','bills','tables','orders','customerRequests','refunds','reviews','archive','rooms','ledger','sales'])R[key]=[];resetMenuPhoto();R.draft=null;R.raw={};R.roomTargetsLoaded=false;R.quickCategories=[];quickCreateReview=null;R.loaded=false;R.features={};R.filters={};R.quote=null;R.dirty=false;menuEditor=null;}
// Bound only read operations. A late response is ignored; payment, save and
// other business commands retain their existing idempotent verification.
function readDeadline(value){
 if(typeof root.setTimeout!=='function')return Promise.resolve(value);
 let timer;const timeout=new Promise((_,reject)=>{timer=root.setTimeout(()=>{const error=Error(T('जानकारी समय पर नहीं मिली। इंटरनेट जाँचकर फिर कोशिश करें।','Records did not load in time. Check your connection and retry.'));error.code='BITE_READ_TIMEOUT';reject(error);},12000);});
 return Promise.race([Promise.resolve(value),timeout]).finally(()=>root.clearTimeout(timer));
}
async function rows(table,scope,{select='*',eq={},from,to,column='order_date',ids,idColumn='id',tenant=true,limit=10000}={}){
 if(ids?.length>200){const result=[];for(let i=0;i<ids.length;i+=200)result.push(...await rows(table,scope,{select,eq,from,to,column,ids:ids.slice(i,i+200),idColumn,tenant,limit}));return result;}
 const result=[];
 for(let offset=0;offset<limit;offset+=500){let q=A.ctx.sb.from(table).select(select);if(tenant)q=q.eq('restaurant_id',scope.restaurantId);for(const[k,v]of Object.entries(eq))q=q.eq(k,v);if(from)q=q.gte(column,from);if(to)q=q.lt(column,to);if(ids){if(!ids.length)return [];q=q.in(idColumn,ids);}const orderKeys={menu_item_option_groups:['menu_item_id','option_group_id'],restaurant_order_payment_summaries:['order_id'],restaurant_pos_visit_details:['order_id'],bite_pos_bill_service:['order_id'],bite_owner_pos_issue_details:['order_id'],bite_owner_room_pos_snapshots:['order_id'],bite_owner_order_preparation:['order_id'],bite_owner_review_drafts:['review_id','actor_id'],bite_order_confirmations:['intent_id']}[table]||['id'];for(const key of orderKeys)q=q.order(key);q=q.range(offset,offset+499);const r=await readDeadline(q);A.assertCurrent(scope);if(r.error)throw r.error;if(!Array.isArray(r.data))throw Error(table+': पूरा record पढ़ा नहीं गया।');if(tenant&&r.data.some(x=>x.restaurant_id&&x.restaurant_id!==scope.restaurantId))throw Error('Record scope mismatch');result.push(...r.data);if(r.data.length<500)return result;}
 throw Error('यह date range बहुत बड़ा है। छोटी तारीख सीमा चुनें; अधूरी रिपोर्ट नहीं दिखाई जाएगी।');
}
function nextDay(date){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);}
function lineFromRecord(x){const opts=x.selected_options_snapshot?.length?x.selected_options_snapshot:x.option_choices_snapshot||[];return{id:x.id,menuId:x.menu_item_id,name:x.item_name,qty:Number(x.quantity),unitPricePaise:fromMoney(x.unit_price),totalPaise:fromMoney(x.line_total),basePaise:fromMoney(x.base_unit_price_snapshot??x.base_unit_price??x.unit_price),variant:opts.filter(o=>/size|serving|variant/i.test(o.group_name||'')).map(o=>o.name).join(', ')||'Regular',variantId:'',addons:opts.map(o=>({id:o.choice_id,name:o.name,pricePaise:fromMoney(o.price_delta)})),optionChoiceIds:opts.map(o=>o.choice_id),note:x.cooking_request_snapshot||x.cooking_request||''};}
function lineFromQuote(x){return{id:A.uid(),menuId:x.menu_item_id,name:x.item_name,qty:Number(x.quantity),unitPricePaise:fromMoney(x.unit_price),totalPaise:fromMoney(x.line_total),basePaise:fromMoney(x.base_unit_price),variant:(x.options||[]).filter(o=>o.group_id===product(x.menu_item_id)?.variantGroupId).map(o=>o.name).join(', ')||'Regular',variantId:(x.options||[]).find(o=>o.group_id===product(x.menu_item_id)?.variantGroupId)?.choice_id||'base',addons:(x.options||[]).filter(o=>o.group_id!==product(x.menu_item_id)?.variantGroupId).map(o=>({id:o.choice_id,name:o.name,pricePaise:fromMoney(o.price_delta)})),optionChoiceIds:(x.options||[]).map(o=>o.choice_id),note:x.note||''};}
// The read key mirrors every route-dependent query parameter. Detail screens and
// report ranges remain distinct; only identical datasets are reused.
// A new-bill editor needs the current catalogue, choices, tables, drafts,
// customers, room targets and feature contract, not the full order ledger.
const onlineRoutes=new Set(['orders','order-detail']);
function restaurantReadKey(request){
 if(request.view==='new-bill')return ['editor',today(),businessDay()];
 const reporting=request.view==='restaurant-reports',from=(reporting?R.filters.reportFrom:R.filters.billFrom)||(reporting?businessDay():new Date(Date.now()-30*864e5).toISOString().slice(0,10)),to=(reporting?R.filters.reportTo:R.filters.billTo)||(reporting?businessDay():today());
 const detailId=['bill-detail','order-detail'].includes(request.view)?request.params?.id||null:null;
 if(onlineRoutes.has(request.view))return ['online',from,to,today(),businessDay(),detailId];
 return ['full',reporting,from,to,today(),businessDay(),detailId,A.can('menu')||A.can('pos')||request.view==='qr-menu'];
}
const by=(list,key)=>{const map=new Map();for(const row of list||[]){const id=row[key];if(!map.has(id))map.set(id,[]);map.get(id).push(row);}return map;};
function applyEditorRows(raw){
 // Response-local indexes avoid rescanning all menu and order records per row.
 // Buckets retain server row order; they do not alter permissions, prices or receipt dates.

 const choicesByGroup=by(raw.choices,'option_group_id'),linksByItem=by(raw.links,'menu_item_id');
 R.quickCategories=Array.isArray(raw.categories)?raw.categories:[];
 const cat=new Map((raw.categories||[]).map(c=>[c.id,c.name]));
 const groups=(raw.groups||[]).map(g=>({...g,choices:choicesByGroup.get(g.id)||[]}));
 const groupsById=by(groups,'id'),variantGroups=new Set(groups.filter(g=>g.owner_kind==='variant').map(g=>g.id));
 R.addons=(raw.choices||[]).filter(c=>!variantGroups.has(c.option_group_id)).map(c=>({id:c.id,name:c.name,pricePaise:fromMoney(c.price_delta),available:c.is_available&&groupsById.get(c.option_group_id)?.[0]?.is_available,groupId:c.option_group_id,revision:c.owner_revision||0}));
 R.menu=(raw.menu||[]).map(m=>{const linkedIds=new Set((linksByItem.get(m.id)||[]).filter(l=>l.is_available).map(l=>l.option_group_id));const linked=groups.filter(g=>linkedIds.has(g.id));const vg=linked.find(g=>g.id===m.owner_variant_group_id);const base=fromMoney(m.price);return{id:m.id,code:m.owner_code||'',name:m.name,category:cat.get(m.category_id)||'बिना कैटेगरी',categoryId:m.category_id,description:m.description||'',pricePaise:base,dietary:m.dietary_type||(m.is_vegetarian?'veg':'non_veg'),available:m.is_available,photo:m.image_url||'',favourite:!!m.owner_favourite,revision:m.owner_revision||0,variantGroupId:vg?.id,variantRevision:vg?.owner_revision||0,variants:vg?vg.choices.filter(c=>c.is_available).map(c=>({id:c.id,name:c.name,pricePaise:base+fromMoney(c.price_delta)})):[{id:'base',name:'Regular',pricePaise:base}],addonIds:linked.filter(g=>g.id!==vg?.id).flatMap(g=>g.choices.map(c=>c.id)),optionGroups:linked.filter(g=>g.id!==vg?.id),channels:{pos:m.owner_pos!==false,online:m.owner_online!==false,qr:m.owner_qr!==false,room:m.owner_room!==false}};});
 R.optionGroups=groups;R.customers=(raw.customers||[]).map(c=>({id:c.id,name:c.full_name,phone:c.phone,status:c.status}));
 R.tables=(raw.tables||[]).map(t=>({id:t.id,name:t.table_name,seats:t.seats,area:t.area||'',reserved:!!t.owner_reserved,revision:t.owner_revision||0}));
 R.roomTargetsLoaded=Array.isArray(raw.rooms);
 R.rooms=(R.roomTargetsLoaded?raw.rooms:[]).map(r=>({id:r.room_id||r.id||r.folio_id,roomId:r.room_id||r.id||'',folioId:r.folio_id,stayId:r.stay_id,number:r.room,label:T('कमरा ','Room ')+r.room,guestName:r.guest||''}));
 R.held=(raw.drafts||[]).map(d=>{let p=d.payload||{},legacy=!Array.isArray(p.lines);return{...p,id:d.id,heldId:d.id,revision:d.owner_revision||0,name:p.name||p.customer_name||'Saved bill',guest:p.guest||p.customer_name||'Walk-in',service:p.service||(p.visitType==='dine_in'?'dine-in':'takeaway'),tableId:p.tableId||'',roomId:p.roomId||'',guestCount:p.guestCount||p.guest_count||1,discountPaise:p.discountPaise||0,discountReason:p.discountReason||'',note:p.note||'',lines:legacy?(p.items||[]).map((l,i)=>({id:'legacy-'+i,menuId:l.menuItemId||'',name:l.name,qty:Number(l.quantity),unitPricePaise:fromMoney(l.unit_price),basePaise:fromMoney(l.unit_price),variant:'Regular',variantId:'base',addons:[],optionChoiceIds:[],note:''})):p.lines,status:d.owner_status||'held',updated:new Date(d.updated_at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}),legacy};});

}
function reconcileHeldDraft(){
 if(R.draft?.heldId&&!R.dirty){const current=R.held.find(d=>d.id===R.draft.heldId&&d.status==='held');R.draft=current?copy(current):null;}
}
function restaurantReadCovers(loaded,requested){
 // A full restaurant read already contains the complete editor projection.
 // Never allow a partial editor read to stand in for a full ledger read.
 if(!Array.isArray(loaded)||!Array.isArray(requested))return false;
 if(loaded[0]==='full'&&requested[0]==='editor')return loaded[4]===requested[1]&&loaded[5]===requested[2]&&loaded[7]===true;
 if(requested[0]!=='online')return false;
 const base=loaded[0]==='full'&&!loaded[1]?[...loaded.slice(2,6),loaded[6]]:loaded[0]==='online'?loaded.slice(1):null;
 if(!base||base.slice(0,4).some((v,i)=>v!==requested[i+1]))return false;
 // A known detail can open instantly from the queue. Never substitute a
 // projection from a different range or with an unrelated older record.
 return !base[4]&&(!requested[5]||R.orders.some(o=>o.id===requested[5]));
}
function applyOnlineRows(raw,canonicalLines=null){
 const itemsByOrder=by(raw.items,'order_id'),historyByOrder=by(raw.history,'order_id'),signalsByOrder=by(raw.paymentSignals,'order_id'),preparationByOrder=by(raw.preparation,'order_id'),ordersById=by(raw.orders,'id');
 const rawFinancial=new Map((raw.financials||[]).map(f=>[f.order_id,f]));
 if(!canonicalLines)canonicalLines=o=>(itemsByOrder.get(o.id)||[]).map(lineFromRecord);
 R.orders=raw.orders.filter(o=>o.channel==='Own Platform').map(o=>{const f=rawFinancial.get(o.id),signal=signalsByOrder.get(o.id)?.[0],prep=preparationByOrder.get(o.id)?.[0],status={Received:'new',Accepted:'new',Preparing:'preparing',Ready:'ready','Handed Over':'handed-over',Completed:'completed',Rejected:'cancelled',Cancelled:'cancelled'}[o.status]||o.status;return{id:o.id,code:o.order_code,day:localDay(o.order_date),businessDay:businessDay(o.order_date),guest:o.customer_name||'Customer',type:o.delivery_type==='delivery'?'Delivery':'Pickup',status,originalStatus:o.status,...orderClockSource(o,historyByOrder.get(o.id)),paid:signal?signal.payment_confirmed===true:f?.payment_status==='paid'&&!f?.is_demo,minutes:Math.max(0,Math.floor((Date.now()-Date.parse(o.order_date))/60000)),eta:prep?.eta_minutes,etaRevision:prep?.updated_at,note:o.customer_note||'',internalNote:prep?.internal_note||'',receiver:prep?.receiver_name,lines:canonicalLines(o),totalPaise:fromMoney(f?.customer_payable_amount??o.amount),refundPaise:fromMoney(f?.refund_amount_actual??0),history:(historyByOrder.get(o.id)||[]).slice().sort((a,b)=>String(a.changed_at).localeCompare(b.changed_at)).map(h=>({text:h.to_status+(h.note?' · '+h.note:''),time:new Date(h.changed_at).toLocaleString('en-IN')}))};});
 R.refunds=[...R.refunds.filter(r=>r.type==='pos'),...(raw.onlineRefunds||[]).map(r=>({id:r.id,billId:r.order_id,type:'online',amountPaise:fromMoney(r.amount),reason:r.reason,status:r.status,day:localDay(r.created_at),providerStatus:r.provider_status,providerCheckedAt:r.provider_checked_at}))];
 R.customerRequests=(raw.customerRequests||[]).map(r=>{const o=ordersById.get(r.order_id)?.[0];return{id:r.id,restaurantId:r.restaurant_id,orderId:r.order_id,type:r.request_type,status:r.status,message:r.message,response:r.response||'',createdAt:r.created_at,respondedAt:r.responded_at||null,code:o?.order_code||r.order_id,guest:o?.customer_name||'Customer',orderStatus:o?.status||'',orderChannel:o?.channel||'',orderLoaded:!!o};}).sort((a,b)=>String(b.createdAt).localeCompare(a.createdAt));
 R.confirmations=raw.confirmations||[];
}
async function load(scope,request={view:A.view,params:{...A.p}}){
 const readStartedAt=Date.now();const requestedView=request.view,requestedId=request.params?.id,editorOnly=requestedView==='new-bill',ordersOnly=onlineRoutes.has(requestedView);
 if(!scope.restaurantId){clear();R.loaded=true;return;}
 const oldKey=R.scopeKey;if(oldKey&&oldKey!==scope.key)clear();R.scopeKey=scope.key;
 // Contract and base table reads are independent. Start them together.
 const featureRead=readDeadline(A.rpc('bite_owner_restaurant_contract_v1',{p_restaurant_id:scope.restaurantId,p_property_id:scope.propertyId})).catch(error=>{if(error.code==='PGRST202'||error.code==='42883')return {};throw error;});
 const features=await featureRead;A.assertCurrent(scope);
 const staged=features.staged_owner_only===true;
 if(staged&&features.pos_receipt_read!==true)throw Error(T('POS receipt access अभी सक्रिय नहीं है।','Scoped POS receipt access is not active.'));
 if(staged&&(ordersOnly||requestedView==='reviews'||requestedView==='pos-historical'))throw Error(T('यह स्वतंत्र Online / पुराने रिकॉर्ड का रास्ता अभी staging में सक्रिय नहीं है।','This separate online or historical route is not activated in staging.'));
 const reporting=requestedView==='restaurant-reports',from=(reporting?R.filters.reportFrom:R.filters.billFrom)||(reporting?businessDay():new Date(Date.now()-30*864e5).toISOString().slice(0,10)),to=(reporting?R.filters.reportTo:R.filters.billTo)||(reporting?businessDay():today());
 const canPos=A.can('pos'),canOrders=A.can('orders')&&!staged,canMenu=A.can('menu')||canPos||requestedView==='qr-menu',canFinance=A.can('finance');
 const tasks={};const add=(key,p)=>tasks[key]=p;
 if(!ordersOnly&&canMenu){add('categories',rows('menu_categories',scope));add('menu',rows('menu_items',scope));add('groups',rows('menu_option_groups',scope));add('choices',rows('menu_option_choices',scope));add('links',rows('menu_item_option_groups',scope));}
 if(!ordersOnly&&canPos){add('tables',rows('restaurant_tables',scope,{eq:{is_active:true}}));if(isOwner())add('drafts',rows('restaurant_pos_drafts',scope,{eq:{created_by:scope.userId}}));add('customers',rows('restaurant_customers',scope,{select:staged?'id,restaurant_id,full_name,phone,status':'*',eq:{status:'Active'}}));}
 if(!editorOnly){
 const orderFilter=ordersOnly?{is_demo:false,channel:'Own Platform'}:{is_demo:false};
 if(canPos||canOrders||canFinance){add('orders',rows('orders',scope,{eq:orderFilter,from:from+(reporting?'T11:00:00+05:30':'T00:00:00+05:30'),to:nextDay(to)+(reporting?'T11:00:00+05:30':'T00:00:00+05:30')}));if(today()<from||today()>to)add('todayOrders',rows('orders',scope,{eq:orderFilter,from:today()+'T00:00:00+05:30',to:nextDay(today())+'T00:00:00+05:30'}));add('activeOrders',rows('orders',scope,{eq:orderFilter,ids:['Received','Accepted','Preparing','Ready','Handed Over'],idColumn:'status'}));}
 if(!ordersOnly&&(canPos||canFinance)){add('paymentsInRange',rows('restaurant_order_payments',scope,{column:'payment_date',from,to:nextDay(to)}));add('refundsInRange',rows('restaurant_order_refunds',scope,{column:'refund_date',from,to:nextDay(to)}));}
 if(!staged&&(canOrders||canFinance))add('onlineRefundsInRange',rows('bite_refund_jobs',scope,{column:'provider_checked_at',from:from+(reporting?'T11:00:00+05:30':'T00:00:00+05:30'),to:nextDay(to)+(reporting?'T11:00:00+05:30':'T00:00:00+05:30')}));
 if(canOrders){if(!ordersOnly)add('reviews',rows('restaurant_reviews',scope));add('confirmations',rows('bite_order_confirmations',scope,{eq:{state:'pending'},column:'expires_at',from:new Date().toISOString()}));add('customerRequests',rows('restaurant_customer_order_requests',scope));}
 if(!staged&&!ordersOnly&&(canPos||canFinance))add('archive',rows('bite_owner_historical_entries',scope,{eq:{entry_kind:'pos'}}));
 }
 if(!ordersOnly&&A.can('cap:charge_to_room')&&(canPos||A.can('perm:room_charge')))add('rooms',readDeadline(A.rpc('bite_room_charge_targets',{p_property:scope.propertyId})));
 const raw={};await Promise.all(Object.entries(tasks).map(async([k,p])=>raw[k]=await p));A.assertCurrent(scope);
 if(editorOnly){
  applyEditorRows(raw);R.features=features;R.loaded=true;reconcileHeldDraft();
  // Leave the last complete ledger/notices intact. The distinct editor cache
  // key cannot certify a history, orders, reports or other full-data route.
  return;
 }
 raw.orders=[...new Map([...(raw.orders||[]),...(raw.activeOrders||[]),...(raw.todayOrders||[])].map(o=>[o.id,o])).values()].sort((a,b)=>String(b.order_date).localeCompare(a.order_date));
 const detailId=['bill-detail','order-detail'].includes(requestedView)?requestedId:null;
 const extraIds=[...new Set([detailId,...(raw.customerRequests||[]).map(x=>x.order_id),...(raw.paymentsInRange||[]).map(x=>x.order_id),...(raw.refundsInRange||[]).map(x=>x.order_id),...(raw.onlineRefundsInRange||[]).map(x=>x.order_id)].filter(id=>id&&!raw.orders.some(o=>o.id===id)))];
 if(extraIds.length)raw.orders.push(...await rows('orders',scope,{eq:{is_demo:false},ids:extraIds}));A.assertCurrent(scope);
 const orderIds=raw.orders.filter(o=>!ordersOnly||o.channel==='Own Platform').map(o=>o.id);const dependent={};
 if(orderIds.length){dependent.items=rows('order_items',scope,{tenant:false,ids:orderIds,idColumn:'order_id'});dependent.history=rows('order_status_history',scope,{ids:orderIds,idColumn:'order_id'});dependent.financials=rows('order_financials',scope,{ids:orderIds,idColumn:'order_id'});if(!ordersOnly&&(canPos||canFinance)){dependent.payments=rows('restaurant_order_payments',scope,{ids:orderIds,idColumn:'order_id'});dependent.summaries=rows('restaurant_order_payment_summaries',scope,{ids:orderIds,idColumn:'order_id'});dependent.refunds=rows('restaurant_order_refunds',scope,{ids:orderIds,idColumn:'order_id'});dependent.visits=rows('restaurant_pos_visit_details',scope,{ids:orderIds,idColumn:'order_id'});dependent.service=rows('bite_pos_bill_service',scope,{ids:orderIds,idColumn:'order_id'});if(!staged&&A.can('cap:charge_to_room')&&A.can('perm:folios'))dependent.roomLinks=rows('bite_folio_entries',scope,{tenant:false,eq:{property_id:scope.propertyId},ids:orderIds,idColumn:'source_order_id'});}if(!staged&&(canOrders||canFinance))dependent.onlineRefunds=rows('bite_refund_jobs',scope,{ids:orderIds,idColumn:'order_id'});}
 if(features.order_signals&&canOrders&&orderIds.length)dependent.paymentSignals=readDeadline(A.rpc('bite_owner_order_signals_v1',{p_restaurant_id:scope.restaurantId,p_property_id:scope.propertyId,p_order_ids:orderIds}));
 if(features.version){if(!ordersOnly&&(canPos||(staged&&canFinance))){dependent.issueDetails=rows('bite_owner_pos_issue_details',scope,{ids:orderIds,idColumn:'order_id'});if(!staged)dependent.refundRequests=rows('bite_owner_refund_requests',scope);dependent.roomSnapshots=rows('bite_owner_room_pos_snapshots',scope,{ids:orderIds,idColumn:'order_id'});}if(canOrders){dependent.preparation=rows('bite_owner_order_preparation',scope,{ids:orderIds,idColumn:'order_id'});if(!ordersOnly&&isOwner())dependent.reviewDrafts=rows('bite_owner_review_drafts',scope,{eq:{actor_id:scope.userId}});}}
 await Promise.all(Object.entries(dependent).map(async([k,p])=>raw[k]=await p));A.assertCurrent(scope);
 if(staged&&(canPos||canFinance)){
  for(const o of raw.orders||[]){
   if(!o.channel?.startsWith('POS - '))throw Error('Unverified staged order projection');
   const room=String(o.order_code||'').startsWith('POS-ROOM-');
   const matching=room?(raw.roomSnapshots||[]).filter(x=>x.order_id===o.id):(raw.issueDetails||[]).filter(x=>x.order_id===o.id);
   if(matching.length!==1||matching[0].property_id!==scope.propertyId||matching[0].restaurant_id!==scope.restaurantId||
     (room&&(!matching[0].folio_id||!matching[0].room_id||!matching[0].stay_id)))
    throw Error(T('मूल bill snapshot की पुष्टि नहीं हुई। अधूरी रसीद नहीं दिखाई जाएगी।','Canonical bill snapshot is not confirmed; an incomplete receipt will not be shown.'));
  }
 }
 for(const [key,extra]of [['payments','paymentsInRange'],['refunds','refundsInRange'],['onlineRefunds','onlineRefundsInRange']])raw[key]=[...new Map([...(raw[key]||[]),...(raw[extra]||[])].map(x=>[x.id,x])).values()];
 if(ordersOnly){
  // Queue and detail never wait for the POS catalogue, room folios, ledger,
  // menu management or review drafts. Keep previously loaded editor data.
  applyOnlineRows(raw);R.features=features;R.loaded=true;R.onlineReadAt=readStartedAt;return;
 }
 if(raw.roomLinks?.length){raw.roomFolios=await rows('bite_folios',scope,{tenant:false,eq:{property_id:scope.propertyId},ids:[...new Set(raw.roomLinks.map(x=>x.folio_id))]});const stayIds=[...new Set(raw.roomFolios.map(f=>f.stay_id).filter(Boolean))];raw.roomStays=stayIds.length?await rows('bite_stays',scope,{tenant:false,eq:{property_id:scope.propertyId},ids:stayIds}):[];}A.assertCurrent(scope);
 applyEditorRows(raw);
 const itemsByOrder=by(raw.items,'order_id'),paymentsByOrder=by(raw.payments,'order_id'),refundsByOrder=by(raw.refunds,'order_id'),historyByOrder=by(raw.history,'order_id'),snapshotsByOrder=by(raw.roomSnapshots,'order_id'),issueByOrder=by(raw.issueDetails,'order_id'),serviceByOrder=by(raw.service,'order_id'),visitsByOrder=by(raw.visits,'order_id'),summariesByOrder=by(raw.summaries,'order_id'),roomLinksByOrder=by(raw.roomLinks,'source_order_id'),foliosById=by(raw.roomFolios,'id'),staysById=by(raw.roomStays,'id'),signalsByOrder=by(raw.paymentSignals,'order_id'),preparationByOrder=by(raw.preparation,'order_id'),ordersById=by(raw.orders,'id'),draftsByReview=by(raw.reviewDrafts,'review_id');
 const rawFinancial=new Map((raw.financials||[]).map(f=>[f.order_id,f]));const canonicalLines=o=>{const snap=snapshotsByOrder.get(o.id)?.[0];return snap?(snap.quote?.lines||[]).map(lineFromQuote):(itemsByOrder.get(o.id)||[]).map(lineFromRecord);};
 R.bills=raw.orders.filter(o=>o.channel?.startsWith('POS - ')).map(o=>{const details=issueByOrder.get(o.id)?.[0],visit=serviceByOrder.get(o.id)?.[0]||visitsByOrder.get(o.id)?.[0],summary=summariesByOrder.get(o.id)?.[0],payments=(paymentsByOrder.get(o.id)||[]).map(x=>({id:x.id,amountPaise:fromMoney(x.amount),method:String(x.payment_method).toLowerCase().replace('bank transfer','bank'),date:x.payment_date,reference:x.reference||''})),refund=(refundsByOrder.get(o.id)||[]).reduce((n,x)=>n+fromMoney(x.refund_amount),0),snapshot=snapshotsByOrder.get(o.id)?.[0],roomLink=(roomLinksByOrder.get(o.id)||[]).find(x=>x.kind==='charge'&&x.category==='food'),folio=foliosById.get(roomLink?.folio_id)?.[0],stay=staysById.get(folio?.stay_id)?.[0],gross=fromMoney(o.amount),discount=fromMoney(o.waived_off_amount??0),financial=rawFinancial.get(o.id),gst=details?.gst_snapshot||(snapshot?.quote?.gst&&snapshot?.quote?.gst_amounts?{...snapshot.quote.gst,...snapshot.quote.gst_amounts,document_kind:'room_food_transfer'}:null),tax=gst?fromMoney(gst.tax_amount):null,total=gross===null?null:gross-discount+(tax||0),paid=payments.reduce((n,x)=>n+x.amountPaise,0),due=(snapshot||roomLink)?0:details?fromMoney(details.due_at_issue):summary?fromMoney(summary.balance_amount):Math.max(0,total-paid);if(gst&&(!financial||tax!==fromMoney(financial.tax_amount)||fromMoney(gst.taxable_amount)!==gross-discount||fromMoney(gst.total)!==total||fromMoney(financial.customer_payable_amount)!==total||fromMoney(gst.cgst)+fromMoney(gst.sgst)!==tax))throw Error(T('GST receipt का मूल हिसाब नहीं मिला।','The original GST receipt does not reconcile.'));if(staged&&Number(financial?.tax_amount||0)>0&&!gst)throw Error(T('GST snapshot नहीं मिला।','Canonical GST snapshot is missing.'));return{id:o.id,code:o.order_code,day:localDay(o.order_date),businessDay:businessDay(o.order_date),service:snapshot||roomLink?'room-service':(visit?.service_type||visit?.visit_type)==='dine_in'||o.channel==='POS - Dine-in'?'dine-in':'takeaway',guest:o.customer_name||'Walk-in',customerId:o.restaurant_customer_id||'',tableId:o.table_id||'',roomId:snapshot?.room_id||stay?.room_id||'',stayId:snapshot?.stay_id||folio?.stay_id||'',folioId:snapshot?.folio_id||roomLink?.folio_id||'',lines:canonicalLines(o),subtotalPaise:gross,discountPaise:discount,discountReason:details?.discount_reason||snapshot?.discount_reason||'',taxPaise:tax,gstSnapshot:gst,totalPaise:total,payments,duePaise:due,dueKnown:!!details||!!summary,dueAtIssueKnown:!!details,refundPaise:refund,status:['Rejected','Cancelled'].includes(o.status)?'cancelled':(snapshot||roomLink)?'room':refund>=paid&&paid>0?'refunded':refund>0?'partial':due>0?'due':'paid',orderStatus:o.status,original:o};});

 R.refunds=[...(raw.refundRequests||[]).map(r=>({id:r.id,billId:r.order_id,type:'pos',amountPaise:fromMoney(r.amount),reason:r.reason,status:r.status,day:localDay(r.created_at),refundId:r.refund_id}))];
 R.reviews=(raw.reviews||[]).map(r=>{const d=draftsByReview.get(r.id)?.[0];return{id:r.id,guest:ordersById.get(r.order_id)?.[0]?.customer_name||'Customer',stars:Number(r.rating),text:r.review,date:localDay(r.created_at),reply:d?.response||'',publishedReply:r.response||'',draftRevision:d?.revision??null,status:r.status};});
 R.archive=(raw.archive||[]).map(x=>({id:x.id,day:x.record_date,guest:x.customer_name||'',amountPaise:fromMoney(x.amount),source:x.notes||'Historical register',items:x.items,receivedPaise:fromMoney(x.received_amount),phone:x.customer_phone||'',note:x.notes||'',revision:x.correction_revision,imported:['import_batch','import_line','import_source','import_ref','pos_import_batch','pos_import_line','pos_import_source','pos_import_ref'].some(k=>Object.prototype.hasOwnProperty.call(x.guest_details||{},k))}));
 applyOnlineRows(raw,canonicalLines);R.onlineReadAt=readStartedAt;
 R.raw=raw;R.features=features;R.loaded=true;buildReportFacts();
 reconcileHeldDraft();
}
function buildReportFacts(){
 const facts=[],sales=[],unknown=[];
 for(const b of R.bills){
  const net=b.status==='cancelled'?0:b.totalPaise;
  if(net!==null){facts.push({id:b.id,sourceId:b.id,source:'pos',kind:'sale',day:b.businessDay,amountPaise:net});sales.push({sourceId:b.id,source:'pos',day:b.businessDay,totalPaise:net,amountPaise:net,items:b.status==='cancelled'?[]:b.lines,roomId:b.roomId||b.status==='room'&&b.id});}
  else unknown.push({source:'pos',day:b.businessDay,id:b.id});
  if(b.status!=='cancelled'&&b.taxPaise!==null&&b.taxPaise>0)facts.push({id:b.id+'-gst',sourceId:b.id,source:'pos',kind:'recorded-gst',day:b.businessDay,amountPaise:b.taxPaise});
  for(const p of b.payments)facts.push({...p,sourceId:b.id,source:'pos',kind:'collection',day:p.date});
 }
 for(const r of R.raw.refunds||[]){
  facts.push({id:r.id,sourceId:r.order_id,source:'pos',kind:'refund',day:r.refund_date,method:String(r.payment_method).toLowerCase().replace('bank transfer','bank'),amountPaise:fromMoney(r.refund_amount)});
  const cancelled=fromMoney(r.cancelled_sale_amount);
  if(cancelled>0)facts.push({id:r.id+'-adjustment',sourceId:r.order_id,source:'pos',kind:'sale-adjustment',day:r.refund_date,amountPaise:-cancelled});
 }
 for(const o of R.orders){
  const f=(R.raw.financials||[]).find(x=>x.order_id===o.id);
  if(!f||!['paid','partially_refunded','refunded'].includes(f.payment_status)||f.is_demo)continue;
  const gross=fromMoney(f.food_subtotal),discount=fromMoney(f.restaurant_discount),basis=fromMoney(f.commissionable_food_value)??(gross!==null&&discount!==null?gross-discount:null),net=o.status==='cancelled'?0:basis;
  if(net!==null){facts.push({id:o.id,sourceId:o.id,source:'online',kind:'sale',day:o.businessDay,amountPaise:net});sales.push({sourceId:o.id,source:'online',day:o.businessDay,totalPaise:net,amountPaise:net,items:o.status==='cancelled'?[]:o.lines});}
  else unknown.push({source:'online',day:o.businessDay,id:o.id});
  if(o.totalPaise!==null)facts.push({id:o.id+'-provider',sourceId:o.id,source:'online',kind:'collection',day:businessDay(f.created_at||o.original?.order_date||o.day),amountPaise:o.totalPaise,method:'provider'});
 }
 for(const r of R.raw.onlineRefunds||[]){
  if(!['succeeded','success','completed'].includes(String(r.status).toLowerCase())&&!['success','succeeded'].includes(String(r.provider_status).toLowerCase()))continue;
  facts.push({id:r.id,sourceId:r.order_id,source:'online',kind:'refund',day:businessDay(r.provider_checked_at||r.updated_at),amountPaise:fromMoney(r.amount),method:'provider'});
 }
 for(const f of facts)f.ref=f.sourceId;R.ledger=facts;R.sales=sales;R.unknownSales=unknown;
}
function reportData(){const from=R.filters.reportFrom||businessDay(),to=R.filters.reportTo||businessDay(),source=R.features.staged_owner_only?'pos':(R.filters.reportSource||'all'),rows=R.ledger.filter(x=>(source==='all'||x.source===source)&&x.day>=from&&x.day<=to);return{from,to,source,rows,unknownSales:(R.unknownSales||[]).filter(x=>(source==='all'||x.source===source)&&x.day>=from&&x.day<=to),saleRows:rows.filter(x=>['sale','sale-adjustment'].includes(x.kind)),taxRows:rows.filter(x=>x.kind==='recorded-gst'),collections:rows.filter(x=>x.kind==='collection'),refunds:rows.filter(x=>x.kind==='refund'),sales:R.sales.filter(x=>(source==='all'||x.source===source)&&x.day>=from&&x.day<=to)};}
A.restaurantSaleItems=()=>R.sales.flatMap(s=>s.items.map(i=>({...i,billId:s.sourceId})));
A.startPOS=async context=>{
 if(!permitted('pos'))return false;const c=context||{},service=c.roomId?'room-service':c.channel||allowedServices()[0];if(!allowedServices().includes(service))return A.unavailable('यह सेवा चालू नहीं है','Current property के server modules में यह सेवा उपलब्ध नहीं है।');
 const begin=async()=>{R.draft={...blank(c),service,guest:c.guestName||'Walk-in',roomLocked:!!(c.roomId&&c.stayId&&c.folioId),roomNumber:c.number||'',guestCount:service==='dine-in'?1:null,folioId:c.folioId||'',stayId:c.stayId||'',orderCode:'POS-'+today().replaceAll('-','')+'-'+A.uid().slice(0,8).toUpperCase(),revision:null};R.filters.category='all';R.filters.posSearch='';R.quote=null;R.dirty=false;await A.go('new-bill');};
 if(R.draft?.lines.length){A.confirm({title:'मौजूदा बिल सुरक्षित रखें?',body:'वर्तमान बिल को cloud Held सूची में सेव करने के बाद नया बिल खुलेगा।',label:'सेव करके नया बिल',onConfirm:async()=>{if(!permitted('pos'))return false;const saved=await holdCurrent();if(!saved)return false;await begin();}});return;}
 return begin();
};
let recoveringIssuedReceipt=false;
on('r-recover-issued-receipt',async()=>{
 if(recoveringIssuedReceipt||A.busy)return false;
 if(typeof A.recoverRequest!=='function')return false;
 const scope=A.scope(),nav=A._navigationSequence;
 const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
 const current=()=>{A.assertCurrent(scope);return nav===A._navigationSequence&&A.can('pos');};
 const unresolved=()=>{if(current())A.modal({title:T('पिछली रसीद की पुष्टि बाकी','Previous receipt not confirmed'),body:A.note(T('अभी रसीद की पुष्टि नहीं हो सकी। दोबारा पैसा न लें और पुरानी request न हटाएँ। इंटरनेट आने पर फिर जाँचें या Owner से मिलान कराएँ।','Receipt is not confirmed. Do not collect again or clear the previous request. Check again when connected or reconcile with the owner.'))});return false;};
 async function readOne(q){const response=await readDeadline(q.limit(2));if(!current())throw Error('Receipt recovery scope changed');if(response.error)throw response.error;if(!Array.isArray(response.data)||response.data.length!==1)return null;return response.data[0];}
 recoveringIssuedReceipt=true;
 try{
  let confirmed;
  const recovered=await A.recoverRequest('restaurant.bite_owner_pos_issue_v1',async requestId=>{
   if(!uuid(requestId)||!current())return false;
   const request=await readOne(A.ctx.sb.from('bite_owner_restaurant_requests').select('request_id,restaurant_id,property_id,actor_id,kind,result').eq('restaurant_id',scope.restaurantId).eq('property_id',scope.propertyId).eq('actor_id',scope.userId).eq('request_id',requestId).eq('kind','pos.issue'));
   if(!request||request.request_id!==requestId||request.restaurant_id!==scope.restaurantId||request.property_id!==scope.propertyId||request.actor_id!==scope.userId||request.kind!=='pos.issue'||!uuid(request.result?.order_id)||typeof request.result?.order_code!=='string'||!request.result.order_code.trim())return false;
   const id=request.result.order_id,code=request.result.order_code;
   const detail=await readOne(A.ctx.sb.from('bite_owner_pos_issue_details').select('order_id,request_id,restaurant_id,property_id').eq('restaurant_id',scope.restaurantId).eq('property_id',scope.propertyId).eq('request_id',requestId).eq('order_id',id));
   if(!detail||detail.order_id!==id||detail.request_id!==requestId||detail.restaurant_id!==scope.restaurantId||detail.property_id!==scope.propertyId)return false;
   const order=await readOne(A.ctx.sb.from('orders').select('id,restaurant_id,order_code,channel').eq('restaurant_id',scope.restaurantId).eq('id',id).eq('order_code',code));
   if(!order||order.id!==id||order.restaurant_id!==scope.restaurantId||order.order_code!==code||!['POS - Takeaway','POS - Dine-in'].includes(order.channel)||!current())return false;
   confirmed={id,code};return true;
  });
  if(!recovered||!confirmed||!current())return unresolved();
  // Only discard the already issued draft, never a different unsaved bill.
  if(R.draft?.orderCode===confirmed.code){R.draft=null;R.dirty=false;R.quote=null;}
  A.close();A.invalidate('restaurant');await A.go('bill-detail',{id:confirmed.id});return confirmed;
 }catch(error){if(error?.code==='BITE_STALE_SCOPE')return false;return unresolved();}
 finally{recoveringIssuedReceipt=false;}
});
on('r-close',()=>A.close());
on('r-search',({key},el)=>{const caret=el.selectionStart;R.filters[key]=el.value;if(key==='posSearch'&&A.view==='new-bill'&&posNorm(el.value)){const target=document.getElementById('r-pos-results');if(target){target.innerHTML=posSearchResults(draft());return;}}A.refresh();const next=document.querySelector(`[data-input="r-search"][data-args*="${key}"]`);if(next){next.focus();try{next.setSelectionRange(caret,caret);}catch{}}});
on('r-start',args=>A.startPOS(args));
on('r-show-cart',()=>document.getElementById('r-current-bill')?.scrollIntoView({behavior:'smooth',block:'start'}));
on('r-context',()=>{const d=draft();if(roomBound(d)){const target=boundRoom(d);if(!target)throw roomUnavailable();return A.modal({title:'बिल का संदर्भ',body:formHTML('r-context',A.note(target.label+' · '+target.guestName)+A.note(T('यह बिल इसी मेहमान के खाते से जुड़ा है। दूसरे कमरे का नया बिल अलग बनाएँ।','This bill is linked to this guest. Start a separate bill for another room.'))+A.field('अंदरूनी नोट','note',d.note||'',{type:'textarea',maxlength:250}),'बिल में रखें')});}A.modal({title:'बिल का संदर्भ',body:formHTML('r-context',`<div class="form-grid">${A.field('सेवा','service',d.service,{type:'select',options:allowedServices().map(value=>({value,label:serviceName(value)}))})}${A.field('मेहमान / पहचान','guest',d.guest,{required:true,maxlength:100})}${A.field('टेबल','tableId',d.tableId,{type:'select',options:[{value:'',label:'बिना टेबल'},...R.tables.map(t=>({value:t.id,label:t.name}))]})}${A.field('Dine-in में कितने लोग','guestCount',d.guestCount||1,{type:'number',min:1,max:100,step:1})}${A.field('कमरा','roomId',d.roomId,{type:'select',options:[{value:'',label:'कमरा चुनें'},...roomOptions().map(r=>({value:r.id,label:r.label+' · '+(r.guestName||'')}))]})}</div>${A.field('अंदरूनी नोट','note',d.note||'',{type:'textarea',maxlength:250})}`,'बिल में रखें')});});
form('r-context',v=>{const d=draft();if(roomBound(d)){const target=boundRoom(d);if(!target||v.service&&v.service!==d.service||v.roomId&&v.roomId!==target.id)throw roomUnavailable();d.note=v.note||'';closeSave();return;}const channel=v.service==='room-service'?'room':'pos';if(!allowedServices().includes(v.service))throw Error('यह सेवा उपलब्ध नहीं है।');if(d.lines.some(l=>!product(l.menuId)?.channels[channel]))throw Error('कुछ व्यंजन इस सेवा के लिए उपलब्ध नहीं हैं। पहले उन्हें हटाएँ।');if(v.service==='dine-in'&&(!Number.isInteger(Number(v.guestCount))||Number(v.guestCount)<1||Number(v.guestCount)>100))throw Error('1–100 मेहमान भरें।');const room=v.service==='room-service'?roomOptions().find(r=>r.id===v.roomId):null;if(v.service==='room-service'&&v.roomId&&!room)throw roomUnavailable();Object.assign(d,{service:v.service,guest:room?.guestName||v.guest.trim(),tableId:v.service==='dine-in'?v.tableId:'',guestCount:v.service==='dine-in'?Number(v.guestCount):null,roomId:room?.roomId||'',folioId:room?.folioId||'',stayId:room?.stayId||'',roomLocked:!!room,roomNumber:room?.number||'',note:v.note||''});closeSave();});
function itemConfig(id,lineId){const p=product(id),d=draft(),old=d.lines.find(l=>l.id===lineId);if(!p?.available||p.pricePaise===null)return A.unavailable('व्यंजन उपलब्ध नहीं','मेन्यू की कीमत और उपलब्धता जाँचें।');const selected=old?.optionChoiceIds||old?.addons.map(a=>a.id)||[];A.modal({title:p.name,subtitle:'साइज़, अतिरिक्त चीज़ और मात्रा',body:formHTML('r-item-save',hidden('menuId',id)+hidden('lineId',lineId||'')+`<div class="form-grid">${A.field('साइज़ / सर्विंग','variant',old?.variantId||p.variants[0]?.id||'base',{type:'select',options:p.variants.map(v=>({value:v.id,label:v.name+' · '+mp(v.pricePaise)})),change:'r-item-total'})}${A.field('मात्रा','qty',old?.qty||1,{type:'number',min:1,max:99,step:1,required:true,input:'r-item-total'})}</div>${(p.optionGroups||[]).filter(g=>g.is_available).map(g=>`<div><h3>${e(g.name)} <span class="small muted">${g.min_select}–${g.max_select} चुनें</span></h3>${g.choices.map(a=>`<label class="r-choice"><input type="checkbox" name="addons" value="${e(a.id)}" ${selected.includes(a.id)?'checked':''} ${a.is_available?'':'disabled'} data-change="r-item-total"><span class="r-choice-main">${e(a.name)}${a.is_available?'':' · उपलब्ध नहीं'}</span><strong>+ ${mp(fromMoney(a.price_delta))}</strong></label>`).join('')}</div>`).join('')}${A.field('खाने के लिए नोट','note',old?.note||'',{placeholder:'जैसे कम मसाला',maxlength:100,input:'r-item-total'})}<div class="r-config-total"><span>अनुमानित आइटम राशि</span><strong id="r-item-total">${mp((old?.unitPricePaise||p.variants[0]?.pricePaise||p.pricePaise)*(old?.qty||1))}</strong></div>`,'सर्वर पर जाँचकर बिल में रखें')});}
on('r-item',({id,lineId})=>itemConfig(id,lineId));
on('r-quick-add',async({id})=>{
 const p=product(id),d=draft(),channel=d.service==='room-service'?'room':'pos';
 if(!p?.available||!p.channels[channel])throw Error(T('आइटम उपलब्ध नहीं है।','Item is unavailable for this service.'));
 if(!simplePosItem(p))return itemConfig(id);
 return A.forms['r-item-save']({menuId:id,variant:p.variants[0].id,qty:'1'});
});
let quickCreateReview=null;
on('r-quick-create',()=>{
 if(!mayQuickCreate())return A.unavailable(T('मेन्यू अनुमति चाहिए','Menu permission required'),T('केवल अधिकृत Owner/Manager नया internal item बना सकता है।','Only an authorized Owner/Manager can create an internal item.'));
 const d=draft(),scope=A.scope();if(roomBound(d)&&!boundRoom(d))throw roomUnavailable();
 const token=A.uid();quickCreateReview={token,scope,d,nav:A._navigationSequence};
 A.modal({title:T('नया internal आइटम','New internal item'),body:formHTML('r-quick-create-save',hidden('token',token)+A.note(T('आइटम internal menu में सेव होगा और इस बिल में जुड़ सकेगा। ऑनलाइन या सार्वजनिक QR पर publish नहीं होगा।','Saves an item to the internal menu for this and future bills. Does not publish online or to public QR.'))+A.field(T('व्यंजन का नाम','Item name'),'name',String(R.filters.posSearch||'').trim().slice(0,80),{required:true,maxlength:80})+A.field(T('कीमत (₹)','Unit price (₹)'),'price','',{type:'number',required:true,min:.01,max:1000000,step:.01})+A.field(T('मात्रा','Quantity'),'qty','1',{type:'number',required:true,min:1,max:99,step:1})+A.field(T('खाने का प्रकार','Dietary type'),'dietary','',{type:'select',required:true,options:[{value:'',label:T('चुनें','Choose')},{value:'veg',label:T('शाकाहारी','Veg')},{value:'egg',label:T('अंडा','Egg')},{value:'non_veg',label:T('मांसाहारी','Non-veg')}]})+A.field(T('कैटेगरी','Category'),'category','',{type:'select',required:true,options:[{value:'',label:T('चुनें','Choose')},...(R.quickCategories||[]).filter(c=>c.is_active!==false).map(c=>({value:c.id,label:c.name}))]})+checked(T('इस item को internal menu में सेव करने की पुष्टि है।','Confirm saving to the internal menu.'),'confirmed','yes'),T('सेव करके बिल में जोड़ें','Save and add to bill'))});
 quickCreateReview.modal=A._modalSequence;
});
form('r-quick-create-save',async v=>{
 if(!mayQuickCreate()||v.confirmed!=='yes')throw Error(T('मेन्यू अनुमति और पुष्टि चाहिए।','Menu permission and confirmation required.'));
 const review=quickCreateReview,d=draft(),scope=A.scope(),nav=A._navigationSequence;
 if(!review||v.token!==review.token||review.d!==d||review.nav!==nav||review.modal!==A._modalSequence||!A.current(review.scope))throw Error(T('बिल बदल गया है। फिर से आइटम खोलें।','Bill changed. Reopen the item form.'));
 const name=String(v.name||'').trim(),price=parseMoney(v.price),qty=Number(v.qty),category=(R.quickCategories||[]).find(c=>c.id===v.category&&c.is_active!==false);
 if(!posNorm(name)||name.length>80||!Number.isSafeInteger(price)||price<1||price>100000000||!Number.isInteger(qty)||qty<1||qty>99||!['veg','egg','non_veg'].includes(v.dietary)||!category)throw Error(T('सही नाम, कीमत, मात्रा, कैटेगरी और प्रकार भरें।','Enter a valid name, price, quantity, category and dietary type.'));
 if(R.menu.some(p=>posNorm(p.name)===posNorm(name)))throw Error(T('यह नाम पहले से मेन्यू में है। Search से वही आइटम चुनें।','This name already exists. Select the existing item through search.'));
 if(roomBound(d)&&!boundRoom(d))throw roomUnavailable();
 const service=d.service,proof=JSON.stringify(d),modal=review.modal,payload={id:null,revision:null,name,code:'',category_id:category.id,category_name:category.name,description:'',dietary_type:v.dietary,available:true,favourite:false,channels:{pos:service!=='room-service',room:service==='room-service',online:false,qr:false},variants:[{id:null,name:'Regular',price:decimal(price)}],variant_revision:null,addon_ids:[]};
 const result=await commit('menu.quick.save',()=>actualRPC('bite_owner_menu_save_v1',payload),T('आइटम internal menu में सेव है।','Item saved to internal menu.'),{close:false,permission:'menu'});
 A.assertCurrent(scope);if(!result?.id)return false;
 quickCreateReview=null;
 const p=product(result.id),channel=service==='room-service'?'room':'pos';
 if(R.draft!==d||nav!==A._navigationSequence||modal!==A._modalSequence||proof!==JSON.stringify(d)||!mayQuickCreate()||!p?.available||!p.channels[channel]||p.channels.online||p.channels.qr||!simplePosItem(p)||p.variants[0].pricePaise!==price){if(modal===A._modalSequence)A.close();A.toast(T('आइटम सेव है। बिल में जोड़ने के लिए उसे Search से चुनें।','Item saved. Select it through search to add to the bill.'));return result;}
 if(roomBound(d)&&!boundRoom(d))throw roomUnavailable();
 R.filters.posSearch='';R.filters.category='all';
 return A.forms['r-item-save']({menuId:p.id,variant:p.variants[0].id,qty:String(qty)});
});
on('r-item-total',(_,el)=>{const f=el.closest('form'),fd=new FormData(f),p=product(fd.get('menuId'));if(!p)return;const variant=p.variants.find(v=>v.id===fd.get('variant')),extras=fd.getAll('addons'),amount=(variant?.pricePaise??p.pricePaise)+extras.reduce((n,id)=>n+(R.addons.find(a=>a.id===id)?.pricePaise||0),0),target=f.querySelector('#r-item-total');if(target)target.textContent=mp(amount*Number(fd.get('qty')||1));});
form('r-item-save',async v=>{
 if(!feature('atomic_pos'))return false;const p=product(v.menuId),qty=Number(v.qty),variant=p?.variants.find(x=>x.id===v.variant);if(!p?.available||!variant||!Number.isInteger(qty)||qty<1||qty>99)throw Error('सही साइज़ और मात्रा चुनें।');const choices=[...(variant.id==='base'?[]:[variant.id]),...arr(v.addons)];
 for(const g of p.optionGroups.filter(g=>g.is_available)){const n=choices.filter(id=>g.choices.some(c=>c.id===id)).length;if(n<g.min_select||n>g.max_select)throw Error(g.name+': '+g.min_select+'–'+g.max_select+' विकल्प चुनें।');}
 const scope=A.scope(),d=draft(),service=d.service,tableId=d.tableId,roomId=d.roomId,folioId=d.folioId,stayId=d.stayId,editLine=v.lineId?d.lines.find(x=>x.id===v.lineId):null;if(v.lineId&&!editLine)return false;const editProof=editLine?JSON.stringify(editLine):null,q=await A.rpc('bite_owner_pos_quote_v1',{p_restaurant_id:scope.restaurantId,p_property_id:scope.propertyId,p_lines:[{menu_item_id:p.id,quantity:qty,option_choice_ids:choices,note:v.note||''}],p_service:service});A.assertCurrent(scope);if(R.draft!==d||d.service!==service||d.tableId!==tableId||d.roomId!==roomId||d.folioId!==folioId||d.stayId!==stayId)return false;if(editLine&&(d.lines.find(x=>x.id===v.lineId)!==editLine||JSON.stringify(editLine)!==editProof))return false;const l=lineFromQuote(q.lines[0]);l.id=v.lineId||A.uid();const old=d.lines.findIndex(x=>x.id===v.lineId);if(old>=0)d.lines[old]=l;else{const same=d.lines.find(x=>x.menuId===l.menuId&&JSON.stringify([...x.optionChoiceIds].sort())===JSON.stringify([...l.optionChoiceIds].sort())&&x.note===l.note);if(same){if(same.qty+qty>99)throw Error('एक ही आइटम की मात्रा 99 से अधिक नहीं हो सकती।');same.qty+=qty;same.totalPaise=same.qty*same.unitPricePaise;}else d.lines.push(l);}closeSave();
});
on('r-qty',({id,delta})=>{const l=draft().lines.find(x=>x.id===id);if(!l)return;
 const step=Number(delta);
 if(!Number.isSafeInteger(l.qty)||l.qty<1||l.qty>99||![-1,1].includes(step))throw Error(T('सही मात्रा चुनें।','Invalid quantity change.'));
 const next=l.qty+step;if(next<1)return removeLine(id);if(next>99)throw Error(T('अधिकतम मात्रा 99 है।','Maximum quantity is 99.'));
 l.qty=next;l.totalPaise=l.qty*l.unitPricePaise;save();});
on('r-remove-line',({id})=>removeLine(id));
form('r-line-remove',v=>{const d=draft();if(!v.reason?.trim())throw Error('हटाने का कारण भरें।');const l=d.lines.find(x=>x.id===v.id);if(!l)return false;d.lines=d.lines.filter(x=>x.id!==v.id);(d.lineEvents||=[]).push({lineId:l.id,name:l.name,quantity:l.qty,reason:v.reason.trim(),event:'remove'});closeSave();});
on('r-discount',()=>{if(!A.can('perm:discount'))return A.unavailable('छूट की अनुमति चाहिए','Owner से discount permission लें।');const d=draft();A.modal({title:'छूट की जाँच',body:formHTML('r-discount',A.field('छूट (₹)','amount',decimal(d.discountPaise||0),{type:'number',min:0,max:subtotal(d)/100,step:.01,required:true})+A.field('कारण','reason',d.discountReason||'',{required:true,maxlength:200})+A.note('छूट अंतिम बिल के साथ server पर दर्ज होगी।'),'बिल में छूट रखें')});});
form('r-discount',v=>{if(!A.can('perm:discount'))throw Error('छूट की अनुमति बदल गई है।');const n=parseMoney(v.amount),d=draft();if(n<0||n>=subtotal(d)||!v.reason.trim())throw Error('छूट बिल से कम रखें और कारण भरें।');d.discountPaise=n;d.discountReason=v.reason.trim();closeSave();});
async function holdCurrent(name){if(!feature('draft_commands')||!requireOwner())return false;const d=draft();if(!d.lines.length)throw Error('खाली बिल Hold पर नहीं रखा जा सकता।');const payload={id:d.heldId||null,revision:d.revision??null,draft:{...copy(d),name:name||d.name||d.guest||'Held bill'}};const result=await commit('draft.save',()=>actualRPC('bite_owner_pos_draft_v1',payload,{p_action:'save'}),'Held बिल cloud पर सेव हुआ।');if(result){R.draft={...copy(payload.draft),heldId:result.id,id:result.id,revision:result.revision};R.dirty=false;}return result;}
on('r-hold',()=>A.modal({title:'बिल Hold पर रखें',body:formHTML('r-hold',A.field('बिल की पहचान','name',draft().name||draft().guest||'',{required:true,maxlength:100})+A.note('केवल cloud पर सफल सेव होने के बाद यह Held सूची में आएगा।'),'Hold सेव करें')}));
form('r-hold',async v=>{const r=await holdCurrent(v.name);if(r){R.draft=null;await A.go('held-bills');}return r||false;});
on('r-resume',({id})=>{const target=R.held.find(x=>x.id===id&&x.status==='held');if(!target)return false;if(R.draft?.heldId===id&&R.dirty){R.quote=null;A.close();return A.go('new-bill');}const open=()=>{R.draft=copy(target);R.dirty=false;R.quote=null;A.close();return A.go('new-bill');};if(R.draft?.lines.length&&R.draft.heldId!==id)A.confirm({title:'वर्तमान बिल सेव करें?',body:'वर्तमान बिल को Hold पर रखने के बाद चुना हुआ बिल खुलेगा।',label:'सेव करके खोलें',onConfirm:async()=>{if(!await holdCurrent())return false;return open();}});else return open();});
on('r-void-held',({id})=>{const b=R.held.find(x=>x.id===id&&x.status==='held');if(!b||!Number.isInteger(b.revision))return false;return A.modal({title:'Held बिल रद्द करें',body:formHTML('r-void-held',hidden('id',id)+hidden('revision',b.revision)+A.field('कारण','reason','',{required:true,maxlength:200})+A.note('यह अधूरा बिल है। इससे कोई बिक्री या refund नहीं बनेगा; कारण history में रहेगा।'),'Held बिल रद्द करें')});});
form('r-void-held',async v=>{if(!feature('draft_commands'))return false;const b=R.held.find(x=>x.id===v.id);if(!b||b.status!=='held'||!Number.isInteger(b.revision)||String(b.revision)!==String(v.revision))throw Error('Held bill फिर खोलें।');const r=await commit('draft.void',()=>actualRPC('bite_owner_pos_draft_v1',{id:b.id,revision:b.revision,reason:v.reason},{p_action:'void'}),'Held बिल रद्द दर्ज हुआ।');if(r&&R.draft?.heldId===b.id){R.draft=null;R.dirty=false;R.quote=null;}return r;});
on('r-split-items',()=>{const d=draft();A.modal({title:'आइटम के अनुसार बिल बाँटें',subtitle:'चुनी मात्रा दूसरे Held बिल में जाएगी। दोनों बिलों में आइटम रहना ज़रूरी है।',body:formHTML('r-split-items',A.field('नए बिल की पहचान','name',d.guest+' · अलग बिल',{required:true,maxlength:100})+d.lines.map(l=>A.field(l.name+' · वर्तमान '+l.qty,'qty_'+l.id,0,{type:'number',min:0,max:l.qty,step:1})).join('')+A.note('पहले source bill सुरक्षित होगा, फिर दोनों हिस्से एक transaction में बनेंगे। छूट के paise दोनों बिलों में सुरक्षित बँटेंगे।'),'चुनी मात्रा अलग करें')});});
form('r-split-items',async v=>{if(!feature('draft_commands'))return false;const d=draft(),quantities={};for(const l of d.lines){const q=Number(v['qty_'+l.id]||0);if(!Number.isInteger(q)||q<0||q>l.qty)throw Error('सही split मात्रा भरें।');quantities[l.id]=q;}if(!d.heldId||R.dirty){const saved=await holdCurrent(d.name);if(!saved)return false;}const current=draft();const r=await commit('draft.split',()=>actualRPC('bite_owner_pos_draft_v1',{id:current.heldId,revision:current.revision,name:v.name,quantities},{p_action:'split'}),'दोनों Held बिल सुरक्षित हैं।');if(r){R.draft=copy(R.held.find(x=>x.id===current.heldId));R.dirty=false;await A.go('held-bills');}return r;});
function quoteLines(d){const by=new Map();for(const l of d.lines){if(!l.menuId||!product(l.menuId))throw Error('इस पुराने bill की manual item को वर्तमान मेन्यू से दोबारा चुनें; पुरानी कीमत अपने आप नहीं बदलेगी।');const options=[...(l.optionChoiceIds||[])].sort(),note=(l.note||'').trim(),key=l.menuId+'|'+options.join(',')+'|'+note;const old=by.get(key);if(old)old.quantity+=l.qty;else by.set(key,{menu_item_id:l.menuId,quantity:l.qty,option_choice_ids:options,note});}for(const l of by.values())if(!Number.isInteger(l.quantity)||l.quantity<1||l.quantity>99)throw Error('मात्रा 1–99 पूर्ण अंक में रखें।');return [...by.values()];}
const priceLineKey=line=>JSON.stringify([line.menuId,[...(line.optionChoiceIds||[])].sort(),(line.note||'').trim()]);
async function openPayment(mode,acceptedPrices){
 if(!feature('atomic_pos')||R.quoting)return false;
 const d=draft();
 if(!d.lines.length)return false;
 if(roomBound(d)){const target=boundRoom(d);if(!target){R.quote=null;throw roomUnavailable();}d.guest=target.guestName||d.guest;}
 R.quoting=true;
 R.quote=null;
 try{
  const scope=A.scope(),lines=quoteLines(d),requested=JSON.stringify(lines);
  const reviewState=JSON.stringify(d),nav=A._navigationSequence;
  const unchanged=()=>d===R.draft&&nav===A._navigationSequence&&reviewState===JSON.stringify(d);
  const quote=await A.rpc('bite_owner_pos_quote_v1',{p_restaurant_id:scope.restaurantId,p_property_id:scope.propertyId,p_lines:lines,p_service:d.service});
  A.assertCurrent(scope);
  if(!unchanged()||requested!==JSON.stringify(quoteLines(d)))return false;
  const quoted=quote.lines.map(lineFromQuote);
  const prices=new Map(quoted.map(line=>[priceLineKey(line),line.unitPricePaise]));
  const changed=[];
  for(const line of d.lines){
   const price=prices.get(priceLineKey(line));
   if(!Number.isSafeInteger(price))throw Error(T('मेन्यू की कीमत फिर जाँचें।','Please check the menu price again.'));
   if(price!==line.unitPricePaise)changed.push({label:[line.name,line.variant,...(line.addons||[]).map(addon=>addon.name),line.note].filter(Boolean).join(' · '),previous:line.unitPricePaise,current:price});
  }
  const fingerprint=JSON.stringify([requested,quoted.map(line=>[priceLineKey(line),line.unitPricePaise])]);
  if(changed.length&&fingerprint!==acceptedPrices){
   const rows=changed.map(row=>'<li>'+e(row.label)+' · '+e(mp(row.previous))+' → '+e(mp(row.current))+'</li>').join('');
   A.confirm({title:T('मेन्यू की कीमत बदली है','Menu price changed'),body:'<ul>'+rows+'</ul>',label:T('नई कीमत मंज़ूर करें','Accept new price'),
    onConfirm:()=>A.current(scope)&&unchanged()&&openPayment(mode,fingerprint)});
   return false;
  }
  if(R.features.taxable_pos===true&&!quote.gst)throw Error(T('GST quote उपलब्ध नहीं है। बिल जारी नहीं होगा।','The reviewed GST quote is missing; issuance is blocked.'));
  R.quote=quote;d.lines=quoted;const s=sums(d);if(s.total<=0)throw Error('बिल में सकारात्मक राशि रखें।');R.paymentMode=d.service==='room-service'?'room':mode||'cash';const choices=paymentMethods.filter(x=>d.service==='room-service'?x.value==='room':x.value!=='room'||A.can('cap:charge_to_room'));
 A.modal({title:'बिल की अंतिम जाँच',subtitle:'मेन्यू की कीमत server से जाँची गई है। केवल मिले हुए भुगतान का रिकॉर्ड दर्ज करें।',wide:true,body:`<form data-form="r-issue" class="stack"><div class="r-payment-layout"><div class="r-payment-recap"><div class="row spread"><h3>${e(d.guest)}</h3>${A.badge(serviceName(d.service),'gray')}</div>${d.lines.map(l=>`<div class="r-line"><div class="row spread"><span>${l.qty} × ${e(l.name)}</span><strong>${mp(l.unitPricePaise*l.qty)}</strong></div><div class="r-line-meta">${e(l.variant)}${l.addons.length?' · '+e(l.addons.map(a=>a.name).join(', ')):''}</div></div>`).join('')}<div class="r-bill-total"><span>छूट</span><strong>− ${mp(s.discount)}</strong></div>${s.rate?`<div class="r-bill-total"><span>${T('कर-योग्य राशि','Taxable amount')}</span><strong>${mp(s.net)}</strong></div><div class="r-bill-total"><span>CGST ${s.rate/2}%</span><strong>${mp(s.cgst)}</strong></div><div class="r-bill-total"><span>SGST ${s.rate/2}%</span><strong>${mp(s.sgst)}</strong></div><p class="small muted">GSTIN ${e(R.quote.gst.gstin)} · ${T('मेन्यू मूल्य GST से पहले हैं','Menu prices exclude GST')}</p>`:''}<div class="r-bill-total final"><span>देय राशि</span><strong>${mp(s.total)}</strong></div><p class="small muted">${s.rate?T('GST दर और कुल राशि server पर दोबारा मिलाई जाएगी।','The server rechecks the reviewed GST and exact total.'):T('इस quote में अलग GST नहीं जोड़ा गया है।','No separate GST is included in this quote.')}</p></div><div class="stack">${A.field('कैसे दर्ज करें','method',R.paymentMode,{type:'select',options:choices,change:'r-payment-mode'})}<div id="r-tender-fields">${tenderFields(R.paymentMode)}</div>${checked('बिल, ग्राहक और वास्तव में मिली रकम जाँच ली है। कमरे या उधार में भेजी रकम अभी प्राप्त नहीं है।','confirmed','yes',false)}</div></div><div class="form-actions">${A.btn('बिल बदलें','r-close',{},'secondary')}<button type="submit" class="btn primary">जाँचकर बिल जारी करें</button></div></form>`});return true;
 }finally{R.quoting=false;}
}

on('r-gst-settings',()=>{
 if(!requireOwner()||!R.features.gst_configuration)return false;
 const c=R.features.gst_configuration,t=c.tax_profile||{};
 A.modal({title:T('GST बिलिंग की समीक्षा','Review GST billing'),body:`<form data-form="r-gst-settings" class="stack">
 ${A.note(T('केवल वास्तविक पंजीकरण और पुष्टि की हुई दर भरें। नई रसीद में GST अलग जोड़ा जाएगा। पुराने bills नहीं बदलेंगे।','Enter actual registration and a confirmed rate. GST is added to new bills; issued bills stay unchanged.'))}
 ${A.field('GSTIN','gstin',t.gstin||'',{required:true})}
 ${A.field(T('पुष्टि की हुई कुल GST दर','Reviewed total GST rate'),'rate',String(t.food_rate||''),{type:'select',required:true,options:[{value:'',label:T('दर चुनें','Select confirmed rate')},{value:'5',label:'5%'},{value:'18',label:'18%'}]})}
 ${A.field('Invoice prefix','prefix',c.prefix||'',{required:true})}
 ${A.field(T('अगला invoice number','Next invoice number'),'next_number',c.next_number??'',{type:'number',required:true,min:Number(c.last_number||0)+1,max:999999,step:1})}
 ${checked(T('मेन्यू मूल्य GST से पहले हैं; केवल intra-state supply, registration, rate और series की समीक्षा की है।','Menu prices exclude GST; intra-state supply, registration, rate and series reviewed.'),'reviewed','yes',false)}
 <button class="btn primary" type="submit">${T('समीक्षा करके सेव करें','Save reviewed settings')}</button></form>`});
 return true;
});
form('r-gst-settings',async v=>{
 if(!requireOwner()||!R.features.gst_configuration||v.reviewed!=='yes')throw Error(T('Owner की स्पष्ट पुष्टि चाहिए।','Explicit Owner review required.'));
 const c=R.features.gst_configuration,t=c.tax_profile||{},gstin=String(v.gstin||'').trim().toUpperCase(),rate=Number(v.rate),prefix=String(v.prefix||'').trim().toUpperCase(),next=Number(v.next_number);
 if(!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)||![5,18].includes(rate)||!/^[A-Z0-9]{1,3}$/.test(prefix)||!Number.isInteger(next)||next<=Number(c.last_number||0)||next>999999)throw Error(T('GSTIN, पुष्टि की दर और सही invoice series भरें।','Enter valid GSTIN, reviewed rate and invoice series.'));
 const p={tax_profile:{...t,gstin,reviewed:true,room_rate:t.room_rate??0,food_rate:rate,incidental_rate:t.incidental_rate??0,food_price_basis:'exclusive',food_supply_mode:'intra_state'},prefix,next_number:next,primary_account:t.primary_account||''},scope=A.scope();
 return commit('gst.settings',()=>request('gst.settings',p,id=>A.rpc('bite_property_command',{p_property:scope.propertyId,p_action:'billing_settings',p_payload:p,p_request:id})),T('GST settings सुरक्षित हैं।','Reviewed GST settings saved.'));
});
on('r-payment',()=>openPayment(draft().service==='room-service'?'room':'cash'));
on('r-payment-mode',(_,el)=>{R.paymentMode=el.value;const target=el.closest('form').querySelector('#r-tender-fields');target.innerHTML=tenderFields(el.value);});
on('r-tender-total',(_,el)=>{const f=el.closest('form'),v=Object.fromEntries(new FormData(f)),s=sums(draft()),target=f.querySelector('#r-tender-progress');if(!target)return;try{if(v.method==='cash'){const got=parseMoney(v.received||'0');target.textContent=got>=s.total?'वापस देने हैं: '+mp(got-s.total):'नकद कम हैं: '+mp(s.total-got);}else{const paid=['cash','upi','card'].reduce((n,k)=>n+parseMoney(v[k]||'0'),0);target.textContent='कुल दर्ज: '+mp(paid)+' · बाकी: '+mp(s.total-paid);}}catch{target.textContent='राशि दो decimal तक भरें।';}});
form('r-issue',async v=>{
 if(!feature('atomic_pos'))return false;
 if(R.features.staged_owner_only&&A.hasPendingRequest?.('restaurant.bite_owner_room_issue_v1')&&v.method!=='room')throw Error(T('पहले पिछली room charge request की पुष्टि करें; नया bill न बनाएँ।','Resolve the previous room charge before issuing a new bill.'));
 if(R.features.staged_owner_only&&A.hasPendingRequest?.('restaurant.bite_owner_pos_issue_v1')&&v.method==='room')throw Error(T('पहले पिछली POS receipt की पुष्टि करें।','Resolve the previous POS receipt before charging a room.'));
 if(v.confirmed!=='yes')throw Error('अंतिम जाँच की पुष्टि करें।');const d=draft(),s=sums(d),scope=A.scope();if(!R.quote)throw Error('अंतिम bill review फिर खोलें।');if(!allowedServices().includes(d.service))throw Error('इस सेवा की अनुमति बदल गई है।');
 if(d.service==='room-service'&&v.method!=='room')throw Error(T('Room service बिल को कमरे के खाते में ही दर्ज करें।','Record this room service bill against its room account.'));
 let tenders=[],customer=null,change=0;const add=(method,amount)=>{
 if(!Number.isSafeInteger(amount)||amount<0)throw Error(T('भुगतान राशि नकारात्मक या गलत नहीं हो सकती।','Payment amount cannot be negative or invalid.'));
 if(amount>0)tenders.push({method:methodDB(method),amount:decimal(amount),date:today(),reference:method==='cash'?null:String(v.reference||'').trim()});};
 if(v.method==='cash'){const got=parseMoney(v.received);if(got<s.total)throw Error('नकद बिल से कम है।');add('cash',s.total);change=got-s.total;}
 else if(['upi','card'].includes(v.method)){if(!v.reference?.trim())throw Error('वास्तविक payment reference भरें।');add(v.method,s.total);}
 else if(v.method==='split'){for(const method of ['cash','upi','card'])add(method,parseMoney(v[method]||'0'));const paid=tenders.reduce((n,p)=>n+parseMoney(p.amount),0);if(paid>s.total)throw Error('भुगतान bill से अधिक है।');if(paid<s.total)customer=R.customers.find(c=>c.id===v.customerId);if(paid<s.total&&!customer)throw Error('बाकी राशि के लिए सक्रिय ग्राहक चुनें।');if(tenders.some(p=>p.method!=='Cash')&&!v.reference?.trim())throw Error('वास्तविक payment reference भरें।');}
 else if(v.method==='credit'){customer=R.customers.find(c=>c.id===v.customerId);if(!customer)throw Error('उधार के लिए सक्रिय ग्राहक चुनें।');}
 else if(v.method!=='room')throw Error('भुगतान का सही तरीका चुनें।');
 const base={lines:quoteLines(d),quote_token:R.quote.quote_token,discount_amount:decimal(s.discount),discount_reason:d.discountReason||'',service:d.service,draft_id:d.heldId||null,draft_revision:d.revision??null,line_events:d.lineEvents||[],...(gstReview(d)?{gst_review:gstReview(d)}:{})};
 let outcome;
 if(v.method==='room'){if(!A.can('cap:charge_to_room')||!A.can('perm:room_charge'))throw Error('कमरे में पोस्ट करने की अनुमति नहीं है।');const room=roomBound(d)?boundRoom(d):roomOptions().find(r=>r.id===v.roomId);if(!room?.folioId||roomBound(d)&&v.roomId!==room.id)throw roomUnavailable();outcome=await commit('room.issue',()=>actualRPC('bite_owner_room_issue_v1',{...base,folio_id:room.folioId,note:d.note||''}),'भोजन मूल कमरे के खाते में एक बार जुड़ गया।');}
 else {if(tenders.length&&!A.can('perm:payment_entry'))throw Error('भुगतान दर्ज करने की अनुमति नहीं है।');const payload={...base,order_code:d.orderCode||(d.orderCode='POS-'+today().replaceAll('-','')+'-'+A.uid().slice(0,8).toUpperCase()),guest:d.guest,guest_count:d.service==='dine-in'?(d.guestCount||1):null,table_id:d.service==='dine-in'?(d.tableId||null):null,tenders,customer_id:customer?.id||null};outcome=await commit('pos.issue',()=>actualRPC('bite_owner_pos_issue_v1',payload),'बिल और भुगतान server पर दर्ज हैं।');}
 A.assertCurrent(scope);if(!outcome)return false;R.lastIssued={id:outcome.order_id,changePaise:change,stock:outcome.stock};R.draft=null;R.dirty=false;R.quote=null;A.invalidate('hotel','operations','shell');await A.go('bill-detail',{id:outcome.order_id});return outcome;
});
function currentReceipt(id){const scope=A.scope();if(!scope.restaurantId||!R.loaded||R.scopeKey!==scope.key)throw Error(T('सर्वर से bill फिर पढ़ें।','Reload the receipt for the current property.'));A.assertCurrent(scope);const b=R.bills.find(x=>x.id===id);if(!b)throw Error(T('बिल उपलब्ध नहीं है।','Receipt unavailable.'));return b;}
on('r-print',({id})=>{const b=currentReceipt(id);A.print('BITE receipt '+(b.code||b.id),receiptHTML(b));});
on('r-download-receipt',({id})=>{const b=currentReceipt(id);A.download('bite-'+(b.code||b.id)+'.html','<!doctype html><html lang="hi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BITE receipt</title><style>body{font-family:system-ui,sans-serif;max-width:520px;margin:30px auto;padding:20px;color:#172c2a}.r-receipt-line,.r-bill-total,.r-receipt-meta{display:flex;justify-content:space-between;gap:20px;padding:10px 0;border-bottom:1px solid #ddd}.small{font-size:12px}.muted{color:#65766c}.final{font-size:20px;font-weight:bold}</style>'+receiptHTML(b)+'</html>','text/html;charset=utf-8');});
form('r-bill-range',async v=>{if(!v.from||!v.to||v.to<v.from)throw Error('सही तारीख सीमा चुनें।');R.filters.billFrom=v.from;R.filters.billTo=v.to;return A.reload('restaurant');});
on('r-export-bills',()=>A.download('bite-pos-bills.csv',A.csv([['Bill','Date','Guest','Service','Original amount','Discount','GST recorded','Bill total','Collected on original bill','Due at issue','Refund recorded','Status','GST receipt number'],...historyRows().map(b=>[b.code||b.id,b.day,b.guest,b.service,b.subtotalPaise/100,b.discountPaise/100,b.taxPaise===null?'Unknown / not separately recorded':b.taxPaise/100,b.totalPaise/100,paymentParts(b)/100,b.dueKnown?b.duePaise/100:'Unknown',b.refundPaise/100,b.status,b.gstSnapshot?.invoice_number||''])])));
const canCorrectArchive=x=>!!x&&isOwner()&&Number.isInteger(x.revision)&&!x.imported;
on('r-archive-view',({id})=>{const b=R.archive.find(x=>x.id===id);if(!b)return;A.modal({title:'पुराना काउंटर रिकॉर्ड',body:`<div class="r-payment-recap"><h3>${e(b.guest)}</h3><p>${A.date(b.day)}</p><strong class="amount">${mp(b.amountPaise)}</strong><p class="muted">${e(b.source)}</p></div>${A.note('यह ऐतिहासिक entry है। इसे नई POS बिक्री या नई payment receipt के रूप में नहीं जोड़ा गया है।')}${canCorrectArchive(b)?'<div class="actions">'+A.btn('बदलें / Edit','r-archive-correct',{id,action:'edit'},'secondary')+A.btn('हटाएँ / Void','r-archive-correct',{id,action:'void'},'danger','trash')+'</div>':''}`});});
on('r-archive-correct',({id,action})=>{const x=R.archive.find(y=>y.id===id);if(!canCorrectArchive(x)||!['edit','void'].includes(action))throw Error('Current owner reference correction unavailable');A.modal({title:action==='edit'?'पुराना POS रिकॉर्ड बदलें':'गलत पुराना POS रिकॉर्ड हटाएँ',body:formHTML('r-archive-correct-save',hidden('id',id)+hidden('action',action)+hidden('revision',x.revision)+A.note('Only the reference snapshot changes. Original details and reason remain in private audit; no live sale, stock or payment is changed.')+(action==='edit'?A.field('Customer name','name',x.guest,{required:true,maxlength:120})+A.field('Phone','phone',x.phone,{maxlength:24})+A.field('Reference note','note',x.note,{type:'textarea',maxlength:500}):A.note('The mistaken reference leaves the active register and reports; its original request cannot be replayed.'))+A.field('Correction reason','reason','',{type:'textarea',required:true,minlength:3,maxlength:500})+checked('Confirm reference correction','confirmed','yes'),action==='edit'?'सहेजें':'हटाएँ')});});
form('r-archive-correct-save',async v=>{const x=R.archive.find(y=>y.id===v.id);if(!canCorrectArchive(x)||!['edit','void'].includes(v.action)||String(v.revision)!==String(x.revision)||v.confirmed!=='yes'||String(v.reason||'').trim().length<3)throw Error('Review the current reference and confirm a reason');const scope=A.scope(),payload={p_kind:'pos',p_scope:scope.restaurantId,p_id:x.id,p_action:v.action,p_expected_revision:x.revision,p_reason:v.reason,p_changes:v.action==='edit'?{customer_name:v.name,customer_phone:v.phone||'',notes:v.note||''}:{},p_confirm:true};return commit('historical-correction',()=>request('historical-correction:'+x.id,payload,async id=>{const result=await A.rpc('bite_historical_reference_correction',{...payload,p_request:id});if(result?.id!==x.id||result.action!==v.action||result.reference_only!==true||result.payment_changed!==false)throw Error('Reference correction not confirmed');return result;}),'Reference correction recorded; original retained.',{invalidate:['restaurant','hotel','operations','shell']});});
form('r-report-range',async v=>{if(!v.from||!v.to||v.to<v.from)throw Error('सही तारीख सीमा चुनें।');R.filters.reportFrom=v.from;R.filters.reportTo=v.to;return A.reload('restaurant');});
on('r-report-export',()=>{const d=reportData();A.download('bite-restaurant-report-'+d.from+'-'+d.to+'.csv',A.csv([['Date','Source','Record ID','Kind','Amount INR','Method'],...d.rows.map(r=>[r.day,r.source,r.sourceId,r.kind,Number.isSafeInteger(r.amountPaise)?r.amountPaise/100:'',r.method||'']),...d.unknownSales.map(r=>[r.day,r.source,r.id,'sale-unknown','',''])]));});
on('r-menu-category',({value})=>{R.filters.menuCategory=value;A.refresh();});
on('r-menu-availability',async({id})=>{const p=product(id);if(!p)return false;const scope=A.scope(),desired=!p.available;return commit('menu.availability',async()=>{if(!A.can('menu'))throw Error('मेन्यू बदलने की अनुमति नहीं है।');let q=A.ctx.sb.from('menu_items').update({is_available:desired,updated_at:new Date().toISOString()}).eq('restaurant_id',scope.restaurantId).eq('id',id).eq('is_available',p.available);if(R.features.version)q=q.eq('owner_revision',p.revision);const response=await q.select('id,is_available');A.assertCurrent(scope);if(response.error)throw response.error;if(response.data?.length!==1)throw Error('व्यंजन कहीं और बदला है। Refresh करके फिर जाँचें।');return response.data[0];},'उपलब्धता server पर बदल गई।',{close:false});});
on('r-variant-add',()=>document.getElementById('r-variant-rows')?.insertAdjacentHTML('beforeend',variantRow({id:A.uid(),name:'',pricePaise:0})));
on('r-variant-remove',(_,el)=>{const row=el.closest('[data-variant-row]'),wrap=document.getElementById('r-variant-rows');if(!row)return;if(wrap.children.length<=1)throw Error('कम से कम एक serving रखें।');row.remove();});
async function checkPhoto(file){const types={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};if(!file||!types[file.type]||file.size<16||file.size>5242880)throw Error('JPEG, PNG या WebP की अधिकतम 5 MB तस्वीर चुनें।');const b=new Uint8Array(await file.slice(0,16).arrayBuffer());const good=file.type==='image/jpeg'?b[0]===255&&b[1]===216&&b[2]===255:file.type==='image/png'?[137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x):String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP';if(!good)throw Error('File content तस्वीर के format से मेल नहीं खाता।');const bitmap=await root.createImageBitmap(file);try{if(!bitmap.width||!bitmap.height||bitmap.width>10000||bitmap.height>10000||bitmap.width*bitmap.height>50000000)throw Error('तस्वीर के dimensions बहुत बड़े हैं।');}finally{bitmap.close();}return types[file.type];}
on('r-photo-file',async(_,el)=>{const file=el.files?.[0];if(!file||A.view!=='menu-item')return false;const editor=getEditor(),scope=A.scope(),nav=A._navigationSequence,selection=++photoSelection;const current=()=>selection===photoSelection&&menuEditor===editor&&A.view==='menu-item'&&(A.p.id||'new')===editor.sourceId&&nav===A._navigationSequence&&A.current(scope)&&A.can('menu');try{await checkPhoto(file);}catch(error){if(!current())return false;throw error;}if(!current())return false;if(R.photoURL)URL.revokeObjectURL(R.photoURL);R.photoFile=file;R.photoRemove=false;R.photoURL=URL.createObjectURL(file);editor.data.photo=R.photoURL;const target=document.getElementById('r-photo-preview');if(target)target.innerHTML=`<img class="r-photo" src="${e(R.photoURL)}" alt="चुनी तस्वीर का स्थानीय preview"><p class="small muted">तस्वीर अभी publish नहीं हुई है। सेव पर अधिकार की पुष्टि चाहिए।</p>`;});
on('r-photo-remove',()=>{if(A.view!=='menu-item')return false;const editor=getEditor();resetMenuPhoto();R.photoRemove=true;editor.data.photo='';const target=document.getElementById('r-photo-preview');if(target)target.innerHTML=art(editor.data);});
async function publishPhoto(id,file,remove){
 if(!requireOwner())return false;const scope=A.scope();return commit('menu.photo',async()=>{const user=await A.ctx.sb.auth.getUser();A.assertCurrent(scope);if(user.error||user.data?.user?.id!==scope.userId)throw Error('Owner login फिर जाँचें।');const membership=await A.ctx.sb.from('restaurant_members').select('role').eq('restaurant_id',scope.restaurantId).eq('user_id',scope.userId).eq('role','owner');A.assertCurrent(scope);if(membership.error||!membership.data?.length)throw Error('इस restaurant का Owner ही तस्वीर publish कर सकता है।');const current=await A.ctx.sb.from('menu_items').select('id,image_url,owner_revision').eq('restaurant_id',scope.restaurantId).eq('id',id).single();A.assertCurrent(scope);if(current.error)throw current.error;let url=null,path='';
 if(!remove){const ext=await checkPhoto(file);A.assertCurrent(scope);path=scope.restaurantId+'/menu/'+id+'/'+A.uid()+'.'+ext;const storage=A.ctx.sb.storage.from('bite-menu'),uploaded=await storage.upload(path,file,{contentType:file.type,upsert:false,cacheControl:'3600'});A.assertCurrent(scope);if(uploaded.error)throw uploaded.error;url=storage.getPublicUrl(path)?.data?.publicUrl;if(!url?.startsWith('https://'))throw Error('Public photo URL नहीं मिली।');}
 let attempted=false;try{A.assertCurrent(scope);attempted=true;const response=await A.ctx.sb.from('menu_items').update({image_url:url,updated_at:new Date().toISOString()}).eq('restaurant_id',scope.restaurantId).eq('id',id).eq('owner_revision',current.data.owner_revision).select('id,image_url');A.assertCurrent(scope);if(response.error)throw response.error;if(response.data?.length!==1)throw Error('तस्वीर का record कहीं और बदला है।');return {id,image_url:url};}
 catch(error){if(attempted&&A.current(scope)){try{const check=await A.ctx.sb.from('menu_items').select('image_url').eq('restaurant_id',scope.restaurantId).eq('id',id).single();A.assertCurrent(scope);if(!check.error&&check.data?.image_url===url)return{id,image_url:url};}catch{}}R.photoPending={id,url,path};throw Error('व्यंजन सेव है; तस्वीर publish होने की पुष्टि नहीं मिली। तस्वीर सुरक्षित रखी गई है। इस dish को Refresh करके जाँचें।');}
 },remove?'तस्वीर का लिंक हटा दिया गया।':'तस्वीर सार्वजनिक मेन्यू पर publish हो गई।',{close:false});
}
form('r-menu-save',async v=>{
 if(!feature('menu_channels'))return false;const ed=getEditor(),p=ed.data,variantIds=arr(v.variantIds),variants=variantIds.map(id=>({id:id==='base'?null:id,name:String(v['vn_'+id]||'').trim(),price:decimal(parseMoney(v['vp_'+id]))}));if(!variants.length||variants.some(x=>!x.name))throw Error('हर serving का नाम और कीमत भरें।');if(R.photoFile&&v.photoRights!=='yes')throw Error('तस्वीर को सार्वजनिक publish करने के अधिकार की पुष्टि करें।');
 const photo=R.photoFile,remove=R.photoRemove,category=String(v.category||'').trim(),payload={id:ed.sourceId==='new'?null:p.id,revision:p.revision??null,name:String(v.name||'').trim(),code:String(v.code||'').trim(),category_id:(R.raw.categories||[]).find(c=>c.name===category)?.id||null,category_name:category,description:v.description||'',dietary_type:v.dietary||p.dietary||'veg',available:v.available==='yes',favourite:v.favourite==='yes',channels:Object.fromEntries(channels.map(([id])=>[id,v['channel_'+id]==='yes'])),variants,variant_revision:p.variantRevision??null,addon_ids:arr(v.addonIds)};
 const result=await commit('menu.save',()=>actualRPC('bite_owner_menu_save_v1',payload),'व्यंजन, servings और channels server पर सेव हैं।',{close:false});if(!result)return false;R.photoFile=null;R.photoRemove=false;menuEditor=null;A.p.id=result.id;if(photo||remove){const published=await publishPhoto(result.id,photo,remove);if(!published){await A.go('menu-item',{id:result.id});return false;}}await A.go('menu-item',{id:result.id});return result;
});
on('r-addon-edit',({id})=>{const a=R.addons.find(x=>x.id===id)||{id:'',name:'',pricePaise:0,available:true};A.modal({title:a.id?'अतिरिक्त विकल्प बदलें':'अतिरिक्त विकल्प बनाएँ',body:formHTML('r-addon-save',hidden('id',a.id)+A.field('नाम','name',a.name,{required:true,maxlength:80})+A.field('अतिरिक्त कीमत (₹)','price',decimal(a.pricePaise),{type:'number',min:0,max:10000,step:.01,required:true})+checked('अभी उपलब्ध है','available','yes',a.available)+A.note('यह साझा विकल्प है; इससे जुड़े व्यंजनों की अगली quote पर बदलाव लागू होगा। पुरानी रसीद नहीं बदलेगी।'),'विकल्प सेव करें')});});
form('r-addon-save',v=>{if(!feature('menu_channels'))return false;const old=R.addons.find(x=>x.id===v.id),payload={id:old?.id||null,revision:old?.revision??null,name:v.name,price:decimal(parseMoney(v.price)),available:v.available==='yes'};return commit('addon.save',()=>actualRPC('bite_owner_addon_save_v1',payload),'अतिरिक्त विकल्प सेव हुआ।');});
on('r-addon-toggle',({id})=>{if(!feature('menu_channels'))return false;const a=R.addons.find(x=>x.id===id);if(!a)return;return commit('addon.toggle',()=>actualRPC('bite_owner_addon_save_v1',{id,revision:a.revision,name:a.name,price:decimal(a.pricePaise),available:!a.available}),'विकल्प की उपलब्धता बदल गई।',{close:false});});
on('r-table-open',({id})=>{const t=R.tables.find(x=>x.id===id);if(!t)return;const held=tableHeld(id),active=R.bills.filter(b=>b.tableId===id&&!['Completed','Rejected','Cancelled'].includes(b.orderStatus));A.modal({title:t.name,body:`<div class="detail-grid"><div class="detail-item"><span>सीटें</span><strong>${t.seats}</strong></div><div class="detail-item"><span>जगह</span><strong>${e(t.area)}</strong></div></div>${held.map(b=>`<div class="record"><div class="record-main"><strong>${e(b.name)}</strong><div class="record-meta">Held · ${mp(sums(b).total)}</div></div>${A.btn('खोलें','r-resume',{id:b.id},'secondary')}</div>`).join('')}${active.map(b=>`<div class="record"><div class="record-main"><strong>${e(b.code||b.id)}</strong><div class="record-meta">${e(b.orderStatus)} · ${mp(b.totalPaise)}</div></div>${A.nav('जारी bill देखें','bill-detail',{id:b.id},'secondary')}</div>`).join('')}<div class="form-actions">${!active.length?A.btn('इस टेबल पर बिल','r-table-start',{id},'primary'):''}${held.length?A.btn('Held bill दूसरी टेबल','r-table-move',{id},'secondary'):''}${A.btn(t.reserved?'रोक हटाएँ':'टेबल रोककर रखें','r-table-reserve',{id},'secondary')}${A.btn('टेबल बदलें','r-table-edit',{id},'ghost')}</div>`});});
on('r-table-start',({id})=>{A.close();return A.startPOS({tableId:id,channel:'dine-in'});});
function tablePayload(t,extra={}){return{id:t.id||null,revision:t.revision??null,name:t.name,area:t.area||'',seats:Number(t.seats),reserved:!!t.reserved,...extra};}
on('r-table-reserve',({id})=>{if(!feature('draft_commands'))return false;const t=R.tables.find(x=>x.id===id);if(!t)return;return commit('table.reserve',()=>actualRPC('bite_owner_table_v1',tablePayload(t,{reserved:!t.reserved})),'टेबल की रोक server पर बदल गई।');});
on('r-table-edit',({id})=>{const t=R.tables.find(x=>x.id===id)||{id:'',name:'',seats:4,area:''};A.modal({title:t.id?'टेबल बदलें':'नई टेबल',body:formHTML('r-table-save',hidden('id',t.id)+A.field('टेबल का नाम','name',t.name,{required:true,maxlength:80})+A.field('सीटें','seats',t.seats,{type:'number',min:1,max:50,step:1,required:true})+A.field('जगह','area',t.area,{maxlength:80}),'टेबल सेव करें')});});
form('r-table-save',v=>{if(!feature('draft_commands'))return false;const t=R.tables.find(x=>x.id===v.id)||{},payload=tablePayload({...t,id:v.id,name:v.name.trim(),seats:Number(v.seats),area:v.area.trim()});return commit('table.save',()=>actualRPC('bite_owner_table_v1',payload),'टेबल server पर सेव है।');});
on('r-table-move',({id})=>{const source=tableHeld(id);if(!source.length)throw Error('इस टेबल पर Held bill नहीं है।');A.modal({title:'टेबल बदलें या Held बिल जोड़ें',body:formHTML('r-table-move',A.field('मूल bill','billId',source[0].id,{type:'select',options:source.map(b=>({value:b.id,label:b.name+' · '+mp(sums(b).total)}))})+A.field('नई टेबल','tableId','',{type:'select',required:true,options:[{value:'',label:'टेबल चुनें'},...R.tables.filter(t=>t.id!==id).map(t=>({value:t.id,label:t.name}))]})+A.field('जोड़ना हो तो destination bill','mergeId','',{type:'select',options:[{value:'',label:'अलग bill रखें'},...R.held.filter(b=>b.status==='held'&&b.tableId&&b.tableId!==id).map(b=>({value:b.id,label:tableName(b.tableId)+' · '+b.name}))]})+A.note('जारी रसीदें नहीं बदलेंगी। Source और destination के Held items तथा छूट एक transaction में बदलेंगे।'),'जाँचकर स्थान बदलें')});});
form('r-table-move',async v=>{if(!feature('draft_commands'))return false;const b=R.held.find(x=>x.id===v.billId),target=R.held.find(x=>x.id===v.mergeId);if(!b||b.status!=='held'||b.service!=='dine-in'||!b.tableId)throw Error('Source bill फिर चुनें।');if(!v.tableId||v.tableId===b.tableId||!R.tables.some(t=>t.id===v.tableId))throw Error('Choose a different available destination table.');if(v.mergeId&&(!target||target.id===b.id||target.status!=='held'||target.service!=='dine-in'||target.tableId!==v.tableId))throw Error('Selected merge bill changed or is unavailable. Review the destination again.');if(R.dirty&&R.draft?.heldId&&(R.draft.heldId===b.id||R.draft.heldId===target?.id))throw Error('Save the edited Held bill before moving or merging it.');const result=await commit('draft.move',()=>actualRPC('bite_owner_pos_draft_v1',{id:b.id,revision:b.revision,table_id:v.tableId,merge_id:target?.id||null,merge_revision:target?.revision??null},{p_action:'move'}),'Held bill की table सुरक्षित बदली गई।');if(result){if(R.draft?.heldId===b.id){R.draft=null;R.dirty=false;R.quote=null;}else if(target&&R.draft?.heldId===target.id)R.quote=null;}return result;});
on('r-refund',({id,type='pos'})=>{const b=refundTarget(id,type);if(!b)return;if(type==='online'){const jobs=R.refunds.filter(r=>r.type==='online'&&r.billId===id);return A.modal({title:'ऑनलाइन रिफंड की वास्तविक स्थिति',body:jobs.map(r=>`<div class="record"><div class="record-main"><strong>${mp(r.amountPaise)} · ${e(r.status)}</strong><div class="record-meta">${e(r.reason)}</div>${onlineRefundEvidence(r)}</div>`).join('')+A.note('ऑनलाइन पैसा वापस भेजना trusted provider workflow का काम है। रद्द किए गए paid order के refund job की स्थिति यहाँ दिखेगी। Owner इस स्क्रीन से उसे सफल नहीं चिह्नित कर सकता।')+A.nav('ऑर्डर खोलें','order-detail',{id},'secondary')});}const remaining=Math.max(0,paymentParts(b)-b.refundPaise);if(!remaining)return A.unavailable('वापस करने योग्य भुगतान नहीं','इस bill पर प्राप्त रकम के बाद उपलब्ध refund शून्य है। उधार या room balance को cash refund न मानें।');A.modal({title:'रिफंड अनुरोध की जाँच',body:formHTML('r-refund-request',hidden('id',id)+hidden('type','pos')+A.field('वापस करने की राशि (₹)','amount',decimal(remaining),{type:'number',min:.01,max:remaining/100,step:.01,required:true})+A.field('कारण','reason','',{type:'textarea',rows:3,maxlength:250,required:true})+A.note('अभी केवल review request बनेगी। पैसा लौटाने और उसका प्रमाण दर्ज करने की पुष्टि Owner अलग से करेगा।'),'अनुरोध सेव करें')});});
form('r-refund-request',v=>{if(!feature('refund_review'))return false;if(v.type!=='pos')throw Error('Online refund का provider workflow अलग है।');return commit('refund.request',()=>actualRPC('bite_owner_refund_v1',{order_id:v.id,amount:decimal(parseMoney(v.amount)),reason:v.reason},{p_action:'request'}),'रिफंड review request सेव है।');});
on('r-refund-review',({id})=>{const r=R.refunds.find(x=>x.id===id);if(!r)return;if(r.type==='online')return A.actions['r-refund']({id:r.billId,type:'online'});if(!requireOwner())return;const b=R.bills.find(x=>x.id===r.billId);A.modal({title:'रिफंड लौटाने के बाद रिकॉर्ड करें',body:formHTML('r-refund-approve',hidden('id',id)+`<div class="r-payment-recap"><h3>${mp(r.amountPaise)}</h3><p>${e(r.reason)}</p></div>`+A.field('निर्णय','decision','approve',{type:'select',options:[{value:'approve',label:'पैसा लौटाकर उसका रिकॉर्ड'}, {value:'reject',label:'अनुरोध अस्वीकार'}]})+A.field('वास्तविक तरीका','method','cash',{type:'select',options:[{value:'cash',label:'Cash'},{value:'upi',label:'UPI'},{value:'card',label:'Card'},{value:'bank',label:'Bank transfer'}]})+A.field('पैसा लौटाने की तारीख','date',today(),{type:'date',max:today(),required:true})+A.field('Return reference','reference','',{maxlength:150})+A.field('निर्णय का नोट','note','',{type:'textarea',maxlength:250})+(!['Completed','Rejected','Cancelled'].includes(b?.orderStatus)?checked('इस जारी POS bill को बंद करके return रिकॉर्ड करें।','closeBill','yes'):'')+checked('यह रकम वास्तव में ग्राहक को लौटा दी गई है। यह बटन कोई bank / UPI transfer नहीं करेगा।','confirm','yes')+A.note('कुल returned amount, cancelled sale और बंद cashbook तारीख की जाँच server दोबारा करेगा।'),'निर्णय दर्ज करें')});});
form('r-refund-approve',v=>{if(!feature('refund_review')||!requireOwner())return false;const reject=v.decision==='reject';if(!reject&&v.confirm!=='yes')throw Error('वास्तव में पैसा लौटाने की पुष्टि ज़रूरी है।');return commit('refund.decide',()=>actualRPC('bite_owner_refund_v1',{id:v.id,method:methodDB(v.method),date:v.date,reference:v.reference||'',note:v.note||'',money_returned:v.confirm||'',close_bill:v.closeBill||''},{p_action:reject?'reject':'approve'}),reject?'अनुरोध अस्वीकार दर्ज हुआ।':'वास्तविक return और sale adjustment दर्ज हैं।');});
function orderCard(o){const next=o.status==='new'?'स्वीकार करें':o.status==='preparing'?'तैयार करें':o.status==='ready'?'हैंडओवर जाँचें':'';return `<article class="r-order"><div class="row spread"><strong>${e(o.code||o.id)}</strong>${badge(o.status)}</div><div class="small muted">${e(o.guest)} · ${onlineType(o.type)} · ${o.minutes} मिनट पहले</div>${orderClockMarkup(o)}${orderSwipeMarkup(o)}${etaAdjustMarkup(o)}<div class="r-order-items">${o.lines.slice(0,3).map(l=>l.qty+' × '+e(l.name)).join('<br>')}${o.lines.length>3?'<br>+'+(o.lines.length-3)+' आइटम':''}</div><div class="row spread"><strong>${mp(o.totalPaise)}</strong>${A.badge(o.paid?'ऑनलाइन भुगतान पुष्ट':'भुगतान की पुष्टि नहीं',o.paid?'green':'orange')}</div>${o.status==='handed-over'?A.note('डिलीवरी receiver की OTP पुष्टि बाकी है।'):''}<div class="actions">${isOwner()&&next&&(o.status!=='new'||o.paid)?A.btn(next,'r-order-next',{id:o.id},'primary'):''}${A.nav('पूरा विवरण','order-detail',{id:o.id},'secondary')}</div></article>`;}
function confirmationPanel(){const list=(R.confirmations||[]).filter(c=>c.state==='pending'&&Date.parse(c.expires_at)>Date.now());if(!list.length)return '';return A.panel('भुगतान से पहले Owner की पुष्टि',`<div class="grid cols-3">${list.map(c=>`<article class="r-order"><h3>${e(c.customer_name||'Customer')}</h3><p>${e(c.delivery_type)} · ${e(c.destination||'')}</p><strong>${mp(fromMoney(c.amount))}</strong><p class="small muted">ग्राहक का भुगतान अभी नहीं आया है।</p><div class="actions">${A.btn('अनुरोध देखें','r-confirmation-view',{id:c.intent_id},'primary')}</div></article>`).join('')}</div>`);}
on('r-confirmation-view',({id})=>{const c=R.confirmations.find(x=>x.intent_id===id);if(!c)return;A.modal({title:'ग्राहक के अनुरोध की पुष्टि',body:`<h3>${e(c.customer_name)}</h3><p>${e(c.destination||'')}</p><div class="record-list">${(c.priced_items||[]).map(l=>`<div class="record"><div class="record-main">${e(l.quantity)} × ${e(l.item_name||l.name)}</div><strong>${mp(fromMoney(l.line_total))}</strong></div>`).join('')}</div>${A.note('Accept करने से ग्राहक payment जारी रख सकता है। इसे paid sale नहीं माना जाएगा।')}<div class="form-actions">${A.btn('स्वीकार करें','r-confirmation-decide',{id,decision:'approved'},'primary')}${A.btn('अस्वीकार करें','r-confirmation-decide',{id,decision:'rejected'},'secondary')}</div>`});});
on('r-confirmation-decide',({id,decision})=>requireOwner()&&commit('confirmation',async()=>{const r=await A.rpc('bite_review_order_confirmation',{p_intent_id:id,p_decision:decision});if(r?.state!==decision)throw Error('Request expire हुई या कहीं और बदल गई। Refresh करें।');return r;},'ग्राहक अनुरोध का निर्णय server पर दर्ज है।'));
on('r-order-swipe',({id,status,direction,value},element)=>{
 const o=R.orders.find(x=>x.id===id);
 if(element)element.value=direction==='left'?'100':'0';
 if(A.busy||A.modalOptions||!A.ready('restaurant')||!requireOwner()||!R.features.order_preparation||!gestureComplete(o,status,direction,value))return false;
 return A.actions['r-order-next']({id});
});
on('r-order-eta-step',({delta},element)=>{
 if(!requireOwner()||A.busy||![-5,5].includes(delta))return false;
 const input=element?.closest('form[data-form="r-order-accept"],form[data-form="r-order-eta-adjust"]')?.elements?.eta;
 if(!input)return false;
 const n=input.valueAsNumber;if(!Number.isFinite(n))return false;
 input.value=String(boundedPrep(n+delta));return true;
});
on('r-order-eta-adjust',({id})=>{
 if(!requireOwner()||A.busy||A.modalOptions||!feature('order_eta_adjustment')||!A.ready('restaurant'))return false;
 const o=R.orders.find(x=>x.id===id);
 if(!canAdjustEta(o))throw Error(T('ऑर्डर फिर खोलें।','Refresh the preparing order.'));
 return A.modal({title:T('तैयारी समय बदलें','Adjust preparation time'),body:formHTML('r-order-eta-adjust',
 hidden('id',o.id)+hidden('revision',o.etaRevision)+
 A.note(T('यह तैयारी शुरू होने से कुल मिनट हैं, अभी से अतिरिक्त मिनट नहीं।','Total minutes from the start of preparation, not extra minutes from now.'))+
 A.field(T('कुल तैयारी समय (मिनट)','Total preparation time (min)'),'eta',o.eta,{type:'number',min:5,max:120,step:1,required:true})+
 '<div class="actions">'+A.btn('− 5 min','r-order-eta-step',{delta:-5},'secondary')+A.btn('+ 5 min','r-order-eta-step',{delta:5},'secondary')+'</div>'+
 A.note(T('सर्वर पुष्टि के बाद ग्राहक को भी नया अनुमान दिखेगा।','After server confirmation, the customer will see the revised estimate.')),
 T('नया समय सेव करें','Save revised estimate'))});
});
form('r-order-eta-adjust',v=>{
 if(!requireOwner()||!feature('order_eta_adjustment')||!A.ready('restaurant'))return false;
 const o=R.orders.find(x=>x.id===v.id),payload=etaAdjustmentPayload(o,v.revision,v.eta);
 if(!payload)throw Error(T('सही नया समय चुनें या ऑर्डर रीफ्रेश करें।','Choose a changed valid estimate or refresh the order.'));
 return commit('online.adjust_eta',async()=>{
  const result=await actualRPC('bite_owner_adjust_preparation_v1',payload);
  if(result?.id!==payload.id||result?.status!=='Preparing'||result?.eta_minutes!==payload.eta)throw Error('ETA confirmation unavailable. Refresh before retry.');
  return result;
 },T('तैयारी का नया अनुमान दर्ज है।','Revised preparation estimate saved.'));
});
on('r-order-next',({id})=>{if(!requireOwner())return false;const o=R.orders.find(x=>x.id===id);if(!o)return;if(o.status==='new'){if(!o.paid)return A.unavailable('भुगतान की पुष्टि नहीं','Verified prepaid order मिलने के बाद तैयारी शुरू हो सकती है।');return A.modal({title:'ऑर्डर स्वीकार करें',body:formHTML('r-order-accept',hidden('id',id)+hidden('expectedStatus',o.originalStatus)+prepInput(o)+A.field('अंदरूनी तैयारी नोट','note',o.internalNote||'',{type:'textarea',rows:2,maxlength:500})+A.note('वर्तमान status और trusted payment server पर फिर जाँचे जाएँगे।'),'स्वीकार करके तैयारी शुरू करें')});}if(o.status==='preparing')return A.confirm({title:'सभी आइटम और पैकिंग जाँच ली?',body:`${e(o.code||o.id)} · ${o.lines.reduce((n,l)=>n+l.qty,0)} आइटम`,label:'तैयार दर्ज करें',onConfirm:()=>commit('online.ready',()=>actualRPC('bite_owner_order_action_v1',{id,status:o.originalStatus},{p_action:'ready'}),'ऑर्डर तैयार दर्ज है।')});if(o.status==='ready')return A.modal({title:o.type==='Delivery'?'स्थानीय डिलीवरी हैंडओवर':'Pickup लेने वाले की जाँच',body:formHTML('r-order-handover',hidden('id',id)+(o.type==='Delivery'?`<div class="r-payment-recap">${A.note('पहले वास्तविक handoff link बनाएँ। ग्राहक की OTP delivery page पर verify होगी; Owner कोई fixed code नहीं भरता।')}${A.btn('Delivery handoff link बनाएँ','r-delivery-link',{id},'secondary')}<div id="r-delivery-link"></div></div>`:'')+A.field(o.type==='Delivery'?'ले जाने वाले का नाम':'लेने वाले का नाम','receiver','',{required:true,maxlength:80})+checked('सही ऑर्डर और प्राप्त करने वाला जाँच लिया है।','confirm','yes')+A.note(o.type==='Delivery'?'इससे Handed Over होगा। Completed केवल वास्तविक delivery OTP verification के बाद होगा।':'Pickup receipt की पुष्टि पर order पूरा दर्ज होगा।'),'हैंडओवर दर्ज करें')});return A.go('order-detail',{id});});
form('r-order-accept',v=>{if(!requireOwner())return false;if(!feature('order_preparation'))return false;const o=R.orders.find(x=>x.id===v.id);if(!o||o.originalStatus!==v.expectedStatus||!o.paid||!['Received','Accepted'].includes(o.originalStatus))throw Error('Order changed. Refresh before accepting.');const eta=Number(v.eta);if(!Number.isInteger(eta)||eta<5||eta>120)throw Error('Choose 5–120 minutes.');return commit('online.accept',()=>actualRPC('bite_owner_order_action_v1',{id:o.id,status:v.expectedStatus,eta,note:v.note||''},{p_action:'accept'}),'Paid order तैयारी में है।');});
on('r-delivery-link',async({id})=>{if(!requireOwner())return;const result=await A.mutate('restaurant:delivery.link',()=>A.rpc('create_delivery_handoff',{p_order_id:id}),{close:false,success:'वास्तविक handoff link बना है।'});if(!result)return;const data=Array.isArray(result)?result[0]:result;if(!data?.token)throw Error('Handoff token नहीं मिला; फिर जाँचें।');const url=new URL('delivery.html',root.location.href);url.searchParams.set('token',data.token);(R.deliveryLinks||={})[id]=url.href;const target=document.getElementById('r-delivery-link');if(target)target.innerHTML=A.field('Handoff link','handoffLink',url.href,{readonly:true})+A.btn('लिंक कॉपी करें','r-copy-handoff',{id},'secondary')+A.note('यह link केवल सही delivery person को दें। दोबारा नया link बनाने पर पुराना बदल सकता है।');});
on('r-copy-handoff',({id})=>{if(!R.deliveryLinks?.[id])throw Error('पहले नया handoff link बनाएँ।');return A.copy(R.deliveryLinks[id]);});
form('r-order-handover',v=>{if(!requireOwner())return false;if(!feature('order_preparation'))return false;const o=R.orders.find(x=>x.id===v.id);if(!o||v.confirm!=='yes')throw Error('सही order और receiver की पुष्टि करें।');return commit('online.handover',()=>actualRPC('bite_owner_order_action_v1',{id:o.id,status:o.originalStatus,receiver:v.receiver,confirmed:v.confirm},{p_action:'handover'}),o.type==='Delivery'?'Handed Over दर्ज है; delivery OTP की पुष्टि बाकी है।':'Pickup पूरा दर्ज है।');});
on('r-order-cancel',({id})=>{if(!requireOwner())return false;const o=R.orders.find(x=>x.id===id);if(!o)return;if(!cancelableOnlineStatus(o))return A.unavailable(T('सीधे रद्द नहीं कर सकते।','Direct cancellation unavailable.'),T('वर्तमान status जाँचें और अधिकृत refund review / support का उपयोग करें।','Review the current status and use authorized refund review / support.'));A.modal({title:o.status==='new'?'ऑर्डर अस्वीकार करें':'ऑर्डर रद्द करें',body:formHTML('r-order-cancel',hidden('id',id)+A.field('कारण','reason','',{type:'select',required:true,options:[{value:'',label:'कारण चुनें'},'आइटम उपलब्ध नहीं','ग्राहक का अनुरोध','तैयारी संभव नहीं','दो बार आया ऑर्डर']})+A.field('अंदरूनी नोट','note','',{type:'textarea',rows:3,maxlength:250})+A.note('Paid order का refund job मौजूदा trusted policy से बनेगा। रद्द करने से इस स्क्रीन पर पैसा सफलतापूर्वक लौटा हुआ नहीं दिखाया जाएगा।'),'कारण के साथ रद्द करें')});});
form('r-order-cancel',v=>{if(!requireOwner())return false;if(!feature('order_preparation'))return false;const o=R.orders.find(x=>x.id===v.id);if(!o||!v.reason)throw Error('ऑर्डर और कारण चुनें।');if(!cancelableOnlineStatus(o))throw Error(T('सीधे रद्द नहीं कर सकते। अधिकृत refund review / support का उपयोग करें।','Direct cancellation unavailable. Use authorized refund review / support.'));return commit('online.cancel',()=>actualRPC('bite_owner_order_action_v1',{id:o.id,status:o.originalStatus,note:v.reason+(v.note?' · '+v.note:'')},{p_action:'cancel'}),'ऑर्डर रद्द दर्ज है। Refund की वास्तविक स्थिति अलग जाँचें।');});
on('r-order-create',()=>A.modal({title:'ऑनलाइन prepaid ऑर्डर कैसे आते हैं',body:A.note('ग्राहक BITE की मौजूदा ordering website से ऑर्डर और provider payment करते हैं। Owner की confirmation queue और paid order queue यहीं दिखेंगी। इस app से sample paid order या COD record नहीं बनाया जाता।')+A.nav('ऑनलाइन संचालन देखें','operating-hours',{},'secondary')}));
form('r-order-create',()=>{A.unavailable('Paid order यहाँ नहीं बनाया जाता','केवल ग्राहक और trusted payment pipeline वास्तविक online order बना सकते हैं।');return false;});
on('r-order-export',({id})=>{const o=R.orders.find(x=>x.id===id);if(!o)return;A.download('bite-order-'+(o.code||o.id)+'.txt',['BITE ORDER RECORD',o.code||o.id,o.guest,o.type,'Status: '+o.originalStatus,'Online payment verified: '+(o.paid?'yes':'not confirmed'),...o.lines.map(l=>l.qty+' × '+l.name+' = '+mp(l.totalPaise??l.qty*l.unitPricePaise)),'Total: '+mp(o.totalPaise),...o.history.map(h=>h.time+' · '+h.text)].join('\n'),'text/plain;charset=utf-8');});
on('r-review-reply',({id})=>{const r=R.reviews.find(x=>x.id===id);if(!r)return;A.modal({title:'मालिक के उत्तर का निजी ड्राफ्ट',body:formHTML('r-review-save',hidden('id',id)+`<p>${e(r.text)}</p>`+(r.publishedReply?A.note(T('पहले से प्रकाशित उत्तर: ','Previously published reply: ')+r.publishedReply):'')+A.field('उत्तर','reply',r.reply,{type:'textarea',rows:5,maxlength:500,required:true})+A.note('सेव करने से निजी draft बनेगा। ग्राहक को प्रकाशित करने के लिए अलग स्पष्ट पुष्टि होगी।'),'निजी ड्राफ्ट सेव करें')+(r.reply&&r.reply!==r.publishedReply?A.btn('यही draft प्रकाशित करें','r-review-publish',{id},'secondary'):'')});});
form('r-review-save',v=>{if(!feature('review_drafts'))return false;const r=R.reviews.find(x=>x.id===v.id);if(!r)return false;return commit('review.draft',()=>actualRPC('bite_owner_review_draft_v1',{id:r.id,revision:r.draftRevision,response:String(v.reply||'').trim()}),'निजी उत्तर draft server पर सेव है; प्रकाशित नहीं हुआ।');});
on('r-review-publish',({id})=>{const r=R.reviews.find(x=>x.id===id);if(!r?.reply||!requireOwner())return;A.confirm({title:'ग्राहकों को यह उत्तर प्रकाशित करें?',body:'<p>'+e(r.reply)+'</p>'+A.note('यह उत्तर सार्वजनिक restaurant review पर दिखेगा।'),label:'यही उत्तर प्रकाशित करें',onConfirm:()=>commit('review.publish',()=>A.rpc('respond_restaurant_review',{p_review_id:id,p_response:r.reply,p_publish:true}),'उत्तर सार्वजनिक review पर प्रकाशित है।')});});
// Existing customer cancellation / complaint requests are distinct from pre-payment confirmations and refund jobs.
const customerRequestType=r=>r.type==='cancel_request'?'रद्द करने का अनुरोध':'ग्राहक की शिकायत';
const customerRequestStatus=s=>({Pending:'निर्णय बाकी',Approved:'रद्द करने की मंज़ूरी',Rejected:'अस्वीकार',Resolved:'शिकायत हल की गई'}[s]||s);
const customerRequestRole=()=>{const scope=A.scope();return (A.ctx.getAccess().memberships||[]).find(m=>m.restaurant_id===scope.restaurantId)?.role||'';};
function canRespondCustomerRequest(r){return !!r&&R.loaded&&R.scopeKey===A.scope().key&&A.can('orders')&&r.restaurantId===A.scope().restaurantId&&r.status==='Pending'&&(r.type==='cancel_request'?customerRequestRole()==='owner':r.type==='complaint'&&['owner','manager'].includes(customerRequestRole()));}
function customerRequestDecision(r,decision){
 if(!canRespondCustomerRequest(r)){A.unavailable('इस निर्णय की अनुमति नहीं है',r?.status!=='Pending'?'यह अनुरोध पहले ही संभाला जा चुका है। रिकॉर्ड फिर खोलें।':r?.type==='cancel_request'?'ग्राहक के cancellation request को केवल restaurant Owner मंज़ूर या अस्वीकार कर सकता है।':'शिकायत का उत्तर देने के लिए restaurant Owner या Manager की भूमिका चाहिए।');return false;}
 if(!(r.type==='cancel_request'?['Approved','Rejected']:['Resolved','Rejected']).includes(decision))throw Error('इस अनुरोध के लिए सही निर्णय चुनें।');
 if(decision==='Approved'&&(!r.orderLoaded||!['Accepted','Preparing','Ready'].includes(r.orderStatus)))throw Error('इस ऑर्डर की वर्तमान स्थिति में cancellation मंज़ूर नहीं हो सकता। रिकॉर्ड refresh करें; अस्वीकार करने का उत्तर अलग से दर्ज किया जा सकता है।');
 return true;
}
function customerRequestCard(r){
 const canReply=canRespondCustomerRequest(r),canApprove=canReply&&r.type==='cancel_request'&&['Accepted','Preparing','Ready'].includes(r.orderStatus),time=v=>v?new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'—';
 const target=r.orderLoaded?(r.orderChannel==='Own Platform'?'order-detail':r.orderChannel.startsWith('POS - ')&&A.can('pos')?'bill-detail':''):'';
 return `<article class="r-order"><div class="toolbar"><div><strong>${e(customerRequestType(r))}</strong><div class="small muted">${e(r.code)} · ${e(r.guest)}</div></div>${A.badge(customerRequestStatus(r.status),r.status==='Pending'?'orange':r.status==='Rejected'?'gray':'green')}</div><div class="detail-grid"><div class="detail-item"><span>ऑर्डर की वर्तमान स्थिति</span><strong>${e(r.orderStatus||'अभी पढ़ी नहीं गई')}</strong></div><div class="detail-item"><span>अनुरोध का समय · IST</span><strong>${e(time(r.createdAt))}</strong></div></div><p><strong>ग्राहक का संदेश</strong></p><p style="white-space:pre-wrap;overflow-wrap:anywhere">${e(r.message)}</p>${r.response?`<div class="r-payment-recap"><strong>दर्ज उत्तर</strong><p style="white-space:pre-wrap;overflow-wrap:anywhere">${e(r.response)}</p><div class="small muted">${e(time(r.respondedAt))}</div></div>`:''}${r.status==='Pending'&&!canReply?A.note(r.type==='cancel_request'?'इस अनुरोध पर निर्णय केवल restaurant Owner ले सकता है।':'उत्तर के लिए restaurant Owner या Manager की भूमिका चाहिए।'):''}${canReply&&r.type==='cancel_request'&&!canApprove?A.note('ऑर्डर अब cancellation की अनुमत स्थिति में नहीं है। मौजूदा स्थिति जाँचें और ग्राहक को उत्तर दें।'):''}<div class="actions">${canApprove?A.btn('रद्द करने की मंज़ूरी','r-order-request-review',{id:r.id,decision:'Approved'},'primary'):''}${canReply&&r.type==='complaint'?A.btn('शिकायत का समाधान दर्ज करें','r-order-request-review',{id:r.id,decision:'Resolved'},'primary'):''}${canReply?A.btn('अनुरोध अस्वीकार करें','r-order-request-review',{id:r.id,decision:'Rejected'},'secondary'):''}${target?A.nav('मूल ऑर्डर देखें',target,{id:r.orderId},'ghost'):''}</div></article>`;
}
function customerRequestPanel(orderId){
 if(!R.loaded||!A.can('orders'))return '';
 const all=R.customerRequests.filter(r=>!orderId||r.orderId===orderId),status=R.filters.customerRequestStatus||'pending',type=R.filters.customerRequestType||'all',focus=!orderId&&A.p.requestId;
 const filtered=all.filter(r=>(focus?r.id===focus:orderId||status==='all'||(status==='pending'?r.status==='Pending':r.status!=='Pending'))&&(orderId||type==='all'||r.type===type));
 const controls=orderId?'':`<div class="toolbar">${A.tabs([{value:'pending',label:'निर्णय बाकी',count:all.filter(r=>r.status==='Pending').length},{value:'history',label:'दर्ज निर्णय'},{value:'all',label:'सभी'}],status,'r-order-request-status')}${A.tabs([{value:'all',label:'दोनों प्रकार'},{value:'cancel_request',label:'Cancellation'},{value:'complaint',label:'शिकायत'}],type,'r-order-request-type')}</div>`;
 return A.panel('ग्राहक के cancellation और complaint requests',controls+(focus?A.btn('सभी अनुरोध दिखाएँ','r-order-request-status',{value:'all'},'ghost'):'')+`<div class="grid cols-2">${filtered.map(customerRequestCard).join('')||A.empty('इस चयन में कोई अनुरोध नहीं','ग्राहक का cancellation request या completed order की शिकायत यहाँ दिखेगी।')}</div>`+(all.some(r=>r.type==='cancel_request')?A.note('Cancellation का निर्णय और provider से पैसा लौटने की पुष्टि अलग रिकॉर्ड हैं। वास्तविक refund स्थिति मूल ऑर्डर में देखें।'):''),A.btn('अनुरोध refresh करें','r-order-request-refresh',{},'secondary'));
}
on('r-order-request-status',({value})=>{if(!['pending','history','all'].includes(value))return;R.filters.customerRequestStatus=value;delete A.p.requestId;A.refresh();});
on('r-order-request-type',({value})=>{if(!['all','cancel_request','complaint'].includes(value))return;R.filters.customerRequestType=value;delete A.p.requestId;A.refresh();});
on('r-order-request-refresh',()=>A.reload('restaurant'));
on('r-order-request-review',({id,decision})=>{
 const r=R.customerRequests.find(x=>x.id===id);if(!customerRequestDecision(r,decision))return false;
 const label=decision==='Approved'?'Cancellation मंज़ूर करें':decision==='Resolved'?'शिकायत हल दर्ज करें':'अनुरोध अस्वीकार करें';
 return A.modal({title:label,body:formHTML('r-order-request-respond',hidden('id',id)+hidden('decision',decision)+`<div class="r-payment-recap"><strong>${e(r.code)} · ${e(customerRequestType(r))}</strong><p style="white-space:pre-wrap;overflow-wrap:anywhere">${e(r.message)}</p><div class="small muted">मौजूदा ऑर्डर स्थिति: ${e(r.orderStatus||'अज्ञात')}</div></div>`+A.field('ग्राहक को दिखने वाला उत्तर','response','',{type:'textarea',rows:4,minlength:3,maxlength:500,required:true})+A.note('उत्तर 3–500 अक्षरों का हो। निर्णय और यही उत्तर ग्राहक के request record में दर्ज होंगे।')+(decision==='Approved'?A.note('मंज़ूरी से eligible order Cancelled होगा। Refund को provider की पुष्टि के बिना सफल नहीं माना जाएगा।'):''),label)});
});
form('r-order-request-respond',v=>{
 const r=R.customerRequests.find(x=>x.id===v.id);if(!customerRequestDecision(r,v.decision))return false;
 const response=String(v.response||'').trim();if(response.length<3||response.length>500)throw Error('ग्राहक का उत्तर 3–500 अक्षरों में लिखें।');
 return commit('customer.request:'+r.id,async()=>{const confirmed=await A.rpc('respond_customer_order_request',{p_request_id:r.id,p_decision:v.decision,p_response:response});if(confirmed!==true)throw Error('निर्णय की पुष्टि नहीं मिली। रिकॉर्ड refresh करके स्थिति जाँचें।');A.invalidate('operations');return confirmed;},v.decision==='Approved'?'Cancellation मंज़ूर दर्ज है। Refund की provider स्थिति मूल ऑर्डर में अलग जाँचें।':v.decision==='Resolved'?'शिकायत का समाधान और उत्तर server पर दर्ज है।':'अनुरोध का निर्णय और उत्तर server पर दर्ज है।');
});
const originalOrderRender=A.routes.orders.render;A.routes.orders.render=()=>confirmationPanel()+customerRequestPanel()+originalOrderRender();
const originalOrderDetailRender=A.routes['order-detail'].render;A.routes['order-detail'].render=()=>originalOrderDetailRender()+customerRequestPanel(A.p.id||R.orders[0]?.id);


const activeTableBills=id=>R.bills.filter(b=>b.tableId===id&&!['Completed','Rejected','Cancelled'].includes(b.orderStatus));


function notices(){return A.can('orders')&&R.loaded&&R.scopeKey===A.scope().key?[...R.orders.filter(o=>o.paid&&o.status==='new').map(o=>({id:'restaurant-paid:'+o.id,title:'Paid online order · '+(o.code||o.id),body:o.guest+' · स्वीकार करने की जाँच बाकी',route:'order-detail',params:{id:o.id},kind:'order'})),...R.customerRequests.filter(r=>r.status==='Pending').map(r=>({id:'restaurant-customer-request:'+r.id,title:customerRequestType(r)+' · '+r.code,body:'ग्राहक का अनुरोध पढ़ें और वर्तमान भूमिका के अनुसार निर्णय लें।',route:'orders',params:{requestId:r.id},kind:'customer-request'}))]:[];}

A.restaurantInventory={routes,actions,forms};
return {load,readKey:restaurantReadKey,readCovers:restaurantReadCovers,readPartition:request=>request.view==='new-bill'?'editor':onlineRoutes.has(request.view)?'online':'full',readTtlMs:request=>request.view==='new-bill'?30000:10000,clear,notices};
});
})(window);
