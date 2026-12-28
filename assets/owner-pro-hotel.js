/* Exact approved BITE hotel presentation, backed by authenticated canonical APIs.
 * Reference SHA256 52b67593964e882809486132a6d906211de18e0cb67c65385581ff017097176b.
 * No sample records, browser ledger or role simulator. */
(function(root){
'use strict';
root.BiteOwnerProfessional.register('hotel',function(A){
const document=A.dom;
const H=A.s.hotel||(A.s.hotel={rooms:[],guests:[],stays:[],groups:[],invoices:[],tasks:[],service:[],members:[],filters:{boardView:'grid',status:'all',floor:'all',query:'',date:A.today,resStatus:'active',resQuery:'',resFrom:A.today,resTo:new Date(Date.parse(A.today+'T00:00:00Z')+30*86400000).toISOString().slice(0,10),registerStatus:'all',registerQuery:'',registerFrom:A.today,registerTo:A.today,housekeeping:'open',service:'active'},draft:null,checkout:null,selectedRoom:null,selectedStay:null,folioPayer:'all',clock:'12:30'});
'use strict';
const e=A.e, m=n=>canHotelFinance()&&Number.isSafeInteger(n)?A.moneyPaise(n):'—', b=A.btn.bind(A), nav=A.nav.bind(A), field=A.field.bind(A);
const uiText=label=>e(A.localize(label));
const T=(hi,en)=>A.s.uiLanguage==='en'?en:hi;
let day=A.today;
let guestFoodRows=[],guestFoodUnavailable=false,guestAssistanceRows=[],guestServiceEnabled=false,guestServiceUnavailable=false,manualFoodDraft=null;
const paise=v=>Math.round((Number(v)||0)*100), rupees=v=>Math.round(Number(v)||0)/100;
const addDays=(d,n)=>{const t=new Date(d+'T12:00:00');t.setDate(t.getDate()+n);return t.toISOString().slice(0,10);};
const nights=(a,z)=>Math.max(1,Math.round((new Date(z+'T12:00:00')-new Date(a+'T12:00:00'))/86400000));
function stayLength(arrival,departure){
 const count=nights(arrival,departure);
 return count+' '+T('रात',count===1?'night':'nights');
}
const stamp=()=>new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'});
const escArgs=o=>e(JSON.stringify(o||{}));
const gName=id=>guest(id)?.name||'Guest';
const avatarSegments=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
function guestInitials(name){const words=String(name||'').trim().split(/\s+/u).filter(Boolean),first=word=>{const value=String(word||'').replace(/^[^\p{L}\p{N}]+/u,'').toLocaleUpperCase();return avatarSegments?[...avatarSegments.segment(value)][0]?.segment||'':[...value][0]||'';};return [words[0],...(words.length>1?[words.at(-1)]:[])].map(first).join('')||'?';}
function guestAvatar(name){return `<span class="h-avatar" aria-hidden="true">${e(guestInitials(name))}</span>`;}
function room(id){return H.rooms.find(x=>x.id===String(id));}
function guest(id){return H.guests.find(x=>x.id===id);}
function stay(id){return H.stays.find(x=>x.id===id);}
// The room board only groups its current authorized snapshot for the duration of a synchronous render.
let boardStays=null;
function roomCandidates(id){return boardStays?(boardStays.get(id)||[]):H.stays;}
function active(roomId){return roomCandidates(String(roomId)).find(x=>x.status==='inhouse'&&x.roomId===String(roomId));}
const hk=()=>A.s.settings.housekeeping!==false;
const stateLabel=s=>({occupied:'मेहमान हैं',ready:'तैयार',reserved:'आने वाले',cleaning:'सफाई बाकी',blocked:'बंद',inhouse:'ठहरे हुए',checkedout:'चेकआउट पूरा',cancelled:'रद्द',noshow:'नहीं आए'}[s]||s);
const tones=s=>({occupied:'orange',ready:'green',reserved:'blue',cleaning:'gray',blocked:'red',inhouse:'orange',checkedout:'green',cancelled:'red',noshow:'gray'}[s]||'gray');
function inRange(s,from,to){return s.arrival<=to&&s.departure>=from;}
function overlaps(s,a,z,at='12:00',zt='11:00'){const sa=new Date(s.arrival+'T'+(s.arrivalTime||'12:00')),sz=new Date(s.departure+'T'+(s.departureTime||'11:00'));return new Date(a+'T'+at)<sz&&new Date(z+'T'+zt)>sa;}
function canAssign(id,d,exclude=''){const r=room(id);if(!r||r.condition==='blocked')return false;return !H.stays.some(s=>s.id!==exclude&&['inhouse','reserved'].includes(s.status)&&s.roomId===id&&overlaps(s,d.arrival,d.departure,d.arrivalTime,d.departureTime));}
function immediateRoomError(id,d,exclude=''){const r=room(id);if(!r)return T('यह कमरा अब उपलब्ध नहीं है।','This room is no longer available.');if(active(id))return T('कमरा '+roomLabel(id)+' में अभी मेहमान हैं। पहले उनका चेकआउट पूरा करें; तय प्रस्थान समय बीतने से कमरा खाली नहीं होता।','Room '+roomLabel(id)+' is occupied. Check out the guest first; a passed departure time does not make the room vacant.');if(r.condition==='blocked')return T('कमरा '+roomLabel(id)+' रखरखाव के लिए बंद है।','Room '+roomLabel(id)+' is closed for maintenance.');if(hk()&&r.condition==='dirty')return T('कमरा '+roomLabel(id)+' अभी तैयार नहीं है।','Room '+roomLabel(id)+' is not ready yet.');if(!canAssign(id,d,exclude))return T('कमरा '+roomLabel(id)+' की इन तारीखों में दूसरी बुकिंग है।','Room '+roomLabel(id)+' has another booking on these dates.');return '';}
function moveWindow(s){return {arrival:day,arrivalTime:'12:00',departure:s.departure<day?day:s.departure,departureTime:s.departure<=day&&s.departureTime<='12:00'?'23:59':s.departureTime};}
function occupiedNotice(id,message){const current=active(id);A.modal({title:'कमरा अभी उपलब्ध नहीं है',body:A.note(message||immediateRoomError(id,draft(),draft().bookingId),'warning'),footer:current?b('चालू ठहराव खोलें','h-open-stay',{id:current.id},'primary'):b('कमरे देखें','navigate',{id:'hotel',p:{}},'primary')});}
function roomStatus(r,d=H.filters.date){if(r.condition==='blocked')return 'blocked';const live=active(r.id);if(live&&d===day)return 'occupied';const s=roomCandidates(r.id).find(x=>['inhouse','reserved'].includes(x.status)&&x.roomId===r.id&&x.arrival<=d&&x.departure>=d);if(s)return s.status==='reserved'?'reserved':'occupied';if(r.condition==='dirty'&&hk()&&d===day)return 'cleaning';return 'ready';}
function charges(s,payer='all'){return(s?.charges||[]).filter(x=>!x.void&&(payer==='all'||x.payerId===payer));}
function navHotel(current){const links=[['hotel','कमरे'],['reservations','बुकिंग'],['guest-register','मेहमान'],...(canHotelFinance()?[['guest-bills','बिल']]:[]),...(hk()?[['housekeeping','सफाई']]:[]),...(A.s.settings.roomService!==false?[['room-service','रूम सर्विस']]:[]),['hotel-history','पुराने ठहराव']];return `<nav class="h-nav" aria-label="${uiText('होटल के सेक्शन')}">${links.map(([id,label])=>nav(label,id,{},id===current?'primary':'ghost')).join('')}</nav>`;}
function searchField(label,value,action,args={}){return field(label,'q',value,{type:'search',placeholder:label,input:action,args});}
function tag(s){return A.badge(stateLabel(s),tones(s));}
function cell(k,v){return `<div><span>${uiText(k)}</span><strong data-bite-user-value>${v}</strong></div>`;}
function sumRow(k,v,cls=''){return `<div class="h-sum-row ${cls}"><span>${uiText(k)}</span><strong data-bite-user-value>${v}</strong></div>`;}
function tile(title,detail,action,args={},icon='arrow-right'){return `<button type="button" class="h-action-tile" data-act="${action}" data-args="${escArgs(args)}">${A.icon(icon)}<div><strong>${uiText(title)}</strong><span>${uiText(detail)}</span></div></button>`;}
function hist(s){return `<ol class="h-history">${(s.activity||[]).map(x=>`<li><strong>${e(x.title)}</strong><p>${e(x.detail)}<br>${A.date(x.day)} · ${e(x.time||'')}</p></li>`).join('')}</ol>`;}
function summary(s,buttons=true,payer='all'){if(!canHotelFinance())return A.panel('वित्तीय जानकारी',A.note('इस role में bill, payment और जमा की जानकारी छिपी है। मेहमान और कमरे के काम उपलब्ध हैं।'));return `<aside class="h-summary"><div class="h-kicker">${payer==='all'?'ठहराव का हिसाब':e(s.payers.find(x=>x.id===payer)?.name||'Folio')}</div>${sumRow('कमरे का किराया',m(charges(s,payer).filter(x=>x.kind==='room').reduce((n,x)=>n+x.amountPaise,0)))}${sumRow('खाना और अतिरिक्त',m(charges(s,payer).filter(x=>!['room','tax'].includes(x.kind)).reduce((n,x)=>n+x.amountPaise,0)))}${sumRow('लागू टैक्स',m(charges(s,payer).filter(x=>x.kind==='tax').reduce((n,x)=>n+x.amountPaise,0)))}${sumRow('कुल बिल',m(total(s,payer)),'total')}${sumRow('मिल चुके',m(paid(s,payer)))}${sumRow('लेना बाकी',m(due(s,payer)),'due')}${payer==='all'&&held(s)?sumRow('अलग security जमा',m(held(s))):''}${receiptBalance(s)&&payer==='all'?A.note(T('बिल से अधिक जमा '+m(receiptBalance(s))+' · रसीद खोलकर वापसी दर्ज करें।','Overpayment '+m(receiptBalance(s))+' · Open the receipt to record a refund.'),'warning'):''}${buttons?`<div class="actions">${due(s,payer)>0?b(s.customerId?'Guest Khata receipt':'भुगतान दर्ज करें','h-payment',{id:s.id,payer},'primary','wallet'):''}${s.status==='inhouse'?b('चेकआउट की जाँच','h-checkout-start',{ids:[s.id]},'secondary','check'):b('बिल / रसीद देखें','h-invoice',{ids:[s.id]},'secondary','receipt')}</div>`:''}</aside>`;}
function roomCard(r){const status=roomStatus(r),s=H.filters.date===day&&active(r.id)||roomCandidates(r.id).find(x=>x.roomId===r.id&&['reserved','inhouse'].includes(x.status)&&x.arrival<=H.filters.date&&x.departure>=H.filters.date);return `<article class="h-room ${status}"><div class="h-room-top"><div><div class="h-room-number">${e(r.number||r.id)}</div><div class="h-room-type">${e(r.type)} · ${uiText('मंज़िल')} ${e(r.floor)}</div></div>${tag(status)}</div><div class="h-room-guest">${s?guestAvatar(stayGuestName(s)):`<span class="h-avatar" aria-hidden="true">${A.icon(status==='ready'?'check':'bed')}</span>`}<div><strong>${s?e(stayGuestName(s)):uiText(status==='ready'?'अगले मेहमान के लिए तैयार':status==='cleaning'?'तैयार किया जा रहा है':'अभी उपलब्ध नहीं')}</strong><small>${s?`${A.date(s.arrival)} → ${A.date(s.departure)}`:r.notes?e(r.notes):uiText('अगला ठहराव यहाँ शुरू करें')}</small></div></div><div class="h-room-meta"><div><div class="small muted">${uiText(s&&s.status==='inhouse'?'लेना बाकी':'तय किराया / रात')}</div><strong class="amount">${m(s&&s.status==='inhouse'?due(s):r.rate)}</strong></div>${H.filters.date===day&&isLate(s)?A.badge(T('समय पार','Overdue'),'red'):s?.departure===day&&s.status==='inhouse'?A.badge('आज चेकआउट','orange'):s?.groupId?A.badge('Group','blue'):A.badge(A.s.uiLanguage==='en'?`Up to ${r.capacity} guests`:r.capacity+' मेहमान तक','gray')}</div><div class="actions">${b('कमरा खोलें','h-open-room',{id:r.id},'secondary')}${H.filters.date!==day?(s?.status==='reserved'?b('बुकिंग खोलें','h-open-booking',{id:s.id},'primary'):status==='ready'&&H.filters.date>day?b(T('तारीख देखकर बुक करें','Review dates'),'h-booking-new',{roomId:r.id,arrival:H.filters.date},'secondary'):''):status==='ready'?b('चेक-इन','h-start',{roomId:r.id},'primary'):s?.status==='inhouse'?b('बिल देखें','h-open-folio',{id:s.id},'primary'):s?.status==='reserved'?b('बुकिंग खोलें','h-open-booking',{id:s.id},'primary'):b(status==='cleaning'?'काम देखें':'स्थिति बदलें',status==='cleaning'?'h-open-hk':'h-room-status',{id:r.id},'ghost')}</div>${frontActions(r,s,status)}</article>`;}
function timelineBoard(){
 const days=Array.from({length:5},(_,i)=>addDays(H.filters.date,i));
 return `<div class="h-board-scroll" tabindex="0" aria-label="${uiText('5 दिन का कमरा कैलेंडर; अंदर बाएँ दाएँ स्क्रोल करें')}"><div class="h-board"><div class="h-board-head"><div>${uiText('कमरा')}</div>${days.map(d=>`<div>${A.date(d)}${d===day?' · '+uiText('आज'):''}</div>`).join('')}</div>${filteredRooms().map(r=>{
 const ss=roomCandidates(r.id).filter(s=>s.roomId===r.id&&!['cancelled','noshow'].includes(s.status)&&s.arrival<=days[4]&&s.departure>=days[0]).sort((a,b)=>a.arrival.localeCompare(b.arrival)),span=Math.max(1,ss.length)+1;
 return `<div class="h-board-row"><div class="h-board-room" style="grid-row:1/${span}"><strong>${e(r.number||r.id)}</strong><small>${e(r.type)}</small></div>${days.map((d,i)=>`<div class="h-board-cell" style="grid-column:${i+2};grid-row:1/${span}"></div>`).join('')}${ss.map((s,index)=>{let from=Math.max(0,days.findIndex(d=>d>=s.arrival)),last=days.findIndex(d=>d>=s.departure);if(last<0)last=5;else last=Math.max(from+1,last+(s.dayUse?1:0));return `<button type="button" class="h-stay-bar ${s.status}" style="grid-column:${from+2}/${Math.min(7,last+2)};grid-row:${index+1}" data-act="${s.status==='reserved'?'h-open-booking':'h-open-stay'}" data-args="${escArgs({id:s.id})}">${e(stayGuestName(s))} · ${s.dayUse?'Day-use':A.s.uiLanguage==='en'?`${nights(s.arrival,s.departure)} ${nights(s.arrival,s.departure)===1?'night':'nights'}`:stayLength(s.arrival,s.departure)}</button>`;}).join('')}${!ss.length?`<button type="button" class="h-stay-bar checkedout" style="grid-column:2/7" data-act="h-open-room" data-args="${escArgs({id:r.id})}">${uiText(roomStatus(r)==='blocked'?'रखरखाव · कमरा खोलें':roomStatus(r)==='cleaning'?'तैयारी बाकी · कमरा खोलें':'इन तारीखों में उपलब्ध · कमरा खोलें')}</button>`:''}</div>`;
 }).join('')}</div></div>`;
}
function filteredRooms(){let status=H.filters.status;if(!hk()&&status==='cleaning')status='all';const q=H.filters.query.toLowerCase();return H.rooms.filter(r=>(status==='all'||(status==='late'?isLate(active(r.id)):roomStatus(r)===status))&&(H.filters.floor==='all'||r.floor===H.filters.floor)&&(!q||[r.number,r.type,gName(active(r.id)?.guestId)].join(' ').toLowerCase().includes(q)));}
function lateDepartures(){
 const now=new Date(Date.now()+19800000).toISOString(),today=now.slice(0,10);
 return H.stays.filter(x=>x.status==='inhouse'&&x.departure&&(x.departure<today||x.departure===today&&(x.departureTime||'11:00')<=now.slice(11,16)));
}
const delayed=x=>x.overdue===true||x.overdue==null&&x.created_at&&Date.now()-Date.parse(x.created_at)>900000;
const lateTasks=()=>[...guestAssistanceRows,...guestFoodRows].filter(delayed);
A.deskRooms=()=>{
 if(!A.reviewReady?.('hotel')||!A.can('cap:hotel_rooms')||loadedScope!==A.scope().key)return null;
 const list=H.rooms.filter(r=>r.active!==false);
 // Derive the compact board in the same permission and property scope as the counts.
 let occupied=0,ready=0;
 const strip=[],board=[];
 for(const r of list){
  const state=roomStatus(r,day);
  if(active(r.id))occupied++;
  if(state==='ready')ready++;
  if(A.allowed?.('room-detail')){
   if(strip.length<12)strip.push({id:r.id,number:r.number,state});
   board.push({id:r.id,number:r.number,type:r.type,floor:r.floor,state});
  }
 }
 const inside=H.stays.filter(s=>s.status==='inhouse');
 const balances=canHotelFinance()&&A.can('finance')?inside.map(s=>s.totals?.balance):null;
 const outstanding=balances?.every(Number.isSafeInteger)?balances.reduce((t,x)=>t+Math.max(x,0),0):null;
 const arrivals=A.allowed?.('reservations')?H.stays.filter(s=>s.status==='reserved'&&s.arrival===day).length:null;
 return {total:list.length,occupied,ready,strip,board,arrivals,departures:inside.filter(s=>s.departure===day).length,outstanding,day};
};
A.hotelPriorities=()=>[
 {route:'hotel',filter:'late-checkout',title:T('चेकआउट में देरी','Late checkout'),count:A.reviewReady?.('hotel')?lateDepartures().length:null},
 ...(A.s.settings.roomService===false?[]:[{route:'room-service',filter:'late-service',title:T('सेवा में देरी','Overdue service'),count:A.reviewReady?.('room-service')&&!guestServiceUnavailable?lateTasks().length:null}])
];
// Shortcuts always point at the current, authorized room or stay. A calendar
// projection must never transfer a live guest or carry their bill to another day.
function frontActions(r,s,status){
 if(H.filters.date!==day)return '';
 const inside=s?.status==='inhouse',free=!s&&status==='ready';
 const clean=hk()&&A.allowed?.('housekeeping')&&A.can('perm:housekeeping_work');
 const tasks=clean?H.tasks.filter(t=>t.roomId===r.id&&t.status!=='done'):[];
 const items=[];
 if(inside){
  const id=s.id,account=canHotelFinance(),actual=deskInfo(s)?.actual;
  if(A.allowed?.('hotel-stay'))items.push(b(T('ठहराव','Stay'),'h-open-stay',{id},'secondary'));
  if(account&&!actual&&A.can('perm:stay_manage'))items.push(b(T('कमरा बदलें','Transfer'),'h-move',{id},'secondary'),b(T('तारीख / किराया','Dates / rent'),'h-amend',{id},'secondary'));
  if(account&&!actual&&A.can('perm:room_charge')){
   items.push(b(T('अतिरिक्त शुल्क','Add charge'),'h-extra',{id},'secondary'));
   if(A.can('cap:charge_to_room')&&A.can('cap:room_service')&&A.s.settings.roomService!==false&&A.can('pos'))items.push(b(T('खाना','Food POS'),'h-food',{roomId:r.id},'secondary'));
  }
  if(account&&A.can('perm:payment_entry')&&receiptAvailable(s,'all')>0)items.push(b(T('भुगतान','Payment'),'h-payment',{id,payer:'all'},'secondary'));
  if(account&&A.can('perm:checkout'))items.push(b(T('चेकआउट जाँचें','Review checkout'),'h-checkout-start',{ids:[id]},'primary'));
  if(canIssueRoomGuest(s))items.push(b(T('सेवा अनुरोध','Service request'),'h-guest-service-manual',{id},'secondary'));
 }
 if(free&&A.can('perm:reservation_entry'))items.push(b(T('बुकिंग','Reserve'),'h-booking-new',{roomId:r.id},'secondary'));
 if(clean&&r.condition!=='blocked'){
  if(inside&&s.dnd)items.push(A.badge(T('परेशान न करें','Do not disturb'),'orange'));
  else if(tasks.length)for(const t of tasks)items.push(b(T('काम','Task')+' · '+t.assigned,'h-hk-edit',{id:t.id},'secondary'));
  else items.push(b(T('सफाई सौंपें','Assign cleaning'),'h-hk-edit',{roomId:r.id},'secondary'));
 }
 if(!items.length)return '';
 return '<details class="h-quick"><summary>'+e(T('कमरे के काम','Room actions'))+'</summary><div class="actions">'+items.join('')+'</div></details>';
}
function shiftHeader(){
 const late=H.stays.filter(s=>s.status==='inhouse'&&isLate(s)).length;
 const actions=[];
 if(late)actions.push(b(T('समय पार','Overdue')+' · '+late,'h-board-late',{},'secondary'));
 if(hk()&&A.allowed?.('housekeeping')){
  const unassigned=H.tasks.filter(t=>t.status!=='done'&&!t.assigned_to).length;
  actions.push(b(T('बिना कर्मचारी के काम','Unassigned tasks')+' · '+unassigned,'h-unassigned',{},'secondary'));
 }
 if(mayAudit())actions.push(b(T('दिन का ऑडिट','Day audit'),'h-day-audit',{},'primary'));
 if(!actions.length)return '';
 return '<section class="h-shift-tools"><div class="actions">'+actions.join('')+'</div></section>';
}
function isLate(s){
 if(!s||s.status!=='inhouse'||deskInfo(s)?.actual)return false;
 const end=Date.parse(s.expected_checkout_at||s.departure+'T'+s.departureTime+'+05:30');
 return Number.isFinite(end)&&deskNow()>=end;
}
actionHotel('h-board-late','hotel_rooms',()=>{
 Object.assign(H.filters,{status:'late',boardView:'grid',floor:'all',query:'',date:day});save();
});
actionHotel('h-unassigned','housekeeping',()=>{
 if(!hk()||!A.allowed?.('housekeeping'))return;
 H.filters.housekeeping='unassigned';return A.go('housekeeping');
});
function folioReview(s,payer){
 if(!canHotelFinance()||!s?.totals)return '';
 const pending=payer==='all'?s.totals.pending:null;
 const group=H.groups.find(g=>g.id===s.groupId);
 const parts=charges(s,payer);
 const food=parts.filter(x=>x.source_order_id||x.kind==='food');
 const add=xs=>xs.reduce((n,x)=>n+x.amountPaise,0);
 const hasFood=food.length>0;
 const peers=group&&A.allowed?.('hotel-group')?nav(T('समूह का हिसाब','Group account'),'hotel-group',{id:group.id}):'';
 return '<section class="h-folio-review"><div class="h-ledger-strip">'+
 cell(T('कुल बिल','Charges'),m(total(s,payer)))+cell(T('समायोजित भुगतान','Applied payments'),m(paid(s,payer)))+
 cell(T('बाकी','Balance'),m(due(s,payer)))+
 (pending>0?cell(T('पुष्टि बाकी','Unverified'),m(pending)):'')+
 (hasFood?cell(T('बिल में शामिल खाना','Food included'),m(add(food))):'')+
 '</div>'+peers+'</section>';
}
// Read-only audit. Reuse the official daily book and closed cash snapshot. Never
// count room food twice, recreate an invoice, or mark a receipt as collected.
function mayAudit(){
 return canDecide()&&A.can('finance')&&A.allowed?.('daily-book')&&A.allowed?.('hotel');
}
function auditReport(data,business,previous,orders){
 if(data?.version!==1||!data.rights?.finance||!Array.isArray(data.ledger)||!Array.isArray(data.cashClosings))throw Error(T('दिन का हिसाब फिर खोलें।','Reload the daily book.'));
 const entries=data.ledger.filter(x=>(x.day||x.date)===business);
 const sum=rows=>{
  let n=0;
  for(const x of rows){
   if(!Number.isSafeInteger(x.amountPaise)||!Number.isSafeInteger(n+x.amountPaise))throw Error(T('राशि की पुष्टि बाकी है।','Unverified amount.'));
   n+=x.amountPaise;
  }
  return n;
 };
 const sales=entries.filter(x=>['sale','sale-adjustment'].includes(x.kind));
 const received=entries.filter(x=>x.kind==='collection'&&!x.depositApplied);
 const cash=received.filter(x=>x.method==='cash'),digital=received.filter(x=>['upi','bank','card','online'].includes(x.method));
 const close=data.cashClosings.find(x=>x.day===business&&x.status==='closed');
 const money=(hi,en,n)=>sumRow(T(hi,en),m(n));
 const figures=[
  money('अंतिम होटल बिल','Final hotel bills',sum(sales.filter(x=>x.source==='hotel'))),
  money('अलग POS और ऑनलाइन','Standalone POS and online',sum(sales.filter(x=>['pos','online'].includes(x.source)))),
  money('कुल बिक्री','Total sales',sum(sales)),
  money('दर्ज नकद जमा','Recorded cash in',sum(cash)),
  money('दर्ज डिजिटल जमा','Recorded digital in',sum(digital)),
  money('अन्य जमा','Other recorded inflows',sum(received)-sum(cash)-sum(digital)),
  money('खर्च का भुगतान','Expenses paid',sum(entries.filter(x=>x.kind==='expense'))),
  money('वापसी','Refunds',sum(entries.filter(x=>x.kind==='refund'))),
  close?money('अपेक्षित नकद','Expected cash',close.expectedPaise)+money('गिना नकद','Counted cash',close.countedPaise)+
   money('नकद अंतर','Cash variance',close.variancePaise)+
   (close.variancePaise?A.note(close.note||T('अंतर जाँचें','Check the variance'),'warning'):''):
   A.note(data.legacyCashLocks?.some(x=>x.day===business)?T('पुराना खाता बंद है','Legacy book locked'):T('नकद मिलान बाकी','Cash check pending'),'warning')
 ].join('');
 const live=H.stays.filter(s=>s.status==='inhouse');
 const accounts=H.stays.filter(s=>['checkedout','inhouse'].includes(s.status));
 const dues=accounts.filter(s=>due(s)>0);
 const complete=accounts.every(s=>Number.isSafeInteger(s.totals?.balance));
 const rooms=H.rooms.length;
 const waiting=H.stays.filter(s=>s.totals?.pending>0);
 const unresolved=live.filter(s=>isLate(s)||deskInfo(s)?.actual||departureState(s)?.conflict);
 const roomLinks=ss=>ss.map(s=>b(roomLabel(s.roomId)+' · '+m(due(s)),'h-open-folio',{id:s.id},'secondary')).join('');
 const occupancy=rooms?new Set(live.map(s=>s.roomId)).size+'/'+rooms+' · '+Math.round(100*new Set(live.map(s=>s.roomId)).size/rooms)+'%':'—';
 const current=sumRow(T('अभी भरे कमरे','Occupied now'),occupancy)+
  sumRow(T('प्रस्थान की जाँच','Review departures'),String(unresolved.length))+
  sumRow(T('अभी बकाया','Current dues'),complete?m(sum(dues.map(s=>({amountPaise:due(s)})))):'—')+
  sumRow(T('पुष्टि बाकी','Unverified receipts'),String(waiting.length))+
  (hk()&&A.allowed?.('housekeeping')?sumRow(T('सफाई बाकी','Open cleaning tasks'),String(H.tasks.filter(t=>t.status!=='done').length)):'')+
  (A.allowed?.('orders')?sumRow(T('खुले ऑर्डर','Open orders'),orders?String(orders.total):'—')+
   sumRow(T('24 घंटे पुराने हैंडओवर','24h+ handovers'),orders?String(orders.review):'—'):'')+
  '<div class="actions">'+roomLinks([...new Set([...unresolved,...waiting,...dues])])+'</div>';
 const changes=(source.owner_events||[]).filter(x=>x.created_at&&
  /cancel|revers|void|amend|discount|correct|charge_edit|no_show/.test(x.kind)&&dayOf(x.created_at)===business);
 const trail=changes.map(x=>{
  const who=H.members.find(y=>y.user_id===x.actor_id);
  const actor=who?.display_name||who?.name||(x.actor_id?'…'+String(x.actor_id).slice(-6):'—');
  const changed=H.stays.find(s=>s.id===x.entity_id||s.folioId===x.entity_id);
  return '<li><strong>'+e(localTime(x.created_at,'')+' · '+actor)+'</strong> '+e(x.kind.replaceAll('_',' '))+
   (changed?' · '+e(roomLabel(changed.roomId)):'')+'<br>'+e(x.reason||'—')+'</li>';
 }).join('');
 return '<div class="h-night"><div class="actions">'+b(T('आज का दिन','Current day'),'h-day-audit',{},previous?'secondary':'primary')+
  b(T('पिछला दिन','Previous day'),'h-day-audit',{previous:true},previous?'primary':'secondary')+'</div>'+
  '<p>'+e(business)+' · 11 AM → 11 AM IST</p>'+figures+
  A.note(T('होटल बिल में जुड़ा खाना दोबारा नहीं जोड़ा। जमा रकम का बैंक से मिलान अलग करें।','Room food stays in its hotel bill. Reconcile recorded inflows against the bank separately.'))+
  '<details><summary>'+e(T('होटल के बदलाव','Hotel corrections'))+' · '+changes.length+'</summary><ul>'+trail+'</ul></details>'+
  '<h3>'+e(T('अभी की स्थिति','Current status'))+'</h3>'+current+
  '<div class="actions">'+b(T('दिन का हिसाब','Daily book'),'op-audit-source',{business,view:'daily-book'},'secondary')+
  (A.allowed?.('cashbook')?b(T('कैश मिलान','Cashbook'),'op-audit-source',{business,view:'cashbook'},'secondary'):'')+
  (A.allowed?.('orders')?nav(T('ऑर्डर','Orders'),'orders'):'')+
  (deskConfig()&&A.can('perm:checkout')?b(T('प्रस्थान की समीक्षा','Departure review'),'h-dep-review',{},'secondary'):'')+
  '</div>'+A.note(T('यह जाँच कोई भुगतान या दिन बंद नहीं करती।','Review only. No payments or closing are posted.'))+'</div>';
}
let auditSeq=0;
actionHotel('h-day-audit','folios',async({previous=false}={})=>{
 if(!mayAudit()||A.view!=='hotel')return;
 const scope=A.scope(),seq=++auditSeq,navSeq=A._navigationSequence;
 const title=T('दिन का ऑडिट','Day audit');
 A.modal({title,body:A.note(T('ताज़ा हिसाब आ रहा है…','Loading the latest records…'))});
 const dialog=A._modalSequence;
 const current=()=>seq===auditSeq&&dialog===A._modalSequence&&A.current(scope)&&A._navigationSequence===navSeq&&mayAudit();
 let timer;
 try{
  const read=async()=>{
   await A.loadModule('hotel',true,{view:'hotel',params:{}});
   if(!current()||!A.reviewReady('hotel')||loadedScope!==scope.key)throw Error('Reload the hotel workspace.');
   const server=Date.parse(source.server_time);
   if(!Number.isFinite(server))throw Error('Server time unavailable.');
   const business=dayOf(new Date(server-(previous?86400000:0)).toISOString());
   const [data,orders]=await Promise.all([
    A.rpc('owner_operations_workspace',{p_property:scope.propertyId,p_restaurant:scope.restaurantId,p_from:business,p_to:business,p_cash_day:business,p_attendance_day:business,p_month:business.slice(0,7)+'-01'}),
    A.allowed?.('orders')?A.loadModule('restaurant',false,{view:'orders',params:{}}).then(()=>A.auditOrders?.()).catch(()=>null):null
   ]);
   if(!current())return;
   if(!A.reviewReady('hotel'))throw Error('Reload the hotel workspace.');
   const body=auditReport(data,business,previous,orders);
   A.refresh();A.modal({title,body,wide:true});
  };
  await Promise.race([read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timed out')),16000);})]);
 }catch(err){
  if(current())A.modal({title,body:A.note(T('हिसाब नहीं मिला। दोबारा जाँचें।','Records unavailable. Retry the audit.'),'warning')+b(T('फिर जाँचें','Retry'),'h-day-audit',{previous},'secondary')});
 }finally{clearTimeout(timer);}
});

function renderHotel(){
 if(A.p.priority==='late-checkout'&&deskConfig())return departurePanel(true);
 if(A.p.priority==='late-checkout')return A.panel(T('चेकआउट में देरी','Past checkout time'),lateDepartures().map(s=>nav(roomLabel(s.roomId)+' · '+s.departure+' '+s.departureTime,'room-detail',{id:s.roomId})).join('')||'—',nav(T('सभी कमरे','All rooms'),'hotel'));

 const grouped=new Map();
 for(const s of H.stays){let rows=grouped.get(s.roomId);if(!rows){rows=[];grouped.set(s.roomId,rows);}rows.push(s);}
 boardStays=grouped;
 try{return renderHotelBody();}finally{boardStays=null;}
}
function renderHotelBody(){const occupied=H.stays.filter(s=>s.status==='inhouse'),arrivals=H.stays.filter(s=>s.status==='reserved'&&s.arrival===day),departures=occupied.filter(s=>s.departure<=day),ready=H.rooms.filter(r=>roomStatus(r,day)==='ready');return navHotel('hotel')+shiftHeader()+departurePanel()+guestAssistancePanel()+manualFoodRecoveryPanel()+`<section class="h-command"><div><div class="h-kicker">${A.date(day)}</div><h2>${uiText('कमरे और मेहमान')}</h2><p>${A.s.uiLanguage==='en'?`${occupied.length} occupied · ${ready.length} available · ${arrivals.length} arriving today`:`${occupied.length} कमरे भरे · ${ready.length} खाली · ${arrivals.length} मेहमान आज आने वाले`}</p></div><div class="h-command-actions">${b('नया चेक-इन','h-start',{},'primary','plus')}${canHotelFinance()&&occupied.length?b('चेकआउट','h-checkout-start',{},'secondary','check'):''}${b('परिवार / ग्रुप','h-start',{group:true},'secondary','users')}${b('नई बुकिंग','h-booking-new',{},'ghost','calendar')}${occupied.some(canManualFood)?b(T('कमरे का खाना दर्ज करें','Enter room food request'),'h-manual-food-room',{},'secondary'):''}</div></section><div class="metrics">${A.metric('भरे कमरे',occupied.length+'/'+H.rooms.length,'चालू ठहराव','orange')}${A.metric('चेक-इन के लिए तैयार',ready.length,'उपलब्ध कमरे','green')}${A.metric('आज आने वाले',arrivals.length,'पक्की बुकिंग')}${A.metric('आज चेकआउट',departures.length,'बिल की जाँच बाकी')}</div><div class="h-tools">${searchField('कमरा / मेहमान खोजें',H.filters.query,'h-board-search')}${field('मंज़िल','floor',H.filters.floor,{type:'select',options:[{value:'all',label:'सभी मंज़िलें'},...Array.from(new Set(H.rooms.map(r=>r.floor))).map(x=>({value:x,label:A.localize('मंज़िल')+' '+x}))],change:'h-board-floor'})}${field('किस दिन का view','date',H.filters.date,{type:'date',change:'h-board-date'})}<div class="actions">${b('कमरा जोड़ें','h-room-edit',{},'secondary','plus')}</div></div><div class="h-tools"><div class="h-filters">${A.tabs([{value:'all',label:'सभी',count:H.rooms.length},{value:'occupied',label:'भरे'},...(H.filters.date===day?[{value:'late',label:T('समय पार','Overdue')}]:[]),{value:'ready',label:'तैयार'},{value:'reserved',label:'बुकिंग'},...(hk()?[{value:'cleaning',label:'सफाई बाकी'}]:[]),{value:'blocked',label:'बंद'}],H.filters.status,'h-board-status')}</div><div class="h-filters">${A.tabs([{value:'grid',label:'कार्ड'},{value:'list',label:'सूची'},{value:'timeline',label:'5 दिन'}],H.filters.boardView,'h-board-view')}</div></div>${H.filters.date!==day?A.note('तारीख वाला view अनुमानित room availability दिखाता है। कमरे का detail वर्तमान ठहराव भी रखता है।'):''}${H.filters.boardView==='timeline'?timelineBoard():`<div class="${H.filters.boardView==='list'?'h-room-list':'h-room-grid'}">${filteredRooms().map(roomCard).join('')}</div>`}${!filteredRooms().length?A.empty('इस फ़िल्टर में कोई कमरा नहीं','खोज या मंज़िल बदलकर देखें।',b('फ़िल्टर साफ करें','h-board-reset',{},'secondary')):''}<div class="grid cols-2">${A.panel('आज आने वाले',arrivals.length?arrivals.map(s=>miniStay(s,true)).join(''):A.empty('सभी arrivals सँभाल लिए','आने वाले दिनों की बुकिंग देखें।',nav('सभी बुकिंग','reservations')))}${A.panel('आज चेकआउट',departures.length?departures.map(s=>miniStay(s)).join(''):A.empty('आज कोई checkout बाकी नहीं','कमरे का detail खोलकर early checkout किया जा सकता है।'))}</div>`;}
function miniStay(s,booking=false){return `<div class="record"><div class="record-main"><div class="record-title">${e(stayGuestName(s))} · ${e(roomLabel(s.roomId))}</div><div class="record-meta">${booking?uiText('चेक-इन')+' '+e(s.arrivalTime||'14:00'):m(due(s))+' '+uiText('बाकी')} · ${e(s.id)}</div></div>${b(booking?'बुकिंग खोलें':'बिल देखें',booking?'h-open-booking':'h-open-folio',{id:s.id},'ghost')}</div>`;}
function roomQrLink(r){
 if(!guestServiceEnabled||loadedScope!==A.scope().key||r.active===false||!['owner','manager','receptionist'].includes(A.scope().role)||!(A.can('perm:checkin')||A.can('perm:stay_manage'))||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r.id))return '';
 const hash=new URLSearchParams({'room-entry':r.id,label:T('कमरा ','Room ')+String(r.number||r.id)});
 return '<a class="btn secondary" href="room-qr-card.html#'+e(hash.toString())+'" target="_blank" rel="noopener noreferrer">'+e(T('Smart Room QR प्रिंट','Print Smart Room QR'))+'</a>';
}
function stayCorrections(s){
 if(!s||s.status!=='inhouse'||!A.can('perm:stay_manage'))return '';
 const info=deskInfo(s);
 const fix=(!info?.actual&&!info?.locked)?b(T('गलत चेक-इन रद्द करें','Reverse mistaken check-in'),'h-cancel',{id:s.id},'ghost'):'';
 if(!fix)return '';
 return '<details class="h-stay-fix"><summary>'+e(T('गलत एंट्री या बकाया?','Wrong entry or unpaid stay?'))+'</summary>'+
 A.note(T('गलती से चेक-इन हुआ हो तभी रद्द करें। असली ठहराव का बकाया सुरक्षित रखें। भुगतान दर्ज न करें जब तक रकम न मिले।','Reverse only a mistaken arrival. Keep an unpaid stay on record. Record payment only after collecting it.'))+
 '<div class="actions">'+fix+'</div></details>';
}
function renderRoom(){const r=room(A.p.id||H.selectedRoom)||H.rooms[0];if(!r)return A.empty('अभी कोई कमरा नहीं','पहला कमरा जोड़ें।',b('कमरा जोड़ें','h-room-edit',{},'primary'));const s=active(r.id);const reserved=H.stays.filter(x=>x.roomId===r.id&&x.status==='reserved');return `<section class="h-stay-banner"><div class="h-stay-identity"><span class="h-avatar">${A.icon('bed')}</span><div><div class="h-kicker">कमरा ${e(r.number||r.id)} · मंज़िल ${e(r.floor)}</div><h2>${e(r.type)}</h2><div class="small muted">${m(r.rate)} / रात · ${r.capacity} मेहमान तक</div></div></div><div class="actions">${tag(roomStatus(r,day))}${b('कमरा बदलें','h-room-edit',{id:r.id},'secondary')}${roomQrLink(r)}</div></section>${s?departureCard(s)+stayCorrections(s):''}<div class="h-grid-main"><div class="stack">${s?A.panel('चालू ठहराव',`<div class="h-detail-cells">${cell('मेहमान',e(stayGuestName(s)))}${cell('तय किराया',m(s.rate)+(s.dayUse?' / Day-use':' / रात'))}${cell('लोग',s.adults+' वयस्क · '+s.children+' बच्चे')}${cell('चेक-इन',A.date(s.arrival)+' · '+e(s.arrivalTime))}${cell('चेकआउट',A.date(s.departure)+' · '+e(s.departureTime))}${cell('Stay ID',e(s.id))}</div><div class="actions" style="margin-top:20px">${b('पूरा ठहराव','h-open-stay',{id:s.id},'primary')}${b('मेहमान और ID','h-guest-profile',{id:s.guestId},'secondary')}${canIssueRoomGuest(s)?b(T('Smart Room लिंक · WhatsApp','Smart Room link · WhatsApp'),'h-smart-room-link',{id:s.id},'secondary')+b(T('Link बंद करें','Revoke link'),'h-smart-room-revoke',{id:s.id},'ghost') +b(T('सेवा अनुरोध दर्ज करें','Enter service request'),'h-guest-service-manual',{id:s.id},'secondary'):''}${canManualFood(s)?b(T('खाने का अनुरोध दर्ज करें','Enter food request'),'h-manual-food-open',{id:s.id},'secondary'):''}</div>`):A.panel('कमरे की स्थिति',`<p>${roomStatus(r,day)==='ready'?'यह कमरा अगले मेहमान के लिए उपलब्ध है।':e(r.notes||'अगले चेक-इन से पहले स्थिति की जाँच करें।')}</p><div class="actions">${roomStatus(r,day)==='ready'?b('चेक-इन शुरू करें','h-start',{roomId:r.id},'primary'):''}${b('स्थिति बदलें','h-room-status',{id:r.id},'secondary')}</div>`)}${A.panel('कमरे के काम',`<div class="h-action-grid">${s?tile('तारीख / किराया बदलें','पहले और बाद का हिसाब देखें','h-amend',{id:s.id},'calendar'):tile('नई बुकिंग','उपलब्ध तारीखें चुनें','h-booking-new',{roomId:r.id},'calendar')}${s?tile('कमरा बदलें','उपलब्ध कमरे में transfer','h-move',{id:s.id},'arrow-right'):tile('कमरे का नोट','अगली शिफ्ट के लिए जानकारी','h-room-note',{id:r.id},'edit')}${s?tile(s.dnd?'DND हटाएँ':'परेशान न करें','कमरे की DND स्थिति','h-dnd',{id:s.id},'bell'):tile('पुराने ठहराव','इस कमरे का इतिहास','h-history-room',{id:r.id},'clock')}${s?tile('Security जमा','अलग जमा और वापसी का हिसाब','h-deposit',{id:s.id},'wallet'):tile('कमरा हटाएँ','खाली कमरे को संग्रहित करें','h-room-delete',{id:r.id},'trash')}</div>`)}${A.panel('आने वाली बुकिंग',reserved.length?reserved.map(x=>miniStay(x,true)).join(''):A.empty('कोई अगली बुकिंग नहीं','इस कमरे के लिए बुकिंग बना सकते हैं।',b('बुकिंग बनाएँ','h-booking-new',{roomId:r.id},'secondary')))}</div>${s?summary(s):`<aside class="h-summary"><div class="h-kicker">कमरे की जानकारी</div>${sumRow('तय बेस किराया',m(r.rate))}${sumRow('क्षमता',r.capacity+' लोग')}${sumRow('मंज़िल',e(r.floor))}<p class="small muted">${e(r.notes||'कोई अतिरिक्त नोट नहीं')}</p>${A.note('हर चेक-इन में agreed rent अलग से बदल सकते हैं।')}</aside>`}</div>`;}
function currentStay(){if(A.p.id)return stay(A.p.id);return stay(H.selectedStay)||H.stays.find(x=>x.status==='inhouse')||H.stays[0];}
function stayBanner(s){const group=H.groups.find(g=>g.id===s.groupId),reference=s.register_number?'रजिस्टर #'+s.register_number:'Stay '+s.id.slice(0,8);return `<section class="h-stay-banner"><div class="h-stay-identity">${guestAvatar(stayGuestName(s))}<div><div class="h-kicker">कमरा ${e(roomLabel(s.roomId))} · <span title="Stay ID: ${e(s.id)}">${e(reference)}</span>${s.groupId?` · <span title="Group ID: ${e(s.groupId)}">${e(group?.name||'ग्रुप')}</span>`:''}</div><h2>${e(stayGuestName(s))}</h2><div class="small muted">${A.date(s.arrival)} → ${A.date(s.departure)} · ${s.dayUse?'Day-use':stayLength(s.arrival,s.departure)} · ${s.adults+s.children} लोग</div></div></div><div class="actions">${tag(s.status)}${b('मेहमान का रिकॉर्ड','h-guest-profile',{id:s.guestId},'secondary')}${s.groupId?b('पूरा ग्रुप','h-open-group',{id:s.groupId},'secondary'):''}</div></section>`;}
function renderStay(){const s=currentStay();if(!s)return emptyStay();return stayBanner(s)+
 (canIssueRoomGuest(s)?'<div class="smart-stay-actions">'+b(T('Smart Room लिंक · WhatsApp','Smart Room link · WhatsApp'),'h-smart-room-link',{id:s.id},'primary','link')+
 b(T('लिंक बंद करें','Revoke link'),'h-smart-room-revoke',{id:s.id},'ghost')+'</div>':'')+departureCard(s)+`<div class="h-grid-main"><div class="stack">${A.panel('ठहराव और शर्तें',`<div class="h-detail-cells">${cell('आगमन',A.date(s.arrival)+' · '+e(s.arrivalTime))}${cell('प्रस्थान',A.date(s.departure)+' · '+e(s.departureTime))}${cell('तय किराया',m(s.rate))}${cell('वयस्क / बच्चे',s.adults+' / '+s.children)}${cell('बिल',m(total(s)))}${cell('Security जमा',m(held(s)))}</div>`)}${A.panel('अगला काम',`<div class="h-action-grid">${tile('Folio और भुगतान','सभी charges और receipts','h-open-folio',{id:s.id},'receipt')}${tile('मेहमान की जानकारी','नाम, शहर और दोनों ID','h-guest-profile',{id:s.guestId},'users')}${s.status==='inhouse'?tile('तारीख / किराया बदलें','बढ़ाएँ, घटाएँ या rate सुधारें','h-amend',{id:s.id},'calendar')+tile('कमरा बदलें','राशि और room history सुरक्षित','h-move',{id:s.id},'bed'):''}${tile('बिल का प्रीव्यू','प्रिंट, कॉपी और डाउनलोड','h-invoice',{ids:[s.id]},'file')}${s.status==='inhouse'?tile('चेकआउट','रकम और security निपटाएँ','h-checkout-start',{ids:[s.id]},'check'):tile('नई बुकिंग','इसी मेहमान का अगला ठहराव','h-booking-new',{guestId:s.guestId},'plus')}</div>`)}${A.panel('इस ठहराव की activity',hist(s))}</div>${summary(s)}</div>`;}
function serviceFor(s){
 const matches=x=>x.stay_id===s.id&&(!x.room_id||x.room_id===s.roomId);
 return [...guestFoodRows.filter(matches),...guestAssistanceRows.filter(matches),...H.service.filter(x=>x.stayId===s.id&&x.status!=='delivered')];
}
function foodTrail(s){
 if(!canHotelFinance())return '';
 const pending=serviceFor(s),posted=[...new Map(charges(s,'all').filter(x=>x.billId).map(x=>[x.billId,x])).values()];
 if(!pending.length&&!posted.length)return '';
 return '<details class="bite-review"><summary>Smart Room · '+pending.length+T(' शेष',' open')+' · '+posted.length+T(' दर्ज',' posted')+'</summary>'+
 pending.map(x=>'<p>'+e(x.id)+' · '+e(x.status)+'</p>').join('')+
 posted.map(x=>b('POS · '+x.billId,'h-tx-detail',{id:s.id,tx:x.id},'ghost')).join('')+'</details>';
}
function proof(s,x){
 if(!x.billId)return '';
 const task=H.service.find(r=>r.stayId===s.id&&r.billId===x.billId),at=task?.completed_at||task?.delivered_at;
 return reviewRow('POS',e(x.billId))+reviewRow(T('सेवा','Service'),e(task?.id||'—'))+reviewRow(T('डिलीवरी','Delivery'),e(task?.status==='delivered'?(at||T('पूर्ण · समय उपलब्ध नहीं','Completed · time unavailable')):T('पुष्टि जाँचें','Check confirmation')))+(task?.updated_at?reviewRow(T('आखिरी अपडेट','Last updated'),e(task.updated_at)):'');
}
function renderFolio(){const s=currentStay(),payer=H.folioPayer||'all';if(!s)return emptyStay();const effective=s.payers.some(x=>x.id===payer)||payer==='all'?payer:'all';return navHotel('guest-bills')+stayBanner(s)+folioReview(s,effective)+departureCard(s)+foodTrail(s)+`<div class="h-grid-main"><div class="stack"><div class="h-tools"><div class="h-filters">${A.tabs([{value:'all',label:'पूरा हिसाब'},...s.payers.map(x=>({value:x.id,label:x.name}))],effective,'h-folio-payer')}</div><div class="actions">${s.status==='inhouse'?b('अतिरिक्त charge','h-extra',{id:s.id},'secondary','plus'):''}${s.status==='inhouse'?b('POS से खाना','h-food',{roomId:s.roomId},'secondary','food'):''}${b('बिल बाँटें','h-split',{id:s.id},'secondary','users')}</div></div>${A.panel('Charges',ledgerRows(s,effective),b('CSV','h-folio-export',{id:s.id},'ghost'))}${A.panel('मिली हुई रकम',paymentRows(s,effective),b('भुगतान दर्ज करें','h-payment',{id:s.id,payer:effective},'ghost'))}${A.panel('Security जमा',depositRows(s),b('जमा / वापसी','h-deposit',{id:s.id},'ghost'))}</div>${summary(s,true,effective)}</div>`;}
function ledgerRows(s,payer='all'){const tx=s.charges.filter(x=>payer==='all'||x.payerId===payer);return tx.length?`<div class="h-ledger"><div class="h-ledger-header"><div>विवरण</div><div>किसका</div><div style="text-align:right">रकम</div><div></div></div>${tx.map(x=>`<div class="h-ledger-row ${x.void?'void':''}"><div><strong class="h-tx-name">${e(x.label)}</strong><small>${e(x.id)} · ${A.date(x.day)}${x.recognized?' · POS मूल बिक्री':''}${x.void?' · रद्द':''}</small></div><div class="h-tx-kind">${e(s.payers.find(p=>p.id===x.payerId)?.name||'मुख्य')}</div><div class="h-tx-amount">${m(x.amountPaise)}</div><div class="h-tx-action">${b(x.recognized?'मूल बिल':'खोलें','h-tx-detail',{id:s.id,tx:x.id},'ghost')}</div></div>`).join('')}</div>`:A.empty('अभी कोई charge नहीं','चेक-इन के बाद किराया इस folio में आएगा।');}
function paymentRows(s,payer='all'){const pp=s.payments.filter(x=>payer==='all'||x.payerId===payer);return pp.length?pp.map(x=>`<div class="record"><div class="record-main"><div class="record-title">${m(x.amountPaise)} · ${methodLabel(x.method)}</div><div class="record-meta">${A.date(x.day)} · ${e(x.id)}${x.status==='pending'?' · Verification बाकी':x.status==='void'?' · Void':''}</div></div>${b('रसीद','h-receipt',{id:s.id,payment:x.id},'ghost')}</div>`).join(''):A.empty('कोई भुगतान दर्ज नहीं','मिल चुकी रकम को Cash / UPI / Card में दर्ज करें।');}
function depositRows(s){return (s.deposits.length?`<div class="h-review-block">${s.deposits.map(x=>`<div class="h-review-row"><span>${{in:'जमा मिला',apply:'बिल में लगाया',return:'मेहमान को लौटाया'}[x.kind]} · ${A.date(x.day)}</span><strong>${m(x.amountPaise)}</strong></div>`).join('')}</div>`:'')+`<div class="h-total-hero"><small>अभी अलग रखा security deposit</small><strong>${m(held(s))}</strong></div>`;}
function methodLabel(s){return {cash:'Cash',upi:'UPI',card:'Card',bank:'Bank',deposit:'Security से',credit:'Guest Khata'}[s]||s;}
function renderBills(){const ss=H.stays.filter(s=>(s.status==='inhouse'||s.status==='checkedout'&&due(s)>0)&&(A.p.filter!=='credit'||s.status==='checkedout'&&due(s)>0));const allDue=ss.reduce((n,s)=>n+due(s),0);return navHotel('guest-bills')+`<div class="actions">${nav('सभी guest bills','guest-bills',{},'secondary')}${nav('Guest Khata','guest-bills',{filter:'credit'},'secondary')}</div>`+`<div class="metrics">${A.metric('खुले guest bills',ss.length,'सक्रिय या बाकी वाले ठहराव')}${A.metric('लेना बाकी',m(allDue),'अभी तक दर्ज नहीं','orange')}${A.metric('अलग security जमा',m(H.stays.reduce((n,s)=>n+held(s),0)),'Revenue में नहीं जोड़ा','green')}${A.metric('सहेजे बिल',H.invoices.length,'जारी किए गए bills')}</div><div class="h-tools"><p class="muted">कमरे का पूरा हिसाब खोलें, फिर payment या checkout करें।</p><div class="actions">${b('कई कमरों का चेकआउट','h-checkout-start',{ids:ss.filter(s=>s.status==='inhouse').map(s=>s.id)},'primary','check')}${nav('पुराने ठहराव','hotel-history')}</div></div><div class="h-record-table">${ss.map(s=>`<article class="h-record"><div><div class="record-title">${e(stayGuestName(s))} · ${e(roomLabel(s.roomId))}</div><div class="record-meta">${e(s.id)}${s.groupId?' · Group '+e(s.groupId):''}</div></div><div class="h-record-dates"><div class="small">${A.date(s.arrival)} → ${A.date(s.departure)}</div><div class="record-meta">${m(total(s))} बिल · ${m(paid(s))} मिला</div></div><div class="h-record-balance"><strong class="amount">${m(due(s))}</strong><div class="record-meta">लेना बाकी</div></div><div class="actions">${b('Folio खोलें','h-open-folio',{id:s.id},'primary')}${b('बिल','h-invoice',{ids:[s.id]},'secondary')}</div></article>`).join('')}</div>${!ss.length?A.empty('कोई खुला bill नहीं','नया चेक-इन शुरू करने पर folio अपने आप बनेगा।',b('चेक-इन','h-start',{},'primary')):''}${H.invoices.length?A.panel('हाल के सहेजे बिल',H.invoices.slice().reverse().slice(0,4).map(x=>`<div class="record"><div class="record-main"><div class="record-title">${e(x.id)} · ${e(x.guestNames.join(', '))}</div><div class="record-meta">${A.date(x.day)} · ${m(x.totalPaise)}</div></div>${b('खोलें','h-invoice-open',{id:x.id},'ghost')}</div>`).join('')):''}`;}
function freshDraft(group=false,roomId='',bookingId=''){const booking=stay(bookingId),g=guest(booking?.guestId);const choices=H.rooms.filter(r=>r.condition!=='blocked'&&(!hk()||r.condition!=='dirty')&&!active(r.id));return {step:1,group,bookingId,guestId:g?.id||'',guestName:g?.name||'',phone:g?.phone||'',city:g?.city||'',idType:g?.idType||'अन्य पहचान',front:g?.front||'',back:g?.back||'',country:g?.country||'India',email:g?.email||'',idLast4:g?.id_last4||'',isOci:g?.is_oci||false,arrivedFrom:g?.registration?.arrived_from||'',nextDestination:g?.registration?.next_destination||'',transport:g?.registration?.transport||'Other',maskedConfirmed:false,arrival:booking?.arrival||day,departure:booking?.departure||addDays(day,1),arrivalTime:booking?.arrivalTime||'12:00',departureTime:booking?.departureTime||checkoutDefault(),dayUse:booking?.dayUse||false,rooms:[booking?.roomId||roomId||choices[0]?.id||''].filter(Boolean),allocations:{},advance:0,security:0,method:'cash',source:booking?.source||'Walk-in',notes:''};}
function draft(){return H.draft||(H.draft=freshDraft());}
function allocation(id){const d=draft(),saved=d.bookingId&&stay(d.bookingId)?.roomId===id?stay(d.bookingId):null;return d.allocations[id]||(d.allocations[id]={name:d.guestName||'Guest',rate:rupees(saved?saved.rate:room(id)?.rate||0),adults:saved?.adults??2,children:saved?.children??0,female:saved?.registration?.female??0});}
function draftTotal(){const d=draft();return d.rooms.reduce((n,id)=>n+paise(allocation(id).rate)*(d.dayUse?1:nights(d.arrival,d.departure)),0);}
function checkinForm(){const d=draft();const header=`<div id="h-checkin-steps" class="h-stepper" tabindex="-1" aria-label="चेक-इन के चरण">${['मेहमान और ID','कमरा और राशि','जाँच और चेक-इन'].map((x,i)=>`<div class="${d.step===i+1?'active':d.step>i+1?'done':''}">${x}</div>`).join('')}</div>`;let body='';
 if(d.step===1){body=`<div class="h-form-section"><div class="h-section-title"><h3>मुख्य मेहमान</h3></div><div class="form-grid">${field('मेहमान का नाम','guestName',d.guestName,{required:true,placeholder:'पूरा नाम'})}${field('मोबाइल नंबर','phone',d.phone,{type:'tel',required:true,placeholder:'मोबाइल नंबर'})}${field('स्थायी पता','city',d.city,{required:true,type:'textarea',placeholder:'पूरा स्थायी पता'})}${field('पहचान का प्रकार','idType',d.idType,{type:'select',options:['अन्य पहचान','Passport','Driving licence','Voter ID','Aadhaar']})}</div><div class="actions" style="margin-top:14px">${b('पहले आए मेहमान खोजें','h-repeat-guest',{},'secondary','search')}</div></div><div class="h-form-section"><div class="h-section-title"><h3>पहचान के दोनों फोटो</h3></div>${d.bookingId&&A.can('perm:checkin')?b(T('पहले भेजे ID फोटो देखें','Review pre-arrival ID photos'),'h-prearrival-identity',{},'secondary','file'):''}<div class="h-doc-grid">${docInput('front','सामने का फोटो')}${docInput('back','पीछे का फोटो')}</div>${additionalIdentityFields(d)}<p class="h-file-note">${T('दोनों फोटो लगाएँ। सिर्फ़ ज़रूरी जानकारी दिखाएँ और बाकी नंबर ढक दें। फोटो निजी संग्रह में रहेंगी।','Add both photos. Show only the ID details needed for check-in and cover the rest. The copies are stored privately.')}</p></div>`;}
 if(d.step===2){const avail=H.rooms.filter(r=>!immediateRoomError(r.id,d,d.bookingId));body=`<div class="h-form-section"><div class="h-section-title"><h3>कितने समय के लिए?</h3>${A.badge(d.dayUse?'Day-use':'Overnight','green')}</div><div class="form-grid">${field('ठहराव','stayType',d.dayUse?'dayuse':'overnight',{type:'select',options:[{value:'overnight',label:'एक या अधिक रात'},{value:'dayuse',label:'Day-use · उसी दिन चेकआउट'}],change:'h-draft-change'})}${field('स्रोत','source',d.source,{type:'select',options:['Walk-in','Direct / फोन','Repeat guest','Group'],change:'h-draft-change'})}${field('चेक-इन तारीख','arrival',d.arrival,{type:'date',required:true,change:'h-draft-change'})}${field('चेकआउट तारीख','departure',d.departure,{type:'date',required:true,min:d.arrival,change:'h-draft-change'})}${field('आगमन समय','arrivalTime',d.arrivalTime,{type:'time',required:true,change:'h-draft-change'})}${field('प्रस्थान समय','departureTime',d.departureTime,{type:'time',required:true,change:'h-draft-change'})}</div>${d.dayUse?A.note('उसी तारीख को प्रस्थान का समय आगमन के बाद रखें। Agreed day-use rent नीचे बदल सकते हैं।'):''}</div><div class="h-form-section"><div class="h-section-title"><h3>${d.group?'कमरे चुनें और बाँटें':'उपलब्ध कमरा'}</h3><span class="small muted">${avail.length} उपलब्ध</span></div>${d.rooms.map(id=>immediateRoomError(id,d,d.bookingId)).filter(Boolean).map(msg=>A.note(msg,'warning')).join('')}<div class="h-select-rooms">${avail.map(r=>`<label class="h-select-room ${d.rooms.includes(r.id)?'selected':''}"><input type="${d.group?'checkbox':'radio'}" name="roomChoice" value="${e(r.number||r.id)}" ${d.rooms.includes(r.id)?'checked':''} data-change="h-draft-room" data-args="${escArgs({id:r.id})}"><div><strong>${e(r.number||r.id)}</strong><small>${e(r.type)} · ${m(r.rate)}</small></div></label>`).join('')}</div><p class="small muted">अभी भरे कमरे checkout पूरा होने के बाद ही चुने जा सकते हैं। भविष्य की booking में planned turnover अलग से उपलब्ध है।</p>${!avail.length?A.empty('अभी चेक-इन के लिए कमरा उपलब्ध नहीं','पहले checkout / तैयारी पूरी करें, दूसरा कमरा चुनें या भविष्य की booking बनाएँ।'):''}${d.rooms.map(id=>{const a=allocation(id);return `<section class="h-allocation"><div class="h-allocation-head"><strong>कमरा ${e(roomLabel(id))} · ${e(room(id)?.type||'')}</strong>${A.badge('तय किराया बदलें','gray')}</div><div class="form-grid">${field('इस कमरे का मेहमान','name_'+id,a.name,{required:true,readonly:!d.group,change:'h-draft-change'})}${field(d.dayUse?'Day-use rent ₹':'एक रात का rent ₹','rate_'+id,Number(a.rate)?a.rate:'',{type:'number',min:1,step:'0.01',required:true,change:'h-draft-change'})}${field('वयस्क','adults_'+id,a.adults,{type:'number',min:1,max:room(id)?.capacity||10,required:true,change:'h-draft-change'})}${field('महिलाएँ · वयस्कों में शामिल','female_'+id,a.female||'',{type:'number',min:0,max:a.adults,change:'h-draft-change'})}${field('बच्चे','children_'+id,Number(a.children)?a.children:'',{type:'number',min:0,max:20,change:'h-draft-change'})}</div></section>`;}).join('')}</div>${canTakeCheckinMoney()?checkinPaymentFields(d):A.note('इस role में payment दर्ज करने की अनुमति नहीं है। Room और agreed rent के साथ चेक-इन पूरा करें; receipt owner / accountant दर्ज करेंगे।')}`;}
 if(d.step===3){body=`${A.note('जाँच पूरी करके नीचे चेक-इन करें। उपलब्धता और अंतिम राशि server पर फिर जाँची जाएगी।','success')}<div class="h-review-block">${reviewRow('मुख्य मेहमान',e(d.guestName))}${reviewRow('संपर्क / शहर',e([d.phone,d.city].filter(Boolean).join(' · ')||'—'))}${reviewRow('पहचान',e(d.idType)+' · सामने और पीछे दोनों मौजूद')}${reviewRow('आगमन',A.date(d.arrival)+' · '+e(d.arrivalTime))}${reviewRow('प्रस्थान',A.date(d.departure)+' · '+e(d.departureTime))}${reviewRow('ठहराव',d.dayUse?'Day-use':stayLength(d.arrival,d.departure))}</div><div class="stack" style="margin-top:18px">${d.rooms.map(id=>{const a=allocation(id);return `<div class="h-allocation"><div class="h-allocation-head"><strong>कमरा ${e(roomLabel(id))} · ${e(a.name)}</strong><strong>${m(paise(a.rate)*(d.dayUse?1:nights(d.arrival,d.departure)))}</strong></div><p class="small muted">${a.adults} वयस्क · ${Number(a.children||0)} बच्चे · ${m(paise(a.rate))}${d.dayUse?' / Day-use':' / रात'}</p></div>`;}).join('')}</div><div class="h-review-block" style="margin-top:20px">${canTakeCheckinMoney()&&Number(d.advance)>0?reviewRow('किराए का advance',m(paise(d.advance))):''}${canTakeCheckinMoney()&&Number(d.security)>0?reviewRow('Security जमा',m(paise(d.security))):''}${canTakeCheckinMoney()&&(Number(d.advance)>0||Number(d.security)>0)?reviewRow(T('भुगतान','Payment'),e(d.method==='bank'?T('ऑनलाइन','Online'):methodLabel(d.method))+(d.method!=='cash'&&d.accountNote?' · '+e(d.accountNote):'')):''}${reviewRow('नोट',e(d.notes||'—'))}</div>`;}
 return header+(d.pcSummary?A.note(e(d.pcSummary)):'')+`<div class="h-grid-main"><form data-form="h-checkin" class="panel" id="h-checkin-form"><div style="padding:24px">${body}<div class="form-actions">${d.step>1?b('पिछला चरण','h-checkin-back',{},'secondary'):nav('कमरे','hotel')}<button type="submit" class="btn primary">${d.step===3?(d.group?'ग्रुप का चेक-इन करें':'चेक-इन करें'):'अगला चरण'}</button></div></div></form>${draftSummary()}</div>`;}
function reviewRow(k,v){return `<div class="h-review-row"><span>${uiText(k)}</span><strong data-bite-user-value>${v}</strong></div>`;}
function canTakeCheckinMoney(){return canHotelFinance()&&A.can('perm:payment_entry');}
function hasVehicle(transport){return transport==='Car'||transport==='Bike';}
function vehicleOptions(d){return hasVehicle(d.transport)?field('वाहन नंबर','vehicleNumber',d.vehicleNumber||'',{maxlength:24,required:source.named_checkin_receipts!==true,minlength:source.named_checkin_receipts===true?undefined:4}):'';}
function showCheckinStep(d,step){
 d.step=step;save();
 const heading=document.getElementById('h-checkin-steps');
 if(heading){heading.focus({preventScroll:true});heading.scrollIntoView({block:'start',behavior:'instant'});}
}
function checkinPaymentFields(d){
 const enabled=paChoices.length>0||source.named_checkin_receipts===true,online=d.method!=='cash';
 const methods=enabled?[{value:'cash',label:T('नकद','Cash')},{value:'bank',label:T('ऑनलाइन','Online')}]:methodOptions();
 const receiver=T('किसके खाते में आया?','Whose account received the payment?');
 const names=new Map();
 if(enabled&&online)for(const row of source.entries||[]){
  if(!['UPI','Bank Transfer','Card'].includes(row.method))continue;
  const name=String(row.account_note||'').trim();
  if(name&&!names.has(name.toLowerCase()))names.set(name.toLowerCase(),name);
 }
 const account=online&&paChoices.length?A.paSelect(paChoices,receiver,'accountNote',d.accountNote):enabled&&online?field(receiver,'accountNote',d.accountNote||'',{maxlength:80,list:'h-receiving-names'})+'<datalist id="h-receiving-names">'+[...names.values()].sort().map(n=>'<option value="'+e(n)+'"></option>').join('')+'</datalist>':'';
 const amount={type:'number',min:0,step:'0.01',inputmode:'decimal'};
 return '<section class="h-form-section"><h3>'+uiText(T('भुगतान','Payment'))+'</h3><div class="form-grid">'+
  field('किराए का advance ₹','advance',d.advance||'',amount)+
  field('रकम किस तरह मिली','method',d.method,{type:'select',options:methods,change:'h-draft-change'})+account+
  (online?A.note(T('ऑनलाइन रकम मिलान होने तक लंबित दिखेगी।','Online receipts show as pending until verified.')):'')+
  field('ठहराव का नोट','notes',d.notes,{placeholder:'मेहमान की विशेष ज़रूरत'})+'</div>'+
  '<details data-checkin-deposit'+(d.depositOpen||Number(d.security)>0?' open':'')+'><summary>'+uiText(T('वापस करने वाली जमा राशि','Refundable deposit'))+'</summary>'+
  field(T('जमा राशि ₹','Deposit amount ₹'),'security',d.security||'',amount)+'</details></section>';
}
function checkinReceipt(d){
 const amount=canTakeCheckinMoney()?amountInput(d.advance||0)+amountInput(d.security||0):0;
 if(!amount||d.method==='cash')return {method:'Cash',verified:false,reference:'',account_note:''};
 const name=String(d.accountNote||'').trim().replace(/\s+/g,' ');
 if((paChoices.length||source.named_checkin_receipts===true)&&!name){
  const input=document.getElementById('h-checkin-form')?.elements?.accountNote;
  input?.focus();throw Error(T('ऑनलाइन रकम किसके खाते में आई, उनका नाम भरें।','Enter the name on the receiving account.'));
 }
 return {method:serverMethod(d.method),verified:false,reference:'',account_note:name};
}
function methodOptions(){return[{value:'cash',label:'Cash'},{value:'upi',label:'UPI'},{value:'card',label:'Card'},{value:'bank',label:'Bank'}];}
function reservationRows(){const f=H.filters,q=f.resQuery.toLowerCase();return H.stays.filter(s=>['reserved','cancelled','noshow'].includes(s.status)&&inRange(s,f.resFrom,f.resTo)&&(f.resStatus==='all'||f.resStatus==='active'&&s.status==='reserved'||s.status===f.resStatus)&&(!q||[s.id,s.roomId,stayGuestName(s)].join(' ').toLowerCase().includes(q)));}
function renderReservations(){const rows=reservationRows();return navHotel('reservations')+`<div class="h-command"><div><div class="h-kicker">RESERVATIONS</div><h2>आने वाले ठहराव, साफ़ और व्यवस्थित।</h2><p>कमरे की उपलब्धता, agreed rent और advance एक साथ देखें।</p></div><div class="h-command-actions">${b('नई बुकिंग','h-booking-new',{},'primary','plus')}${b('Group booking','h-group-booking-new',{},'secondary','users')}${A.can('perm:reservation_entry')?b(T('ऑनलाइन बुकिंग अनुरोध','Online booking requests'),'h-online-stay-requests',{},'secondary'):''}</div></div><div class="h-tools">${searchField('मेहमान, बुकिंग या कमरा',H.filters.resQuery,'h-filter-input',{key:'resQuery'})}${field('इस तारीख से','from',H.filters.resFrom,{type:'date',change:'h-filter-change',args:{key:'resFrom'}})}${field('इस तारीख तक','to',H.filters.resTo,{type:'date',change:'h-filter-change',args:{key:'resTo'}})}</div><div class="h-filters">${A.tabs([{value:'active',label:'पक्की बुकिंग'},{value:'cancelled',label:'रद्द'},{value:'noshow',label:'नहीं आए'},{value:'all',label:'सभी'}],H.filters.resStatus,'h-res-status')}</div><div class="h-record-table">${rows.map(s=>`<article class="h-record"><div><div class="record-title">${e(stayGuestName(s))}</div><div class="record-meta">${e(s.id)} · कमरा ${e(roomLabel(s.roomId))}</div></div><div class="h-record-dates"><div class="small">${A.date(s.arrival)} → ${A.date(s.departure)}</div><div class="record-meta">${s.dayUse?'Day-use':stayLength(s.arrival,s.departure)} · ${e(s.source||'Direct')}</div></div><div class="h-record-status">${tag(s.status)}<small>${e(pcStatus(s))}</small></div><div class="actions">${b('बुकिंग खोलें','h-open-booking',{id:s.id},'primary')}${s.status==='reserved'?b('बदलें','h-booking-edit',{id:s.id},'secondary'):''}</div></article>`).join('')}</div>${!rows.length?A.empty('इस अवधि में बुकिंग नहीं मिली','तारीख / स्थिति बदलें या नई बुकिंग बनाएँ।',b('नई बुकिंग','h-booking-new',{},'primary')):''}`;}
function groupArrivalBlocker(s){
 if(s.status!=='reserved')return T('यह कमरा अब आने वाली बुकिंग में नहीं है।','This room no longer has a pending arrival.');
 if(s.arrival!==day)return T('चेक-इन बुकिंग की तारीख पर खोलें।','Open check-in on the booked arrival date.');
 const r=room(s.roomId);
 if(hk()&&r?.condition==='cleaning')return T('इस कमरे की सफाई अभी चल रही है।','This room is still being cleaned.');
 return immediateRoomError(s.roomId,s,s.id);
}
function groupArrivalAction(s){
 if(s.status!=='reserved'||!A.can('perm:guest_entry')||!A.can('perm:checkin'))return '';
 const blocker=groupArrivalBlocker(s);
 return blocker?'<small class="muted">'+e(blocker)+'</small>':
  b(T('इस कमरे का चेक-इन','Check in this room'),'h-group-arrival',{id:s.id,groupId:s.groupId},'primary','check');
}
function groupArrivalRooms(groupId){
 if(!groupId||!H.groups.some(g=>g.id===groupId))return [];
 return H.stays.filter(s=>s.groupId===groupId&&s.status==='reserved');
}
function groupNeedsIndividualArrival(s){
 const g=guest(s.guestId);
 return !g||g.is_oci||!['india','indian','bharat','भारत'].includes(String(g.country||'India').trim().toLowerCase());
}
function canReviewGroupArrival(rooms){
 return rooms.length>=2&&rooms.length<=15&&A.can('perm:guest_entry')&&
  A.can('perm:reservation_entry')&&A.can('perm:checkin')&&
  rooms.every(s=>!groupArrivalBlocker(s)&&!groupNeedsIndividualArrival(s));
}
function groupArrivalReviewButton(groupId){
 return canReviewGroupArrival(groupArrivalRooms(groupId))?
  b(T('सभी बाकी कमरों का चेक-इन','Check in all remaining rooms'),'h-group-arrival-review',{groupId},'primary','check'):'';
}
function groupArrivalPanel(s){
 if(!s.groupId||!H.groups.some(g=>g.id===s.groupId))return '';
 const rooms=H.stays.filter(member=>member.groupId===s.groupId);
 const arrived=rooms.filter(member=>member.status==='inhouse'||member.status==='checkedout').length;
 const progress=A.note(T(arrived+' / '+rooms.length+' कमरों का चेक-इन हुआ।','Check-in complete for '+arrived+' of '+rooms.length+' rooms.'));
 const rows=rooms.map(member=>'<div class="record"><div class="record-main"><strong>'+
  e(roomLabel(member.roomId))+'</strong><div class="record-meta">'+A.date(member.arrival)+' → '+A.date(member.departure)+
  '</div></div>'+tag(member.status)+'<div class="actions">'+groupArrivalAction(member)+'</div></div>').join('');
 return A.panel(T('ग्रुप के कमरों का चेक-इन','Group room check-in'),progress+'<div class="record-list">'+rows+'</div>',groupArrivalReviewButton(s.groupId));
}
// Pre-arrival intake. The canonical booking action remains the only check-in writer.
let pcKey='',pcTimer,pcRows={},pcEnabled=false,pcSeq=0;
const pcLinks=new Map();
function pcClear(){pcSeq++;if(pcTimer!=null)root.clearTimeout?.(pcTimer);pcTimer=null;pcEnabled=false;pcKey='';pcRows={};pcLinks.clear()}
const pcAllowed=()=>A.can('cap:reservations')&&A.can('perm:reservation_entry');
const pcReviewer=()=>A.can('perm:guest_entry')&&A.can('perm:checkin')&&A.can('cap:guest_register');
async function pcRpc(action,id=null,revision=null,reason=null){
 const scope=A.scope();
 const result=await A.rpc('bite_pc_staff',{p_property:scope.propertyId,p_stay:id,p_action:action,p_revision:revision,p_reason:reason});
 A.assertCurrent(scope);return result;
}
function pcChime(){
 if(!A.s.settings?.sound||!root.AudioContext)return;
 try{const c=new root.AudioContext(),osc=c.createOscillator(),g=c.createGain();
 osc.frequency.value=740;g.gain.value=.06;g.gain.exponentialRampToValueAtTime(.0001,c.currentTime+.32);
 osc.connect(g);g.connect(c.destination);osc.onended=()=>void c.close();osc.start();osc.stop(c.currentTime+.34)}catch{}
}
async function pcSync(scope){
 if(!root.setTimeout||!root.clearTimeout||!pcAllowed()||!root.crypto?.randomUUID||!A.ctx?.sb?.rpc)return;
 if(pcKey!==scope.key){pcClear();pcKey=scope.key}
 const seq=++pcSeq;if(pcTimer!=null)root.clearTimeout?.(pcTimer);
 try{
 if(root.document?.hidden)return;
 const result=await pcRpc('list');A.assertCurrent(scope);
 if(seq!==pcSeq)return;
 const rows=result.rows||{},fresh=Object.keys(rows).some(id=>rows[id].status==='submitted'&&rows[id].revision!==pcRows[id]?.revision);
 const changed=pcEnabled!==!!result.enabled||JSON.stringify(rows)!==JSON.stringify(pcRows);
 pcEnabled=!!result.enabled;pcRows=rows;
 for(const [id,item] of pcLinks)if(item.rev!==rows[id]?.revision)pcLinks.delete(id);
 if(fresh){pcChime();A.toast(T('प्री चेक-इन मिला · बुकिंग देखें','Pre check-in received · Open reservations'))}
 if(changed&&!A.modalOptions&&!A.busy&&['reservations','reservation-detail','home','notifications'].includes(A.view))A.refresh();
 }catch{if(seq===pcSeq&&!A.current(scope))pcClear()}
 finally{if(seq===pcSeq&&pcEnabled&&A.current(scope))pcTimer=root.setTimeout(()=>void pcSync(scope),90000)}
}
function pcStatus(s){
 if(!pcEnabled||!pcAllowed()||pcKey!==A.scope().key||s.status!=='reserved')return '';
 const state=pcRows[s.id]?.status;
 return ({sent:T('भेजा','Sent'),submitted:T('भरा गया','Submitted'),correction:T('सुधार चाहिए','Correction required'),approved:T('मंजूर','Approved'),expired:T('समाप्त','Expired')})[state]||T('भेजा नहीं','Not sent');
}
function hasReadyPrecheck(s){
 return !!s&&!s.groupId&&!!pcStatus(s)&&pcReviewer()&&pcRows[s.id]?.status==='approved';
}
function pcPanel(s){
 const status=pcStatus(s);if(!status)return '';
 const item=pcRows[s.id],phase=item?.status;
 const button=(label,op,kind='secondary')=>b(label,'h-pc',{id:s.id,op,rev:item?.revision||null},kind);
 const ready=phase==='submitted'||phase==='approved',link=pcLinks.get(s.id);
 let buttons='';
 if(ready){
 if(pcReviewer())buttons+=button(T('जाँचें','Review'),'review',phase==='approved'?'secondary':'primary');
 if(hasReadyPrecheck(s))buttons=button(T('भरा हुआ चेक-इन खोलें','Open prefilled check-in'),'prefill','primary')+buttons;
 if(s.groupId)buttons+=A.note(T('ग्रुप के हर कमरे की पहचान और व्यक्ति संख्या अलग मिलाएँ।','Check each group room and its occupants separately.'));
 }else{
 if(link&&phase!=='expired'&&link.rev===item?.revision)buttons+=button(T('लिंक कॉपी','Copy link'),'copy')+button(T('WhatsApp पर भेजें','Send on WhatsApp'),'share')+button(T('भेजने की पुष्टि','Mark sent'),'sent');
 buttons+=button(item?T('पुराना लिंक बदलें','Replace link'):T('सुरक्षित लिंक बनाएँ','Generate secure link'),'issue','primary');
 }
 if(item&&phase!=='expired')buttons+=button(T('लिंक और आवेदन रद्द करें','Revoke link & submission'),'revoke');
 return A.panel(T('प्री चेक-इन','Pre check-in')+' · '+status,`<p>${e(T('केवल बुकिंग वाले व्यक्ति को भेजें। WhatsApp पर भेजने के बाद पुष्टि करें। नया लिंक पुराने को बंद कर देगा।','Share privately with the booked guest. Confirm after sending. Replacing a link invalidates it.'))}</p>${item?'<p>'+e(T('समाप्ति','Expires'))+' · '+e(new Date(item.expires).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}))+' IST</p>':''}<div class="actions">${buttons}</div>`);
}
function pcNotices(){
 if(!pcEnabled||pcKey!==A.scope().key||!pcAllowed())return [];
 return H.stays.filter(s=>s.status==='reserved'&&pcRows[s.id]?.status==='submitted').map(s=>({id:'pc:'+pcRows[s.id].revision,title:T('प्री चेक-इन जाँचें','Review pre check-in'),body:A.date(s.arrival)+' · '+roomLabel(s.roomId),route:'reservation-detail',params:{id:s.id},kind:'guest-arrival',urgent:true}));
}
actionHotel('h-pc','reservation_entry',async({id,op,rev})=>{
 const scope=A.scope(),s=requiredStay(id);
 if(!pcAllowed()||scope.key!==pcKey||s.status!=='reserved'||(pcRows[id]?.revision||null)!==rev)throw Error('Refresh booking');
 if(op==='copy'||op==='share'){
 const item=pcLinks.get(id);if(!item||item.rev!==rev||Date.parse(pcRows[id].expires)<=Date.now())throw Error('Renew link');
 if(op==='copy')return A.copy(item.url);
 const phone=String(guest(s.guestId)?.phone||'').replace(/\D/g,'');
 const number=phone.length===10?'91'+phone:phone;
 if(!/^\d{8,15}$/.test(number))throw Error('Verify guest mobile');
 const msg=T('नमस्कार','Hello')+' '+stayGuestName(s)+',\n'+T('आपका स्वागत है · ','Welcome to ')+A.s.property.name+'\n'+s.arrival+' → '+s.departure+'\n'+T('कृपया आगमन से पहले निजी फ़ॉर्म भरें। लिंक आगे न भेजें। मूल पहचान पत्र साथ लाएँ।','Please complete your private pre check-in before arrival. Do not forward this link. Carry original ID.')+'\n'+item.url;
 return root.open('https://wa.me/'+number+'?text='+encodeURIComponent(msg),'_blank','noopener,noreferrer');
 }
 if((op==='revoke'||op==='issue'&&rev)&&!root.confirm(T('पुराना लिंक और विवरण हट जाएँगे। जारी रखें?','Discard the previous link and details?')))return;
 if(['review','prefill','approve','correct'].includes(op)&&!pcReviewer())throw Error('Review permission required');
 const reason=op==='correct'?document.getElementById('pc-reason')?.value:null;
 const result=await pcRpc(op,id,rev,reason);A.assertCurrent(scope);
 if(op==='issue'){
 const url=new URL('assets/bite-arrival.html',root.location.href);url.hash=result.token;
 pcLinks.set(id,{url:url.href,rev:result.revision});
 }
 if(op==='review'||op==='prefill'){
 const d=result.data,photos=[];
 try{
 for(const side of ['front','back']){
 if(!result[side])continue;
 const bytes=Uint8Array.from(root.atob(result[side]),c=>c.charCodeAt(0));
 const sourceBlob=new root.Blob([bytes],{type:'image/jpeg'});
 const prepared=await root.BiteGuestDocuments.prepare(sourceBlob);
 A.assertCurrent(scope);
 const blob=prepared instanceof root.Blob?prepared:prepared.blob||prepared.file;
 photos.push({side,blob,url:root.URL.createObjectURL(blob)});
 }
 const dispose=()=>photos.splice(0).forEach(p=>root.URL.revokeObjectURL(p.url));
 if(op==='prefill'){
 if(s.groupId||active(s.roomId))throw Error('Review room assignment');
 if(!hasReadyPrecheck(stay(id))||pcRows[id]?.revision!==rev||result.revision&&result.revision!==rev)
    throw Error(T('बुकिंग फिर से जाँचें।','Review this booking again.'));
 await beginStay({bookingId:id});A.assertCurrent(scope);
 const draft=H.draft;if(A.view!=='checkin'||draft?.bookingId!==id||draft.guestId!==s.guestId||pcRows[id]?.revision!==rev)throw Error('Reopen booking');
 Object.assign(draft,{guestName:d.name,phone:d.phone,city:d.city,country:d.country,idType:d.idType,idLast4:d.last4,isOci:d.foreign?.visa_status==='oci',foreign:d.foreign||{},arrivalTime:d.time,maskedConfirmed:false,front:'',back:'',pcRevision:rev,pcSummary:[T('प्री चेक-इन से जानकारी भरी गई। मूल पहचान पत्र मिलाएँ।','Filled from pre check-in. Check original ID.'),d.idType==='Aadhaar'?T('ऑनलाइन आधार की फोटो नहीं ली गई। रिसेप्शन पर केवल मास्क की हुई प्रति लें।','No Aadhaar photo collected online. Use a masked copy at reception.'):'',d.companions.join(', '),d.request].filter(Boolean).join(' · ')});
 for(const {side,blob,url} of photos){urls.add(url);fileDrafts.set(side,{blob,url,name:side+'.jpg',mime_type:blob.type,byte_size:blob.size,documentId:root.crypto.randomUUID()});draft[side]=url}
 photos.length=0;save();return;
 }
 const props=[d.name,d.phone,d.city,d.country,d.idType+' •••• •••• '+d.last4,d.time,d.companions.join(', '),d.request,...Object.values(d.foreign||{})];
 const footer=pcRows[id]?.status==='submitted'?b(T('सुधार के लिए लौटाएँ','Reject & request correction'),'h-pc',{id,rev,op:'correct'},'secondary')+b(T('मंजूर करें','Approve'),'h-pc',{id,rev,op:'approve'},'primary'):'';
 A.modal({title:T('पहचान और बुकिंग जाँचें','Review identity and booking'),onClose:dispose,body:`<p>${props.filter(Boolean).map(e).join('<br>')}</p><p>${e(T('मूल ID आगमन पर जाँचें। मंजूरी से चेक-इन नहीं होता।','Verify originals on arrival. Approval does not check in the guest.'))}</p>${photos.map(p=>`<img style="max-width:100%" src="${e(p.url)}" alt="${p.side}">`).join('')}<label>${T('सुधार का कारण','Correction reason')}<select id="pc-reason"><option value="identity">ID</option><option value="arrival">${T('समय','Arrival')}</option><option value="guest">${T('मेहमान','Guest')}</option></select></label>`,footer});return;
 }catch(err){photos.forEach(p=>root.URL.revokeObjectURL(p.url));throw err}
 }
 if(op==='approve'||op==='correct')A.close();
 await pcSync(scope);A.assertCurrent(scope);A.refresh();
});

function bookingDetail(){const s=A.p.id?stay(A.p.id):H.stays.find(x=>x.status==='reserved');if(!s)return A.empty('बुकिंग सूची खोलें','किसी बुकिंग पर क्लिक करके पूरी जानकारी देखें।',nav('बुकिंग','reservations'));const g=guest(s.guestId);return stayBanner(s)+pcPanel(s)+`<div class="h-grid-main"><div class="stack">${groupArrivalPanel(s)}${A.panel('बुकिंग की जानकारी',`<div class="h-detail-cells">${cell('कमरा',e(roomLabel(s.roomId))+' · '+e(room(s.roomId)?.type||''))}${cell('तय किराया',m(s.rate))}${cell('आगमन',A.date(s.arrival)+' · '+e(s.arrivalTime))}${cell('प्रस्थान',A.date(s.departure)+' · '+e(s.departureTime))}${cell('लोग',s.adults+' वयस्क · '+s.children+' बच्चे')}${cell('स्रोत',e(s.source||'Direct'))}${cell('शहर',e(g?.city||'—'))}${cell('फोन',e(g?.phone||'—'))}${cell('नोट',e(s.notes||'—'))}</div>`)}${s.status==='reserved'?A.panel('बुकिंग के काम',`<div class="h-action-grid">${(s.groupId&&H.groups.some(g=>g.id===s.groupId))||hasReadyPrecheck(s)?'':tile('मेहमान आ गए','दोनों ID की जाँच करके चेक-इन','h-start',{bookingId:s.id},'check')}${tile('बुकिंग बदलें','तारीख, कमरा, किराया या लोग','h-booking-edit',{id:s.id},'edit')}${['owner','manager'].includes(currentProperty()?.role)?tile('Welcome message','Review hotel location and WhatsApp message','h-booking-welcome',{id:s.id},'file'):''}${canHotelFinance()&&['owner','manager'].includes(currentProperty()?.role)?tile('Advance receipt','Print / Save PDF or copy group receipt','h-booking-advance-receipt',{id:s.id},'file'):''}${tile('रद्द करें','कारण और advance का निपटारा','h-cancel',{id:s.id,status:'cancelled'},'close')}${tile('नहीं आए','No-show दर्ज करें, इतिहास बनाए रखें','h-cancel',{id:s.id,status:'noshow'},'clock')}</div>`):A.note(T('यह बुकिंग '+stateLabel(s.status)+' है। मूल जानकारी और activity बनी रहती है।','Booking status: '+A.localize(stateLabel(s.status))+'. Original details and activity remain intact.'))}${A.panel('बुकिंग की activity',hist(s))}</div><aside class="h-summary"><div class="h-kicker">BOOKING SUMMARY</div>${sumRow('अनुमानित rent',m(s.rate*(s.dayUse?1:nights(s.arrival,s.departure))))}${sumRow('किराए का advance',m(paid(s)))+sumRow('Security अलग',m(held(s)))}${sumRow('आगमन पर लेना',m(Math.max(0,s.rate*(s.dayUse?1:nights(s.arrival,s.departure))-paid(s))),'due')}<div class="actions">${s.status==='reserved'?b('Advance दर्ज करें','h-payment',{id:s.id,booking:true},'secondary'):''}${b('बुकिंग सारांश','h-booking-summary',{id:s.id},'secondary')}</div><p class="small muted">किराए का advance canonical receipt है। Security उससे अलग जमा रहता है।</p></aside></div>`;}
function registerRows(history=false){const f=H.filters,q=f.registerQuery.toLowerCase();return H.stays.filter(s=>!['cancelled','noshow','reserved'].includes(s.status)&&(!history||s.status==='checkedout')&&inRange(s,f.registerFrom,f.registerTo)&&(history||f.registerStatus==='all'||f.registerStatus===s.status)&&(!q||[s.id,s.roomId,stayGuestName(s),guest(s.guestId)?.city].join(' ').toLowerCase().includes(q))&&(!A.p.roomId||s.roomId===A.p.roomId||s.assignments?.some(x=>x.roomId===A.p.roomId)));}
function renderRegister(history=false){const rows=registerRows(history);return navHotel(history?'hotel-history':'guest-register')+`<div class="h-tools">${searchField('मेहमान, शहर या कमरा खोजें',H.filters.registerQuery,'h-filter-input',{key:'registerQuery'})}${field('Stay date से','from',H.filters.registerFrom,{type:'date',change:'h-filter-change',args:{key:'registerFrom'}})}${field('Stay date तक','to',H.filters.registerTo,{type:'date',change:'h-filter-change',args:{key:'registerTo'}})}<div class="actions">${b('फ़िल्टर वाला CSV','h-register-export',{history},'secondary','download')}${A.p.roomId?nav('सभी कमरे',history?'hotel-history':'guest-register',{},'ghost'):''}</div></div>${!history?`<div class="h-filters">${A.tabs([{value:'all',label:'सभी ठहराव'},{value:'inhouse',label:'अभी ठहरे हुए'},{value:'checkedout',label:'चेकआउट पूरा'}],H.filters.registerStatus,'h-register-status')}</div>`:''}${A.p.roomId?A.note(T('कमरा '+A.p.roomId+' से जुड़े ठहराव दिख रहे हैं।','Showing stays linked to room '+A.p.roomId+'.')):''}<div class="h-record-table">${rows.map(s=>`<article class="h-record"><div><div class="record-title">${e(stayGuestName(s))}</div><div class="record-meta">${e(guest(s.guestId)?.city||'शहर नहीं दिया')} · ${e(s.id)}</div></div><div class="h-record-dates"><div class="small">${A.date(s.arrival)} → ${A.date(s.departure)}</div><div class="record-meta">कमरा ${e(roomLabel(s.roomId))} · ${s.adults} वयस्क / ${s.children} बच्चे</div></div><div class="h-record-status">${tag(s.status)}</div><div class="actions">${b('मेहमान','h-guest-profile',{id:s.guestId},'primary')}${b('ठहराव','h-open-stay',{id:s.id},'secondary')}</div></article>`).join('')}</div>${!rows.length?A.empty('इस अवधि में रिकॉर्ड नहीं मिला','तारीख या खोज बदलें।'):''}`;}
function renderGuest(){const g=guest(A.p.id)||H.guests[0];if(!g)return A.empty('मेहमान का रिकॉर्ड उपलब्ध नहीं','रजिस्टर खोलें और वर्तमान मेहमान चुनें।',nav('रजिस्टर','guest-register'));const ss=H.stays.filter(s=>s.guestId===g.id);return `<section class="h-stay-banner"><div class="h-stay-identity">${guestAvatar(g.name)}<div><div class="h-kicker">GUEST PROFILE · <span title="Guest ID: ${e(g.id)}">${e(g.id.slice(0,8))}</span></div><h2>${e(g.name)}</h2><p class="small muted">${e(g.city||'शहर नहीं दिया')} · ${ss.length} ठहराव / बुकिंग</p></div></div><div class="actions">${b('जानकारी बदलें','h-guest-edit',{id:g.id},'secondary')}${b('नई बुकिंग','h-booking-new',{guestId:g.id},'primary')}</div></section><div class="h-grid-main"><div class="stack">${A.panel('मेहमान की जानकारी',`<div class="h-detail-cells">${cell('नाम',e(g.name))}${cell('शहर',e(g.city||'—'))}${cell('मोबाइल',e(g.phone||'नहीं दिया'))}${cell('पहचान का प्रकार',e(g.idType||'—'))}${cell('ID सामने',g.front?'फोटो उपलब्ध':'नहीं जोड़ा')}${cell('ID पीछे',g.back?'फोटो उपलब्ध':'नहीं जोड़ा')}</div><div class="actions" style="margin-top:18px">${b('ID फोटो देखें','h-guest-id',{id:g.id},'secondary','file')}${b('सभी सुरक्षित प्रतियाँ','h-guest-documents',{id:g.id},'secondary','file')}</div>`)}${A.panel('ठहराव का इतिहास',ss.map(s=>miniStay(s,s.status==='reserved')).join('')||A.empty('कोई ठहराव नहीं','नई बुकिंग या चेक-इन से शुरुआत करें।'))}</div><aside class="h-summary"><div class="h-kicker">GUEST NOTES</div><p style="line-height:1.8">${e(g.notes||'इस मेहमान के लिए कोई अतिरिक्त नोट नहीं।')}</p><div class="actions">${b('नोट बदलें','h-guest-note',{id:g.id},'secondary','edit')}${b('चेक-इन में इस्तेमाल करें','h-use-guest-checkin',{id:g.id},'primary')}</div>${A.note('ID सार्वजनिक बिल या share summary में शामिल नहीं होते।')}</aside></div>`;}
function renderGroup(){const gr=H.groups.find(g=>g.id===A.p.id);if(!gr)return A.empty('ग्रुप ठहराव बनाएँ','एक मेहमान के साथ कई कमरों का किराया और आवंटन तय करें।',b('परिवार / ग्रुप','h-start',{group:true},'primary'));const ss=H.stays.filter(s=>s.groupId===gr.id),alive=ss.filter(s=>s.status==='inhouse');return `<section class="h-stay-banner"><div><div class="h-kicker">${e(gr.id)} · GROUP STAY</div><h2>${e(gr.name)}</h2><p class="small muted">${ss.length} कमरे · ${ss.reduce((n,s)=>n+s.adults+s.children,0)} मेहमान · ${A.date(gr.arrival)}</p></div><div class="actions">${groupArrivalReviewButton(gr.id)}${b('चुने कमरे checkout','h-checkout-start',{ids:alive.map(x=>x.id)},'primary')}${b('संयुक्त bill','h-invoice',{ids:ss.map(x=>x.id)},'secondary')}</div></section><div class="metrics">${A.metric('कमरे',ss.length,alive.length+T(' में मेहमान हैं',' occupied'))}${A.metric('कुल बिल',m(ss.reduce((n,s)=>n+total(s),0)),'सभी folio मिलाकर')}${A.metric('लेना बाकी',m(ss.reduce((n,s)=>n+due(s),0)),'मिल चुकी रकम अलग','orange')}${A.metric('Security जमा',m(ss.reduce((n,s)=>n+held(s),0)),'अलग सुरक्षित')}</div><div class="h-record-table">${ss.map(s=>`<article class="h-record"><div><div class="record-title">कमरा ${e(roomLabel(s.roomId))} · ${e(stayGuestName(s))}</div><div class="record-meta">${s.adults} वयस्क · ${s.children} बच्चे · ${e(s.id)}</div></div><div class="h-record-dates">${A.date(s.arrival)} → ${A.date(s.departure)}<div class="record-meta">${m(s.rate)} agreed rent</div></div><div class="h-record-status">${tag(s.status)}</div><div class="actions">${groupArrivalAction(s)}${s.status==='reserved'?b(T('बुकिंग खोलें','Open reservation'),'h-open-booking',{id:s.id},'secondary'):b('ठहराव','h-open-stay',{id:s.id},'primary')}${b('Folio','h-open-folio',{id:s.id},'secondary')}</div></article>`).join('')}</div>`;}
function newCheckout(ids=[]){return {ids,method:'cash',applyDeposit:true,cash:'',upi:0,card:0,allowCredit:false};}
function checkoutData(){const c=H.checkout||(H.checkout=newCheckout());const ss=c.ids.map(stay).filter(s=>s&&s.status==='inhouse');const balance=ss.reduce((n,s)=>n+due(s),0),security=ss.reduce((n,s)=>n+held(s),0),applied=c.applyDeposit?ss.reduce((n,s)=>n+Math.min(held(s),due(s)),0):0;return {c,ss,balance,security,applied,payable:balance-applied,returns:security-applied};}
function checkoutPending(s){return s.totals?.pending!=null&&s.totals.pending!==0;}
function checkoutNeedsAttention(ss){
 return ss.map(s=>{
  const actions=[],details=[],folio=source.folios.find(f=>f.id===s.folioId);
  if(canDecide()&&A.can('perm:stay_manage')&&folio?.status==='open'&&!folio.checkout_policy&&!folio.invoice_number&&!folio.invoice_snapshot){
   actions.push(b(T('तारीख / किराया जाँचें','Review dates / rent'),'h-amend',{id:s.id},'secondary'));
   if(!s.dayUse&&s.departure>localMinute(deskNow()).slice(0,10))details.push(A.note(T('यदि अतिथि तय तारीख से पहले जा रहा है और Owner सहमत हैं, नई checkout तारीख व agreed rent जाँचें। पुराने भुगतान या खाने की entries अपने आप नहीं बदलेंगी।','If the guest is leaving before the agreed date and the owner agrees, review the new checkout date and agreed rent. Existing payments and food entries are not automatically changed.')));
  }
  if(checkoutPending(s)){
   details.push(A.note(T('पुष्टि बाकी: ','Pending verification: ')+m(s.totals.pending)+'. '+T('Checkout से पहले वास्तविक receipt जाँचें।','Review the actual receipt before checkout.'),'warning'));
   actions.push(b(T('Pending receipts देखें','View pending receipts'),'h-pending-list',{id:s.id},'secondary'));
   if(!A.can('perm:payment_verify'))details.push(A.note(T('पुष्टि या void करने के लिए अधिकृत कर्मचारी से कहें।','Ask an authorized employee to confirm or void the receipt.')));
  }
  if(s.totals?.balance<0)details.push(A.note(T('मेहमान का credit बाकी है। अधिकृत निपटारे के बाद checkout करें।','Guest credit remains. Settle it through the authorized workflow before checkout.'),'warning'));
  return actions.length||details.length?A.panel(T('कमरा ','Room ')+e(roomLabel(s.roomId)),details.join('')+'<div class="actions">'+actions.join('')+'</div>'):'';
 }).join('');
}
function checkoutBlocked(ss){return !ss.length||ss.some(s=>!s.totals||Object.values(s.totals).some(n=>n===null||!Number.isSafeInteger(n))||checkoutPending(s)||s.totals.balance<0);}
function checkoutReview(ss,security,applied,returns,payable){
 if(!ss.length||!canHotelFinance())return '';
 const lines=ss.flatMap(s=>charges(s,'all')),seen=new Set();
 let rent=0,food=0,tax=0,other=0;
 for(const x of lines){
   const included=seen.has(x.id)?0:(x.sourceTaxPaise||0)*Math.sign(x.amountPaise);
   seen.add(x.id);
   if(x.kind==='tax'){tax+=x.amountPaise;continue}
   tax+=included;
   if(x.kind==='room')rent+=x.amountPaise-included;
   else if(x.billId||x.kind==='food')food+=x.amountPaise-included;
   else other+=x.amountPaise-included;
 }
 const work=ss.flatMap(serviceFor);
 return A.panel(T('अंतिम समीक्षा','Checkout review'),
 [[T('कमरा','Rent'),rent],[T('खाना','Food'),food],[T('अन्य','Other'),other],[T('टैक्स','Tax'),tax],[T('अग्रिम और भुगतान','Advance and receipts'),ss.reduce((n,s)=>n+paid(s,'all'),0)],[T('सिक्योरिटी','Security'),security],[T('समायोजन','Applied'),applied],[T('वापसी','Return'),returns],[T('अंतिम देय','Final due'),payable]].map(([label,n])=>sumRow(label,m(n))).join('')+
 (guestServiceUnavailable?A.note(T('सेवा की पुष्टि बाकी','Service status unavailable')):'')+
 (work.length?nav(T('शेष काम','Open tasks')+' · '+work.length,'room-service'):''));}
function renderCheckout(){const {c,ss,balance,security,applied,payable,returns}=checkoutData();const all=H.stays.filter(s=>s.status==='inhouse');if(!all.length)return A.empty('सभी मेहमानों का चेकआउट हो चुका है','सहेजे हुए bills देखें या नया चेक-इन करें।',nav('बिल देखें','guest-bills'));if(c.cash==='')c.cash=rupees(payable);return ss.filter(s=>{const q=source.checkout_quotes?.[s.id];return q&&(q.requires_review||Number(q.late_fee)>0||Number(q.early_credit)>0);}).map(departureCard).join('')+checkoutNeedsAttention(ss)+checkoutReview(ss,security,applied,returns,payable)+`<form data-form="h-checkout" id="h-checkout-form"><div class="h-grid-main"><div class="stack">${A.panel('किस कमरे का चेकआउट?',`<div class="stack">${all.map(s=>`<label class="h-checkout-pick ${c.ids.includes(s.id)?'selected':''}"><input type="checkbox" name="stays" value="${e(s.id)}" ${c.ids.includes(s.id)?'checked':''} data-change="h-checkout-pick" data-args="${escArgs({id:s.id})}"><div><strong>${e(roomLabel(s.roomId))} · ${e(stayGuestName(s))}</strong><small>${A.date(s.departure)} · ${e(s.id)}${s.groupId?' · '+e(s.groupId):''}</small></div><span class="amount">${m(due(s))}</span></label>`).join('')}</div>`)}${A.panel('Security जमा निपटाएँ',`<div class="h-block-options"><label class="h-block-option"><input type="radio" name="depositMode" value="apply" ${c.applyDeposit?'checked':''} data-change="h-checkout-deposit"><div><strong>सहमति से बिल में लगाएँ</strong><small>${e(T(m(applied)+' bill में लगेगा, '+m(returns)+' अलग लौटेगा।',m(applied)+' applied to the bill; '+m(returns)+' returned separately.'))}</small></div></label><label class="h-block-option"><input type="radio" name="depositMode" value="return" ${!c.applyDeposit?'checked':''} data-change="h-checkout-deposit"><div><strong>पूरी security अलग लौटाएँ</strong><small>${e(T('Security '+m(security)+' की वापसी; bill का भुगतान अलग दर्ज करें।','Return security of '+m(security)+'; record bill payment separately.'))}</small></div></label></div>`)}${A.panel('अभी मिलने वाली रकम',`<div class="form-grid">${field('भुगतान का तरीका','method',c.method,{type:'select',options:[{value:'cash',label:'Cash'},{value:'upi',label:'UPI'},{value:'card',label:'Card'},{value:'split',label:'Cash + UPI'},{value:'credit',label:'अभी पूरा Guest Khata'}],change:'h-checkout-method'})}${c.method==='cash'||c.method==='split'?field('Cash मिला ₹','cash',c.cash,{type:'number',min:0,step:'0.01',required:true}):''}${c.method==='upi'||c.method==='split'?field('UPI मिला ₹','upi',c.upi,{type:'number',min:0,step:'0.01',required:true}):''}${c.method==='card'?field('Card मिला ₹','card',c.card,{type:'number',min:0,step:'0.01',required:true}):''}${field('रसीद संदर्भ','reference',c.reference||'',{placeholder:'Receipt / UPI reference'})}${paymentVerificationFields(c.method,c)}${field('खाते की अंतिम तारीख','dueDate',c.dueDate||addDays(day,7),{type:'date'})}${field('बाकी रखने का कारण','creditReason',c.creditReason||'')}${returns?`<label class="check-row"><input type="checkbox" name="depositReturned" value="yes" required>मेहमान को ${m(returns)} security वास्तव में लौटाई है</label>`:''}${security?field('Security वापसी का तरीका','returnMethod',c.returnMethod||'cash',{type:'select',options:methodOptions()}):''}</div><label class="check-row" style="margin-top:16px"><input type="checkbox" name="allowCredit" value="yes" ${c.allowCredit||c.method==='credit'?'checked':''}> बची रकम को मेहमान खाते में स्पष्ट रूप से रखें</label>${A.note('केवल मिली रकम दर्ज करें। UPI / Card की वास्तविक receipt verify करें। बाकी Guest Khata में रखने पर उसी canonical folio से बाद की receipt जुड़ेगी।')}`)}</div><aside class="h-summary"><div class="h-kicker">CHECKOUT REVIEW · ${ss.length} कमरे</div>${sumRow('कुल bill',m(ss.reduce((n,s)=>n+total(s),0)))}${sumRow('पहले मिल चुके',m(ss.reduce((n,s)=>n+paid(s),0)))}${sumRow('बिल में बाकी',m(balance))}${sumRow('Security से लगाया',m(applied))}${sumRow('अभी लेना',m(payable),'due')}${sumRow('Security अलग लौटाना',m(returns))}<p class="small muted">चेकआउट के बाद कमरे ${hk()?'हाउसकीपिंग में जाएँगे':'सीधे उपलब्ध हो जाएँगे'}।</p><div class="actions"><button class="btn primary" type="submit" ${checkoutBlocked(ss)?'disabled':''}>जाँचकर आगे बढ़ें</button>${nav('बिल पर वापस','guest-bills')}</div></aside></div></form>`;}
function renderHousekeeping(){if(!hk())return A.empty('हाउसकीपिंग बंद है','खाली हुए कमरे सीधे उपलब्ध होते हैं। इसे सुविधाओं की सेटिंग से फिर चालू कर सकते हैं।',nav('कमरे','hotel'));const f=H.filters.housekeeping,tt=H.tasks.filter(t=>f==='all'||f==='open'&&t.status!=='done'||f==='unassigned'&&!t.assigned_to&&t.status!=='done'||f==='done'&&t.status==='done');return navHotel('housekeeping')+guestAssistancePanel()+`<div class="metrics">${A.metric('बाकी काम',H.tasks.filter(x=>x.status!=='done').length,'Assignment और readiness')}${A.metric('काम जारी',H.tasks.filter(x=>x.status==='doing').length,'टीम काम कर रही है','orange')}${A.metric('तैयार कमरे',H.rooms.filter(r=>roomStatus(r,day)==='ready').length,'अगले चेक-इन के लिए','green')}${A.metric('DND',H.stays.filter(s=>s.status==='inhouse'&&s.dnd).length,'अभी परेशान न करें')}</div><div class="h-tools"><div class="h-filters">${A.tabs([{value:'open',label:'बाकी काम'},{value:'unassigned',label:T('बिना कर्मचारी','Unassigned')},{value:'done',label:'पूरे हुए'},{value:'all',label:'सभी'}],f,'h-hk-filter')}</div>${b('काम जोड़ें','h-hk-edit',{},'secondary','plus')}</div><div class="h-service-grid">${tt.map(t=>`<article class="h-service-card"><div class="row spread"><span class="h-kicker">कमरा ${e(roomLabel(t.roomId))}</span>${A.badge(t.status==='done'?'सफाई पूरी':t.status==='doing'?'काम जारी':'बाकी',t.status==='done'?'green':t.status==='doing'?'orange':'gray')}</div><h3>${e(t.title)}</h3><p class="small muted">${e(t.notes)}</p><div class="h-review-block">${reviewRow('ज़िम्मेदारी',e(t.assigned))}${reviewRow('प्राथमिकता',e(t.priority))}</div>${active(t.roomId)?.dnd?A.note('इस कमरे पर DND है। मेहमान की अनुमति से ही आगे बढ़ें।','warning'):''}<div class="h-service-progress"><i class="done"></i><i class="${t.status!=='todo'?'done':''}"></i><i class="${t.status==='done'?'done':''}"></i></div><div class="actions">${t.status!=='done'?b(t.status==='todo'?'काम शुरू करें':'सफाई पूरी करें','h-hk-next',{id:t.id},'primary'):b('कमरा देखें','h-open-room',{id:t.roomId},'secondary')}${b('Assignment / नोट','h-hk-edit',{id:t.id},'secondary')}</div></article>`).join('')}</div>${!tt.length?A.empty('इस सूची में कोई काम नहीं','कमरे की नई preparation task यहाँ आएगी।',b('काम जोड़ें','h-hk-edit',{},'secondary')):''}`;}
function workTrail(x){
 const member=H.members.find(m=>m.user_id===(x.assigned_to||x.accepted_by)),start=Date.parse(x.requested_at||x.created_at);
 const minutes=Number.isFinite(start)?Math.max(0,Math.floor((Date.now()-start)/60000))+' min':'—';
 const taken=x.accepted_at?localTime(x.accepted_at,'—'):'—';
 return '<p class="bite-clock">'+e(minutes)+' · '+e(member?.name||T('रिसेप्शन','Reception'))+' · '+T('लिया','Accepted')+' '+e(taken)+(x.updated_at?' · '+T('अपडेट','Updated')+' '+e(localTime(x.updated_at,'—')):'')+'</p>'+ (delayed(x)?A.badge(T('देरी · रिसेप्शन ध्यान दें','Overdue · Reception follow-up'),'red'):'');
}
function guestFoodPanel(){
 if(H.filters.service==='done')return '';
 if(guestFoodUnavailable)return A.note(T('Guest requests नहीं पढ़ सके। दोबारा खोलें; pending order को complimentary न मानें।','Guest requests could not be read. Reload before handling a pending order.'),'warning');
 if(!guestFoodRows.length)return '';
 return A.panel(T('मेहमान के खाने के अनुरोध','Guest food requests'),`<div class="h-service-grid">${guestFoodRows.map(x=>{
  const next=({requested:'accept',in_progress:'ready',ready:'fulfill'})[x.status],label=({accept:T('स्वीकार करें','Accept'),ready:T('तैयार है','Ready'),fulfill:T('दे दिया · बिल जोड़ें','Delivered · post bill')})[next];
  const state=({requested:T('नया','Requested'),in_progress:T('तैयार हो रहा','Preparing'),ready:T('तैयार','Ready')})[x.status];
  return `<article class="h-service-card"><div class="row spread"><strong>${e(T('कमरा','Room'))} ${e(x.room_number)}</strong>${A.badge(state,'orange')}</div>${workTrail(x)}<ul class="h-service-items">${(x.items||[]).map(z=>`<li><span>${e(z.quantity)}×</span>${e(z.item_name)}${(z.options||[]).length?' · '+e(z.options.map(o=>o.name).join(', ')):''}</li>`).join('')}</ul><p>${e(T('अनुमानित राशि','Reviewed quote'))}: ₹${e(Number(x.quoted_total).toFixed(2))} · ${e(T('अभी बिल में नहीं जुड़ा','Not yet posted to folio'))}</p><div class="actions">${next?b(label,'h-guest-food-next',{id:x.id,status:x.status},'primary'):''}${b(T('रद्द / अस्वीकार','Reject'),'h-guest-food-reject',{id:x.id,status:x.status},'secondary')}</div></article>`;
 }).join('')}</div>`);
}
function guestFoodPendingTask(t){return t.kind==='room_service'&&!t.order_id&&t.owner_title==='Guest food request';}
const serviceName=x=>({water:T('पीने का पानी','Drinking water'),assistance:T('सहायता','Assistance'),housekeeping:T('सफाई','Housekeeping'),checkout:T('चेकआउट अनुरोध','Checkout request')})[x]||T('अनुरोध','Request');
function eligibleHousekeeping(){return H.members.filter(x=>x.role==='housekeeping'&&x.user_id);}
function guestAssistancePanel(){
 if(guestServiceUnavailable)return A.note(T('Guest requests नहीं पढ़ सके। दोबारा खोलें।','Guest requests could not be read. Reload to verify.'),'warning');
 if(!guestServiceEnabled||!guestAssistanceRows.length)return '';
 return A.panel(T('मेहमान के सेवा अनुरोध','Guest service requests'),`<div class="h-service-grid">${guestAssistanceRows.map(x=>{
 const args={id:x.id,status:x.status},next=x.status==='requested'?'accept':'complete',canAssign=x.service!=='checkout'&&x.status==='requested'&&['owner','manager'].includes(A.scope().role)&&eligibleHousekeeping().length;
 return `<article class="h-service-card"><div class="row spread"><strong>${e(T('कमरा','Room'))} ${e(x.room_number)}</strong>${A.badge(x.overdue?T('देर हो गई','Overdue'):x.status==='requested'?T('नया','Requested'):T('काम जारी','In progress'),x.overdue?'red':'orange')}</div><h3>${e(serviceName(x.service))}</h3>${workTrail(x)}<p>${e(x.note||'')}</p><p>${e(T('बिना शुल्क','No charge'))}${x.assigned_to?' · '+e(H.members.find(m=>m.user_id===x.assigned_to)?.name||T('सौंपा गया','Assigned')):''}</p><div class="actions">${x.status==='requested'||x.service!=='checkout'?b(next==='accept'?T('स्वीकार करें','Accept'):T('पूरा हुआ','Complete'),'h-guest-service-next',args,'primary'):''}${x.service==='checkout'&&x.stay_id&&A.can('perm:checkout')&&canHotelFinance()?b(T('बिल और checkout देखें','Review bill and checkout'),'h-checkout-start',{ids:[x.stay_id]},'secondary'):''}${canAssign?b(T('काम सौंपें','Assign'),'h-guest-service-assign',args,'secondary'):''}${b(T('अस्वीकार','Reject'),'h-guest-service-reject',args,'ghost')}</div></article>`;
 }).join('')}</div>`);
}
function loadGuestInbox(scope,db){
 if(!A.can('cap:hotel_rooms')||!A.can('perm:hotel_rooms'))return{food:[],assistance:[],enabled:false,unavailable:false};
 A.assertCurrent(scope);const known=(db.tasks||[]).some(guestFoodPendingTask),rows=db.guest_service_inbox;
 // Pre-upgrade workspaces do not contain the extension. Never probe an
 // unrelated API from an existing invoice or guest-document flow.
 if(rows===undefined)return{food:[],assistance:[],enabled:false,unavailable:known||guestServiceEnabled};
 if(!rows||!Array.isArray(rows.food)||!Array.isArray(rows.assistance)||rows.food.some(x=>!x.id||!['requested','in_progress','ready'].includes(x.status)||!Array.isArray(x.items)||!Number.isFinite(Number(x.quoted_total)))||rows.assistance.some(x=>!x.id||!['requested','in_progress'].includes(x.status)||!['water','assistance','housekeeping','checkout'].includes(x.service)))return{food:[],assistance:[],enabled:false,unavailable:true};
 const byId=new Map((db.tasks||[]).map(t=>[t.id,t]));
 const enrich=x=>{
  const task=byId.get(x.id);
  if(!task||task.property_id&&task.property_id!==scope.propertyId||task.stay_id&&x.stay_id&&task.stay_id!==x.stay_id)return x;
  return {...x,stay_id:x.stay_id||task.stay_id,room_id:x.room_id||task.room_id,assigned_to:x.assigned_to||task.assigned_to,updated_at:task.updated_at};
 };
 return{food:rows.food.map(enrich),assistance:rows.assistance.map(enrich),enabled:true,unavailable:false};
}

function renderService(){if(A.s.settings.roomService===false)return A.empty('रूम सर्विस बंद है','कमरों का हिसाब Hotel में उपलब्ध है।',nav('कमरे','hotel'));if(A.p.priority==='late-service')return A.panel(T('रिसेप्शन · देर वाले काम','Reception · overdue'),lateTasks().map(x=>'<article class="h-service-card"><strong>'+e(x.room_number)+' · '+e(x.service?serviceName(x.service):T('खाना','Food'))+'</strong>'+workTrail(x)+'</article>').join('')||'—',nav(T('पूरी कतार','All requests'),'room-service'));const f=H.filters.service,rr=H.service.filter(x=>f==='all'||f==='active'&&x.status!=='delivered'||f==='done'&&x.status==='delivered');return navHotel('room-service')+guestAssistancePanel()+manualFoodRecoveryPanel()+`<div class="h-command"><div><div class="h-kicker">ROOM SERVICE</div><h2>एक order, एक charge, साफ़ delivery status.</h2><p>POS का खाना सीधे guest folio से जुड़ता है। Delivery बदलने पर bill दोबारा नहीं जुड़ता।</p></div><div class="h-command-actions">${b('कमरे का खाना जोड़ें','h-food-select',{},'primary','plus')}${H.stays.some(canManualFood)?b(T('खाने का अनुरोध दर्ज करें','Enter food request'),'h-manual-food-room',{},'secondary'):''}</div></div><div class="h-filters">${A.tabs([{value:'active',label:'चालू'},{value:'done',label:'दे दिए'},{value:'all',label:'सभी'}],f,'h-service-filter')}</div>${guestFoodPanel()}<div class="h-service-grid">${rr.map(x=>`<article class="h-service-card"><div class="row spread"><span class="h-kicker">कमरा ${e(roomLabel(x.roomId))}</span>${A.badge({preparing:'तैयार हो रहा',ready:'तैयार',delivered:'दे दिया'}[x.status],x.status==='ready'?'green':x.status==='delivered'?'gray':'orange')}</div><h3>${e(gName(stay(x.stayId)?.guestId))}</h3><div class="small muted">${e(x.time)} · ${e(x.billId||'Complimentary request')}</div><ul class="h-service-items">${x.items.map(z=>`<li><span>${z.qty||1}×</span>${e(z.name)}</li>`).join('')}</ul><div class="row spread"><strong class="amount">${m(x.totalPaise)}</strong><span class="small muted">${x.totalPaise?'Guest folio में':'बिना शुल्क'}</span></div><div class="h-service-progress"><i class="done"></i><i class="${x.status!=='preparing'?'done':''}"></i><i class="${x.status==='delivered'?'done':''}"></i></div><div class="actions">${x.status!=='delivered'?b(x.status==='preparing'?'तैयार हो गया':'मेहमान को दे दिया','h-service-next',{id:x.id},'primary'):''}${b('Order / स्रोत','h-service-detail',{id:x.id},'secondary')}${b('Guest bill','h-open-folio',{id:x.stayId},'ghost')}</div></article>`).join('')}</div>${!rr.length&&!guestFoodRows.length&&!guestFoodUnavailable?A.empty('इस सूची में कोई order नहीं','POS से कमरे का order जोड़ें।',b('खाना जोड़ें','h-food-select',{},'primary')):''}`;}
function modalForm(title,name,body,hidden={},label='सहेजें',wide=false){A.modal({title,wide,body:`<form data-form="${name}">${Object.entries(hidden).map(([k,v])=>`<input type="hidden" name="${e(k)}" value="${e(v)}">`).join('')}<div class="stack">${body}</div><div class="form-actions">${b('वापस','close-modal',{},'secondary')}<button type="submit" class="btn primary">${label}</button></div></form>`});}
function keepFocus(el){const id=el?.id,pos=el?.selectionStart;A.refresh();if(id){const n=document.getElementById(id);if(n){n.focus({preventScroll:true});if(pos!==null&&n.setSelectionRange)try{n.setSelectionRange(pos,pos);}catch{}}}}
function checkStayDates(d){if(!d.arrival||!d.departure||d.departure<d.arrival)return 'प्रस्थान की तारीख आगमन से पहले नहीं हो सकती।';if(d.arrival===d.departure&&d.departureTime<=d.arrivalTime)return 'उसी दिन चेकआउट के लिए प्रस्थान समय, आगमन समय के बाद रखें।';if(d.dayUse&&d.arrival!==d.departure)return 'Day-use में आगमन और प्रस्थान की तारीख एक रखें।';return '';}
A.on('h-open-room',({id})=>{H.selectedRoom=id;A.go('room-detail',{id});});
A.on('h-open-stay',({id})=>{H.selectedStay=id;A.go('hotel-stay',{id});});
A.on('h-open-folio',({id})=>{if(!needFinance())return;H.selectedStay=id;H.folioPayer='all';A.go('hotel-folio',{id});});
A.on('h-open-booking',({id})=>A.go('reservation-detail',{id}));
A.on('h-open-group',({id})=>A.go('hotel-group',{id}));
A.on('h-guest-profile',({id})=>A.go('guest-profile',{id}));
A.on('h-history-room',({id})=>A.go('hotel-history',{roomId:id}));
A.on('h-open-hk',()=>A.go('housekeeping'));
A.on('h-board-search',(v,el)=>{H.filters.query=v.value;save(false);keepFocus(el);});
A.on('h-board-floor',v=>{H.filters.floor=v.value;save();});
A.on('h-board-date',v=>{if(v.value)H.filters.date=v.value;if(H.filters.status==='late')H.filters.status='all';save();});
A.on('h-board-status',v=>{H.filters.status=v.value;save();});
A.on('h-board-view',v=>{H.filters.boardView=v.value;save();});
A.on('h-board-reset',()=>{Object.assign(H.filters,{status:'all',floor:'all',query:'',date:day});save();});
A.on('h-filter-input',(v,el)=>{H.filters[v.key]=v.value;save(false);keepFocus(el);});
A.on('h-filter-change',v=>{if(v.value)H.filters[v.key]=v.value;save();});
A.on('h-res-status',v=>{H.filters.resStatus=v.value;save();});
A.on('h-register-status',v=>{H.filters.registerStatus=v.value;save();});
A.on('h-folio-payer',v=>{H.folioPayer=v.value;save();});
A.on('h-hk-filter',v=>{H.filters.housekeeping=v.value;save();});
A.on('h-service-filter',v=>{H.filters.service=v.value;save();});
A.on('h-start',args=>{if(args.bookingId&&stay(args.bookingId)?.status!=='reserved')return A.toast('यह बुकिंग check-in के लिए उपलब्ध नहीं है। उसका वर्तमान ठहराव / स्थिति देखें।');const target=args.roomId||stay(args.bookingId)?.roomId;if(target&&active(target))return occupiedNotice(target,T('कमरा '+target+' में अभी मेहमान हैं। पहले उनका चेकआउट पूरा करें।','Room '+target+' is occupied. Complete checkout first.'));H.draft=freshDraft(!!args.group,args.roomId||'',args.bookingId||'');save(false);return A.go(args.group?'family-checkin':'checkin');});
A.on('h-draft-change',(v,el)=>{const form=el.closest('form');if(form){syncDraft(A.values(form));draft().depositOpen=!!form.querySelector('[data-checkin-deposit]')?.open;}const d=draft();if(el.name==='transport'&&!hasVehicle(d.transport))d.vehicleNumber='';if(el.name==='method'&&d.method==='cash')d.accountNote='';if(/^(rate|name|adults|children|female)_/.test(el.name)){
 const allocationId=el.name.slice(el.name.indexOf('_')+1);
 if(el.name.startsWith('adults_'))form.elements['female_'+allocationId].max=el.value;
 const summary=document.querySelector('.h-summary');
 if(summary)summary.outerHTML=draftSummary();
 return;
}if(el.name==='isOci')d.isOci=el.checked===true;if(el.name==='stayType'&&d.dayUse){d.departure=d.arrival;d.departureTime='18:00';}if(el.name==='arrival'&&d.dayUse)d.departure=d.arrival;if(!d.dayUse&&d.departure<d.arrival)d.departure=addDays(d.arrival,1);save();});
A.on('h-draft-room',({id},el)=>{const checked=el.checked;syncDraft(A.values(el.closest('form')));const d=draft();if(checked){const error=immediateRoomError(id,d,d.bookingId);if(error){A.toast(error);A.refresh();return false;}}if(d.group){if(checked&&!d.rooms.includes(id))d.rooms.push(id);if(!checked)d.rooms=d.rooms.filter(x=>x!==id);}else d.rooms=[id];allocation(id);save();});
A.on('h-checkin-back',()=>{const f=document.getElementById('h-checkin-form');if(f)syncDraft(A.values(f));showCheckinStep(draft(),Math.max(1,draft().step-1));});
A.on('h-repeat-guest',()=>{syncDraft(A.values(document.getElementById('h-checkin-form')));A.modal({title:'पहले आए मेहमान',body:searchField('नाम या शहर खोजें','','h-repeat-search')+`<div id="h-repeat-results">${repeatRows('')}</div>`});});
function repeatRows(q){return H.guests.filter(g=>(g.name+' '+g.city).toLowerCase().includes(q.toLowerCase())).map(g=>`<div class="record"><div class="record-main"><div class="record-title">${e(g.name)}</div><div class="record-meta">${e(g.city||'—')} · ${H.stays.filter(s=>s.guestId===g.id).length} ठहराव</div></div>${b('चुनें','h-repeat-pick',{id:g.id},'secondary')}</div>`).join('')||A.empty('मेहमान नहीं मिला','नया मेहमान check-in form में भरें।');}
A.on('h-repeat-search',v=>{document.getElementById('h-repeat-results').innerHTML=repeatRows(v.value);});
A.on('h-room-note',({id})=>modalForm('कमरे का नोट','h-room-note-save',field('अगली शिफ्ट के लिए नोट','notes',room(id).notes||'',{type:'textarea',rows:4}),{id}));
A.on('h-room-status',({id})=>{const r=room(id);if(active(id))return A.modal({title:'कमरे में मेहमान हैं',body:A.note('पहले चेकआउट या room move करें। Occupied कमरे को सीधे खाली नहीं किया जाता।'),footer:b('ठहराव खोलें','h-open-stay',{id:active(id).id},'primary')});modalForm(T('कमरा '+roomLabel(id)+' की स्थिति','Room '+roomLabel(id)+' status'),'h-room-status-save',field('स्थिति','condition',r.condition,{type:'select',options:[{value:'ready',label:'चेक-इन के लिए तैयार'},...(hk()?[{value:'dirty',label:'तैयारी / सफाई बाकी'}]:[]),{value:'blocked',label:'रखरखाव के लिए बंद'}]})+field('बदलाव का कारण','reason',r.notes||'',{required:true,placeholder:'जाँच, maintenance या तैयारी का कारण'}),{id});});
function bookingForm(id='',opts={}){const s=stay(id),g=guest(s?.guestId||opts.guestId)||{};modalForm(id?'बुकिंग बदलें':'नई बुकिंग','h-booking-save',`<div class="form-grid">${field('मेहमान का नाम','name',g.name||'',{required:true})}${field('मोबाइल नंबर','phone',g.phone||'',{type:'tel',required:true})}${field('शहर','city',g.city||'')}${field('कमरा','roomId',s?.roomId||opts.roomId||H.rooms.find(r=>r.active!==false)?.id||'',{type:'select',options:H.rooms.filter(r=>r.condition!=='blocked').map(r=>({value:r.id,label:(r.number||r.id)+' · '+r.type+' · '+m(r.rate)}))})}${field('चेक-इन तारीख','arrival',s?.arrival||opts.arrival||day,{type:'date',required:true})}${field('चेकआउट तारीख','departure',s?.departure||addDays(opts.arrival||day,1),{type:'date',required:true})}${field('आगमन समय','arrivalTime',s?.arrivalTime||'14:00',{type:'time',required:true})}${field('प्रस्थान समय','departureTime',s?.departureTime||checkoutDefault(),{type:'time',required:true})}${field('तय rent ₹ / रात या day-use','rate',rupees(s?.rate||room(opts.roomId)?.rate||H.rooms[0]?.rate||0),{type:'number',min:1,step:'0.01',required:true})}${field('वयस्क','adults',s?.adults||2,{type:'number',min:1,max:12,required:true})}${field('बच्चे','children',s?.children||0,{type:'number',min:0,max:12})}${field('स्रोत','source',s?.source||'Direct / फोन',{type:'select',disabled:!!id,options:['Direct / फोन','Walk-in','Repeat guest','Group',...(supportsOtaReference()?[{value:'external_booking',label:T('बाहरी OTA (मैनुअल)','External OTA (manual)')}]:[])]})}${!id&&canHotelFinance()?field('Advance जमा ₹','advance',0,{type:'number',min:0,step:'0.01'}):''}${!id&&canHotelFinance()?field('Advance का तरीका','method','cash',{type:'select',options:methodOptions()}):''}${!id&&canHotelFinance()?paymentVerificationFields('select',{}):''}${supportsOtaReference()?field(T('OTA नाम और बुकिंग संदर्भ','OTA provider and booking reference'),'bookingReference',s?.bookingReference||'',{maxlength:120,disabled:!!id}):''}${field(T('नोट','Notes'),'notes',s?.notes||'',{maxlength:250,disabled:!!id})}${id?field('बदलाव का कारण','reason','',{required:true}):''}</div>${A.note('एक ही तारीख चुनने पर Day-use बनेगा। Save से पहले room overlap और समय की जाँच होगी।')}`,{id,guestId:s?.guestId||opts.guestId||''},id?'जाँचकर बदलाव':'उपलब्धता जाँचें',true);}
A.on('h-booking-new',v=>bookingForm('',v));
A.on('h-booking-edit',({id})=>bookingForm(id));
A.on('h-booking-summary',({id})=>{const s=stay(id);A.modal({title:'बुकिंग का सारांश',body:`<div class="h-review-block">${reviewRow('मेहमान',e(stayGuestName(s)))}${reviewRow('कमरा',e(roomLabel(s.roomId)))}${reviewRow('तारीख',A.date(s.arrival)+' → '+A.date(s.departure))}${reviewRow('Rent',m(s.rate))}${reviewRow('Advance जमा',m(paid(s)))+reviewRow('Security अलग',m(held(s)))}${reviewRow('स्थिति',stateLabel(s.status))}</div>`,footer:b('कॉपी करें','h-booking-copy',{id},'primary')+b('डाउनलोड','h-booking-download',{id},'secondary')});});
A.on('h-booking-copy',({id})=>A.copy(bookingText(stay(id))));
A.on('h-booking-download',({id})=>A.download(id+'-booking.txt',bookingText(stay(id)),'text/plain;charset=utf-8'));
A.on('h-amend',({id})=>{if(!needFinance())return;const s=stay(id);modalForm('तारीख और agreed rent बदलें','h-amend-review',`<div class="form-grid">${field('चेक-इन तारीख','arrival',s.arrival,{type:'date',required:true,max:day})}${field('चेकआउट तारीख','departure',s.departure,{type:'date',required:true,min:s.arrival})}${field('आगमन समय','arrivalTime',s.arrivalTime,{type:'time',required:true})}${field('प्रस्थान समय','departureTime',s.departureTime,{type:'time',required:true})}${field('तय rent ₹ / रात या day-use','rate',rupees(s.rate),{type:'number',min:1,step:'0.01',required:true})}${field('बदलाव का कारण','reason','',{required:true,placeholder:'अधिक रात, जल्दी departure, agreed rate…'})}</div>${A.note('पहले की receipts नहीं बदलेंगी। Rent में अंतर अलग audit adjustment बनेगा; पैसे अपने आप वापस नहीं होंगे।')}`,{id},'पुराना / नया देखें');});
A.on('h-move',({id})=>{if(!needFinance())return;const s=stay(id);if(!s||s.status!=='inhouse')return A.toast('Room move के लिए चालू ठहराव चाहिए।');const d=moveWindow(s);const available=H.rooms.filter(r=>r.id!==s.roomId&&!immediateRoomError(r.id,d,s.id));if(!available.length)return A.modal({title:'Room move के लिए कमरा नहीं है',body:A.note('पहले किसी कमरे को उपलब्ध करें या तारीख / मौजूदा booking की जाँच करें।'),footer:nav('कमरे','hotel')});modalForm('कमरा बदलें','h-move-review',`<div class="h-review-block">${reviewRow('अभी',e(roomLabel(s.roomId))+' · '+e(stayGuestName(s)))}${reviewRow('बाकी departure',A.date(s.departure))}</div><div class="form-grid">${field('नया कमरा','roomId',available[0].id,{type:'select',options:available.map(r=>({value:r.id,label:(r.number||r.id)+' · '+r.type+' · '+m(r.rate)}))})}${field('किराया नियम','rateChoice','keep',{type:'select',options:[{value:'keep',label:'पुराना agreed rent रखें'},{value:'new',label:'नए कमरे का बेस rent'},{value:'custom',label:'नीचे का agreed rent'}]})}${field('Custom rent ₹','rate',rupees(s.rate),{type:'number',min:1,step:'0.01'})}${field('बदलाव का कारण','reason','',{required:true})}</div>${A.note('पहले बिताई रातें पुराने कमरे के साथ रहेंगी। केवल बाकी अवधि के rent का अंतर जोड़ा जाएगा।')}`,{id},'Room move की जाँच');});
A.on('h-extra',({id})=>{if(!needFinance())return;const s=stay(id);modalForm('अतिरिक्त charge जोड़ें','h-extra-save',`<div class="form-grid">${field('विवरण','label','',{required:true,placeholder:'Extra bed, laundry…'})}${field('राशि ₹','amount','',{type:'number',min:'0.01',step:'0.01',required:true})}${field('किसके folio में','payer','main',{type:'select',options:s.payers.map(p=>({value:p.id,label:p.name}))})}${field('नोट / कारण','reason','',{required:true})}</div>`,{id},'Charge जोड़ें');});
A.on('h-tx-detail',({id,tx})=>{if(!needFinance())return;const s=stay(id),x=s.charges.find(z=>z.id===tx);if(!x)return;A.modal({title:x.recognized?'मूल POS charge':'Charge की जानकारी',body:`<div class="h-review-block">${reviewRow('विवरण',e(x.label))}${reviewRow('रकम',m(x.amountPaise))}${reviewRow('स्रोत',e(x.billId||x.id))}${proof(s,x)}${reviewRow('Folio',e(s.payers.find(z=>z.id===x.payerId)?.name||'मुख्य'))}${reviewRow('स्थिति',x.void?'रद्द':x.edited?'सुधारा गया':'दर्ज')}${x.reason?reviewRow('कारण',e(x.reason)):''}</div>${x.items?`<ul class="h-service-items">${x.items.map(z=>`<li><span>${z.qty||1}×</span>${e(z.name)}</li>`).join('')}</ul>`:''}${x.recognized?A.note('यह मूल POS sale से जुड़ा charge है। यहाँ फिर से revenue नहीं बनता। Bill allocation बदलने से sale duplicate नहीं होती।'):''}`,footer:x.void||s.status!=='inhouse'?'':x.recognized?b('Folio बाँटें','h-split',{id},'secondary'):x.kind==='room'?b('तारीख / rate बदलें','h-amend',{id},'primary'):b('राशि सुधारें','h-charge-edit',{id,tx},'secondary')+b('Charge void करें','h-charge-void',{id,tx},'danger')});});
A.on('h-charge-void',({id,tx})=>modalForm('Charge void करें','h-charge-void-save',A.note('यह correction केवल bill / revenue को बदलेगा। यदि पैसा लौटाना हो तो receipt से refund अलग दर्ज करें।','warning')+field('Void करने का कारण','reason','',{required:true}),{id,tx},'Void की जाँच'));
A.on('h-receipt',({id,payment})=>{if(!needFinance())return;const s=stay(id);showReceipt(s,s.payments.find(p=>p.id===payment));});
A.on('h-split',({id})=>{if(!needFinance())return;const s=stay(id);modalForm('Folio / bill बाँटें','h-split-save',A.note('चुनी हुई charges दूसरे payer में जाएँगी। कुल bill और मूल revenue में कोई दोहरी entry नहीं बनेगी।')+field('नए payer का नाम','name','',{required:true,placeholder:'Guest B / Company / दूसरा मेहमान'})+`<div class="stack">${charges(s).map(x=>`<label class="check-row"><input type="checkbox" name="charges" value="${e(x.id)}"><span><strong>${e(x.label)}</strong><small>${m(x.amountPaise)} · ${e(s.payers.find(p=>p.id===x.payerId)?.name||'मुख्य')}</small></span></label>`).join('')}</div><label class="check-row"><input type="checkbox" name="allocatePayment" value="yes" checked><span>मिले हुए payment का अनुपात भी नए Folio में रखें</span></label>`,{id},'Folio बनाने की जाँच',true);});
A.on('h-checkout-start',({ids=[]})=>{if(!needFinance())return;const chosen=ids.length?ids:[H.stays.find(s=>s.status==='inhouse')?.id].filter(Boolean);H.checkout=newCheckout(chosen);save(false);A.go('checkout');});
A.on('h-checkout-pick',({id,checked})=>{const c=checkoutData().c;if(checked&&!c.ids.includes(id))c.ids.push(id);if(!checked)c.ids=c.ids.filter(x=>x!==id);c.cash='';c.upi=0;c.card=0;save();});
A.on('h-checkout-deposit',v=>{const c=checkoutData().c;c.applyDeposit=v.value==='apply';c.cash='';if(c.method==='upi')c.upi=rupees(checkoutData().payable);if(c.method==='card')c.card=rupees(checkoutData().payable);save();});
A.on('h-checkout-method',v=>{const {c}=checkoutData();c.method=v.value;const payable=rupees(checkoutData().payable);c.cash=v.value==='cash'?payable:v.value==='split'?Math.floor(payable/2):0;c.upi=v.value==='upi'?payable:v.value==='split'?payable-Number(c.cash):0;c.card=v.value==='card'?payable:0;c.allowCredit=v.value==='credit';save();});
A.on('h-guest-note',({id})=>modalForm('मेहमान का नोट','h-guest-note-save',field('नोट','notes',guest(id).notes||'',{type:'textarea',rows:5,hint:'केवल काम की जानकारी लिखें।'}),{id}));
A.on('h-register-export',({history=false})=>{const rows=registerRows(history);modalForm('Guest register export','h-register-export-save',A.note(A.date(H.filters.registerFrom)+' से '+A.date(H.filters.registerTo)+' · वर्तमान फ़िल्टर में '+rows.length+' stay rows। ID images export में शामिल नहीं होंगी।')+`<div class="form-grid">${[['id','Stay ID'],['name','मेहमान का नाम'],['room','कमरा'],['arrival','आगमन'],['departure','प्रस्थान'],['adults','वयस्क'],['children','बच्चे'],['city','शहर'],['status','स्थिति']].map(([k,l])=>`<label class="check-row"><input type="checkbox" name="columns" value="${k}" checked><span>${l}</span></label>`).join('')}</div>`,{history:history?'yes':'no'},'CSV डाउनलोड');});
A.on('h-folio-export',({id})=>{const s=stay(id);A.download('bite-folio-'+id+'.csv',A.csv([['Type','ID','Description','Payer','Amount INR','Date'],...s.charges.map(x=>['Charge',x.id,x.label+(x.void?' [VOID]':''),s.payers.find(p=>p.id===x.payerId)?.name,rupees(x.amountPaise),x.day]),...s.payments.map(x=>['Receipt',x.id,methodLabel(x.method),s.payers.find(p=>p.id===x.payerId)?.name,rupees(x.amountPaise),x.day])]));A.toast('Folio CSV डाउनलोड हुआ।');});
A.on('h-service-detail',({id})=>{const x=H.service.find(s=>s.id===id);A.modal({title:'Room service order · '+x.roomId,body:`<div class="h-review-block">${reviewRow('स्रोत',e(x.billId||'Complimentary request'))}${reviewRow('स्थिति',{preparing:'तैयार हो रहा',ready:'तैयार',delivered:'दे दिया'}[x.status])}${reviewRow('कुल',m(x.totalPaise))}</div><ul class="h-service-items">${x.items.map(z=>`<li><span>${z.qty||1}×</span>${e(z.name)}</li>`).join('')}</ul>${A.note(x.billId?'मूल POS sale और guest folio एक ही charge ID से जुड़े हैं। Delivery के चरण कोई नया charge नहीं बनाते।':'यह बिना शुल्क का अनुरोध है; financial ledger में कोई sale नहीं जोड़ी गई।')}`,footer:b('Guest folio','h-open-folio',{id:x.stayId},'primary')});});
function businessDate(date,time){return time<(A.s.settings.businessStart||'11:00')?addDays(date,-1):date;}
function stripFinanceControls(html){if(canHotelFinance())return html;return html.replace(/<button\b[^>]*data-act="(h-open-folio|h-amend|h-move|h-deposit|h-checkout-start|h-invoice|h-extra|h-payment|h-food|h-food-select)"[^>]*>[\s\S]*?<\/button>/g,'');}
const routes=[
 ['hotel','होटल के कमरे','Front desk · कमरे, arrivals और departures',renderHotel,'perm:hotel_rooms'],
 ['room-detail','कमरे की जानकारी','कमरा, ठहराव और अगला काम',renderRoom,'perm:hotel_rooms'],
 ['hotel-stay','ठहराव का पूरा रिकॉर्ड','Guest, room history और folio एक जगह',renderStay,'guestEntry'],
 ['checkin','नया चेक-इन','मेहमान, कमरा और किराया भरें',()=>{if(!H.draft||H.draft.group)H.draft=freshDraft(false);return checkinForm();},'guestEntry'],
 ['family-checkin','परिवार / ग्रुप चेक-इन','हर कमरे का किराया और मेहमान तय करें',()=>{if(!H.draft||!H.draft.group)H.draft=freshDraft(true);return checkinForm();},'guestEntry'],
 ['reservations','बुकिंग','आने वाले मेहमान और उपलब्ध तारीखें',renderReservations,'guestEntry'],
 ['reservation-detail','बुकिंग की जानकारी','Advance, dates, edits और cancellation',bookingDetail,'guestEntry'],
 ['guest-register','मेहमान रजिस्टर','फ़िल्टर किया हुआ stay register और CSV',()=>renderRegister(false),'guestEntry'],
 ['guest-profile','मेहमान का रिकॉर्ड','पहचान, notes और पिछले ठहराव',renderGuest,'guestEntry'],
 ['guest-id','पहचान के फोटो','सुरक्षित दस्तावेज़ · front और back',renderGuestID,'guestEntry'],
 ['guest-bills','मेहमान के bills','Charges, receipts, deposits और settlement',renderBills,'perm:folios'],
 ['hotel-folio','Guest folio','हर charge और payment का साफ़ हिसाब',renderFolio,'perm:folios'],
 ['checkout','चेकआउट','Payment, security और Guest Khata की अंतिम जाँच',renderCheckout,'perm:folios'],
 ['hotel-invoice','मेहमान का bill','प्रिंट, summary और स्थानीय डाउनलोड',renderInvoice,'perm:folios'],
 ['hotel-group','ग्रुप का ठहराव','जुड़े हुए कमरे और अलग room details',renderGroup,'guestEntry'],
 ['housekeeping','हाउसकीपिंग','Room readiness, assignment और DND',renderHousekeeping,'perm:housekeeping'],
 ['room-service','रूम सर्विस','POS से जुड़ी कमरे की delivery queue',renderService,'perm:room_service'],
 ['hotel-history','पुराने ठहराव','Room / guest history और सहेजा bill',()=>renderRegister(true),'guestEntry']
];
routes.forEach(([id,title,subtitle,render,permission])=>A.route(id,{title,subtitle,section:'hotel',icon:id==='hotel'?'hotel':id.includes('bill')||id.includes('folio')||id.includes('invoice')?'receipt':id==='housekeeping'?'cleaning':'bed',permission},()=>stripFinanceControls(render())));
/* Production boundary: presentation state is rebuilt from confirmed canonical rows. */
const urls=new Set(), fileDrafts=new Map(), identityPicks=new Map();
let source={rooms:[],guests:[],stays:[],folios:[],entries:[],tasks:[]},loadedScope='',docGeneration=0;
const moneyCents=value=>{if(value===null||value===undefined||value==='')return null;return A.minorUnits?A.minorUnits(value):(()=>{const text=String(value);if(!/^-?\d+(?:\.\d{1,2})?$/.test(text))throw Error('Server amount is invalid.');const n=Math.round(Number(text)*100);if(!Number.isSafeInteger(n))throw Error('Server amount is outside supported range.');return n;})();};
const canHotelFinance=()=>A.can('cap:folios')&&A.can('perm:folios');
const roomLabel=id=>room(id)?.number||'—';
const rawStay=id=>(source.stays||[]).find(x=>x.id===id);
const rawFolio=id=>(source.folios||[]).find(x=>x.id===id||x.stay_id===id);
const rawEntry=id=>(source.entries||[]).find(x=>x.id===id);
const realGuest=id=>(source.guests||[]).find(x=>x.id===id);
const stayGuestName=s=>s?.guestSnapshot?.full_name||gName(s?.guestId);
const methodValue=v=>({Cash:'cash',UPI:'upi',Card:'card','Bank Transfer':'bank',Other:'other'}[v]||v||'cash');
const serverMethod=v=>({cash:'Cash',upi:'UPI',card:'Card',bank:'Bank Transfer',other:'Other'}[v]||v);
const currentProperty=()=>A.ctx.getAccess().property;
const permission=k=>{if(!A.can('perm:'+k))throw Error('इस काम की अनुमति Owner ने नहीं दी है।');};
function save(redraw=true){if(redraw)A.refresh();}
function confirmHotel(options){const scope=A.scope();return A.confirm({...options,onConfirm:async()=>{A.assertCurrent(scope);return options.onConfirm?.();}});}
function total(s,payer='all'){if(!s)return 0;if(payer==='all')return s.totals?.charges??NaN;return charges(s,payer).reduce((n,x)=>n+x.amountPaise,0);}
function paid(s,payer='all'){if(!s)return 0;if(payer==='all')return s.totals?.paid??NaN;return (s.payments||[]).filter(x=>x.payerId===payer&&x.status==='confirmed').reduce((n,x)=>n+x.amountPaise-(x.refundedPaise||0),0);}
function due(s,payer='all'){if(!s)return 0;if(payer==='all')return s.totals?.balance===null?NaN:Math.max(0,s.totals?.balance??NaN);return Math.max(0,total(s,payer)-paid(s,payer));}
function held(s){return s?.totals?.deposit_held??NaN;}
function receiptAvailable(s,payer='all'){if(s.status!=='reserved')return due(s,payer);const rate=Number(s.room_tax_rate);if(!Number.isFinite(rate)||rate<0)throw Error('बुकिंग की सत्यापित tax rate उपलब्ध नहीं है। फिर खोलें।');return Math.max(0,Math.round(s.rate*(s.dayUse?1:nights(s.arrival,s.departure))*(1+rate/100))-paid(s)-(s.totals?.pending||0));}
function receiptBalance(p){return p&&p.status==='confirmed'?Math.max(0,p.amountPaise-(p.refundedPaise||0)):0;}
function assertAmounts(s){if(!s?.totals||Object.values(s.totals).some(n=>n===null||!Number.isSafeInteger(n)))throw Error('बिल की सत्यापित राशि नहीं मिली। फिर से खोलें।');}
function replaceRows(key,rows){H[key].splice(0,H[key].length,...rows);}
function dayOf(value){if(!value)return day;if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value;const t=new Date(new Date(value).getTime()-11*3600000);return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);}
function localTime(value,fallback){if(!value)return fallback;return new Intl.DateTimeFormat('en-GB',{timeZone:currentProperty()?.timezone||'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));}
function checkoutRevision(ids){return JSON.stringify(ids.map(id=>{const s=stay(id);return [id,s?.status,s?.version,s?.totals];}));}
function applyWorkspace(db){
 const priorCheckout=H.checkout?checkoutRevision(H.checkout.ids):null;
 source=db;const allocations=db.payer_allocations||[],links=db.refund_links||[],payers=db.payers||[],events=db.owner_events||[];
 // Build temporary lookup buckets once for this authorized response. Preserve original row order,
 // first-match folio semantics and all existing financial calculations. Nothing persists across loads.
 const groupBy=(rows,key)=>{const map=new Map();for(const row of rows){const value=row[key];let bucket=map.get(value);if(!bucket){bucket=[];map.set(value,bucket);}bucket.push(row);}return map;};
 const visitsByGuest=groupBy(db.stays||[],'guest_id'),foliosByStay=groupBy(db.folios||[],'stay_id'),entriesByFolio=groupBy(db.entries||[],'folio_id'),payersByFolio=groupBy(payers,'folio_id'),allocationsByFolio=groupBy(allocations,'folio_id'),refundsByReceipt=groupBy(links,'receipt_id'),eventsByEntity=groupBy(events,'entity_id'),roomsById=new Map((db.rooms||[]).map(r=>[r.id,r])),eventOrder=new Map(events.map((event,i)=>[event,i])),entriesByOrder=groupBy(db.entries||[],'source_order_id');
 day=A.today;A.s.settings.housekeeping=db.show_housekeeping===true;
 replaceRows('rooms',(db.rooms||[]).filter(r=>r.active!==false).map(r=>({...r,id:r.id,number:r.number,type:r.room_type,floor:r.floor||'',rate:moneyCents(r.nightly_rate),capacity:(r.adults??20)+(r.children??20),condition:r.housekeeping==='cleaning'?'dirty':r.housekeeping,notes:r.status_note||''})));
 const guestRows=(db.guests||[]).map(g=>{const visits=(visitsByGuest.get(g.id)||[]).filter(s=>s.registration).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))),reg=visits[0]?.registration||{},savedId=visits.find(s=>s.registration?.id_front&&s.registration?.id_back)?.registration||{};return {...g,id:g.id,name:g.full_name,city:g.address||'',idType:g.id_type,front:savedId.id_front?'saved:'+savedId.id_front:'',back:savedId.id_back?'saved:'+savedId.id_back:'',frontId:savedId.id_front||'',backId:savedId.id_back||'',notes:g.owner_note||'',registration:reg,phone:g.phone||''};});replaceRows('guests',guestRows);
 replaceRows('stays',(db.stays||[]).map(s=>{
  const f=foliosByStay.get(s.id)?.[0],entries=entriesByFolio.get(f?.id)||[],reversed=new Set(entries.filter(x=>x.kind==='reversal'&&x.status==='confirmed').map(x=>x.reversal_of));
  const pp=payersByFolio.get(f?.id)||[],aa=allocationsByFolio.get(f?.id)||[],allocationsByEntry=groupBy(aa,'entry_id');
  const chargeRows=[];for(const x of entries.filter(x=>['charge','discount'].includes(x.kind))){const gross=(moneyCents(x.amount)||0)+(moneyCents(x.tax_amount)||0),sign=x.kind==='discount'?-1:1,parts=allocationsByEntry.get(x.id)||[];let assigned=0;for(const part of parts){const amount=moneyCents(part.amount);assigned+=amount;chargeRows.push({...x,id:x.id,displayId:x.id+':'+part.payer_id,label:x.description,kind:x.category==='incidental'?'extra':x.category,amountPaise:sign*amount,payerId:part.payer_id,day:dayOf(x.created_at),void:reversed.has(x.id)||x.status==='void',recognized:!!x.source_order_id,billId:x.source_order_id,sourceTaxPaise:moneyCents(x.tax_amount)});}if(gross>assigned||!parts.length)chargeRows.push({...x,id:x.id,label:x.description,kind:x.category==='incidental'?'extra':x.category,amountPaise:sign*(gross-assigned),payerId:'main',day:dayOf(x.created_at),void:reversed.has(x.id)||x.status==='void',recognized:!!x.source_order_id,billId:x.source_order_id,sourceTaxPaise:moneyCents(x.tax_amount)});}
  const payments=[];for(const x of entries.filter(x=>['payment','advance','deposit_apply'].includes(x.kind))){const amount=moneyCents(x.amount),refunded=(refundsByReceipt.get(x.id)||[]).reduce((n,z)=>n+(moneyCents(z.amount)||0),0),parts=(allocationsByEntry.get(x.id)||[]).slice().sort((a,b)=>String(a.id).localeCompare(String(b.id)));let assigned=0,refundLeft=refunded;for(const part of parts){const n=moneyCents(part.amount),refundForPart=Math.min(n,refundLeft);refundLeft-=refundForPart;assigned+=n;payments.push({...x,id:x.id,amountPaise:n,payerId:part.payer_id,method:x.kind==='deposit_apply'?'deposit':methodValue(x.method),day:dayOf(x.created_at),refundedPaise:refundForPart,status:x.status});}if(amount>assigned||!parts.length)payments.push({...x,id:x.id,amountPaise:amount-assigned,payerId:'main',method:x.kind==='deposit_apply'?'deposit':methodValue(x.method),day:dayOf(x.created_at),refundedPaise:Math.min(amount-assigned,refundLeft),status:x.status});}
  const totals=f?.totals?Object.fromEntries(['charges','paid','balance','pending','deposit_held'].map(k=>[k,moneyCents(f.totals[k])])):null;
  const ownEvents=[...new Set([...(eventsByEntity.get(s.id)||[]),...(eventsByEntity.get(f?.id)||[])])].sort((a,b)=>eventOrder.get(a)-eventOrder.get(b));
  return {...s,id:s.id,folioId:f?.id,version:s.owner_pro_version||0,roomId:s.room_id,guestId:s.guest_id,guestSnapshot:s.registration?.guest_snapshot||null,status:({in_house:'inhouse',checked_out:'checkedout',no_show:'noshow'})[s.status]||s.status,arrival:s.arrival,departure:s.departure,arrivalTime:s.arrival_time?.slice(0,5)||localTime(s.scheduled_arrival_at,'12:00'),departureTime:localTime(s.expected_checkout_at,'11:00'),rate:moneyCents(s.nightly_rate),dayUse:!!s.day_use,groupId:s.group_id,dnd:roomsById.get(s.room_id)?.do_not_disturb||false,notes:s.compliance_note||'',source:s.booking_source,bookingReference:s.booking_reference||'',payers:[{id:'main',name:s.registration?.guest_snapshot?.full_name||gName(s.guest_id)},...pp.map(p=>({id:p.id,name:p.name}))],charges:chargeRows,payments,deposits:entries.filter(x=>['deposit_hold','deposit_apply','deposit_return'].includes(x.kind)&&x.status==='confirmed').map(x=>({...x,id:x.id,kind:({deposit_hold:'in',deposit_apply:'apply',deposit_return:'return'})[x.kind],amountPaise:moneyCents(x.amount),method:methodValue(x.method),day:dayOf(x.created_at)})),totals,invoice:f?.invoice_snapshot,invoiceNumber:f?.invoice_number,activity:ownEvents.map(x=>({title:x.kind.replaceAll('_',' '),detail:x.reason,day:dayOf(x.created_at),time:localTime(x.created_at,''),actor:x.actor_id})),assignments:ownEvents.filter(x=>x.kind==='room_move').map(x=>({roomId:x.before_state?.room_id,from:x.before_state?.arrival,to:dayOf(x.created_at)})).concat([{roomId:s.room_id,from:s.arrival,to:s.departure}])};
 }));
 const staysByGroup=groupBy(H.stays,'groupId');
 replaceRows('groups',(db.groups||[]).map(g=>{const stays=staysByGroup.get(g.id)||[];return {...g,guestId:g.payer_guest_id,stayIds:stays.map(s=>s.id),arrival:stays.map(s=>s.arrival).sort()[0],departure:stays.map(s=>s.departure).sort().at(-1)};}));
 replaceRows('members',(db.assignment_members||[]));
 const memberName=id=>H.members.find(x=>x.user_id===id)?.display_name||H.members.find(x=>x.user_id===id)?.name||(id?T('सौंपा गया','Assigned'):T('अभी सौंपा नहीं','Unassigned'));
 replaceRows('tasks',(db.tasks||[]).filter(t=>t.kind==='cleaning'&&t.status!=='cancelled').map(t=>({...t,roomId:t.room_id,title:t.owner_title||'कमरा तैयार करें',status:t.status==='completed'?'done':t.status==='in_progress'?'doing':'todo',assigned:memberName(t.assigned_to),priority:t.owner_priority==='high'?'ज़रूरी':'सामान्य',notes:t.note||''})));
 replaceRows('service',(db.tasks||[]).filter(t=>t.kind==='room_service'&&t.status!=='cancelled'&&!guestFoodPendingTask(t)).map(t=>({...t,roomId:t.room_id,stayId:t.stay_id,items:(t.items||[]).map(i=>({...i,qty:i.quantity})),totalPaise:(entriesByOrder.get(t.order_id)||[]).filter(e=>e.kind==='charge').reduce((n,e)=>n+(moneyCents(e.amount)||0)+(moneyCents(e.tax_amount)||0),0),status:t.status==='completed'?'delivered':t.status==='ready'?'ready':'preparing',time:localTime(t.created_at,''),billId:t.order_id})));
 replaceRows('invoices',H.stays.filter(s=>s.invoice?.number).map(s=>invoiceFromStays([s.id])));
 H.selectedRoom=room(H.selectedRoom)?.id||H.rooms.find(r=>r.active!==false)?.id||null;H.selectedStay=stay(H.selectedStay)?.id||H.stays[0]?.id||null;
 if(H.checkout){const ids=H.checkout.ids.filter(id=>stay(id)?.status==='inhouse');if(priorCheckout!==checkoutRevision(ids))H.checkout=newCheckout(ids);else H.checkout.ids=ids;}
}
// Bound the *read*, not a mutation. A late response cannot apply any records:
 // applyWorkspace is reached only by the winning, still-authorized read.
 async function readWorkspace(scope){
  let timer;const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{const error=Error(A.localize('जानकारी समय पर नहीं मिली। इंटरनेट जाँचकर फिर कोशिश करें।'));error.code='BITE_READ_TIMEOUT';reject(error);},12000);});
  try{return await Promise.race([A.rpc('bite_owner_pro_hotel_workspace',{p_property:scope.propertyId}),deadline]);}
  finally{clearTimeout(timer);}
 }
 async function load(scope){if(!A.can('cap:hotel_rooms')){clear();return;}const [db,choices]=await Promise.all([readWorkspace(scope),A.paChoices?.(scope)]);A.assertCurrent(scope);paChoices=choices||[];const pending=loadGuestInbox(scope,db);A.assertCurrent(scope);guestFoodRows=pending.food;guestFoodUnavailable=pending.unavailable;guestAssistanceRows=pending.assistance;guestServiceEnabled=pending.enabled;guestServiceUnavailable=pending.unavailable;await recoverDepartureWrites(db);A.assertCurrent(scope);applyWorkspace(db);loadedScope=scope.key;armDepartureAlerts(db);void pcSync(scope);}
let paChoices=[];
function clear(){paChoices=[];pcClear();resetDepartureAlerts();manualFoodDraft=null;guestFoodRows=[];guestFoodUnavailable=false;guestAssistanceRows=[];guestServiceEnabled=false;guestServiceUnavailable=false;groupArrivalReview=null;idViewerFromCheckin=false;clearIdentity();clearRetainedCopies();clearInvoiceShare();for(const url of urls)root.URL.revokeObjectURL(url);urls.clear();fileDrafts.clear();identityPicks.clear();for(const key of ['rooms','guests','stays','groups','invoices','tasks','service','members'])H[key].splice(0);H.draft=null;H.checkout=null;H.selectedRoom=null;H.selectedStay=null;source={rooms:[],guests:[],stays:[],folios:[],entries:[],tasks:[]};loadedScope='';}
async function proCommand(action,payload,validateResult){
 const scope=A.scope();
 const label=payload.account_note||payload.advance?.account_note||payload.security?.account_note;
 const choice=paChoices.find(x=>x.label===label);
 const useAccount=choice&&['book','payment','checkout','deposit'].includes(action);
 return A.idempotent('hotel:'+action,useAccount?{payload,account:choice.id}:payload,async id=>{
  const result=useAccount?await A.rpc('bite_pa_receive_v1',{p_property:scope.propertyId,p_restaurant:scope.restaurantId||null,p_request:id,p_action:action,p_payload:payload,p_choices:{online:choice.id}}):await A.rpc('bite_owner_pro_hotel_command',{p_property:scope.propertyId,p_action:action,p_payload:payload,p_request:id});
  validateResult?.(result);
  return result;
 });
}

async function mutation(key,operation,success,options={}){return A.mutate('hotel:'+key,operation,{reload:'hotel',success,close:true,invalidate:['hotel','operations','restaurant','shell'],...options});}
function paymentVerificationFields(method,v={}){if(['cash','credit','deposit','Cash'].includes(method))return '';return (paChoices.length?A.paSelect(paChoices,T('ऑनलाइन भुगतान खाता','Online payment account'),'accountNote',v.accountNote):field('खाते का छोटा नाम','accountNote',v.accountNote||'',{maxlength:80}))+`<label class="check-row span-2"><input type="checkbox" name="verified" value="yes" ${v.verified?'checked':''}><span>मैंने इस receipt को बैंक / UPI / Card खाते में मिलान करके जाँचा है।</span></label>`+A.note('Verification अनुमति के बिना ऑनलाइन receipt Pending रहेगी। Checkout से पहले अधिकृत व्यक्ति को पुष्टि करनी होगी।');}
function verifyValues(v,mandatory=false){v={method:'cash',...v};const online=!['cash','Cash','credit'].includes(v.method),verified=v.verified==='yes'||v.verified===true;if(verified&&online){permission('payment_verify');if(!String(v.reference||'').trim())throw Error('Verify करने के लिए वास्तविक transaction reference भरें।');}if(mandatory&&online&&!verified)throw Error('Checkout से पहले actual online receipt verify करें।');return {method:serverMethod(v.method),reference:String(v.reference||'').trim(),account_note:String(v.accountNote||'').trim(),verified};}
function needFinance(){if(canHotelFinance())return true;A.unavailable('वित्तीय अनुमति चाहिए','इस property में guest bill, receipt और security देखने की अनुमति Owner देता है।');return false;}
function needGuestEntry(){if(A.can('perm:guest_entry')&&A.can('cap:guest_register'))return true;A.unavailable('Guest entry की अनुमति चाहिए','वर्तमान खाते को मेहमान की जानकारी दर्ज करने की अनुमति नहीं है।');return false;}
function emptyStay(){return A.empty('ठहराव उपलब्ध नहीं','वर्तमान property का रिकॉर्ड फिर चुनें।',nav('कमरे खोलें','hotel'));}
const requiredStay=id=>{const s=stay(id);if(!s)throw Error('ठहराव अब उपलब्ध नहीं है। सूची फिर खोलें।');return s;};
const list=value=>Array.isArray(value)?value:value?[value]:[];
function amountInput(value,{zero=true}={}){const cents=moneyCents(value??'0');if(cents===null||cents<0||(!zero&&cents===0))throw Error('सही राशि, अधिकतम दो दशमलव में भरें।');return cents/100;}
function formHotel(id,perm,fn){A.form(id,async(v,form)=>{permission(perm);const scope=A.scope();if(loadedScope!==scope.key)throw Error('Property बदल गई है। रिकॉर्ड फिर खोलें।');return fn(v,form,scope);},'perm:'+perm);}
function actionHotel(id,perm,fn){A.on(id,async(v,el)=>{if(perm)permission(perm);return fn(v,el);},perm?'perm:'+perm:undefined);}

async function readOnlineStayRequests(scope){
 const data=await A.rpc('bite_owner_stay_requests',{p_property:scope.propertyId});
 A.assertCurrent(scope);
 return data;
}
function onlineStayRate(rate){
 return new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(rate);
}
function showOnlineStayRequests(scope,data){
 A.assertCurrent(scope);
 const labels={
  pending:T('पुष्टि बाकी है','Awaiting confirmation'),confirmed:T('पुष्टि हुई','Confirmed'),
  declined:T('अस्वीकार','Declined'),withdrawn:T('ग्राहक ने वापस लिया','Withdrawn')
 };
 const rows=data.requests.map(r=>{
  const confirm=A.can('perm:guest_entry')?b(T('बुकिंग पक्की करें','Confirm booking'),'h-online-stay-decision',{id:r.id,confirm:'yes'},'primary'):'';
  return `<div class="record"><div class="record-main">
    <strong data-bite-user-value>${e(r.guest_name)} · ${e(r.room_type)}</strong>
    <div data-bite-user-value>${e(r.phone)} · ${e(r.arrival)} → ${e(r.departure)}</div>
    <div><span data-bite-user-value>${r.adults}</span> ${T('वयस्क','adults')} · <span data-bite-user-value>${r.children}</span> ${T('बच्चे','children')} · <span data-bite-user-value>${onlineStayRate(r.nightly_rate)}</span> ${T('प्रति रात','per night')}</div>
    <div>${labels[r.status]||''}</div></div>
    ${r.status==='pending'?`<div class="form-actions">${confirm}${b(T('अस्वीकार करें','Decline'),'h-online-stay-decision',{id:r.id,confirm:'no'},'secondary')}</div>`:''}</div>`;
 }).join('');
 const listings=data.can_publish?data.room_types.map(r=>`<form class="record" data-form="h-online-stay-rate">
   <input type="hidden" name="roomType" value="${e(r.room_type)}">
   <label><strong data-bite-user-value>${e(r.room_type)}</strong> · ${T('प्रति रात का किराया (GST अलग)','Nightly room rate (before GST)')}
    <input type="number" name="rate" step="0.01" min="0.01" max="999999.99" value="${e(r.nightly_rate??'')}"></label>
   <div class="form-actions"><button class="btn primary" type="submit">${T('ऑनलाइन दिखाएँ','Publish room type')}</button>
    ${r.nightly_rate!=null?b(T('ऑनलाइन से हटाएँ','Unpublish'),'h-online-stay-unpublish',{roomType:r.room_type},'secondary'):''}</div>
   </form>`).join(''):'';
 A.modal({title:T('ऑनलाइन बुकिंग अनुरोध','Online booking requests'),wide:true,body:
  `<div class="stack">${A.note(T('बुकिंग पक्की करने पर उपलब्ध कमरा जुड़ जाएगा। ग्राहक से कोई ऑनलाइन रकम नहीं ली गई है।','Confirming assigns an available room. The customer has not paid online.'))}
   ${rows||A.note(T('अभी कोई ऑनलाइन अनुरोध नहीं है।','No online booking requests yet.'))}
   ${data.can_publish?`<h3>${T('ग्राहक साइट पर कमरे','Rooms on the customer site')}</h3>
    ${A.note(T('केवल प्रकाशित room types ग्राहक साइट पर दिखेंगे।','Customers can search the room types you publish.'))}
    ${listings||A.note(T('पहले Room Board में कमरा जोड़ें।','Add a room in Room Board first.'))}`:''}</div>`});
}
actionHotel('h-online-stay-requests','reservation_entry',async()=>{
 const scope=A.scope();
 showOnlineStayRequests(scope,await readOnlineStayRequests(scope));
});
formHotel('h-online-stay-rate','reservation_entry',async(v,form,scope)=>{
 if(!String(v.rate||'').trim())throw Error(T('प्रति रात का किराया भरें।','Enter the nightly room rate.'));
 await A.rpc('bite_owner_publish_room_type',{p_property:scope.propertyId,p_room_type:v.roomType,p_nightly_rate:Number(v.rate)});
 showOnlineStayRequests(scope,await readOnlineStayRequests(scope));
 return false;
});
actionHotel('h-online-stay-unpublish','reservation_entry',({roomType})=>{
 const scope=A.scope();
 return confirmHotel({
  title:T('ऑनलाइन से हटाएँ?','Unpublish this room type?'),
  body:A.note(T('आप पुराने अनुरोध देख सकते हैं।','You can still review existing requests.')),
  onConfirm:async()=>{
   await A.rpc('bite_owner_publish_room_type',{p_property:scope.propertyId,p_room_type:roomType,p_nightly_rate:null});
   showOnlineStayRequests(scope,await readOnlineStayRequests(scope));
  }
 });
});
actionHotel('h-online-stay-decision','reservation_entry',({id,confirm})=>{
 const scope=A.scope(), accepts=confirm==='yes';
 if(accepts)permission('guest_entry');
 return confirmHotel({
  title:accepts?T('बुकिंग पक्की करें?','Confirm this booking?'):T('अनुरोध अस्वीकार करें?','Decline this request?'),
  body:A.note(accepts?T('BITE उपलब्ध कमरा चुनेगा और बुकिंग रिज़र्वेशन में जोड़ देगा।','BITE will assign an available room and add the booking to Reservations.'):
   T('ग्राहक को अनुरोध में आपका फ़ैसला दिखेगा।','The customer will see your decision in their requests.')),
  onConfirm:async()=>{
   await A.rpc('bite_owner_decide_stay_request',{p_property:scope.propertyId,p_id:id,p_confirm:accepts});
   A.assertCurrent(scope);
   if(accepts)A.invalidate('hotel','operations','shell');
   A.toast(accepts?T('बुकिंग पक्की हो गई।','Booking confirmed.'):T('अनुरोध अस्वीकार किया।','Request declined.'));
   showOnlineStayRequests(scope,await readOnlineStayRequests(scope));
  }
 });
});

function guestFields(g={}){return `<div class="form-grid">${field('पूरा नाम','name',g.name||g.full_name||'',{required:true,maxlength:120})}${field('मोबाइल नंबर','phone',g.phone||'',{type:'tel',required:true,pattern:'[+0-9][0-9 ()-]{6,19}',maxlength:20})}${field('स्थायी पता','city',g.city||g.address||'',{type:'textarea',required:true,maxlength:500})}${field('देश / nationality','country',g.country||'India',{required:true,maxlength:60})}${field('ईमेल · वैकल्पिक','email',g.email||'',{type:'email',maxlength:120})}${field('पहचान का प्रकार','idType',g.idType||g.id_type||'',{maxlength:40})}${field('ID के अंतिम 4 अक्षर','idLast4',g.id_last4||'',{maxlength:4})}${field('OCI धारक','isOci',g.is_oci===true,{type:'checkbox'})}</div>`;}
function guestPayload(v,id){return {id:id||undefined,full_name:String(v.name??v.guestName??'').trim(),phone:String(v.phone||'').trim(),address:String(v.city||'').trim(),country:String(v.country||'India').trim(),email:String(v.email||'').trim(),id_type:String(v.idType||''),id_last4:String(v.idLast4||''),is_oci:v.isOci===true||v.isOci==='on'||v.isOci==='yes'};}
function validateGuest(v){const g=guestPayload(v);if(!g.full_name||g.full_name.length>120)throw Error('मेहमान का पूरा नाम भरें।');if(!/^[+0-9][0-9 ()-]{6,19}$/.test(g.phone))throw Error('सही मोबाइल नंबर भरें।');if(!g.address||g.address.length>500)throw Error('स्थायी पता भरें।');if(!g.country)throw Error('देश / nationality भरें।');return g;}
async function saveGuest(v,id){const payload={...validateGuest(v),...(id?{id}:{})};const result=await A.command('guest_save',payload);if(!result?.id)throw Error('Guest save की पुष्टि नहीं मिली।');return result.id;}
function syncDraft(v){const d=draft();for(const k of ['guestName','phone','city','idType','idLast4','country','email','arrivedFrom','nextDestination','transport','vehicleNumber','arrival','departure','arrivalTime','departureTime','source','notes','method','advance','security','reference','accountNote','companionName'])if(v[k]!==undefined)d[k]=v[k];if(d.step===1&&'guestName'in v)d.maskedConfirmed=v.maskedConfirmed==='yes';if('isOci'in v)d.isOci=v.isOci==='on'||v.isOci==='yes';if(v.stayType)d.dayUse=v.stayType==='dayuse';d.foreign||={};for(const k of ['nationality','date_of_birth','document_type','document_last4','document_expiry','visa_status','permission_last4','visa_expiry','india_arrival','entry_port','purpose'])if(v['foreign_'+k]!==undefined)d.foreign[k]=v['foreign_'+k];for(const id of d.rooms){const a=allocation(id);for(const k of ['name','rate','adults','children','female'])if(v[k+'_'+id]!==undefined)a[k]=v[k+'_'+id];if(a.name==='Guest')a.name=d.guestName||'Guest';}if(d.step<3)delete d.quote;return d;}
function foreignFields(d){const f=d.foreign||{},foreign=d.isOci||!['india','indian','bharat','भारत',''].includes(String(d.country||'India').toLowerCase());if(!foreign)return '';return `<section class="h-form-section"><h3>Foreign / OCI guest details</h3><div class="form-grid">${field('Nationality','foreign_nationality',f.nationality||d.country,{required:true})}${field('Date of birth','foreign_date_of_birth',f.date_of_birth||'',{type:'date',required:true})}${field('Document type','foreign_document_type',f.document_type||'passport',{type:'select',options:[{value:'passport',label:'Passport'},{value:'travel_document',label:'Travel document'}]})}${field('Document last 4','foreign_document_last4',f.document_last4||'',{maxlength:4,required:true})}${field('Document expiry','foreign_document_expiry',f.document_expiry||'',{type:'date',required:true})}${field('Permission','foreign_visa_status',f.visa_status||(d.isOci?'oci':'visa'),{type:'select',options:['visa','oci','exempt'],change:'h-draft-change'})}${field('Visa / OCI last 4','foreign_permission_last4',f.permission_last4||'',{maxlength:4,required:f.visa_status!=='exempt'})}${field('Visa expiry','foreign_visa_expiry',f.visa_expiry||'',{type:'date',required:(f.visa_status||'visa')==='visa'})}${field('India arrival','foreign_india_arrival',f.india_arrival||'',{type:'date',required:true})}${field('Entry port','foreign_entry_port',f.entry_port||'',{required:true})}${field('Purpose','foreign_purpose',f.purpose||'',{required:true})}</div></section>`;}
function additionalIdentityFields(d){return `<div class="form-grid" style="margin-top:18px">${field('देश / nationality','country',d.country||'India',{required:true,change:'h-draft-change'})}${field('ईमेल · वैकल्पिक','email',d.email||'',{type:'email'})}${field('ID के अंतिम 4','idLast4',d.idLast4||'',{maxlength:4})}${field('OCI धारक (केवल लागू हो तो)','isOci',d.isOci===true,{type:'checkbox',change:'h-draft-change'})}${field('कहाँ से आए','arrivedFrom',d.arrivedFrom||'',{required:true,maxlength:120})}${field('अगला गंतव्य','nextDestination',d.nextDestination||'',{required:true,maxlength:120})}${field('यात्रा का साधन','transport',d.transport||'Other',{type:'select',options:['Car','Bike','Bus','Train','Other'],change:'h-draft-change'})}${vehicleOptions(d)}</div>${foreignFields(d)}${d.group?`<section class="h-form-section"><h3>परिवार के दूसरे मेहमान की पहचान</h3><p class="small muted">ग्रुप में कम से कम दो अलग मेहमानों के दोनों पहचान फोटो ज़रूरी हैं। मुख्य guest की प्रति दोबारा न लगाएँ।</p>${field('दूसरे मेहमान का पूरा नाम','companionName',d.companionName||'',{required:true})}<div class="h-doc-grid">${docInput('companionFront','दूसरे मेहमान · सामने')}${docInput('companionBack','दूसरे मेहमान · पीछे')}</div></section>`:''}<label class="check-row"><input type="checkbox" name="maskedConfirmed" value="yes" ${d.maskedConfirmed?'checked':''} required><span>ज़रूरत से अधिक पहचान विवरण छिपाए हैं और guest ने प्रति देने की सहमति दी है।</span></label>`;}
function docInput(side,title){const d=draft(),value=d[side],saved=String(value||'').startsWith('saved:'),pdf=fileDrafts.get(side)?.mime_type==='application/pdf';return `<div class="h-doc-card ${value?'has-file':''}"><div class="h-doc-head"><strong>${e(title)}</strong>${value?A.badge(saved?'सुरक्षित संग्रह में':'चुनी गई प्रति','green'):A.badge('ज़रूरी','gray')}</div>${value&&!saved?(pdf?`<p class="small">PDF चुना गया · ${e(fileDrafts.get(side)?.name||'document.pdf')}</p>`:`<img src="${e(value)}" alt="${e(title)}" style="max-width:100%;height:140px;object-fit:contain">`):`<div class="h-doc-placeholder">${A.icon('file')}<span>${saved?'पहले से सुरक्षित प्रति जुड़ी है':'JPEG / PNG / PDF · दोनों ओर अलग प्रति'}</span></div>`}<div class="actions" style="gap:8px;flex-wrap:wrap">${saved&&d.guestId?b('पुरानी ID सुरक्षित देखें','h-checkin-id-view',{id:d.guestId},'secondary','file'):''}<label class="btn primary"><span>कैमरे से फोटो</span><input type="file" accept="image/*" capture="environment" data-change="h-id-file" data-args="${escArgs({side})}" style="width:1px;height:1px;position:absolute;opacity:0"></label><label class="btn secondary"><span>${value?'दूसरी फोटो / PDF':'गैलरी / PDF'}</span><input type="file" accept="image/jpeg,image/png,application/pdf" data-change="h-id-file" data-args="${escArgs({side})}" style="width:1px;height:1px;position:absolute;opacity:0"></label>${value?b(T('यह प्रति हटाएँ','Remove this copy'),'h-checkin-id-remove',{side},'secondary'):''}</div></div>`;}
function draftSummary(){const d=draft(),base=draftTotal(),confirmed=d.quote?.total!==undefined?moneyCents(d.quote.total):null;return `<aside class="h-summary"><div class="h-kicker">${d.group?'GROUP':'CHECK-IN'} SUMMARY</div><h3>${e(d.guestName||'नया मेहमान')}</h3>${sumRow('कमरे',d.rooms.map(id=>e(roomLabel(id))).join(', ')||'अभी चुनें')}${sumRow('ठहराव',d.dayUse?'Day-use':stayLength(d.arrival,d.departure))}${sumRow('तय room rent',m(base))}${confirmed!==null?sumRow('Server पर जाँचा कुल',m(confirmed),'total'):A.note('Room rent का अनुमान है। अगले चरण में उपलब्धता और tax सहित server quote मिलेगा।')}${canHotelFinance()?sumRow('किराए का advance',m(paise(d.advance))):''}<ul class="h-checklist"><li class="${d.guestName?'ok':'pending'}">${A.icon(d.guestName?'check':'clock')}मेहमान की जानकारी</li><li class="${d.front&&d.back?'ok':'pending'}">${A.icon(d.front&&d.back?'check':'clock')}दोनों ID फोटो</li><li class="${d.rooms.length?'ok':'pending'}">${A.icon(d.rooms.length?'check':'clock')}कमरा और rent</li><li class="${d.quote?'ok':'pending'}">${A.icon(d.quote?'check':'clock')}Server quote और अंतिम जाँच</li></ul></aside>`;}
function validateDraft(d){validateGuest(d);if(!d.front||!d.back)throw Error('सामने और पीछे, दोनों ID फोटो ज़रूरी हैं।');if(!d.maskedConfirmed)throw Error('Masked प्रति और guest consent की पुष्टि करें।');if(d.group&&(!d.companionName?.trim()||!d.companionFront||!d.companionBack))throw Error('परिवार के दूसरे मेहमान के दोनों ID जोड़ें।');if(!d.arrivedFrom?.trim()||!d.nextDestination?.trim())throw Error('कहाँ से आए और अगला गंतव्य भरें।');if(source.named_checkin_receipts!==true&&hasVehicle(d.transport)&&String(d.vehicleNumber||'').trim().length<4)throw Error('वाहन नंबर भरें।');const problem=checkStayDates(d);if(problem)throw Error(problem);if(d.arrival!==day)throw Error('चेक-इन के लिए आज की तारीख चुनें। भविष्य के लिए booking बनाएँ।');if(!d.rooms.length||d.rooms.length>15)throw Error('1 से 15 उपलब्ध कमरे चुनें।');let people=0;for(const id of d.rooms){const a=allocation(id),problem=immediateRoomError(id,d,d.bookingId);if(problem)throw Error(problem);amountInput(a.rate,{zero:false});const adults=Number(a.adults),children=Number(a.children),female=Number(a.female||0);if(!Number.isInteger(adults)||!Number.isInteger(children)||!Number.isInteger(female)||adults<1||children<0||female<0||female>adults||adults+children>room(id).capacity)throw Error(T('कमरा '+roomLabel(id)+' की वयस्क / बच्चे / महिला संख्या जाँचें।','Check adult, child and female guest counts for room '+roomLabel(id)+'.'));people+=adults+children;}if(people>40)throw Error('एक ग्रुप में अधिकतम 40 मेहमान रखें।');return true;}
function quoteSpec(d,mode='checkin',stayId=''){return {mode,arrival:d.arrival,departure:d.departure,arrival_time:d.arrivalTime,departure_time:d.departureTime,...(stayId?{stay_id:stayId}:{}),rooms:d.rooms.map(id=>{const a=d.allocations?.[id]||allocation(id);return {room_id:id,nightly_rate:amountInput(a.rate),adults:Number(a.adults),children:Number(a.children||0),female:Number(a.female||0),note:a.name||''};})};}
async function reviewQuote(spec){return A.rpc('bite_owner_pro_hotel_quote',{p_property:A.scope().propertyId,p_payload:spec});}
const checkinIdSides=['front','back','companionFront','companionBack'];
function discardCheckinCopy(side){
 identityPicks.delete(side);
 const item=fileDrafts.get(side);
 if(item?.url){root.URL.revokeObjectURL(item.url);urls.delete(item.url);}
 fileDrafts.delete(side);
}
actionHotel('h-checkin-id-remove','guest_entry',({side},el)=>{
 const d=draft();
 if(!checkinIdSides.includes(side)||d.step!==1)return;
 syncDraft(A.values(el.closest('form')));
 discardCheckinCopy(side);
 d[side]='';
 if(side==='front'||side==='back')d[side+'Id']=null;
 d.maskedConfirmed=false;
 save();
});
actionHotel('h-id-file','guest_entry',async({side},el)=>{
 if(!checkinIdSides.includes(side))throw Error('ID side unavailable');
 const file=el.files?.[0];
 if(!file)return;
 const scope=A.scope(),d=syncDraft(A.values(el.closest('form')));
 const guestId=d.guestId,step=d.step,view=A.view,pick={};
 identityPicks.set(side,pick);
 try{
  if(!root.BiteGuestDocuments?.prepare)throw Error('Private document capture अभी उपलब्ध नहीं है।');
  const prepared=await root.BiteGuestDocuments.prepare(file);
  A.assertCurrent(scope);
  if(d!==H.draft||d.guestId!==guestId||d.step!==step||A.view!==view||identityPicks.get(side)!==pick)return;
  permission('guest_entry');
  const blob=prepared instanceof Blob?prepared:prepared.blob||prepared.file;
  if(!(blob instanceof Blob))throw Error('सही document copy तैयार नहीं हुई।');
  const url=root.URL.createObjectURL(blob);
  discardCheckinCopy(side);
  urls.add(url);
  fileDrafts.set(side,{...prepared,blob,mime_type:blob.type,byte_size:blob.size,name:file.name,url,documentId:root.crypto.randomUUID()});
  d[side]=url;d.maskedConfirmed=false;save();
 }finally{
  el.value='';
  if(identityPicks.get(side)===pick)identityPicks.delete(side);
 }
});
actionHotel('h-prearrival-identity','guest_entry',async(values,el)=>{
 permission('checkin');
 const d=syncDraft(A.values(el.closest('form'))),scope=A.scope(),booking=d.bookingId;
 if(!booking||stay(booking)?.guestId!==d.guestId)throw Error(T('बुकिंग का मेहमान फिर चुनें।','Reopen check-in for the original booked guest.'));
 const args={p_property:scope.propertyId,p_stay:booking};
 const rows=await A.rpc('bite_owner_prearrival_identity',{...args,p_accept:false});
 A.assertCurrent(scope);
 if(d!==H.draft)return;
 if(rows.length!==2){
  A.toast(T('दोनों ID फोटो अभी नहीं मिले हैं।','Both ID photos have not been submitted yet.'));
  return;
 }
 const copies=await Promise.all(rows.map(async row=>{
  const result=await A.ctx.sb.functions.invoke('guest-document-copy',{body:{
   p_property:scope.propertyId,p_guest:d.guestId,p_document:row.id
  }});
  A.assertCurrent(scope);
  if(result.error)throw result.error;
  if(result.data.size!==row.byte_size)throw Error(T('फ़ाइल का आकार बदल गया है।','The stored photo size changed.'));
  const photo=await root.BiteGuestDocuments.prepare(new Blob([result.data],{type:row.mime_type}));
  return {row,photo};
 }));
 A.assertCurrent(scope);
 if(d!==H.draft)return;
 const previews=copies.map(({row,photo})=>({row,url:root.URL.createObjectURL(photo)}));
 previews.forEach(x=>urls.add(x.url));
 const discard=()=>previews.forEach(x=>{root.URL.revokeObjectURL(x.url);urls.delete(x.url);});
 const title=T('मेहमान के भेजे ID फोटो','Guest-submitted ID photos');
 A.modal({title,wide:true,onClose:discard,body:A.note(T(
  'मेहमान का असली ID देखकर दोनों फोटो मिलाएँ। ज़रूरी जानकारी दिखनी चाहिए और बाकी नंबर ढके होने चाहिए।',
  'Compare both copies with the guest’s original ID. Confirm that necessary details are readable and other numbers are masked.'))+
  `<div class="h-doc-grid">${previews.map(({row,url})=>`<figure class="h-doc-card">
   <figcaption>${row.side==='front'?T('सामने','Front'):T('पीछे','Back')}</figcaption>
   <img src="${e(url)}" alt="${row.side==='front'?'Front ID photo':'Back ID photo'}" style="width:100%;max-height:370px;object-fit:contain">
  </figure>`).join('')}</div>`,
  footer:b(T('वापस','Back'),'close-modal',{},'secondary')+
   b(T('जाँच लिया, चेक-इन में लगाएँ','Reviewed, use for check-in'),'h-prearrival-accept',{booking},'primary')});
});
actionHotel('h-prearrival-accept','guest_entry',async({booking})=>{
 permission('checkin');
 const d=draft(),scope=A.scope();
 if(!booking||d.bookingId!==booking||stay(booking)?.guestId!==d.guestId)throw Error(T('बुकिंग बदल गई है।','The booking changed. Reopen check-in.'));
 const rows=await A.rpc('bite_owner_prearrival_identity',{p_property:scope.propertyId,p_stay:booking,p_accept:true});
 A.assertCurrent(scope);
 if(d!==H.draft)return;
 for(const {side,id} of rows){
  discardCheckinCopy(side);
  d[side]='saved:'+id;
 }
 A.close();
 save();
});
async function uploadIdentity(side,guestId,subjectKey){const d=draft(),saved=String(d[side]||'');if(saved.startsWith('saved:'))return saved.slice(6);const item=fileDrafts.get(side);if(!item)throw Error('चुनी गई ID प्रति नहीं मिली। फिर चुनें।');return uploadIdentityCopy(item,guestId,subjectKey);}
async function uploadIdentityCopy(item,guestId,subjectKey){if(item.ready)return item.documentId;const scope=A.scope(),details={kind:'masked_id',mime_type:item.mime_type,byte_size:item.byte_size,redacted_confirmed:true,...(subjectKey?{subject_key:subjectKey}:{})};const begin=await A.rpc('bite_guest_document_command',{p_property:scope.propertyId,p_guest:guestId,p_document:item.documentId,p_action:'begin',p_details:details});if(!begin?.object_path)throw Error('सुरक्षित upload का स्थान नहीं मिला।');A.assertCurrent(scope);if(begin.status==='ready'){item.ready=true;return item.documentId;}const upload=await A.ctx.sb.storage.from('bite-guest-documents').upload(begin.object_path,item.blob,{contentType:item.mime_type,upsert:false});A.assertCurrent(scope);if(upload.error&&!/already exists|duplicate/i.test(upload.error.message||''))throw upload.error;await A.rpc('bite_guest_document_command',{p_property:scope.propertyId,p_guest:guestId,p_document:item.documentId,p_action:'finish',p_details:details});item.ready=true;return item.documentId;}
function registrationFor(d,g){const lead=allocation(d.rooms[0]);return {flow_version:3,male:Number(lead.adults)-Number(lead.female||0),female:Number(lead.female||0),children:Number(lead.children||0),arrived_from:d.arrivedFrom.trim(),next_destination:d.nextDestination.trim(),transport:d.transport||'Other',vehicle_number:hasVehicle(d.transport)?String(d.vehicleNumber||'').trim():'',guest_snapshot:g,...((d.isOci||!['india','indian','bharat','भारत'].includes(String(d.country||'India').toLowerCase()))?{foreign_details:d.foreign}:{}),additional_ids:[]};}
formHotel('h-checkin','guest_entry',async v=>{const d=syncDraft(v);if(d.step===1){d.maskedConfirmed=v.maskedConfirmed==='yes';validateGuest(d);if(!d.front||!d.back)throw Error('ID के दोनों फोटो जोड़ें।');if(!d.maskedConfirmed)throw Error('सुरक्षित ID कॉपी की पुष्टि करें।');if(d.group&&(!d.companionName||!d.companionFront||!d.companionBack))throw Error('दूसरे परिवार सदस्य की पहचान पूरी करें।');showCheckinStep(d,2);return false;}if(d.step===2){d.dayUse=d.arrival===d.departure;validateDraft(d);checkinReceipt(d);const spec=quoteSpec(d,'checkin',d.bookingId);const currentView=A.view;const quote=await reviewQuote(spec);if(d!==H.draft||A.view!==currentView||d.step!==2)return false;d.quote=quote;d.quoteSpec=spec;if(amountInput(d.advance||0)>Number(quote.total))throw Error('Advance कुल जाँचे bill से अधिक नहीं हो सकता।');showCheckinStep(d,3);return false;}permission('checkin');validateDraft(d);if(!d.quote||!d.quoteSpec)throw Error('Quote फिर जाँचने के लिए पिछला चरण खोलें।');return mutation('checkin',async()=>{if(d.pcRevision){const check=await pcRpc('list');if(check.rows?.[d.bookingId]?.revision!==d.pcRevision||check.rows[d.bookingId].status!=='approved')throw Error('Reopen reservation');}const guestId=await saveGuest(d,d.guestId);d.guestId=guestId;const g=guestPayload(d),registration=registrationFor(d,g);registration.id_front=await uploadIdentity('front',guestId);registration.id_back=await uploadIdentity('back',guestId);if(d.group){d.companionKey||=root.crypto.randomUUID();registration.additional_ids=[{name:d.companionName.trim(),subject_key:d.companionKey,id_front:await uploadIdentity('companionFront',guestId,d.companionKey),id_back:await uploadIdentity('companionBack',guestId,d.companionKey)}];}const spec=structuredClone(d.quoteSpec),family=root.BiteFamilyCheckin?.withRoomRegistrations?.({registration,rooms:spec.rooms});if(family?.rooms)spec.rooms=family.rooms;else if(d.group)throw Error('Family identity allocation contract unavailable');const currentQuote=await reviewQuote(spec);if(Number(currentQuote.total)!==Number(d.quote.total))throw Error('Quote बदल गया है। अंतिम राशि दोबारा देखें।');const verified=checkinReceipt(d);const result=await proCommand('book',{quote:spec,quote_hash:currentQuote.hash,guest_id:guestId,registration,family_name:d.guestName+' family',source:sourceValue(d.source),notes:d.notes,expected_version:d.bookingId?requiredStay(d.bookingId).version:undefined,advance:{amount:canTakeCheckinMoney()?amountInput(d.advance||0):0,...verified},security:{amount:canTakeCheckinMoney()?amountInput(d.security||0):0,...verified}});H.selectedStay=result.stays?.[0]?.id;H.selectedRoom=result.stays?.[0]?.room_id;H.draft=null;for(const item of fileDrafts.values()){if(item.url){root.URL.revokeObjectURL(item.url);urls.delete(item.url);}}fileDrafts.clear();A.invalidate('hotel','operations','restaurant','shell');return result;},'चेक-इन सुरक्षित रूप से दर्ज हुआ।',{close:false}).then(async result=>{if(result){await A.go('hotel-stay',{id:H.selectedStay});}return result;});});
function sourceValue(value){return ['phone','Direct / फोन'].includes(value)?'phone':value==='external_booking'?'external_booking':'walk_in';}
// Manual OTA references require a separately released server contract.
function supportsOtaReference(){return source?.manual_ota_reference===true;}
function manualBookingNotes(notes){const value=String(notes||'').trim();if(value.length>250)throw Error(T('नोट 250 अक्षरों तक रखें।','Keep notes within 250 characters.'));return value;}
function manualBookingReference(source,reference){if(source!=='external_booking')return '';if(!supportsOtaReference())throw Error(T('OTA उपलब्ध नहीं है।','OTA references unavailable.'));const value=String(reference||'').trim();if(value.length<3||value.length>120)throw Error(T('बाहरी OTA का नाम और बुकिंग संदर्भ (3–120 अक्षर) दर्ज करें।','Enter the external OTA provider and booking reference (3–120 characters).'));return value;}
function useGuest(g){
 const d=draft(),changed=d.guestId!==g.id;
 identityPicks.clear();
 for(const side of changed?checkinIdSides:['front','back'])discardCheckinCopy(side);
 if(changed){d.companionFront='';d.companionBack='';d.companionName='';delete d.companionKey;}
 Object.assign(d,{guestId:g.id,guestName:g.name,phone:g.phone,city:g.city,country:g.country||'India',email:g.email||'',idType:g.idType,idLast4:g.id_last4||'',isOci:g.is_oci,front:g.front,back:g.back,frontId:g.frontId,backId:g.backId,foreign:g.registration?.foreign_details||{},arrivedFrom:g.registration?.arrived_from||'',nextDestination:g.registration?.next_destination||'',transport:g.registration?.transport||'Other',vehicleNumber:'',source:'Repeat guest',maskedConfirmed:false});}
actionHotel('h-repeat-pick','guest_entry',({id})=>{const g=guest(id);if(!g)throw Error('Guest record unavailable');useGuest(g);A.close();save();});
actionHotel('h-use-guest-checkin','guest_entry',async({id})=>{const g=guest(id);if(!g)throw Error('Guest unavailable');H.draft=freshDraft();useGuest(g);await A.go('checkin');});
actionHotel('h-room-edit','room_manage',({id})=>{const r=room(id)||{};modalForm(id?'कमरा बदलें':'कमरा जोड़ें','h-room-save',`<div class="form-grid">${field('कमरा नंबर','roomId',r.number||'',{required:true,maxlength:20})}${field('कमरे का प्रकार','type',r.type||'',{required:true,maxlength:60})}${field('मंज़िल','floor',r.floor||'',{maxlength:30})}${field('बेस किराया ₹','rate',r.rate===null?'':rupees(r.rate||0),{type:'number',min:0,step:'0.01',required:true})}${field('अधिकतम वयस्क','adults',r.adults??2,{type:'number',min:1,max:20,required:true})}${field('अधिकतम बच्चे','children',r.children??0,{type:'number',min:0,max:20,required:true})}</div>`,{original:id||''},'कमरा सहेजें');});
formHotel('h-room-save','room_manage',v=>mutation('room-save',()=>A.command('room_save',{id:v.original||undefined,number:v.roomId.trim(),room_type:v.type.trim(),floor:v.floor.trim(),nightly_rate:amountInput(v.rate),adults:Number(v.adults),children:Number(v.children),active:true}),'कमरे की जानकारी सहेजी गई।'));
formHotel('h-room-note-save','housekeeping_work',v=>mutation('room-note',()=>proCommand('room_note',{id:v.id,note:v.notes}),'कमरे का नोट सहेजा गया।'));
formHotel('h-room-status-save','housekeeping_work',v=>{if(active(v.id))throw Error('पहले चालू ठहराव का checkout या room move करें।');return mutation('room-status',()=>A.command('room_status',{id:v.id,status:v.condition,note:v.reason}),'कमरे की स्थिति दर्ज हुई।');});
actionHotel('h-room-delete','room_manage',({id})=>{if(active(id)||H.stays.some(s=>s.roomId===id&&s.status==='reserved'))throw Error('कमरे में चालू या आने वाली booking है।');modalForm('कमरा संग्रहित करें','h-room-delete-confirm',A.note('पुराने ठहराव, folio और कमरे का इतिहास सुरक्षित रहेगा।')+field('संग्रहित करने का कारण','reason','',{required:true,minlength:3}),{id},'संग्रहित करें');});
formHotel('h-room-delete-confirm','room_manage',v=>confirmHotel({title:T('कमरा '+roomLabel(v.id)+' संग्रहित करें?','Archive room '+roomLabel(v.id)+'?'),body:`<p>${e(v.reason)}</p>`,danger:true,label:'संग्रहित करें',onConfirm:()=>mutation('room-archive',()=>proCommand('room_archive',{id:v.id,reason:v.reason}),'कमरा संग्रहित हुआ।').then(r=>{if(r)A.go('hotel');return r;})}));
actionHotel('h-dnd','housekeeping_work',({id})=>{const s=requiredStay(id),r=room(s.roomId);return mutation('dnd',()=>A.command('room_privacy',{id:r.id,do_not_disturb:!r.do_not_disturb,cleaning_requested:r.cleaning_requested||false,note:r.notes||''}),'DND स्थिति सहेजी गई।');});
formHotel('h-booking-save','reservation_entry',async v=>{const existing=v.id?requiredStay(v.id):null;if(existing&&existing.status!=='reserved')throw Error('यह booking अब बदलने के लिए उपलब्ध नहीं है।');validateGuest({...v,country:guest(v.guestId)?.country||'India'});const bookingSource=existing?.source||sourceValue(v.source),bookingNotes=existing?existing.notes:manualBookingNotes(v.notes),bookingReference=existing?existing.bookingReference:manualBookingReference(bookingSource,v.bookingReference);const spec={mode:existing?'amend':'reserve',arrival:v.arrival,departure:v.departure,arrival_time:v.arrivalTime,departure_time:v.departureTime,...(existing?{stay_id:existing.id}:{}),rooms:[{room_id:v.roomId,nightly_rate:amountInput(v.rate),adults:Number(v.adults),children:Number(v.children||0)}]};const quote=await reviewQuote(spec),advance=canHotelFinance()?amountInput(v.advance):0;if(advance>Number(quote.total))throw Error('Advance जाँचे bill से अधिक नहीं रख सकते।');const receipt=verifyValues(v);return confirmHotel({title:existing?'बुकिंग का बदलाव जाँचें':'कमरा उपलब्ध है · बुकिंग जाँचें',body:`<div class="h-review-block">${reviewRow('मेहमान',e(v.name))}${reviewRow('कमरा',e(roomLabel(v.roomId)))}${reviewRow('ठहराव',A.date(v.arrival)+' → '+A.date(v.departure))}${reviewRow('Tax सहित room quote',m(moneyCents(quote.total)))}${reviewRow('Advance',m(Math.round(advance*100)))}${bookingSource==='external_booking'?reviewRow(T('बाहरी OTA · मैनुअल','External OTA · manual'),e(bookingReference||'—')):''}${existing?reviewRow('कारण',e(v.reason)):''}</div>${bookingSource==='external_booking'?A.note(T('यह मैनुअल रिकॉर्ड है; OTA से अपने-आप सिंक नहीं होता।','This is a manual record; it does not sync with the OTA.')):''}`,label:'बुकिंग सहेजें',onConfirm:()=>mutation('booking',async()=>{const guestId=await saveGuest({...v,country:guest(v.guestId)?.country||'India'},v.guestId);const result=existing?await proCommand('stay_amend',{id:existing.id,expected_version:existing.version,quote:spec,quote_hash:quote.hash,reason:v.reason}):await proCommand('book',{guest_id:guestId,quote:spec,quote_hash:quote.hash,source:bookingSource,notes:bookingNotes,...(supportsOtaReference()?{booking_reference:bookingReference}:{}),advance:{amount:advance,...receipt}});H.selectedStay=existing?.id||result.stays?.[0]?.id;return result;},'बुकिंग दर्ज हुई।').then(async r=>{if(r)await A.go('reservation-detail',{id:H.selectedStay});return r;})});});

 // Local availability is a preview only; the existing locked server quote is authoritative.
 function groupBookingWindow(v){
  const date=/^\d{4}-\d{2}-\d{2}$/,time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
  return date.test(v.arrival||'')&&date.test(v.departure||'')&&v.arrival>=day&&v.departure>v.arrival&&time.test(v.arrivalTime||'')&&time.test(v.departureTime||'');
 }
 function groupRoomAvailable(id,v){
  const r=room(id);
  return !!r&&r.active!==false&&groupBookingWindow(v)&&canAssign(id,v);
 }
 const groupBookingSourceOptions=()=>[{value:'',label:T('स्रोत चुनें','Select booking source')},{value:'phone',label:T('फोन / WhatsApp','Phone / WhatsApp')},{value:'walk_in',label:T('सीधे होटल पर','Walk-in')},...(supportsOtaReference()?[{value:'external_booking',label:T('बाहरी OTA (मैनुअल)','External OTA (manual)')}]:[])];
 function groupBookingSource(v){
  const option=groupBookingSourceOptions().find(x=>x.value&&x.value===v);
  if(!option)throw Error(T('बुकिंग का स्रोत चुनें।','Choose the booking source.'));
  return option;
 }
 actionHotel('h-group-booking-dates','reservation_entry',(_,el)=>{
  const form=el?.closest?.('form[data-form="h-group-booking-save"]');
  if(!form||loadedScope!==A.scope().key)return;
  const v=Object.fromEntries(['arrival','departure','arrivalTime','departureTime'].map(key=>[key,form.elements[key]?.value]));
  let count=0;
  for(const input of form.querySelectorAll('input[name="rooms"]')){
   const available=groupRoomAvailable(input.value,v);
   input.disabled=!available;
   if(!available)input.checked=false;
   else count++;
   const row=input.closest('[data-group-room]');
   if(row){row.hidden=!available;row.setAttribute('aria-hidden',String(!available));}
  }
  const status=form.querySelector('[data-group-availability]');
  if(status)status.textContent=groupBookingWindow(v)?T(count+' संभावित उपलब्ध कमरे। अंतिम पुष्टि सर्वर पर होगी।',count+' potentially available rooms. Final availability is checked on the server.'):T('सही आगमन और प्रस्थान तारीखें चुनें।','Choose valid arrival and departure dates.');
 });
 // Professional Reservations use the existing canonical multi-room quote and atomic booking RPC.
 actionHotel('h-group-booking-new','reservation_entry',()=>{
  permission('guest_entry');
  const options=H.rooms.filter(r=>r.condition!=='blocked'&&r.active!==false);
  if(!options.length)throw Error('No available room configuration.');
  const finance=canHotelFinance()&&A.can('perm:payment_entry');
  const initial={arrival:day,departure:addDays(day,1),arrivalTime:'12:00',departureTime:checkoutDefault()};
  const count=options.filter(r=>groupRoomAvailable(r.id,initial)).length;
  modalForm('Group booking','h-group-booking-save',
   guestFields({})+
   '<div class="form-grid">'+field('Check-in','arrival',day,{type:'date',required:true,change:'h-group-booking-dates'})+field('Check-out','departure',addDays(day,1),{type:'date',required:true,change:'h-group-booking-dates'})+
   field('Arrival time','arrivalTime','12:00',{type:'time',required:true,change:'h-group-booking-dates'})+field('Departure time','departureTime',checkoutDefault(),{type:'time',required:true,change:'h-group-booking-dates'})+field(T('बुकिंग का स्रोत','Booking source'),'source','',{type:'select',required:true,options:groupBookingSourceOptions()})+
   field('Agreed package amount (all rooms and nights)','packageRent','',{type:'number',min:0,step:'0.01',required:true})+field('Tax treatment','packageTax','inclusive',{type:'select',options:[{value:'inclusive',label:'Final amount including applicable GST'},{value:'exclusive',label:'Rent before applicable GST'}]})+'</div>'+
   '<h3>Select rooms</h3><p data-group-availability role="status">'+e(T(count+' संभावित उपलब्ध कमरे। अंतिम पुष्टि सर्वर पर होगी।',count+' potentially available rooms. Final availability is checked on the server.'))+'</p>'+options.map(r=>{const available=groupRoomAvailable(r.id,initial);return '<section class="h-form-section" data-group-room'+(available?'':' hidden aria-hidden="true"')+'><label class="check-row"><input type="checkbox" name="rooms" value="'+e(r.id)+'"'+(available?'':' disabled')+'> Room '+e(r.number||r.id)+' · '+e(r.type)+'</label><div class="form-grid">'+field('Adults','adults_'+r.id,1,{type:'number',min:1,max:r.adults??20})+field('Children','children_'+r.id,0,{type:'number',min:0,max:r.children??20})+'</div></section>';}).join('')+
   (finance?'<div class="form-grid">'+field('Advance received (₹)','advance',0,{type:'number',min:0,step:'0.01'})+field('Payment method','method','cash',{type:'select',options:methodOptions()})+field('Payment reference','reference','')+paymentVerificationFields('select',{})+'</div>':'')+
   (supportsOtaReference()?field(T('OTA नाम और बुकिंग संदर्भ','OTA provider and booking reference'),'bookingReference','',{maxlength:120}):'')+field(T('नोट','Notes'),'notes','',{maxlength:250})+(supportsOtaReference()?A.note(T('बाहरी OTA बुकिंग केवल मैनुअल रिकॉर्ड है, सिंक नहीं।','External OTA bookings are manual records, not synchronized.')):'')+A.note('The agreed total is checked on the server. An inclusive amount is never silently increased or rounded. No room is reserved until confirmation.'),{},'Review booking',true);
 });
 formHotel('h-group-booking-save','reservation_entry',async(v,form,scope)=>{
  permission('guest_entry');validateGuest(v);
  if(!groupBookingWindow(v))throw Error('Select future or current arrival and a later departure date.');
  const selectedSource=groupBookingSource(v.source),bookingNotes=manualBookingNotes(v.notes),bookingReference=manualBookingReference(selectedSource.value,v.bookingReference);
  const ids=list(v.rooms);
  if(ids.length<2||ids.length>15||new Set(ids).size!==ids.length||ids.some(id=>!room(id)))throw Error('Select 2 to 15 distinct rooms.');
  if(ids.some(id=>!groupRoomAvailable(id,v)))throw Error(T('चुने कमरों की उपलब्धता बदल गई। फिर से कमरे चुनें।','Selected room availability changed. Choose available rooms again.'));
  const h=root.BiteHospitality;if(!h?.packageRoomRates||!h?.inclusivePackageQuote)throw Error('Package calculator is unavailable. Reload.');
  const counts=ids.map(id=>({room_id:id,adults:Number(v['adults_'+id]),children:Number(v['children_'+id]||0)}));
  if(counts.some(u=>!Number.isInteger(u.adults)||u.adults<1||u.adults>20||!Number.isInteger(u.children)||u.children<0||u.children>20))throw Error('Check guest counts in each selected room.');
  const makeSpec=rates=>({mode:'reserve',arrival:v.arrival,departure:v.departure,arrival_time:v.arrivalTime,departure_time:v.departureTime,rooms:rates.map(u=>({...u,...counts.find(x=>x.room_id===u.room_id)}))});
  const getQuote=async rates=>{A.assertCurrent(scope);const q=await reviewQuote(makeSpec(rates));A.assertCurrent(scope);return q;};
  const inclusive=v.packageTax!=='exclusive';
  const priced=inclusive?await h.inclusivePackageQuote(v.packageRent,v.arrival,v.departure,ids,getQuote):null;
  const rates=priced?.rates||h.packageRoomRates(v.packageRent,v.arrival,v.departure,ids);
  const spec=makeSpec(rates),units=spec.rooms,quote=priced?.quote||await getQuote(rates);A.assertCurrent(scope);
  if(moneyCents(quote.total)===null||(inclusive&&moneyCents(quote.total)!==moneyCents(v.packageRent)))throw Error('The exact agreed total was not verified. Booking not saved.');
  const finance=canHotelFinance()&&A.can('perm:payment_entry'),advance=finance?amountInput(v.advance):0;
  if(advance>Number(quote.total))throw Error('Advance exceeds the reviewed booking total.');
  const receipt=finance?verifyValues(v):{method:'Cash',verified:false};
  let savedGuestId='';
  return confirmHotel({title:'Review group booking',body:'<div class="h-review-block">'+reviewRow('Guest',e(v.name))+reviewRow(T('बुकिंग का स्रोत','Booking source'),e(selectedSource.label))+(selectedSource.value==='external_booking'?reviewRow(T('स्रोत व संदर्भ (मैनुअल)','Provider and reference (manual)'),e(bookingReference)):'')+reviewRow('Rooms',units.map(u=>e(roomLabel(u.room_id))).join(', '))+reviewRow('Stay',A.date(v.arrival)+' → '+A.date(v.departure))+units.map(u=>reviewRow('Room '+roomLabel(u.room_id)+' / night',m(Math.round(u.nightly_rate*100)))).join('')+reviewRow('Agreed package '+(inclusive?'including GST':'before GST'),m(moneyCents(v.packageRent)))+reviewRow('Total with applicable tax',m(moneyCents(quote.total)))+reviewRow('Advance',m(Math.round(advance*100)))+reviewRow('Remaining after advance (if verified)',m(moneyCents(quote.total)-Math.round(advance*100)))+'</div>',label:'Confirm group booking',onConfirm:()=>mutation('group-booking',async()=>{
   savedGuestId||=await saveGuest(v,'');A.assertCurrent(scope);
   const result=await proCommand('book',{guest_id:savedGuestId,quote:spec,quote_hash:quote.hash,family_name:v.name+' booking',source:selectedSource.value,notes:bookingNotes,...(supportsOtaReference()?{booking_reference:bookingReference}:{}),advance:{amount:advance,...receipt}},response=>{
    const stays=response?.stays;
    const bookedRooms=new Set(Array.isArray(stays)?stays.map(s=>s?.room_id):[]);
    if(response?.confirmed!==true||stays?.length!==ids.length||!stays.every(s=>s?.id)||!ids.every(id=>bookedRooms.has(id)))throw Error(T('बुकिंग की पुष्टि नहीं मिली। फिर से बुक करने से पहले बुकिंग सूची देखें।','Booking confirmation is incomplete. Check the reservations list before trying again.'));
   });
   H.selectedStay=result.stays[0].id;return result;
  },T('ग्रुप बुकिंग सहेजी गई।','Group booking saved.')).then(async result=>{if(result&&H.selectedStay)await A.go('reservation-detail',{id:H.selectedStay});return result;})});
 });
 function professionalReservationSource(id){
  const scope=A.scope();if(loadedScope!==scope.key)throw Error('Property changed. Reopen reservation.');
  const s=requiredStay(id);if(s.status!=='reserved')throw Error('Reservation is no longer awaiting arrival.');
  const property=currentProperty();if(!property||property.id!==scope.propertyId)throw Error('Property changed.');
  return {scope,property};
 }
 function professionalAdvanceReceipt(id){
  if(!canHotelFinance())throw Error('Booking payment access required.');
  const {property}=professionalReservationSource(id);
  const h=root.BiteHospitality;if(!h?.reservationReceipt)throw Error('Booking receipt unavailable. Reload.');
  return h.reservationReceipt(source,property,id);
 }
 function professionalReceiptHTML(r){
  return '<article class="h-invoice"><h2>'+e(r.property)+'</h2><h3>Booking advance acknowledgement</h3><p>Guest: '+e(r.guest)+'</p>'+r.rooms.map(x=>'<p>Room '+e(x.room)+' · '+e(x.arrival)+' to '+e(x.departure)+'</p>').join('')+'<div class="h-review-block">'+reviewRow('Total accommodation quote',m(Math.round(r.total*100)))+reviewRow('Confirmed advance received',m(Math.round(r.advance*100)))+reviewRow('Balance payable',m(Math.round(r.balance*100)))+(r.pending?reviewRow('Pending verification (not received)',m(Math.round(r.pending*100))):'')+'</div><p>Current booking acknowledgement only. Not a tax invoice.</p></article>';
 }
 actionHotel('h-booking-advance-receipt','folios',({id})=>{const r=professionalAdvanceReceipt(id);A.modal({title:'Booking advance receipt',body:professionalReceiptHTML(r),footer:b('Print / Save PDF','h-booking-advance-print',{id},'primary')+b('Copy for WhatsApp','h-booking-advance-copy',{id},'secondary')});});
 actionHotel('h-booking-advance-print','folios',({id})=>A.print('Booking advance receipt',professionalReceiptHTML(professionalAdvanceReceipt(id))));
 actionHotel('h-booking-advance-copy','folios',({id})=>{const r=professionalAdvanceReceipt(id);return A.copy([r.property,'Booking advance acknowledgement','Guest: '+r.guest,...r.rooms.map(x=>'Room '+x.room+' · '+x.arrival+' to '+x.departure),'Total: '+m(Math.round(r.total*100)),'Confirmed advance: '+m(Math.round(r.advance*100)),'Balance: '+m(Math.round(r.balance*100)),...(r.pending?['Pending verification: '+m(Math.round(r.pending*100))]:[]),'Not a tax invoice.'].join('\n'));});
 actionHotel('h-group-arrival','checkin',({id,groupId})=>{
  permission('guest_entry');
  const scope=A.scope(),s=requiredStay(id);
  if(loadedScope!==scope.key||!groupId||s.groupId!==groupId||!H.groups.some(g=>g.id===groupId))
   throw Error(T('ग्रुप बदल गया है। बुकिंग फिर खोलें।','Group changed. Reopen the reservation.'));
  const blocker=groupArrivalBlocker(s);
  if(blocker)throw Error(blocker);
  return A.actions['h-start']({bookingId:id});
 });
let groupArrivalReview=null;
function groupIdentityKey(guestId,side){return 'group_'+guestId+'_'+side;}
function groupIdentityFields(g){
 const sides=[['front',T('ID सामने','ID front')],['back',T('ID पीछे','ID back')]];
 return '<section class="h-form-section"><h3>'+e(g.name)+'</h3><div class="form-grid">'+sides.map(([side,label])=>{
  const saved=g[side+'Id'];
  return field(label,groupIdentityKey(g.id,side),'',{type:'file',accept:'image/jpeg,image/png,application/pdf',required:!saved,
   hint:saved?T('सुरक्षित प्रति उपलब्ध है। बदलने के लिए नई फ़ाइल चुनें।','A saved copy is available. Select a new file to replace it.'):undefined});
 }).join('')+'</div></section>';
}
actionHotel('h-group-arrival-review','checkin',({groupId})=>{
 const scope=A.scope(),rooms=groupArrivalRooms(groupId);
 if(loadedScope!==scope.key||!canReviewGroupArrival(rooms))
  throw Error(T('ग्रुप की स्थिति बदल गई है। बुकिंग फिर खोलें।','Group availability changed. Reopen the reservation.'));
 const guests=[...new Set(rooms.map(s=>s.guestId))].map(guest);
 if(guests.some(g=>!String(g.city||g.address||'').trim()))
  throw Error(T('पहले मेहमान के रिकॉर्ड में स्थायी पता भरें।','Save the permanent address in each guest profile first.'));
 const review={scope,groupId,versions:new Map(rooms.map(s=>[s.id,s.version])),files:new Map()};
 const title=T('ग्रुप चेक-इन की पुष्टि','Review group check-in');
 const summary=A.note(T('नीचे दिए सभी कमरे एक साथ चेक-इन होंगे। पहले से दर्ज advance उन्हीं कमरों के खाते में रहेगा।','Confirm the rooms below together. Existing advances stay on their original folios.'));
 const roomFields=rooms.map(s=>'<section class="h-form-section"><h3>'+e(T('कमरा ','Room ')+roomLabel(s.roomId))+' · '+e(stayGuestName(s))+'</h3><div class="form-grid">'+
  field(T('वयस्क महिलाएँ','Adult women'),'female_'+s.id,'',{type:'number',min:0,max:s.adults,step:1,required:true})+
  '<p class="small muted">'+e(T(s.adults+' वयस्क, '+s.children+' बच्चे',s.adults+' adults, '+s.children+' children'))+'</p></div></section>').join('');
 const travel='<div class="form-grid">'+
  field(T('कहाँ से आए','Arrived from'),'arrived_from','',{maxlength:120,required:true})+
  field(T('अगला गंतव्य','Next destination'),'next_destination','',{maxlength:120,required:true})+
  field(T('यात्रा का साधन','Mode of travel'),'transport','Other',{type:'select',options:['Car','Bike','Bus','Train','Other'],change:'h-group-transport'})+
  '<div data-group-vehicle hidden>'+field(T('वाहन नंबर','Vehicle number'),'vehicle_number','',{maxlength:24})+'</div></div>';
 const consent=field(T('मैंने दोनों ID प्रतियाँ, masking और मेहमान की अनुमति जाँच ली है।','I checked both ID copies, masking and guest consent.'),'masked_confirmed',false,{type:'checkbox',required:true});
 const submit=e(T('सभी कमरे चेक-इन करें','Confirm room check-ins'));
 A.modal({title,wide:true,body:'<form data-form="h-group-arrival-confirm"><div class="stack">'+summary+roomFields+travel+
  guests.map(groupIdentityFields).join('')+consent+'</div><div class="form-actions"><button class="btn primary" type="submit">'+submit+'</button></div></form>',
  onClose(){if(groupArrivalReview===review)groupArrivalReview=null;}});
 groupArrivalReview=review;
});
actionHotel('h-group-transport','checkin',(_,el)=>{
 const wrapper=el.form.querySelector('[data-group-vehicle]'),input=el.form.elements.vehicle_number;
 wrapper.hidden=!hasVehicle(el.value);
 input.required=!wrapper.hidden&&source.named_checkin_receipts!==true;
 if(wrapper.hidden)input.value='';
});
async function groupIdentityCopy(review,file,guestId,side){
 const key=groupIdentityKey(guestId,side);
 let item=review.files.get(key);
 if(item?.file!==file){
  if(!root.BiteGuestDocuments?.prepare)throw Error(T('ID तैयार करने की सुविधा उपलब्ध नहीं है।','ID preparation is unavailable.'));
  const prepared=await root.BiteGuestDocuments.prepare(file);
  A.assertCurrent(review.scope);
  const blob=prepared instanceof Blob?prepared:prepared?.blob||prepared?.file;
  if(!(blob instanceof Blob))throw Error(T('सही ID फ़ाइल चुनें।','Select a valid ID file.'));
  item={file,blob,mime_type:blob.type,byte_size:blob.size,documentId:root.crypto.randomUUID()};
  review.files.set(key,item);
 }
 return uploadIdentityCopy(item,guestId);
}
formHotel('h-group-arrival-confirm','checkin',async(v,form,scope)=>{
 const review=groupArrivalReview;
 const rooms=review?groupArrivalRooms(review.groupId):[];
 if(!review||review.scope.key!==scope.key||!canReviewGroupArrival(rooms)||rooms.length!==review.versions.size||
  rooms.some(s=>review.versions.get(s.id)!==s.version))
  throw Error(T('ग्रुप की जानकारी बदल गई है। फिर से खोलें।','The group changed. Open it again.'));
 if(!['on','yes',true].includes(v.masked_confirmed))throw Error(T('पहले ID और अनुमति की पुष्टि करें।','Confirm the ID copies and consent first.'));
 const travel={arrived_from:String(v.arrived_from||'').trim(),next_destination:String(v.next_destination||'').trim(),
  transport:v.transport,vehicle_number:hasVehicle(v.transport)?String(v.vehicle_number||'').trim():''};
 if(!travel.arrived_from||!travel.next_destination||!['Car','Bike','Bus','Train','Other'].includes(travel.transport)||
  (source.named_checkin_receipts!==true&&hasVehicle(travel.transport)&&travel.vehicle_number.length<4))
  throw Error(T('यात्रा की जानकारी और वाहन नंबर जाँचें।','Review the travel details and vehicle number.'));
 const counts=new Map(rooms.map(s=>[s.id,String(v['female_'+s.id]??'').trim()]));
 if(rooms.some(s=>!/^[0-9]+$/.test(counts.get(s.id))||Number(counts.get(s.id))>s.adults))
  throw Error(T('हर कमरे में वयस्क महिलाओं की संख्या जाँचें।','Check the number of adult women in each room.'));
 const people=[...new Set(rooms.map(s=>s.guestId))].map(id=>{
  const g=guest(id),pair=['front','back'].map(side=>({side,saved:g[side+'Id'],file:form?.elements?.[groupIdentityKey(id,side)]?.files?.[0]}));
  if(pair.some(x=>!x.saved&&!x.file)||(pair[0].file&&pair[0].file===pair[1].file)||(!pair.some(x=>x.file)&&pair[0].saved===pair[1].saved))
   throw Error(T('हर मेहमान की अलग सामने और पीछे की ID चाहिए।','Every guest needs distinct front and back ID copies.'));
  return {id,pair};
 });
 const result=await mutation('group-arrival:'+review.groupId,async()=>{
  const ids=new Map();
  for(const person of people){
   const pair=[];
   for(const side of person.pair)pair.push(side.file?await groupIdentityCopy(review,side.file,person.id,side.side):side.saved);
   if(pair[0]===pair[1])throw Error(T('ID की दोनों ओर अलग फ़ाइल चुनें।','Choose distinct files for the two ID sides.'));
   ids.set(person.id,pair);
  }
  A.assertCurrent(scope);
  const payload=Object.fromEntries(rooms.map(s=>{
   const [id_front,id_back]=ids.get(s.guestId);
   return [s.id,{version:s.version,registration:{...travel,female:Number(counts.get(s.id)),id_front,id_back}}];
  }));
  return A.idempotent('hotel:group-arrival:'+review.groupId,payload,async p_request=>{
   const response=await A.rpc('bite_owner_pro_group_arrival',{p_property:scope.propertyId,p_group:review.groupId,p_rooms:payload,p_request});
   const confirmed=Array.isArray(response?.stays)?new Set(response.stays.map(s=>s?.id)):new Set();
   if(response?.confirmed!==true||response.group_id!==review.groupId||response.stays?.length!==rooms.length||rooms.some(s=>!confirmed.has(s.id)))
    throw Error(T('सभी कमरों की पुष्टि नहीं मिली। स्थिति दोबारा जाँचें।','Full confirmation was not received. Check the group status.'));
   return response;
  });
 },T('ग्रुप के सभी बाकी कमरों का चेक-इन हुआ।','All remaining group rooms were checked in.'));
 if(result)await A.go('hotel-group',{id:review.groupId});
 return result;
});
 function welcomeReview(id){
  const {property}=professionalReservationSource(id),h=root.BiteHospitality;
  if(!h?.bookingWelcome||!h.bookingMapsUrl||!h.readSavedBookingMap||!h.saveBookingMap)
   throw Error(T('Welcome संदेश फिर खोलें।','Reopen the welcome message.'));
  return {h,property,draft:h.bookingWelcome(source,property,id)};
 }
 actionHotel('h-booking-welcome','reservations',({id})=>{
  const {h,property,draft}=welcomeReview(id),scope=A.scope();
  const saved=h.readSavedBookingMap(scope.userId,property.id),location=saved||draft.map;
  const title=T('स्वागत संदेश','Welcome message');
  const preview=location?h.bookingWelcomeText(draft,location):draft.base;
  const recipient=draft.phone?'+'+draft.phone:T('नंबर उपलब्ध नहीं · संदेश कॉपी करें','Number unavailable · copy the message');
  const controls=b(T('Maps में खोलें','Open in Maps'),'h-booking-welcome-map',{},'secondary','link')+
   (saved?b(T('याद किया link हटाएँ','Forget saved link'),'h-booking-welcome-forget',{id},'ghost'):'');
  const form=field(T('होटल की जाँची हुई Google Maps लिंक','Verified hotel Google Maps link'),'location',location,
   {type:'url',maxlength:2048,required:true,input:'h-booking-welcome-location'})+
   '<div class="actions">'+controls+'</div>'+
   A.note(saved?T('यह link इस डिवाइस पर याद है। भेजने से पहले pin फिर जाँचें।','This device remembers the link. Check the pin before sharing.'):
    T('Maps में सही होटल pin खोलकर जाँच लें।','Open Maps and check the exact hotel pin.'))+
   field(T('इस डिवाइस पर होटल का link याद रखें','Remember the hotel link on this device'),'remember_map',false,{type:'checkbox'})+
   field(T('संदेश कैसा दिखेगा','Message preview'),'welcome_preview',preview,{type:'textarea',rows:9,readonly:true})+
   '<p class="small">'+e(T('मेहमान का WhatsApp नंबर: ','Guest WhatsApp number: ')+recipient)+'</p>'+
   field(T('मैंने लोकेशन और मेहमान से संपर्क की अनुमति जाँच ली है।','I have checked the location and have permission to contact this guest.'),'consent',false,{type:'checkbox',required:true})+
   field(T('क्या करें','Action'),'shareAction','copy',{type:'select',options:[{value:'copy',label:T('संदेश कॉपी करें','Copy reviewed message')},
    ...(draft.phone?[{value:'whatsapp',label:T('WhatsApp खोलें','Open WhatsApp')}]:[])]});
  modalForm(title,'h-booking-welcome-send',form,{id},T('आगे बढ़ें','Continue'),true);
 });
 actionHotel('h-booking-welcome-location','reservations',(_,el)=>{
  const form=el?.closest('form');
  if(!form)return;
  const {h,draft}=welcomeReview(form.elements.id.value);
  form.elements.consent.checked=false;
  try{form.elements.welcome_preview.value=h.bookingWelcomeText(draft,el.value);}
  catch{form.elements.welcome_preview.value=draft.base;}
 });
 actionHotel('h-booking-welcome-map','reservations',(_,el)=>{
  const form=el?.closest('form');
  if(!form)return;
  const {h}=welcomeReview(form.elements.id.value);
  return root.open(h.bookingMapsUrl(form.elements.location.value),'_blank','noopener,noreferrer');
 });
 actionHotel('h-booking-welcome-forget','reservations',({id})=>{
  const {h,property}=welcomeReview(id);
  h.saveBookingMap(A.scope().userId,property.id,'');
  return A.actions['h-booking-welcome']({id});
 });
 formHotel('h-booking-welcome-send','reservations',v=>{
  const {h,property,draft}=welcomeReview(v.id);
  if(!['yes','on'].includes(v.consent))throw Error(T('लोकेशन और संपर्क की अनुमति जाँचें।','Verify the location and guest contact permission.'));
  if(!['copy','whatsapp'].includes(v.shareAction)||(v.shareAction==='whatsapp'&&!draft.phone))
   throw Error(T('मेहमान का WhatsApp नंबर उपलब्ध नहीं है।','Guest WhatsApp number unavailable.'));
  const message=h.bookingWelcomeText(draft,v.location);
  if(['yes','on'].includes(v.remember_map)){
   try{h.saveBookingMap(A.scope().userId,property.id,v.location);}
   catch{throw Error(T('इस browser में link याद नहीं रखा जा सका। विकल्प हटाकर आगे बढ़ें।','This browser could not remember the link. Clear the option to continue.'));}
  }
  if(v.shareAction==='copy')return A.copy(message);
  return root.open('https://wa.me/'+draft.phone+'?text='+encodeURIComponent(message),'_blank','noopener,noreferrer');
 });

function bookingText(s){return [A.s.property.name,'Booking '+s.id,stayGuestName(s),'Room '+roomLabel(s.roomId),s.arrival+' '+s.arrivalTime+' → '+s.departure+' '+s.departureTime,'Agreed rent '+m(s.rate),'Status '+stateLabel(s.status)].join('\n');}
async function amendment(v,move=false){const s=requiredStay(v.id);let rate=amountInput(v.rate);if(move)rate=v.rateChoice==='keep'?rupees(s.rate):v.rateChoice==='new'?rupees(room(v.roomId).rate):rate;const spec={mode:'amend',stay_id:s.id,move,arrival:move?s.arrival:v.arrival,departure:move?s.departure:v.departure,arrival_time:move?s.arrivalTime:v.arrivalTime,departure_time:move?s.departureTime:v.departureTime,rooms:[{room_id:move?v.roomId:s.roomId,nightly_rate:rate,adults:s.adults,children:s.children}]};
 if(!move&&spec.arrival===s.arrival&&spec.departure===s.departure&&spec.arrival_time===s.arrivalTime
  &&spec.departure_time===s.departureTime&&rate===rupees(s.rate)){
  throw Error(T('तारीख, समय या किराये में बदलाव करें।','Change a date, time or room rate first.'));
 }
 const quote=await reviewQuote(spec);return confirmHotel({title:move?'कमरा बदलने की पुष्टि':'ठहराव और किराया बदलें',body:`<div class="h-compare"><div><h4>अभी</h4><p>कमरा ${e(roomLabel(s.roomId))}<br>${A.date(s.arrival)} → ${A.date(s.departure)}<br>${m(s.rate)} agreed rent</p></div><div><h4>बदलाव के बाद</h4><p>कमरा ${e(roomLabel(spec.rooms[0].room_id))}<br>${A.date(spec.arrival)} → ${A.date(spec.departure)}<br>${m(Math.round(rate*100))} agreed rent<br>${m(moneyCents(quote.total))} room total</p></div></div><p>कारण: ${e(v.reason)}</p>${A.note('पहली entries बनी रहेंगी; correction अलग reversal और replacement entry से दर्ज होगा। Receipt अपने आप refund नहीं होगी।')}`,label:'बदलाव सहेजें',onConfirm:()=>mutation(move?'move':'amend',()=>proCommand(move?'room_move':'stay_amend',{id:s.id,expected_version:s.version,quote:spec,quote_hash:quote.hash,reason:v.reason}),'ठहराव का बदलाव दर्ज हुआ।').then(r=>{if(r)A.go('hotel-stay',{id:s.id});return r;})});}
formHotel('h-amend-review','stay_manage',v=>amendment(v));
formHotel('h-move-review','stay_manage',v=>amendment(v,true));
actionHotel('h-cancel','stay_manage',({id,status})=>{const s=requiredStay(id),finance=canHotelFinance();if(finance)assertAmounts(s);const heldMoney=finance?paid(s)+held(s):0;modalForm(s.status==='inhouse'?'गलती से हुआ चेक-इन रद्द करें':status==='noshow'?'No-show दर्ज करें':'बुकिंग रद्द करें','h-cancel-save',A.note(s.status==='inhouse'?'केवल आज का बिना payment / service activity वाला mistaken check-in रद्द हो सकता है। शुरू हो चुके stay का early checkout करें।':'मूल booking और सभी records रहेंगे। Server दोबारा जाँचकर ही cancellation स्वीकार करेगा।','warning')+field('कारण','reason','',{required:true,type:'textarea',rows:3})+(s.status==='reserved'&&finance?`<div class="form-grid">${field('कुल advance / security से रखना ₹','retain',0,{type:'number',min:0,max:rupees(heldMoney),step:'0.01'})}${field('Security वापसी का तरीका','method','cash',{type:'select',options:methodOptions()})}${field('वापसी reference','reference','')}</div><label class="check-row"><input type="checkbox" name="refundRecorded" value="yes" ${heldMoney?'required':''}><span>दिखाई जाने वाली वापसी वास्तव में की गई है। पुराने किराए की receipt उसी मूल तरीके से refund दर्ज होगी।</span></label>`:!finance?A.note('यह request केवल बिना payment / security वाली booking के लिए स्वीकार होगी। रकम का निपटारा चाहिए तो अधिकृत manager को खोलने दें।'):''),{id,status:status||'cancelled'},'अंतिम जाँच');});
formHotel('h-cancel-save','stay_manage',v=>{const s=requiredStay(v.id),finance=canHotelFinance(),retain=finance?amountInput(v.retain):0,available=finance?paid(s)+held(s):null;if(finance){assertAmounts(s);if(retain*100>available)throw Error('रखी राशि उपलब्ध advance/security से अधिक है।');}return confirmHotel({title:'Cancellation की पुष्टि',body:`<div class="h-review-block">${reviewRow('मेहमान',e(stayGuestName(s)))}${reviewRow('कारण',e(v.reason))}${finance?reviewRow('Agreed cancellation fee',m(Math.round(retain*100)))+reviewRow('वापस की राशि',m(available-Math.round(retain*100))):''}</div>`,danger:true,label:'Cancellation दर्ज करें',onConfirm:()=>mutation('cancel',()=>proCommand('cancel',{id:s.id,expected_version:s.version,status:v.status,reason:v.reason,retain,method:serverMethod(v.method||'cash'),reference:v.reference||'',refund_recorded:finance&&v.refundRecorded==='yes'}),'Cancellation और settlement दर्ज हुए।')});});
formHotel('h-extra-save','room_charge',v=>{const s=requiredStay(v.id);return mutation('extra',()=>proCommand('charge_add',{id:s.id,folio_id:s.folioId,description:v.label,amount:amountInput(v.amount,{zero:false}),payer_id:v.payer==='main'?undefined:v.payer,reason:v.reason}),'Charge canonical guest folio में दर्ज हुआ।');});
actionHotel('h-charge-edit','discount',({id,tx})=>{const s=requiredStay(id),entry=rawEntry(tx);if(!entry||entry.folio_id!==s.folioId)throw Error('Charge unavailable');modalForm('Charge की राशि सुधारें','h-charge-edit-save',A.note('मूल entry रहेगी। Correction में reversal और नया charge बनेगा।')+field('नई कुल राशि ₹ · tax सहित','amount',Number(entry.amount)+Number(entry.tax_amount),{type:'number',min:'0.01',step:'0.01',required:true})+field('बदलाव का कारण','reason','',{required:true}),{id,tx},'अंतिम जाँच');});
async function chargeCorrection(v,voided){const s=requiredStay(v.id),entry=rawEntry(v.tx);if(!entry||entry.folio_id!==s.folioId)throw Error('Current charge unavailable');const old=moneyCents(entry.amount)+moneyCents(entry.tax_amount),next=voided?0:amountInput(v.amount,{zero:false});return confirmHotel({title:voided?'Charge void करें?':'Charge correction की पुष्टि',body:`<div class="h-review-block">${reviewRow('विवरण',e(entry.description))}${reviewRow('पहले',m(old))}${reviewRow('बाद में',m(Math.round(next*100)))}${reviewRow('कारण',e(v.reason))}</div>`,danger:voided,label:voided?'Void दर्ज करें':'Correction सहेजें',onConfirm:()=>mutation('charge-correct',()=>proCommand(voided?'charge_void':'charge_edit',{folio_id:s.folioId,entry_id:entry.id,expected_amount:old/100,amount:next,reason:v.reason}),'Charge correction दर्ज हुआ।')});}
formHotel('h-charge-edit-save','discount',v=>chargeCorrection(v,false));
formHotel('h-charge-void-save','discount',v=>chargeCorrection(v,true));
actionHotel('h-payment','payment_entry',({id,payer='all'})=>{const s=requiredStay(id);assertAmounts(s);const available=receiptAvailable(s,payer);if(!available)return A.unavailable('अभी नई receipt की राशि बाकी नहीं','Pending receipt verify करें या सही folio खोलें।');modalForm(s.status==='checkedout'?'Guest Khata की receipt':s.status==='reserved'?'बुकिंग का advance दर्ज करें':'मिला हुआ भुगतान दर्ज करें','h-payment-save',`<div class="h-total-hero"><small>${s.status==='reserved'?'तय booking quote में advance लेना बाकी':'बिल में बाकी'}</small><strong>${m(available)}</strong></div><div class="form-grid">${field('रकम ₹','amount',rupees(available),{type:'number',min:'0.01',step:'0.01',max:rupees(available),required:true})}${field('तरीका','method','cash',{type:'select',options:methodOptions()})}${field('Payer / Folio','payer',payer==='all'?'main':payer,{type:'select',options:s.payers.map(p=>({value:p.id,label:p.name}))})}${field('Receipt reference','reference','')}${paymentVerificationFields('select')}</div>${A.note('केवल मिल चुकी रकम दर्ज करें। Online receipt verification के बिना Pending रहेगी।')}`,{id},'जाँचकर दर्ज करें');});
formHotel('h-payment-save','payment_entry',v=>{const s=requiredStay(v.id),amount=amountInput(v.amount,{zero:false}),verification=verifyValues(v,s.status==='checkedout');if(Math.round(amount*100)>receiptAvailable(s,v.payer==='main'?'all':v.payer||'all'))throw Error('Receipt बिल में बाकी राशि से अधिक है।');return confirmHotel({title:'मिले हुए भुगतान की पुष्टि',body:`<div class="h-review-block">${reviewRow('मेहमान',e(stayGuestName(s)))}${reviewRow('रकम',m(Math.round(amount*100)))}${reviewRow('तरीका',e(methodLabel(v.method)))}${reviewRow('स्थिति',v.method==='cash'||verification.verified?'Confirmed receipt':'Pending · verification बाकी')}</div>`,label:'Receipt दर्ज करें',onConfirm:()=>mutation('payment',()=>proCommand('payment',{folio_id:s.folioId,amount,payer_id:v.payer==='main'?undefined:v.payer,description:s.status==='checkedout'?'Guest credit recovery receipt':'Guest receipt',...verification}),'Receipt सुरक्षित रूप से दर्ज हुई।')});});
function showReceipt(s,p){if(!p)throw Error('Receipt unavailable');A.modal({title:T('रसीद · ','Receipt · ')+p.id,body:`<div class="h-total-hero"><small>${e(stayGuestName(s))} · कमरा ${e(roomLabel(s.roomId))}</small><strong>${m(p.amountPaise)}</strong></div><div class="h-review-block">${reviewRow('स्थिति',A.badge(p.status==='pending'?'Verification बाकी':p.status==='void'?'Void':'Confirmed',p.status==='confirmed'?'green':'orange'))}${reviewRow('तरीका',e(methodLabel(p.method)))}${reviewRow('तारीख',A.date(p.day))}${reviewRow('Reference',e(p.reference||'—'))}${reviewRow('Payer',e(s.payers.find(x=>x.id===p.payerId)?.name||'मुख्य'))}${p.refundedPaise?reviewRow('इस receipt से लौटाया',m(p.refundedPaise)):''}${reviewRow('बिल में बाकी',m(due(s)))}</div>${p.status==='pending'?A.note('यह रकम अभी settled balance में नहीं घटाई गई है। अधिकृत व्यक्ति actual receipt जाँचे।','warning'):''}`,footer:b('रसीद डाउनलोड','h-receipt-download',{id:s.id,payment:p.id},'primary')+(p.status==='pending'?b('Verify / Void','h-pending-receipt',{id:s.id,entry:p.id},'secondary'):p.method!=='deposit'&&receiptBalance(p)>0?b('Refund review','h-refund',{id:s.id,payment:p.id},'secondary'):'')});}
actionHotel('h-receipt-download','folios',({id,payment})=>{const s=requiredStay(id),p=s.payments.find(x=>x.id===payment);if(!p)throw Error('Receipt unavailable');A.download('bite-receipt-'+p.id+'.txt',[A.s.property.name,'Receipt '+p.id,stayGuestName(s),'Stay '+s.id,'Amount '+m(p.amountPaise),'Method '+methodLabel(p.method),'Status '+p.status,'Business day '+p.day,'Reference '+(p.reference||'—')].join('\n'),'text/plain;charset=utf-8');});
actionHotel('h-pending-receipt','payment_verify',({id,entry})=>{const s=requiredStay(id),p=rawEntry(entry);if(!p||p.folio_id!==s.folioId||p.status!=='pending')throw Error('Pending receipt unavailable');modalForm('Online receipt जाँचें','h-pending-save',`<div class="h-review-block">${reviewRow('रकम',m(moneyCents(p.amount)))}${reviewRow('तरीका',e(p.method))}</div><div class="form-grid">${field('कार्रवाई','resolution','confirm',{type:'select',options:[{value:'confirm',label:'मिलान हुआ · Confirm'},{value:'void',label:'रकम नहीं मिली · Void'}]})}${field('Actual bank / UPI reference','reference',p.reference||'')}${field('खाते का छोटा नाम','accountNote',p.account_note||'')}${field('कारण / मिलान का नोट','reason','',{required:true})}</div>`,{id,entry},'जाँच सहेजें');});
formHotel('h-pending-save','payment_verify',v=>{const s=requiredStay(v.id);if(v.resolution==='confirm'&&!v.reference.trim())throw Error('Actual receipt reference ज़रूरी है।');return mutation('receipt-resolution',()=>A.command(v.resolution==='void'?'payment_void':'payment_confirm',{id:v.entry,folio_id:s.folioId,description:v.reason,reference:v.reference,account_note:v.accountNote}),'Receipt की स्थिति दर्ज हुई।');});
actionHotel('h-pending-list','folios',({id})=>{const s=requiredStay(id),rows=source.entries.filter(x=>x.folio_id===s.folioId&&x.status==='pending');A.modal({title:'Pending receipts / security',body:rows.length?rows.map(x=>`<div class="record"><div class="record-main"><strong>${e(x.description)}</strong><small>${m(moneyCents(x.amount))} · ${e(x.method)}</small></div>${A.can('perm:payment_verify')?b('जाँचें','h-pending-receipt',{id,entry:x.id},'secondary'):A.badge(T('अधिकृत जाँच बाकी','Authorized review required'),'orange')}</div>`).join(''):A.empty('कोई pending receipt नहीं','वर्तमान folio की सभी receipts का status दर्ज है।')});});
actionHotel('h-refund','refund',({id,payment})=>{const s=requiredStay(id),p=s.payments.find(x=>x.id===payment);if(!p||p.status!=='confirmed'||p.method==='deposit')throw Error('Refund के लिए original confirmed receipt चाहिए।');const cap=Math.min(receiptBalance(p),Math.max(0,-(s.totals?.balance||0)));modalForm('रकम लौटाने की जाँच','h-refund-review',A.note('सिर्फ़ folio में मौजूद overpayment / credit वापस दर्ज कर सकते हैं। यह payment provider से पैसा नहीं भेजता।')+`<div class="h-review-block">${reviewRow('मूल receipt',e(p.id))}${reviewRow('उपलब्ध guest credit',m(cap))}</div>${field('वास्तव में लौटाई राशि ₹','amount',rupees(cap),{type:'number',min:'0.01',max:rupees(cap),step:'0.01',required:true})}${field('कारण','reason','',{required:true})}${field('Refund reference','reference','',{required:p.method!=='cash'})}<label class="check-row"><input type="checkbox" name="returned" value="yes" required><span>मूल ${e(methodLabel(p.method))} तरीके से रकम लौटाई जा चुकी है।</span></label>`,{id,payment},'वापसी की पुष्टि');});
formHotel('h-refund-review','refund',v=>{if(v.returned!=='yes')throw Error('वास्तविक वापसी की पुष्टि करें।');const s=requiredStay(v.id),amount=amountInput(v.amount,{zero:false});return confirmHotel({title:'वास्तविक refund दर्ज करें?',body:`<p>${m(Math.round(amount*100))}</p><p>${e(v.reason)}</p>`,danger:true,label:'वापसी दर्ज करें',onConfirm:()=>mutation('refund',()=>proCommand('refund',{folio_id:s.folioId,receipt_id:v.payment,amount,reason:v.reason,reference:v.reference}),'वापसी canonical folio में दर्ज हुई।')});});
actionHotel('h-deposit','payment_entry',({id})=>{const s=requiredStay(id);assertAmounts(s);modalForm('Security जमा और वापसी','h-deposit-save',`<div class="h-total-hero"><small>अलग रखा security</small><strong>${m(held(s))}</strong></div><div class="form-grid">${field('कार्रवाई','operation','in',{type:'select',options:[{value:'in',label:'नया जमा मिला'},{value:'apply',label:'सहमति से bill में लगाएँ'},{value:'return',label:'मेहमान को लौटाया'}]})}${field('रकम ₹','amount','',{type:'number',min:'0.01',step:'0.01',required:true})}${field('तरीका','method','cash',{type:'select',options:methodOptions()})}${field('Reference','reference','')}${field('कारण / सहमति','reason','',{required:true})}${paymentVerificationFields('select')}</div>${A.note('Security liability अलग है। Bill में लगाने पर नई cash receipt या sale नहीं बनती।')}`,{id},'जाँचकर सहेजें');});
formHotel('h-deposit-save','payment_entry',v=>{const s=requiredStay(v.id),amount=amountInput(v.amount,{zero:false});if(v.operation!=='in'&&amount*100>held(s))throw Error('उपलब्ध security से अधिक नहीं लौटा सकते।');if(v.operation==='apply'&&amount*100>due(s))throw Error('Bill की बाकी राशि से अधिक नहीं लगा सकते।');const verification=verifyValues(v);return confirmHotel({title:'Security की पुष्टि',body:`<div class="h-review-block">${reviewRow('कार्रवाई',{in:'जमा मिला',apply:'बिल में लगाना',return:'वास्तविक वापसी'}[v.operation])}${reviewRow('रकम',m(Math.round(amount*100)))}${reviewRow('कारण / सहमति',e(v.reason))}</div>`,label:'सहेजें',onConfirm:()=>mutation('deposit',()=>proCommand('deposit',{folio_id:s.folioId,operation:v.operation,amount,reason:v.reason,...verification}),'Security का बदलाव दर्ज हुआ।')});});
formHotel('h-split-save','checkout',v=>{const s=requiredStay(v.id),selected=[...new Set(list(v.charges))];if(!selected.length)throw Error('कम से कम एक charge चुनें।');const entries=selected.map(rawEntry);if(entries.some(x=>!x||x.folio_id!==s.folioId))throw Error('Charge selection unavailable');const amount=entries.reduce((n,x)=>n+moneyCents(x.amount)+moneyCents(x.tax_amount),0);const allocated=v.allocatePayment?Math.min(amount,Math.round(paid(s)*amount/Math.max(1,total(s)))):0;return confirmHotel({title:'अलग payer का folio जाँचें',body:`<div class="h-review-block">${reviewRow('Payer',e(v.name))}${reviewRow('चुनी charges',m(amount))}${reviewRow('पुरानी receipt से allocation',m(allocated))}${reviewRow('Payer में बाकी',m(amount-allocated))}</div>${A.note('यह charges / receipts का allocation है। मूल bill, sale और collection दोबारा नहीं बनते।')}`,label:'Payer बनाएँ',onConfirm:()=>mutation('split',()=>proCommand('payer_split',{folio_id:s.folioId,name:v.name,entry_ids:selected,payment_amount:allocated/100}),'Payer allocation दर्ज हुआ।').then(r=>{if(r)H.folioPayer=r.id;return r;})});});
formHotel('h-checkout','checkout',v=>{const {c,ss,balance,applied,payable,returns}=checkoutData();if(!ss.length)throw Error('कम से कम एक चालू ठहराव चुनें।');ss.forEach(assertAmounts);if(ss.some(checkoutPending))throw Error(T('Checkout से पहले pending receipt जाँचें।','Verify or void pending receipts before checkout.'));if(ss.some(s=>s.totals.balance<0))throw Error(T('मेहमान के credit का अधिकृत निपटारा करें।','Settle guest credit through the authorized workflow.'));const cash=amountInput(v.cash),upi=amountInput(v.upi),card=amountInput(v.card),received=Math.round((cash+upi+card)*100),allowCredit=v.allowCredit==='yes';if(received>payable)throw Error('मिली रकम बाकी राशि से अधिक है।');if(received<payable&&!allowCredit)throw Error('पूरी रकम दर्ज करें या बाकी को Guest Khata में रखने की अनुमति दें।');if(returns>0&&v.depositReturned!=='yes')throw Error('Security वास्तव में लौटाने की पुष्टि करें।');const verification=verifyValues({...v,method:upi+card>0?'upi':'cash'},upi+card>0),quotes=Object.fromEntries(ss.filter(s=>source.checkout_quotes?.[s.id]).map(s=>[s.id,source.checkout_quotes[s.id].quote_hash]));const policy=ss.map(s=>({s,q:source.checkout_quotes?.[s.id]})).filter(x=>x.q&&(Number(x.q.early_credit)>0||Number(x.q.late_fee)>0));if(ss.some(s=>source.checkout_quotes?.[s.id]?.requires_review))throw Error(T('चेकआउट की नीति पहले जाँचें।','Review checkout policy first.'));if(policy.length)throw Error('पहले Folio में early / late checkout policy का review लागू करें; फिर अंतिम राशि फिर से देखें।');Object.assign(c,{cash,upi,card,accountNote:v.accountNote,reference:v.reference,returnMethod:v.returnMethod,allowCredit,dueDate:v.dueDate,creditReason:v.creditReason});const payload={stay_ids:ss.map(s=>s.id),expected_balance:balance/100,cash,upi,card,...verification,apply_deposit:c.applyDeposit,deposit_returned:v.depositReturned==='yes',return_method:serverMethod(v.returnMethod||'cash'),return_reference:v.reference||'',allow_credit:allowCredit,due_date:v.dueDate,credit_reason:v.creditReason||'',policy_quotes:quotes};return confirmHotel({title:'चेकआउट की अंतिम जाँच',body:`<div class="h-review-block">${reviewRow('कमरे',ss.map(s=>e(roomLabel(s.roomId))).join(', '))}${reviewRow('बिल में बाकी',m(balance))}${reviewRow('Security से लगाया',m(applied))}${reviewRow('Cash',m(Math.round(cash*100)))}${reviewRow('UPI',m(Math.round(upi*100)))}${reviewRow('Card',m(Math.round(card*100)))}${reviewRow('Security लौटाई',m(returns))}${reviewRow('Guest Khata में',m(payable-received))}</div>${payable>received?A.note('बाकी उसी canonical guest folio में रहेगा। बाद की recovery receipt वहीं दर्ज होगी।','warning'):A.note('सभी चुने rooms का निपटारा एक transaction में होगा।','success')}`,label:'चेकआउट पूरा करें',onConfirm:()=>mutation('checkout',()=>proCommand('checkout',payload),'चेकआउट और bills दर्ज हुए।').then(async result=>{if(result){H.invoiceSelection=ss.map(s=>s.id);H.checkout=null;await A.go('hotel-invoice',{ids:H.invoiceSelection});}return result;})});});
actionHotel('h-policy-review','checkout',({id})=>{const s=requiredStay(id),quote=source.checkout_quotes?.[id];if(!quote?.quote_hash)return A.toast('कोई checkout policy adjustment नहीं है।');A.modal({title:'Early / late checkout policy',body:`<div class="h-review-block">${reviewRow('Unused-night credit',m(moneyCents(quote.early_credit)+moneyCents(quote.early_credit_tax)))}${reviewRow('Late checkout fee',m(moneyCents(quote.late_fee)+moneyCents(quote.late_tax)))}</div>${A.note('ये पहले से agreed property policy के server-calculated charges हैं। लागू करने के बाद checkout राशि फिर देखेंगे।')}`,footer:b('Policy लागू करें','h-policy-apply',{id,hash:quote.quote_hash},'primary')});});
actionHotel('h-policy-apply','checkout',({id,hash})=>{const s=requiredStay(id);return mutation('policy',()=>A.command('apply_checkout_policy',{folio_id:s.folioId,quote_hash:hash}),'Checkout policy लागू हुई।');});
function invoiceFromStays(ids,payer='all'){const ss=ids.map(stay).filter(Boolean);if(!ss.length)return null;const final=ss.every(s=>!!s.invoice?.number),lines=[];let bill=0,receipts=0;for(const s of ss){if(final&&payer==='all'){const snap=s.invoice,reversed=new Set((snap.entries||[]).filter(x=>x.kind==='reversal'&&x.status==='confirmed').map(x=>x.reversal_of));for(const x of (snap.entries||[]).filter(x=>['charge','discount'].includes(x.kind)&&x.status==='confirmed'&&!reversed.has(x.id))){lines.push({id:x.id,label:x.description,room:snap.room?.number||roomLabel(s.roomId),amountPaise:(moneyCents(x.amount)+moneyCents(x.tax_amount))*(x.kind==='discount'?-1:1),taxPaise:moneyCents(x.tax_amount),recognized:!!x.source_order_id});}bill+=moneyCents(snap.totals.charges);receipts+=moneyCents(snap.totals.paid);}else {for(const x of charges(s,payer))lines.push({...x,room:roomLabel(s.roomId),taxPaise:x.sourceTaxPaise||0});bill+=total(s,payer);receipts+=paid(s,payer);}}return {id:final?ss.map(s=>s.invoice.number).join(' / '):'Proforma · '+ss.map(s=>roomLabel(s.roomId)).join(', '),day:final?String(ss[0].invoice.issued_at).slice(0,10):day,stayIds:ss.map(s=>s.id),guestNames:[...new Set(ss.map(s=>final?(s.invoice.guest?.name||stayGuestName(s)):stayGuestName(s)))],rooms:ss.map(s=>final?(s.invoice.room?.number||roomLabel(s.roomId)):roomLabel(s.roomId)),lines,totalPaise:bill,paidPaise:receipts,duePaise:ss.reduce((n,s)=>n+due(s,payer),0),payer,final,arrival:ss.map(s=>s.arrival).sort()[0],departure:ss.map(s=>s.departure).sort().at(-1),securityHeld:ss.reduce((n,s)=>n+held(s),0),property:final?ss[0].invoice.property:A.s.property,taxProfile:final?ss[0].invoice.tax_profile:currentProperty().tax_profile,documentType:ss[0].invoice?.document_type||'stay',numbers:final?ss.map(s=>s.invoice.number):[]};}
function selectedInvoice(){const scope=A.scope();if(loadedScope!==scope.key||!A.current(scope)||!canHotelFinance())return null;const ids=list(A.p.ids||H.invoiceSelection||A.p.id&&[A.p.id]);if(ids.length){if(new Set(ids).size!==ids.length||ids.some(id=>!stay(id)))return null;return invoiceFromStays(ids,H.invoicePayer||'all');}const known=H.invoices.find(x=>x.id===A.p.invoiceId);return known||null;}
function invoiceHTML(inv){return `<article class="h-invoice"><div class="h-invoice-brand"><div><b>bite.</b><h3>${e(inv.property?.name||A.s.property.name)}</h3><p>${e(inv.property?.address||'')}${inv.property?.phone?'<br>'+e(inv.property.phone):''}</p>${inv.taxProfile?.gstin?`<p>GSTIN ${e(inv.taxProfile.gstin)}</p>`:''}</div><div style="text-align:right"><strong>${e(inv.id)}</strong><p>${A.date(inv.day)}</p>${A.badge(inv.final?(inv.documentType==='cancellation'?'Cancellation invoice':inv.payer==='all'?'जारी किया bill':'Payer statement'):'Proforma · अंतिम bill नहीं',inv.final?'green':'gray')}</div></div><div class="h-detail-cells">${cell('मेहमान',e(inv.guestNames.join(', ')))}${cell('कमरे',inv.rooms.map(e).join(', '))}${cell('Stay IDs',inv.stayIds.map(e).join(', '))}${cell('आगमन',A.date(inv.arrival))}${cell('प्रस्थान',A.date(inv.departure))}${cell('Folio',inv.payer==='all'?'पूरा हिसाब':e(stay(inv.stayIds[0])?.payers.find(x=>x.id===inv.payer)?.name||''))}</div><div class="h-ledger"><div class="h-ledger-header h-invoice-line"><div>विवरण</div><div>कमरा</div><div style="text-align:right">रकम</div></div>${inv.lines.map(x=>`<div class="h-ledger-row h-invoice-line"><div><strong>${e(x.label)}</strong><small>${e(x.id)}${x.recognized?' · POS linked':''}${x.taxPaise?' · Tax '+m(x.taxPaise):''}</small></div><div class="h-tx-kind">${e(x.room)}</div><div class="h-tx-amount">${m(x.amountPaise)}</div></div>`).join('')}</div><div class="h-summary">${sumRow('कुल bill',m(inv.totalPaise),'total')}${sumRow(inv.final?'Issue होते समय मिला':'मिल चुके',m(inv.paidPaise))}${sumRow('अभी लेना बाकी / Khata',m(inv.duePaise),'due')}${inv.securityHeld?sumRow('Security अलग',m(inv.securityHeld)):''}</div><p class="h-invoice-foot">${inv.final?'मूल जारी bill की entries और numbering सुरक्षित snapshot से ली गई हैं। बाद की Khata recovery से केवल वर्तमान बाकी बदलती है।':'यह चालू folio का Proforma है। अंतिम invoice checkout के server confirmation पर जारी होगा।'} ID फोटो और आंतरिक account notes इस document में शामिल नहीं हैं।${inv.numbers.length>1?'<br>यह संयुक्त summary है। प्रत्येक room का अपना ऊपर दिया हुआ invoice number कायम है।':''}</p></article>`;}
function renderInvoice(){const inv=selectedInvoice();if(!inv)return A.empty('Guest bill चुनें','किसी current या पुराने stay का folio खोलें।',nav('Guest bills','guest-bills'));const issued=inv.final&&inv.payer==='all';return `<div class="h-tools"><div><strong>${inv.final?'जारी किया guest bill':'Guest bill का Proforma'}</strong><p class="small muted">${inv.final?'सुरक्षित server snapshot':'वर्तमान canonical folio'}</p></div><div class="actions">${b('प्रिंट','h-invoice-print',{},'primary','print')}${b(issued?'PDF शेयर करें':'शेयर summary','h-invoice-share',{},'secondary','link')}${b(issued?'PDF डाउनलोड':'Statement डाउनलोड','h-invoice-download',{},'secondary','download')}</div></div>${issued?A.note('PDF में जारी करते समय का मूल बिल, कर और भुगतान रहेंगे। बाद की वसूली से बदली वर्तमान बाकी नीचे अलग दिखाई जाती है।'):''}${invoiceHTML(inv)}`;}
function invoiceText(inv){return [inv.property?.name||A.s.property.name,inv.id,inv.final?'Issued guest bill':'Proforma — not final invoice','Date '+inv.day,'Guest '+inv.guestNames.join(', '),'Rooms '+inv.rooms.join(', '),inv.arrival+' → '+inv.departure,'',...inv.lines.map(x=>x.label+' · '+x.room+' · '+m(x.amountPaise)),'','Total '+m(inv.totalPaise),'Paid at issue/current '+m(inv.paidPaise),'Current outstanding '+m(inv.duePaise),inv.taxProfile?.gstin?'GSTIN '+inv.taxProfile.gstin:''].join('\n');}
actionHotel('h-invoice','folios',async({ids,payer='all'})=>{H.invoiceSelection=list(ids);H.invoicePayer=payer;await A.go('hotel-invoice',{ids:H.invoiceSelection});});
actionHotel('h-invoice-open','folios',async({id})=>{const inv=H.invoices.find(x=>x.id===id);if(!inv)throw Error('Issued bill unavailable');H.invoiceSelection=inv.stayIds;H.invoicePayer='all';await A.go('hotel-invoice',{ids:inv.stayIds});});
function issuedInvoiceSnapshots(inv=selectedInvoice()){
 if(!canHotelFinance())throw Error('Folio access required.');
 if(!inv?.final||inv.payer!=='all')throw Error('पूरा जारी invoice चुनें। Proforma और payer statement अंतिम invoice नहीं हैं।');
 return inv.stayIds.map(id=>{const s=requiredStay(id),f=rawFolio(s.folioId),snapshot=f?.invoice_snapshot;if(f?.status!=='settled'||!snapshot?.number||String(snapshot.number).startsWith('DRAFT'))throw Error('जारी invoice की सुरक्षित प्रति उपलब्ध नहीं है। Bill फिर खोलें।');return {id,snapshot:structuredClone(snapshot)};});
}
function invoicePDFFile(row){if(!root.BiteHotelAccounts?.invoicePDF)throw Error('PDF बनाने की सुविधा लोड नहीं हुई। फिर खोलें।');return root.BiteHotelAccounts.invoicePDF(row.snapshot);}
function downloadIssuedInvoice(id){const scope=A.scope(),rows=issuedInvoiceSnapshots(),row=rows.find(x=>x.id===id);if(!row)throw Error('इस bill में यह invoice नहीं है।');const file=invoicePDFFile(row);A.assertCurrent(scope);privateFileDownload(file.name,file);A.toast('जारी invoice का PDF डाउनलोड शुरू हुआ।');}
function invoiceDownloadChooser(){const rows=issuedInvoiceSnapshots();if(rows.length===1)return downloadIssuedInvoice(rows[0].id);A.modal({title:'हर कमरे का मूल PDF',wide:true,body:A.note('हर कमरे का अपना जारी invoice number है। नीचे उसी मूल invoice का PDF डाउनलोड करें।')+rows.map(row=>`<article class="h-document-row"><div><strong>${e(row.snapshot.number)}</strong><p>कमरा ${e(row.snapshot.room?.number||'—')} · ${e(row.snapshot.guest?.name||row.snapshot.guest?.full_name||'')}</p></div>${b('PDF डाउनलोड','h-invoice-pdf',{id:row.id},'secondary','download')}</article>`).join(''),footer:b('PDF शेयर करें','h-invoice-share',{},'primary','link')});}
let invoiceShare=null,invoiceShareBusy=false;
function clearInvoiceShare(){invoiceShare=null;}
function issuedInvoiceMessage(rows){return rows.map(({snapshot:s})=>[s.property?.name||'', 'Invoice '+s.number,'Bill total '+m(moneyCents(s.totals?.charges)),'Received at issue '+m(moneyCents(s.totals?.paid)),'Due at issue '+m(moneyCents(s.totals?.balance))].join('\n')).join('\n\n');}
function openInvoiceShare(){const inv=selectedInvoice();if(!inv)throw Error('Bill unavailable');if(!inv.final||inv.payer!=='all')return A.modal({title:'Guest-facing bill summary',wide:true,body:A.note('यह वर्तमान folio / payer statement की summary है। अंतिम invoice checkout के बाद जारी होता है।')+invoiceHTML(inv),footer:b('Summary कॉपी करें','h-invoice-copy',{},'primary','copy')+b('Statement डाउनलोड','h-invoice-download',{},'secondary','download')});
 const rows=issuedInvoiceSnapshots(),g=guest(stay(rows[0].id).guestId),next={scope:A.scope(),rows,text:issuedInvoiceMessage(rows),india:!g?.country||/^india$/i.test(String(g.country).trim())};
 A.modal({title:'जारी bill का PDF शेयर करें',wide:true,body:`<form data-form="h-invoice-share-native"><div class="stack">${A.note('पहले मेहमान का नंबर और अनुमति जाँचें। Share विकल्प से मूल PDF चुन सकते हैं। WhatsApp खोलने पर केवल संदेश आएगा; डाउनलोड किया PDF वहाँ खुद जोड़ें।')}${field('मेहमान का WhatsApp नंबर','phone',g?.phone||'',{type:'tel',required:true,placeholder:'+91 9876543210',input:'h-invoice-share-phone'})}${field('जारी bill का संदेश','message',next.text,{type:'textarea',rows:Math.min(12,rows.length*6),readonly:true})}<label class="check-row"><input type="checkbox" name="reviewed" value="yes" required><span>मैंने मेहमान का नंबर और bill भेजने की अनुमति जाँच ली है।</span></label><p class="small muted">${rows.length} मूल PDF · पहचान पत्र या आंतरिक account notes शामिल नहीं हैं।</p></div><div class="form-actions"><button type="submit" class="btn primary">PDF शेयर विकल्प</button>${b('WhatsApp खोलें','h-invoice-whatsapp',{},'secondary','link')}${b('PDF डाउनलोड','h-invoice-download',{},'secondary','download')}</div></form>`,onClose(){if(invoiceShare===next)clearInvoiceShare();}});invoiceShare=next;
}
function invoiceShareValues(v){const session=invoiceShare;if(!session)throw Error('Share form फिर खोलें।');A.assertCurrent(session.scope);if(!canHotelFinance())throw Error('Folio access required.');if(!['yes','on',true].includes(v.reviewed))throw Error('पहले मेहमान का नंबर और अनुमति की पुष्टि करें।');if(!root.BiteHotelBilling?.shareNumber)throw Error('नंबर की जाँच उपलब्ध नहीं है। फिर खोलें।');const number=root.BiteHotelBilling.shareNumber(v.phone,session.india);return {session,number};}
actionHotel('h-invoice-print','folios',()=>{const inv=selectedInvoice();if(!inv)throw Error('Bill unavailable');if(inv.final&&inv.payer==='all'){const rows=issuedInvoiceSnapshots();if(rows.length===1)return root.BiteHotelAccounts.printStatement(rows[0].snapshot);const html=root.BiteHotelAccounts.combinedBillHTML(rows.map(x=>x.snapshot)),win=root.open('','_blank');if(!win)throw Error('बिल खोलने के लिए browser में pop-ups की अनुमति दें।');win.opener=null;win.document.write(html);win.document.close();return;}A.print(inv.id,invoiceHTML(inv));});
actionHotel('h-invoice-share','folios',openInvoiceShare);
actionHotel('h-invoice-share-phone','folios',(_,el)=>{const reviewed=el?.closest('form')?.elements?.reviewed;if(reviewed)reviewed.checked=false;});
actionHotel('h-invoice-pdf','folios',({id})=>downloadIssuedInvoice(id));
actionHotel('h-invoice-whatsapp','folios',(_,el)=>{const form=el?.closest('form');if(!form)throw Error('Share form फिर खोलें।');const {session,number}=invoiceShareValues(A.values(form));A.assertCurrent(session.scope);root.location.assign('https://wa.me/'+number+'?text='+encodeURIComponent(session.text));});
formHotel('h-invoice-share-native','folios',async(v,form)=>{const {session}=invoiceShareValues(v);if(invoiceShareBusy)return false;const files=session.rows.map(invoicePDFFile);A.assertCurrent(session.scope);if(!root.navigator?.share||!root.navigator.canShare?.({files})){A.toast('इस browser में PDF share विकल्प नहीं है। PDF डाउनलोड करके WhatsApp में जोड़ें।');return false;}invoiceShareBusy=true;const button=form?.querySelector('button[type="submit"]');if(button)button.disabled=true;try{await root.navigator.share({files,title:'Guest invoice',text:session.text});A.assertCurrent(session.scope);A.toast('Share विकल्प बंद हुआ। चुने हुए app में भेजने की स्थिति जाँचें।');return true;}catch(error){if(error?.name==='AbortError'){if(A.current(session.scope))A.toast('शेयर करना रद्द हुआ।');return false;}throw error;}finally{invoiceShareBusy=false;if(button?.isConnected)button.disabled=false;}});
actionHotel('h-invoice-copy','folios',()=>{const inv=selectedInvoice();if(!inv)throw Error('Bill unavailable');return A.copy(invoiceText(inv));});
actionHotel('h-invoice-download','folios',()=>{const inv=selectedInvoice();if(!inv)throw Error('Bill unavailable');if(inv.final&&inv.payer==='all')return invoiceDownloadChooser();A.download('bite-statement-'+inv.stayIds[0]+'.txt',invoiceText(inv),'text/plain;charset=utf-8');});
actionHotel('h-guest-edit','guest_entry',({id})=>{const g=guest(id);if(!g)throw Error('Guest unavailable');modalForm('Guest profile बदलें','h-guest-save',guestFields(g)+field('बदलाव का कारण','reason','',{required:true})+A.note('यह current profile बदलेगा। पुराने check-in registration / issued invoice अपने snapshot पर रहेंगे।'),{id},'प्रोफ़ाइल सहेजें',true);});
formHotel('h-guest-save','guest_entry',v=>mutation('guest-save',()=>proCommand('guest_edit',{id:v.id,guest:validateGuest(v),reason:v.reason}),'Guest profile और correction reason सहेजे गए।'));
formHotel('h-guest-note-save','guest_entry',v=>mutation('guest-note',()=>proCommand('guest_note',{id:v.id,note:v.notes}),'Guest note सहेजा गया।'));
actionHotel('h-stay-guest-edit','guest_entry',({id})=>{const s=requiredStay(id),snapshot=s.guestSnapshot||guestPayload({guestName:gName(s.guestId),...guest(s.guestId)});modalForm('इस stay का register सुधारें','h-stay-guest-save',guestFields(snapshot)+field('Correction का कारण','reason','',{required:true})+A.note('मूल guest profile और जारी invoice नहीं बदलेंगे। इस registration correction का audit बनेगा।'),{id},'Correction दर्ज करें',true);});
formHotel('h-stay-guest-save','guest_entry',v=>{const s=requiredStay(v.id),details=guestPayload(v);delete details.id;delete details.is_oci;return mutation('stay-guest',()=>A.command('front_desk_correct_guest',{id:s.id,expected_snapshot:s.guestSnapshot||null,guest:details,reason:v.reason}),'Register correction दर्ज हुआ।');});
formHotel('h-register-export-save','guest_register',v=>{const allowed=['id','name','room','arrival','departure','adults','children','city','status'],cols=list(v.columns).filter(x=>allowed.includes(x));if(!cols.length)throw Error('कम से कम एक column चुनें।');const rows=registerRows(v.history==='yes'),values=s=>({id:s.id,name:stayGuestName(s),room:roomLabel(s.roomId),arrival:s.arrival,departure:s.departure,adults:s.adults,children:s.children,city:s.guestSnapshot?.address||guest(s.guestId)?.city||'',status:stateLabel(s.status)});A.download('bite-guest-register-'+day+'.csv',A.csv([cols,...rows.map(s=>cols.map(k=>values(s)[k]))]));A.close();A.toast(rows.length+' फ़िल्टर वाली rows डाउनलोड हुईं।');});
let idView={guestId:null,side:'front',loading:false,error:'',front:null,back:null};
const privateCopyKinds={masked_id:'Masked पहचान की प्रति',travel_record:'यात्रा का सहायक दस्तावेज़',supporting_record:'अन्य ज़रूरी दस्तावेज़'},privateCopyExtensions={'image/jpeg':'.jpg','image/png':'.png','application/pdf':'.pdf'};
const retainedDownloadURLs=new Set();let retainedCopies=null,retainedSequence=0;
function privateFileDownload(name,blob,documentCopy=false){const url=root.URL.createObjectURL(blob);urls.add(url);if(documentCopy)retainedDownloadURLs.add(url);const anchor=root.document.createElement('a');anchor.href=url;anchor.download=name;anchor.hidden=true;root.document.body.append(anchor);anchor.click();anchor.remove();root.setTimeout(()=>{root.URL.revokeObjectURL(url);urls.delete(url);retainedDownloadURLs.delete(url);},10000);}
function clearRetainedCopies(){retainedSequence++;retainedCopies=null;for(const url of retainedDownloadURLs){root.URL.revokeObjectURL(url);urls.delete(url);}retainedDownloadURLs.clear();}
function documentGuest(id,write=false){permission('guest_register');if(!A.can('cap:guest_register'))throw Error('Guest register की सुविधा उपलब्ध नहीं है।');if(write)permission('guest_entry');const g=guest(id);if(!g||loadedScope!==A.scope().key)throw Error('Guest रिकॉर्ड फिर खोलें।');return g;}
async function readRetainedCopies(id,scope){documentGuest(id);A.assertCurrent(scope);const rows=await A.rpc('bite_guest_document_list',{p_property:scope.propertyId,p_guest:id});A.assertCurrent(scope);if(!Array.isArray(rows))throw Error('सुरक्षित दस्तावेज़ की सूची नहीं मिली। फिर खोलें।');return rows;}
function privateCopyLabel(row){for(const s of source.stays||[])for(const person of s.registration?.additional_ids||[]){if([person.id_front,person.id_back].includes(row.id))return (person.name||'साथ आए मेहमान')+' · '+(person.id_front===row.id?'ID सामने':'ID पीछे');}return row.subject_key?'साथ आए मेहमान की पहचान':privateCopyKinds[row.kind]||'निजी दस्तावेज़';}
function retainedRowsHTML(id,rows){return rows.length?rows.map(row=>`<article class="h-document-row"><div><strong>${e(privateCopyLabel(row))}</strong><p>${row.status==='ready'?'निजी संग्रह में सुरक्षित':'अपलोड की पुष्टि बाकी'} · ${Math.ceil(row.byte_size/1024)} KB${row.created_at?' · '+A.date(String(row.created_at).slice(0,10)):''}</p></div><div class="actions">${row.status==='ready'?b('प्रति डाउनलोड','h-document-download',{id,documentId:row.id},'secondary','download'):row.can_finish&&A.can('perm:guest_entry')?b('Saved upload जाँचें','h-document-finish',{id,documentId:row.id},'secondary','refresh'):''}${A.scope().role==='owner'?b('हटाएँ','h-document-remove',{id,documentId:row.id},'danger','trash'):''}</div></article>`).join(''):A.empty('कोई निजी प्रति नहीं रखी गई','ज़रूरत होने पर masked या सहायक दस्तावेज़ नीचे जोड़ें।');}
async function recoverDocumentUpload(id,rows){if(A.recoverRequest)await A.recoverRequest('hotel:document-upload:'+id,request=>Promise.resolve(rows.some(row=>row.id===request&&row.status==='ready')));}
function showRetainedCopies(id,rows,notice=''){const g=documentGuest(id),next={id,rows,scope:A.scope()};A.modal({title:'मेहमान की सुरक्षित प्रतियाँ',subtitle:g.name,wide:true,body:`<div class="stack">${A.note('केवल ज़रूरी, masked प्रति रखें। ये दस्तावेज़ इस property के अधिकृत कर्मचारियों के लिए हैं; bill या WhatsApp message में शामिल नहीं होते।')}${notice?A.note(notice,'success'):''}<div id="h-retained-document-list">${retainedRowsHTML(id,rows)}</div>${A.can('perm:guest_entry')?`<form data-form="h-document-upload"><input type="hidden" name="id" value="${e(id)}"><div class="h-section-title"><h3>वैकल्पिक निजी प्रति जोड़ें</h3></div><div class="form-grid">${field('प्रति का उद्देश्य','kind','supporting_record',{type:'select',options:Object.entries(privateCopyKinds).map(([value,label])=>({value,label}))})}${field('JPEG, PNG या PDF','copy','',{type:'file',accept:'image/jpeg,image/png,application/pdf',required:true,hint:'सहेजी जाने वाली प्रति अधिकतम 4 MB; बड़ी JPEG / PNG फोटो पहले छोटी की जाती है।'})}</div><label class="check-row"><input type="checkbox" name="redacted_confirmed" value="yes" required><span>यह प्रति ज़रूरी और masked है। पूरा Aadhaar, payment-card या बैंक विवरण इसमें नहीं हैं।</span></label><p class="small muted">प्रति व्यक्ति अधिकतम पाँच प्रतियाँ। अधूरा upload हो तो वही फ़ाइल फिर चुनें या “Saved upload जाँचें” दबाएँ।</p><div class="form-actions"><button type="submit" class="btn primary">निजी प्रति सहेजें</button></div></form>`:A.note('प्रति जोड़ने या अधूरा upload पूरा करने के लिए Guest entry की अनुमति चाहिए।')}${A.scope().role==='owner'?'':A.note('केवल property Owner किसी रखी हुई प्रति को स्थायी रूप से हटा सकता है।')}</div>`,onClose(){if(retainedCopies===next)clearRetainedCopies();}});retainedCopies=next;}
async function openRetainedCopies(id,notice=''){documentGuest(id);const scope=A.scope(),sequence=++retainedSequence,modal=A._modalSequence;const rows=await readRetainedCopies(id,scope);await recoverDocumentUpload(id,rows);A.assertCurrent(scope);if(sequence!==retainedSequence||modal!==A._modalSequence)return false;showRetainedCopies(id,rows,notice);return true;}
async function refreshRetainedRows(id,scope){const rows=await readRetainedCopies(id,scope);if(retainedCopies?.id===id&&retainedCopies.scope.key===scope.key){retainedCopies.rows=rows;const listNode=document.getElementById('h-retained-document-list');if(listNode)listNode.innerHTML=retainedRowsHTML(id,rows);}return rows;}
async function privateDocumentCommand(id,documentId,action,details,scope){documentGuest(id,action!=='forget');A.assertCurrent(scope);return A.rpc('bite_guest_document_command',{p_property:scope.propertyId,p_guest:id,p_document:documentId,p_action:action,p_details:details||{}});}
actionHotel('h-guest-documents','guest_register',({id})=>openRetainedCopies(id));
actionHotel('h-document-download','guest_register',async({id,documentId})=>{documentGuest(id);const scope=A.scope(),sequence=retainedSequence,rows=await readRetainedCopies(id,scope),row=rows.find(x=>x.id===documentId&&x.status==='ready');if(!row)throw Error('यह सुरक्षित प्रति अब उपलब्ध नहीं है।');if(!root.BiteGuestDocuments?.readCopy)throw Error('निजी प्रति पढ़ने की सुविधा उपलब्ध नहीं है।');const blob=await root.BiteGuestDocuments.readCopy(id,documentId);A.assertCurrent(scope);documentGuest(id);if(blob.size!==row.byte_size)throw Error('सुरक्षित प्रति का आकार नहीं मिला। Owner से जाँच कराएँ।');await root.BiteGuestDocuments.validate(blob,row.mime_type);A.assertCurrent(scope);documentGuest(id);if(sequence!==retainedSequence)return false;privateFileDownload('Bite-'+row.kind+'-'+row.id.slice(0,8)+privateCopyExtensions[row.mime_type],blob,true);A.toast('सुरक्षित प्रति का डाउनलोड शुरू हुआ।');});
actionHotel('h-document-finish','guest_entry',async({id,documentId})=>{documentGuest(id,true);const scope=A.scope();return mutation('document-finish:'+documentId,async()=>{const rows=await readRetainedCopies(id,scope),row=rows.find(x=>x.id===documentId);if(!row||row.status!=='ready'&&!row.can_finish)throw Error('यह upload केवल उसे शुरू करने वाला कर्मचारी पूरा कर सकता है।');await privateDocumentCommand(id,documentId,'finish',{},scope);const current=await readRetainedCopies(id,scope);await recoverDocumentUpload(id,current);showRetainedCopies(id,current,'Saved upload की पुष्टि हो गई।');},'Saved upload की पुष्टि हुई।',{reload:false,close:false,invalidate:['hotel']});});
formHotel('h-document-upload','guest_entry',async(v,form,scope)=>{const id=v.id;documentGuest(id,true);if(!['yes','on',true].includes(v.redacted_confirmed))throw Error('पहले ज़रूरी और masked प्रति की पुष्टि करें।');if(!Object.hasOwn(privateCopyKinds,v.kind))throw Error('प्रति का सही उद्देश्य चुनें।');const original=form?.elements?.copy?.files?.[0];if(!original)throw Error('निजी प्रति की फ़ाइल चुनें।');return mutation('document-upload:'+id,async()=>{try{if(!root.BiteGuestDocuments?.prepare)throw Error('दस्तावेज़ तैयार करने की सुविधा उपलब्ध नहीं है।');const file=await root.BiteGuestDocuments.prepare(original),mime=await root.BiteGuestDocuments.validate(file),digest=await root.crypto.subtle.digest('SHA-256',await file.arrayBuffer());A.assertCurrent(scope);const fingerprint=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join(''),details={kind:v.kind,mime_type:mime,byte_size:file.size,redacted_confirmed:true};await A.idempotent('hotel:document-upload:'+id,{guestId:id,...details,fingerprint},async request=>{const row=await privateDocumentCommand(id,request,'begin',details,scope);A.assertCurrent(scope);if(row.status!=='ready'){const uploaded=await A.ctx.sb.storage.from('bite-guest-documents').upload(row.object_path,new Blob([file],{type:mime}),{contentType:mime,cacheControl:'0',upsert:false});A.assertCurrent(scope);try{await privateDocumentCommand(id,request,'finish',{},scope);}catch(error){throw uploaded.error||error;}}return row.id;});const rows=await readRetainedCopies(id,scope);showRetainedCopies(id,rows,'निजी प्रति सुरक्षित सहेजी गई।');return true;}catch(error){if(A.current(scope))try{await refreshRetainedRows(id,scope);}catch{}throw error;}},'निजी प्रति सहेजी गई।',{reload:false,close:false,invalidate:['hotel']});});
actionHotel('h-document-remove','guest_register',async({id,documentId})=>{const g=documentGuest(id);if(A.scope().role!=='owner')throw Error('केवल property Owner प्रति हटा सकता है।');const scope=A.scope(),rows=await readRetainedCopies(id,scope),row=rows.find(x=>x.id===documentId);if(!row)throw Error('यह प्रति सूची में नहीं है।');confirmHotel({title:'निजी प्रति स्थायी रूप से हटाएँ?',danger:true,label:'प्रति हटाएँ',body:`<div class="h-review-block">${reviewRow('मेहमान',e(g.name))}${reviewRow('प्रति',e(privateCopyLabel(row)))}${reviewRow('आकार',Math.ceil(row.byte_size/1024)+' KB')}</div>${A.note('यह सुरक्षित फ़ाइल और उसकी उपलब्ध प्रति हटेगी। Guest profile, ठहराव और जारी bill अपने रिकॉर्ड पर रहेंगे।','warning')}`,onConfirm:()=>mutation('document-remove:'+documentId,async()=>{documentGuest(id);A.assertCurrent(scope);if(A.scope().role!=='owner')throw Error('केवल property Owner प्रति हटा सकता है।');const current=(await readRetainedCopies(id,scope)).find(x=>x.id===documentId);if(!current)throw Error('प्रति अब उपलब्ध नहीं है।');const result=await A.ctx.sb.storage.from('bite-guest-documents').remove([current.object_path]);A.assertCurrent(scope);if(result.error)throw result.error;clearIdentity();clearRetainedCopies();try{await privateDocumentCommand(id,documentId,'forget',{},scope);}catch(error){error.message='फ़ाइल हट गई है; सूची से हटाने की पुष्टि बाकी है। इसी प्रति पर हटाएँ फिर चुनें। '+(error.message||'');throw error;}if(A.recoverRequest)await A.recoverRequest('hotel:document-upload:'+id,request=>Promise.resolve(request===documentId));const remaining=await readRetainedCopies(id,scope);showRetainedCopies(id,remaining,'निजी प्रति हटा दी गई।');A.refresh();return true;},'निजी प्रति हटा दी गई।',{reload:false,close:false,invalidate:['hotel']})});});
function clearIdentity(){docGeneration++;for(const side of ['front','back']){if(idView[side]?.url){root.URL.revokeObjectURL(idView[side].url);urls.delete(idView[side].url);}}idView={guestId:null,side:'front',loading:false,error:'',front:null,back:null};}
async function openIdentity(id){permission('guest_register');const g=guest(id);if(!g)throw Error('Guest unavailable');clearIdentity();idView.guestId=id;idView.loading=true;const scope=A.scope(),gen=docGeneration;await A.go('guest-id',{id});try{if(!root.BiteGuestDocuments?.readCopy)throw Error('Private document viewer उपलब्ध नहीं है।');for(const side of ['front','back']){const documentId=g[side+'Id'];if(!documentId)continue;const blob=await root.BiteGuestDocuments.readCopy(g.id,documentId);A.assertCurrent(scope);if(gen!==docGeneration)return;const url=root.URL.createObjectURL(blob);urls.add(url);idView[side]={url,mime:blob.type,id:documentId};}if(gen===docGeneration)idView.loading=false;}catch(error){if(A.current(scope)&&gen===docGeneration){idView.error=error.message;idView.loading=false;}else return;}if(A.view==='guest-id')A.refresh();}
function renderGuestID(){const g=guest(A.p.id||idView.guestId);if(!g)return A.empty('Guest की पहचान चुनें','Guest profile से सुरक्षित प्रति खोलें।',nav('Guest register','guest-register'));const side=idView.side||'front',data=idView.guestId===g.id?idView[side]:null;return `<section class="h-stay-banner"><div><div class="h-kicker">PRIVATE DOCUMENTS</div><h2>${e(g.name)}</h2><p class="small muted">Guest ID केवल वर्तमान अधिकृत property session में दिखेगा।</p></div>${b('Guest पर वापस','h-id-close',{id:g.id},'secondary')}</section>${A.note('निजी दस्तावेज़। केवल आवश्यक कार्य के लिए देखें; print / public share में शामिल नहीं किया जाता।')}<div class="h-tools">${A.tabs([{value:'front',label:'सामने'},{value:'back',label:'पीछे'}],side,'h-id-side')}<div class="actions">${b('सभी सुरक्षित प्रतियाँ','h-guest-documents',{id:g.id},'primary','file')}${b('फिर से सुरक्षित प्रति पढ़ें','h-guest-id',{id:g.id},'secondary','refresh')}</div></div>${idView.loading?A.note('सुरक्षित प्रति पढ़ी जा रही है…'):idView.error?A.note(idView.error,'warning'):data?`<section class="panel" style="padding:20px">${data.mime==='application/pdf'?`<object data="${e(data.url)}" type="application/pdf" aria-label="Private guest ID PDF" style="width:100%;height:560px"><p>Browser में PDF preview नहीं खुला। Guest profile में सुरक्षित दस्तावेज़ की जाँच करें।</p></object>`:`<img src="${e(data.url)}" alt="Guest ID ${e(side)}" style="width:100%;max-height:620px;object-fit:contain">`}</section>`:A.empty('इस ओर की सुरक्षित प्रति नहीं मिली','पहले से जुड़ी copy दोबारा पढ़ें या check-in entry में सही प्रति जोड़ें।')}`;}
let idViewerFromCheckin=false;
actionHotel('h-checkin-id-view','guest_register',async({id})=>{if(!guest(id)||draft().guestId!==id)throw Error('पहले लौटने वाले मेहमान को चुनें।');idViewerFromCheckin=true;await openIdentity(id);});
actionHotel('h-guest-id','guest_register',({id})=>openIdentity(id));
actionHotel('h-id-side','guest_register',({value})=>{idView.side=value==='back'?'back':'front';A.refresh();});
actionHotel('h-id-close','guest_register',async({id})=>{clearIdentity();const fromCheckin=idViewerFromCheckin;idViewerFromCheckin=false;await A.go(fromCheckin?'checkin':'guest-profile',fromCheckin?{}:{id});});
actionHotel('h-hk-edit','housekeeping_work',({id,roomId})=>{if(roomId&&(!room(roomId)||room(roomId).condition==='blocked'))throw Error('Room unavailable');if(id&&!H.tasks.some(t=>t.id===id))throw Error('Reload task');if(!hk())throw Error('Housekeeping बंद है।');const t=H.tasks.find(x=>x.id===id),real=source.tasks.find(x=>x.id===id),manager=['owner','manager'].includes(A.scope().role),members=H.members.filter(x=>['owner','manager','housekeeping'].includes(x.role));modalForm(t?'Housekeeping assignment':'Housekeeping काम जोड़ें','h-hk-save',`<div class="form-grid">${field('कमरा','roomId',t?.roomId||roomId||H.rooms[0]?.id||'',{type:'select',disabled:!!t,options:H.rooms.filter(r=>r.active!==false).map(r=>({value:r.id,label:roomLabel(r.id)+' · '+r.type}))})}${field('काम का नाम','title',t?.title||'कमरा तैयार करें',{required:true,maxlength:120})}${field('ज़िम्मेदारी','assigned',real?.assigned_to||'',{type:'select',disabled:!manager,options:[{value:'',label:'अभी किसी को नहीं'},...members.map(x=>({value:x.user_id,label:x.display_name||x.name||x.role}))]})}${field('प्राथमिकता','priority',real?.owner_priority||'normal',{type:'select',options:[{value:'normal',label:'सामान्य'},{value:'high',label:'ज़रूरी'}]})}${field('नोट','notes',t?.notes||'',{type:'textarea',rows:3,maxlength:250})}</div>${A.note('Cleaning complete होने के बाद supervisor कमरे की जाँच करके Ready करेगा।')}`,{id:id||'',...(t?{roomId:t.roomId}:{}),...(!manager?{assigned:real?.assigned_to||''}:{})},'काम सहेजें');});
formHotel('h-hk-save','housekeeping_work',v=>{if(!hk())throw Error('Housekeeping बंद है।');return mutation('hk-save',()=>proCommand('task_save',{id:v.id||undefined,room_id:v.roomId,title:v.title,priority:v.priority,assigned_to:v.assigned||undefined,note:v.notes}),'Housekeeping काम सहेजा गया।');});
actionHotel('h-hk-next','housekeeping_work',({id})=>{const t=source.tasks.find(x=>x.id===id);if(!t)throw Error('Task unavailable');if(t.status==='in_progress')return modalForm('सफाई पूरी करने की जाँच','h-hk-complete',`<div class="h-review-block">${reviewRow('कमरा',e(roomLabel(t.room_id)))}</div>${[['bed','बिस्तर और linen साफ़ हैं'],['bath','बाथरूम साफ़ है'],['amenities','पानी / amenities जाँचे हैं'],['inspection','Supervisor inspection के लिए तैयार है']].map(([name,label])=>`<label class="check-row"><input type="checkbox" name="${name}" value="yes" required><span>${e(label)}</span></label>`).join('')}${field('Shift का नोट','note',t.note||'',{maxlength:250})}${A.note('यह सफाई पूरी करेगा। कमरे को Ready करने की अनुमति supervisor के पास रहेगी।')}`,{id},'सफाई पूरी करें');return mutation('hk-start',()=>proCommand('task_complete',{id,note:t.note||''}),'सफाई शुरू दर्ज हुई।');});
formHotel('h-hk-complete','housekeeping_work',v=>{const checklist=Object.fromEntries(['bed','bath','amenities','inspection'].map(k=>[k,v[k]==='yes']));if(Object.values(checklist).some(v=>!v))throw Error('चारों जाँच पूरी करें।');return mutation('hk-complete',()=>proCommand('task_complete',{id:v.id,note:v.note||'',checklist}),'सफाई पूरी हुई। Supervisor inspection बाकी है।');});
// Only the open dialog owns the issued bearer URL. Never put it into navigation,
 // a data attribute, browser storage or a prefetched third party link.
 const roomShares=new WeakMap();
 function roomPhone(s){
  const raw=String(s.guestSnapshot?.phone||guest(s.guestId)?.phone||'').trim().replace(/[() .-]/g,'');
  if(/^[6-9]\d{9}$/.test(raw))return '91'+raw;
  if(/^91[6-9]\d{9}$/.test(raw))return raw;
  return /^\+[1-9]\d{7,14}$/.test(raw)?raw.slice(1):'';
 }
 actionHotel('h-smart-share',null,({op},el)=>{
  const input=el?.closest('.smart-stay-share')?.querySelector('textarea');
  const item=input&&roomShares.get(input),s=item&&stay(item.id);
  if(!item||!input.isConnected||item.until<=Date.now()||!canIssueRoomGuest(s)||s.roomId!==item.room||
    s.guestId!==item.guest||item.key!==A.scope().key||loadedScope!==item.key||input.value!==item.url)
   throw Error(T('यह लिंक बंद है। कमरा दोबारा खोलें।','Reopen this stay to verify access.'));
  if(op==='copy')return A.copy(item.url);
  if(op!=='whatsapp'||!item.phone||item.phone!==roomPhone(s))throw Error(T('मेहमान का नंबर जाँचें।','Verify the guest number.'));
  const msg=T('स्वागत है · ','Welcome to ')+A.s.property.name+'\n'+
   T('अपने कमरे की सेवा के लिए निजी Smart Room लिंक खोलें। इसे आगे न भेजें।','Use this private Smart Room link for room service. Please do not forward it.')+'\n'+item.url;
  return root.open('https://wa.me/'+item.phone+'?text='+encodeURIComponent(msg),'_blank','noopener,noreferrer');
 });
function canIssueRoomGuest(s){
 return guestServiceEnabled&&source?.guest_service_inbox?.intake_enabled!==false&&loadedScope===A.scope().key&&!!s&&!deskInfo(s)?.actual&&s.status==='inhouse'&&['owner','manager','receptionist'].includes(A.scope().role)&&(A.can('perm:checkin')||A.can('perm:stay_manage'));
}
actionHotel('h-smart-room-link',null,({id})=>{
 const s=stay(id);if(!canIssueRoomGuest(s))throw Error('Active stay permission required');
 return confirmHotel({title:T('मेहमान का नया Smart Room link?','Issue a new Smart Room link?'),
 body:A.note(T('सिर्फ वर्तमान मेहमान को भेजें। पुराना service link बंद हो जाएगा।','Share only with the current guest. The prior service link will be revoked.')),
 label:T('नया link बनाएँ','Issue link'),onConfirm:async()=>{
  const scope=A.scope();if(!canIssueRoomGuest(stay(id)))throw Error('Active stay permission required');
  const tokenRoom=s.roomId,tokenGuest=s.guestId,confirmation=A.modalOptions;
  if(confirmation?.issuingRoomLink)return false;
  if(confirmation)confirmation.issuingRoomLink=true;
  try{
  const result=await A.rpc('bite_room_guest_issue_v1',{p_property:scope.propertyId,p_stay:id});
  A.assertCurrent(scope);
  if(confirmation!==A.modalOptions)return false;
  const current=stay(id),until=Date.parse(result?.expires_at);
  if(!canIssueRoomGuest(current)||current.roomId!==tokenRoom||current.guestId!==tokenGuest||
     !/^[a-f0-9]{64}$/.test(result?.token||'')||!Number.isFinite(until)||until<=Date.now())throw Error('Guest link not confirmed');
  const url=new URL('room-guest.html',root.location.href);url.search='';url.hash='room='+result.token;
  const phone=roomPhone(current),hint=phone?T('WhatsApp पर भेजने से पहले नंबर जाँचें','Confirm the WhatsApp recipient')+' · •••• '+phone.slice(-4):
    T('मोबाइल नंबर जाँचें। अभी केवल कॉपी उपलब्ध है।','Verify the mobile number. Only copy is available.');
  A.modal({title:T('मेहमान का निजी link','Private guest link'),body:'<div class="smart-stay-share">'+
   A.note(T('सिर्फ मौजूदा मेहमान को भेजें। ग्रुप में न भेजें।','Send only to the current guest. Never post in a group.'))+
   '<label>'+e(T('Smart Room लिंक','Smart Room link'))+'<textarea rows="3" readonly autocomplete="off" spellcheck="false">'+e(url.href)+'</textarea></label><p>'+e(T('समाप्ति','Expires'))+' · '+e(new Date(until).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}))+' IST</p><p>'+e(hint)+'</p><div class="actions">'+
   b(T('कॉपी करें','Copy link'),'h-smart-share',{op:'copy'},'secondary','link')+
   (phone?b(T('WhatsApp पर भेजें','Send on WhatsApp'),'h-smart-share',{op:'whatsapp'},'primary'):'')+'</div></div>'});
  const input=document.querySelector('.smart-stay-share textarea');
  if(input)roomShares.set(input,{id,key:scope.key,room:tokenRoom,guest:tokenGuest,phone,url:url.href,until});
  }finally{if(confirmation)delete confirmation.issuingRoomLink;}
 }});
});
actionHotel('h-smart-room-revoke',null,({id})=>{
 if(!canIssueRoomGuest(stay(id)))throw Error('Active stay permission required');
 return confirmHotel({title:T('पुराना guest link बंद करें?','Revoke guest service link?'),label:T('बंद करें','Revoke'),danger:true,onConfirm:async()=>{
 if(!canIssueRoomGuest(stay(id)))throw Error('Active stay permission required');
 const scope=A.scope();await A.rpc('bite_room_guest_revoke_v1',{p_property:scope.propertyId,p_stay:id});A.assertCurrent(scope);A.toast(T('Guest service link बंद है।','Guest service link revoked.'));
 }});
});
function currentAssistance(id,status){const row=guestAssistanceRows.find(x=>x.id===id);if(!guestServiceEnabled||loadedScope!==A.scope().key||!row||row.status!==status)throw Error(T('अनुरोध बदल गया। सूची दोबारा खोलें।','Request changed. Reload the queue.'));return row;}
async function assistanceAction(id,status,action,reason=''){
 currentAssistance(id,status);const scope=A.scope();const result=await A.rpc('bite_guest_assistance_staff_v1',{p_property:scope.propertyId,p_task:id,p_action:action,p_expected:status,p_reason:reason});
 A.assertCurrent(scope);if(result?.id!==id||result.status!==({accept:'in_progress',complete:'completed',reject:'cancelled'})[action]||result.posted!==false)throw Error('Guest service action not confirmed');return result;
}
actionHotel('h-guest-service-next','hotel_rooms',({id,status})=>{
 const x=currentAssistance(id,status),action=status==='requested'?'accept':'complete';if(action==='complete'&&x.service==='checkout')throw Error('Reception must complete actual checkout');
 return mutation('guest-service:'+id,()=>assistanceAction(id,status,action),T('सेवा अपडेट हुई।','Service updated.'));
});
actionHotel('h-guest-service-reject','hotel_rooms',({id,status})=>{
 currentAssistance(id,status);modalForm(T('सेवा अस्वीकार करें','Reject service'),'h-guest-service-reject-save',field(T('कारण','Reason'),'reason','',{required:true,minlength:3,maxlength:250}),{id,status},T('अस्वीकार','Reject'));
});
formHotel('h-guest-service-reject-save','hotel_rooms',v=>{currentAssistance(v.id,v.status);const reason=String(v.reason||'').trim();if(reason.length<3||reason.length>250)throw Error('Enter a rejection reason');return mutation('guest-service:'+v.id,()=>assistanceAction(v.id,v.status,'reject',reason),T('अनुरोध अस्वीकार हुआ।','Request rejected.'));});
actionHotel('h-guest-service-assign','hotel_rooms',({id,status})=>{
 const x=currentAssistance(id,status);if(!['owner','manager'].includes(A.scope().role)||x.service==='checkout'||status!=='requested')throw Error('Assignment permission required');
 modalForm(T('काम सौंपें','Assign service'),'h-guest-service-assign-save',field(T('कर्मचारी','Staff'),'target','',{type:'select',required:true,options:eligibleHousekeeping().map(m=>({value:m.user_id,label:m.name}))}),{id,status},T('सौंपें','Assign'));
});
formHotel('h-guest-service-assign-save','hotel_rooms',v=>{currentAssistance(v.id,v.status);if(!['owner','manager'].includes(A.scope().role)||!eligibleHousekeeping().some(m=>m.user_id===v.target))throw Error('Assignment permission required');const scope=A.scope();return mutation('guest-service:'+v.id,async()=>{const result=await A.rpc('bite_guest_assistance_assign_v1',{p_property:scope.propertyId,p_task:v.id,p_target:v.target,p_expected:v.status});A.assertCurrent(scope);if(result?.id!==v.id||result.status!=='requested')throw Error('Assignment not confirmed');return result;},T('काम सौंपा गया।','Service assigned.'));});
actionHotel('h-guest-service-manual',null,({id})=>{
 if(!canIssueRoomGuest(stay(id)))throw Error('Active stay permission required');
 const choices=['water','assistance','checkout',...(hk()?['housekeeping']:[])];
 modalForm(T('मेहमान की सेवा दर्ज करें','Enter guest service'),'h-guest-service-manual-save',field(T('सेवा','Service'),'service','water',{type:'select',required:true,options:choices.map(x=>({value:x,label:serviceName(x)}))})+field(T('जानकारी','Details'),'note','',{maxlength:250}),{id},T('दर्ज करें','Record request'));
});
formHotel('h-guest-service-manual-save','hotel_rooms',v=>{
 if(!canIssueRoomGuest(stay(v.id)))throw Error('Active stay permission required');const payload={p_stay:v.id,p_service:v.service,p_note:String(v.note||'').trim()},scope=A.scope();
 return mutation('guest-manual:'+v.id,()=>A.idempotent('guest-manual:'+v.id,payload,async request=>{const result=await A.rpc('bite_guest_assistance_manual_v1',{p_property:scope.propertyId,p_request:request,...payload});A.assertCurrent(scope);if(!result?.id||result.posted!==false)throw Error('Manual request not confirmed');return result;}),T('अनुरोध दर्ज हुआ।','Request recorded.'));
});

/* P102: reception records a pending order without a guest link or POS/folio
 * finance access. Menu, price and final posting are still canonical server RPCs. */
const foodKey=x=>typeof x==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
function manualFoodAccess(){return guestServiceEnabled&&loadedScope===A.scope().key&&A.manualFoodPermission?.()===true;}
function canManualFood(s){return manualFoodAccess()&&source?.guest_service_inbox?.intake_enabled!==false&&A.s.settings.roomService!==false&&A.can('cap:room_service')&&A.can('cap:charge_to_room')&&s?.status==='inhouse';}
function manualFoodRecoveryPanel(){
 if(!manualFoodAccess())return '';
 try{if(!A.manualFoodPending())return '';}catch{return A.note(T('पुराने खाने के अनुरोध की पुष्टि नहीं हो सकी। नया अनुरोध दर्ज न करें; Owner से जाँच करवाएँ।','Previous food request cannot be verified. Do not enter a replacement; ask the owner to review.'),'warning');}
 return A.panel(T('खाने के पुराने अनुरोध की पुष्टि बाकी है','Previous food request needs confirmation'),A.note(T('उसी अनुरोध को जाँचें। दोबारा नया order न बनाएँ।','Check the same request; do not create another order.'),'warning'),b(T('जाँचें / फिर कोशिश करें','Check / retry'),'h-manual-food-retry',{},'primary'));
}
function requireManualFood(id){const s=stay(id);if(!canManualFood(s))throw Error(T('चालू ठहराव और Reception अनुमति चाहिए।','Active stay and reception permission required.'));return s;}
function foodMenuValid(outlets){
 return Array.isArray(outlets)&&outlets.every(o=>foodKey(o.id)&&typeof o.name==='string'&&Array.isArray(o.menu)&&o.menu.every(m=>foodKey(m.id)&&typeof m.name==='string'&&m.price!==null&&m.price!==''&&Number.isFinite(Number(m.price))&&Number(m.price)>=0&&Array.isArray(m.option_groups)&&m.option_groups.every(g=>foodKey(g.id)&&typeof g.name==='string'&&Number.isInteger(Number(g.min_select))&&Number.isInteger(Number(g.max_select))&&Number(g.min_select)>=0&&Number(g.max_select)>=Number(g.min_select)&&Array.isArray(g.choices)&&g.choices.every(c=>foodKey(c.id)&&typeof c.name==='string'&&Number.isFinite(Number(c.price_delta))))));
}
function currentManualFood(){
 const d=manualFoodDraft;if(!d||d.seq!==A._modalSequence)throw Error(T('अनुरोध फिर खोलें।','Reopen the food request.'));
 A.assertCurrent(d.scope);requireManualFood(d.id);return d;
}
function manualFoodModal(d,options){A.modal(options);d.seq=A._modalSequence;}
function manualFoodMoney(n){return '₹'+Number(n).toFixed(2);}
function manualFoodCart(d){
 const out=d.outlets.find(o=>o.id===d.outlet);
 if(!out)throw Error('Menu unavailable.');
 const rows=d.lines.map((l,i)=>{const m=out.menu.find(x=>x.id===l.menu_item_id),choices=m.option_groups.flatMap(g=>g.choices).filter(c=>l.option_choice_ids.includes(c.id));return '<div class="record"><div class="record-main"><strong>'+e(l.quantity)+' × '+e(m.name)+'</strong><small>'+e(choices.map(c=>c.name).join(', '))+'</small></div>'+'<div class="actions">'+b('−','h-manual-food-quantity',{i,delta:-1},'secondary')+b('+','h-manual-food-quantity',{i,delta:1},'secondary')+b(T('हटाएँ','Remove'),'h-manual-food-remove',{i},'ghost')+'</div></div>';}).join('');
 const outletButtons=d.lines.length||d.outlets.length===1?'':d.outlets.map(o=>b(o.name,'h-manual-food-outlet',{id:o.id},o.id===d.outlet?'primary':'secondary')).join('');
 const menu=out.menu.length?'<form data-form="h-manual-food-pick">'+field(T('खाना चुनें','Select item'),'item',out.menu[0].id,{type:'select',required:true,options:out.menu.map(m=>({value:m.id,label:m.name+' · '+manualFoodMoney(m.price)}))})+'<div class="form-actions"><button type="submit" class="btn primary">'+e(T('चुनें','Choose'))+'</button></div></form>':A.note(T('यहाँ उपलब्ध खाना नहीं है।','No eligible items at this outlet.'),'warning');
 manualFoodModal(d,{title:T('कमरे का खाना दर्ज करें','Enter room food request'),subtitle:T('कमरा ','Room ')+roomLabel(stay(d.id).roomId)+' · '+out.name,body:A.note(T('यह केवल खाने का अनुरोध है। Delivery पूरी होने पर ही bill में charge जुड़ता है।','This is a food request only. The folio charge is posted only after fulfillment.'))+(outletButtons?'<div class="actions">'+outletButtons+'</div>':'')+menu+A.panel(T('चुना हुआ खाना','Selected food'),rows||'<p>'+e(T('अभी कुछ नहीं चुना।','No items selected.'))+'</p>'),footer:(d.lines.length?b(T('रकम जाँचें','Review price'),'h-manual-food-quote',{},'primary'):'')+b(T('वापस','Back'),'close-modal',{},'secondary')});
}
function manualFoodItem(d,item){
 const out=d.outlets.find(o=>o.id===d.outlet),m=out?.menu.find(x=>x.id===item);if(!m)throw Error('Menu item unavailable.');
 const groups=m.option_groups.map(g=>'<fieldset><legend>'+e(g.name)+' ('+e(g.min_select)+'–'+e(g.max_select)+')</legend>'+g.choices.map(c=>'<label class="check-row"><input type="checkbox" name="choices" value="'+e(c.id)+'"><span>'+e(c.name)+' · '+e(manualFoodMoney(c.price_delta))+'</span></label>').join('')+'</fieldset>').join('');
 manualFoodModal(d,{title:m.name,body:'<form data-form="h-manual-food-add"><input type="hidden" name="item" value="'+e(m.id)+'">'+field(T('मात्रा','Quantity'),'quantity',1,{type:'number',min:1,max:20,step:1,required:true})+groups+'<div class="form-actions">'+b(T('वापस','Back'),'h-manual-food-cart',{},'secondary')+'<button type="submit" class="btn primary">'+e(T('जोड़ें','Add'))+'</button></div></form>'});
}
actionHotel('h-manual-food-room','hotel_rooms',()=>{
 if(!manualFoodAccess())throw Error('Reception permission required.');
 if(A.manualFoodPending())throw Error(T('पहले पुराने अनुरोध की जाँच करें।','Check the previous request first.'));
 const rows=H.stays.filter(canManualFood);A.modal({title:T('किस कमरे का खाना?','Food for which room?'),body:rows.map(s=>'<div class="record"><strong>'+e(T('कमरा ','Room ')+roomLabel(s.roomId))+'</strong>'+b(T('खोलें','Open'),'h-manual-food-open',{id:s.id},'primary')+'</div>').join('')||A.note(T('चालू ठहराव नहीं मिला।','No active stay.'))});
});
actionHotel('h-manual-food-open','hotel_rooms',async({id})=>{
 requireManualFood(id);if(A.manualFoodPending())throw Error(T('पहले पुराने अनुरोध की जाँच करें।','Check the previous request first.'));
 const scope=A.scope();A.modal({title:T('खाना दर्ज करें','Enter food request'),body:A.note(T('मेनू पढ़ रहे हैं…','Reading menu…'))});
 const seq=A._modalSequence,data=await A.rpc('bite_guest_food_manual_menu_v1',{p_property:scope.propertyId,p_stay:id});
 A.assertCurrent(scope);if(seq!==A._modalSequence)return;requireManualFood(id);
 if(!foodMenuValid(data?.outlets))throw Error(T('मेनू की पुष्टि नहीं हुई।','Menu could not be verified.'));
 const outlets=data.outlets.filter(o=>o.menu.length>0);
 if(!outlets.length)return A.unavailable(T('खाना उपलब्ध नहीं','Food unavailable'),T('इस property का कोई अधिकृत room-service menu उपलब्ध नहीं है।','No authorized room-service menu is available for this property.'));
 manualFoodDraft={id,scope,seq,outlets,outlet:outlets[0].id,lines:[],quote:null,reading:false};manualFoodCart(manualFoodDraft);
});
actionHotel('h-manual-food-cart','hotel_rooms',()=>{const d=currentManualFood();d.quote=null;manualFoodCart(d);});
actionHotel('h-manual-food-outlet','hotel_rooms',({id})=>{const d=currentManualFood();if(d.lines.length||!d.outlets.some(o=>o.id===id))throw Error('Clear the cart before changing outlet.');d.outlet=id;d.quote=null;manualFoodCart(d);});
formHotel('h-manual-food-pick','hotel_rooms',v=>manualFoodItem(currentManualFood(),v.item));
formHotel('h-manual-food-add','hotel_rooms',v=>{
 const d=currentManualFood(),m=d.outlets.find(o=>o.id===d.outlet)?.menu.find(x=>x.id===v.item),quantity=Number(v.quantity);
 const choices=v.choices===undefined?[]:Array.isArray(v.choices)?v.choices:[v.choices];
 if(!m||!Number.isInteger(quantity)||quantity<1||quantity>20||choices.some(x=>!foodKey(x))||new Set(choices).size!==choices.length)throw Error(T('सही खाना और मात्रा चुनें।','Select a valid item and quantity.'));
 const allowed=new Set(m.option_groups.flatMap(g=>g.choices.map(c=>c.id)));
 if(choices.some(x=>!allowed.has(x)))throw Error('Invalid option.');
 for(const g of m.option_groups){const n=choices.filter(x=>g.choices.some(c=>c.id===x)).length;if(n<Number(g.min_select)||n>Number(g.max_select))throw Error(T('सही विकल्प चुनें: ','Review options: ')+g.name);}
 const normalized=choices.slice().sort(),line={menu_item_id:m.id,quantity,option_choice_ids:normalized,note:''},i=d.lines.findIndex(l=>l.menu_item_id===m.id&&JSON.stringify(l.option_choice_ids)===JSON.stringify(normalized));
 if(i>=0){if(d.lines[i].quantity+quantity>20)throw Error(T('मात्रा अधिकतम 20।','Maximum quantity is 20.'));d.lines[i]={...d.lines[i],quantity:d.lines[i].quantity+quantity};}
 else{if(d.lines.length>=30)throw Error('Review the current cart first.');d.lines.push(line);}
 d.quote=null;manualFoodCart(d);
});
actionHotel('h-manual-food-quantity','hotel_rooms',({i,delta})=>{
 const d=currentManualFood();
 if(!Number.isInteger(i)||i<0||i>=d.lines.length||![-1,1].includes(delta))throw Error('Invalid selection.');
 const quantity=d.lines[i].quantity+delta;
 if(quantity<1||quantity>20)throw Error(T('मात्रा 1 से 20 तक रखें। हटाने के लिए हटाएँ चुनें।','Keep quantity between 1 and 20. Use Remove to delete the item.'));
 d.lines[i]={...d.lines[i],quantity};d.quote=null;manualFoodCart(d);
});
actionHotel('h-manual-food-remove','hotel_rooms',({i})=>{const d=currentManualFood();if(!Number.isInteger(i)||i<0||i>=d.lines.length)throw Error('Invalid selection.');d.lines.splice(i,1);d.quote=null;manualFoodCart(d);});
actionHotel('h-manual-food-quote','hotel_rooms',async()=>{
 const d=currentManualFood();if(!d.lines.length||d.reading)return;if(A.manualFoodPending())throw Error(T('पहले पुराने अनुरोध की जाँच करें।','Check the previous request first.'));
 const seq=d.seq,lines=JSON.parse(JSON.stringify(d.lines));d.reading=true;
 try{const q=await A.rpc('bite_guest_food_manual_quote_v1',{p_property:d.scope.propertyId,p_stay:d.id,p_restaurant:d.outlet,p_lines:lines});
 A.assertCurrent(d.scope);if(seq!==A._modalSequence||manualFoodDraft!==d)return;requireManualFood(d.id);
 if(JSON.stringify(lines)!==JSON.stringify(d.lines))return;
 if(q?.status!=='quote_only'||!Array.isArray(q.lines)||!q.lines.length||!/^[a-f0-9]{32}$/.test(q.quote_token||'')||!Number.isFinite(Number(q.food_subtotal))||Number(q.food_subtotal)<=0)throw Error(T('रकम की पुष्टि नहीं हुई।','Price could not be verified.'));
 d.quote={stay:d.id,restaurant:d.outlet,lines,quoteToken:q.quote_token};
 manualFoodModal(d,{title:T('खाने की अंतिम जाँच','Review food request'),subtitle:T('कमरा ','Room ')+roomLabel(stay(d.id).roomId),body:'<ul class="h-service-items">'+q.lines.map(l=>'<li>'+e(l.quantity)+' × '+e(l.item_name)+(Array.isArray(l.options)&&l.options.length?'<small> · '+e(l.options.map(o=>o.name).join(', '))+'</small>':'')+'</li>').join('')+'</ul><p><strong>'+e(T('Server से पुष्टि की गई खाने की रकम','Server-reviewed food subtotal'))+': '+e(manualFoodMoney(q.food_subtotal))+'</strong></p>'+A.note(T('यह final bill नहीं है। लागू tax और charge fulfillment पर जुड़ेंगे।','Not a final bill. Applicable tax and charge are posted at fulfillment.')),footer:b(T('अनुरोध दर्ज करें','Record request'),'h-manual-food-submit',{},'primary')+b(T('बदलें','Edit'),'h-manual-food-cart',{},'secondary')+b(T('पिछला अनुरोध जाँचें','Check previous request'),'h-manual-food-retry',{},'ghost')});
 }finally{d.reading=false;}
});
actionHotel('h-manual-food-submit','hotel_rooms',()=>{
 const d=currentManualFood();if(!d.quote)throw Error('Review current price first.');
 return mutation('manual-room-food',()=>A.manualFoodSend(d.quote),T('अनुरोध की स्थिति की पुष्टि हुई।','Food request status confirmed.'));
});
actionHotel('h-manual-food-retry','hotel_rooms',()=>{
 if(!manualFoodAccess())throw Error('Reception permission required.');
 const p=A.manualFoodPending();if(!p)throw Error(T('इस device पर कोई लंबित अनुरोध नहीं है।','No unresolved request on this device.'));
 return confirmHotel({title:T('उसी अनुरोध की जाँच करें?','Check the same request?'),body:A.note(T('पहले server पर पुराना अनुरोध खोजेंगे। नहीं मिला तो उसी ID और details से फिर कोशिश होगी। नया order नहीं बनेगा।','First check the server for the original request. If absent, retry the identical request ID and details, never a fresh order.')),label:T('जाँचें / retry','Check / retry'),onConfirm:()=>mutation('manual-room-food',()=>A.manualFoodSend(),T('अनुरोध की स्थिति की पुष्टि हुई।','Food request status confirmed.'))});
});

function currentGuestFood(id,status){
 const row=guestFoodRows.find(x=>x.id===id);
 if(!row||row.status!==status)throw Error(T('अनुरोध बदल गया। सूची दोबारा खोलें।','Request changed. Reload the queue.'));
 return row;
}
async function guestFoodCommand(id,status,action,reason=''){
 const scope=A.scope();currentGuestFood(id,status);
 const result=await A.rpc('bite_guest_food_staff_v1',{p_property:scope.propertyId,p_task:id,p_action:action,p_expected:status,p_reason:reason});
 A.assertCurrent(scope);
 const expected=({accept:'in_progress',ready:'ready',fulfill:'completed',reject:'cancelled'})[action];
 if(result?.id!==id||result.status!==expected||(action==='fulfill'&&result.posted!==true))throw Error('Guest food action not confirmed');
 return result;
}
actionHotel('h-guest-food-next','room_service_work',({id,status})=>{
 currentGuestFood(id,status);
 const action=({requested:'accept',in_progress:'ready',ready:'fulfill'})[status];
 if(!action)throw Error('Invalid guest food action');
 const run=()=>mutation('guest-food:'+id,()=>guestFoodCommand(id,status,action),T('अनुरोध अपडेट हुआ।','Request updated.'));
 return action==='fulfill'?confirmHotel({title:T('खाना दे दिया और bill जोड़ें?','Confirm delivery and post to folio?'),body:A.note(T('सफल होने पर एक ही room charge बनेगा।','A successful fulfillment posts exactly one room charge.')),label:T('दे दिया','Confirm delivery'),onConfirm:run}):run();
});
actionHotel('h-guest-food-reject','room_service_work',({id,status})=>{
 currentGuestFood(id,status);
 modalForm(T('खाने का अनुरोध अस्वीकार करें','Reject food request'),'h-guest-food-reject-save',field(T('कारण','Reason'),'reason','',{required:true,minlength:3,maxlength:250}),{id,status},T('अस्वीकार करें','Reject request'));
});
formHotel('h-guest-food-reject-save','room_service_work',v=>{
 currentGuestFood(v.id,v.status);const reason=String(v.reason||'').trim();
 if(reason.length<3||reason.length>250)throw Error('Enter a rejection reason');
 return mutation('guest-food:'+v.id,()=>guestFoodCommand(v.id,v.status,'reject',reason),T('अनुरोध अस्वीकार हुआ।','Request rejected.'));
});
actionHotel('h-service-next','room_service_work',({id})=>mutation('service-next',()=>proCommand('service_next',{id}),'Room-service status दर्ज हुआ।'));
A.hotelRooms=()=>H.stays.filter(s=>s.status==='inhouse'&&s.folioId).map(s=>({id:s.roomId,roomId:s.roomId,stayId:s.id,folioId:s.folioId,label:T('कमरा ','Room ')+roomLabel(s.roomId),number:roomLabel(s.roomId),guestName:stayGuestName(s)}));
A.hotelFolio=({roomId,stayId,folioId}={})=>{const s=H.stays.find(s=>(!stayId||s.id===stayId)&&(!folioId||s.folioId===folioId)&&(!roomId||s.roomId===roomId)&&(stayId||folioId||s.status==='inhouse'));if(!s)throw Error('वर्तमान property में room folio उपलब्ध नहीं है।');H.selectedStay=s.id;return A.go('hotel-folio',{id:s.id});};
actionHotel('h-food','room_charge',({roomId})=>{const target=A.hotelRooms().find(x=>x.roomId===roomId);if(!target)throw Error('इस कमरे का चालू folio नहीं मिला।');if(!A.startPOS)throw Error('Restaurant POS अभी उपलब्ध नहीं है।');return A.startPOS({...target,channel:'room-service'});});
actionHotel('h-food-select','room_charge',()=>{const targets=A.hotelRooms();A.modal({title:'किस कमरे का खाना?',body:targets.length?targets.map(x=>`<div class="record"><div class="record-main"><strong>${e(x.label)}</strong><small>${e(x.guestName)}</small></div>${b('POS खोलें','h-food',{roomId:x.roomId},'primary')}</div>`).join(''):A.empty('कोई चालू room folio नहीं','चेक-इन के बाद room POS इस्तेमाल करें।')});});
const canHistorical=()=>['owner','manager'].includes(A.scope().role)&&A.can('perm:guest_register');
const canCorrectHistory=x=>!!x&&A.scope().role==='owner'&&canHistorical()&&canHotelFinance()&&Number.isInteger(x.correction_revision)&&!['import_batch','import_line','import_source','import_ref','pos_import_batch','pos_import_line','pos_import_source','pos_import_ref'].some(k=>Object.prototype.hasOwnProperty.call(x.guest_details||{},k));
function historicRows(){const f=H.filters,q=String(f.registerQuery||'').toLowerCase(),roomFilter=A.p.roomId?roomLabel(A.p.roomId):null;return(source.historical||[]).filter(x=>(!f.registerFrom||x.departure_date>=f.registerFrom)&&(!f.registerTo||x.record_date<=f.registerTo)&&(!roomFilter||x.room_number===roomFilter)&&(!q||[x.customer_name,x.customer_phone,x.room_number,x.guest_details?.address].join(' ').toLowerCase().includes(q)));}
function historySection(){if(!canHistorical())return '';const rows=historicRows();return A.panel('पुराने register से दर्ज रिकॉर्ड',A.note('मूल पुराने register की सहेजी प्रतियाँ। ये live stay, नई receipt, occupancy या tax invoice नहीं बनातीं।')+`<div class="h-record-table">${rows.map(x=>`<article class="h-record"><div><div class="record-title">${e(x.customer_name)}</div><div class="record-meta">कमरा ${e(x.room_number)} · ${e(x.guest_details?.original_serial||x.id)}</div></div><div class="h-record-dates"><div class="small">${A.date(x.record_date)} → ${A.date(x.departure_date)}</div><div class="record-meta">${e(x.guest_count||'—')} मेहमान · पुराना register</div></div>${canHotelFinance()?`<div class="h-record-balance"><strong>${m(moneyCents(x.amount))}</strong><small>मूल bill · मिला ${m(moneyCents(x.received_amount))}</small></div>`:''}<div class="actions">${b('रिकॉर्ड खोलें','h-history-detail',{id:x.id},'secondary')}</div></article>`).join('')}</div>${!rows.length?A.empty('इस अवधि में पुराना record नहीं','तारीख का filter बदलें या पूरा पुराना register देखें।'):''}`,b('सभी पुराने दिन','h-history-all',{},'ghost')+b('पुराना register CSV','h-history-export',{},'secondary','download')+(canHotelFinance()&&A.can('perm:guest_entry')?b('पुराना room record जोड़ें','h-history-add',{},'primary','plus'):''));}
actionHotel('h-history-all','guest_register',()=>{H.filters.registerFrom='';H.filters.registerTo=A.today;H.filters.registerQuery='';A.refresh();});
actionHotel('h-history-detail','guest_register',({id})=>{if(!canHistorical())throw Error('पुराने register की अनुमति नहीं है।');const x=(source.historical||[]).find(x=>x.id===id);if(!x)throw Error('पुराना record उपलब्ध नहीं है।');const g=x.guest_details||{};A.modal({title:'मूल पुराना room record',wide:true,body:A.note('Historical reference · नई live receipt या issued invoice नहीं।')+`<div class="h-detail-cells">${cell('मेहमान',e(x.customer_name))}${cell('फोन',e(x.customer_phone||'—'))}${cell('कमरा',e(x.room_number))}${cell('मेहमानों की संख्या',e(x.guest_count||'—'))}${cell('आगमन',A.date(x.record_date)+(g.arrival_time?' · '+e(g.arrival_time):''))}${cell('प्रस्थान',A.date(x.departure_date)+(g.departure_time?' · '+e(g.departure_time):''))}${cell('मूल register serial',e(g.original_serial||'—'))}${cell('पता',e(g.address||'—'))}${cell('देश',e(g.country||'—'))}${cell('Masked ID',e([g.id_type,g.id_last4?'•••• '+g.id_last4:''].filter(Boolean).join(' · ')||'—'))}${cell('कहाँ से आए',e(g.arrived_from||'—'))}${cell('अगला गंतव्य',e(g.next_destination||'—'))}${cell('नोट / स्रोत',e(x.notes||'—'))}${cell('दर्ज करने की तारीख',A.date(x.recorded_at))}</div>`+(canHotelFinance()?`<div class="h-review-block">${reviewRow('मूल bill',m(moneyCents(x.amount)))}${reviewRow('मूल register में मिला',m(moneyCents(x.received_amount)))}${reviewRow('मिलने की तारीख',x.received_date?A.date(x.received_date):'मूल record में नहीं दी गई')}${reviewRow('मूल तरीका',e(x.payment_method||'—'))}</div>`:'')+(canCorrectHistory(x)?`<div class="actions">${b('बदलें / Edit','h-history-correct',{id,action:'edit'},'secondary')}${b('हटाएँ / Void','h-history-correct',{id,action:'void'},'danger','trash')}</div>`:'')});});
actionHotel('h-history-correct','guest_register',({id,action})=>{const x=(source.historical||[]).find(y=>y.id===id);if(!canCorrectHistory(x)||!['edit','void'].includes(action))throw Error('Current owner reference correction unavailable');modalForm(action==='edit'?'पुराना रिकॉर्ड बदलें':'गलत पुराना रिकॉर्ड हटाएँ','h-history-correct-save',A.note('Only the reference snapshot changes. Original details and reason remain in private audit; no live booking, sale, invoice or payment is changed.')+(action==='edit'?field('Guest / name','name',x.customer_name,{required:true,maxlength:120})+field('Phone','phone',x.customer_phone,{maxlength:24})+field('Reference note','note',x.notes,{type:'textarea',maxlength:500}):A.note('The mistaken reference will leave the active register and reports; its original request cannot be replayed.'))+field('Correction reason','reason','',{type:'textarea',required:true,minlength:3,maxlength:500})+'<label class="check-row"><input type="checkbox" name="confirmed" value="yes" required> Confirm reference correction</label>',{id,action,revision:x.correction_revision},action==='edit'?'सहेजें':'हटाएँ');});
formHotel('h-history-correct-save','guest_register',async(v,form,scope)=>{const x=(source.historical||[]).find(y=>y.id===v.id);if(!canCorrectHistory(x)||!['edit','void'].includes(v.action)||String(v.revision)!==String(x.correction_revision)||v.confirmed!=='yes'||String(v.reason||'').trim().length<3)throw Error('Review the current reference and confirm a reason');const payload={p_kind:'room',p_scope:scope.propertyId,p_id:x.id,p_action:v.action,p_expected_revision:x.correction_revision,p_reason:v.reason,p_changes:v.action==='edit'?{customer_name:v.name,customer_phone:v.phone||'',notes:v.note||''}:{},p_confirm:true};return mutation('historical-correction:'+x.id,()=>A.idempotent('hotel:historical-correction:'+x.id,payload,async request=>{const result=await A.rpc('bite_historical_reference_correction',{...payload,p_request:request});if(result?.id!==x.id||result.action!==v.action||result.reference_only!==true||result.payment_changed!==false)throw Error('Reference correction not confirmed');return result;}),'Reference correction recorded; original retained.');});
actionHotel('h-history-add','guest_entry',()=>{if(!canHistorical()||!canHotelFinance())throw Error('Owner / manager को Guest register और Folio अनुमति चाहिए।');modalForm('पुराना room register जोड़ें','h-history-save',A.note('केवल पूरा हो चुका पुराना ठहराव लिखें। Original bill और received amount भरें; नई live occupancy, receipt या invoice नहीं बनेगी।','warning')+`<div class="form-grid">${field('मूल guest name','name','',{required:true,maxlength:120})}${field('फोन · अगर दर्ज है','phone','',{type:'tel',maxlength:24})}${field('पुराने register का कमरा','roomNumber','',{required:true,maxlength:60})}${field('मेहमानों की संख्या','people',1,{type:'number',min:1,max:200,required:true})}${field('आगमन की तारीख','arrival','',{type:'date',min:'2000-01-01',max:addDays(day,-1),required:true})}${field('पूरा हुआ checkout','departure','',{type:'date',min:'2000-01-01',max:day,required:true})}${field('मूल आगमन समय · उसी दिन के लिए जरूरी','arrivalTime','',{type:'time'})}${field('मूल प्रस्थान समय · उसी दिन के लिए जरूरी','departureTime','',{type:'time'})}${field('मूल register serial','serial','',{maxlength:120})}${field('देश / nationality','country','',{maxlength:60})}${field('मूल पता','address','',{type:'textarea',maxlength:500})}${field('ID प्रकार · अगर दर्ज है','idType','',{maxlength:40})}${field('केवल अंतिम 4 ID अक्षर','idLast4','',{maxlength:4,pattern:'[A-Za-z0-9]{0,4}'})}${field('कहाँ से आए','arrivedFrom','',{maxlength:120})}${field('अगला गंतव्य','nextDestination','',{maxlength:120})}${field('मूल bill ₹','amount','',{type:'number',min:0,step:'0.01',required:true})}${field('मूल register में मिला ₹','received','',{type:'number',min:0,step:'0.01',required:true})}${field('वास्तव में मिलने की तारीख','receivedDate','',{type:'date',min:'2000-01-01',max:day})}${field('मूल payment तरीका','method','',{type:'select',options:[{value:'',label:'तरीका चुनें'},...methodOptions(),{value:'other',label:'Other'}]})}${field('रिकॉर्ड का स्रोत / नोट','reason','',{type:'textarea',rows:3,required:true,maxlength:500,className:'span-2'})}</div>`,{},'मूल विवरण की जाँच');});
formHotel('h-history-save','guest_entry',async(v,form,scope)=>{if(!canHistorical()||!canHotelFinance())throw Error('Owner / manager को Guest register और Folio अनुमति चाहिए।');if(!String(v.amount??'').trim()||!String(v.received??'').trim())throw Error('मूल bill और मिली रकम भरें; सच में zero हो तभी 0 लिखें।');const amount=amountInput(v.amount),received=amountInput(v.received),people=Number(v.people);if(!v.arrival||!v.departure||v.arrival<'2000-01-01'||v.arrival>=day||v.departure<v.arrival||v.departure>day)throw Error('आगमन पुरानी तारीख और checkout उसी तारीख या उसके बाद, आज तक होना चाहिए।');const historicalTime=x=>/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(x||'');if((v.arrivalTime&&!historicalTime(v.arrivalTime))||(v.departureTime&&!historicalTime(v.departureTime)))throw Error('मूल समय 24 घंटे के प्रारूप में भरें।');if(v.arrival===v.departure&&(!historicalTime(v.arrivalTime)||!historicalTime(v.departureTime)||v.departureTime<=v.arrivalTime))throw Error('उसी दिन के पुराने ठहराव में वास्तविक आगमन और उसके बाद का प्रस्थान समय भरें।');if(!Number.isInteger(people)||people<1||people>200)throw Error('मेहमानों की सही संख्या भरें।');if(received>amount)throw Error('मिला पैसा मूल bill से अधिक नहीं हो सकता।');if(received>0&&(!v.receivedDate||v.receivedDate>day||!v.method))throw Error('मिले पैसे की वास्तविक तारीख और तरीका भरें।');if(v.arrival===v.departure){const sequence=A._modalSequence;let ready;try{ready=await A.rpc('bite_historical_same_day_ready',{p_property:scope.propertyId});}catch{throw Error('Same-day पुराने रिकॉर्ड की server सुविधा अभी उपलब्ध नहीं है। मूल तारीखें बदलें नहीं।');}A.assertCurrent(scope);if(A._modalSequence!==sequence)return false;if(ready?.version!==1||ready.property_id!==scope.propertyId||ready.same_day!==true||ready.professional_ready!==true)throw Error('Same-day पुराने रिकॉर्ड की server सुविधा अभी उपलब्ध नहीं है। मूल तारीखें बदलें नहीं।');}const payload={record_date:v.arrival,departure_date:v.departure,room_number:v.roomNumber,customer_name:v.name,customer_phone:v.phone,guest_count:people,amount,received_amount:received,received_date:received?v.receivedDate:null,payment_method:received?serverMethod(v.method):null,guest_details:{original_serial:v.serial,country:v.country,address:v.address,id_type:v.idType,id_last4:v.idLast4,arrived_from:v.arrivedFrom,next_destination:v.nextDestination,arrival_time:v.arrivalTime||'',departure_time:v.departureTime||''},reason:v.reason};return confirmHotel({title:'पुराना record सुरक्षित करें?',body:`<div class="h-review-block">${reviewRow('मेहमान',e(v.name))}${reviewRow('कमरा',e(v.roomNumber))}${reviewRow('पुरानी अवधि',A.date(v.arrival)+(v.arrivalTime?' '+v.arrivalTime:'')+' → '+A.date(v.departure)+(v.departureTime?' '+v.departureTime:''))}${reviewRow('मूल bill',m(Math.round(amount*100)))}${reviewRow('मूल register में मिला',m(Math.round(received*100)))}</div>`+A.note('Save होने के बाद यह मूल register snapshot edit/delete नहीं होगा।'),label:'पुराना record सेव करें',onConfirm:()=>mutation('historical-room',()=>proCommand('historical_room',payload),'पुराना register record सेव हुआ।',{close:true}).then(result=>{if(result){H.filters.registerFrom=v.arrival;H.filters.registerTo=v.departure;A.refresh();}return result;})});});
actionHotel('h-history-export','guest_register',()=>{if(!canHistorical())throw Error('पुराने register की अनुमति नहीं है।');const finance=canHotelFinance(),rows=historicRows(),headers=['Record ID','Original serial','Guest','Phone','Room','Arrival','Arrival time','Departure','Departure time','People','Record type',...(finance?['Original bill','Original received','Received date','Original method']:[])];A.download('bite-historical-room-register-'+day+'.csv',A.csv([headers,...rows.map(x=>[x.id,x.guest_details?.original_serial||'',x.customer_name,x.customer_phone,x.room_number,x.record_date,x.guest_details?.arrival_time||'',x.departure_date,x.guest_details?.departure_time||'',x.guest_count,'Historical register only',...(finance?[x.amount,x.received_amount,x.received_date||'',x.payment_method||'']:[])])]));A.toast(rows.length+' पुराने register records डाउनलोड हुए।');});

actionHotel('h-business-day',null,()=>A.modal({title:'11AM business-day सीमा',body:`<div class="h-total-hero"><small>वर्तमान business day</small><strong>${A.date(dayOf(source.server_time||new Date().toISOString()))}</strong></div>${A.note('Timestamp वाले cash / receipt events Asia/Kolkata में सुबह 11:00 से अगले दिन 10:59 तक उसी business day में जुड़ते हैं। पहले के locked calendar-day records की सुरक्षा भी कायम है। वास्तविक समय या ledger बदलने का कोई preview control यहाँ नहीं है।')}`}));
// Exact reference's clock mutation controls are deliberately not registered in production.
actionHotel('h-payer-release','checkout',({id,payer})=>{const s=requiredStay(id);modalForm('Payer allocation वापस मुख्य folio में','h-payer-release-save',A.note('Charges और receipts के मूल records नहीं बदलेंगे। पुराने allocation की audit जानकारी रहेगी।')+field('Allocation खोलने का कारण','reason','',{required:true}),{id,payer},'Allocation वापस करें');});
formHotel('h-payer-release-save','checkout',v=>{const s=requiredStay(v.id);return mutation('payer-release',()=>proCommand('payer_reset',{folio_id:s.folioId,payer_id:v.payer,reason:v.reason}),'Allocation मुख्य folio में वापस आया।').then(result=>{if(result)H.folioPayer='all';return result;});});
const originalStart=A.actions['h-start'];
async function beginStay(...args){permission('guest_entry');for(const item of fileDrafts.values()){if(item.url){root.URL.revokeObjectURL(item.url);urls.delete(item.url);}}fileDrafts.clear();return originalStart(...args);}
A.on('h-start',async(args={},...rest)=>{
 const id=args.bookingId;
 if(id&&hasReadyPrecheck(stay(id))){
   return A.actions['h-pc']({id,op:'prefill',rev:pcRows[id].revision});
 }
 return beginStay(args,...rest);
},'perm:guest_entry');
const actionPermissions={
 'h-start':'guest_entry','h-draft-change':'guest_entry','h-draft-room':'guest_entry','h-checkin-back':'guest_entry','h-repeat-guest':'guest_entry','h-repeat-search':'guest_entry',
 'h-group-booking-new':'reservation_entry','h-booking-welcome':'reservations','h-booking-advance-receipt':'folios','h-booking-advance-print':'folios','h-booking-advance-copy':'folios','h-booking-new':'reservation_entry','h-booking-edit':'stay_manage','h-booking-copy':'reservations','h-booking-download':'reservations','h-booking-summary':'reservations',
 'h-room-note':'housekeeping_work','h-room-status':'housekeeping_work','h-amend':'stay_manage','h-move':'stay_manage','h-extra':'room_charge','h-charge-void':'discount',
 'h-receipt':'folios','h-split':'checkout','h-checkout-start':'checkout','h-checkout-pick':'checkout','h-checkout-deposit':'checkout','h-checkout-method':'checkout',
 'h-guest-note':'guest_entry','h-register-export':'guest_register','h-folio-export':'folios','h-service-detail':'room_service'
};
for(const [id,perm]of Object.entries(actionPermissions)){const original=A.actions[id];if(original)A.on(id,async(...args)=>{permission(perm);return original(...args);},'perm:'+perm);}
// Role checks also guard direct/stale callbacks, not only rendered controls.
const financeActions=new Set(['h-booking-advance-receipt','h-booking-advance-print','h-booking-advance-copy','h-open-folio','h-extra','h-charge-edit','h-charge-void','h-tx-detail','h-receipt','h-receipt-download','h-split','h-payment','h-refund','h-deposit','h-checkout-start','h-invoice','h-invoice-open','h-invoice-print','h-invoice-share','h-invoice-copy','h-invoice-download','h-invoice-pdf','h-invoice-whatsapp','h-invoice-share-phone','h-folio-export','h-pending-list','h-pending-receipt','h-policy-review','h-payer-release']);
for(const id of financeActions){const previous=A.actions[id];if(previous){const meta=A._actionMeta?.[id];A.on(id,async(...args)=>{if(!canHotelFinance())throw Error('Folio access अब उपलब्ध नहीं है।');return previous(...args);},meta?.required||'perm:folios');}}
// Permission-aware button removal preserves reference positioning without leaking controls.
for(const [id,route]of Object.entries(A.routes)){if(!routes.some(x=>x[0]===id))continue;const render=route.render;route.render=(...args)=>{if(A.ready&&!A.ready('hotel'))return A.note('Hotel के सत्यापित records पढ़े जा रहे हैं…');if(['guest-bills','hotel-folio','checkout','hotel-invoice'].includes(id)&&!canHotelFinance())return A.empty('Folio की अनुमति नहीं है','Owner से वर्तमान property की अनुमति जाँचें।');if((id==='hotel-stay'||id==='hotel-folio'||id==='reservation-detail')&&!currentStay())return emptyStay();let html=render(...args);if(id==='hotel-history')html+=historySection();html=html.replace(/<button\b[^>]*data-act="([^"]+)"[^>]*>[\s\S]*?<\/button>/g,(tag,action)=>{const perm=actionPermissions[action]||A._actionMeta?.[action]?.required?.replace(/^perm:/,'');if(perm&&!A.can('perm:'+perm))return '';if(financeActions.has(action)&&!canHotelFinance())return '';return tag;});if(id==='hotel-folio'){const s=currentStay();if(H.folioPayer&&H.folioPayer!=='all'&&H.folioPayer!=='main'&&A.can('perm:checkout'))html=b('इस payer का allocation वापस मुख्य folio में','h-payer-release',{id:s.id,payer:H.folioPayer},'ghost')+html;if(s?.totals?.pending>0)html=A.note(m(s.totals.pending)+' receipt / security verification बाकी है।','warning')+b('Pending जाँचें','h-pending-list',{id:s.id},'secondary')+html;const q=source.checkout_quotes?.[s?.id];if(q&&(Number(q.early_credit)>0||Number(q.late_fee)>0))html=b('Early / late checkout policy जाँचें','h-policy-review',{id:s.id},'secondary')+html;}if(id==='hotel-stay'&&currentStay())html+=`<div class="actions">${A.can('perm:guest_entry')?b('इस stay का register सुधारें','h-stay-guest-edit',{id:currentStay().id},'secondary'):''}${stayCorrections(currentStay())}</div>`;return html;};}
// Departure review shares the authenticated hotel workspace. All timestamps, rent and decisions
// are rechecked on the server. No local stay ledger and no background checkout.
const deskConfig=()=>source.departures;
const deskInfo=s=>deskConfig()?.rooms?.[s.id];
const checkoutDefault=()=>String(deskConfig()?.checkout||A.s.settings.checkoutTime||'11:00').slice(0,5);
const canDecide=()=>canHotelFinance()&&['owner','manager'].includes(A.scope().role);
const localMinute=n=>new Date(n+19800000).toISOString().slice(0,16);
let clockOffset=0,deskTimer=null,alertState=new Map();
const deskNow=()=>Date.now()+clockOffset;
function departureState(s){
 const x=deskInfo(s),cfg=deskConfig();
 if(!x||s.status!=='inhouse')return null;
 const now=deskNow(),end=Date.parse(s.expected_checkout_at||s.departure+'T'+s.departureTime+'+05:30');
 if(!Number.isFinite(end))return null;
 const late=Math.floor((now-end)/60000),next=Date.parse(x.next),conflict=Number.isFinite(next)&&next<=Math.max(now,end)+Number(x.turnover??30)*60000;
 const code=x.actual?x.event==='unpaid'?'unpaid':'left':x.event==='blocked'?'blocked':conflict?'conflict':x.event==='hold'?'hold':late>=cfg.owner_delay?'owner':late>=0?'late':late>=-30?'soon':late>=-60?'reminder':'scheduled';
 const labels={unpaid:T('बिना भुगतान निकले','Unpaid departure'),left:T('चेकआउट पूरा करें','Finish checkout'),blocked:T('रात का विस्तार रुका','Extension blocked'),conflict:T('अगली बुकिंग जाँचें','Arrival conflict'),hold:T('संपर्क लंबित','Waiting for contact'),owner:T('Owner ध्यान दें','Owner review'),late:T('चेकआउट में देर','Checkout overdue'),soon:T('रिसेप्शन से पुष्टि करें','Confirm with guest'),reminder:T('चेकआउट रिमाइंडर','Checkout reminder'),scheduled:T('तय चेकआउट','Expected checkout')};
 return {x,end,late,code,label:labels[code],conflict,urgent:late>=0||conflict||!!x.actual||code==='blocked'};
}
function departureCard(s){
 const d=departureState(s);if(!d)return '';
 const {x,late,end,urgent,code,label,conflict}=d,canPay=canHotelFinance()&&A.can('perm:checkout'),manager=canDecide(),q=source.checkout_quotes?.[s.id];
 const phone=A.can('perm:guest_register')?String(guest(s.guestId)?.phone||'').replace(/[ ()-]/g,''):'';
 const mins=Math.abs(late),elapsed=mins>=60?Math.floor(mins/60)+'h '+mins%60+'m':mins+'m';
 const time=x.actual?T('वास्तविक प्रस्थान ','Actual departure ')+localMinute(Date.parse(x.actual)).replace('T',' '):late>=0?T('देरी ','Overdue ')+elapsed:T('बाकी ','Due in ')+elapsed;
 const actions=[];
 if(manager&&!x.actual&&!x.locked&&A.can('perm:stay_manage')&&A.can('perm:reservations'))actions.push(b(T('ठहराव बढ़ाएँ','Extend stay'),s.dayUse?'h-amend':'h-decision',{id:s.id,op:'extend'},'primary'));
 if(canPay)actions.push(b(T('चेकआउट करें','Check out now'),'h-checkout-start',{ids:[s.id]},'secondary'));
 if(manager&&canPay&&!x.actual&&!x.locked&&s.departure>=localMinute(deskNow()).slice(0,10))actions.push(b(T('लेट चेकआउट','Late checkout'),'h-decision',{id:s.id,op:'late'},'secondary'));
 if(/^\+?\d{7,15}$/.test(phone))actions.push('<a class="btn secondary" href="tel:'+e(phone)+'">'+e(T('कॉल करें','Call guest'))+'</a>');
 if(manager&&canPay&&!x.actual){
  if(!x.locked)actions.push(b(T('पहले निकल गए','Already left'),'h-decision',{id:s.id,op:'left'},'secondary'));
  if(!x.locked&&due(s)>0)actions.push(b(T('बिना भुगतान निकले · बकाया रखें','Report unpaid departure · keep balance'),'h-decision',{id:s.id,op:'unpaid'},'secondary'));
  if(code!=='hold'&&!x.locked)actions.push(b(T('संपर्क नहीं हुआ','No response'),'h-decision',{id:s.id,op:'hold'},'secondary'));
 }else if(manager&&canPay&&x.actual&&!x.locked)actions.push(b(T('प्रस्थान सुधारें','Undo departure report'),'h-decision',{id:s.id,op:'undo_left'},'secondary'));
 if(canPay&&manager&&q?.quote_hash&&(Number(q.early_credit)>0||Number(q.late_fee)>0))actions.unshift(b(T('शुल्क की समीक्षा','Review charges'),'h-policy-review',{id:s.id},'primary'));
 if(!['room-detail','hotel-stay'].includes(A.view)&&canIssueRoomGuest(s)&&!x.actual&&end>deskNow())actions.push(b(T('नया निजी लिंक','New private link'),'h-smart-room-link',{id:s.id},'secondary'));
 if(canHotelFinance()&&A.view!=='hotel-folio')actions.push(nav(T('बिल खोलें','Open folio'),'hotel-folio',{id:s.id}));
 const visibleName=canHotelFinance()||A.can('perm:guest_register');
 const metrics=canHotelFinance()&&s.totals?[ [T('किराया / रात','Nightly rate'),s.rate],[T('खाना','Food'),charges(s).filter(x=>x.kind==='food').reduce((n,x)=>n+x.amountPaise,0)],[T('भुगतान व एडवांस','Paid & advance'),paid(s)],[T('बाकी','Balance'),due(s)] ]:[];
 return '<article class="dep-card '+(urgent?'dep-warn':'')+'"><div class="dep-top"><b>'+e(roomLabel(s.roomId)+(visibleName?' · '+stayGuestName(s):''))+'</b><strong>'+e(label)+'</strong></div><p>'+e(A.date(s.departure)+' · '+s.departureTime+' · '+time)+'</p>'+
 (x.next?'<p class="dep-arrival">'+e((conflict?T('टकराव · ','Conflict · '):'')+T('अगली बुकिंग ','Next arrival ')+localMinute(Date.parse(x.next)).replace('T',' ')+' · '+(x.turnover??30)+T(' मिनट सफ़ाई',' min cleaning'))+'</p>':'')+
 (x.event==='auto'?A.note(T('रात के ऑडिट में किराया जुड़ा।','Night audit added one night.')):'')+
 (x.actual?A.note(T('कमरा अभी भरा है। बिल की जाँच करके चेकआउट पूरा करें।','Still occupied. Check the bill and complete checkout.'),'warning'):'')+
 (q?.requires_review?A.note(T('पुरानी दर की सीमा पार हुई। दर और वास्तविक प्रस्थान की जाँच करें।','Review the original rate and actual departure before settlement.'),'warning'):'')+
 (metrics.length?'<dl>'+metrics.map(([k,v])=>'<div><dt>'+e(k)+'</dt><dd>'+m(v)+'</dd></div>').join('')+'</dl>':'')+
 '<div class="actions">'+actions.join('')+'</div></article>';
}
function departurePanel(all=false){
 const cfg=deskConfig();if(!cfg)return '';
 const rows=H.stays.map(s=>({s,d:departureState(s)})).filter(r=>r.d&&(all||r.d.code!=='scheduled')).sort((a,b)=>Number(b.d.urgent)-Number(a.d.urgent)||a.d.end-b.d.end);
 const pending=rows.filter(r=>r.d.late>=0).length;
 const controls=nav(all?T('कमरे','Rooms'):T('सभी प्रस्थान','All departures'),'hotel',all?{}:{priority:'late-checkout'})+
 b(T('ताज़ा करें','Refresh'),'h-dep-refresh',{},'secondary')+
 (A.can('settings')&&canHotelFinance()?b(T('चेकआउट नीति','Checkout policy'),'h-dep-policy',{},'secondary'):'')+
 (canDecide()&&A.can('perm:checkout')?b(T('नाइट ऑडिट','Night audit'),'h-dep-review',{},'secondary'):'');
 const body='<section class="dep-desk"><div class="dep-top"><h3>'+e(T('चेकआउट','Departures'))+' · '+pending+' '+e(T('लंबित','overdue'))+'</h3><span>'+e('Auto Extend '+(cfg.auto_extend?'ON':'OFF')+' · '+T('ऑडिट ','Audit ')+cfg.audit_time.slice(0,5))+'</span></div><div class="actions">'+controls+'</div>'+
 (cfg.reviewed_at&&all?'<p>'+e(T('पिछली समीक्षा ','Last review ')+localMinute(Date.parse(cfg.reviewed_at)).replace('T',' '))+'</p>':'')+
 (rows.length?'<div class="dep-rows">'+(all?rows:rows.slice(0,2)).map(r=>departureCard(r.s)).join('')+'</div>':all?A.note(T('कोई चालू ठहराव नहीं।','No active stays.')):'')+
 (!all&&rows.length>2?nav('+'+(rows.length-2)+' '+T('और देखें','more departures'),'hotel',{priority:'late-checkout'}):'')+'</section>';
 return body;
}
function resetDepartureAlerts(){
 root.clearInterval?.(deskTimer);deskTimer=null;alertState.clear();clockOffset=0;
}
function armDepartureAlerts(db){
 if(!db.departures||!Number.isFinite(Date.parse(db.server_time)))return resetDepartureAlerts();
 clockOffset=Date.parse(db.server_time)-Date.now();
 const scope=A.scope();
 const activeKeys=new Set(H.stays.filter(s=>deskInfo(s)).map(s=>s.id+'|'+departureState(s)?.end));
 for(const key of alertState.keys())if(!activeKeys.has(key))alertState.delete(key);
 if(deskTimer!==null)return;
 const pulse=()=>{
  if(!A.current(scope)||loadedScope!==scope.key||!A.ready('hotel')||root.document?.visibilityState==='hidden'||A.busy||A.modalOptions)return;
  let changed=false,notice='';
  for(const s of H.stays){
   const d=departureState(s);if(!d)continue;
   const k=s.id+'|'+d.end;
   if(alertState.get(k)!==d.code){
    if(d.code!=='scheduled')notice=roomLabel(s.roomId)+' · '+d.label;
    changed=true;alertState.set(k,d.code);
   }
  }
  if(notice)A.toast(notice);
  if(!guestServiceEnabled&&A.view==='hotel'&&!document?.activeElement?.matches?.('input,textarea,select')&&(changed||alertState.size)){
   if(changed||deskConfig()?.auto_extend)void A.reload('hotel').catch(()=>{});
   else A.refresh();
  }
 };
 deskTimer=root.setInterval?.(pulse,60000);
}
async function recoverDepartureWrites(db){
 if(!Array.isArray(db.departures?.confirmed)||!A.recoverRequest||!A.hasPendingRequest)return;
 const ids=new Set(db.departures.confirmed);
 for(const op of ['review','late','extend','unpaid','left','undo_left','hold','settings']){
  const key='hotel:departure:'+op;
  if(A.hasPendingRequest(key))await A.recoverRequest(key,id=>Promise.resolve(ids.has(id)));
 }
}
function departureWrite(op,payload){
 const scope=A.scope();
 return mutation('departure',()=>A.idempotent('hotel:departure:'+op,payload,p_request=>A.rpc('bite_departure_command',{p_property:scope.propertyId,p_action:op,p_payload:payload,p_request})),T('रिकॉर्ड अपडेट हुआ।','Record updated.'));
}
actionHotel('h-dep-refresh',null,()=>A.reload('hotel'));
actionHotel('h-dep-review','checkout',()=>{
 if(!canDecide()||!deskConfig())throw Error('Manager access required');
 const pending=H.stays.filter(s=>departureState(s)?.late>=0);
 if(pending.length)return A.modal({title:T('लंबित प्रस्थान','Unresolved departures'),body:A.note(T('रात की समीक्षा से पहले इन कमरों में प्रस्थान या विस्तार दर्ज करें।','Confirm departure or extend before signing off.'),'warning')+pending.map(departureCard).join(''),wide:true});
 return confirmHotel({title:T('रात की समीक्षा पूरी करें?','Sign off night review?'),body:A.note(T('इससे कोई भुगतान या दिन का हिसाब बंद नहीं होगा।','This records the departure review only. No payments or cash closing.')),label:T('पुष्टि करें','Confirm'),onConfirm:()=>departureWrite('review',{})});
});
const decisionLabel=op=>({extend:T('ठहराव बढ़ाएँ','Extend stay'),late:T('लेट चेकआउट','Late checkout'),unpaid:T('बिना भुगतान निकले · बकाया रखें','Report unpaid departure · keep balance'),left:T('वास्तविक प्रस्थान','Actual departure'),hold:T('संपर्क नहीं हुआ','No response'),undo_left:T('प्रस्थान सुधारें','Undo departure report')})[op];
actionHotel('h-decision',null,({id,op})=>{
 const s=requiredStay(id),x=deskInfo(s),now=deskNow();
 if(!canDecide()||!x||!decisionLabel(op))throw Error('Review permission and active stay');
 permission(op==='extend'?'stay_manage':'checkout');
 let body='';
 if(op==='extend'){
  const minDay=addDays(s.departure,1);
  body=field(T('नई तारीख','New departure'),'departure',minDay,{type:'date',min:minDay,required:true})+A.note(T('प्रति अतिरिक्त रात ','Per extra night ')+m(s.rate)+' · '+x.extension_time.slice(0,5)+T(' बजे तक',' checkout'));
 }else if(op==='late'){
  const target=Math.min(Date.parse(s.departure+'T23:59+05:30'),Math.max(now,departureState(s).end)+3600000);
  body=field(T('आज किस समय तक','Approved until'),'until',localMinute(target).slice(-5),{type:'time',required:true})+field(T('शुल्क माफ़ करें','Waive late fee'),'waive',false,{type:'checkbox'})+
   A.note(x.reviewed?T('अंतिम शुल्क तय नीति और वास्तविक समय के अनुसार समीक्षा में आएगा।','Review the final fee at checkout using agreed terms and actual time.'):T('इस ठहराव पर कोई स्वीकृत लेट फ़ीस नहीं है।','No approved late fee on this stay.'));
 }else if(['unpaid','left'].includes(op)){
  body=field(T('निकलने का समय · IST','Actual departure · IST'),'actual',localMinute(now),{type:'datetime-local',required:true,max:localMinute(now)})+
   A.note(T('निजी लिंक बंद होगा। भुगतान और Guest Khata अलग से अंतिम चेकआउट में दर्ज करें।','Revokes the private link. Review payment or Guest Khata at final checkout.'),'warning');
 }else body=A.note(op==='hold'?T('कमरा भरा रहेगा। इस तारीख का Auto Extend रुकेगा।','Keep occupied and pause Auto Extend for this departure.'):T('पुराना निजी लिंक बंद रहेगा।','Previously revoked links stay closed.'));
 modalForm(decisionLabel(op)+' · '+roomLabel(s.roomId),'h-decision-save',body+field(T('कारण','Reason'),'reason','',{required:true,minlength:3,maxlength:200}),{id,op,version:s.version},T('समीक्षा','Review'));
});
formHotel('h-decision-save','folios',v=>{
 const {id,op}=v,s=requiredStay(id),x=deskInfo(s),payload={id,version:Number(v.version),reason:v.reason.trim()};
 if(!canDecide()||!x||s.version!=v.version||!decisionLabel(op))throw Error('Review current stay again');
 permission(op==='extend'?'stay_manage':'checkout');
 let detail='';
 if(op==='extend'){
  const nights=(Date.parse(v.departure)-Date.parse(s.departure))/86400000;
  if(!(nights>0)||!Number.isSafeInteger(s.rate))throw Error('Check the new departure date and rent');
  Object.assign(payload,{rate:rupees(s.rate),departure:v.departure});
  const net=s.rate*nights,tax=Math.round(net*Number(s.room_tax_rate||0)/100);
  detail=reviewRow(T('नई तारीख','New date'),e(v.departure+' · '+x.extension_time.slice(0,5)))+reviewRow(T('अतिरिक्त रातें','Extra nights'),nights)+reviewRow(T('किराया व टैक्स','Rent including tax'),m(net+tax));
 }else if(op==='late'){
  payload.until=s.departure+'T'+v.until;payload.waive=!!v.waive;
  detail=reviewRow(T('नया समय','New time'),e(v.until))+reviewRow(T('शुल्क','Fee'),payload.waive?T('माफ़','Waived'):T('तय नीति','Agreed terms'));
 }else if(['unpaid','left'].includes(op)){payload.actual=v.actual;detail=reviewRow(T('निकलने का समय','Actual departure'),e(v.actual.replace('T',' ')));}
 return confirmHotel({title:decisionLabel(op)+' · '+roomLabel(s.roomId),body:detail+reviewRow(T('कारण','Reason'),e(payload.reason)),label:T('पुष्टि करें','Confirm'),onConfirm:async()=>{
  const result=await departureWrite(op,payload);
  if(result&&op==='unpaid'&&deskInfo(stay(id))?.actual){
   H.checkout={ids:[id],method:'credit',applyDeposit:true,cash:0,upi:0,card:0,allowCredit:true,creditReason:payload.reason};
   await A.go('checkout');
  }
  return result;
 }});
});
actionHotel('h-dep-policy',null,()=>{
 const cfg=deskConfig();
 if(!A.can('settings')||!canDecide()||!cfg?.policy)throw Error('Owner access required');
 const policy=cfg.policy,number=(label,name,value,min,max,step=1)=>field(label,name,value,{type:'number',min,max,step,required:true});
 const toggle=(label,name,value)=>field(label,name,value,{type:'checkbox'});
 const fields=field(T('चेकआउट · IST','Checkout · IST'),'checkout',cfg.checkout.slice(0,5),{type:'time',required:true})+
 number(T('मुफ़्त समय · मिनट','Free grace · min'),'grace',policy.grace_minutes??30,0,240)+
 number(T('प्रति शुरू घंटा ₹','Per started hour ₹'),'hourly',policy.late_fee_per_hour??0,0,1000000,.01)+
 number(T('Owner अलर्ट · देरी के मिनट','Owner alert · overdue min'),'owner_delay',cfg.owner_delay,0,720)+
 number(T('आधे दिन की सीमा · घंटे','Half day starts · hours'),'half_after',policy.half_after??4,1,23)+
 number(T('आधे दिन का शुल्क ₹','Half-day fee ₹'),'half_fee',policy.half_fee??0,0,1000000,.01)+
 number(T('पूरे दिन की सीमा · घंटे','Full day starts · hours'),'full_after',policy.full_after??8,2,24)+
 number(T('पूरे दिन का शुल्क ₹','Full-day fee ₹'),'full_fee',policy.full_fee??0,0,1000000,.01)+
 field(T('नाइट ऑडिट · हर 15 मिनट का स्लॉट','Night audit · 15 min slots'),'audit_time',cfg.audit_time.slice(0,5),{type:'time',required:true,step:900});
 const info=A.note(T('शुल्क नए ठहरावों के लिए हैं। मुफ़्त समय के बाद एक ही दर लगेगी। आधे या पूरे दिन की दर बंद रखने के लिए 0 रखें।','Rates apply to new stays. After grace only one tier applies. Set a flat fee to 0 to skip that tier.'));
 const access=toggle(T('वैध Smart Room लिंक बढ़ाएँ · जारी होने से अधिकतम 72 घंटे','Extend valid Smart Room links · 72 hours max from issue'),'smart',cfg.smart_extend);
 const auto=toggle(T('नाइट ऑडिट में Auto Extend चालू करें','Enable Auto Extend at night audit'),'auto',cfg.auto_extend)+
 A.note(T('चालू होने पर उपलब्ध कमरे में तय किराये पर हर रात जुड़ सकती है। पहले से ओवरड्यू और संपर्क लंबित कमरों की मैनुअल समीक्षा होगी।','When enabled, each eligible night posts at the agreed rent. Review earlier overdue rooms and contact holds manually.'),'warning')+
 toggle(T('Auto Extend के लिए रोज़ का किराया जोड़ने की अनुमति है','I authorize automatic nightly rent when enabled'),'accept_rent',false);
 modalForm(T('चेकआउट नीति','Checkout policy'),'h-dep-policy-save',info+'<div class="form-grid">'+fields+'</div>'+access+auto,{revision:cfg.revision||''},T('नीति जाँचें','Review policy'),true);
});
formHotel('h-dep-policy-save','folios',v=>{
 const cfg=deskConfig();if(!A.can('settings')||!canDecide()||!cfg||v.revision!==(cfg.revision||''))throw Error('Review current policy again');
 const payload={revision:cfg.revision??null,previous:cfg.policy,previous_time:cfg.checkout,checkout:v.checkout,audit_time:v.audit_time,smart:!!v.smart,auto:!!v.auto,accept_rent:!!v.accept_rent,approved:true};
 if(payload.auto&&!payload.accept_rent)throw Error(T('ऑटो किराये की अनुमति दें या Auto Extend बंद रखें।','Authorize rent or turn Auto Extend off.'));
 for(const key of ['grace','hourly','owner_delay','half_after','half_fee','full_after','full_fee'])payload[key]=amountInput(v[key]);
 const body=reviewRow(T('चेकआउट','Checkout'),e(v.checkout))+reviewRow(T('मुफ़्त समय','Grace'),payload.grace+' min')+
 reviewRow(T('प्रति घंटा','Hourly'),m(paise(payload.hourly)))+reviewRow(T('आधा दिन','Half day'),payload.half_after+'h · '+m(paise(payload.half_fee)))+
 reviewRow(T('पूरा दिन','Full day'),payload.full_after+'h · '+m(paise(payload.full_fee)))+reviewRow('Auto Extend',payload.auto?'ON':'OFF')+
 reviewRow('Smart Room',payload.smart?'ON':'OFF')+reviewRow(T('नाइट ऑडिट','Night audit'),e(v.audit_time))+
 reviewRow(T('Owner अलर्ट','Owner alert'),payload.owner_delay+' min');
 return confirmHotel({title:T('चेकआउट नीति सहेजें?','Save checkout policy?'),body,label:T('सहेजें','Save'),onConfirm:async()=>{
  const result=await departureWrite('settings',payload);
  const updated=deskConfig();if(result&&updated?.policy){Object.assign(currentProperty(),{hotel_policy:updated.policy,checkout_time:updated.checkout});A.s.settings.checkoutTime=checkoutDefault();}
  return result;
 }});
});

function notices(){
 if(!loadedScope||loadedScope!==A.scope().key||!A.can())return [];
 const out=pcNotices(),today=A.today;
 for(const s of H.stays){
  if(s.status==='reserved'&&s.arrival===addDays(today,1)&&['owner','manager'].includes(currentProperty()?.role)&&A.can('cap:reservations')&&A.can('perm:reservations')&&A.can('guestEntry')&&(!s.groupId||H.stays.find(x=>x.groupId===s.groupId&&x.status==='reserved')?.id===s.id))out.push({id:'hotel:prearrival:'+ (s.groupId||s.id)+':'+s.arrival,title:T('कल का आगमन · Welcome message','Arrival tomorrow · Welcome message'),body:stayGuestName(s)+' · '+A.date(s.arrival),route:'reservation-detail',params:{id:s.id},kind:'guest-arrival'});
  if(s.status==='reserved'&&s.arrival<=today&&A.can('cap:reservations')&&A.can('perm:reservations')&&A.can('guestEntry'))out.push({id:'hotel:arrival:'+s.id+':'+s.arrival,title:s.arrival===today?T('आज का आगमन','Arrival today'):T('आगमन की स्थिति जाँचें','Review arrival status'),body:T('कमरा ','Room ')+roomLabel(s.roomId)+' · '+stayGuestName(s)+' · '+A.date(s.arrival),route:'reservation-detail',params:{id:s.id},kind:'guest-arrival'});
  if(s.status==='inhouse'&&s.departure<=today){const state=departureState(s);const route=canHotelFinance()?'hotel-folio':A.can('guestEntry')?'hotel-stay':null;if(route)out.push({id:'hotel:checkout:'+s.id+':'+s.departure,title:state&&state.code!=='scheduled'?state.label:s.departure===today?T('आज का चेकआउट','Checkout today'):T('चेकआउट की स्थिति जाँचें','Review checkout status'),body:T('कमरा ','Room ')+roomLabel(s.roomId)+' · '+stayGuestName(s)+' · '+A.date(s.departure),route,params:{id:s.id},kind:'guest-checkout'});}
 }
 for(const row of guestAssistanceRows)out.push({id:'guest-service:'+row.id,title:serviceName(row.service)+(row.overdue?' · '+T('देर हो गई','Overdue'):''),body:T('कमरा ','Room ')+row.room_number,route:A.allowed('hotel')?'hotel':'housekeeping',params:{},kind:row.service==='checkout'?'guest-checkout':'guest-service',urgent:row.status==='requested'||row.overdue});
 for(const row of guestFoodRows)out.push({id:'guest-food:'+row.id,title:T('खाने का अनुरोध','Guest food request')+(delayed(row)?T(' · देरी',' · Overdue'):''),body:T('कमरा ','Room ')+row.room_number,route:'room-service',params:{},kind:'guest-food',urgent:row.status==='requested'||delayed(row)});
 return out;
}
return {load,queueEnabled:()=>guestServiceEnabled,readKey:()=>['hotel-workspace',A.today,A.businessDay],readTtlMs:30000,clear,notices,leave(from,to){if(from==='guest-id'&&to!=='guest-id')clearIdentity();}};

});
})(window);
