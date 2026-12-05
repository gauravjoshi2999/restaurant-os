/* Bite POS drafts — owner-specific, restaurant-specific, autosaved locally and to Supabase.
   Drafts are NOT orders, payments or sales. Posted orders have separate guarded workflows. */
(function(){
'use strict';
let ctx=null,activeId=null,activeOwner=null,suspend=false,saveTimer=null,cloudBusy=false,deleteBusy=false,deleteAgain=false;
const deletedThisSession=new Set(),unpersistedDeletions=new Map();
// True only for the current open draft when its latest edit was not persisted.
let localSaveFailed=false;
const $=id=>document.getElementById(id);
const escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function identity(){
 const u=ctx?.getUser(),a=ctx?.getAccess();
 return u&&a?.role==='owner'&&a.restaurantId?{uid:u.id,restaurantId:a.restaurantId}:null;
}
// An asynchronous draft request must never apply to another signed-in Owner.
function sameIdentity(ident){
 const live=identity();
 return !!(ident&&live&&ident.uid===live.uid&&ident.restaurantId===live.restaurantId);
}
function cacheKey(ident){return 'bite_pos_drafts_v2:'+ident.uid+':'+ident.restaurantId}
function deletionKey(ident){return 'bite_pos_draft_deletions_v1:'+ident.uid+':'+ident.restaurantId}
function deletedId(ident,id){return deletionKey(ident)+':'+id}
function deletionList(ident){
 const key=deletionKey(ident),cutoff=Date.now()-90*24*60*60*1000,records=new Map();
 try{
  const rows=JSON.parse(localStorage.getItem(key)||'[]');
  if(Array.isArray(rows))for(const row of rows){
   if(row&&/^[0-9a-f-]{36}$/i.test(String(row.id||''))&&Date.parse(row.at)>cutoff)records.set(row.id,row);
  }
 }catch{}
 for(const row of unpersistedDeletions.get(key)?.values()||[])records.set(row.id,row);
 return [...records.values()].slice(-4500);
}
function deletionExists(ident,id){
 return deletedThisSession.has(deletedId(ident,id))||deletionList(ident).some(x=>x.id===id);
}
function pendingDeletion(ident,id){return deletionList(ident).some(x=>x.id===id&&x.pending)}
function persistDeletions(ident,rows){
 const key=deletionKey(ident);
 try{localStorage.setItem(key,JSON.stringify(rows.slice(-4500)));unpersistedDeletions.delete(key);return true}
 catch{return false}
}
function queueDeletion(ident,id,keepInMemory=false){
 const rows=deletionList(ident),previous=rows.find(row=>row.id===id);
 const next={id,at:new Date().toISOString(),pending:true,revision:(previous?.revision||0)+1};
 const saved=persistDeletions(ident,[...rows.filter(row=>row.id!==id),next]);
 if(saved||keepInMemory)deletedThisSession.add(deletedId(ident,id));
 if(!saved&&keepInMemory){
  const key=deletionKey(ident),memory=unpersistedDeletions.get(key)||new Map();
  memory.set(id,next);unpersistedDeletions.set(key,memory);
 }
 return saved;
}
function markDeletionDone(ident,id,revision){
 const rows=deletionList(ident),rec=rows.find(x=>x.id===id);
 // A delete sent before a later autosave must not acknowledge the newer retry.
 if(!rec||(rec.revision||0)!==revision)return;
 rec.pending=false;persistDeletions(ident,rows);
}
async function removeCloudDraft(ident,id){
 if(!sameIdentity(ident))return;
 const revision=deletionList(ident).find(row=>row.id===id)?.revision||0;
 const {error}=await ctx.sb.from('restaurant_pos_drafts').delete()
  .eq('id',id).eq('restaurant_id',ident.restaurantId).eq('created_by',ident.uid);
 if(error)throw error;
 if(sameIdentity(ident))markDeletionDone(ident,id,revision);
}
async function cleanupDeletions(){
 const ident=identity();if(!ident)return;
 // If connectivity comes back during an earlier delete pass, run one more
 // pass rather than silently dropping the reconnect signal.
 if(deleteBusy){deleteAgain=true;return}
 deleteBusy=true;
 try{
  for(const rec of deletionList(ident).filter(x=>x.pending)){
   if(!sameIdentity(ident))break;
   try{await removeCloudDraft(ident,rec.id)}
   catch(err){console.warn('POS deleted draft cloud cleanup pending:',err.message)}
  }
 }finally{
  deleteBusy=false;
  if(deleteAgain){deleteAgain=false;void cleanupDeletions()}
 }
}
function readCache(ident){
 try{const data=JSON.parse(localStorage.getItem(cacheKey(ident))||'[]');return Array.isArray(data)?data.filter(x=>x&&x.id&&x.restaurant_id===ident.restaurantId&&x.created_by===ident.uid&&!deletionExists(ident,x.id)).slice(0,40):[]}
 catch{return []}
}
function writeCache(ident,rows){try{localStorage.setItem(cacheKey(ident),JSON.stringify(rows.slice(0,40)));return true}catch{return false}}
function setStatus(label){const el=$('posDraftStatus');if(el)el.textContent=label}
function fields(){
 const f=$('orderForm');if(!f)return null;
 return {
  customerName:($('orderCustomerName')?.value||'').trim(),
  customerPhone:($('orderCustomerPhone')?.value||'').trim(),
  channel:'POS - Counter',
  items:[...document.querySelectorAll('#orderItemRows .order-item-row')].map(row=>({
   name:row.querySelector('.item-name').value.trim(),
   quantity:Number(row.querySelector('.item-quantity').value),
   unit_price:Number(row.querySelector('.item-price').value),
   menuItemId:row.querySelector('.item-price').dataset.menuItemId||null
  })),
  pickerName:$('posPickerItemName')?.value||'',pickerQuantity:$('posPickerQuantity')?.value||'1',
  pickerPrice:$('posPickerPrice')?.value||'',
  paidAmount:$('posPaidAmount')?.value||'',paymentMethod:f.elements.payment_method?.value||'Cash',
  paymentDate:f.elements.payment_date?.value||'',paymentReference:f.elements.payment_reference?.value||'',
  balanceAction:f.elements.balance_action?.value||'udhar',
  whatsAppConsent:!!$('posWhatsAppConsent')?.checked,
  replaceOrderId:$('posReplaceOrderId')?.value||'',
  visitType:$('posVisitTakeaway')?.getAttribute?.('aria-pressed')==='true'?'takeaway':'dine_in',
  guestCount:$('posGuestCount')?.value||''
 };
}
function hasContent(p){return !!(p.customerName||p.customerPhone||p.items.length||p.pickerName||p.paidAmount||p.paymentReference||p.replaceOrderId)}
function remember(id,payload){
 const ident=identity();if(!ident||!id||deletionExists(ident,id))return null;
 const list=readCache(ident).filter(d=>d.id!==id);
 const rec={id,restaurant_id:ident.restaurantId,created_by:ident.uid,payload,updated_at:new Date().toISOString(),dirty:true};
 list.unshift(rec);if(!writeCache(ident,list))return null;
 renderDrafts();return rec;
}
function markClean(ident,id,version){
 const list=readCache(ident);
 const index=list.findIndex(x=>x.id===id);
 if(index<0||list[index].updated_at!==version)return;
 list[index].dirty=false;writeCache(ident,list);renderDrafts();
}
async function syncOne(rec){
 const ident=identity();
 if(!ident||rec.restaurant_id!==ident.restaurantId||rec.created_by!==ident.uid||deletionExists(ident,rec.id))return;
 let error;
 try{
  ({error}=await ctx.sb.from('restaurant_pos_drafts').upsert({
   id:rec.id,restaurant_id:ident.restaurantId,created_by:ident.uid,payload:rec.payload
  },{onConflict:'id'}));
 }catch(err){error=err;}
 // Even a failed response can arrive after the server committed the old draft.
 if(deletionExists(ident,rec.id)){
  queueDeletion(ident,rec.id,true);
  try{await removeCloudDraft(ident,rec.id)}
  catch(err){console.warn('Late POS draft upsert cleanup queued:',err.message)}
  return;
 }
 if(error)throw error;
 markClean(ident,rec.id,rec.updated_at);
}
async function syncPending(){
 const ident=identity();if(cloudBusy||!ident)return;
 cloudBusy=true;
 try{
  const list=readCache(ident).filter(d=>d.dirty&&!deletionExists(ident,d.id));
  for(const rec of list){
   if(!sameIdentity(ident))break;
   try{await syncOne(rec);if(sameIdentity(ident)&&activeId===rec.id&&!localSaveFailed){const latest=readCache(ident).find(x=>x.id===rec.id);if(latest&&!latest.dirty)setStatus('Draft saved securely ✓')}}
   catch(err){if(sameIdentity(ident)&&activeId===rec.id&&!localSaveFailed)setStatus('Draft saved on this device; cloud pending');console.warn('POS draft cloud sync failed:',err.message)}
  }
 }finally{cloudBusy=false}
}
function touch(){
 if(suspend||!activeId||!sameIdentity(activeOwner)||!$('orderModal')?.classList.contains('show'))return;
 const payload=fields();
 if(!payload||!hasContent(payload))return;
 const rec=remember(activeId,payload);
 clearTimeout(saveTimer);
 localSaveFailed=!rec;
 if(!rec){setStatus('Latest draft changes not saved. Keep bill open; free storage and retry Save Draft.');return false}
 setStatus('Draft saved on this device · syncing...');
 saveTimer=setTimeout(()=>{void syncPending()},650);return true;
}
async function saveNow(){
 if(activeId&&!sameIdentity(activeOwner)){
  clearTimeout(saveTimer);
  setStatus('Owner session changed. Reopen the bill before saving.');
  return;
 }
 const id=activeId,owner=activeOwner;
 if(touch()!==true){if(!id)setStatus('Add an item or customer detail to save a draft');return false}
 clearTimeout(saveTimer);await syncPending();
 if(activeId!==id||!sameIdentity(owner)||localSaveFailed)return false;
 const ident=identity(),r=ident&&readCache(ident).find(x=>x.id===id);
 if(r)setStatus(r.dirty?'Saved on this device (cloud pending)':'Draft saved ✓');
 return !!r;
}
function newBill(){
 clearTimeout(saveTimer);activeOwner=identity();activeId=crypto.randomUUID();localSaveFailed=false;
 if($('posReplaceOrderId'))$('posReplaceOrderId').value='';
 if($('orderModalTitle'))$('orderModalTitle').textContent='New POS Bill';
 setStatus('Auto-save enabled · add items to create a draft');
}
function fill(data){
 const f=$('orderForm');if(!f)return;
 suspend=true;
 try{
  $('orderCustomerName').value=data.customerName||'';
  $('orderCustomerPhone').value=data.customerPhone||'';
  $('orderItemRows').innerHTML='';
  for(const x of data.items||[]){
   if(!x.name||!(Number(x.quantity)>0)||!(Number(x.unit_price)>=0))continue;
   window.addOrderItemRow({name:x.name,quantity:Number(x.quantity),price:Number(x.unit_price),menuItemId:x.menuItemId||null});
  }
  $('posPickerItemName').value=data.pickerName||'';
  $('posPickerQuantity').value=data.pickerQuantity||'1';
  $('posPickerPrice').value=data.pickerPrice||'';
  $('posPaidAmount').value=data.paidAmount||'';
  f.elements.payment_method.value=data.paymentMethod||'Cash';
  f.elements.payment_date.value=data.paymentDate||'';
  f.elements.payment_reference.value=data.paymentReference||'';
  f.elements.balance_action.value=data.balanceAction||'udhar';
  $('posWhatsAppConsent').checked=!!data.whatsAppConsent;
  $('posReplaceOrderId').value=data.replaceOrderId||'';
  window.BitePOSVisits?.set?.(data.visitType||'dine_in',data.guestCount||1);
  window.renderPosItemSummary();window.updateOrderTotal();
  if($('orderModalTitle'))$('orderModalTitle').textContent=data.replaceOrderId?'Edit unpaid POS bill':'Continue POS Draft';
 }finally{suspend=false}
}
async function openDraft(id){
 const ident=identity();if(!ident)return;
 if($('orderModal')?.classList.contains('show')){alert('Current bill pehle save ya close karein.');return;}
 let rec=readCache(ident).find(x=>x.id===id);
 if(!rec&&!deletionExists(ident,id)){
  const r=await ctx.sb.from('restaurant_pos_drafts').select('*')
   .eq('id',id).eq('restaurant_id',ident.restaurantId).eq('created_by',ident.uid).maybeSingle();
  if(!sameIdentity(ident))return;
  if(r.error)throw r.error;
  rec=r.data;
 }
 if(!sameIdentity(ident))return;
 if(!rec||rec.restaurant_id!==ident.restaurantId||rec.created_by!==ident.uid||deletionExists(ident,id)){alert('Draft already deleted or not found for your restaurant.');return}
 if($('orderModal')?.classList.contains('show')){alert('Current bill pehle save ya close karein.');return;}
 await window.openOrder();
 // openOrder may itself be async; do not fill one Owner's customer details in another Owner's bill.
 if(!sameIdentity(ident)||deletionExists(ident,id))return;
 activeOwner=ident;activeId=rec.id;localSaveFailed=false;fill(rec.payload||{});
 setStatus(rec.dirty?'Draft restored · cloud sync pending':'Draft restored ✓');
}
async function discardDraft(id){
 const ident=identity();if(!ident)return;
 if(!confirm('Ye draft permanently delete karein? Saved POS bill par iska asar nahi hoga.'))return;
 if(!queueDeletion(ident,id)){
  alert('Device storage full hai. Draft offline delete nahi ho sakta; storage free karke retry karein.');return;
 }
 writeCache(ident,readCache(ident).filter(d=>d.id!==id));
 if(activeId===id){clearTimeout(saveTimer);activeId=null;window.closeModal('orderModal')}
 renderDrafts();
 setStatus('Draft removed · cloud deletion syncing');
 // Show the owner the local result immediately; retry cloud deletion on reload/online.
 void cleanupDeletions();
}
async function discardActive(){
 if(activeId&&!sameIdentity(activeOwner)){
  clearTimeout(saveTimer);activeId=null;activeOwner=null;
  window.closeModal('orderModal');return;
 }
 if(activeId)await discardDraft(activeId);else window.closeModal('orderModal');
}
async function finishOrder(){
 clearTimeout(saveTimer);
 const id=activeId,ident=activeOwner;activeId=null;activeOwner=null;
 if(!id||!ident)return;
 // Sale has committed. Never let cloud draft deletion block or undo the sale.
 // Persist a deletion fence before removing local data so an in-flight upsert
 // cannot resurrect a completed bill on the next dashboard refresh.
 if(!queueDeletion(ident,id,true)){
  console.warn('POS draft deletion marker could not persist; cloud cleanup remains queued for this session.');
 }
 writeCache(ident,readCache(ident).filter(x=>x.id!==id));
 renderDrafts();
 void cleanupDeletions();
}
function currentOrderCode(){return activeId?'POS-'+activeId.replace(/-/g,'').slice(0,24).toUpperCase():null}
async function refreshDrafts(){
 const ident=identity();if(!ident)return;
 const r=await ctx.sb.from('restaurant_pos_drafts').select('id,restaurant_id,created_by,payload,updated_at')
  .eq('restaurant_id',ident.restaurantId).eq('created_by',ident.uid).order('updated_at',{ascending:false}).limit(40);
 // Stale list responses must not update cache or UI after an account/restaurant switch.
 if(!sameIdentity(ident))return;
 if(r.error){console.warn('Draft list unavailable:',r.error.message);renderDrafts();void cleanupDeletions();return}
 // Re-read after network wait: local edits or deletes may have occurred in flight.
 const list=readCache(ident).slice();
 for(const remote of r.data||[]){
  if(!remote.id||remote.restaurant_id!==ident.restaurantId||remote.created_by!==ident.uid)continue;
  if(deletionExists(ident,remote.id)){
   if(!pendingDeletion(ident,remote.id))queueDeletion(ident,remote.id,true);
   continue;
  }
  const idx=list.findIndex(x=>x.id===remote.id);
  if(idx<0)list.push({...remote,dirty:false});
  else if(!list[idx].dirty&&new Date(remote.updated_at)>new Date(list[idx].updated_at))list[idx]={...remote,dirty:false};
 }
 list.sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at));
 writeCache(ident,list);
 renderDrafts();void syncPending();void cleanupDeletions();
}
function renderDrafts(){
 const box=$('posDraftCards'),ident=identity();if(!box)return;
 if(!ident){box.textContent='Owner login required';return}
 const list=readCache(ident);
 if(!list.length){box.innerHTML='<span class="small">Koi draft nahi. New POS Bill bharte hi automatically save hoga.</span>';return}
 box.innerHTML=list.map(d=>{
  const p=d.payload||{},items=Array.isArray(p.items)?p.items:[],total=items.reduce((n,i)=>n+Number(i.quantity||0)*Number(i.unit_price||0),0);
  const title=escapeHtml(p.customerName||p.customerPhone||'Walk-in customer');
  return '<div class="pos-draft-card"><div><strong>'+title+'</strong><div class="small">'+items.length+' items · '+total.toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2})+' · '+escapeHtml(new Date(d.updated_at).toLocaleString('en-IN'))+'</div><div class="small">'+(d.dirty?'Saved on device · syncing':'Cloud saved ✓')+'</div></div><div class="pos-draft-actions"><button type="button" class="btn secondary" data-pos-draft-open="'+escapeHtml(d.id)+'">Edit / Resume</button><button type="button" class="btn secondary" data-pos-draft-delete="'+escapeHtml(d.id)+'">Delete</button></div></div>';
 }).join('');
}
async function editSavedPos(orderId){
 const a=ctx?.getAccess(),s=ctx?.getState(),o=s?.orders.find(x=>x.id===orderId);
 if(!o||o.restaurant!==a?.restaurantId||o.channel!=='POS - Counter'||o.isDemo||o.status!=='Received'||o.waivedOffAmount>0||s.orderPayments.some(p=>p.order_id===orderId)||s.orderRefunds.some(x=>x.order_id===orderId)){alert('Sirf open aur unpaid POS bill edit ho sakta hai. Paid bill ke liye refund/correction record use karein.');return}
 const items=s.orderItems.filter(x=>x.order_id===orderId).map(x=>({name:x.item_name,quantity:Number(x.quantity),unit_price:Number(x.unit_price),menuItemId:x.menu_item_id||null}));
 if(!items.length){alert('Bill items load nahi huye. Refresh karein.');return}
 const ident=identity();
 await window.openOrder();
 if(!sameIdentity(ident))return;
 const visit=window.BitePOSVisits?.detail?.(orderId);
 fill({customerName:o.customerName,customerPhone:o.customerPhone,items,replaceOrderId:orderId,paidAmount:'0',balanceAction:'udhar',visitType:visit?.visit_type||'dine_in',guestCount:visit?.guest_count||1});
 if(touch()===true)setStatus('Correction draft saved automatically · original bill replaces only on Save');
}
async function voidSavedPos(orderId){
 const a=ctx?.getAccess(),s=ctx?.getState(),o=s?.orders.find(x=>x.id===orderId);
 if(!o||o.restaurant!==a?.restaurantId||o.status!=='Received'||o.channel!=='POS - Counter'||o.waivedOffAmount>0||s.orderPayments.some(p=>p.order_id===orderId)||s.orderRefunds.some(x=>x.order_id===orderId)){alert('Paid, closed or marketplace bills cannot be deleted. Use refund/correction process.');return}
 if(!confirm('Is unpaid POS bill ko VOID karein? Bill history mein Cancelled dikhega; audit record delete nahi hoga.'))return;
 const {error}=await ctx.sb.rpc('void_unpaid_pos_order',{p_order_id:orderId,p_reason:'Voided by restaurant owner'});
 if(error){alert('Bill void nahi hua: '+error.message);return}
 await window.loadCloudData();alert('Unpaid bill void ho gaya; history aur audit safe hain.');
}
function init(settings){
 if(ctx)return;ctx=settings;
 const f=$('orderForm');
 f?.addEventListener('input',touch);f?.addEventListener('change',touch);
 $('posDraftCards')?.addEventListener('click',event=>{
  const open=event.target.closest('[data-pos-draft-open]'),del=event.target.closest('[data-pos-draft-delete]');
  if(open)void openDraft(open.dataset.posDraftOpen).catch(err=>alert('Draft open nahi hua: '+err.message));
  if(del)void discardDraft(del.dataset.posDraftDelete);
 });
 window.addEventListener('online',()=>{void syncPending();void cleanupDeletions()});
}
window.BitePOS={init,newBill,touch,saveNow,openDraft,discardDraft,discardActive,finishOrder,currentOrderCode,refreshDrafts,renderDrafts,editSavedPos,voidSavedPos};
})();
