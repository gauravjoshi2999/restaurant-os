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
function render(){
 if(!state.view)return;
 const v=state.view,outlets=v.outlets||[],out=outlets.find(x=>x.id===state.outlet)||outlets[0];state.outlet=out?.id||null;
 const foodEnabled=!!(out&&v.food_enabled);
 const orders=state.requests.map(x=>'<article class="bite-guest-refund"><strong>'+esc(label(x.status))+'</strong><p>'+esc((x.items||[]).map(z=>z.quantity+'× '+z.item_name).join(', '))+'</p><p>'+money(x.quoted_total)+' · '+esc(x.posted?'Posted to room bill':x.status==='cancelled'?'Not posted':'Pending — not a final charge')+'</p>'+(x.reason?'<p>'+esc(x.reason)+'</p>':'')+'</article>').join('');
 let form='';
 if(state.recoveryBlocked){form='<p role="alert">'+esc(recoveryWarning)+'</p>';}
 else if(state.attempt){form='<p>Your previous request needs confirmation. Check its status or retry the same request; do not place a duplicate.</p><div class="bite-guest-stay-actions"><button data-sr="retry" type="button">Retry same request</button></div>';}
 else if(foodEnabled){form='<label>Hotel restaurant<select id="biteSRRestaurant">'+outlets.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===out.id?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label><label>Choose food<select id="biteSRItem">'+(out.menu||[]).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+' · '+money(x.price)+'</option>').join('')+'</select></label><div id="biteSROptions"></div><label>Quantity<input id="biteSRQuantity" type="number" min="1" max="20" value="1" inputmode="numeric"></label><label>Cooking note (optional)<input id="biteSRNote" maxlength="100"></label><button data-sr="add" type="button">Add item</button><h3>Current cart</h3>'+state.lines.map((x,j)=>'<p>'+esc(x.quantity)+'× '+esc((out.menu||[]).find(m=>m.id===x.menu_item_id)?.name||'Menu item')+' <button type="button" data-sr="remove" data-index="'+j+'">Remove</button></p>').join('')+(state.lines.length?'<button data-sr="quote" type="button">Review price</button>':'')+
 (state.quote?'<section><h3>Review your request</h3>'+state.quote.lines.map(x=>'<p>'+esc(x.quantity)+'× '+esc(x.item_name)+' · '+esc((x.options||[]).map(o=>o.name).join(', '))+' · '+money(x.line_total)+'</p>').join('')+'<strong>'+money(state.quote.food_subtotal)+'</strong><p>Only added to the room bill after delivery.</p><button data-sr="submit" type="button">Send food request</button></section>':'');}
 // No empty food section in a hotel-only stay. Prior requests and unresolved
 // attempts remain visible even after the outlet is disabled.
 const allowed=Array.isArray(v.services)?v.services.filter(x=>Object.hasOwn(services,x)):[];
 const freeForm=!state.recoveryBlocked&&!state.attempt&&allowed.length?'<h3>Room assistance</h3><label>Service<select id="biteSRService">'+allowed.map(x=>'<option value="'+esc(x)+'">'+esc(services[x])+'</option>').join('')+'</select></label><label>Request details (optional)<textarea id="biteSRServiceNote" maxlength="250" rows="2"></textarea></label><p>No charge. Checkout requests are reviewed by reception; your room stays active until reception completes checkout.</p><button data-sr="service" type="button">Send service request</button>':'';
 const serviceRows=state.assistance.map(x=>'<article class="bite-guest-refund"><strong>'+esc(services[x.service]||'Service')+' · '+esc(x.status==='completed'?'Completed':x.status==='in_progress'?'In progress':label(x.status))+'</strong><p>'+esc(x.note||'')+'</p><p>No charge'+(x.overdue?' · Awaiting staff':'')+'</p>'+(x.resolution?'<p>'+esc(x.resolution)+'</p>':'')+'</article>').join('');
 const foodHistory=foodEnabled||state.requests.length?'<h3>My food requests</h3>'+(orders||'<p>No request recorded.</p>'):'';
 content.innerHTML='<section><h3>'+esc(v.property.name)+'</h3><p>Room '+esc(v.room_number)+' · active stay</p><p>Reception '+esc(v.property.phone||'')+'</p>'+checkoutNotice(v)+billSummary(v.bill)+form+freeForm+'<h3>My service requests</h3>'+(serviceRows||'<p>No service request recorded.</p>')+foodHistory+'<div class="bite-guest-stay-actions"><button data-sr="refresh" type="button">Refresh status</button></div></section>';
 if(foodEnabled&&!state.recoveryBlocked&&!state.attempt)renderOptions();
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
   state.attempt=null;if(p.kind!=='service'){state.lines=[];state.quote=null;}persist();status.textContent='Request recorded. No new payment was collected.';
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
 if(state.token!==token){state.sequence++;state.token=token;state.lines=[];state.quote=null;state.attempt=null;state.outlet=null;state.storageKey=null;state.recoveryBlocked=false;state.mutation=null;state.busy=false;clearView();}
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
 content.addEventListener('change',e=>{
  if(e.target.id==='biteSRRestaurant'){if(state.lines.length){status.textContent='Remove your current cart items before changing restaurant.';render();return;}state.outlet=e.target.value;state.quote=null;render();}
  if(e.target.id==='biteSRItem')renderOptions();
 });
 content.addEventListener('click',e=>{
  const target=e.target.closest('[data-sr]');if(!target||state.busy)return;const a=target.dataset.sr;
  if(a==='refresh'){void refresh();return;}
  if(!state.view)return;
  if(a==='remove'){state.lines=state.lines.filter((_,j)=>j!==Number(target.dataset.index));state.quote=null;render();return;}
  if(a==='add'){try{const line={menu_item_id:content.querySelector('#biteSRItem').value,quantity:Number(content.querySelector('#biteSRQuantity').value),option_choice_ids:[...content.querySelectorAll('[data-choice]:checked')].map(x=>x.value),note:content.querySelector('#biteSRNote').value};state.lines=addLine(state.lines,line);state.quote=null;render();}catch(error){status.textContent=error.message;}return;}
  if(a==='service'){void mutate(a,{service:content.querySelector('#biteSRService')?.value,note:content.querySelector('#biteSRServiceNote')?.value});return;}
  if(['quote','submit','retry'].includes(a))void mutate(a);
 });
 document.addEventListener('visibilitychange',()=>{if(!dialog.open)return;if(document.visibilityState==='hidden'){state.sequence++;clearView();status.textContent='Guest information hidden.';}else void refresh();});
 function route(){const t=guestToken(root.location.hash);if(t)open(t);else if(dialog.open)close();}
 root.addEventListener('hashchange',route);root.addEventListener('online',()=>{if(dialog.open&&!state.busy)void refresh();});route();
}
if(typeof module!=='undefined'&&module.exports)module.exports={addLine,validAttempt,readSavedAttempt,billSummary,guestToken};else root.BiteSmartRoom={init};
})(typeof window!=='undefined'?window:globalThis);
