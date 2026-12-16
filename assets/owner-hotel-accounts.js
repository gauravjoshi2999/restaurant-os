/* Hotel register, clean guest bills and the shared Daily Book. Financial writes use scoped RPCs. */
(function(root){
 'use strict';
 let ctx,active=0,generation=0,report=null,reportScope='',reportVersion=0,month='',collectionFocusDay='',viewPeriod=null;
 const H=()=>root.BiteHospitality,p=()=>H()?.prop(),db=()=>H()?.getWorkspace()||{};
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=n=>'₹'+Number(n||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
 const field=(n,label,type='text',value='',extra='')=>'<label class="bh-field"><span>'+esc(label)+'</span><input name="'+n+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></label>';
 const option=(v,label,selected=false)=>'<option value="'+esc(v)+'" '+(selected?'selected':'')+'>'+esc(label)+'</option>';
 const select=(n,label,values,extra='')=>'<label class="bh-field"><span>'+esc(label)+'</span><select name="'+n+'" '+extra+'>'+values+'</select></label>';
 const button=(a,label,id='',extra='')=>'<button type="button" class="btn secondary" data-ha-action="'+a+'" data-id="'+esc(id)+'" '+extra+'>'+esc(label)+'</button>';
 const check=(n,label,extra='')=>'<label class="bh-check"><input name="'+n+'" type="checkbox" '+extra+'> '+esc(label)+'</label>';
 const message=()=>'<p class="bh-message" role="status" aria-live="polite"></p>';
 const today=()=>root.BiteOwner.day(),scope=()=>ctx?.getUser()?.id+':'+p()?.id;
 const enabled=()=>db().register_version===1;
 const manager=()=>['owner','manager'].includes(p()?.role);
 const methods=()=>['Cash','UPI','Bank Transfer','Card'].map(x=>option(x,x)).join('');
 function assertScope(key,version){if(key!==scope()||version!==generation)throw Error('Account or property changed. Reopen this action.')}
 function clear(){generation++;reportVersion++;report=null;reportScope='';month='';collectionFocusDay='';viewPeriod=null;root.BiteCheckinFlow?.clear();root.BiteHotelBilling?.clear()}
 function init(context){ctx=context;root.BiteHotelBilling?.init(context);document.querySelector('#mainApp .content')?.addEventListener('click',click);document.querySelector('#mainApp .content')?.addEventListener('submit',submit)}
 const fieldError=(field,text)=>Object.assign(Error(text),{field});
 const validArrivalTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
 function currentArrivalTime(at=new Date(),timeZone=p()?.timezone||'Asia/Kolkata'){
  return new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(at);
 }
 function checkoutTime(value,timeZone=p()?.timezone||'Asia/Kolkata'){
  if(!value)return '';
  const at=new Date(value);
  if(!Number.isFinite(at.getTime()))return '';
  return new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone}).format(at);
 }
 function clearFieldError(input){
  if(!input?.name)return;
  const label=input.type==='file'?input.closest('[data-ha-id-card]')?.querySelector('.ha-id-capture-row'):input.closest('label'),error=[...(label?.querySelectorAll('[data-ha-field-error]')||[])].find(el=>el.id==='ha-error-'+input.name);if(!error)return;
  const ids=(input.getAttribute('aria-describedby')||'').split(/\s+/).filter(id=>id&&id!==error.id);
  if(ids.length)input.setAttribute('aria-describedby',ids.join(' '));else input.removeAttribute('aria-describedby');
  input.removeAttribute('aria-invalid');error.remove();if(!label.querySelector('[data-ha-field-error]'))label.classList.remove('ha-invalid');
 }
 function showRegisterError(form,error){
  if(form.dataset.enhanced!=='true')return false;
  let name=error.field;
  if(!name&&error.details){try{name=JSON.parse(error.details).field}catch{}}
  const input=form.elements.namedItem(name||''),label=input?.type==='file'?input.closest('[data-ha-id-card]')?.querySelector('.ha-id-capture-row'):input?.closest?.('label');
  if(!input||input.disabled||!label)return false;
  form.__haSteps?.reveal(input);
  if(label.hidden&&!label.dataset.haPaymentExtra)return false;root.BiteCheckinGuard?.revealField(input);clearFieldError(input);
  for(let parent=label.parentElement;parent&&parent!==form;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
  const notice=document.createElement('small');notice.id='ha-error-'+input.name;notice.dataset.haFieldError='';notice.className='ha-field-error';notice.setAttribute('role','alert');notice.textContent=error.message||String(error);
  label.append(notice);label.classList.add('ha-invalid');input.setAttribute('aria-invalid','true');
  input.setAttribute('aria-describedby',[input.getAttribute('aria-describedby'),notice.id].filter(Boolean).join(' '));
  const summary=form.querySelector('.bh-message');if(summary)summary.textContent='';
  const focus=input.hidden?input.closest('[data-ha-id-card]')?.querySelector('[data-id-open]'):input;if(input.hidden&&focus)focus.dataset.haFocus=input.name;
  (focus||input).focus({preventScroll:true});label.scrollIntoView({block:'center',behavior:'instant'});
  return true;
 }
 function validateRegistration(f){
  const male=Number(f.male),female=Number(f.female),children=Number(f.children);
  for(const key of ['male','female','children'])if(!Number.isInteger(Number(f[key]))||Number(f[key])<0||Number(f[key])>20)throw fieldError(key,'Enter valid male, female and child counts.');
  if(male+female<1||male+female>20)throw fieldError('male','Enter valid guest counts; at least one adult is required, with a maximum of 20 adults.');
  for(const [key,label] of [['full_name','guest name'],['address','permanent address'],['arrived_from','arrival place'],['next_destination','destination']])if(!String(f[key]||'').trim())throw fieldError(key,'Enter the '+label+'.');
  const phone=String(f.phone||'').trim(),phoneDigits=phone.replace(/\D/g,'');
  if(!/^[+\d][\d ()-]{6,19}$/.test(phone)||phoneDigits.length<7||phoneDigits.length>15)throw fieldError('phone','Enter a valid mobile number.');
  if(!['Car','Bike','Bus','Train','Other'].includes(f.transport))throw fieldError('transport','Choose how the guest arrived.');
  if(['Car','Bike'].includes(f.transport)&&String(f.vehicle_number||'').trim().length<4)throw fieldError('vehicle_number','Vehicle registration number is required for a car or bike.');
  const rate=Number(f.nightly_rate);if(!String(f.nightly_rate??'').trim()||!Number.isFinite(rate)||rate<0||rate>9999999999.99||Math.abs(Math.round(rate*100)-rate*100)>0.000001)throw fieldError('nightly_rate','Enter the agreed room rent with at most two decimals.');
  return {male,female,adults:male+female,children,arrived_from:String(f.arrived_from).trim(),next_destination:String(f.next_destination).trim(),transport:f.transport,vehicle_number:['Car','Bike'].includes(f.transport)?String(f.vehicle_number).trim().toUpperCase():''};
 }
 function wireMoneyFields(form,methodName='method',noteName='account_note',verifyName='verified',refName='reference'){
  const method=form?.elements[methodName];if(!method)return;
  const update=()=>{const online=['UPI','Card','Bank Transfer'].includes(method.value);
   for(const name of [noteName,verifyName,refName]){const input=form.elements[name];if(input)input.closest('label')?.toggleAttribute('hidden',!online)}
   if(!online&&form.elements[verifyName])form.elements[verifyName].checked=false;
  };method.addEventListener('change',update);update();
 }
 // A verified advance applies only to the amount and payment mode the owner checked.
 function wireAdvanceVerification(form){
  const amount=form.elements.advance_amount,method=form.elements.advance_method,verified=form.elements.advance_verified;
  if(!amount||!method||!verified)return;
  let lastAmount=amount.value,lastMethod=method.value;
  const invalidateAmount=()=>{if(amount.value!==lastAmount){lastAmount=amount.value;verified.checked=false;}};
  amount.addEventListener('input',invalidateAmount);amount.addEventListener('change',invalidateAmount);
  const reference=form.elements.advance_reference;
  let lastReference=reference?.value;
  const invalidateReference=()=>{if(reference.value!==lastReference){lastReference=reference.value;verified.checked=false;}};
  reference?.addEventListener('input',invalidateReference);reference?.addEventListener('change',invalidateReference);
  const account=form.elements.advance_account;
  let lastAccount=account?.value;
  const invalidateAccount=()=>{if(account.value!==lastAccount){lastAccount=account.value;verified.checked=false;}};
  account?.addEventListener('input',invalidateAccount);account?.addEventListener('change',invalidateAccount);
  method.addEventListener('change',()=>{
   if(method.value===lastMethod)return;
   lastMethod=method.value;verified.checked=false;
   for(const key of ['advance_reference','advance_account'])if(form.elements[key])form.elements[key].value='';
   lastReference=reference?.value;lastAccount=account?.value;
  });
 }
 function depositPayload(f){
  const raw=String(f.deposit_amount??'').trim();if(!raw)return null;
  if(!/^\d+(?:\.\d{1,2})?$/.test(raw)||Number(raw)>9999999999.99)throw fieldError('deposit_amount','Enter a refundable deposit with at most two decimals.');
  const amount=Number(raw);if(amount===0)return null;
  const method=f.deposit_method;if(!['Cash','UPI','Card','Bank Transfer'].includes(method))throw fieldError('deposit_method','Choose how the deposit was received.');
  const online=method!=='Cash',verified=online&&f.deposit_verified==='on',reference=online?String(f.deposit_reference||'').trim():'',account_note=online?String(f.deposit_account||'').trim():'';
  if(verified&&!reference)throw fieldError('deposit_reference','Enter the verified deposit receipt reference.');
  if(reference.length>100)throw fieldError('deposit_reference','Deposit reference is too long.');
  if(account_note.length>80)throw fieldError('deposit_account','Deposit receiving account is too long.');
  return {amount,method,verified,reference,account_note};
 }
 function addDepositFields(form,booking,draft){
  if(draft.stay_id)return; // Earlier bookings use their existing Guest Bill rather than recording twice.
  const box=document.createElement('section');box.className='ha-checkin-deposit';box.innerHTML='<h3>Refundable deposit (optional)</h3><p>Separate from room payment. Online receipts need verification.</p><div class="bh-form-grid">'+
   field('deposit_amount','Refundable deposit (₹)','number',draft.deposit_amount??'','min="0" max="9999999999.99" step="0.01" inputmode="decimal" placeholder="0"')+
   select('deposit_method','Deposit method',['Cash','UPI','Card','Bank Transfer'].map(m=>option(m,m,m===(draft.deposit_method||'Cash'))).join(''))+
   field('deposit_reference','Verified receipt reference','text',draft.deposit_reference||'','maxlength="100"')+field('deposit_account','Online account note','text',draft.deposit_account||'','maxlength="80"')+'</div>'+
   (manager()?check('deposit_verified','I verified this deposit in the bank/provider account.',draft.deposit_verified==='on'?'checked':''):'');
  booking.append(box);wireMoneyFields(form,'deposit_method','deposit_account','deposit_verified','deposit_reference');
  const amount=form.elements.deposit_amount,method=form.elements.deposit_method,verified=form.elements.deposit_verified;
  if(!verified)return;
  let lastAmount=amount.value,lastMethod=method.value;
  function changedAmount(){if(lastAmount!==amount.value){lastAmount=amount.value;verified.checked=false}}
  amount.addEventListener('input',changedAmount);amount.addEventListener('change',changedAmount);
  method.addEventListener('change',()=>{if(lastMethod!==method.value){lastMethod=method.value;verified.checked=false;form.elements.deposit_reference.value='';form.elements.deposit_account.value=''}});
  for(const key of ['deposit_reference','deposit_account']){
   const input=form.elements[key];let lastValue=input.value;
   const changed=()=>{if(input.value!==lastValue){lastValue=input.value;verified.checked=false}};
   input.addEventListener('input',changed);input.addEventListener('change',changed);
   method.addEventListener('change',()=>{lastValue=input.value});
  }
 }
 function decorateRegister(form,draft={},guest){
  if(!enabled())return;
  const booking=form.querySelector('#biteRegistrationOperations');booking?.remove();
  form.dataset.enhanced='true';form.noValidate=true;
  const rooms=db().rooms||[],guests=db().guests||[];
  const roomId=draft.room_id||'',room=rooms.find(r=>r.id===roomId),saved=!!draft.id_front_id;
  const guestValue=(key,fallback='')=>draft[key]??guest?.[key]??fallback;
  form.innerHTML='<section class="ha-step-panel" data-ha-step="guest"><div class="ha-register-meta">'+field('serial_number','Serial number','text',db().next_register_number||1,'readonly')+field('register_date','Entry date','text',today(),'readonly aria-label="Automatic entry date"')+'</div>'+
   '<h2>1 · Guest details</h2>'+
   '<details class="ha-returning"><summary>Returning guest</summary>'+field('guest_search','Find by name or mobile','search','','data-guest-search autocomplete="off"')+select('guest_id','Use saved guest',option('','New guest')+guests.map(g=>option(g.id,g.full_name+' · '+g.phone,g.id===(guest?.id||draft.guest_id))).join(''),'data-guest-picker')+'</details>'+
   '<div class="bh-form-grid">'+field('phone','Mobile number *','tel',guestValue('phone'),'required minlength="7" maxlength="20" autocomplete="tel"')+field('full_name','Guest name *','text',guestValue('full_name'),'required maxlength="120" autocomplete="name"')+'</div><div class="bh-form-grid ha-guest-counts">'+field('male','Male','number',draft.male??1,'required min="0" max="20" step="1"')+field('female','Female','number',draft.female??0,'required min="0" max="20" step="1"')+field('children','Children','number',draft.children??0,'required min="0" max="20" step="1"')+'</div><input type="hidden" name="adults" value="1"><div class="bh-form-grid">'+
   field('address','Permanent address *','text',guestValue('address'),'required maxlength="500" autocomplete="street-address"')+field('arrived_from','Arriving from *','text',draft.arrived_from||'','required maxlength="120"')+field('next_destination','Next destination *','text',draft.next_destination||'','required maxlength="120"')+
   select('transport','Arrived by *',['Car','Bike','Bus','Train','Other'].map(x=>option(x,x,x===(draft.transport||'Bus'))).join(''),'required')+
   field('vehicle_number','Vehicle registration number *','text',draft.vehicle_number||'','maxlength="30" data-ha-vehicle')+'</div>'+
   '<details><summary>Additional guest details</summary><div class="bh-form-grid">'+field('country','Nationality / country','text',guestValue('country','India'),'required maxlength="60"')+field('email','Email · Optional','email',guestValue('email'),'maxlength="120"')+field('id_type','ID type','text',guestValue('id_type'),'maxlength="40"')+field('id_last4','Last 4 ID characters only','text',guestValue('id_last4'),'maxlength="4" autocomplete="off"')+field('compliance_note','Arrival note · Optional','text',draft.compliance_note||'','maxlength="250"')+'</div></details>'+
   '<div class="bh-actions" data-h07-guest-actions><button type="button" class="btn" data-h07-continue>Continue to rooms</button>'+button('draft','Save draft')+'</div></section><section class="ha-step-panel" data-ha-step="ids">'+
   '<div class="ha-id-section"><h3>Guest ID</h3><div class="bh-form-grid"><label class="bh-field"><span>ID front — Required</span><input type="file" name="id_front" accept="image/jpeg,image/png,application/pdf" '+(saved?'':'required')+'><small data-front-status>'+esc(saved?'Previously saved front will be checked again.':'Take a clear photo or choose a file · Up to 4 MB')+'</small></label><label class="bh-field"><span>ID back — Optional, if available</span><input type="file" name="id_back" accept="image/jpeg,image/png,application/pdf"><small>JPEG, PNG or PDF · Up to 4 MB</small></label></div>'+
   '<input type="hidden" name="id_front_id" value="'+esc(draft.id_front_id||'')+'"><input type="hidden" name="id_back_id" value="'+esc(draft.id_back_id||'')+'">'+
   check('id_checked','ID checked and masked where required.','required')+'<p class="bh-note">Private ID · Not printed on bills.</p></div>'+
   '</section><section class="ha-step-panel" data-ha-step="rooms"><h2 tabindex="-1" data-h07-rooms>2 · Room allocation</h2><div class="ha-arrival-fields">'+field('arrival','Check-in date *','date',draft.arrival||today(),'required')+field('arrival_time','Arrival time *','time',draft.arrival_time??currentArrivalTime(),'required step="60"')+'</div><div class="bh-form-grid">'+field('departure','Expected checkout *','date',draft.departure||root.BiteOwner.day(new Date(Date.now()+86400000)),'required')+
   select('room_id','Room number *',option('','Select a room')+rooms.filter(r=>r.active&&r.housekeeping!=='blocked').map(r=>option(r.id,r.number+' · '+r.room_type,r.id===roomId)).join(''),'required')+
   field('nightly_rate','Agreed room rent / night (₹) *','number',draft.nightly_rate??'','required min="0" step="0.01" inputmode="decimal" placeholder="Enter this guest’s agreed rent"')+'</div>'+
   select('mode','Arrival',option('checkin','Check in now',draft.mode!=='reserve')+option('reserve','Reserve for later',draft.mode==='reserve'))+
   '<input type="hidden" name="upload_requests" value="'+esc(draft.upload_requests||'{}')+'"></section><section class="ha-step-panel" data-ha-step="payment"><div data-ha-booking></div></section>'+message()+'<div class="bh-form-actions"><button type="submit" class="btn">Review check-in</button></div>';
  if(booking){
   booking.querySelector('h3').textContent='Booking & advance';
   booking.querySelector('.bh-note').textContent='Use the booking source for where the reservation came from. Enter an advance only when the guest or platform has paid the property. A platform booking awaiting settlement is not a receipt.';
   booking.insertAdjacentHTML('beforeend','<p class="bh-note" data-ha-collection-note hidden></p>');
   booking.querySelector('[name=booking_reference]').closest('label').querySelector('span').textContent='Online platform / booking reference *';
   booking.querySelector('[name=advance_amount]').closest('label').querySelector('span').textContent='Advance received (₹)';
   booking.querySelector('[name=advance_method]').closest('label').querySelector('span').textContent='Payment method';
   booking.insertAdjacentHTML('beforeend',field('advance_account','Received in account','text',draft.advance_account||'','maxlength="80" placeholder="Owner UPI / property bank / other account"'));
   form.querySelector('[data-ha-booking]').append(booking);
   wireMoneyFields(form,'advance_method','advance_account','advance_verified','advance_reference');
   wireAdvanceVerification(form);
   addDepositFields(form,booking,draft);
   const access=p();
   if(access?.role!=='owner'&&Array.isArray(access?.permissions)&&!access.permissions.includes('payment_entry')){
    booking.querySelector('h3').textContent='Booking details';
    booking.querySelector('.bh-note').textContent='Guest entry will be saved. Ask an authorized staff member to record any payment.';
    booking.querySelectorAll('[name^="advance_"],[name^="deposit_"]').forEach(input=>{
     if(input.type==='checkbox')input.checked=false;
     else if(input.tagName!=='SELECT')input.value='';
     input.disabled=true;
     const label=input.closest('label');if(label)label.hidden=true;
    });
    const depositBox=booking.querySelector('.ha-checkin-deposit');if(depositBox)depositBox.hidden=true;
   }
   // Hide irrelevant controls in step mode only; keep values and existing validation/payload intact.
   const refreshPayment=()=>{const source=form.elements.booking_source,advance=form.elements.advance_amount,deposit=form.elements.deposit_amount;
    form.dataset.haExternal=String(source?.value==='external_booking'||!!form.elements.booking_reference?.value);
    form.dataset.haAdvance=String(Number(advance?.value||0)!==0||!!advance?.validity.badInput);
    const note=booking.querySelector('[data-ha-collection-note]'),method=form.elements.advance_method?.value;
    note.hidden=advance?.disabled||form.dataset.haAdvance!=='true';
    note.textContent=method==='Cash'?'Cash received goes into the Daily Book cash drawer.':'Verified receipts appear under UPI / Bank in Daily Book, with the receiving account. Unverified receipts stay pending.';
    form.dataset.haDeposit=String(Number(deposit?.value||0)!==0||!!deposit?.validity.badInput);
    for(const [name,group] of [['booking_reference','external'],['advance_method','advance'],['advance_reference','advance'],['advance_account','advance'],['advance_verified','advance'],['deposit_method','deposit'],['deposit_reference','deposit'],['deposit_account','deposit'],['deposit_verified','deposit']]){const label=form.elements[name]?.closest('label');if(label)label.dataset.haPaymentExtra=group;}
   };form.addEventListener('input',refreshPayment);form.addEventListener('change',refreshPayment);refreshPayment();
  }
  function counts(){form.elements.adults.value=Number(form.elements.male.value||0)+Number(form.elements.female.value||0)}
  function vehicle(){const yes=['Car','Bike'].includes(form.elements.transport.value);const input=form.elements.vehicle_number;input.required=yes;input.closest('label').hidden=!yes}
  counts();vehicle();
  const clearEditedError=event=>{
   clearFieldError(event.target);
   if(['arrival','departure'].includes(event.target.name)&&form.elements.departure.value>form.elements.arrival.value)clearFieldError(form.elements.departure);
  };
  form.addEventListener('input',clearEditedError);form.addEventListener('change',clearEditedError);
  form.addEventListener('input',counts);
  form.elements.transport.addEventListener('change',vehicle);
  form.elements.guest_id.addEventListener('change',()=>{
   form.__haGuestVersion=(form.__haGuestVersion||0)+1;form.__haIdTouched=new Set();
   for(const side of ['front','back']){form.elements['id_'+side].value='';form.elements['id_'+side+'_id'].value=''}
   form.elements.id_front.required=true;form.elements.id_back.required=true;form.elements.id_checked.checked=false;
  });
  async function loadSavedIDs(){
   const guestId=form.elements.guest_id.value,key=scope(),version=generation,selection=form.__haGuestVersion;if(!guestId)return;
   const status=form.querySelector('[data-saved-id-status]');if(status)status.textContent='Checking saved ID photos…';
   try{
    const result=await ctx.sb.rpc('bite_guest_document_list',{p_property:p().id,p_guest:guestId});
    assertScope(key,version);if(!form.isConnected||form.elements.guest_id.value!==guestId||form.__haGuestVersion!==selection)return;if(result.error)throw result.error;
    const ready=(result.data||[]).filter(d=>d.status==='ready'&&d.kind==='masked_id');
    root.BiteCheckinFlow?.reuseDocuments(form,guestId,ready);form.dispatchEvent(new Event('input',{bubbles:true}));
   }catch(e){if(key!==scope()||version!==generation||!form.isConnected||form.elements.guest_id.value!==guestId||form.__haGuestVersion!==selection)return;if(status)status.innerHTML='Saved ID photos could not load. <button type="button" class="ha-text-button" data-retry-saved-ids>Retry saved IDs</button> or take new photos.';}
  }
  form.elements.guest_id.addEventListener('change',()=>void loadSavedIDs());
  form.addEventListener('click',e=>{if(e.target.closest('[data-retry-saved-ids]'))void loadSavedIDs()});
  if(draft.stay_id){for(const key of ['male','female','transport','vehicle_number','arrived_from','next_destination','id_front','id_back','nightly_rate'])form.elements[key].disabled=true;form.elements.id_checked.required=false}
  root.BiteCheckinFlow?.decorate(form,draft);
  root.BiteCheckinGuard?.decorate(form,draft,guest);
  root.BiteHotelBilling?.decorateRegister(form,draft);
  form.querySelector('[data-h07-continue]').addEventListener('click',()=>{const heading=form.querySelector('[data-h07-rooms]');heading.focus({preventScroll:true});heading.scrollIntoView({block:'start'});});
 }
 function mountRegisterSteps(form,draft={}){
  if(form.dataset.enhanced!=='true'||form.__haSteps)return;
  const heading=form.querySelector('[data-h07-rooms]'),booking=form.querySelector('[data-ha-booking]'),actions=form.querySelector('.bh-form-actions'),ids=form.querySelector('.ha-id-section'),guestActions=form.querySelector('[data-h07-guest-actions]');
  if(!heading||!booking||!actions||!ids||!guestActions)return;
  const guest=form.querySelector('[data-ha-step="guest"]'),rooms=form.querySelector('[data-ha-step="rooms"]'),payment=form.querySelector('[data-ha-step="payment"]'),photos=form.querySelector('[data-ha-step="ids"]');
  if(!guest||!rooms||!payment||!photos)return;
  const draftButton=guestActions.querySelector('[data-ha-action=draft]');if(draftButton)actions.prepend(draftButton);
  const header=document.createElement('div');header.className='ha-step-header';header.innerHTML='<div><small data-ha-step-caption></small><strong data-ha-step-title></strong></div><button type="button" class="ha-text-button" data-ha-toggle-view>Full form</button>';form.prepend(header);
  const progress=document.createElement('ol');progress.className='ha-checkin-progress';progress.setAttribute('aria-label','Check-in progress');progress.innerHTML='<li data-progress="guest">Guest</li><li data-progress="rooms">Room &amp; IDs</li><li data-progress="payment">Payment</li>';header.after(progress);
  const roomActions=document.createElement('div');roomActions.className='bh-actions ha-step-actions';roomActions.innerHTML='<button type="button" class="btn secondary" data-ha-open-ids>Guest ID photos</button><button type="button" class="btn" data-ha-room-next>Continue to payment</button><button type="button" class="btn secondary" data-ha-back-guest>Back to guest</button>';rooms.append(roomActions);
  const idActions=document.createElement('div');idActions.className='bh-actions ha-step-actions';idActions.innerHTML='<button type="button" class="btn secondary" data-ha-id-back>Back to rooms</button><button type="button" class="btn" data-ha-return-rooms>Save &amp; return</button>';photos.append(idActions);
  const paymentBack=document.createElement('button');paymentBack.type='button';paymentBack.className='btn secondary';paymentBack.dataset.haPaymentBack='';paymentBack.textContent='Back to rooms';actions.prepend(paymentBack);
  const panels={guest,rooms,ids:photos,payment},labels={guest:['STEP 1 OF 3 · Guest','Guest'],rooms:['STEP 2 OF 3 · Rooms','Multiple rooms'],ids:['STEP 2 OF 3 · Guest ID photos','Guest ID photos'],payment:['STEP 3 OF 3 · Review','Payment & review']};
  let full=false,step='guest',returnToReview=false,idsForPayment=false;try{full=root.sessionStorage.getItem('bite_checkin_full_form')==='1'}catch{}
  const submit=actions.querySelector('[type=submit]'),toggle=header.querySelector('[data-ha-toggle-view]');
  function invalidate(){form.dataset.reviewed='';form.querySelector('.bh-review')?.remove();delete form.dataset.quoteHash;delete form.dataset.familyPayload;submit.textContent='Review check-in';if(step==='payment')show('payment',false)}
  function show(next,focus=true){
   if(!panels[next])return;step=next;form.dataset.haStepView=full?'all':step;
   const reviewing=form.dataset.reviewed==='true'&&!!form.querySelector('.bh-review');
   for(const [key,el] of Object.entries(panels)){el.hidden=!full&&(key!==step||(key==='payment'&&reviewing));if(el.hidden)el.style.setProperty('display','none','important');else el.style.removeProperty('display')}
   roomActions.hidden=full;idActions.hidden=full;paymentBack.hidden=full||step!=='payment';paymentBack.textContent=reviewing?'Edit payment':'Back to rooms';submit.hidden=!full&&step!=='payment';
   roomActions.querySelector('[data-ha-room-next]').textContent=returnToReview?'Return to review':'Continue to payment';guestActions.querySelector('[data-h07-continue]').textContent=returnToReview?'Return to review':'Continue to rooms';idActions.querySelector('[data-ha-return-rooms]').textContent=returnToReview?'Return to review':'Continue to payment';
   toggle.textContent=full?'Step-by-step':'Full form';header.querySelector('[data-ha-step-caption]').textContent=full?'CHECK-IN':labels[step][0];header.querySelector('[data-ha-step-title]').textContent=full?'All check-in details':step==='payment'?(reviewing?'Review & confirm':'Payment'):step==='rooms'?'Room allocation':labels[step][1];
   progress.hidden=full;const current=step==='ids'?'rooms':step;const order=['guest','rooms','payment'];for(const li of progress.children){li.classList.toggle('done',order.indexOf(li.dataset.progress)<order.indexOf(current));if(li.dataset.progress===current)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current')}
   const review=form.querySelector('.bh-review');if(review)review.hidden=!full&&step!=='payment';
   if(focus&&!full){header.tabIndex=-1;header.focus({preventScroll:true});header.scrollIntoView({block:'start',behavior:'instant'})}
  }
  function validate(panelNode){
   for(const input of form.elements){if(panelNode.contains(input)&&input.willValidate&&!input.validity.valid){showRegisterError(form,fieldError(input.name,input.validationMessage||'Complete this field.'));return false}}
   return true;
  }
  function finishStep(){
   if(!form.dataset.stayId&&!validate(photos)){idsForPayment=true;show('ids',false);return}
   idsForPayment=false;show('payment');if(returnToReview){returnToReview=false;queueMicrotask(()=>{if(form.isConnected&&!form.inert)form.requestSubmit()})}
  }
  function advance(){
   if(full)return false;
   if(step==='guest'){
    if(!validate(guest))return true;
    if(!form.dataset.stayId){try{validateRegistration({...Object.fromEntries(new FormData(form)),nightly_rate:'0'})}catch(e){showRegisterError(form,e);return true}}
    if(returnToReview)finishStep();else show('rooms');return true;
   }
   if(step==='rooms'){
    if(!validate(rooms))return true;
    if(form.elements.departure.value<=form.elements.arrival.value){showRegisterError(form,fieldError('departure','Departure must be after arrival.'));return true}
    try{root.BiteFamilyCheckin?.plan(form,Object.fromEntries(new FormData(form)),H().getWorkspace())}catch(e){if(!showRegisterError(form,e))form.querySelector('.bh-message').textContent=e.message||String(e);return true}
    finishStep();return true;
   }
   if(step==='ids'){
    if(!validate(photos))return true;
    if(returnToReview||idsForPayment){idsForPayment=false;finishStep()}
    else{show('rooms',false);advance()}
    return true;
   }
   return false;
  }
  function back(next){invalidate();show(next)}
  function edit(next){if(!panels[next])return;returnToReview=true;invalidate();show(next)}
  function showReview(){returnToReview=false;idsForPayment=false;show('payment',false);const review=form.querySelector('.bh-review');if(!review)return;review.tabIndex=-1;review.focus({preventScroll:true});review.scrollIntoView({block:'start',behavior:'instant'})}
  form.__haSteps={advance,reveal(input){if(full)return;const id=input.closest('[data-ha-step]')?.dataset.haStep;if(id&&(id!==step||form.dataset.reviewed==='true')){if(form.dataset.reviewed==='true'){returnToReview=true;invalidate()}show(id,false)}},back,show,edit,showReview,invalidate};
  toggle.onclick=()=>{full=!full;try{root.sessionStorage.setItem('bite_checkin_full_form',full?'1':'0')}catch{}show(step)};
  guestActions.querySelector('[data-h07-continue]').addEventListener('click',e=>{if(!full){e.preventDefault();e.stopImmediatePropagation();advance()}},true);
  roomActions.querySelector('[data-ha-open-ids]').onclick=()=>show('ids');roomActions.querySelector('[data-ha-room-next]').onclick=advance;roomActions.querySelector('[data-ha-back-guest]').onclick=()=>back('guest');idActions.querySelector('[data-ha-id-back]').onclick=()=>back('rooms');idActions.querySelector('[data-ha-return-rooms]').onclick=advance;paymentBack.onclick=()=>{if(form.dataset.reviewed==='true')edit('payment');else back('rooms')};
  form.addEventListener('input',()=>{submit.textContent='Review check-in'});
  show(draft.stay_id?'rooms':'guest',false);
 }
 function prepareRegister(form,f){
  if(form.dataset.enhanced!=='true')return;
  for(const input of form.elements)clearFieldError(input);
  // Native constraints still apply; explicit validation lets us reveal details and place errors inline.
  for(const input of form.elements)if(input.willValidate&&!input.validity.valid)throw fieldError(input.name,input.validationMessage||'Complete this field to continue.');
  if(!validArrivalTime(f.arrival_time))throw fieldError('arrival_time','Enter a valid arrival time.');
  if(f.departure<=f.arrival)throw fieldError('departure','Departure must be after arrival.');
  root.BiteCheckinFlow?.prepare(form);
  root.BiteCheckinGuard?.prepare(form,f);
  if(!form.dataset.stayId){
   const r=validateRegistration(f);depositPayload(f);f.adults=r.adults;form.elements.adults.value=r.adults;
   if(!form.elements.id_front.files[0]&&!form.elements.id_front_id.value)throw fieldError('id_front','Upload the ID front to continue.');
   if(!form.elements.id_checked.checked)throw fieldError('id_checked','Check the guest ID before continuing.');
   if(f.booking_source==='external_booking'&&!String(f.booking_reference||'').trim())throw fieldError('booking_reference','Enter the external booking reference.');
   if(Number(f.advance_amount)>0&&['UPI','Card','Bank Transfer'].includes(f.advance_method)&&f.advance_verified==='on'&&!String(f.advance_reference||'').trim())throw fieldError('advance_reference','Enter the bank or receipt reference for the verified advance.');
   if(Number(f.advance_amount)>0&&f.advance_method==='UPI'&&f.advance_verified==='on'&&!String(f.advance_account||'').trim())throw fieldError('advance_account','Name the account that received this UPI payment.');
  }
 }
 async function saveDocuments(guest,form){
  if(form.dataset.enhanced!=='true')return null;
  const key=scope(),version=generation,out={};active++;
  try{
   const subjects=root.BiteCheckinFlow?.subjects(form)||[{key:null,names:{front:'id_front',back:'id_back',frontId:'id_front_id',backId:'id_back_id'}}];
   for(const subject of subjects)for(const side of ['front','back']){
    const name=subject.names[side],input=form.elements[name],hidden=form.elements[subject.names[side+'Id']],original=input.files[0];
    if(!original){if(!subject.key)out['id_'+side]=hidden.value||null;continue}
    let file;try{file=await root.BiteGuestDocuments.prepare(original)}catch(error){throw fieldError(name,error.message||String(error))}assertScope(key,version);
    const hash=[...new Uint8Array(await root.crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('');assertScope(key,version);
    let requests={};try{requests=JSON.parse(form.elements.upload_requests.value||'{}')}catch{}
    const prior=requests[name],id=prior?.guest===guest&&prior?.sha256===hash?prior.id:root.crypto.randomUUID();
    requests[name]={id,guest,sha256:hash};form.elements.upload_requests.value=JSON.stringify(requests);H().persistRegistration(form);
    async function doc(action,details={}){
     const r=await ctx.sb.rpc('bite_guest_document_command',{p_property:p().id,p_guest:guest,p_document:id,p_action:action,p_details:details});assertScope(key,version);if(r.error)throw fieldError(name,r.error.message||'ID copy could not be saved. Reconnect and retry the same photo.');return r.data;
    }
    const record=await doc('begin',{kind:'masked_id',mime_type:file.type,byte_size:file.size,redacted_confirmed:form.elements.id_checked.checked,...(subject.key?{subject_key:subject.key}:{})});
    if(record.status!=='ready'){
     const upload=await ctx.sb.storage.from('bite-guest-documents').upload(record.object_path,file,{contentType:file.type,cacheControl:'0',upsert:false});
     assertScope(key,version);
     try{await doc('finish')}catch(e){throw fieldError(name,upload.error?.message||e.message||'ID copy could not be confirmed. Retry the same photo.')}
    }
    hidden.value=id;if(!subject.key)out['id_'+side]=id;root.BiteCheckinFlow?.sync(form);H().persistRegistration(form);
   }
   root.BiteCheckinFlow?.sync(form);out.additional_ids=root.BiteCheckinFlow?.additional(form)||[];
   if(!out.id_front||!out.id_back)throw Error('Both ID front and back are required.');return out;
  }finally{active--}
 }
 function registration(form,f,docs){
  if(form.dataset.enhanced!=='true'||form.dataset.stayId)return {};
  const r=validateRegistration(f),foreign=root.BiteCheckinGuard?.readForeign(form);return {terms_at_checkin:true,arrival_time:f.arrival_time,nightly_rate:Number(f.nightly_rate),advance_account:f.advance_account||'',...(f.booking_stay_id?{booking_stay_id:f.booking_stay_id}:{}),registration:{...r,...docs,guest_snapshot:Object.fromEntries(['full_name','phone','address','country','email','id_type','id_last4'].map(k=>[k,String(f[k]||'').trim()])),flow_version:3,...(foreign?{foreign_details:foreign}:{})}};
 }
 function decorateFolio(target,folio,stay){
  if(!enabled())return;
  target.querySelector('h1').textContent='Guest Khata';
  if(folio.status==='open'&&['owner','manager','receptionist'].includes(p()?.role)){
   if(H().has('hotel_incidentals'))target.querySelector('[data-guest-more]')?.insertAdjacentHTML('beforeend',button('extra','＋ Add extra charge',folio.id));
   const old=target.querySelector('[data-hotel-action="checkout"]');
   if(old)old.outerHTML=button('checkout','Checkout',folio.id);
  }
  root.BiteHotelBilling?.decorateFolio(target,folio,stay);
  if(stay?.register_number)target.querySelector('.bh-stay-dates')?.insertAdjacentHTML('beforeend',' · Register #'+esc(stay.register_number));
  if(stay?.arrival_time)target.querySelector('.bh-stay-dates')?.insertAdjacentHTML('beforeend',' · Arrival '+esc(String(stay.arrival_time).slice(0,5)));
 }
 function decoratePayment(form){
  if(!enabled()||!form||(!form.elements.method&&form.dataset.action!=='payment_confirm')||form.elements.account_note)return;
  form.querySelector('.bh-actions')?.insertAdjacentHTML('beforebegin',field('account_note','Online account · Short note','text',p()?.tax_profile?.primary_account||'','maxlength="80" placeholder="Owner account / second account"'));
  wireMoneyFields(form);
 }
 function billAmountCents(raw){
  if(typeof raw!=='number'&&!(typeof raw==='string'&&/^-?\d+(?:\.\d+)?$/.test(raw.trim())))return null;
  const amount=Number(raw),cents=Math.round(amount*100);
  return Number.isFinite(amount)&&Number.isSafeInteger(cents)&&Math.abs(amount*100-cents)<0.00001?cents:null;
 }
 function billTotalsReady(statement){
  const t=statement?.totals,charges=billAmountCents(t?.charges),paid=billAmountCents(t?.paid),balance=billAmountCents(t?.balance);
  return charges!==null&&paid!==null&&balance!==null&&Number.isSafeInteger(charges-paid)&&charges-paid===balance;
 }
 function combinedAmount(snapshots,key){
  let cents=0;for(const snapshot of snapshots){const value=billAmountCents(snapshot?.totals?.[key]);if(value===null)return null;cents+=value;if(!Number.isSafeInteger(cents))return null;}return cents/100;
 }
 function billToolbar(){const back=new URL('./index.html',root.location?.href||'https://gauravjoshi2999.github.io/restaurant-os/index.html').href;return '<nav class="bill-toolbar"><a href="'+esc(back)+'" onclick="window.close();return true">← Back to Partner</a><button onclick="window.print()">Print / Save PDF</button></nav>'}
 function billTaxGroups(entries){const map=new Map();for(const e of entries){const category=e.category||'incidental',rate=Number(e.tax_rate??(Number(e.amount)>0?Number(e.tax_amount||0)*100/Number(e.amount):0)),key=category+':'+rate,sign=['discount','reversal'].includes(e.kind)?-1:1;const group=map.get(key)||{category,rate,taxable:0,tax:0,sac:category==='room'?'996311':category==='food'?'996331':''};group.taxable+=sign*Number(e.amount);group.tax+=sign*Number(e.tax_amount||0);map.set(key,group)}return [...map.values()].map(g=>({...g,cgst:Math.round(g.tax*50)/100,sgst:Math.round((g.tax-Math.round(g.tax*50)/100)*100)/100}))}
 function combinedBillHTML(snapshots){if(!Array.isArray(snapshots)||!snapshots.length||snapshots.some(s=>!billTotalsReady(s))||['charges','paid','balance'].some(key=>combinedAmount(snapshots,key)===null))throw Error('Booking bill totals unavailable. Refresh and review every linked room before printing or sharing.');const bills=snapshots.map(billHTML),template=bills[0]||billHTML({}),head=template.slice(0,template.indexOf('<body>')+6);return head+billToolbar()+'<h1>'+esc(snapshots[0]?.property?.name)+'</h1><h2>Booking statement · '+snapshots.length+' rooms</h2><p>Individual room invoices are attached below.</p><table><tr><th>Room / Bill</th><th>Total</th></tr>'+snapshots.map(s=>'<tr><td>Room '+esc(s.room?.number)+' · '+esc(s.number)+'</td><td>'+money(s.totals?.charges)+'</td></tr>').join('')+'<tr><th>Combined total</th><th>'+money(combinedAmount(snapshots,'charges'))+'</th></tr><tr><th>Payments received</th><th>'+money(combinedAmount(snapshots,'paid'))+'</th></tr><tr><th>Balance due</th><th>'+money(combinedAmount(snapshots,'balance'))+'</th></tr></table>'+bills.map(h=>'<article class="invoice-page">'+h.split('<body>')[1].split('</body>')[0].replace(/<nav class="bill-toolbar">[\s\S]*?<\/nav>/,'')+'</article>').join('')+'</body></html>'}
 function invoiceReceiptSections(s){
  const entries=Array.isArray(s.entries)?s.entries:[],receipts=[],deposits=[];
  const labels={payment:'Payment received',advance:'Booking advance',refund:'Refund recorded',deposit_hold:'Security deposit received',deposit_return:'Security deposit returned',deposit_apply:'Deposit applied to bill'};
  const allowed=['Cash','UPI','Card','Bank Transfer','Other'];
  for(const e of entries){
   if(e.status!=='confirmed'||!Object.prototype.hasOwnProperty.call(labels,e.kind))continue;
   const cents=billAmountCents(e.amount);if(cents===null||cents<=0)throw Error('Invoice receipt amount unavailable.');
   const method=allowed.includes(e.method)?e.method:'—',sign=['refund','deposit_return'].includes(e.kind)?-1:1;
   const row='<tr><td>'+esc(labels[e.kind])+' · '+esc(method)+'</td><td>'+money(sign*cents/100)+'</td></tr>';
   if(e.kind.startsWith('deposit_'))deposits.push(row);else receipts.push(row);
  }
  const table=(title,rows)=>rows.length?'<section class="invoice-payment"><h3>'+title+'</h3><table><thead><tr><th>Recorded transaction</th><th>Amount</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></section>':'';
  const depositHeld=billAmountCents(s.totals?.deposit_held);
  return table('Payment receipts',receipts)+table('Security deposit transactions',deposits)+(depositHeld!==null&&depositHeld>0?'<p>Security deposit still held (not a bill payment): '+money(depositHeld/100)+'</p>':'');
 }
 function invoiceCreditNotice(s){
  if(!s.credit)return '';
  const amount=billAmountCents(s.credit.amount),balance=billAmountCents(s.totals?.balance);
  if(amount===null||amount<=0||amount!==balance||s.credit.status!=='unpaid'||!/^\d{4}-\d{2}-\d{2}$/.test(String(s.credit.due_date||'')))throw Error('Issued credit invoice details unavailable.');
  return '<section class="invoice-credit"><h3>Authorized credit · unpaid at issue</h3><p>Outstanding at issue: <strong>'+money(amount/100)+'</strong> · Payment due '+esc(s.credit.due_date)+'</p><p>Later receipts appear in Guest Khata. This original invoice is unchanged.</p></section>';
 }
 function billHTML(s){
  if(!billTotalsReady(s))throw Error('Guest bill totals unavailable. Reopen and refresh this bill before printing or sharing.');
  const entries=(s.entries||[]).filter(e=>e.status==='confirmed'&&['charge','discount','reversal'].includes(e.kind));
  const lines=cat=>entries.filter(e=>(cat==='extras'?!['room','food'].includes(e.category):e.category===cat)).map(e=>{
   const sign=['discount','reversal'].includes(e.kind)?-1:1;
   const description=e.category==='food'?'Restaurant food':e.category==='room'&&e.service_from&&e.service_to?Math.round((new Date(e.service_to)-new Date(e.service_from))/86400000)+' night(s) · Room '+(s.room?.number||''):e.description;
   return '<tr><td>'+esc(description)+(e.source_items||[]).map(i=>'<br><small>'+esc(i.quantity)+' × '+esc(i.name)+' @ '+money(i.unit_price)+'</small>').join('')+'</td><td>'+money(sign*Number(e.amount))+'</td></tr>';
  }).join('');
  const groups=s.gst||billTaxGroups(entries);
  const tax=groups.length?groups.reduce((n,g)=>n+Number(g.cgst)+Number(g.sgst),0):entries.reduce((n,e)=>n+(['discount','reversal'].includes(e.kind)?-1:1)*Number(e.tax_amount||0),0);
  const draft=String(s.number||'').startsWith('DRAFT'),registered=!!s.tax_profile?.gstin&&s.tax_profile?.reviewed;
  const actualCheckout=checkoutTime(s.stay?.checked_out_at,s.property?.timezone||'Asia/Kolkata');
  const section=(title,body)=>body?'<h3>'+title+'</h3><table><thead><tr><th>Description</th><th>Amount</th></tr></thead><tbody>'+body+'</tbody></table>':'';
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+esc(s.number)+'</title><style>body{font:14px/1.5 system-ui,sans-serif;max-width:800px;margin:32px auto;padding:0 20px;color:#202020}h1{margin-bottom:4px;font-size:28px;line-height:1.2}.bill-toolbar{display:flex;gap:10px;position:sticky;top:0;background:#fff;padding:12px 0;border-bottom:1px solid #ddd;z-index:2}.bill-toolbar a{padding:10px 14px;border:1px solid #e2b78e;border-radius:10px;color:#753c18;text-decoration:none;font-weight:700}.invoice-page{break-after:page}.invoice-page:last-child{break-after:auto}.invoice-credit{border:1px solid #c9a56e;padding:12px;margin:16px 0;border-radius:8px;break-inside:avoid}.invoice-credit h3{margin:0}.invoice-payment{break-inside:auto}.bill-toolbar{flex-wrap:wrap}h2,h3{margin-top:22px}table{width:100%;border-collapse:collapse;margin:10px 0 18px}th,td{padding:9px 2px;text-align:left;border-bottom:1px solid #ddd;vertical-align:top}th:last-child,td:last-child{text-align:right;white-space:nowrap}small{color:#555}.totals{margin-left:auto;max-width:360px}.sign{margin-top:45px;text-align:right}button{padding:12px 20px}@media print{button,.bill-toolbar{display:none}body{margin:0;max-width:none}tr{break-inside:avoid}}@page{size:A4;margin:16mm}</style></head><body>'+billToolbar()+'<h1>'+esc(s.property?.name)+'</h1><div>'+esc(s.property?.address||'')+'<br>'+esc(s.property?.phone||'')+(registered?'<br>GSTIN: '+esc(s.tax_profile.gstin):'')+'</div><h2>'+(draft?'Bill estimate':registered?'Tax invoice':'Guest bill')+'</h2><p>Bill no. '+esc(s.number)+' · Date '+esc(s.issued_at?root.BiteOwner.day(s.issued_at):today())+'</p><p>'+esc(s.guest?.name)+'<br>'+esc(s.guest?.address||'')+'</p><p>Room '+esc(s.room?.number)+' · '+esc(s.stay?.arrival)+' to '+esc(s.stay?.departure)+'</p>'+
   (actualCheckout?'<p>Actual checkout '+esc(actualCheckout)+'</p>':'')+
   section('Room rent',lines('room'))+section('Food bill',lines('food'))+section('Extra charges',lines('extras'))+invoiceReceiptSections(s)+
   '<table class="totals"><tbody><tr><td>Subtotal</td><td>'+money(Number(s.totals?.charges||0)-tax)+'</td></tr>'+
   (registered?'<tr><td>CGST'+(groups.length===1?' '+Number(groups[0].rate)/2+'%':'')+'</td><td>'+money(groups.length?groups.reduce((n,g)=>n+Number(g.cgst),0):Math.round(tax*50)/100)+'</td></tr><tr><td>SGST'+(groups.length===1?' '+Number(groups[0].rate)/2+'%':'')+'</td><td>'+money(groups.length?groups.reduce((n,g)=>n+Number(g.sgst),0):tax-Math.round(tax*50)/100)+'</td></tr>':'')+
   '<tr><td><strong>Bill total</strong></td><td><strong>'+money(s.totals?.charges)+'</strong></td></tr><tr><td>Payments received</td><td>'+money(s.totals?.paid)+'</td></tr><tr><td><strong>Balance due</strong></td><td><strong>'+money(s.totals?.balance)+'</strong></td></tr></tbody></table>'+
   (registered&&groups.length?'<table><thead><tr><th>Service / SAC</th><th>Taxable</th><th>GST breakdown</th></tr></thead><tbody>'+groups.map(g=>'<tr><td>'+esc(({room:'Room rent',food:'Food',incidental:'Extras'})[g.category]||g.category)+'<br><small>'+esc(g.sac)+'</small></td><td>'+money(g.taxable)+'</td><td>CGST '+Number(g.rate)/2+'% · '+money(g.cgst)+'<br>SGST '+Number(g.rate)/2+'% · '+money(g.sgst)+'</td></tr>').join('')+'</tbody></table><small>Place of supply: '+esc(s.place_of_supply||String(s.tax_profile.gstin).slice(0,2))+' · Reverse charge: No</small>':'')+
   invoiceCreditNotice(s)+'<p class="sign">For '+esc(s.property?.name)+'<br><br>Authorized signatory</p></body></html>';
 }
 // Render the exact sanitized issued bill to paginated local PDF. No remote service or new invoice.
 function invoicePDF(s){
  if(!s?.number||String(s.number).startsWith('DRAFT'))throw Error('Issue the final invoice before downloading.');
  const doc=new DOMParser().parseFromString(billHTML(s),'text/html'),pages=[],W=1190,H=1684,M=76;
  let canvas,c,y;
  function page(){canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;c=canvas.getContext('2d');if(!c)throw Error('PDF renderer unavailable. Use Print / Save PDF.');c.fillStyle='#fff';c.fillRect(0,0,W,H);c.fillStyle='#202020';y=M;pages.push(canvas);}
  function lines(value,width,font){
   c.font=font;const result=[];for(const paragraph of String(value||'').split(/\n/)){let line='';for(const word of paragraph.split(/\s+/)){if(!word)continue;const next=line?line+' '+word:word;if(c.measureText(next).width<=width){line=next;continue}if(line){result.push(line);line=''}for(const ch of word){if(line&&c.measureText(line+ch).width>width){result.push(line);line=''}line+=ch}}result.push(line)}return result;
  }
  function lineBlock(value,size=25,bold=false,gap=12){const font=(bold?'700 ':'400 ')+size+'px system-ui, sans-serif';for(const line of lines(value,W-2*M,font)){if(y+size*1.45>H-M)page();c.font=font;c.fillStyle='#202020';c.fillText(line,M,y+size);y+=size*1.45;}y+=gap;}
  function nodeText(n){if(n.nodeType===3)return n.textContent;if(n.nodeName==='BR')return '\n';return Array.from(n.childNodes).map(nodeText).join('');}
  function tableRow(row){const cells=Array.from(row.cells||[]),font='400 24px system-ui, sans-serif';if(!cells.length)return;
   const width=(W-2*M)/cells.length,blocks=cells.map(cell=>lines(nodeText(cell),width-30,font)),count=Math.max(...blocks.map(b=>b.length));
   for(let i=0;i<count;i++){if(y+34>H-M)page();c.font=font;c.fillStyle='#202020';blocks.forEach((b,j)=>c.fillText(b[i]||'',M+j*width,y+24));y+=34}c.strokeStyle='#d0d0d0';c.beginPath();c.moveTo(M,y+3);c.lineTo(W-M,y+3);c.stroke();y+=12;
  }
  function walk(n){const tag=n.tagName;if(!tag||tag==='NAV'||tag==='BUTTON'||tag==='STYLE')return;
   if(tag==='TABLE'){Array.from(n.rows).forEach(tableRow);y+=10;return}
   if(['H1','H2','H3','P','SMALL','DIV'].includes(tag)){lineBlock(nodeText(n),tag==='H1'?40:tag==='H2'?33:tag==='H3'?28:24,/^H[123]$/.test(tag));return}
   Array.from(n.children).forEach(walk);
  }
  page();Array.from(doc.body.children).forEach(walk);
  const enc=new TextEncoder(),parts=[],offsets=[0];let length=0;
  const push=x=>{const bytes=typeof x==='string'?enc.encode(x):x;parts.push(bytes);length+=bytes.length};
  function object(id,body,bytes){offsets[id]=length;push(id+' 0 obj\n'+body);if(bytes){push('\nstream\n');push(bytes);push('\nendstream')}push('\nendobj\n')}
  push('%PDF-1.4\n');object(1,'<< /Type /Catalog /Pages 2 0 R >>');object(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
  pages.forEach((p,i)=>{const id=3+i*3,jpeg=Uint8Array.from(atob(p.toDataURL('image/jpeg',0.94).split(',')[1]),x=>x.charCodeAt(0)),ops=enc.encode('q 595 0 0 842 0 0 cm /Im0 Do Q');
   object(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>');
   object(id+1,'<< /Type /XObject /Subtype /Image /Width '+W+' /Height '+H+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>',jpeg);
   object(id+2,'<< /Length '+ops.length+' >>',ops);
  });
  const xref=length;push('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');for(let i=1;i<offsets.length;i++)push(String(offsets[i]).padStart(10,'0')+' 00000 n \n');push('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
  return new File(parts,'Bite-Invoice-'+String(s.number).replace(/[^a-z0-9_-]/gi,'-').slice(0,100)+'.pdf',{type:'application/pdf'});
 }
 function downloadInvoice(s){const file=invoicePDF(s),url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);return file;}
 function printStatement(s){const html=billHTML(s);const win=root.open('','_blank');if(!win)throw Error('Allow pop-ups to print the bill.');win.opener=null;win.document.write(html);win.document.close();return true}

 function reportRows(v){
  const heading=['Date','POS sales','Room + food bills','Other income','Total billed sales','Output GST','Net sales','Expenses / salary cost','Staff advance paid','Cash received','Cash paid','Cash closing','Online received','Online paid','Online closing','Recorded profit / loss'];
  const days=v.days||[],last=days.at(-1)||{};
  const keys=['pos_sales','hotel_sales','other_income','gross_sales','tax','net_sales','expenses','staff_advance','cash_in','cash_out','cash_balance','online_in','online_out','online_balance','profit'];
  const cell=raw=>{const cents=billAmountCents(raw);return cents===null?'':cents/100;};
  const sum=key=>{let cents=0;for(const day of days){const amount=billAmountCents(day[key]);if(amount===null||!Number.isSafeInteger(cents+amount))return '';cents+=amount;}return cents/100;};
  const rows=days.map(d=>[d.day,...keys.map(k=>cell(d[k]))]);
  return [heading,...rows,['TOTAL',...keys.map(k=>['cash_balance','online_balance'].includes(k)?cell(last[k]):sum(k))]];
 }
 function gstRows(v){
  const rows=[['Bill date','Bill number','Guest','Hotel GSTIN','Room taxable','Food taxable','Extra taxable','Total taxable','SAC codes','CGST rate(s)','CGST amount','SGST rate(s)','SGST amount','Bill total']];
  const cell=raw=>{const cents=billAmountCents(raw);return cents===null?'':cents/100;};
  const sum=values=>{let cents=0;for(const raw of values){const amount=billAmountCents(raw);if(amount===null||!Number.isSafeInteger(cents+amount))return '';cents+=amount;}return cents/100;};
  for(const bill of v.gst_invoices||[]){
   const lines=Array.isArray(bill.tax_lines)&&bill.tax_lines.length&&bill.tax_lines.every(g=>g&&typeof g==='object'&&!Array.isArray(g))?bill.tax_lines:null;
   const taxable=category=>lines?sum(lines.filter(g=>category(g.category)).map(g=>g.taxable)):'';
   const rates=lines&&lines.every(g=>billAmountCents(g.rate)!==null&&Number(g.rate)>=0)?[...new Set(lines.map(g=>Number(g.rate)/2+'%'))].join(' / '):'',sac=lines?[...new Set(lines.map(g=>g.sac).filter(Boolean))].join(', '):'';
   rows.push([bill.date,bill.number,bill.guest,bill.gstin||'',taxable(c=>c==='room'),taxable(c=>c==='food'),taxable(c=>!['room','food'].includes(c)),taxable(()=>true),sac,rates,lines?sum(lines.map(g=>g.cgst)):'',rates,lines?sum(lines.map(g=>g.sgst)):'',cell(bill.total)]);
  }
  const total=Array(14).fill('');total[0]='TOTAL';for(const i of [4,5,6,7,10,12,13])total[i]=sum(rows.slice(1).map(row=>row[i]));
  return [...rows,total];
 }
 // H02/H03 read-only Home metrics, served by the existing authorized Daily Book.
 // Do not treat cash opening balances, transfers, refundable security holds,
 // or pending UPI collections as customer revenue/receipts.
 async function reportOwnerHomeDay(day){
  const property=p(),user=ctx?.getUser?.(),key=scope(),version=generation;
  if(!property?.id||!user?.id||!enabled())throw Error('Owner Daily Book access is not ready.');
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||
     (!Number.isFinite(Date.parse(day+'T12:00:00Z'))||new Date(day+'T12:00:00Z').toISOString().slice(0,10)!==day))
   throw Error('Choose a valid business date.');
  const result=await ctx.sb.rpc('bite_daily_book',{p_property:property.id,p_from:day,p_to:day});
  assertScope(key,version);
  if(result.error)throw Error(result.error.message||'Daily Book unavailable.');
  const daily=(result.data?.days||[]).find(row=>row.day===day);
  if(!daily)throw Error('The verified Daily Book did not return the selected day.');
  const sales=Number(daily.gross_sales),expenses=Number(daily.expenses);
  if(daily.gross_sales==null||daily.expenses==null||!Number.isFinite(sales)||!Number.isFinite(expenses))
   throw Error('The selected day has incomplete accounting values.');
  if(!Array.isArray(result.data?.journal))throw Error('The selected day receipt journal is unavailable.');
  const eligible=result.data.journal.filter(entry=>{
   if(entry.day!==day||entry.direction!=='in'||!['Cash','UPI','Card','Bank Transfer'].includes(entry.method))return false;
   if(['order_payment','customer_ledger_payment'].includes(entry.source_type))return true;
   if(entry.source_type==='folio')return ['payment','advance'].includes(entry.category);
   if(entry.source_type==='daybook')return entry.category==='income';
   return false;
  });
  const receiptIds=new Set();let receivedCents=0;
  for(const entry of eligible){
   if(!entry||typeof entry.source_type!=='string'||!entry.source_type.trim()||
      typeof entry.id!=='string'||!entry.id.trim())
    throw Error('The selected day has an invalid receipt identity.');
   const identity=JSON.stringify([entry.source_type,entry.id]);
   if(receiptIds.has(identity))throw Error('The selected day contains a duplicate receipt. Refresh Daily Book.');
   receiptIds.add(identity);
   const value=entry.amount;
   if(!((typeof value==='number'&&Number.isFinite(value))||(typeof value==='string'&&value.trim()!=='')))
    throw Error('The selected day has an invalid receipt.');
   const amount=Number(value),cents=Math.round(amount*100);
   if(!Number.isFinite(amount)||amount<0||!Number.isSafeInteger(cents)||Math.abs(amount*100-cents)>0.00001)
    throw Error('The selected day has an invalid receipt.');
   receivedCents+=cents;
   if(!Number.isSafeInteger(receivedCents))throw Error('The selected day receipt total is too large to verify.');
  }
  const received=receivedCents/100;
  return {propertyId:property.id,day,sales,expenses,received,receiptCount:eligible.length,
   source:'bite_daily_book',receivedBasis:'Confirmed POS/guest receipts and recorded other income. Excludes deposits, transfers and opening balances.'};
 }
 function selectOwnerHomeMonth(day){
  if(!enabled()||!p()?.id||typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
  month=day.slice(0,7);collectionFocusDay=day;viewPeriod={mode:'day',day};
  return true;
 }
 // POS -> canonical Daily Book link. Payment date comes from the original
 // tenant-scoped payment, never from the bill creation/service date.
 function findPosReceipt(state,restaurantId,orderId,paymentId){
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if(!restaurantId||!uuid.test(String(orderId||''))||!uuid.test(String(paymentId||'')))return null;
  const orderMatches=(state?.orders||[]).filter(o=>o.id===orderId);
  const paymentMatches=(state?.orderPayments||[]).filter(x=>x.id===paymentId);
  if(orderMatches.length!==1||paymentMatches.length!==1)return null;
  const order=orderMatches.find(o=>o.id===orderId&&o.restaurant===restaurantId&&
   ['POS - Counter','POS - Dine-in','POS - Takeaway'].includes(o.channel)&&!o.roomLinked&&!String(o.code||'').startsWith('POS-ROOM-')&&
   !o.isDemo&&!['Cancelled','Rejected'].includes(o.status));
  const payment=paymentMatches.find(x=>x.id===paymentId&&x.order_id===orderId&&
   x.restaurant_id===restaurantId&&(billAmountCents(x.amount)??0)>0);
  const day=String(payment?.payment_date||'');
  if(!order||!payment||!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
  const parsed=new Date(day+'T00:00:00Z');
  if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==day)return null;
  return {order,payment,day};
 }
 async function focusPosReceipt(orderId,paymentId){
  const userId=ctx?.getUser?.()?.id,access=ctx?.getAccess?.(),key=scope(),rid=access?.restaurantId;
  if(!userId||!enabled()||!p()?.id||access?.role!=='owner'||!rid||
     !H()?.routeList?.(access)?.includes('daily-book'))return {ok:false,reason:'Daily Book is unavailable for this Owner account.'};
  const found=findPosReceipt(ctx.getState?.()||{},rid,orderId,paymentId);
  if(!found||found.day>today())return {ok:false,reason:'Confirmed POS payment not found in this restaurant.'};
  if(typeof ctx.navigate!=='function')return {ok:false,reason:'Daily Book navigation unavailable.'};
  viewPeriod={mode:'day',day:found.day};month=found.day.slice(0,7);collectionFocusDay=found.day;
  try{
   await ctx.navigate('daily-book');
   if(key!==scope()||ctx.getUser?.()?.id!==userId||ctx.getAccess?.()?.restaurantId!==rid)
    return {ok:false,reason:'Account changed while opening receipt.'};
   // Ensures the canonical period request settles before attempting to highlight a receipt.
   const target=document.getElementById('daily-book');
   if(!target?.isConnected)return {ok:false,reason:'Daily Book is not currently visible.'};
   await renderDailyBook(target);
   if(key!==scope()||ctx.getUser?.()?.id!==userId||ctx.getAccess?.()?.restaurantId!==rid)
    return {ok:false,reason:'Account changed while loading receipt.'};
   const source=reportScope===key&&report?.from===found.day&&report?.to===found.day&&
    report.journal?.find(x=>x.source_type==='order_payment'&&
     x.id===paymentId&&x.day===found.day&&x.direction==='in');
   const collection=target.querySelector('#haCollections');
   if(!source){
    if(collection){
     const notice=document.createElement('p');notice.className='v3-money-empty';notice.setAttribute('role','status');
     notice.textContent='This POS payment is not verified in Daily Book on '+found.day+'. No entry was created. Refresh or review the payment source.';
     collection.prepend(notice);
    }
    return {ok:false,reason:'Payment source is not verified in the selected Daily Book date.'};
   }
   const button=[...(collection?.querySelectorAll('[data-v3-money-id]')||[])].find(b=>
    b.dataset.v3MoneySource==='order_payment'&&b.dataset.v3MoneyId===paymentId);
   const row=button?.closest('details');
   if(row){row.open=true;row.classList.add('v3-money-highlight');row.scrollIntoView?.({block:'center'});}
   button?.focus?.({preventScroll:true});
   return {ok:true,day:found.day};
  }catch(error){
   return {ok:false,reason:error?.message||'Daily Book receipt could not be opened.'};
  }
 }
 // Open the matching source already present in the signed-in property report.
 // Never create a second receipt or infer a bill from a payment amount.
 async function openCollectionSource(entry){
  if(!entry||!report||reportScope!==scope()||!p()?.id||!ctx?.getUser?.()?.id)return;
  if(!report.journal?.some(x=>x.id===entry.id&&x.source_type===entry.source_type&&x.day===entry.day))return;
  const originalScope=scope(),rid=ctx.getAccess?.()?.restaurantId,state=ctx.getState?.()||{};
  if(entry.source_type==='order_payment'){
   const payment=(state.orderPayments||[]).find(x=>x.id===entry.id&&x.restaurant_id===rid&&x.payment_date===entry.day);
   const order=payment&&(state.orders||[]).find(x=>x.id===payment.order_id&&x.restaurant===rid&&String(x.channel||'').startsWith('POS - '));
   if(order&&typeof root.printOwnerInvoice==='function'){root.printOwnerInvoice(order.id);return}
   if(originalScope===scope()&&rid&&typeof ctx.navigate==='function'){
    await ctx.navigate('pos');
    if(originalScope===scope())root.alert?.('Receipt exists, but original bill is not loaded in this session. Search its code in POS History.');
   }
   return;
  }
  if(entry.source_type==='folio'){
   const line=(db().entries||[]).find(x=>x.id===entry.id);
   const folio=line&&(db().folios||[]).find(x=>x.id===line.folio_id);
   if(originalScope!==scope())return;
   if(folio&&H().has?.('folios')){await H().openFolio(folio.id);return}
   if(H().has?.('folios'))await ctx.navigate('folios');
   return;
  }
  if(entry.source_type==='customer_ledger_payment'){if(rid)await ctx.navigate('khata');return}
  if(['expense','property_expense'].includes(entry.source_type)){await ctx.navigate('expenses');return}
  if(['purchase','supplier_payment'].includes(entry.source_type)){if(rid)await ctx.navigate('purchases');return}
 }
 async function renderDailyBook(target){
  if(!target||!p())return;
  const key=scope(),version=++reportVersion;
  report=null;reportScope='';
  month=month||today().slice(0,7);
  const picker=root.BiteV3Period;
  if(!picker){target.textContent='Date picker unavailable. Reload Bite to view accounts.';return}
  const chosen=picker.normalize(viewPeriod||{mode:'day',day:today()},today()),from=chosen.from,to=chosen.to;
  target.innerHTML='<div class="bh-heading"><div><p class="bh-eyebrow">'+esc(p().name)+'</p><h1>Daily Book</h1><p>Sales, expenses and collections.</p></div></div>'+
   '<div id="haPeriod" aria-label="Daily Book period"></div><div id="haBookBody" role="status">Loading recorded accounts…</div>';
  picker.mount(target.querySelector('#haPeriod'),{value:chosen,today,
   basis:'Sales: bill / service date · Collections: money movement date',
   isCurrent:()=>key===scope()&&version===reportVersion,
   onApply:async next=>{
    if(key!==scope()||version!==reportVersion)throw Error('Property changed. Reopen Daily Book.');
    viewPeriod=next;month=next.from.slice(0,7);collectionFocusDay=next.mode==='day'?next.from:'';
    await renderDailyBook(target);
   }});
  const r=await ctx.sb.rpc('bite_daily_book',{p_property:p().id,p_from:from,p_to:to});
  if(key!==scope()||version!==reportVersion||!target.isConnected)return;
  const body=target.querySelector('#haBookBody');if(r.error){body.textContent='Daily Book unavailable: '+r.error.message;return}
  if(r.data?.from!==from||r.data?.to!==to||!Array.isArray(r.data?.days)||!Array.isArray(r.data?.journal)||!root.BiteV3Collections?.validDailyTotals(r.data)||root.BiteV3Collections.summarize(r.data.journal).error){body.textContent='Daily Book response could not be verified. Refresh selected period.';return;}
  report=r.data;reportScope=key;
  const sum=k=>(report.days||[]).reduce((n,d)=>n+Number(d[k]||0),0),last=report.days?.at(-1)||{};
  body.innerHTML='<div class="bh-metrics">'+[['Billed sales',sum('gross_sales')],['Recorded expenses',sum('expenses')],['Staff advances paid',sum('staff_advance')],['Cash balance',last.cash_balance],['Online balance',last.online_balance],['Recorded profit / loss',sum('profit')]].map(([label,value])=>'<div class="bh-metric"><span>'+esc(label)+'</span><strong>'+money(value)+'</strong></div>').join('')+'</div>'+
   '<div class="ha-book-actions">'+(manager()?button('income','＋ Other income')+button('expense','＋ Expense')+button('accounts','Opening / transfer'):'')+'</div>'+
   '<details class="bh-panel"><summary>How these totals work</summary><p class="bh-note">Sales follow the bill date. Cash and online balances follow recorded payments, including advances. Profit uses recorded sales less output GST and recorded costs. Enter a starting balance for each account. Record earned salary once and its payout separately.</p></details>'+
   '<section class="bh-panel" id="haCollections" aria-label="Source-linked Collections"></section>'+
   '<section class="bh-panel"><div class="bh-heading"><h2>Daily totals</h2><div class="bh-actions">'+button('excel','Export period Excel')+button('gst','Bill-wise GST Excel')+'</div></div><div class="ha-table-wrap"><table class="ha-book-table '+(from===to?'ha-single-day':'ha-many-days')+'"><thead><tr><th>Date</th><th>Sale</th><th>Expense</th><th>Staff advance</th><th>Cash balance</th><th>Online balance</th><th>Profit / loss</th></tr></thead><tbody>'+
   report.days.slice().reverse().map(d=>'<tr><td>'+(from===to?esc(d.day):button('book-day',d.day,d.day,'aria-label="View Daily Book for '+esc(d.day)+'"'))+'</td><td>'+money(d.gross_sales)+'</td><td>'+money(d.expenses)+'</td><td>'+money(d.staff_advance)+'</td><td>'+money(d.cash_balance)+'</td><td>'+money(d.online_balance)+'</td><td>'+money(d.profit)+'</td></tr>').join('')+'</tbody><tfoot><tr><th>Period total / closing</th><th>'+money(sum('gross_sales'))+'</th><th>'+money(sum('expenses'))+'</th><th>'+money(sum('staff_advance'))+'</th><th>'+money(last.cash_balance)+'</th><th>'+money(last.online_balance)+'</th><th>'+money(sum('profit'))+'</th></tr></tfoot></table></div></section>'+
   '<section class="bh-panel"><h2>Cash & online accounts</h2>'+((report.accounts||[]).map(a=>'<div class="bh-room-line"><span>'+esc(a.account)+' · '+esc(a.method)+'</span><strong>'+money(a.balance)+'</strong></div>').join('')||'<p>No money recorded yet.</p>')+'</section>'+
   '<details class="bh-panel"><summary>Old records · Unverified</summary><section class="bh-panel" id="haHistoricalRoom" aria-label="Read-only historical guest collections"></section>'+
   '<section class="bh-panel" id="haHistoricalPOS" aria-label="Read-only old POS register"></section></details>'+
   '<details class="bh-panel"><summary>Original ledger and account notes</summary>'+((report.journal||[]).map(j=>'<article class="bh-record"><div><strong>'+esc(j.description)+'</strong><p>'+esc(j.day)+' · '+esc(j.category)+' · '+esc(j.method)+(j.method!=='Cash'&&j.account_note?' · '+esc(j.account_note):'')+'</p></div><strong>'+(j.direction==='out'?'−':j.direction==='noncash'?'':'+')+money(j.amount)+'</strong>'+(manager()&&['UPI','Card','Bank Transfer'].includes(j.method)&&j.source_type!=='property_expense'?button('note','Account note',j.id,'data-source="'+esc(j.source_type)+'"'):'')+'</article>').join('')||'<p>No transactions for this period.</p>')+'</details>';
  root.BiteV3Collections?.render?.(body.querySelector('#haCollections'),report,{scope:key,day:chosen.mode==='day'?chosen.from:'',isCurrent:()=>key===scope()&&version===reportVersion&&reportScope===key,onOpen:openCollectionSource});
  renderHistoricalRoomCollections(body,{from,to,key,version});
  renderOldPosReconciliation(body,{from,to,key,version});
 }

 function linkedRegisterRestaurant(){
  const outlets=Array.isArray(p()?.outlets)?p().outlets.filter(x=>/^[0-9a-f-]{36}$/i.test(String(x))):[];
  const active=ctx.getAccess?.()?.restaurantId;
  // Never guess across multiple restaurants; use only a linked selected outlet.
  return active&&outlets.includes(active)?active:outlets.length===1?outlets[0]:'';
 }
 // Keep the imported old-register snapshot separate from posted account movements.
 async function openOldPosDay(day,recordId,reportKey,version,restaurantId){
  if(reportKey!==scope()||version!==reportVersion||!p()?.id||!ctx?.getUser?.()?.id||
     linkedRegisterRestaurant()!==restaurantId)return;
  const access=ctx.getAccess?.();
  if(access?.role!=='owner'||access?.restaurantId!==restaurantId||
     !H()?.routeList?.(access)?.includes('pos')){
   root.alert?.('This property has an old POS register, but the restaurant POS workspace is not available for this login.');
   return;
  }
  await ctx.navigate('pos');
  if(reportKey!==scope()||version!==reportVersion||access.restaurantId!==ctx.getAccess?.()?.restaurantId)return;
  if(typeof root.BitePOSV2?.openReportDate==='function')root.BitePOSV2.openReportDate(day);
  else root.alert?.('POS calendar is unavailable. Open POS → Reports and select '+day+'.');
 }
 function historicalRoomSummary(v,from,to){
  if(!v||v.record_type!=='historical_register_only'||v.from!==from||v.to!==to||!Array.isArray(v.receipts))throw Error('Historical collections response unavailable.');
  const amounts=['billed','undated_received','dated_receipts'];for(const k of amounts)if(billAmountCents(v[k])===null||billAmountCents(v[k])<0)throw Error('Historical amount unavailable.');
  const validCount=(raw,min)=>((typeof raw==='number')||(typeof raw==='string'&&/^\d+$/.test(raw)))&&Number.isSafeInteger(Number(raw))&&Number(raw)>=min;
  const validDay=day=>{if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;const date=new Date(day+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day;};
  if(!validCount(v.bill_count,0))throw Error('Historical bill count unavailable.');
  let total=0;const seen=new Set();
  for(const r of v.receipts){const c=billAmountCents(r.amount),k=r.day+':'+r.method;if(c===null||c<=0||!validDay(r.day)||r.day<from||r.day>to||!['Cash','UPI','Card','Bank Transfer','Other'].includes(r.method)||seen.has(k)||!validCount(r.count,1))throw Error('Historical receipt detail unavailable.');seen.add(k);total+=c;}
  if(!Number.isSafeInteger(total)||total!==billAmountCents(v.dated_receipts))throw Error('Historical receipt totals changed.');
  return v;
 }
 async function renderHistoricalRoomCollections(body,{from,to,key,version}){
  const target=body?.querySelector('#haHistoricalRoom');if(!target)return;
  if(!manager()){target.hidden=true;return;}
  target.textContent='Reading historical guest collections…';
  try{
   const r=await ctx.sb.rpc('bite_historical_room_period',{p_property:p().id,p_from:from,p_to:to});
   if(key!==scope()||version!==reportVersion||!target.isConnected)return;
   if(r.error)throw r.error;
   const v=historicalRoomSummary(r.data,from,to);
   target.innerHTML='<h2>Historical guest register · Read only</h2><p class="bh-note">Imported old records, not posted live income. Bill date and actual receipt date are separate. Do not add these amounts again to live Cash Book.</p><div class="bh-metrics">'+[['Old bills in period',Number(v.bill_count)],['Old billed amount',money(v.billed)],['Dated old receipts',money(v.dated_receipts)],['Old bills with undated receipts',money(v.undated_received)]].map(([label,value])=>'<div class="bh-metric"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>').join('')+'</div>'+
    (v.receipts.length?'<div class="ha-table-wrap"><table class="ha-book-table"><thead><tr><th>Actual receipt date</th><th>Method</th><th>Records</th><th>Amount</th></tr></thead><tbody>'+v.receipts.map(r=>'<tr><td>'+esc(r.day)+'</td><td>'+esc(r.method)+'</td><td>'+esc(r.count)+'</td><td>'+money(r.amount)+'</td></tr>').join('')+'</tbody></table></div>':'<p>No dated historical guest receipts for this period.</p>')+'<p>Legacy undated receipts are shown separately under the bill period; no date is guessed.</p>';
  }catch(e){if(key===scope()&&version===reportVersion&&target.isConnected)target.textContent='Historical guest collections unavailable. Refresh this period. '+(e.message||'');}
 }
 function renderOldPosReconciliation(body,{from,to,key,version}){
  const target=body?.querySelector('#haHistoricalPOS'),restaurantId=linkedRegisterRestaurant()||'';
  if(!target||!root.BiteV3HistoricalReconcile)return;
  const userId=ctx?.getUser?.()?.id;
  const current=()=>!!userId&&ctx?.getUser?.()?.id===userId&&key===scope()&&
   version===reportVersion&&linkedRegisterRestaurant()===restaurantId;
  void root.BiteV3HistoricalReconcile.mount(target,{
   client:ctx.sb,restaurantId,from,to,today:today(),scope:key,
   journal:report?.journal,isCurrent:current,
   onOpen:(day,id,selectedScope)=>openOldPosDay(day,id,selectedScope,version,restaurantId)
  });
 }
 function settings(target){
  target?.querySelector('#haBillingSettings')?.remove();if(!target||!enabled()||!p()?.can_configure)return;
  const tax=p().tax_profile||{},s=db().invoice_series||{},box=document.createElement('section');box.id='haBillingSettings';box.className='bh-panel';
  box.innerHTML='<form class="bh-form" data-ha-form="billing"><h2>Hotel bills & GST</h2><p>Continue your current bill sequence by setting the next number. Issued bills keep their original number.</p><div class="bh-form-grid">'+
   field('gstin','Hotel GSTIN · Leave blank if unregistered','text',tax.gstin||'','maxlength="15" autocomplete="off"')+
   field('prefix','Bill prefix','text',s.prefix||'B','required pattern="[A-Za-z0-9]{1,3}" maxlength="3"')+
   field('next_number','Next bill number','number',s.next_number||1,'required min="'+(Number(s.last_number||0)+1)+'" max="999999" step="1"')+
   '<p class="bh-note">Room GST is calculated from the agreed rent: 5% up to ₹7,500 per room / day, and 18% above it. No GST is charged without registration.</p>'+
   '<input type="hidden" name="room_rate" value="5">'+
   select('food_rate','Restaurant GST · Confirmed total %',option('','Select confirmed rate',![5,18].includes(Number(tax.food_rate)))+[5,18].map(x=>option(x,x+'%',Number(tax.food_rate)===x)).join(''))+
   select('food_price_basis','Food GST billing review',option('not_enabled','Do not enable taxable POS yet',tax.food_price_basis!=='exclusive')+option('exclusive','Menu prices exclude GST; reviewed intra-state supply',tax.food_price_basis==='exclusive'))+
   field('incidental_rate','Extra charges GST · Total %','number',tax.incidental_rate||0,'required min="0" max="100" step="0.01"')+
   field('primary_account','Usual online account · Short label','text',tax.primary_account||'','maxlength="80" placeholder="Owner account"')+'</div>'+
   '<p class="bh-note">5% is shown as 2.5% CGST + 2.5% SGST. Confirm the restaurant and extra-charge rates with your CA. Issued bills stay unchanged; an open bill uses the reviewed settings when previewed or checked out.</p>'+
   check('reviewed','I reviewed this property’s GST registration, rates and invoice series.','required')+message()+'<button class="btn" type="submit">Save billing settings</button></form>';
  target.append(box);
 }
 function mountStaffLedger(target){
  if(!enabled()||!H().has('reporting')||root.BiteOwnerAccess?.can('reporting')===false)return;
  target.querySelector('[data-ha-staff-ledger]')?.remove();
  const details=document.createElement('details');
  details.className='bh-panel';details.dataset.haStaffLedger='';
  const canWrite=manager()&&root.BiteOwnerAccess?.can('daybook_entry')!==false;
  details.innerHTML='<summary>Hotel salary & advances</summary>'+
   (canWrite?'<div class="bh-actions">'+button('staff_advance','Record advance')+button('salary','Staff salary')+'</div>':'')+
   '<label class="bh-field">Salary month<input type="month" value="'+today().slice(0,7)+'" max="'+today().slice(0,7)+'"></label><div role="status"></div>';
  const input=details.querySelector('input'),status=details.querySelector('[role=status]'),key=scope();
  let request=0;
  async function load(){
   const seq=++request;
   if(!details.open)return;
   status.textContent='Loading salary entries…';
   try{
    const period=root.BiteV3Period.normalize({mode:'month',month:input.value},today());
    const result=await ctx.sb.rpc('bite_daily_book',{p_property:p().id,p_from:period.from,p_to:period.to});
    if(!details.isConnected||key!==scope()||seq!==request)return;
    if(result.error||result.data?.from!==period.from||result.data?.to!==period.to||!Array.isArray(result.data?.staff))throw Error('Unable to verify salary entries.');
    const rows=result.data.staff;
    status.innerHTML=((rows||[]).map(s=>'<article class="bh-record"><div><strong>'+esc(s.staff_name)+'</strong><p>Earned salary '+money(s.earned_salary)+' · Advances '+money(s.advances)+' · Salary paid '+money(s.salary_paid)+'</p><p>Recorded balance: '+money(Number(s.earned_salary||0)-Number(s.advances||0)-Number(s.salary_paid||0))+'</p></div></article>').join('')||'<p>No staff salary entries yet.</p>');
   }catch(error){if(details.isConnected&&key===scope()&&seq===request)status.textContent=error.message}
  }
  details.addEventListener('toggle',load);
  input.addEventListener('change',load);
  details.addEventListener('bite-salary-refresh',load);
  target.prepend(details);
 }
 function entryEditor(kind){
  const headings={income:'Other income',expense:'Record expense',staff_advance:'Staff advance',salary_expense:'Earned monthly salary',salary_payment:'Pay remaining salary',opening:'Opening balance',transfer_in:'Money transferred in',transfer_out:'Money transferred out'};
  const staff=['staff_advance','salary_expense','salary_payment'].includes(kind);
  H().editor('<form class="bh-form" data-ha-form="book" data-kind="'+kind+'"><h2>'+headings[kind]+'</h2><div class="bh-form-grid">'+
   field('entry_date','Date','date',today(),'required max="'+today()+'"')+
   field('category','Category','text',kind==='expense'?'':headings[kind],'required maxlength="80" list="haExpenseTypes"')+
   '<datalist id="haExpenseTypes">'+['Kirana','Flour / Atta','Vegetables','Gas','Electricity','Milk','Newspaper','Repairs','Internet','Rent','Laundry'].map(x=>'<option value="'+esc(x)+'">').join('')+'</datalist>'+
   (staff?field('staff_name','Staff name','text','','required maxlength="120"'):'')+
   field('amount','Amount (₹)','number','','required min="0.01" step="0.01"')+
   (kind==='salary_expense'?'<input type="hidden" name="method" value="Non-cash">':select('method','Cash / Online',methods()))+
   field('account_note','Online account · Short note','text',p().tax_profile?.primary_account||'','maxlength="80"')+
   field('description','Reason / detail','text','','required maxlength="250"')+'</div>'+
   (kind==='salary_expense'?'<p class="bh-note">Enter the full earned salary for this month, including advances already paid. This records the expense; it does not pay money again.</p>':kind==='salary_payment'?'<p class="bh-note">Record earned salary first. Pay only the remaining amount after advances; this payout does not add salary expense again.</p>':'')+
   (kind!=='salary_expense'?check('verified','For online entries, I verified this movement in the account.'):'')+message()+'<div class="bh-actions">'+button('close','Cancel')+'<button class="btn" type="submit">Save entry</button></div></form>');
  wireMoneyFields(document.querySelector('#bhActionEditor form'));
 }

 async function click(e){
  const b=e.target.closest('[data-ha-action]');if(!b||active)return;
  const a=b.dataset.haAction,id=b.dataset.id;
  try{
   if(a==='draft'){
    const form=document.getElementById('bhCheckinForm');
    form.querySelector('.bh-message').textContent=H().persistRegistration(form)?'Draft saved. Unuploaded ID files must be selected again.':'Could not save the draft on this device.';
    return;
   }
   if(a==='close'){document.getElementById('bhActionEditor')?.remove();return}
   if(['income','expense','staff_advance','salary_expense','salary_payment','opening','transfer_in','transfer_out'].includes(a)){entryEditor(a);return}
   if(a==='salary'){H().editor('<h2>Staff salary</h2><div class="bh-actions">'+button('salary_expense','Record earned monthly salary')+button('salary_payment','Pay remaining salary')+'</div><p class="bh-note">Record salary cost once, then its remaining payout after advances.</p>');return}
   if(a==='accounts'){H().editor('<h2>Opening balance & transfers</h2><div class="bh-actions">'+button('opening','Add opening balance')+button('transfer_in','Transfer in / settlement')+button('transfer_out','Transfer out / withdrawal')+'</div><p class="bh-note">These change money balances and do not create sales or expenses. Record both sides when moving between your own accounts.</p>');return}
   if(a==='book-day'){
    if(reportScope!==scope()||!report?.days?.some(day=>day.day===id))return;
    viewPeriod={mode:'day',day:id};month=id.slice(0,7);collectionFocusDay=id;
    const target=document.getElementById('daily-book');
    await renderDailyBook(target);
    const period=target.querySelector('[data-bv3-period-toggle]');
    period?.focus();
    return;
   }
   if(a==='excel'||a==='gst'){
    if(!report||reportScope!==scope())throw Error('Reload this property’s report.');
    root.BiteExports.download(root.BiteExports.workbook(a==='excel'?reportRows(report):gstRows(report)),'Bite-'+(a==='excel'?'Accounts-':'GST-Bills-')+(report.from||month)+'_to_'+(report.to||month)+'.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');return;
   }
   if(a==='note'){
    const row=report?.journal.find(x=>x.id===id);if(!row)return;
    H().editor('<form class="bh-form" data-ha-form="note" data-id="'+esc(id)+'" data-source="'+esc(b.dataset.source)+'"><h2>Online account note</h2>'+field('account_note','Received / paid through','text',row.account_note||'','required maxlength="80" placeholder="Owner account / second account"')+message()+'<button class="btn" type="submit">Save account note</button></form>');return;
   }
   if(a==='extra'){document.querySelector('#folios [data-hotel-action="entry"][data-id="charge"]')?.click();return}
   if(a==='checkout'&&root.BiteHotelBilling){await root.BiteHotelBilling.checkout(id);return}
   if(a==='checkout'){
    const f=db().folios.find(x=>x.id===id),t=f?.totals;if(!f||!t)return;
    H().editor('<form class="bh-form" data-ha-form="checkout" data-id="'+esc(id)+'"><h2>Checkout</h2><div class="ha-checkout-summary"><span>Total bill <strong>'+money(t.charges)+'</strong></span><span>Already received <strong>'+money(t.paid)+'</strong></span><span>To collect <strong>'+money(t.balance)+'</strong></span></div>'+
     '<input name="amount" type="hidden" value="'+Number(t.balance)+'">'+(Number(t.balance)>0?select('method','Receive payment by',methods())+field('account_note','Online account · Short note','text',p().tax_profile?.primary_account||'','maxlength="80"')+field('reference','Online transaction reference','text','','maxlength="100"')+check('verified','I verified the online payment in the selected account.'):'')+
     (Number(t.pending)||Number(t.deposit_held)?'<p class="bh-note">Verify pending receipts and resolve the security deposit before checkout.</p>':'')+message()+'<div class="bh-actions">'+button('close','Cancel')+'<button class="btn" type="submit" '+(Number(t.pending)||Number(t.deposit_held)||Number(t.balance)<0?'disabled':'')+'>Confirm checkout & bill</button></div></form>');wireMoneyFields(document.querySelector('[data-ha-form=checkout]'));return;
   }
  }catch(err){const m=document.querySelector('.page.active .bh-message');if(m)m.textContent=err.message;else root.alert(err.message)}
 }
 async function submit(e){
  const form=e.target.closest('[data-ha-form]');if(!form)return;e.preventDefault();e.stopPropagation();
  const type=form.dataset.haForm,f=Object.fromEntries(new FormData(form)),b=form.querySelector('button[type="submit"]'),msg=form.querySelector('.bh-message');
  if(b?.disabled)return;if(b)b.disabled=true;
  try{
   if(type==='month'){if(!/^\d{4}-\d{2}$/.test(f.month))throw Error('Choose a month.');month=f.month;collectionFocusDay='';await renderDailyBook(document.getElementById('daily-book'));return}
   if(msg)msg.textContent='Saving…';
   if(type==='billing'){
    if(!form.elements.reviewed.checked)throw Error('Review billing settings first.');
    if(f.gstin.trim()&&![5,18].includes(Number(f.food_rate)))throw Error('Select the applicable restaurant GST rate after professional review.');
    await H().command('billing_settings',{prefix:f.prefix,next_number:Number(f.next_number),primary_account:f.primary_account,tax_profile:{gstin:f.gstin.trim().toUpperCase(),reviewed:true,room_rate:f.gstin.trim()?5:0,food_rate:f.gstin.trim()?Number(f.food_rate):0,incidental_rate:f.gstin.trim()?Number(f.incidental_rate):0,food_price_basis:f.gstin.trim()&&f.food_price_basis==='exclusive'?'exclusive':'not_enabled',food_supply_mode:f.gstin.trim()&&f.food_price_basis==='exclusive'?'intra_state':null}});
    await H().refreshContext();await H().reload();settings(document.getElementById('settings'));return;
   }
   if(type==='book')await H().command('daybook_entry',{...f,kind:form.dataset.kind,amount:Number(f.amount),verified:f.verified==='on'});
   if(type==='note')await H().command('account_note',{id:form.dataset.id,source_type:form.dataset.source,account_note:f.account_note});
   if(type==='checkout'){
    await H().command('checkout_collect',{...f,folio_id:form.dataset.id,amount:Number(f.amount),verified:f.verified==='on'});
    await H().reload();H().redraw();return;
   }
   if(type==='book'&&document.querySelector('.page.active')?.id==='hr'){
    document.getElementById('bhActionEditor')?.remove();
    document.querySelector('#hr [data-ha-staff-ledger]')?.dispatchEvent(new Event('bite-salary-refresh'));return;
   }
   await renderDailyBook(document.getElementById('daily-book'));
  }catch(err){if(msg)msg.textContent=err.message||String(err)}
  finally{if(b)b.disabled=false}
 }
 const api={init,clear,enabled,findPosReceipt,focusPosReceipt,busy:()=>active>0||root.BiteCheckinFlow?.busy()||root.BiteHotelBilling?.busy(),decorateRegister,mountRegisterSteps,prepareRegister,showRegisterError,saveDocuments,registration,decorateFolio,decoratePayment,renderDailyBook,mountStaffLedger,reportOwnerHomeDay,selectOwnerHomeMonth,settings,printStatement,validateRegistration,wireAdvanceVerification,depositPayload,currentArrivalTime,checkoutTime,validArrivalTime,reportRows,gstRows,billHTML,billTaxGroups,billTotalsReady,combinedBillHTML,invoicePDF,downloadInvoice,historicalRoomSummary};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.BiteHotelAccounts=api;
})(typeof window!=='undefined'?window:globalThis);
