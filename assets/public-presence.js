/* Shared public listing controls. All authority and publication truth come from the server. */
(function(root){
 'use strict';
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const revision=v=>Number.isSafeInteger(v)&&v>=0;
 const states={draft:'Not published',pending_review:'Waiting for Admin review',approved_unpublished:'Approved — not published',published:'Published',paused:'Paused — not published',changes_requested:'Changes requested — not published'};
 function model(d,propertyId,isAdmin){
  if(!uuid(propertyId)||d?.version!==1||d.property_id!==propertyId||d.admin!==isAdmin||!['hotel','restaurant','hybrid'].includes(d.business_type)||typeof d.name!=='string'||!Array.isArray(d.restaurants))throw Error('Current listing status could not be verified.');
  const h=d.hotel,hotelApplies=d.business_type!=='restaurant';
  if(!h||h.applicable!==hotelApplies||!Object.hasOwn(states,h.state)||!revision(h.revision)||!revision(h.configured_room_types)||typeof h.ready!=='boolean'||typeof h.published_eligible!=='boolean'||(h.published_eligible&&(!h.ready||h.state!=='published'||!hotelApplies)))throw Error('Hotel listing status could not be verified.');
  const actions=[],sections=[];
  const action=(channel,outlet,verb,rev,label,description)=>{const key=channel+':'+(outlet||'')+':'+verb;actions.push({key,channel,outlet,verb,rev,label,description});return key;};
  if(hotelApplies){
   // Only a current server response can authorize a new publication step.
   // Preserve suspension and withdrawal even when the release state is unknown.
   const canAdvance=h.advancement_stopped===false;
   const notice=canAdvance?'':h.advancement_stopped===true?
     'Further listing changes are paused. Current availability and existing requests are unaffected. ':
     'Release status unavailable. Refresh before advancing the listing. ';
   const keys=[];
   if(isAdmin){
    if(h.state==='pending_review'&&h.ready&&canAdvance)keys.push(action('hotel',null,'approve',h.revision,'Approve hotel','Approve this hotel for public listing. This will not publish it.'));
    if(['pending_review','approved_unpublished','published'].includes(h.state))keys.push(action('hotel',null,'request_changes',h.revision,'Request changes / suspend','Remove public availability and request changes. Existing requests and stays remain.'));
   }else{
    if(['draft','paused','changes_requested'].includes(h.state)&&h.ready&&canAdvance)keys.push(action('hotel',null,'submit',h.revision,'Submit for review','I consent to public hotel information and room offers appearing on BITE after approval and my publication.'));
    if(h.state==='approved_unpublished'&&h.ready&&canAdvance)keys.push(action('hotel',null,'publish',h.revision,'Publish hotel','Make eligible hotel room offers available on the customer website.'));
    if(['published','pending_review','approved_unpublished'].includes(h.state))keys.push(action('hotel',null,'pause',h.revision,'Pause hotel listing','Withdraw hotel publication consent and stop new public requests. Existing requests and stays remain.'));
   }
   const status=h.state==='published'?(h.published_eligible?'Published — eligible; dates and capacity apply':'Published setting saved — currently ineligible'):states[h.state];
   sections.push({title:'Hotel listing',status,info:notice+h.configured_room_types+' configured room type(s). '+(h.ready?'Profile and room setup available.':'Complete public address and an active room type/rate in Reservations.'),note:typeof h.note==='string'?h.note:'',keys,hotelPreview:true,link:h.published_eligible?'customer.html?stay_property='+encodeURIComponent(propertyId):null,linkLabel:'Open actual customer hotel search'});
  }
  const seen=new Set();
  for(const o of d.restaurants){
   if(!uuid(o.id)||seen.has(o.id)||typeof o.name!=='string'||typeof o.approval!=='string'||!['pending','approved','rejected','suspended'].includes(o.approval)||typeof o.published!=='boolean'||typeof o.consent!=='boolean'||typeof o.can_manage!=='boolean'||!revision(o.revision)||(o.published&&o.approval!=='approved'))throw Error('Restaurant listing status could not be verified.');
   seen.add(o.id);
   const keys=[];
   if(!isAdmin&&o.can_manage){
    if(!o.consent)keys.push(action('restaurant',o.id,'consent',o.revision,'Allow BITE listing','I consent to BITE publishing this restaurant after Admin approval. This action does not publish it.'));
    if(o.consent||o.published)keys.push(action('restaurant',o.id,'pause',o.revision,'Unpublish restaurant','Withdraw consent and unpublish this restaurant. Existing orders and POS history remain.'));
   }
   sections.push({title:'Restaurant · '+o.name,status:o.published?(o.consent?'Published — area and hours apply':'Published — owner consent not recorded; review required'):'Not published',info:'Approval: '+o.approval+' · Owner consent: '+(o.consent?'Recorded':'Not verified')+(!isAdmin&&!o.can_manage?' · Verified outlet owner access required':''),note:typeof o.reason==='string'?o.reason:'',keys,link:o.published?'customer.html?direct=1&restaurant='+encodeURIComponent(o.id):null,reviewOutlet:isAdmin?o.id:null});
  }
  if(d.business_type!=='hotel'&&!d.restaurants.length)sections.push({title:'Restaurant listing',status:'Outlet link required',info:'Your software account is separate from public marketplace access.',keys:[]});
  return {propertyId,name:d.name,isAdmin,sections,actions,hotelPreview:hotelApplies,mappingReview:isAdmin&&d.business_type!=='hotel'&&d.restaurants.length===0,claimRequired:!isAdmin&&d.business_type!=='hotel'&&d.restaurants.length===0};
 }
 async function read(client,propertyId,isAdmin){
  const r=await client.rpc('bite_property_public_presence_v1',{p_property:propertyId});if(r.error)throw r.error;return model(r.data,propertyId,isAdmin);
 }
 function args(m,key,note=''){
  const a=m?.actions.find(x=>x.key===key);if(!a)throw Error('Listing action unavailable. Refresh first.');
  if(a.verb==='request_changes'&&(typeof note!=='string'||note.trim().length<5||note.trim().length>1000))throw Error('Enter a reason (5–1000 characters).');
  return {p_property:m.propertyId,p_channel:a.channel,p_outlet:a.outlet,p_action:a.verb,p_expected:a.rev,p_note:a.verb==='request_changes'?note.trim():''};
 }
 function previewArgs(propertyId,fields){
  if(!uuid(propertyId))throw Error('Property scope unavailable.');
  const a=String(fields.arrival||''),z=String(fields.departure||''),adults=Number(fields.adults),children=Number(fields.children);
  const date=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString().slice(0,10)===v;
  const nights=(Date.parse(z)-Date.parse(a))/86400000;
  if(!date(a)||!date(z)||nights<1||nights>30||!Number.isInteger(adults)||adults<1||adults>20||!Number.isInteger(children)||children<0||children>20||String(fields.children??'').trim()==='')throw Error('Choose valid dates and guest counts.');
  return {p_property:propertyId,p_arrival:a,p_departure:z,p_adults:adults,p_children:children};
 }
 function previewModel(d,propertyId){
  if(d?.version!==1||d.property_id!==propertyId||typeof d.published!=='boolean'||!Array.isArray(d.offers)||d.offers.length>100)throw Error('Preview response could not be verified.');
  for(const o of d.offers)if(o.property_id!==propertyId||typeof o.name!=='string'||typeof o.address!=='string'||typeof o.room_type!=='string'||!Number.isFinite(Number(o.nightly_rate))||Number(o.nightly_rate)<=0||Object.keys(o).sort().join(',')!=='address,name,nightly_rate,property_id,room_type')throw Error('Preview offer scope or fields are invalid.');
  return {published:d.published,offers:d.offers};
 }
 function previewForm(pro=false){
  const today=new Date(Date.now()+19800000).toISOString().slice(0,10),tomorrow=new Date(Date.now()+19800000+86400000).toISOString().slice(0,10);
  return '<form '+(pro?'data-form="public-presence-preview"':'data-presence-preview-form')+'><h3>Hotel customer preview</h3><p>Read-only · Choose dates and guests. This cannot create a booking.</p><div class="form-grid"><label>Arrival<input type="date" name="arrival" value="'+today+'" required></label><label>Departure<input type="date" name="departure" value="'+tomorrow+'" required></label><label>Adults<input name="adults" type="number" min="1" max="20" value="2" required></label><label>Children<input name="children" type="number" min="0" max="20" value="0" required></label></div><button type="submit" class="btn secondary">Check preview</button></form>';
 }
 function previewMarkup(m){
  const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
  return '<p><strong>'+esc(m.published?'Published — date-specific customer projection':'PRIVATE PREVIEW — not visible to customers')+'</strong></p>'+(m.offers.length?m.offers.map(o=>'<article><strong>'+esc(o.name+' · '+o.room_type)+'</strong><p>'+esc(money.format(Number(o.nightly_rate)))+' per night, plus GST if applicable</p><p>'+esc(o.address)+'</p></article>').join(''):'<p>No eligible rooms for these dates and guest counts.</p>');
 }
 function claimModel(d,propertyId){
  const states=['Open','In Progress','Resolved','Closed'];
  if(!uuid(propertyId)||d?.version!==1||d.property_id!==propertyId||typeof d.linked!=='boolean'||!(d.ticket_id===null&&d.status===null||uuid(d.ticket_id)&&states.includes(d.status)))throw Error('Ownership review status could not be verified.');
  return {propertyId,linked:d.linked,ticketId:d.ticket_id,status:d.status,active:['Open','In Progress'].includes(d.status)};
 }
 function claimResult(d,propertyId){
  if(d?.version!==1||d.property_id!==propertyId||!uuid(d.ticket_id)||!['Open','In Progress','Resolved','Closed'].includes(d.status)||typeof d.replayed!=='boolean')throw Error('Ownership review request was not verified. Retry the same request.');
  return d;
 }
 function claimMarkup(m,button){
  if(!m)return '<p>Ownership review status unavailable. Refresh status before requesting review.</p>';
  if(m.linked)return '<p>Outlet is linked. Refresh the public listing status.</p>';
  return '<p><strong>Existing restaurant? Request ownership verification.</strong> This sends a private support ticket. It does not grant access, link an outlet or publish anything. Do not send passwords, guest IDs or bank/card details.</p>'+(m.ticketId?'<p>Support ticket '+esc(m.ticketId)+' · '+esc(m.status)+'. A closed ticket does not verify ownership.</p>':'')+(m.active?'<p>Review request already recorded. Follow up in Help &amp; Support.</p>':button('Request ownership review'));
 }
 async function readClaim(client,propertyId){const r=await client.rpc('bite_outlet_claim_status_v1',{p_property:propertyId});if(r.error)throw r.error;return claimModel(r.data,propertyId);}
 async function requestClaim(client,propertyId,requestId){if(!uuid(propertyId)||!uuid(requestId))throw Error('Ownership request scope unavailable.');const r=await client.rpc('bite_request_outlet_claim_v1',{p_property:propertyId,p_request:requestId});if(r.error)throw r.error;return claimResult(r.data,propertyId);}
 function mappingMarkup(d,propertyId){
  if(d?.version!==1||d.property_id!==propertyId||!revision(d.outlet_count)||!Array.isArray(d.candidates)||d.candidates.length>25)throw Error('Mapping review could not be verified.');
  for(const c of d.candidates)if(!uuid(c.id)||typeof c.name!=='string'||typeof c.already_linked!=='boolean'||typeof c.shared_active_owner!=='boolean')throw Error('Mapping candidate invalid.');
  return '<p><strong>Outlet mapping review (read-only)</strong></p><p>Same-name matches are leads, not identity verification. Verify ownership and property identity before linking. No automatic merge.</p>'+(d.candidates.length?d.candidates.map(c=>'<p>'+esc(c.name)+' · '+esc(c.already_linked?'Already linked':'Unlinked')+' · '+esc(c.shared_active_owner?'Shared active owner found; verify identity':'Owner match not verified')+'</p>').join(''):'<p>No same-name candidates found. Use verified onboarding/support.</p>');
 }
 function render(m,makeButton,makeReview){
  return '<p>Software registration, approval and customer website publication are separate. Availability depends on dates, capacity, service area and hours.</p>'+m.sections.map(s=>'<section style="margin-top:12px;padding:12px;border:1px solid #ddd;border-radius:10px;overflow-wrap:anywhere"><strong>'+esc(s.title)+'</strong><p><b>'+esc(s.status)+'</b></p><p>'+esc(s.info)+'</p>'+(s.note?'<p>'+esc(s.note)+'</p>':'')+(s.link?'<p><a href="'+esc(s.link)+'" target="_blank" rel="noopener">'+esc(s.linkLabel||'Open actual restaurant customer page')+'</a></p>':'')+'<div style="display:flex;gap:8px;flex-wrap:wrap">'+s.keys.map(k=>{const a=m.actions.find(x=>x.key===k);return makeButton(a.label,k)}).join('')+(s.reviewOutlet&&makeReview?makeReview(s.reviewOutlet):'')+'</div></section>').join('');
 }
 // The same safe read/command adapter mounts in legacy settings and Admin detail.
 function mount(target,{client,propertyId,isAdmin=false,isCurrent,onReview,ownerId}){
  let current=null,claim=null,seq=0,busy=false;
  const alive=()=>target.isConnected&&isCurrent();
  const control=(l,k)=>'<button type="button" class="btn secondary" data-presence-action="'+esc(k)+'">'+esc(l)+'</button>';
  const renderCurrent=()=>{target.innerHTML='<h2>BITE Public Presence</h2><button type="button" class="btn secondary" data-presence-action="refresh">Refresh status</button><p role="status" data-presence-message></p>'+render(current,control,onReview?id=>'<button type="button" class="btn secondary" data-presence-review="'+esc(id)+'">Review restaurant</button>':null)+(current.hotelPreview?previewForm()+'<div data-presence-preview-output role="status"></div>':'')+(current.mappingReview?'<div data-presence-mapping-output role="status">Checking mapping candidates…</div>':'')+(current.claimRequired?'<section data-presence-claim-output role="status">Checking ownership review…</section>':'');};
  const error=e=>{if(alive()){current=null;target.innerHTML='<h2>BITE Public Presence</h2><p role="alert">'+esc(e?.message||'Current public status unavailable. No change confirmed.')+'</p>'+control('Retry status','refresh');}};
  async function load(){const ticket=++seq;if(!alive())return;current=null;target.innerHTML='<h2>BITE Public Presence</h2><p role="status">Checking current server status…</p>';try{const m=await read(client,propertyId,isAdmin);if(alive()&&ticket===seq){current=m;claim=null;renderCurrent();if(m.claimRequired){const out=target.querySelector('[data-presence-claim-output]');try{const c=await readClaim(client,propertyId);if(alive()&&ticket===seq&&out?.isConnected){claim=c;out.innerHTML=claimMarkup(c,l=>uuid(ownerId)?control(l,'request-claim'):'<p>Reload the Owner workspace to request ownership review.</p>');}}catch(e){if(alive()&&ticket===seq&&out?.isConnected)out.textContent='Ownership review unavailable. Refresh status.';}}if(m.mappingReview){const out=target.querySelector('[data-presence-mapping-output]');try{const r=await client.rpc('bite_admin_outlet_mapping_review_v1',{p_property:propertyId});if(r.error)throw r.error;if(alive()&&ticket===seq&&out?.isConnected)out.innerHTML=mappingMarkup(r.data,propertyId);}catch(e){if(alive()&&ticket===seq&&out?.isConnected)out.textContent='Mapping status unavailable. Refresh; no change made.';}}}}catch(e){if(ticket===seq)error(e);}}
  target.addEventListener('submit',async e=>{
   const form=e.target;if(!form.matches('[data-presence-preview-form]')||!current?.hotelPreview||busy||!alive())return;
   e.preventDefault();const out=target.querySelector('[data-presence-preview-output]'),ticket=seq,b=form.querySelector('button');busy=true;b.disabled=true;out.textContent='Checking preview…';
   try{const payload=previewArgs(propertyId,Object.fromEntries(new FormData(form)));const r=await client.rpc('bite_owner_stay_preview_v1',payload);if(r.error)throw r.error;if(alive()&&seq===ticket&&out.isConnected)out.innerHTML=previewMarkup(previewModel(r.data,propertyId));}catch(e){if(alive()&&seq===ticket&&out.isConnected)out.textContent=e.message||'Preview unavailable.';}finally{busy=false;if(b.isConnected)b.disabled=false;}
  });
  target.addEventListener('click',async e=>{
   const b=e.target.closest('[data-presence-action],[data-presence-review]');if(!b||!target.contains(b)||busy||!alive())return;
   if(b.dataset.presenceReview){if(current?.sections.some(s=>s.reviewOutlet===b.dataset.presenceReview))onReview?.(b.dataset.presenceReview);return;}
   const k=b.dataset.presenceAction;if(k==='refresh'){await load();return;}
   if(k==='request-claim'){
    if(!current?.claimRequired||!claim||claim.active||claim.linked||!uuid(ownerId))return;
    if(!root.confirm('Send BITE a private ownership review request? No access or publication will change.')||!alive())return;
    busy=true;target.querySelectorAll('button').forEach(x=>x.disabled=true);
    const key='bite_claim_request:'+ownerId+':'+propertyId;
    try{let request=root.localStorage.getItem(key);if(!request){request=root.crypto.randomUUID();root.localStorage.setItem(key,request);}await requestClaim(client,propertyId,request);if(alive()){if(root.localStorage.getItem(key)===request)root.localStorage.removeItem(key);await load();}}catch(e){if(alive()){const out=target.querySelector('[data-presence-claim-output]');claim=null;if(out)out.textContent='Request not confirmed. Refresh and retry safely. '+(e.message||'');}}finally{busy=false;if(alive())target.querySelectorAll('button').forEach(x=>x.disabled=false);}return;
   }
   const a=current?.actions.find(x=>x.key===k);if(!a)return;
   let note='';if(a.verb==='request_changes'){note=root.prompt('Explain the required changes (5–1000 characters):');if(note===null)return;}
   if(!root.confirm(a.description)||!alive())return;
   busy=true;target.querySelectorAll('button').forEach(x=>x.disabled=true);
   try{const payload=args(current,k,note);const response=await client.rpc('bite_property_listing_command_v1',payload);if(response.error?.code==='55000'){if(alive())await load();return;}if(response.error)throw response.error;if(alive())await load();}catch(e){error(e);}finally{busy=false;if(alive())target.querySelectorAll('button').forEach(x=>x.disabled=false);}
  });
  void load();
 }
 root.BitePublicPresence={model,read,args,render,mount,previewArgs,previewModel,previewForm,previewMarkup,mappingMarkup,claimModel,claimResult,claimMarkup,readClaim,requestClaim};
})(typeof window!=='undefined'?window:globalThis);
