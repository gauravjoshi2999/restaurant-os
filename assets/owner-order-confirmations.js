/* Bite Owner — compact pending-payment approval queue (not yet real paid orders).
   Owner must approve before Cashfree session; old post-payment orders stay in existing Orders. */
(function(root){
 'use strict';
 let db=null,restaurant=null,rows=[],channel=null,timer=null,poll=null,loaded=false;
 let activeFilter='new',paidNewCount=0,busy=new Set(),seen=new Set(),observed=new Set();
 let scopeEpoch=0,readRevision=0,loadFailed=false,activeRead=null,readQueued=false,uncertain=new Map();
 async function bounded(task,ms){
  let timer;
  try{
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Confirmation result could not be verified.')),ms);});
   return await Promise.race([task(),deadline]);
  }finally{clearTimeout(timer);}
 }
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const rupees=n=>'₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2});
 const countdown=timestamp=>{
  const seconds=Math.max(0,Math.ceil((Date.parse(timestamp)-Date.now())/1000));
  return {seconds,label:String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')};
 };
 function panel(){
  if(typeof document==='undefined')return null;
  let el=document.getElementById('biteOwnerApprovalQueue');
  if(!el){const board=document.getElementById('orderBoard');if(!board)return null;
   el=document.createElement('section');el.id='biteOwnerApprovalQueue';el.className='bite-owner-approval-queue';
   el.setAttribute('aria-label','Customer requests awaiting restaurant approval');
   board.before(el);
   el.addEventListener('click',async e=>{
    if(e.target.closest('button[data-bite-confirm-refresh]')){await refresh();return;}
    const button=e.target.closest('button[data-bite-confirm]');
    if(!button||busy.has(button.dataset.intent))return;
    if(button.dataset.biteConfirm==='rejected'&&!root.confirm('Reject this request? Customer will not be charged.'))return;
    await review(button.dataset.intent,button.dataset.biteConfirm);
   });
  }
  return el;
 }
 function render(){
  const el=panel();if(!el)return;
  const display=!!restaurant&&['new','all'].includes(activeFilter);
  const available=rows.filter(r=>r.state==='pending'&&countdown(r.expires_at).seconds>0);
  const unavailable=display&&loadFailed;
  const hasContent=display&&(unavailable||available.length>0);
  el.hidden=!hasContent;
  const empty=document.getElementById('orderEmpty');
  const boardPlaceholder=document.querySelector('#orderBoard .order-card-empty');
  if(boardPlaceholder)boardPlaceholder.hidden=hasContent;
  if(empty&&hasContent)empty.style.display='none';
  else if(empty&&!document.querySelector('#orderBoard .order-card'))empty.style.display='block';
  const badge=document.querySelector('#biteOwnerOrderStages [data-bite-stage="new"] [data-bite-stage-count]');
  if(badge)badge.textContent=String(Number(paidNewCount||0)+available.length);
  if(root.CustomEvent&&root.document?.dispatchEvent){root.document.dispatchEvent(new root.CustomEvent('bite:owner-confirmations-updated',{detail:{restaurantId:restaurant,count:available.length}}));}
  if(el.hidden){el.innerHTML='';return;}
  if(unavailable){el.innerHTML='<div role="alert" class="bite-approval-title"><strong>Approval queue could not be verified.</strong><small>Existing paid orders remain available. Reconnect to check pending approvals.</small><button type="button" class="btn secondary" data-bite-confirm-refresh>Retry approval queue</button></div>';return;}
  el.innerHTML='<div class="bite-approval-title"><strong>New · Restaurant approval needed <span>'+available.length+'</span></strong><small>Payment not collected yet</small></div>'+
   available.map(r=>{
    const left=countdown(r.expires_at);
    const items=Array.isArray(r.priced_items)?r.priced_items:[];
    const short=items.slice(0,4).map(i=>'<div class="bite-approval-item"><span>'+esc(i.quantity)+' × '+esc(i.item_name||'Item')+'</span></div>').join('');
    const extra=items.length>4?'<div class="bite-approval-item">+'+(items.length-4)+' more items</div>':'';
    const created=new Date(r.created_at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'});
    const id=esc(r.intent_id),retry=uncertain.get(r.intent_id);
    return '<article class="bite-approval-card" data-bite-approval-id="'+id+'">'+
     '<div class="bite-approval-top"><strong>#'+id.slice(0,8).toUpperCase()+'</strong><span class="bite-approval-clock" data-bite-confirm-until="'+esc(r.expires_at)+'">Accept in '+left.label+'</span></div>'+
     '<div class="bite-approval-customer"><strong>'+esc(r.customer_name||'Customer')+'</strong><span>'+esc(r.delivery_type==='pickup'?'Takeaway':'Delivery')+'</span></div>'+
     '<small class="bite-approval-received">Received '+esc(created)+' · '+rupees(r.amount)+'</small>'+
     '<div class="bite-approval-items">'+short+extra+'</div>'+
     (r.customer_note?'<div class="bite-approval-note">📝 '+esc(r.customer_note)+'</div>':'')+
     (r.destination?'<div class="bite-approval-destination">📍 '+esc(r.destination)+'</div>':'')+
     '<div class="bite-approval-payment">Payment: Waiting for your approval</div>'+
     (retry?'<p role="alert">Previous decision could not be verified. Retry '+(retry.decision==='approved'?'approve':'reject')+' only.</p>':'')+
     '<div class="bite-approval-actions"><button type="button" class="bite-approval-reject" data-intent="'+id+'" data-bite-confirm="rejected">Reject</button>'+
     '<button type="button" class="bite-approval-accept" data-intent="'+id+'" data-bite-confirm="approved">Approve for payment</button></div></article>';
   }).join('');
  for(const button of el.querySelectorAll('button[data-bite-confirm]')){
   const retry=uncertain.get(button.dataset.intent);
   button.disabled=busy.has(button.dataset.intent)||!!(retry&&retry.decision!==button.dataset.biteConfirm);
  }
 }
 function tick(){
  const el=panel();if(!el||el.hidden)return;
  for(const chip of el.querySelectorAll('[data-bite-confirm-until]')){
   const remain=countdown(chip.dataset.biteConfirmUntil);
   chip.textContent=remain.seconds?'Accept in '+remain.label:'Confirmation time over';
   chip.classList.toggle('is-urgent',remain.seconds<=60);
   if(!remain.seconds){for(const b of chip.closest('article').querySelectorAll('button'))b.disabled=true;}
  }
  if(rows.some(r=>r.state==='pending'&&countdown(r.expires_at).seconds===0))render();
 }
 async function refresh(background=false){
  if(!db||!restaurant)return;
  // Realtime/poll bursts must not indefinitely invalidate a bounded read.
  if(background&&activeRead){readQueued=true;return;}
  const id=restaurant,client=db,epoch=scopeEpoch,revision=++readRevision,job={};
  activeRead=job;
  const current=()=>epoch===scopeEpoch&&client===db&&id===restaurant&&revision===readRevision;
  try{
   const {data,error}=await bounded(()=>client.from('bite_order_confirmations')
    .select('intent_id,restaurant_id,customer_name,delivery_type,destination,customer_note,priced_items,amount,state,created_at,expires_at')
    .eq('restaurant_id',id).eq('state','pending').gte('expires_at',new Date().toISOString()).order('created_at',{ascending:true}).limit(50),8000);
   if(!current())return;
   if(error)throw error;
   const ids=new Set();
   if(!Array.isArray(data)||data.some(r=>{
    if(!r||r.restaurant_id!==id||r.state!=='pending'||typeof r.intent_id!=='string'||!r.intent_id.trim()||ids.has(r.intent_id)||!Number.isFinite(Date.parse(r.expires_at)))return true;
    ids.add(r.intent_id);return false;
   }))throw Error('Confirmation queue scope could not be verified');
   const fresh=data.filter(x=>countdown(x.expires_at).seconds>0);
   for(const [key,value] of uncertain)if(countdown(value.expiresAt).seconds===0)uncertain.delete(key);
   if(loaded){const newRequests=fresh.filter(r=>!observed.has(r.intent_id));
    if(newRequests.length&&document.visibilityState!=='hidden'){
     root.showOrderLiveToast?.(newRequests.length+' customer order confirmation request'+(newRequests.length>1?'s':''));
     root.playOrderAlertSound?.();
    }
   }
   for(const r of fresh){observed.add(r.intent_id);if(observed.size>2000)observed.delete(observed.values().next().value);}
   const changed=fresh.length!==seen.size||fresh.some(r=>!seen.has(r.intent_id));
   rows=fresh;seen=new Set(fresh.map(r=>r.intent_id));loaded=true;loadFailed=false;render();
   if(changed)root.dispatchEvent?.(new Event('bite:order-queue-changed'));
  }catch(e){
   if(!current())return;
   const changed=rows.length>0;
   rows=[];seen=new Set();loadFailed=true;render();
   if(changed)root.dispatchEvent?.(new Event('bite:order-queue-changed'));
   console.warn('Confirmation queue refresh unavailable');
  }finally{
   if(activeRead===job){
    activeRead=null;
    const again=readQueued;readQueued=false;
    if(again&&epoch===scopeEpoch&&client===db&&id===restaurant)void refresh(true);
   }
  }
 }
 async function review(id,decision){
  if(!db||!restaurant||!['approved','rejected'].includes(decision)||busy.has(id))return;
  const candidate=rows.find(r=>r.intent_id===id&&r.restaurant_id===restaurant&&r.state==='pending'&&countdown(r.expires_at).seconds>0);
  if(!candidate)return;
  const retry=uncertain.get(id);
  if(retry&&retry.decision!==decision)return;
  const client=db,scope=restaurant,epoch=scopeEpoch;
  const current=()=>epoch===scopeEpoch&&client===db&&scope===restaurant;
  const removePending=()=>{readRevision++;rows=rows.filter(r=>r.intent_id!==id);seen.delete(id);render();root.dispatchEvent?.(new Event('bite:order-queue-changed'));};
  readRevision++;busy.add(id);render();
  try{
   const {data,error}=await bounded(()=>client.rpc('bite_review_order_confirmation',{p_intent_id:id,p_decision:decision}),15000);
   if(!current())return;
   if(error||data?.intent_id!==id||data.restaurant_id!==scope||!['approved','rejected','expired','cancelled'].includes(data.state))throw Error('Confirmation result could not be verified.');
   uncertain.delete(id);removePending();
   if(data.state!==decision)root.alert('Request already '+data.state+'. Refresh the queue for the current status.');
   await refresh();
  }catch(e){if(current()){
   // A lost response is not proof of a failed write. Keep the original decision
   // within this mount; only a newly verified pending row permits its retry.
   uncertain.set(id,{decision,expiresAt:candidate.expires_at});removePending();
   root.alert('Confirmation result could not be verified. Refresh the queue; retry only the same decision if still pending.');
   await refresh();
  }}
  finally{if(current()){busy.delete(id);render();}}
 }
 function snapshot(id){return id===restaurant?rows.filter(r=>r.state==='pending'&&countdown(r.expires_at).seconds>0).map(r=>({...r,priced_items:Array.isArray(r.priced_items)?r.priced_items.map(x=>({...x})):[]})):[];}
 function stop(){
  scopeEpoch++;readRevision++;activeRead=null;readQueued=false;uncertain=new Map();
  if(channel&&db)db.removeChannel(channel);
  if(timer)clearInterval(timer);if(poll)clearInterval(poll);
  channel=null;timer=null;poll=null;db=null;restaurant=null;rows=[];seen=new Set();observed=new Set();busy=new Set();loaded=false;loadFailed=false;
  const el=typeof document!=='undefined'?document.getElementById('biteOwnerApprovalQueue'):null;
  if(el){el.hidden=true;el.innerHTML='';}
 }
 function mount(supabase,id,filter='new',existingNew=0){
  activeFilter=filter;paidNewCount=existingNew;
  if(!id||!supabase){stop();return;}
  if(restaurant!==id||db!==supabase){
   stop();db=supabase;restaurant=id;
   const epoch=scopeEpoch;
   const current=()=>epoch===scopeEpoch&&db===supabase&&restaurant===id;
   channel=db.channel('bite-owner-confirm-'+id)
     .on('postgres_changes',{event:'*',schema:'public',table:'bite_order_confirmations',filter:'restaurant_id=eq.'+id},()=>{if(current())void refresh(true);})
     .subscribe();
   timer=setInterval(()=>{if(current())tick();},1000);
   poll=setInterval(()=>{if(current()&&document.visibilityState!=='hidden')void refresh(true);},10000);
   void refresh();
  }
  render();
 }
 if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible')void refresh(true);
 });
 root.BiteOwnerConfirmations={mount,refresh,stop,review,snapshot};
})(window);
