/* Approved reference shell and inner settings; production handlers follow. */
window.BiteOwnerProfessional.register('shell',function(A){
'use strict';
const document=A.dom;
const T=(hi,en)=>A.s.uiLanguage==='en'?en:hi;
const names={"hotel":["कमरे","Rooms"],"checkin":["चेक-इन","Check-in"],"reservations":["बुकिंग","Reservations"],"guest-register":["मेहमान रजिस्टर","Guest register"],"guest-bills":["मेहमानों के बिल","Guest bills"],"checkout":["चेकआउट","Checkout"],"housekeeping":["सफाई","Housekeeping"],"room-service":["रूम सर्विस","Room service"],"orders":["Bite ऑर्डर","Bite orders"],"pos":["POS बिलिंग","POS billing"],"pos-history":["बिलों का रिकॉर्ड","Bill history"],"menu":["मेन्यू और कीमतें","Menu & prices"],"addons":["साइज़ और ऐड-ऑन","Sizes & add-ons"],"tables":["टेबल","Tables"],"qr-menu":["QR मेन्यू","QR menu"],"reviews":["ग्राहकों की राय","Reviews"],"daily-book":["डेली बुक","Daily book"],"cashbook":["कैशबुक","Cashbook"],"expense-entry":["खर्च जोड़ें","Add expense"],"expenses":["खर्च","Expenses"],"khata":["ग्राहक का खाता","Customer accounts"],"settlements":["सेटलमेंट और रिफंड","Settlements & refunds"],"suppliers":["सप्लायर","Suppliers"],"purchases":["खरीदारी","Purchases"],"inventory":["स्टॉक","Stock"],"stock-ledger":["स्टॉक का हिसाब","Stock ledger"],"recipes":["रेसिपी","Recipes"],"wastage":["खराब हुआ सामान","Wastage"],"staff":["स्टाफ","Staff"],"attendance":["हाजिरी","Attendance"],"leave":["छुट्टी","Leave"],"payroll":["सैलरी","Payroll"],"reports":["रिपोर्ट","Reports"],"settings":["सेटिंग्स","Settings"],"access-settings":["स्टाफ की अनुमति","Staff access"],"notifications":["सूचनाएं","Notifications"],"subscription":["प्लान और इस्तेमाल","Plan & usage"],"integrations":["कनेक्शन","Connections"],"audit-log":["बदलाव का रिकॉर्ड","Activity history"],"support":["मदद","Help & support"],"data-tools":["डेटा डाउनलोड","Data exports"],"property-profile":["होटल की जानकारी","Business profile"],"business-modules":["कारोबार के विकल्प","Business modules"],"operating-hours":["खुलने का समय और डिलीवरी","Opening hours & delivery"],"hotel-settings":["होटल के नियम","Hotel rules"],"billing-settings":["बिल और रसीद","Billing & receipts"],"notification-settings":["सूचनाएं","Notification settings"],"language-settings":["भाषा / Language","Language"],"account-settings":["अकाउंट और डेटा","Account & data"],"change-requests":["बदलाव के अनुरोध","Change requests"],"room-detail":["कमरे की जानकारी","Room details"],"hotel-stay":["ठहरने का रिकॉर्ड","Stay details"],"family-checkin":["परिवार का चेक-इन","Group check-in"],"reservation-detail":["बुकिंग की जानकारी","Reservation details"],"guest-profile":["मेहमान की जानकारी","Guest profile"],"guest-id":["ID के फोटो","Guest ID photos"],"hotel-folio":["मेहमान का हिसाब","Guest account"],"hotel-invoice":["मेहमान का बिल","Guest invoice"],"hotel-group":["ग्रुप बुकिंग","Group stay"],"hotel-history":["पुराने ठहराव","Stay history"],"new-bill":["नया POS बिल","New POS bill"],"held-bills":["खुले बिल","Open bills"],"bill-detail":["बिल और रसीद","Bill & receipt"],"pos-historical":["पुराने बिल","Historical bills"],"menu-item":["आइटम की जानकारी","Menu item details"],"order-detail":["ऑर्डर की जानकारी","Order details"],"restaurant-reports":["बिक्री रिपोर्ट","Restaurant sales report"],"home":["होम","Home"],"more":["सभी काम","All tasks"]};
const routeName=(id,fallback='')=>names[id]?T(...names[id]):fallback;
const groupName=id=>T(({home:'होम',hotel:'होटल',restaurant:'रेस्टोरेंट',accounts:'हिसाब',business:'कारोबार',settings:'सेटिंग्स'}[id]||id),({home:'Home',hotel:'Hotel',restaurant:'Restaurant',accounts:'Accounts',business:'Business',settings:'Settings'}[id]||id));
'use strict';
const E=A.e,btn=(...x)=>A.btn(...x),nav=(...x)=>A.nav(...x),money=n=>A.money(n),F=(...x)=>A.field(...x),P=(...x)=>A.panel(...x),B=(...x)=>A.badge(...x);
const groups={home:'शुरुआत',hotel:'होटल',restaurant:'रेस्टोरेंट',accounts:'हिसाब',business:'कारोबार',settings:'सेटिंग्स',guide:'Workspace guide'};
const labelMode=()=>({hybrid:'Hotel + Restaurant',hotel:'Only Hotel',restaurant:'Only Restaurant'}[A.s.mode]);
const footer=(label='बदलाव सेव करें')=>'<div class="form-actions">'+btn('रद्द करें','close-modal',{},'secondary')+'<button class="btn primary" type="submit">'+E(label)+'</button></div>';
function register(id,title,subtitle,section,icon,render,permission){A.route(id,{title,subtitle,section,icon,permission},render);}
function settingLink(title,sub,id,ic='settings'){return '<button class="setting-link" type="button" data-act="navigate" data-args="'+E(JSON.stringify({id}))+'">'+A.icon(ic)+'<span><strong>'+E(routeName(id,title))+'</strong></span>'+A.icon('down')+'</button>';}
const menus=[
{title:'होटल और मेहमान',mode:'hotel',items:[['hotel','Room Status','खाली, भरे और आने वाले कमरे','bed'],['checkin','Check-in','नया मेहमान और परिवार','user'],['reservations','Reservations','आने वाली बुकिंग और no-show','calendar'],['guest-register','Guest Register','रिकॉर्ड, ID और पिछला stay','document'],['guest-bills','Guest Bills','कमरा, भोजन और बाकी राशि','receipt'],['checkout','Checkout','बिल की जाँच और कमरे खाली करें','wallet'],['housekeeping','Housekeeping','काम, सफाई और inspection','cleaning'],['room-service','Room Service','केवल कमरे के लिए भी POS items','food']]},
{title:'रेस्टोरेंट और POS',mode:'restaurant',items:[['orders','Bite Orders','New से delivered तक एक queue','orders'],['pos','POS workspace','नया, held और पूरा हुआ बिल','pos'],['pos-history','Bill History','हर बिल, reprint और correction','receipt'],['menu','Menu & Prices','Items, variants और channels','menu'],['addons','Variants & Add-ons','चुनाव और अतिरिक्त कीमत','plus'],['tables','Tables','Seats, open bills और table move','table'],['qr-menu','QR Menu','मेहमान का view-only menu','globe'],['reviews','Reviews','राय, response draft और history','star']]},
{title:'हिसाब और भुगतान',items:[['daily-book','Daily Book','Sales और receipts अलग देखें','document'],['cashbook','Cashbook','Drawer, transfers और closing','wallet'],['expense-entry','Expense Entry','बिना finance history के entry करें','plus'],['expenses','Expenses','Receipt, payment और बाकी खर्च','rupee'],['khata','Customer Khata','बकाया, collection और statement','users'],['settlements','Settlements & Refunds','Match, mismatch और pending','credit'],['suppliers','Suppliers','Supplier balance और bill allocation','truck'],['purchases','Purchases','Order, receive और payment','box']]},
{title:'स्टॉक और टीम',items:[['inventory','Stock','Low stock, count और movements','box'],['stock-ledger','Stock Ledger','हर item का आना-जाना','history'],['recipes','Recipes','एक dish में लगने वाला सामान','food'],['wastage','Wastage','कारण के साथ stock loss','box'],['staff','Staff','Profile, role और salary','users'],['attendance','Attendance','आज और पुरानी तारीख की हाजिरी','calendar'],['leave','Leave','Approve, reject और calendar','calendar'],['payroll','Payroll','Prepare, approve और payment','wallet'],['reports','Reports','Filters, drill-down और export','chart']]},
{title:'मालिक का नियंत्रण',items:[['settings','Settings','प्रॉपर्टी, नियम और billing','settings'],['access-settings','Staff Access','Entry और finance की अलग अनुमति','shield'],['notifications','Notifications','ज़रूरी काम के सीधे links','bell'],['subscription','Plan & Usage','Limits, upgrade और receipts','spark'],['integrations','Connections','Channel और hardware setup details','link'],['audit-log','Activity History','किसने क्या बदला और क्यों','history'],['support','Help & Support','Ticket और समाधान की timeline','help']]},
{title:'डेटा',items:[['data-tools','Data exports','अपने रिकॉर्ड डाउनलोड करें','download']]}
];
function visibleMenu(m){return (!m.mode||A.s.mode==='hybrid'||A.s.mode===m.mode)?m.items.filter(x=>A.routes[x[0]]&&A.allowed(x[0])&&(x[0]!=='housekeeping'||A.s.settings.housekeeping)&&(x[0]!=='inventory'||A.s.settings.inventory)&&(x[0]!=='room-service'||A.s.settings.roomService!==false)):[];}
function art(type){const stroke=type==='pos'?'#e99268':'#8aada0';return '<svg class="tile-art" viewBox="0 0 170 115" fill="none" aria-hidden="true"><circle cx="115" cy="61" r="47" fill="'+(type==='pos'?'#fff0e8':'#e9f2ed')+'"/>'+(type==='hotel'?'<path d="M64 101V30h69v71M56 101h88M77 44h9v10h-9zm28 0h9v10h-9zM77 67h9v10h-9zm28 0h9v10h-9zM91 101V84h16v17M67 30l31-18 32 18" stroke="'+stroke+'" stroke-width="2.4"/>':type==='pos'?'<rect x="65" y="25" width="65" height="77" rx="9" stroke="'+stroke+'" stroke-width="2.4"/><path d="M78 38h39v17H78zM80 67h5m11 0h5m11 0h5M80 78h5m11 0h5m11 0h5M80 89h5m11 0h5m11 0h5" stroke="'+stroke+'" stroke-width="3"/>':type==='guest'?'<path d="M60 91h88M75 91V74a26 26 0 0 1 52 0v17M91 43a11 11 0 1 0 22 0 11 11 0 0 0-22 0zM139 51v24m-12-12h24" stroke="'+stroke+'" stroke-width="2.4"/>':'<path d="M63 28h68v74H63zM76 43h40M76 57h40M76 71h25M76 85h33" stroke="'+stroke+'" stroke-width="2.4"/><path d="m124 72 16 15 18-25" stroke="#d77f56" stroke-width="5"/>')+'</svg>';}
function homeTile(title,sub,id,ic,type,cls='',detail=''){if(!dashboardLink(id))return '';return '<button type="button" class="home-tile '+cls+'" data-act="navigate" data-args="'+E(JSON.stringify({id}))+'">'+art(type)+'<span class="tile-symbol">'+A.icon(ic)+'</span><h2>'+E(title)+'</h2><p>'+E(sub)+'</p>'+(detail?'<span class="tile-detail">'+E(detail)+'</span>':'')+'</button>';}
// Use the existing page permissions and scope-aware reads. No second ledger or mutation path.
const dashboardLink=id=>!!A.routes[id]&&A.allowed(id)
 && !(A.routes[id].section==='restaurant'&&A.s.mode==='hotel')
 && !(A.routes[id].section==='hotel'&&A.s.mode==='restaurant')
 && !(id==='room-service'&&A.s.settings.roomService===false)
 && !(id==='housekeeping'&&!A.s.settings.housekeeping)
 && !(id==='inventory'&&!A.s.settings.inventory);
const itemTitle=id=>id==='room-service'?T('स्मार्ट रूम','Smart Room'):routeName(id,A.routes[id]?.title||id);
const jump=(id,ic,label=itemTitle(id),className='desk-link')=>dashboardLink(id)?nav(label,id,{},className,ic):'';
let folded=!!window.matchMedia?.('(min-width:801px) and (max-width:1100px)').matches;
A.on('desk-width',()=>{folded=!folded;document.getElementById('app').classList.toggle('desk-folded',folded);document.querySelector('.desk-fold')?.setAttribute('aria-expanded',String(!folded));});
function sidePanel(){
 document.getElementById?.('app')?.classList?.toggle?.('desk-folded',folded);
 const menus=[
  [T('कार्यस्थल','Workspace'),[['home','home',T('सारांश','Overview')],['more','more',T('सभी काम','All tasks')]]],
  [T('होटल','Front desk'),[['hotel','bed'],['reservations','calendar'],['room-service','bell'],['guest-register','document'],['housekeeping','cleaning']]],
  [T('रेस्टोरेंट','Restaurant'),[['new-bill','plus',T('नया POS बिल','New POS bill')],['orders','orders'],['tables','tables'],['menu','menu'],['pos','pos',T('POS डेस्क','POS desk')]]],
  [T('कारोबार','Business'),[['daily-book','document'],['inventory','box'],['staff','users'],['reports','chart'],['settings','settings']]]
 ];
 const matches={checkin:'hotel','family-checkin':'hotel','guest-profile':'guest-register','room-detail':'hotel','hotel-stay':'hotel','order-detail':'orders','menu-item':'menu','reservation-detail':'reservations','held-bills':'pos','bill-detail':'pos'};
 const active=matches[A.view]||A.view;
 const sections=menus.map(([title,items])=>{
  const links=items.filter(([id])=>dashboardLink(id)).map(([id,ic,label])=>{
   const name=E(label||itemTitle(id));
   return '<button type="button" data-act="navigate" title="'+name+'" aria-label="'+name+'" data-args="'+E(JSON.stringify({id}))+'"'+(id===active?' aria-current="page"':'')+'>'+A.icon(ic)+'<span>'+name+'</span></button>';
  }).join('');
  return links?'<section><h2>'+E(title)+'</h2>'+links+'</section>':'';
 }).join('');
 return '<aside class="desk-side"><div class="desk-top"><button type="button" class="desk-logo" data-act="navigate" data-args="{&quot;id&quot;:&quot;home&quot;}"><span class="bite-mark" aria-hidden="true">b<i>.</i></span><span class="bite-word">BITE<small>OWNER</small></span></button><button type="button" aria-label="'+T('मेन्यू का आकार','Toggle sidebar')+'" aria-expanded="'+!folded+'" class="desk-fold" data-act="desk-width"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="16" height="14" rx="3"/><path d="M8 3v14"/></svg></button></div><nav aria-label="'+T('मुख्य मेन्यू','Workspace')+'">'+sections+'</nav><div class="desk-end">'+jump('support','help',T('सहायता','Help & support'))+'</div></aside>';
}
function deskTools(){
 return '<div class="desk-tools"><button type="button" class="desk-search" data-act="global-search">'+A.icon('search')+'<span>'+T('सभी पेज','All pages')+'</span><kbd>Ctrl K</kbd></button>'+jump('language-settings','',T('English','हिन्दी'),'desk-lang')+'</div>';
}
let pendingOverview=null;
function homeReads(){
 const need=[];
 if(A.s.mode!=='restaurant')need.push('hotel');
 if(A.can('finance'))need.push('daily-book');
 if(A.s.mode!=='hotel'&&A.can('orders'))need.push('orders');
 return need.filter(id=>dashboardLink(id)&&!A.reviewReady?.(id));
}
let queued=-1;
const onHome=()=>!A._destroyed&&A.view==='home'&&!A.busy&&!A.modalOptions&&A.preloadRoute&&A.ready('shell');
async function loadOverview(explicit=false,automatic=false){
 if(!onHome()||!A.current(A.scope())||window.navigator?.onLine===false)return;
 const scope=A.scope(),seq=A._navigationSequence;
 if(pendingOverview&&pendingOverview.seq===seq)return;
 const pending=homeReads();
 // Keep the full POS read manual, and defer optional orders on metered connections.
 if(explicit&&A.s.mode!=='hotel'&&A.can('pos')&&dashboardLink('held-bills')&&!A.reviewReady('held-bills'))pending.push('held-bills');
 const reads=pending.filter(id=>explicit||id!=='orders'||!window.navigator?.connection?.saveData||A.s.mode==='restaurant');
 if(!reads.length)return;
 const marker={seq};pendingOverview=marker;
 if(!automatic)A.refresh();
 const current=()=>A.current(scope)&&seq===A._navigationSequence&&onHome();
 try{
  const primary=reads.filter(id=>id==='hotel'||id==='daily-book');
  await Promise.all(primary.map(async id=>{
   await A.preloadRoute(id);
   if(current()&&reads.length>1)A.refresh();
  }));
  for(const id of reads.filter(id=>!primary.includes(id))){
   if(!current()||marker.resume)break;
   if(!A.reviewReady(id))await A.preloadRoute(id);
  }
 }finally{
  if(pendingOverview===marker)pendingOverview=null;
  if(current()){
   if(marker.resume)queued=-1;
   A.refresh();
  }
 }
}
A.on('priority-read',()=>loadOverview(true));
A.on('overview-retry',()=>loadOverview());
A.resumeOverview=()=>{
 if(!onHome()||!A.current(A.scope()))return;
 // Do not consume a refresh while the invalidated batch still owns Home.
 // One trailing pass reads only the workspaces which are still missing.
 if(pendingOverview&&pendingOverview.seq===A._navigationSequence){
  pendingOverview.resume=true;
  return;
 }
 queued=-1;
 A.refresh();
};
A.afterOverview=()=>{
 if(!onHome()||queued===A._navigationSequence||typeof window.setTimeout!=='function')return;
 const scope=A.scope(),seq=queued=A._navigationSequence;
 if(window.navigator?.onLine===false)return;
 window.setTimeout(()=>{if(A.current(scope)&&seq===A._navigationSequence&&onHome())void loadOverview(false,true).catch(()=>{});},0);
};
function overviewStatus(){
 if(!A.preloadRoute||!homeReads().some(id=>id!=='orders'||A.s.mode==='restaurant'))return '';
 const offline=window.navigator?.onLine===false;
 const loading=!offline&&(queued!==A._navigationSequence||pendingOverview?.seq===A._navigationSequence);
 const message=offline?T('इंटरनेट जुड़ने पर आँकड़े दिखेंगे।','Waiting for connection'):
  loading?T('आज के आँकड़े लोड हो रहे हैं…','Loading today’s figures…'):T('कुछ आँकड़े नहीं मिले।','Some figures are unavailable.');
 return '<div class="desk-work" role="status"><span>'+message+'</span>'+
  (offline||loading?'':A.btn(T('फिर कोशिश करें','Retry'),'overview-retry',{},'ghost','refresh'))+'</div>';
}
function priorityHome(hotel,restaurant){
 const items=[...(hotel&&A.hotelPriorities?A.hotelPriorities():[]),...(restaurant&&A.diningPriorities?A.diningPriorities():[])].filter(x=>dashboardLink(x.route));
 const icons={hotel:'calendar','room-service':'bell',orders:'food','held-bills':'receipt'};
 return items.length?'<div class="desk-jobs">'+items.map(x=>'<button type="button" data-act="navigate" data-args="'+E(JSON.stringify({id:x.route,p:{priority:x.filter}}))+'">'+A.icon(icons[x.route])+'<span>'+E(x.title)+'</span><b>'+(x.count==null?'—':E(x.count))+'</b></button>').join('')+'</div>':'';
}
let selectedState='all',boardScope='',motionScope='';
const roomStates=()=>[
 ['occupied',T('भरे कमरे','Occupied'),'#2767a7'],['ready',T('तैयार','Ready'),'#177a63'],
 ['reserved',T('आरक्षित','Reserved'),'#a35a21'],['cleaning',T('सफ़ाई','Cleaning'),'#9667b2'],['blocked',T('बंद','Blocked'),'#686f79']
];
A.on('desk-filter',({state})=>{
 if(A.view!=='home'||!dashboardLink('hotel')||!['all',...roomStates().map(x=>x[0])].includes(state))return;
 selectedState=state;A.refresh();
 document.querySelector('.room-filters [aria-pressed="true"]')?.focus({preventScroll:true});
});
function boardPanel(beds,pct){
 if(!dashboardLink('hotel')||!dashboardLink('room-detail'))return '';
 const states=roomStates(),list=beds?.board||[],count=k=>list.filter(x=>x.state===k).length;
 const filters=[['all',T('सभी','All')],...states].map(([state,label])=>
  '<button type="button" data-act="desk-filter" data-args="'+E(JSON.stringify({state}))+'" aria-pressed="'+(state===selectedState)+'">'+
  (state==='all'?'':'<i class="status-swatch '+state+'"></i>')+E(label)+' <b>'+(state==='all'?list.length:count(state))+'</b></button>').join('');
 const groups=new Map();
 for(const r of list){
  if(selectedState!=='all'&&r.state!==selectedState)continue;
  const state=states.find(v=>v[0]===r.state)||states[4];
  if(!groups.has(r.floor))groups.set(r.floor,[]);
  groups.get(r.floor).push('<button type="button" class="ops-room '+state[0]+'" data-act="navigate" data-args="'+
   E(JSON.stringify({id:'room-detail',p:{id:r.id}}))+'"><span class="ops-room-top"><strong data-bite-user-value>'+E(r.number)+'</strong></span>'+
   '<span class="ops-room-type" data-bite-user-value>'+E(r.type||'')+'</span><span class="ops-room-state"><i></i>'+E(state[1])+'</span></button>');
 }
 const floors=Array.from(groups,([floor,rows])=>'<div class="room-floor">'+(floor?'<h3>'+T('मंज़िल','Floor')+' <span data-bite-user-value>'+E(floor)+'</span></h3>':'')+
  '<div class="ops-room-grid">'+rows.join('')+'</div></div>').join('');
 return '<section class="ops-panel ops-room-board"><div class="ops-panel-heading"><div><h2>'+T('रूम बोर्ड','Room board')+'</h2><p>'+T('ठहराव देखने के लिए कमरा चुनें','Choose a room to manage its stay')+'</p></div>'+
  jump('hotel','bed',T('कमरे सँभालें','Manage rooms'),'ghost')+'</div>'+
  (beds?'<div class="occupancy-strip"><div class="occupancy-label"><strong>'+pct+'</strong><span>'+T('भरे कमरे','Room occupancy')+'</span></div><div class="occupancy-meter" aria-hidden="true">'+
   states.map(([k,,color])=>'<span style="background:'+color+';width:'+(100*count(k)/Math.max(beds.total,1))+'%"></span>').join('')+'</div></div><div class="room-filters">'+filters+'</div>'+
   (floors||'<p>'+T('इस स्थिति में कोई कमरा नहीं है।','No rooms in this category.')+'</p>'):'<p>'+T('कमरे देखने के लिए होटल खोलें।','Open Hotel to review availability.')+'</p>')+'</section>';
}
function operationsHome(beds,finance){
 const hotel=dashboardLink('hotel'),food=A.s.mode!=='hotel',orders=food&&dashboardLink('orders')&&A.can('orders');
 const key=A.scope().key;
 if(boardScope!==key){selectedState='all'; boardScope=key;}
 const pct=beds?.total?Math.round(100*beds.occupied/beds.total)+'%':'—';
 const ring=hotel?'<button type="button" class="occupancy" data-act="navigate" data-args="{&quot;id&quot;:&quot;hotel&quot;}"><span class="dial"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28"/><circle cx="32" cy="32" r="28" pathLength="100" stroke-dasharray="'+(parseInt(pct,10)||0)+' 100"/></svg><b>'+pct+'</b></span>'+T('भरे कमरे','Occupancy')+'</button>':'';
 const title=hotel?T('होटल का सारांश','Hotel overview'):T('रेस्टोरेंट का सारांश','Restaurant overview');
 const hero='<div class="home-welcome ops-head"><div class="ops-hero"><div class="ops-heading"><div class="ops-date">'+A.icon('calendar')+E(A.date(beds?.day||A.today))+'</div><h1>'+title+'</h1><div class="day-note">'+T('आज का काम','Today’s work')+'</div></div>'+ring+'</div>';
 const quick=(hotel?jump('checkin','plus',T('मेहमान चेक-इन','Guest check-in'),'primary'):'')+
   (food?jump('new-bill','pos',T('नया POS बिल','New POS bill'),hotel?'secondary':'primary'):'')+
   (hotel&&dashboardLink('reservations')&&A.can('perm:reservation_entry')?
    (beds?btn(T('नई बुकिंग','New reservation'),'h-booking-new',{},'ghost','calendar'):jump('reservations','calendar',T('बुकिंग','Reservations'),'ghost')):'')+
   (!hotel&&orders?jump('orders','orders',T('ऑर्डर','Orders'),'secondary'):'');
 const stat=(id,ic,color,label,value,caption,total)=>dashboardLink(id)?'<button type="button" class="ops-stat '+color+'" data-act="navigate" data-args="'+E(JSON.stringify({id}))+'"><span class="ops-stat-label">'+A.icon(ic)+'<span>'+label+'</span></span><strong>'+E(value??'—')+(total!=null?' <em>/ '+E(total)+'</em>':'')+'</strong><small>'+caption+'</small></button>':'';
 const queue=orders?A.deskOrders?.():null;
 const cards=hotel?
  stat('hotel','bed','blue',T('भरे कमरे','Occupied rooms'),beds?.occupied,T('ठहरे हुए मेहमान','In-house guests'),beds?.total)+
  stat('hotel','check','green',T('कमरे तैयार','Rooms ready'),beds?.ready,T('चेक-इन के लिए','Available for check-in'))+
  stat('reservations','calendar','amber',T('आज आने वाले','Arrivals today'),beds?.arrivals,T('निर्धारित चेक-इन','Scheduled check-ins'))+
  stat('hotel','clock','purple',T('आज जाने वाले','Departures today'),beds?.departures,T('चेकआउट बाकी','Checkouts due')):
  (orders?stat('orders','orders','blue',T('चालू ऑर्डर','Active orders'),queue?.total,T('ऑर्डर सूची','Current order queue'))+
   stat('orders','bell','amber',T('नए ऑर्डर','Awaiting approval'),queue?.newCount,T('नए अनुरोध','New requests'))+
   stat('orders','food','purple',T('बन रहे हैं','Preparing'),queue?.preparing,T('रसोई में','In the kitchen'))+
   stat('orders','check','green',T('तैयार','Ready for handover'),queue?.ready,T('पिकअप और डिलीवरी','Pickup and delivery')):'');
 const money=(route,ic,title,n)=>dashboardLink(route)?'<button type="button" data-act="navigate" data-args="'+E(JSON.stringify({id:route}))+'"><span class="money-ic">'+A.icon(ic)+'</span><span><small>'+title+'</small><strong>'+E(Number.isSafeInteger(n)?A.moneyPaise(n):'—')+'</strong></span></button>':'';
 const strip=A.can('finance')&&dashboardLink('daily-book')?money('daily-book','chart',T('आज की बिक्री','Today’s sales'),finance?.sales)+
  money('daily-book','wallet',T('दर्ज जमा','Recorded inflows'),finance?.inflow)+
  (hotel&&A.can('perm:folios')?money('guest-bills','receipt',T('कमरों का बाकी','In-house dues'),beds?.outstanding):''):'';
 const animate=motionScope!==key&&(!hotel||beds);
 if(animate)motionScope=key;
 const jobs=priorityHome(hotel,food);
 const desk=jobs||orders?'<section class="ops-panel"><div class="ops-panel-heading"><h2>'+T('आज के काम','Today’s activity')+'</h2></div>'+
  (orders&&hotel?stat('orders','orders','blue',T('चालू ऑर्डर','Active orders'),queue?.total,T('ऑर्डर देखें','View orders')):'')+jobs+'</section>':'';
 return '<div class="ops-overview'+(animate?' welcome-motion':'')+'">'+hero+overviewStatus()+(quick?'<div class="ops-head-actions">'+quick+'</div>':'')+'</div>'+
  (cards?'<div class="ops-stat-grid">'+cards+'</div>':'')+(strip?'<div class="ops-money-strip">'+strip+'</div>':'')+
  '<div class="ops-main-grid">'+boardPanel(beds,pct)+desk+'</div></div>';
}
function dailyPanel(){

 const beds=dashboardLink('hotel')?A.deskRooms?.():null;
 const quick=[['hotel','bed'],['room-service','bell'],['reservations','calendar'],['expense-entry','plus'],['reports','chart']].map(([id,ic])=>jump(id,ic)).join('');
 const notes=A.s.inbox.filter(x=>!x.read&&x.route&&dashboardLink(x.route)).slice(0,4);
 const alerts=notes.map(n=>nav(n.title,n.route,{},'desk-notice','bell')).join('');
 const actions=A.btn(pendingOverview?T('लोड हो रहा है…','Loading…'):T('बाकी काम देखें','Check open tasks'),'priority-read',{},'ghost','refresh');
 const finance=dashboardLink('daily-book')&&A.can('finance')?A.deskLedger?.():null;
 const sources=[T('होटल','Hotel'),'POS',T('ऑनलाइन','Online')];
 const channels=A.s.mode==='hotel'?[0]:A.s.mode==='restaurant'?[1,2]:[0,1,2];
 const highest=finance?Math.max(1,...channels.map(i=>Math.abs(finance.totals[i]))):1;
 const chart=finance?'<section><h2>'+T('आज की बिक्री','Sales overview')+'</h2><div class="desk-bars">'+channels.map(i=>{
  const n=finance.totals[i];
  return '<div><span>'+E(sources[i])+'</span><div class="desk-track"><i style="width:'+Math.min(100,Math.abs(n)*100/highest)+'%"></i></div><b>'+E(A.moneyPaise(n))+'</b></div>';
 }).join('')+'</div></section>':'';
 const attention=alerts?'<section><h2>'+T('ध्यान दें','Needs attention')+'</h2><div class="desk-notices">'+alerts+'</div></section>':'';
 return operationsHome(beds,finance)+
 (quick?'<div class="desk-shortcuts">'+quick+'</div>':'')+
 (chart||attention?'<div class="desk-insights">'+chart+attention+'</div>':'')+
 '<div class="desk-work"><p class="desk-day">'+T('कारोबारी दिन · सुबह 11 से अगली सुबह 11','Business day · 11 AM to 11 AM next day')+'</p>'+actions+'</div>';
}
register('home','Owner workspace','', 'home','home',()=>{
const hasHotel=A.s.mode!=='restaurant',hasRestaurant=A.s.mode!=='hotel';let html=dailyPanel();
html+='<div class="home-actions"'+(!(hasHotel&&hasRestaurant)?' style="grid-template-columns:1fr;max-width:850px"':'')+'>';
if(hasHotel)html+='<div class="home-column"><div class="column-label">'+E(T('होटल','HOTEL'))+'</div>'+homeTile('Room Status',T('खाली कमरे और चेकआउट','Rooms and checkout'),'hotel','bed','hotel','green','')+homeTile('Check-in',T('नए मेहमान की एंट्री','Register a guest'),'checkin','user','guest','green','')+'</div>';
if(hasRestaurant)html+='<div class="home-column"><div class="column-label">'+E(T('रेस्टोरेंट','RESTAURANT'))+'</div>'+homeTile('New POS Bill',T('नया बिल बनाएं','Create a bill'),'new-bill','pos','pos','emphasis','')+homeTile('Daily Book',T('बिक्री और भुगतान','Sales and payments'),'daily-book','document','book','','')+'</div>';
if(!hasRestaurant)html+='<div class="home-column"><div class="column-label">'+E(T('हिसाब','ACCOUNTS'))+'</div>'+homeTile('Guest Bills',T('कमरे के बिल और बाकी राशि','Guest bills and balance'),'guest-bills','receipt','book')+homeTile('Daily Book',T('आज का हिसाब','Daily accounts'),'daily-book','document','book')+'</div>';
html+='</div>';
if(hasHotel&&dashboardLink('guest-register'))html+='<div class="register-strip">'+A.icon('document')+'<div><h2>Hotel Register</h2><p>'+E(T('मेहमानों की एंट्री','Guest records'))+'</p></div>'+nav(T('रजिस्टर खोलें','Open register'),'guest-register',{},'secondary','document')+'</div>';
if(A.can('expenseEntry')&&!A.can('finance'))html+='<div class="guide-callout"><div><h3>Reception quick entry</h3><p>खर्च दर्ज करें; financial history अलग अनुमति से खुलती है।</p></div>'+nav('Expense entry','expense-entry',{},'primary','plus')+'</div>';return html;
});
register('more','सभी काम','','home','more',()=>'<div class="toolbar">'+F(T('काम खोजें','Find a task'),'moreSearch','',{placeholder:T('जैसे स्टाफ, बिल','e.g. staff, bills'),input:'more-search'})+'</div><div id="more-results" class="more-grid">'+renderMore('')+'</div>');
function renderMore(q){return menus.map(m=>{const items=visibleMenu(m).filter(x=>!q||[...x,...(names[x[0]]||[])].join(' ').toLowerCase().includes(q.toLowerCase()));return items.length?'<section class="menu-card"><h2>'+E(A.s.uiLanguage==='en'?({'होटल और मेहमान':'Hotel & guests','रेस्टोरेंट और POS':'Restaurant & POS','हिसाब और भुगतान':'Accounts & payments','स्टॉक और टीम':'Stock & staff','मालिक का नियंत्रण':'Settings','डेटा':'Data'}[m.title]||m.title):m.title)+'</h2>'+items.map(x=>'<button class="menu-item" type="button" data-act="navigate" data-args="'+E(JSON.stringify({id:x[0]}))+'">'+A.icon(x[3])+'<span><strong>'+E(routeName(x[0],x[1]))+'</strong></span>'+A.icon('down')+'</button>').join('')+'</section>':'';}).join('')||A.empty(T('काम नहीं मिला','No tasks found'),T('दूसरा नाम लिखें।','Try another name.'));}
A.on('more-search',({value})=>{document.getElementById('more-results').innerHTML=renderMore(value);});
A.on('global-search',()=>{A.modal({title:T('सभी पेज','All pages'),subtitle:T('पेज या काम का नाम लिखें।','Find a page or a task.'),body:F('Search','globalSearch','',{placeholder:'Check-in, cashbook, staff...',input:'search-results'})+'<div id="search-results" class="search-results">'+searchResults('')+'</div>'});document.querySelector('[name=globalSearch]')?.focus();});
function searchResults(q){const all=Object.entries(A.routes).filter(([id,r])=>dashboardLink(id)&&!['loading-state','empty-state','offline-state'].includes(id)&&(!q||(id+' '+r.title+' '+r.subtitle+' '+(names[id]||[]).join(' ')).toLowerCase().includes(q.toLowerCase())));return all.map(([id,r])=>'<button class="search-hit" type="button" data-act="navigate" data-args="'+E(JSON.stringify({id}))+'">'+A.icon(r.icon)+'<div><strong>'+E(itemTitle(id))+'</strong><small>'+E(groupName(r.section))+'</small></div></button>').join('')||A.empty(T('कोई काम नहीं मिला','No tasks found'),T('दूसरा नाम लिखें।','Try another name.'));}
A.on('search-results',({value})=>{document.getElementById('search-results').innerHTML=searchResults(value);});
register('settings','Settings','','settings','settings',()=>'<div class="grid cols-2"><div class="setting-list">'+settingLink('Property profile','नाम, address, logo और vegetarian declaration','property-profile','hotel')+settingLink('Business modules','कौन से काम और navigation दिखें','business-modules','more')+settingLink('Operating hours & delivery','Opening hours और delivery areas','operating-hours','clock')+settingLink('Hotel rules','Checkout time, day-use और housekeeping','hotel-settings','bed')+settingLink('Billing & receipt','GST details, numbering और print preview','billing-settings','receipt')+'</div><div class="setting-list">'+settingLink('Staff access','Entry और finance की अलग अनुमति','access-settings','shield')+settingLink('Notifications','Order, guest और low-stock alerts','notification-settings','bell')+settingLink('Plan & usage','Plan, limits और payment receipts','subscription','spark')+settingLink('Connections','Channels, payment और printer setup','integrations','link')+settingLink('Language / भाषा','Hindi / English','language-settings','globe')+settingLink('Account & data','Account, exports और access','account-settings','user')+'</div></div>','settings');
register('property-profile','प्रॉपर्टी की जानकारी','अपनी पहचान और contact details एक जगह रखें।','settings','hotel',()=>P('Business profile','<form data-form="save-property"><div class="form-grid">'+F('प्रॉपर्टी का नाम','name',A.s.property.name,{required:true})+F('शहर','city',A.s.property.city,{required:true})+F('पूरा address','address',A.s.property.address,{type:'textarea'})+F('Contact number','phone',A.s.property.phone,{type:'tel',placeholder:'10 digit mobile'})+F('Email','email',A.s.property.email,{type:'email'})+F('Logo चुनें','logo','',{type:'file',accept:'image/*',change:'logo-preview'})+'<div class="span-2" id="property-logo-preview">'+(A.s.property.logo?'<img src="'+E(A.s.property.logo)+'" alt="Property logo" style="max-height:100px">':'')+'</div>'+F('Pure vegetarian property','pureVeg',A.s.property.pureVeg,{type:'checkbox',hint:'Menu की हर dish की dietary setting भी सही रखें।'})+'</div><div class="form-actions"><button type="submit" class="btn primary">Profile सेव करें</button></div></form>'),'settings');
A.on('logo-preview',(_,el)=>{const f=el.files?.[0];if(!f)return;if(!f.type.startsWith('image/')||f.size>2*1024*1024)return A.toast('2MB तक की image चुनें');const r=new FileReader();r.onload=()=>{A._logo=r.result;document.getElementById('property-logo-preview').innerHTML='<img src="'+E(r.result)+'" alt="Selected logo preview" style="max-height:100px">';};r.readAsDataURL(f);});
register('business-modules','कारोबार के अनुसार workspace','जो काम आप करते हैं, वही navigation और options दिखें।','settings','more',()=>P('Business type','<div class="segmented-cards">'+[['hybrid','Hotel + Restaurant','एक साथ hotel और restaurant','hotel'],['hotel','Only Hotel','Rooms, guests और optional room service','bed'],['restaurant','Only Restaurant','POS, orders, menu और tables','food']].map(([id,t,d,ic])=>'<button class="choice-card '+(A.s.mode===id?'active':'')+'" type="button" data-act="mode-select" data-args="'+E(JSON.stringify({value:id}))+'">'+A.icon(ic)+'<strong>'+t+'</strong><p>'+d+'</p></button>').join('')+'</div>')+'<div style="height:20px"></div>'+P('काम के modules','<form data-form="save-modules">'+F('Housekeeping','housekeeping',A.s.settings.housekeeping,{type:'checkbox',hint:'OFF करने पर Cleaning state और queue छिपेगी।'})+F('Room service','roomService',A.s.settings.roomService,{type:'checkbox',hint:'Hotel-only mode में भी कमरे पर POS bill जोड़ें।'})+F('Table service','tables',A.s.settings.tables,{type:'checkbox'})+F('Inventory','inventory',A.s.settings.inventory,{type:'checkbox'})+'<div class="form-actions"><button class="btn primary" type="submit">Modules सेव करें</button></div></form>'),'settings');
register('operating-hours','खुलने का समय और delivery','खुले रहने का समय, online order pause और delivery areas।','settings','clock',()=>'<div class="grid cols-2">'+P('Opening hours','<form data-form="save-hours"><div class="form-grid">'+F('खुलने का समय','open',A.s.hours.open,{type:'time',required:true})+F('बंद होने का समय','close',A.s.hours.close,{type:'time',required:true})+'</div><div class="chips">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>'<label class="chip"><input type="checkbox" name="days" value="'+d+'"'+(A.s.hours.days.includes(d)?' checked':'')+'>'+d+'</label>').join('')+'</div>'+F('Bite online orders चालू','online',A.s.hours.online,{type:'checkbox',hint:'Pause करने पर नई online requests रुकती हैं।'})+'<div class="form-actions"><button class="btn primary" type="submit">समय सेव करें</button></div></form>')+P('Delivery areas','<div class="record-list">'+A.s.serviceZones.map((z,i)=>'<div class="record"><div class="record-main"><div class="record-title">PIN '+E(z.pin)+'</div><div class="record-meta">Delivery '+money(z.fee)+' · Minimum '+money(z.min)+'</div></div>'+btn('Edit','zone-edit',{index:i},'small','edit')+btn('Remove','zone-remove',{index:i},'ghost')+'</div>').join('')+'</div>',btn('Area जोड़ें','zone-edit',{},'secondary','plus'))+'</div>','settings');
A.on('zone-edit',({index})=>{const z=A.s.serviceZones[index]||{pin:'',fee:30,min:199};A._zoneIndex=index;A.modal({title:'Delivery area',body:'<form data-form="save-zone"><div class="form-grid">'+F('PIN code','pin',z.pin,{required:true,pattern:'[0-9]{6}',inputmode:'numeric'})+F('Delivery fee','fee',z.fee,{type:'number',min:0,required:true})+F('Minimum order','min',z.min,{type:'number',min:0,required:true})+'</div>'+footer()+'</form>'});});
register('hotel-settings','होटल के नियम','समय और room-readiness का एक साझा नियम रखें।','settings','bed',()=>P('Stay & business day','<form data-form="save-hotel-settings"><div class="form-grid">'+F('Standard check-in','checkinTime',A.s.settings.checkinTime,{type:'time',required:true})+F('Standard checkout','checkoutTime',A.s.settings.checkoutTime,{type:'time',required:true})+F('Business day शुरू','businessStart',A.s.settings.businessStart,{type:'time',required:true,hint:'रिपोर्ट में दिन की सीमा इसी policy से बनती है।'})+F('Day-use booking की अनुमति','dayUse',A.s.settings.dayUse!==false,{type:'checkbox',hint:'आने और जाने की एक तारीख, अलग समय।'})+F('Checkout के बाद housekeeping','housekeeping',A.s.settings.housekeeping,{type:'checkbox'})+'</div>'+A.note('Check-in पर agreed rent और हर कमरे के मेहमान बदले जा सकते हैं।')+'<div class="form-actions"><button class="btn primary" type="submit">होटल नियम सेव करें</button></div></form>'),'settings');
register('billing-settings','Billing और receipt','Tax, bill numbering और print का रूप एक ही जगह।','settings','receipt',()=>'<div class="grid cols-2">'+P('Billing rules','<form data-form="save-billing"><div class="form-grid">'+F('Invoice prefix','invoicePrefix',A.s.settings.invoicePrefix,{required:true,pattern:'[A-Za-z0-9-]{1,12}'})+F('GSTIN','gstin',A.s.property.gstin,{placeholder:'अगर लागू हो'})+F('GST applicable','gst',A.s.settings.gst,{type:'checkbox',hint:'अपने कारोबार पर लागू rate भरें; यह tax सलाह नहीं है।'})+F('Room tax %','roomTax',A.s.settings.roomTax,{type:'number',min:0,max:100,step:0.01})+F('Food tax %','foodTax',A.s.settings.foodTax,{type:'number',min:0,max:100,step:0.01})+F('Receipt format','invoiceSize',A.s.settings.invoiceSize,{type:'select',options:['80mm','A4']})+F('Receipt footer','receiptFooter',A.s.settings.receiptFooter,{type:'textarea'})+'</div><div class="form-actions"><button class="btn primary" type="submit">Billing सेव करें</button></div></form>')+P('Receipt preview','<div class="receipt-preview" style="max-width:320px;margin:auto;text-align:center;border:1px dashed #b8c8c2;padding:26px;background:#fbfcfb"><h2>'+E(A.s.property.name)+'</h2><p class="small muted">Sample receipt · '+E(A.s.settings.invoicePrefix)+'-DEMO</p><div class="divider"></div><div class="spread"><span>Masala chai × 2</span><strong>₹60</strong></div><div class="divider"></div><div class="spread"><strong>Total</strong><strong>₹60</strong></div><p class="small muted" style="margin-top:20px">'+E(A.s.settings.receiptFooter)+'</p></div><div class="form-actions">'+btn('Test print','test-printer',{},'secondary','print')+'</div>')+'</div>','settings');
A.on('test-printer',()=>A.print('BITE · Sample print','<h2>'+E(A.s.property.name)+'</h2><p>यह printer layout test है।</p><table><tr><th>Item</th><th>Qty</th><th>Amount</th></tr><tr><td>Masala chai</td><td>2</td><td>₹60</td></tr></table><h3>Total ₹60</h3><p>'+E(A.s.settings.receiptFooter)+'</p>'));
register('access-settings','कर्मचारी की अनुमति','Guest entry, expense entry और financial reports के अलग controls।','settings','shield',()=>P('Role permissions','<form data-form="save-permissions"><div class="table-wrap"><table class="data-table permission-grid"><thead><tr><th>काम</th><th>Owner</th><th>Reception</th><th>Accountant</th></tr></thead><tbody>'+[['guestEntry','Guest check-in / entry'],['expenseEntry','Expense entry only'],['pos','POS bill entry और receipt'],['orders','Online order operations'],['menu','Menu / price editing'],['finance','Guest bills, collections और reports'],['staff','Staff, attendance और salary'],['settings','Settings और permissions']].map(([k,l])=>'<tr><td>'+E(l)+'</td><td>'+B('Allowed','green')+'</td>'+['reception','accountant'].map(role=>'<td><input aria-label="'+E(role+' '+l)+'" type="checkbox" name="'+role+'_'+k+'"'+(A.s.permissions[role]?.[k]?' checked':'')+'></td>').join('')+'</tr>').join('')+'</tbody></table></div><div class="form-actions">'+btn('Reception preview','preview-role',{role:'reception'},'secondary')+'<button class="btn primary" type="submit">Permissions सेव करें</button></div></form>')+A.note('Staff permissions registered account पर लागू होती हैं।'),'settings');
register('notification-settings','सूचनाएँ','जो ज़रूरी है उसी की सूचना मिले।','settings','bell',()=>P('Notification preferences','<form data-form="save-notifications">'+F('All notifications','notifications',A.s.settings.notifications,{type:'checkbox'})+F('New order sound','sound',A.s.settings.sound,{type:'checkbox'})+F('Bite order alerts','orderAlerts',A.s.settings.orderAlerts,{type:'checkbox'})+F('Guest arrival / checkout','guestAlerts',A.s.settings.guestAlerts,{type:'checkbox'})+F('Payments and pending receipts','paymentAlerts',A.s.settings.paymentAlerts,{type:'checkbox'})+F('Low-stock alerts','lowStock',A.s.settings.lowStock,{type:'checkbox'})+'<div class="form-actions">'+btn('Demo alert देखें','sample-alert',{},'secondary','bell')+'<button class="btn primary" type="submit">Preferences सेव करें</button></div></form>'),'settings');
register('notifications','Notifications','हर सूचना से उसके सही record तक पहुँचें।','settings','bell',()=>P('Inbox','<div class="record-list">'+A.s.inbox.map(n=>'<div class="record"><div class="record-main"><div class="row"><strong>'+E(n.title)+'</strong>'+(!n.read?B('New','orange'):'')+'</div><p class="small muted" style="margin-top:5px">'+E(n.body)+'</p></div>'+btn('खोलें','notification-open',{id:n.id},'secondary')+'</div>').join('')+'</div>',btn('सब पढ़ा हुआ','notifications-read',{},'ghost')));
register('account-settings','Account और data','अपना account और authorized records देखें।','settings','user',()=>'<div class="grid cols-2">'+P('Owner preferences','<div class="detail-grid"><div class="detail-item"><small>Display name</small><strong>Gaurav Joshi</strong></div><div class="detail-item"><small>Workspace</small><strong>'+E(labelMode())+'</strong></div></div><div class="divider"></div>'+F('Interface guidance','language',A.s.settings.language,{type:'select',options:[{value:'hi',label:'हिंदी + familiar English labels'}]})+A.note('BITE का यह preview आसान हिंदी में बनाया गया है।'))+P('Data & access','<div class="setting-list">'+settingLink('Export / restore demo','अपने trial records की local file','data-tools','download')+settingLink('Staff access','Role permissions और simulation','access-settings','shield')+settingLink('Bank / business change request','जाँच के साथ request timeline','change-requests','document')+'</div>')+'</div>');
register('change-requests','Business change requests','महत्त्वपूर्ण बदलाव को request, review और history के साथ देखें।','settings','document',()=>P('Requests',(A.s.changeRequests||[]).length?'<div class="record-list">'+A.s.changeRequests.map(x=>'<div class="record"><div class="record-main"><strong>'+E(x.type)+'</strong><p class="small muted">'+E(x.note)+'</p></div>'+B(x.status,'orange')+btn('Timeline','request-detail',{id:x.id},'secondary')+'</div>').join('')+'</div>':A.empty('अभी कोई request नहीं','Business name, bank account या verification detail बदलने का review flow।',btn('नई request','request-new',{},'primary','plus')),btn('नई request','request-new',{},'secondary','plus')),'settings');
const plans={};
let subTab='overview';
register('subscription','Plan और usage','क्या शामिल है, कितना इस्तेमाल हुआ और भुगतान का पूरा record।','settings','spark',()=>{
const s=A.s.subscription,p=plans[s.plan],period=s.period||'yearly';const tabs=A.tabs([{value:'overview',label:'My plan'},{value:'plans',label:'Compare plans'},{value:'usage',label:'Usage'},{value:'history',label:'Billing history'}],subTab,'sub-tab');let body='';
if(subTab==='overview')body='<div class="grid cols-2">'+P('आपका plan','<div class="spread"><div><div class="eyebrow">CURRENT PREVIEW PLAN</div><h2>'+(p?p.name:'Trial')+'</h2></div>'+B(s.cancelAtEnd?'Ends at period end':'Active demo','green')+'</div><p class="muted small" style="margin-top:14px">'+(s.started?'Demo activated '+A.date(s.started):'Sample trial workspace · real billing connected नहीं है')+'</p><div class="divider"></div><div class="detail-grid"><div class="detail-item"><small>POS allowance</small><strong>'+(s.billsLimit==null?'Unlimited':s.billsLimit.toLocaleString('en-IN'))+' bills</strong></div><div class="detail-item"><small>Rooms</small><strong>'+s.roomLimit+' तक</strong></div></div><div class="form-actions">'+btn('Plan बदलें','sub-tab',{value:'plans'},'primary')+(p?btn(s.cancelAtEnd?'Renewal चालू करें':'Renewal बंद करें','sub-renewal',{},'secondary'):'')+'</div>')+P('इस अवधि का इस्तेमाल','<div class="spread"><strong>POS bills</strong><span>'+s.billsUsed+' / '+(s.billsLimit==null?'Unlimited':s.billsLimit)+'</span></div><div class="progress-track"><div class="progress-fill" style="width:'+(s.billsLimit==null?0:Math.min(100,s.billsUsed/s.billsLimit*100))+'%"></div></div><p class="small muted">Demo में bill issue करने पर count बढ़ेगा; reprint से नहीं।</p><div class="divider"></div>'+(s.plan==='starter'?btn('₹199 · 500 extra bills','sub-recharge',{},'secondary','plus'):A.note(s.plan==='trial'?'Trial: 30 दिन और 300 POS bills का sample. Paid Starter में extra packs मिलते हैं।':'इस plan में POS bills unlimited हैं।'))+A.note('यह file plan और payment result का preview दिखाती है। कोई असली charge नहीं होता।'))+'</div>';
if(subTab==='plans')body='<div class="toolbar">'+A.tabs([{value:'yearly',label:'Yearly'},{value:'monthly',label:'Monthly'}],period,'sub-period')+'<span class="muted small">सभी checkout demo हैं</span></div><div class="plan-grid">'+Object.entries(plans).map(([id,p])=>{const price=p[period];return '<section class="plan-card '+(id==='starter'?'featured':'')+'"><h2>'+p.name+'</h2>'+(id===s.plan?B('Current demo plan','green'):id==='starter'?B('Small business','orange'):'')+'<div class="plan-price">'+(price?money(price):'Yearly only')+'</div><p class="small muted">'+(price?'पूरी demo payable amount / '+(period==='yearly'?'year':'month'):'Starter annual plan चुनें')+'</p><ul>'+p.features.map(f=>'<li>'+E(f)+'</li>').join('')+'</ul>'+btn(price?'Checkout preview':'Yearly देखें',price?'sub-checkout':'sub-period',price?{id,period}:{value:'yearly'},id==='starter'?'primary':'secondary')+'</section>';}).join('')+'</div>'+A.note('Prices और limits मौजूदा BITE catalog से लिए गए हैं। यह checkout केवल interactive demo है।');
if(subTab==='usage')body='<div class="metrics">'+A.metric('POS bills issued',s.billsUsed,'Current demo period')+A.metric('Bills remaining',(s.billsLimit==null?'Unlimited':Math.max(0,s.billsLimit-s.billsUsed)),'Reprints / guest-room charges do not count')+A.metric('Room allowance',s.roomLimit,'Configured plan limit')+A.metric('Extra bill packs',s.packs||0,'500 bills per demo pack')+'</div>'+P('Usage log','<div class="record-list">'+A.s.sales.slice(-12).reverse().map(x=>'<div class="record"><div class="record-main"><strong>'+E(x.sourceId)+'</strong><div class="record-meta">'+A.date(x.day)+' · '+E(x.source)+'</div></div>'+B('Issued once','green')+'</div>').join('')+'</div>',btn('Export usage','usage-export',{},'secondary','download'));
if(subTab==='history')body=P('Plan payments',s.history.length?'<div class="record-list">'+s.history.map(x=>'<div class="record"><div class="record-main"><div class="record-title">'+E(x.name)+'</div><div class="record-meta">'+A.date(x.date)+' · '+E(x.id)+'</div></div><strong>'+money(x.amount)+'</strong>'+B(x.status,x.status==='Paid demo'?'green':'orange')+btn('Receipt','sub-receipt',{id:x.id},'secondary')+'</div>').join('')+'</div>':A.empty('अभी demo payment नहीं है','Plan चुनकर पूरा checkout और receipt flow देखें।',btn('Plan देखें','sub-tab',{value:'plans'},'primary')));
return tabs+body;
},'settings');
const connections=[{id:'cashfree',name:'Cashfree',type:'Payment gateway',desc:'Checkout, pending status, webhook confirmation और refund references.',steps:['Merchant verification','Server credentials और callback URL','Signed webhook verification','Test order, pending status और refund review']},{id:'whatsapp',name:'WhatsApp',type:'Bill sharing',desc:'Recipient review, bill attachment और consent के साथ share.',steps:['Guest contact review','Invoice / receipt attachment','Message preview','Owner द्वारा share confirmation']},{id:'zomato',name:'Zomato',type:'Marketplace channel',desc:'Menu mapping, order queue और settlement mapping का प्रस्तावित flow.',steps:['Partner eligibility और access','Menu item/category mapping','Order/status mapping','Settlement reconciliation rehearsal']},{id:'swiggy',name:'Swiggy',type:'Marketplace channel',desc:'Owner-authorized channel setup और menu sync का प्रस्तावित flow.',steps:['Partner access','Item availability mapping','Order flow review','Payment/source reconciliation']},{id:'printer',name:'Receipt printer',type:'Hardware',desc:'80mm या A4 receipt, print test और reprint flow.',steps:['Receipt size चुनें','Device pairing / browser print','Test receipt','Failed print के लिए reprint']},{id:'export',name:'Accounting export',type:'Data transfer',desc:'Period चुनकर source-wise CSV की जाँच और download.',steps:['Period and transaction type','Preview column mapping','Export file','External import independently verify']}];
register('integrations','Connections','Channels और hardware के setup को step-by-step देखें।','settings','link',()=>'<div class="grid cols-2">'+connections.map(x=>'<div class="channel-card"><div class="channel-logo">'+E(x.name.slice(0,1))+'</div><div><div class="spread"><h3>'+E(x.name)+'</h3>'+B(A.s.connectionPreviews[x.id]?'Setup reviewed':'Not connected','gray')+'</div><div class="eyebrow" style="font-size:10px;margin-top:6px">'+E(x.type)+'</div><p>'+E(x.desc)+'</p>'+btn('Setup preview','connection-open',{id:x.id},'secondary','settings')+'</div></div>').join('')+'</div>'+A.note('इन cards में connection के prerequisites और setup notes हैं। वास्तविक provider status संबंधित service से verify होता है।'),'settings');
register('support','Help & Support','समस्या लिखें, उसके steps जोड़ें और ticket की स्थिति देखें।','settings','help',()=>'<div class="grid cols-2">'+P('आपके tickets',A.s.supportTickets.length?'<div class="record-list">'+A.s.supportTickets.map(t=>'<div class="record"><div class="record-main"><div class="record-title">'+E(t.subject)+'</div><div class="record-meta">'+E(t.id)+' · '+A.date(t.date)+'</div></div>'+B(t.status,t.status==='Resolved'?'green':'orange')+btn('खोलें','ticket-open',{id:t.id},'secondary')+'</div>').join('')+'</div>':A.empty('अभी कोई ticket नहीं','समस्या को module और steps के साथ दर्ज करें।'),btn('नया ticket','ticket-new',{},'primary','plus'))+P('Quick help','<div class="setting-list">'+settingLink('Check-in से checkout','पूरी guest journey चलाएँ','checkin','bed')+settingLink('Bill और payment','POS का अगला step देखें','new-bill','pos')+settingLink('Cash mismatch','Drawer count और variance review','cashbook','wallet')+'</div>')+'</div>');
register('audit-log','Activity history','बदलाव, actor और कारण का क्रम।','settings','history',()=>P('Recorded actions',A.s.audit.length?'<div class="record-list">'+A.s.audit.map(x=>'<div class="audit-item"><div class="spread"><strong>'+E(x.action)+'</strong>'+B(x.actor,'gray')+'</div><p>'+E(x.detail)+'</p><small>'+E(x.entity)+' · '+new Date(x.time).toLocaleString('en-IN')+'</small></div>').join('')+'</div>':A.empty('अभी कोई बदलाव नहीं','एक bill, purchase या setting सेव करें; action history यहाँ जुड़ेगी।'),btn('Export history','audit-export',{},'secondary','download')),'settings');
register('data-tools','Data exports','अपने authorized records export करें।','settings','download',()=>'<div class="grid cols-2">'+P('Export / restore','<p class="muted">यह HTML आपके इसी browser में demo records रखता है।</p><div class="form-actions">'+btn('Demo backup डाउनलोड','backup-export',{},'primary','download')+'</div><div class="divider"></div><form data-form="backup-import">'+F('इस preview का JSON backup चुनें','backup','',{type:'file',accept:'.json,application/json',required:true})+'<div class="form-actions"><button class="btn secondary" type="submit">Restore review</button></div></form>')+P('फिर से शुरू करें','<p class="muted">सभी बनाए हुए demo records हटाकर मूल example data वापस लाएँ।</p><div class="form-actions">'+btn('Reset demo data','demo-reset',{},'danger','refresh')+'</div>'+A.note('Reset सिर्फ इस HTML के sample data पर असर डालता है।'))+'</div>','settings');
register('language-settings','Language / भाषा','','settings','globe',()=>P('Language / भाषा','<form data-form="save-interface-language">'+F('Language / भाषा','language',A.s.uiLanguage||'hi',{type:'select',options:[{value:'hi',label:'आसान हिंदी'},{value:'en',label:'English'}]})+'<p class="muted small">'+E(T('Owner इंटरफ़ेस की भाषा बदलें। कुछ अंदरूनी और पुराने स्क्रीन के संदेश अभी अनुवादित नहीं हैं। पसंद इस डिवाइस पर सेव होगी।','Change the Owner interface language. Some inner and legacy screen messages are not yet translated. Your choice is saved on this device.'))+'</p>'+footer('Save / सेव करें')+'</form>'),'settings');
function mainNav(){const items=[['home',T('होम','Home'),'home']];if(A.s.mode!=='restaurant')items.push(['hotel',T('होटल','Hotel'),'hotel']);if(A.s.mode!=='hotel'){items.push(['orders',T('ऑर्डर','Orders'),'orders']);items.push(['pos','POS','pos']);}items.push(['more',T('और','More'),'more']);return items;}
function activeNav(){const r=A.routes[A.view];if(A.view==='home')return 'home';if(r?.section==='hotel')return 'hotel';if(['orders','order-detail'].includes(A.view))return 'orders';if(r?.section==='restaurant'&&['pos','new-bill','pos-history','bill-detail','held-bills','pos-historical','restaurant-reports'].includes(A.view))return 'pos';return 'more';}
return window.BiteOwnerProfessionalSettings(A,{sidePanel,deskTools,plans,getSubTab:()=>subTab,setSubTab:value=>{subTab=value;},mainNav,activeNav,labelMode,groups,routeName,groupName});
});
