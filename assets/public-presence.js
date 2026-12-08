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
   const keys=[];
   if(isAdmin){
    if(h.state==='pending_review'&&h.ready)keys.push(action('hotel',null,'approve',h.revision,'Approve hotel','Approve this hotel for public listing. This will not publish it.'));
    if(['pending_review','approved_unpublished','published'].includes(h.state))keys.push(action('hotel',null,'request_changes',h.revision,'Request changes / suspend','Remove public availability and request changes. Existing requests and stays remain.'));
   }else{
    if(['draft','paused','changes_requested'].includes(h.state)&&h.ready)keys.push(action('hotel',null,'submit',h.revision,'Submit for review','I consent to public hotel information and room offers appearing on BITE after approval and my publication.'));
    if(h.state==='approved_unpublished'&&h.ready)keys.push(action('hotel',null,'publish',h.revision,'Publish hotel','Make eligible hotel room offers available on the customer website.'));
    if(['published','pending_review','approved_unpublished'].includes(h.state))keys.push(action('hotel',null,'pause',h.revision,'Pause hotel listing','Withdraw hotel publication consent and stop new public requests. Existing requests and stays remain.'));
   }
   const status=h.state==='published'?(h.published_eligible?'Published — eligible; dates and capacity apply':'Published setting saved — currently ineligible'):states[h.state];
   sections.push({title:'Hotel listing',status,info:h.configured_room_types+' configured room type(s). '+(h.ready?'Profile and room setup available.':'Complete public address and an active room type/rate in Reservations.'),note:typeof h.note==='string'?h.note:'',keys});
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
  return {propertyId,name:d.name,isAdmin,sections,actions};
 }
 async function read(client,propertyId,isAdmin){
  const r=await client.rpc('bite_property_public_presence_v1',{p_property:propertyId});if(r.error)throw r.error;return model(r.data,propertyId,isAdmin);
 }
 function args(m,key,note=''){
  const a=m?.actions.find(x=>x.key===key);if(!a)throw Error('Listing action unavailable. Refresh first.');
  if(a.verb==='request_changes'&&(typeof note!=='string'||note.trim().length<5||note.trim().length>1000))throw Error('Enter a reason (5–1000 characters).');
  return {p_property:m.propertyId,p_channel:a.channel,p_outlet:a.outlet,p_action:a.verb,p_expected:a.rev,p_note:a.verb==='request_changes'?note.trim():''};
 }
 function render(m,makeButton,makeReview){
  return '<p>Software registration, approval and customer website publication are separate. Availability depends on dates, capacity, service area and hours.</p>'+m.sections.map(s=>'<section style="margin-top:12px;padding:12px;border:1px solid #ddd;border-radius:10px;overflow-wrap:anywhere"><strong>'+esc(s.title)+'</strong><p><b>'+esc(s.status)+'</b></p><p>'+esc(s.info)+'</p>'+(s.note?'<p>'+esc(s.note)+'</p>':'')+(s.link?'<p><a href="'+esc(s.link)+'" target="_blank" rel="noopener">Open actual restaurant customer page</a></p>':'')+'<div style="display:flex;gap:8px;flex-wrap:wrap">'+s.keys.map(k=>{const a=m.actions.find(x=>x.key===k);return makeButton(a.label,k)}).join('')+(s.reviewOutlet&&makeReview?makeReview(s.reviewOutlet):'')+'</div></section>').join('');
 }
 // The same safe read/command adapter mounts in legacy settings and Admin detail.
 function mount(target,{client,propertyId,isAdmin=false,isCurrent,onReview}){
  let current=null,seq=0,busy=false;
  const alive=()=>target.isConnected&&isCurrent();
  const control=(l,k)=>'<button type="button" class="btn secondary" data-presence-action="'+esc(k)+'">'+esc(l)+'</button>';
  const renderCurrent=()=>{target.innerHTML='<h2>BITE Public Presence</h2><button type="button" class="btn secondary" data-presence-action="refresh">Refresh status</button><p role="status" data-presence-message></p>'+render(current,control,onReview?id=>'<button type="button" class="btn secondary" data-presence-review="'+esc(id)+'">Review restaurant</button>':null);};
  const error=e=>{if(alive()){current=null;target.innerHTML='<h2>BITE Public Presence</h2><p role="alert">'+esc(e?.message||'Current public status unavailable. No change confirmed.')+'</p>'+control('Retry status','refresh');}};
  async function load(){const ticket=++seq;if(!alive())return;current=null;target.innerHTML='<h2>BITE Public Presence</h2><p role="status">Checking current server status…</p>';try{const m=await read(client,propertyId,isAdmin);if(alive()&&ticket===seq){current=m;renderCurrent();}}catch(e){if(ticket===seq)error(e);}}
  target.addEventListener('click',async e=>{
   const b=e.target.closest('[data-presence-action],[data-presence-review]');if(!b||!target.contains(b)||busy||!alive())return;
   if(b.dataset.presenceReview){if(current?.sections.some(s=>s.reviewOutlet===b.dataset.presenceReview))onReview?.(b.dataset.presenceReview);return;}
   const k=b.dataset.presenceAction;if(k==='refresh'){await load();return;}
   const a=current?.actions.find(x=>x.key===k);if(!a)return;
   let note='';if(a.verb==='request_changes'){note=root.prompt('Explain the required changes (5–1000 characters):');if(note===null)return;}
   if(!root.confirm(a.description)||!alive())return;
   busy=true;target.querySelectorAll('button').forEach(x=>x.disabled=true);
   try{const payload=args(current,k,note);const response=await client.rpc('bite_property_listing_command_v1',payload);if(response.error)throw response.error;if(alive())await load();}catch(e){error(e);}finally{busy=false;if(alive())target.querySelectorAll('button').forEach(x=>x.disabled=false);}
  });
  void load();
 }
 root.BitePublicPresence={model,read,args,render,mount};
})(typeof window!=='undefined'?window:globalThis);
