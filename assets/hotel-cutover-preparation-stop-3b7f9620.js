/* REVIEW ONLY: draft integration; no production deployment or automatic migration.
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
 const revisions={not_started:0,consent_recorded:1,admin_reviewed:2,confirmed_for_cutover:3};
 const next={submit:'consent_recorded',approve:'admin_reviewed',confirm:'confirmed_for_cutover',
             withdraw:'preparation_aborted',abort:'preparation_aborted'};
 function valid(x,propertyId,role){
   return x&&x.version===1&&x.mode==='preparation_only'&&x.property_id===propertyId&&
     x.actor_role===role&&typeof x.name==='string'&&Number.isSafeInteger(x.revision)&&x.revision>=0&&
     typeof x.advancement_stopped==='boolean'&&Object.hasOwn(states,x.state)&&UUID.test(propertyId)&&
     (x.state==='preparation_aborted'?[2,3,4].includes(x.revision):revisions[x.state]===x.revision)&&typeof x.ready==='boolean'&&
     x.public_route_changed===false&&x.public_visibility_verified===false&&
     x.legacy_withdrawal_requires_separate_action===true;
 }
 function allowed(x){
   if(!x||!valid(x,x.property_id,x.actor_role)||x.state==='preparation_aborted')return [];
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
 async function read(client,propertyId,role){
   const r=await client.rpc('bite_hotel_cutover_preparation_read_v1',{p_property:propertyId});
   if(r.error)throw r.error;
   if(!valid(r.data,propertyId,role))throw Error('Preparation status is invalid.');
   return r.data;
 }
 async function discoverAdmin(client){
   const r=await client.rpc('bite_hotel_cutover_preparation_read_v1',{p_property:null});
   if(r.error)throw r.error;
   if(!r.data||!valid(r.data,r.data.property_id,'admin'))throw Error('Preparation scope unavailable.');
   return r.data;
 }
 async function probe(client,propertyId,role){
   try{return await read(client,propertyId,role);}
   catch(e){
     if(['PGRST202','42883','42501'].includes(e?.code))return null;
     throw e;
   }
 }
 async function write(client,propertyId,role,current,key){
   if(!valid(current,propertyId,role)||!allowed(current).includes(key))throw Error('Refresh verified preparation status first.');
   const revision=current.revision;
   const r=await client.rpc('bite_hotel_cutover_preparation_command_v1',
     {p_property:propertyId,p_action:key,p_expected:revision});
   if(r.error?.code==='55000')throw Object.assign(Error('Preparation stopped. Refresh status.'),{code:'55000'});
   const d=r.data;
   if(r.error||!d||d.version!==1||d.mode!=='preparation_only'||d.property_id!==propertyId||
      d.revision!==revision+1||d.state!==next[key]||d.public_route_changed!==false||
      d.public_visibility_verified!==false)throw Error('Preparation action result unconfirmed.');
   return d;
 }
 async function mountIfEligible(target,options,fallback){
   const alive=()=>target?.isConnected&&options.isCurrent();
   if(!alive())return;
   target.textContent='Checking scoped hotel preparation status…';
   try{
     const initial=await probe(options.client,options.propertyId,options.role);
     if(!alive())return;
     if(initial)mount(target,{...options,initial});else fallback();
   }catch(_){
     if(!alive())return;
     target.replaceChildren();
     const message=document.createElement('p');message.setAttribute('role','alert');
     message.textContent='Preparation status unavailable. Refresh before changing listing controls.';
     const retry=document.createElement('button');retry.type='button';retry.className='btn secondary';
     retry.textContent='Refresh status';retry.addEventListener('click',()=>mountIfEligible(target,options,fallback));
     target.append(message,retry);
   }
 }
 function mount(target,{client,propertyId,role,isCurrent,initial=null}){
   if(!target||!client||typeof client.rpc!=='function'||!UUID.test(propertyId)||
       !['owner','admin'].includes(role)||typeof isCurrent!=='function')
     throw Error('Explicit current authenticated property context required.');
   let current=valid(initial,propertyId,role)?initial:null,busy=false,disposed=false,seq=0;
   const alive=()=>!disposed&&target.isConnected&&isCurrent();
   function el(tag,text){const n=document.createElement(tag);n.textContent=text;return n;}
   function draw(message){
     if(!alive())return;
     target.replaceChildren(el('h2','Hotel cutover preparation — not public listing'));
     target.append(el('p','Current customer listing, booking requests and food services are not controlled by this preparation. Do not treat consent as a completed deployment.'));
     const msg=el('p',message||'');msg.setAttribute('role','status');target.append(msg);
     const refresh=el('button','Refresh verified preparation status');refresh.type='button';
     refresh.className='btn secondary';refresh.disabled=busy;refresh.addEventListener('click',()=>load());target.append(refresh);
     if(!current)return;
     target.append(el('h3',current.name),el('p',states[current.state]),
       el('p',current.ready?'Hotel profile/rate prerequisites available.':'Hotel readiness has not been established.'));
     if(current.advancement_stopped)target.append(el('p','Preparation has stopped. Existing consent can still be withdrawn or aborted. Current listings and bookings are unchanged.'));
     for(const key of allowed(current)){
       const b=el('button',labels[key][0]);b.type='button';b.className='btn secondary';b.disabled=busy;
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
     const before=current,ticket=++seq;busy=true;current=null;draw('Recording explicit preparation action…');
     try{
       const d=await write(client,propertyId,role,before,key);
       if(!alive()||ticket!==seq)return;
       const verified=await read(client,propertyId,role);
       if(!alive()||ticket!==seq)return;
       if(verified.revision!==d.revision||verified.state!==d.state)throw Error('Preparation readback changed.');
       current=verified;busy=false;draw('Preparation action verified. No public activation performed.');
     }catch(err){
       if(alive()&&ticket===seq&&err?.code==='55000'){
         busy=false;
         return await load('Action blocked. Review the refreshed status before continuing.');
       }
       if(alive()&&ticket===seq){
         busy=false;current=null;
         draw('Action result unavailable or changed. Refresh and review server status before doing anything else; do not repeat the action blindly.');
       }
     }finally{if(ticket===seq)busy=false;}
   }
   if(current)draw('Verified preparation status. No public activation confirmed.');else load();
   return ()=>{disposed=true;++seq;};
 }
 root.BiteHotelCutoverPreparationReview=Object.freeze({mount,mountIfEligible,probe,read,write,valid,allowed,discoverAdmin,
   states:Object.freeze(states),labels:Object.freeze(Object.fromEntries(Object.entries(labels).map(([k,v])=>[k,Object.freeze(v)])))});
})(window);
