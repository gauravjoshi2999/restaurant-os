/* Customer tools use the signed-in client's RLS. Never store contact/address data locally. */
(function(){
 'use strict';
 const pendingKey='bite_pending_checkout_v2',dismissedPendingKey='bite_hidden_payment_reminder';let favouritesUser=null,offersToken=0,restoreToken=0,recoveryBusy=false,lastRestoreAttemptKey=null;
 const notice=(message)=>{let el=document.getElementById('biteCustomerNotice');if(!el){el=document.createElement('div');el.id='biteCustomerNotice';el.className='bite-toast';el.setAttribute('role','status');document.body.append(el);}el.textContent=message;el.hidden=false;clearTimeout(notice.timer);notice.timer=setTimeout(()=>el.hidden=true,7000);};
 const readPending=()=>{try{return JSON.parse(localStorage.getItem(pendingKey)||'null');}catch{return null;}};
 function savePendingCheckout(){try{if(!pendingLiveCheckout){localStorage.removeItem(pendingKey);return;}localStorage.setItem(pendingKey,JSON.stringify({customerId:activeCustomerId,id:pendingLiveCheckout.id,key:checkoutRequestKey,restaurantId:pendingLiveCheckout.restaurantId||null,cartSignature:pendingLiveCheckout.cartSignature||null,intentCreatedAt:pendingLiveCheckout.intentCreatedAt||null,started:pendingLiveCheckout.started,verifyOnly:pendingLiveCheckout.verifyOnly,sessionNeedsReplacement:!!pendingLiveCheckout.sessionNeedsReplacement,confirmationRequired:!!pendingLiveCheckout.confirmationRequired,expectedAmount:pendingLiveCheckout.expectedAmount,amountReviewRequired:pendingLiveCheckout.amountReviewRequired,recoveredEarlierPayment:!!pendingLiveCheckout.recoveredEarlierPayment}));}catch{}}
 function saveCheckoutKey(key){try{localStorage.setItem(pendingKey,JSON.stringify({customerId:activeCustomerId,key}));}catch{}}
 function dismissPendingPaymentBanner(id){
  if(id)try{sessionStorage.setItem(dismissedPendingKey,id);}catch{}
  $('pendingPaymentBanner')?.remove();
 }
 function renderPendingPaymentBanner(){
  let bar=$('pendingPaymentBanner');
  if(!pendingLiveCheckout){bar?.remove();return;}
  let dismissed=false;
  try{dismissed=sessionStorage.getItem(dismissedPendingKey)===pendingLiveCheckout.id;}catch{}
  if(dismissed||(window.BiteCheckoutUX?.freshCartRequested&&!pendingLiveCheckout.recoveredEarlierPayment)){bar?.remove();return;}
  if(!bar){bar=document.createElement('div');bar.id='pendingPaymentBanner';bar.className='bite-pending-banner';$('homeView').prepend(bar);}
  bar.replaceChildren();
  const message=document.createElement('span');message.textContent=pendingLiveCheckout.confirmationRequired&&!pendingLiveCheckout.started?'Restaurant confirmation pending · No payment collected':pendingLiveCheckout.restoreUnavailable?'Previous payment status unavailable':'Previous payment not confirmed';
  const check=document.createElement('button');check.type='button';check.className='secondary';check.textContent=pendingLiveCheckout.confirmationRequired&&!pendingLiveCheckout.started?'View confirmation':'Check status';check.dataset.pendingCheck='';
  const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='bite-pending-dismiss';dismiss.textContent='×';dismiss.setAttribute('aria-label','Dismiss payment reminder');
  check.addEventListener('click',()=>{
   if(pendingLiveCheckout?.confirmationRequired&&!pendingLiveCheckout.started&&
      !window.BiteCheckoutUX?.freshCartRequested){
    if(window.BiteCustomerConfirmationOpen?.())return;
   }
   window.BiteCheckoutUX?.showPending?.();
  });
  dismiss.addEventListener('click',()=>dismissPendingPaymentBanner(pendingLiveCheckout?.id));
  bar.append(message,check,dismiss);
 }
 async function restorePendingCheckout(userId){
  if(BITE_SANDBOX_CHECKOUT||!userId||activeCustomerId!==userId)return;
  const saved=readPending();
  if(!saved||saved.customerId!==userId||(!saved.id&&!saved.key))return;
  // Login may call getSession and onAuthStateChange together. One RLS lookup
  // per signed-in account/intent avoids duplicate errors and payment checks.
  const attemptKey=[userId,saved.id||'',saved.key||''].join('|');
  if(lastRestoreAttemptKey===attemptKey)return;
  lastRestoreAttemptKey=attemptKey;
  const token=++restoreToken;
  let verifiedRead=false,restored=null,timer;
  recoveryBusy=true;
  checkoutRequestKey=saved.key||null;
  if(saved.id)pendingLiveCheckout={
   id:saved.id,restaurantId:saved.restaurantId||null,
   cartSignature:saved.cartSignature||null,intentCreatedAt:saved.intentCreatedAt||null,
   session:null,started:!!saved.started,verifyOnly:true,confirmationRequired:!!saved.confirmationRequired,
   sessionNeedsReplacement:!!saved.sessionNeedsReplacement,recoveredEarlierPayment:!!saved.recoveredEarlierPayment,
   expectedAmount:Number.isFinite(Number(saved.expectedAmount))?Number(saved.expectedAmount):null
  };
  const provisional=pendingLiveCheckout,keyAtStart=checkoutRequestKey;
  const current=()=>token===restoreToken&&activeCustomerId===userId&&pendingLiveCheckout===provisional&&checkoutRequestKey===keyAtStart;
  try{
   let q=sb.from('bite_live_checkout_intents')
    .select('id,status,provider_order_id,provider_attempted_at,confirmation_required,amount,restaurant_id,created_at,delivery_type,priced_items,food_subtotal,delivery_fee,discount_amount,coupon_code,address_snapshot,customer_snapshot,customer_note')
    .eq('customer_id',userId);
   q=saved.id?q.eq('id',saved.id):q.eq('checkout_key',saved.key);
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Previous payment lookup timed out')),15000);});
   const {data,error}=await Promise.race([q.maybeSingle(),deadline]);
   if(!current())return;
   if(error)throw error;
   if(data&&(typeof data.id!=='string'||!data.id||(saved.id&&data.id!==saved.id)))throw Error('Previous payment reference could not be verified');
   if(!data&&saved.id&&(saved.started||saved.sessionNeedsReplacement||saved.recoveredEarlierPayment))throw Error('Previous payment status unavailable');
   const attempted=!!(data?.provider_order_id||data?.provider_attempted_at);
   if(!data||data.status==='activated'||(['failed','expired'].includes(data.status)&&!attempted)){
    // Only a successful own-account server read may retire a local recovery.
    pendingLiveCheckout=null;checkoutRequestKey=null;
    savePendingCheckout();$('pendingPaymentBanner')?.remove();
    return;
   }
   checkoutRequestKey=saved.key||null;
   const lines=Array.isArray(data.priced_items)?data.priced_items:[];
   pendingLiveCheckout={
    id:data.id,restaurantId:data.restaurant_id,
    cartSignature:biteCheckoutCartSignature(data.restaurant_id,
      lines.map(i=>[i.menu_item_id,i.quantity])),
    intentCreatedAt:data.created_at,session:null,
    started:!!data.provider_order_id||!!data.provider_attempted_at||!!saved.started,
    verifyOnly:!!data.provider_order_id||!!data.provider_attempted_at||!!saved.started||!!saved.sessionNeedsReplacement,
    sessionNeedsReplacement:!!saved.sessionNeedsReplacement,recoveredEarlierPayment:!!saved.recoveredEarlierPayment,
    confirmationRequired:!!data.confirmation_required||!!saved.confirmationRequired,expectedAmount:Number(data.amount)
   };
   restored=pendingLiveCheckout;
   savePendingCheckout();
   if(saved.recoveredEarlierPayment){
    // A recovered prior payment must never overwrite the newer cart/address.
    if(window.BiteCheckoutUX)window.BiteCheckoutUX.freshCartRequested=true;
    renderPendingPaymentBanner();
    if(typeof syncCheckoutPaymentButton==='function')syncCheckoutPaymentButton();
    verifiedRead=true;
    return;
   }
   $('checkoutRestaurant').textContent=(restaurants.find(r=>r.id===data.restaurant_id)?.name||'Pending restaurant checkout')+' · Saved payment';
   $('checkoutSummary').innerHTML=lines.map(i=>
    '<div class="summaryrow"><span>'+safe(i.item_name)+' × '+Number(i.quantity)+'</span><strong>'+
    money(Number(i.unit_price)*Number(i.quantity))+'</strong></div>'
   ).join('')+
    '<div class="summaryrow"><span>Delivery</span><strong>'+money(data.delivery_fee)+'</strong></div>'+
    (Number(data.discount_amount)>0?'<div class="summaryrow"><span>Discount '+safe(data.coupon_code)+'</span><strong>−'+money(data.discount_amount)+'</strong></div>':'')+
    '<div class="summaryrow"><strong>Saved total</strong><strong>'+money(data.amount)+'</strong></div>';
   $('checkoutName').value=data.customer_snapshot?.full_name||'';
   $('checkoutPhone').value=data.customer_snapshot?.phone||'';
   document.querySelectorAll('input[name="deliveryMode"]').forEach(input=>{input.checked=input.value===data.delivery_type;});
   $('customerNote').value=data.customer_note||'';
   $('addressLabel').value=data.address_snapshot?.label||'Home';
   $('deliveryFields').classList.toggle('hidden',data.delivery_type!=='delivery');
   $('savedAddressSection').classList.add('hidden');
   if(data.delivery_type==='delivery'){
    const address=data.address_snapshot||{};
    $('newAddressFields').classList.remove('hidden');
    for(const [key,id] of Object.entries({
     address_line:'addressLine',landmark:'addressLandmark',city:'addressCity',
     state:'addressState',postal_code:'addressPostal'
    }))$(id).value=address[key]||'';
   }
   if(pendingLiveCheckout.confirmationRequired)window.BiteOrderConfirmation?.watch(sb,data.id,()=>syncCheckoutPaymentButton());
   renderPendingPaymentBanner();
   if(typeof syncCheckoutPaymentButton==='function')syncCheckoutPaymentButton();
   verifiedRead=true;
  }catch(error){
   if(!current())return;
   // Background restoration failure is not proof of payment success/failure.
   // No automatic toast; retain the same intent and offer manual status checking.
   console.warn('Background previous-payment restore unavailable',error);
   if(saved.id&&pendingLiveCheckout?.id===saved.id){
    pendingLiveCheckout.verifyOnly=true;
    pendingLiveCheckout.session=null;
    pendingLiveCheckout.restoreUnavailable=true;
    renderPendingPaymentBanner();
   }
  }finally{
   clearTimeout(timer);
   if(token===restoreToken){
    recoveryBusy=false;
    // Never launch a second provider request after a failed database restore.
    if(verifiedRead&&activeCustomerId===userId&&pendingLiveCheckout===restored&&pendingLiveCheckout?.id===saved.id&&(!pendingLiveCheckout.confirmationRequired||pendingLiveCheckout.started)){
     void checkPendingCustomerPayment({background:true});
    }
   }
  }
 }
 async function recoverEarlierPayment(previousId,currentId,accountId){
  if(!accountId||activeCustomerId!==accountId||pendingLiveCheckout?.id!==currentId||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(previousId)||previousId===currentId)return false;
  const pending=pendingLiveCheckout,key=checkoutRequestKey,epoch=restoreToken;
  const current=()=>restoreToken===epoch&&activeCustomerId===accountId&&pendingLiveCheckout===pending&&checkoutRequestKey===key;
  let timer,result;
  try{
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Earlier payment lookup timed out')),15000);});
   result=await Promise.race([sb.from('bite_live_checkout_intents').select('id,customer_id,checkout_key,restaurant_id,created_at,status,provider_order_id,provider_attempted_at,confirmation_required,amount').eq('customer_id',accountId).eq('id',previousId).maybeSingle(),deadline]);
  }catch{return false;}
  finally{clearTimeout(timer);}
  if(!current())return false;
  const {data,error}=result||{};
  if(error||!data||data.id!==previousId||data.customer_id!==accountId)return false;
  // Do not replace the fresh cart or contact/address fields with earlier data.
  // The saved reference is for status verification only.
  checkoutRequestKey=data.checkout_key||null;
  pendingLiveCheckout={id:data.id,restaurantId:data.restaurant_id,intentCreatedAt:data.created_at,session:null,started:true,verifyOnly:true,confirmationRequired:!!data.confirmation_required,expectedAmount:Number(data.amount),recoveredEarlierPayment:true};
  if(window.BiteCheckoutUX)window.BiteCheckoutUX.freshCartRequested=true;
  savePendingCheckout();renderPendingPaymentBanner();
  return true;
 }
 async function loadFavourites(){const user=activeCustomerId;if(!user){favouriteRestaurantIds.clear();renderFavouriteButton();return;}try{const {data,error}=await sb.from('bite_customer_favourites').select('restaurant_id').eq('customer_id',user);if(error)throw error;if(user!==activeCustomerId)return;favouritesUser=user;favouriteRestaurantIds=new Set((data||[]).map(x=>x.restaurant_id));renderFavouriteButton();renderRestaurants();}catch{favouritesUser=null;}}
 function renderFavouriteButton(){let button=$('restaurantFavourite');if(!button){button=document.createElement('button');button.id='restaurantFavourite';button.className='secondary bite-favourite';button.type='button';$('restaurantDescription').after(button);button.addEventListener('click',toggleFavourite);}const saved=activeRestaurant&&favouriteRestaurantIds.has(activeRestaurant.id);button.textContent=saved?'♥ Saved to favourites':'♡ Save restaurant';button.setAttribute('aria-pressed',String(!!saved));}
 async function toggleFavourite(){if(!activeCustomerId){showAuth('login');return;}const button=$('restaurantFavourite'),rid=activeRestaurant?.id;if(!rid)return;button.disabled=true;try{if(favouritesUser!==activeCustomerId)await loadFavourites();const exists=favouriteRestaurantIds.has(rid);const r=exists?await sb.from('bite_customer_favourites').delete().eq('customer_id',activeCustomerId).eq('restaurant_id',rid):await sb.from('bite_customer_favourites').insert({customer_id:activeCustomerId,restaurant_id:rid});if(r.error)throw r.error;exists?favouriteRestaurantIds.delete(rid):favouriteRestaurantIds.add(rid);renderFavouriteButton();renderRestaurants();}catch(e){notice(e.message||'Favourite save nahi hua.');}finally{button.disabled=false;}}
 function renderCategories(){if(!storefrontCategories.length)return;$('homeCategories').innerHTML='<button class="home-category '+(activeFilter==='all'?'active':'')+'" type="button" data-home-filter="all" aria-pressed="'+(activeFilter==='all')+'"><span class="category-photo"><img src="assets/food/fresh-200.jpg" alt=""></span><span>Everything</span></button>'+storefrontCategories.map(c=>'<button class="home-category '+(activeFilter===c.cuisine_tag?'active':'')+'" type="button" data-home-filter="'+safe(c.cuisine_tag)+'" aria-pressed="'+(activeFilter===c.cuisine_tag)+'"><span class="category-photo"><img src="assets/food/'+safe(c.image_key==='meal'?'meal-800':c.image_key+'-200')+'.jpg" loading="lazy" alt=""></span><span>'+safe(c.name)+'</span></button>').join('');}
 function showServerQuote(data){$('checkoutSummary').innerHTML=(data.priced_items||[]).map(i=>'<div class="summaryrow"><span>'+safe(i.item_name)+' × '+Number(i.quantity)+'</span><strong>'+money(Number(i.unit_price)*Number(i.quantity))+'</strong></div>').join('')+'<div class="summaryrow"><span>Delivery</span><strong>'+money(data.delivery_fee)+'</strong></div>'+(Number(data.discount_amount)>0?'<div class="summaryrow"><span>Discount</span><strong>−'+money(data.discount_amount)+'</strong></div>':'')+'<div class="summaryrow"><strong>Updated total</strong><strong>'+money(data.amount)+'</strong></div>';}
 function resetCoupon(){appliedCheckoutCoupon=null;if($('checkoutCouponStatus'))$('checkoutCouponStatus').textContent='';if($('removeCheckoutCoupon'))$('removeCheckoutCoupon').hidden=true;}
 async function applyCoupon(code){if(BITE_SANDBOX_CHECKOUT){notice('Coupons live checkout par apply hote hain. Sandbox mein discount promise nahi kiya jayega.');return;}if(pendingLiveCheckout){notice('Pending checkout ki rakam lock hai. Pehle payment status check karein.');return;}
  const button=$('applyCheckoutCoupon');button.disabled=true;try{const subtotal=cartEntries().reduce((sum,[id,q])=>sum+Number(menuItems.find(m=>m.id===id)?.price||0)*q,0);const {data,error}=await sb.rpc('bite_coupon_quote',{p_restaurant_id:activeRestaurant.id,p_code:code,p_food_subtotal:subtotal});if(error)throw error;appliedCheckoutCoupon=data;checkoutRequestKey=null;$('checkoutCoupon').value=data.code;$('checkoutCouponStatus').textContent='You save '+money(data.discount_amount)+(data.terms?' · '+data.terms:'');$('removeCheckoutCoupon').hidden=false;await refreshCheckoutZoneEstimate();}catch(e){resetCoupon();$('checkoutCouponStatus').textContent=e.message||'Coupon apply nahi hua.';await refreshCheckoutZoneEstimate();}finally{button.disabled=false;}}
 async function loadOffers(){const token=++offersToken,rid=activeRestaurant?.id;if(!rid)return;try{const {data,error}=await sb.from('bite_coupons').select('code,title,minimum_order,terms,restaurant_id').eq('is_active',true).or('restaurant_id.is.null,restaurant_id.eq.'+rid).lte('starts_at',new Date().toISOString()).gt('ends_at',new Date().toISOString()).limit(12);if(error)throw error;if(token!==offersToken)return;$('checkoutOffers').innerHTML=(data||[]).map(c=>'<button type="button" class="bite-offer" data-offer="'+safe(c.code)+'"><strong>'+safe(c.code)+' · '+safe(c.title)+'</strong><small>Min. '+money(c.minimum_order)+(c.terms?' · '+safe(c.terms):'')+'</small></button>').join('');}catch{$('checkoutOffers').textContent='Available offers abhi load nahi hue. Coupon code manually try kar sakte hain.';}}
 async function chooseAddress(){if(!activeCustomerId){showAuth('login');return;}try{const {data,error}=await sb.from('customer_addresses').select('id,label,address_line,city,postal_code').order('is_default',{ascending:false});if(error)throw error;const usable=(data||[]).filter(a=>/^\d{6}$/.test(a.postal_code||''));if(!usable.length){notice('Pehle Account mein 6-digit PIN ke saath address save karein.');openAccountView();return;}
  const dialog=document.createElement('dialog');dialog.className='bite-choice-dialog';dialog.innerHTML='<form method="dialog"><h2>Choose delivery address</h2>'+usable.map(a=>'<button class="bite-address-choice" value="'+safe(a.id)+'"><strong>'+safe(a.label)+'</strong><span>'+safe(a.address_line)+', '+safe(a.city)+' · '+safe(a.postal_code)+'</span></button>').join('')+'<button class="secondary" value="">Close</button></form>';document.body.append(dialog);dialog.addEventListener('close',()=>{if(dialog.returnValue){const selected=usable.find(a=>a.id===dialog.returnValue);if(selected){$('discoveryPinInput').value=selected.postal_code;setPin(selected.postal_code);window.discoveryAddressId=selected.id;}}dialog.remove();});dialog.showModal();
 }catch(e){notice(e.message||'Address load nahi hua.');}}
 async function setPin(pin){if(!/^\d{6}$/.test(pin)){notice('Sahi 6-digit PIN code dalein.');return;}currentDiscoveryPin=pin;try{localStorage.setItem('bite_discovery_pin',pin);}catch{}$('customerLocationLabel').textContent='Location selected';$('discoveryLocationStatus').textContent='Delivery restaurants for PIN '+pin+'. Pickup ke liye Pickup filter chunein.';await loadRestaurants();}
 async function reorder(id){if(pendingLiveCheckout){notice('Pehle pending payment ka status check karein.');return;}try{const {data,error}=await sb.rpc('bite_reorder_items',{p_order_id:id});if(error)throw error;const available=(data.items||[]).filter(i=>i.available===true&&i.menu_item_id&&i.price!=null&&Number.isFinite(Number(i.price))&&Number(i.price)>=0);if(!available.length)throw Error('Is order ke items ab available nahi hain. Restaurant ka latest menu dekhein.');const unavailable=(data.items||[]).filter(i=>!i.available||!i.menu_item_id||i.price==null);if(!restaurants.some(r=>r.id===data.restaurant_id))await loadRestaurants();const savedForReorder=readSavedCustomerCart();const storedCartExists=!!(savedForReorder?.items&&Object.values(savedForReorder.items).some(q=>Number(q)>0));const existingCart=!!(cartEntries().length||storedCartExists);const consent=window.BiteReorderReview?await window.BiteReorderReview.promptReview(data.items,{hasExistingCart:existingCart}):confirm('Review latest menu prices and unavailable items. '+(existingCart?'Current cart will be replaced. ':'')+'Continue to cart?');if(!consent)return;const opened=await openRestaurant(data.restaurant_id,{cartSwitchConfirmed:true,requiredMenuIds:available.map(item=>item.menu_item_id)});if(!opened||activeRestaurant?.id!==data.restaurant_id)throw Error('Restaurant menu unavailable. Your previous cart is safe.');cart={};itemNotes={};$('customerNote').value='';$('cartOrderNote').value='';$('checkoutCutlery').checked=false;available.forEach(i=>{if(menuItems.some(m=>m.id===i.menu_item_id))cart[i.menu_item_id]=Math.min(99,Number(i.quantity));});renderCart();renderMenuItems();openCartModal();notice('Latest prices ke saath cart taiyar hai. Review karke checkout karein.'+(unavailable.length?' Unavailable: '+unavailable.map(x=>x.name).join(', '):''));}catch(e){notice(e.message||'Order again nahi ho paaya.');}}
 async function invoice(id,button){if(button)button.disabled=true;try{const {data,error}=await sb.rpc('bite_customer_invoice',{p_order_id:id});if(error)throw error;await BiteInvoice.download(data);}catch(e){notice(e.message||'Bill download nahi hua.');}finally{if(button)button.disabled=false;}}
 function renderAccountExtras(){if($('biteProfileEditor')||$('customerProfileEdit'))return;const section=document.createElement('section');section.className='bite-account-tools';section.id='customerProfileEdit';section.innerHTML='<h2>My profile</h2><form id="editCustomerProfile"><label for="editProfileName">Name</label><input id="editProfileName" autocomplete="name" maxlength="80" required minlength="2"><label for="editProfilePhone">Mobile</label><input id="editProfilePhone" autocomplete="tel" inputmode="tel" maxlength="15" required><button class="primary" type="submit">Save profile</button><p role="status" id="profileEditStatus"></p></form><details><summary>Account deletion</summary><p>Account deletion request se nayi ordering ruk jayegi. Pending orders, refunds aur zaroori financial records ka review support karega.</p><button type="button" class="secondary" id="requestAccountDeletion">Request account deletion</button></details>';$('accountProfile').after(section);
 sb.from('customer_contact_profiles').select('full_name,phone').maybeSingle().then(({data,error})=>{if(error)return;$('editProfileName').value=data?.full_name||'';$('editProfilePhone').value=data?.phone||'';});
 $('editCustomerProfile').addEventListener('submit',async e=>{e.preventDefault();const button=e.submitter,full_name=$('editProfileName').value.trim(),phone=$('editProfilePhone').value.replace(/\D/g,'');if(full_name.length<2||!/^\d{10,15}$/.test(phone)){$('profileEditStatus').textContent='Name aur valid mobile dalein.';return;}button.disabled=true;try{const {error}=await sb.from('customer_contact_profiles').upsert({customer_id:activeCustomerId,full_name,phone,updated_at:new Date().toISOString()});if(error)throw error;$('profileEditStatus').textContent='Profile saved.';}catch(e){$('profileEditStatus').textContent=e.message;}finally{button.disabled=false;}});
 $('requestAccountDeletion').addEventListener('click',async()=>{if(!confirm('Account deletion request bhejein? Naye orders pause ho jayenge.'))return;const {error}=await sb.rpc('bite_request_account_deletion');notice(error?error.message:'Deletion request save ho gayi. Support account aur records review karega.');});
 }
 function clearSensitiveState(){window.BiteOrderConfirmation?.stop();restoreToken++;lastRestoreAttemptKey=null;recoveryBusy=false;pendingLiveCheckout=null;checkoutRequestKey=null;favouritesUser=null;$('customerProfileEdit')?.remove();$('pendingPaymentBanner')?.remove();}
 function showPaymentVerifiedNotice(){notice('Payment confirmed. View your order in My Orders.');}
  window.BiteCustomerExtras={renderPendingPaymentBanner,dismissPendingPaymentBanner,showPaymentVerifiedNotice,showServerQuote,isRecovering:()=>recoveryBusy,renderCategories,renderFavouriteButton,loadFavourites,resetCoupon,loadOffers,savePendingCheckout,saveCheckoutKey,restorePendingCheckout,recoverEarlierPayment,renderAccountExtras,clearSensitiveState};
 renderCategories();$('discoveryPinInput').value=currentDiscoveryPin;if(currentDiscoveryPin)$('customerLocationLabel').textContent='Location selected';
 $('discoveryLocationForm').addEventListener('submit',e=>{e.preventDefault();setPin($('discoveryPinInput').value.trim());});$('chooseDiscoveryAddress').addEventListener('click',chooseAddress);
 ['filterOpenNow','filterFavourites'].forEach(id=>$(id).addEventListener('click',()=>{if(id==='filterFavourites'&&!activeCustomerId){showAuth('login');return;}const active=$(id).getAttribute('aria-pressed')!=='true';$(id).setAttribute('aria-pressed',String(active));$(id).classList.toggle('active',active);renderRestaurants();}));
 ['discoveryDiet','discoveryRating','discoverySort'].forEach(id=>$(id).addEventListener('change',()=>{window.restaurantSortFast=false;renderRestaurants();}));
 $('applyCheckoutCoupon').addEventListener('click',()=>applyCoupon($('checkoutCoupon').value.trim()));$('removeCheckoutCoupon').addEventListener('click',()=>{if(pendingLiveCheckout)return;resetCoupon();checkoutRequestKey=null;$('checkoutCoupon').value='';refreshCheckoutZoneEstimate();});$('checkoutOffers').addEventListener('click',e=>{const button=e.target.closest('[data-offer]');if(button)applyCoupon(button.dataset.offer);});
 $('ordersList').addEventListener('click',e=>{const re=e.target.closest('[data-reorder]'),bill=e.target.closest('[data-invoice]');if(re)reorder(re.dataset.reorder);if(bill)invoice(bill.dataset.invoice,bill);});
 const authError=new URLSearchParams(location.hash.slice(1));if(authError.get('error_description')){showAuth('login');$('authError').textContent=authError.get('error_description');history.replaceState(null,'',location.pathname+location.search);}
 sb.auth.getSession().then(({data})=>{if(data.session){loadFavourites();restorePendingCheckout(data.session.user.id);}});
})();
