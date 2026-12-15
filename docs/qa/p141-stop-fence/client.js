/* REVIEW ONLY: no production bundle inclusion or automatic migration.
 * Derived stop-fence client paired only with rollback-only SQL blob
 * 33d98f08db785550f0e238710ae781ebc77989f6; original client unchanged.
 * Temporary preparation UI for a current authenticated Owner/Admin context.
 * Does not import another auth client, request credentials, publish a listing,
 * change a booking, call a provider, or assert legacy service withdrawal.
 * Must be integrated with reviewed property-scoped Owner/Admin mount points and
 * deployed only after the matching RPC phase and independent review.
 */
(function(root){
 'use strict';
 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 const states={
   not_started:'Consent not recorded',
   consent_recorded:'Owner consent recorded for future transition',
   admin_reviewed:'Separate Admin approval recorded',
   confirmed_for_cutover:'Owner confirmation recorded; cutover not performed',
   preparation_aborted:'Preparation aborted; new review required'
 };
 const labels={
   submit:['Record consent for future cutover','I consent to future BITE hotel listing activation after independent Admin review. This does not publish or change the current listing.'],
   approve:['Approve preparation','Approve this Owner’s consent for a future cutover. This does not publish or change the current listing.'],
   confirm:['Confirm future cutover','I confirm the approved future listing transition. This records consent only; actual activation requires separate release clearance.'],
   withdraw:['Withdraw preparation consent','Withdraw consent and block this planned cutover. This does not stop existing legacy public requests; coordinate a separate authorized service action if needed.'],
   abort:['Abort preparation','Abort this proposed cutover. Existing listing and public requests are not changed.']
 };
 const next={submit:'consent_recorded',approve:'admin_reviewed',confirm:'confirmed_for_cutover',
             withdraw:'preparation_aborted',abort:'preparation_aborted'};
 function valid(x,propertyId,role){
   return x&&x.version===1&&x.mode==='preparation_only'&&x.property_id===propertyId&&
     x.actor_role===role&&typeof x.name==='string'&&Number.isSafeInteger(x.revision)&&x.revision>=0&&
     Object.hasOwn(states,x.state)&&typeof x.ready==='boolean'&&
     typeof x.advancement_stopped==='boolean'&&
     x.public_route_changed===false&&x.public_visibility_verified===false&&
     x.legacy_withdrawal_requires_separate_action===true;
 }
 function allowed(x){
   if(!x||x.state==='preparation_aborted')return [];
   const a=[];
   if(x.actor_role==='owner'){
     if(!x.advancement_stopped&&x.ready&&x.revision===0&&x.state==='not_started')a.push('submit');
     if(!x.advancement_stopped&&x.ready&&x.revision===2&&x.state==='admin_reviewed')a.push('confirm');
     if(x.revision>=1&&x.revision<=3)a.push('withdraw');
   }else if(x.actor_role==='admin'){
     if(!x.advancement_stopped&&x.ready&&x.revision===1&&x.state==='consent_recorded')a.push('approve');
     if(x.revision>=1&&x.revision<=3)a.push('abort');
   }
   return a;
 }
 function mount(target,{client,propertyId,role,isCurrent}){
   if(!target||!client||typeof client.rpc!=='function'||!UUID.test(propertyId)||
       !['owner','admin'].includes(role)||typeof isCurrent!=='function')
     throw Error('Explicit current authenticated property context required.');
   let current=null,busy=false,disposed=false,seq=0;
   const alive=()=>!disposed&&target.isConnected&&isCurrent();
   function el(tag,text){const n=document.createElement(tag);n.textContent=text;return n;}
   function draw(message){
     if(!alive())return;
     target.replaceChildren(el('h2','Hotel cutover preparation — not public listing'));
     target.append(el('p','Current customer listing, booking requests and food services are not controlled by this preparation. Do not treat consent as a completed deployment.'));
     const msg=el('p',message||'');msg.setAttribute('role','status');target.append(msg);
     const refresh=el('button','Refresh verified preparation status');refresh.type='button';
     refresh.disabled=busy;refresh.addEventListener('click',()=>load());target.append(refresh);
     if(!current)return;
     target.append(el('h3',current.name),el('p',states[current.state]),
       el('p',current.ready?'Hotel profile/rate prerequisites available.':'Hotel readiness has not been established.'));
     if(current.advancement_stopped){
       target.append(el('p','Cutover preparation stopped. No new consent, approval or confirmation is allowed. Existing records and authorized withdrawal or abort are preserved. Current public service is unchanged.'));
     }
     for(const key of allowed(current)){
       const b=el('button',labels[key][0]);b.type='button';b.disabled=busy;
       b.addEventListener('click',()=>command(key));target.append(b);
     }
   }
   async function load(message){
     if(!alive()||busy)return;
     const ticket=++seq;current=null;busy=true;draw('Checking current preparation status…');
     try{
       const r=await client.rpc('bite_hotel_cutover_preparation_read_v1',{p_property:propertyId});
       if(r.error||!valid(r.data,propertyId,role))throw Error('Read unavailable');
       if(alive()&&ticket===seq){current=r.data;busy=false;draw(message||'Verified preparation status. No public activation confirmed.');}
     }catch(_){
       if(alive()&&ticket===seq){busy=false;current=null;draw('Preparation status unavailable. No change confirmed.');}
     }finally{if(ticket===seq)busy=false;}
   }
   async function command(key){
     if(!alive()||busy||!allowed(current).includes(key))return;
     if(!root.confirm(labels[key][1]))return;
     if(!alive()||busy||!allowed(current).includes(key))return;
     const revision=current.revision,ticket=++seq;busy=true;current=null;draw('Recording explicit preparation action…');
     try{
       const r=await client.rpc('bite_hotel_cutover_preparation_command_v1',
         {p_property:propertyId,p_action:key,p_expected:revision});
       if(r.error&&r.error.code==='55000'){
         if(!alive()||ticket!==seq)return;
         busy=false;
         await load('Preparation action blocked; review refreshed status. Do not repeat blindly.');
         return;
       }
       const d=r.data;
       if(r.error||!d||d.version!==1||d.mode!=='preparation_only'||
         d.property_id!==propertyId||d.revision!==revision+1||d.state!==next[key]||
         d.public_route_changed!==false||d.public_visibility_verified!==false)throw Error('Ambiguous write');
       if(!alive()||ticket!==seq)return;
       busy=false;await load('Action response received; confirm current server status below. No public activation performed.');
     }catch(_){
       if(alive()&&ticket===seq){
         busy=false;current=null;
         draw('Action result unavailable or changed. Refresh and review server status before doing anything else; do not repeat the action blindly.');
       }
     }finally{if(ticket===seq)busy=false;}
   }
   load();
   return ()=>{disposed=true;++seq;};
 }
 root.BiteHotelCutoverStopFenceReview=Object.freeze({mount});
})(window);
