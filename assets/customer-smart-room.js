/* Staged guest-only Smart Room surface. Existing public food and receipt link remain independent. */
(function(root){
'use strict';
const tokenPattern=/^[a-f0-9]{64}$/,keyPattern=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validLine=x=>x&&keyPattern.test(x.menu_item_id)&&Number.isInteger(x.quantity)&&x.quantity>=1&&x.quantity<=20&&Array.isArray(x.option_choice_ids)&&x.option_choice_ids.every(k=>keyPattern.test(k));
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
const state={token:'',sequence:0,view:null,requests:[],outlet:null,lines:[],quote:null,attempt:null,storageKey:null,busy:false};
let sb,dialog,content,status,returnFocus,timer;
const current=(seq,token)=>seq===state.sequence&&token===state.token&&dialog?.open&&document.visibilityState!=='hidden';
const money=x=>'₹'+Number(x).toFixed(2);
const label=s=>({requested:'Requested',in_progress:'Preparing',ready:'Ready',completed:'Delivered',cancelled:'Rejected / cancelled'}[s]||'Checking');
function safeError(){return 'Unable to verify the latest hotel request. Check your connection or contact reception.';}
async function rpc(name,args){const r=await sb.rpc(name,args);if(r.error){const e=Error(safeError());e.code=r.error.code;throw e;}return r.data;}
function persist(){
 if(!state.storageKey)return;
 try{if(state.attempt)root.sessionStorage.setItem(state.storageKey,JSON.stringify(state.attempt));else root.sessionStorage.removeItem(state.storageKey);}catch{}
}
async function restoreAttempt(seq,token){
 if(!root.crypto?.subtle)return;
 try{const bytes=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));if(!current(seq,token))return;
  state.storageKey='bite-room-pending:'+Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
  const saved=JSON.parse(root.sessionStorage.getItem(state.storageKey)||'null');
  if(saved&&keyPattern.test(saved.key)&&keyPattern.test(saved.restaurant)&&Array.isArray(saved.lines)&&saved.lines.every(validLine)&&/^[a-f0-9]{32}$/.test(saved.quoteToken))state.attempt=saved;
 }catch{}
}
function clearView(){content.replaceChildren();state.view=null;state.requests=[];state.quote=null;}
function render(){
 if(!state.view)return;
 const v=state.view,outlets=v.outlets||[],out=outlets.find(x=>x.id===state.outlet)||outlets[0];state.outlet=out?.id||null;
 const orders=state.requests.map(x=>'<article class="bite-guest-refund"><strong>'+esc(label(x.status))+'</strong><p>'+esc((x.items||[]).map(z=>z.quantity+'× '+z.item_name).join(', '))+'</p><p>'+money(x.quoted_total)+' · '+esc(x.posted?'Posted to room bill':x.status==='cancelled'?'Not posted':'Pending — not a final charge')+'</p>'+(x.reason?'<p>'+esc(x.reason)+'</p>':'')+'</article>').join('');
 let form='';
 if(state.attempt){form='<p>Your previous food request needs confirmation. Check its status or retry the same request; do not place a duplicate.</p><div class="bite-guest-stay-actions"><button data-sr="retry" type="button">Retry same request</button></div>';}
 else if(out&&v.food_enabled){form='<label>Hotel restaurant<select id="biteSRRestaurant">'+outlets.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===out.id?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label><label>Choose food<select id="biteSRItem">'+(out.menu||[]).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+' · '+money(x.price)+'</option>').join('')+'</select></label><div id="biteSROptions"></div><label>Quantity<input id="biteSRQuantity" type="number" min="1" max="20" value="1" inputmode="numeric"></label><label>Cooking note (optional)<input id="biteSRNote" maxlength="100"></label><button data-sr="add" type="button">Add item</button><h3>Current cart</h3>'+state.lines.map((x,j)=>'<p>'+esc(x.quantity)+'× '+esc((out.menu||[]).find(m=>m.id===x.menu_item_id)?.name||'Menu item')+' <button type="button" data-sr="remove" data-index="'+j+'">Remove</button></p>').join('')+(state.lines.length?'<button data-sr="quote" type="button">Review price</button>':'')+
 (state.quote?'<section><h3>Review your request</h3>'+state.quote.lines.map(x=>'<p>'+esc(x.quantity)+'× '+esc(x.item_name)+' · '+esc((x.options||[]).map(o=>o.name).join(', '))+' · '+money(x.line_total)+'</p>').join('')+'<strong>'+money(state.quote.food_subtotal)+'</strong><p>Only added to the room bill after delivery.</p><button data-sr="submit" type="button">Send food request</button></section>':'');}
 else form='<p>Food ordering is not enabled for this stay. Contact reception for assistance.</p>';
 content.innerHTML='<section><h3>'+esc(v.property.name)+'</h3><p>Room '+esc(v.room_number)+' · active stay</p><p>Reception '+esc(v.property.phone||'')+'</p>'+form+'<h3>My food requests</h3>'+(orders||'<p>No request recorded.</p>')+'<div class="bite-guest-stay-actions"><button data-sr="refresh" type="button">Refresh status</button></div></section>';
 if(out&&!state.attempt)renderOptions();
 for(const node of content.querySelectorAll('button,input,select'))node.disabled=state.busy;
}
function renderOptions(){
 const out=state.view?.outlets?.find(x=>x.id===state.outlet),item=out?.menu?.find(x=>x.id===content.querySelector('#biteSRItem')?.value),box=content.querySelector('#biteSROptions');
 if(!box)return;box.innerHTML=(item?.option_groups||[]).map(g=>'<fieldset><legend>'+esc(g.name)+' · choose '+esc(g.min_select)+'–'+esc(g.max_select)+'</legend>'+g.choices.map(c=>'<label><input type="checkbox" data-choice value="'+esc(c.id)+'"> '+esc(c.name)+' ('+money(c.price_delta)+')</label>').join('')+'</fieldset>').join('');
}
async function refresh({initial=false}={}){
 if(!state.token||document.visibilityState==='hidden')return;
 const seq=++state.sequence,token=state.token;status.textContent='Checking hotel access…';
 try{
  const [v,requests]=await Promise.all([rpc('bite_room_guest_view_v1',{p_token:token}),rpc('bite_guest_food_list_v1',{p_token:token})]);
  if(!current(seq,token))return;
  if(!v?.property?.name||!Array.isArray(v.outlets)||!Array.isArray(requests))throw Error(safeError());
  state.view=v;state.requests=requests;
  if(initial)await restoreAttempt(seq,token);
  if(!current(seq,token))return;
  if(state.attempt&&requests.some(x=>x.request_key===state.attempt.key)){state.attempt=null;state.lines=[];state.quote=null;persist();}
  render();status.textContent='Hotel access verified.';
 }catch(e){if(!current(seq,token))return;clearView();status.textContent=e.code==='42501'?'Guest access expired or revoked. Ask reception for a new link.':safeError();content.innerHTML='<button type="button" data-sr="refresh">Retry access</button>';}
}
async function mutate(action){
 if(state.busy||!state.view)return;
 const seq=state.sequence,token=state.token;
 state.busy=true;for(const node of content.querySelectorAll('button,input,select'))node.disabled=true;
 try{
  if(action==='quote'){
   if(!state.lines.length||state.attempt)return;
   const q=await rpc('bite_room_guest_quote_v1',{p_token:token,p_restaurant:state.outlet,p_lines:state.lines});
   if(!current(seq,token))return;
   if(!Array.isArray(q?.lines)||!/^[a-f0-9]{32}$/.test(q.quote_token||'')||!Number.isFinite(Number(q.food_subtotal))||Number(q.food_subtotal)<=0)throw Error('Price could not be verified.');
   state.quote=q;status.textContent='Review the server price before submitting.';
  }else{
   if(!state.attempt){if(!state.quote||!root.crypto?.randomUUID)throw Error('Review your current price first.');state.attempt={key:root.crypto.randomUUID(),restaurant:state.outlet,lines:state.lines,quoteToken:state.quote.quote_token};persist();}
   const p=state.attempt;
   const result=await rpc('bite_guest_food_submit_v1',{p_token:token,p_restaurant:p.restaurant,p_request:p.key,p_lines:p.lines,p_quote_token:p.quoteToken});
   if(!current(seq,token))return;
   if(!result?.id||!['requested','in_progress','ready','completed','cancelled'].includes(result.status))throw Error(safeError());
   state.attempt=null;state.lines=[];state.quote=null;persist();status.textContent='Food request recorded. No new payment was collected.';
   await refresh();
  }
 }catch(e){if(current(seq,token)){status.textContent=state.attempt?'Request outcome is unknown. Refresh status or retry the same request. Do not submit a duplicate.':(e.message||safeError());}}
 finally{if(state.token===token){state.busy=false;if(dialog.open&&document.visibilityState!=='hidden')render();}}
}
function close(){
 state.sequence++;state.token='';state.attempt=null;state.storageKey=null;state.lines=[];state.outlet=null;state.busy=false;clearView();dialog.close();clearInterval(timer);delete document.body.dataset.guestStayOpen;
 if(new URLSearchParams(root.location.hash.slice(1)).has('room'))history.replaceState(null,'',root.location.pathname+root.location.search);returnFocus?.focus?.();
}
function open(token){
 if(!dialog.open){returnFocus=document.activeElement;dialog.showModal();}
 if(state.token!==token){state.sequence++;state.token=token;state.lines=[];state.quote=null;state.attempt=null;state.outlet=null;state.storageKey=null;state.busy=false;clearView();}
 document.body.dataset.guestStayOpen='true';const sheet=document.getElementById('biteLocationSheet');if(sheet){sheet.hidden=true;document.body.classList.remove('bite-location-locked');}
 clearInterval(timer);if(!tokenPattern.test(token)){clearView();status.textContent='Invalid guest link. Ask reception for a valid stay link.';return;}void refresh({initial:true});timer=setInterval(()=>{if(!state.busy&&!state.lines.length&&!state.attempt&&document.visibilityState==='visible')void refresh();},30000);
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
  if(['quote','submit','retry'].includes(a))void mutate(a);
 });
 document.addEventListener('visibilitychange',()=>{if(!dialog.open)return;if(document.visibilityState==='hidden'){state.sequence++;clearView();status.textContent='Guest information hidden.';}else void refresh();});
 function route(){const t=new URLSearchParams(root.location.hash.slice(1)).get('room');if(t)open(t);else if(dialog.open)close();}
 root.addEventListener('hashchange',route);route();
}
if(typeof module!=='undefined'&&module.exports)module.exports={addLine};else root.BiteSmartRoom={init};
})(typeof window!=='undefined'?window:globalThis);
