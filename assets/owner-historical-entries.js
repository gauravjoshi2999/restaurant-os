/* Bite Owner: backdated guest / POS entry in the existing forms.
   Past entries are immutable register snapshots, NEVER live stays, POS orders,
   cash movements, refunds, inventory or payment-gateway transactions. */
(function(root){
 'use strict';
 let ctx=null,observer=null,scheduled=false;
 const historyRequests=new WeakMap(),historyLimit=200;
 function historyListSummary(rows){
  if(!Array.isArray(rows))throw Error('Saved records unavailable. Retry.');
  if(rows.length>historyLimit)return {complete:false,count:historyLimit,rows:rows.slice(0,historyLimit)};
  const ids=new Set();let cents=0;
  for(const r of rows){const validMoney=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v))&&Number(v)>=0&&Number.isSafeInteger(Math.round(Number(v)*100))&&Math.abs(Number(v)*100-Math.round(Number(v)*100))<0.00001;
   if(!r?.id||ids.has(r.id)||!validMoney(r.amount)||!validMoney(r.received_amount)||Number(r.received_amount)>Number(r.amount))throw Error('Saved record amounts unavailable. Retry.');
   ids.add(r.id);cents+=Math.round(Number(r.amount)*100);if(!Number.isSafeInteger(cents))throw Error('Saved record total unavailable. Retry.');
  }
  return {complete:true,count:rows.length,total:cents/100,rows};
 }
 const today=()=>root.BiteOwner?.day?.()||new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
 const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const currency=v=>'₹'+Number(v||0).toLocaleString('en-IN',{maximumFractionDigits:2});
 const validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))&&!Number.isNaN(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 function historicalReceipt(amount,date,method,current){
  if(!Number.isFinite(amount)||amount<0)throw Error('Received amount unavailable.');
  if(amount===0)return {received_date:null,payment_method:null};
  if(!validDate(date)||date<'2000-01-01'||date>current)throw Error('Enter the actual payment received date, not a future date.');
  if(!['Cash','UPI','Card','Bank Transfer','Other'].includes(method))throw Error('Select the original payment method.');
  return {received_date:date,payment_method:method};
 }
 const validTime=v=>typeof v==='string'&&/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v);
 function validCompletedStay(arrival,departure,current,arrivalTime='',departureTime=''){
  if(!validDate(arrival)||!validDate(departure)||!validDate(current)||arrival<'2000-01-01'||arrival>=current||departure<arrival||departure>current)return false;
  if((arrivalTime&&!validTime(arrivalTime))||(departureTime&&!validTime(departureTime)))return false;
  return departure>arrival||validTime(arrivalTime)&&validTime(departureTime)&&departureTime>arrivalTime;
 }
 const plusDay=d=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+1);return x.toISOString().slice(0,10)};
 const scope=kind=>kind==='room'?root.BiteHospitality?.prop?.()?.id:ctx?.getAccess?.()?.restaurantId;
 const getField=(form,name)=>form.elements.namedItem(name);
 const currentDate=form=>getField(form,'history_date')?.value||today();
 const isHistorical=form=>!!form?.querySelector('[data-bhe-calendar]')&&validDate(currentDate(form))&&currentDate(form)<today();
 const line=(text)=>'<p class="bhe-muted">'+safe(text)+'</p>';
 function status(form,text,error=false){const el=form.querySelector('[data-bhe-status]');if(el){el.textContent=text;el.classList.toggle('bhe-error',!!error)}}
 function renderState(form,kind,sync=false){
  const date=currentDate(form),historical=validDate(date)&&date<today();
  form.noValidate=historical||form.dataset.bheOriginalNoValidate==='true';
  form.dataset.historicalEntry=String(historical);
  const box=form.querySelector('[data-bhe-calendar]'),extra=form.querySelector('[data-bhe-extra]');
  if(!box)return;
  box.classList.toggle('bhe-is-past',historical);
  if(extra)extra.hidden=!historical;
  if(kind==='pos'){
   for(const name of ['history_pos_received_date','history_pos_method']){
    const field=getField(form,name);if(!field)continue;
    field.disabled=!historical;
    if(!historical)field.value='';
   }
   const receiptDate=getField(form,'history_pos_received_date');if(receiptDate)receiptDate.max=today();
  }
  const badge=box.querySelector('[data-bhe-badge]');if(badge)badge.hidden=!historical;
  if(kind==='room'){const departure=getField(form,'departure');if(departure){if(historical){if(!departure.hasAttribute('data-bhe-original-max'))departure.setAttribute('data-bhe-original-max',departure.getAttribute('max')||'');departure.max=today();}else if(departure.hasAttribute('data-bhe-original-max')){const max=departure.getAttribute('data-bhe-original-max');if(max)departure.max=max;else departure.removeAttribute('max');departure.removeAttribute('data-bhe-original-max');}}}
  const note=box.querySelector('[data-bhe-hint]');
  if(note)note.textContent=historical?'Old register mode · online record only, no live billing or occupancy changes.':'Aaj ki entry normal live flow se save hogi.';
  const submit=form.querySelector('button[type=submit]');
  if(submit&&form.dataset.bheOriginalSubmit)submit.textContent=historical?'Save old '+(kind==='room'?'room':'POS')+' record':form.dataset.bheOriginalSubmit;
  if(kind==='room'){
   if(sync&&historical){
    const arrival=getField(form,'arrival'),departure=getField(form,'departure');
    if(arrival)arrival.value=date;
    if(departure)departure.value=plusDay(date);
    form.dataset.reviewed='';
    form.querySelector('.bh-review')?.remove();
   }
   if(sync&&!historical&&getField(form,'arrival')?.value<today()&&!form.dataset.stayId){
    getField(form,'arrival').value=today();
    if(getField(form,'departure'))getField(form,'departure').value=plusDay(today());
   }
   const room=getField(form,'room_id');
   if(room)room.required=!historical;
   if(sync)form.dispatchEvent(new Event('input',{bubbles:true}));
  }
  box.querySelector('[data-bhe-day]')?.setAttribute('max',today());
  if(!historical){
   historyRequests.delete(form);
   const list=form.querySelector('[data-bhe-list]');
   if(list)list.textContent='';
   status(form,'');
  }else void loadRows(form,kind);
 }
 function decorate(form,kind){
  if(!ctx||!form||form.dataset.bheDecorated==='true'||kind==='room'&&form.dataset.stayId)return;
  form.dataset.bheOriginalNoValidate=String(form.noValidate);
  form.dataset.bheDecorated='true';
  const submit=form.querySelector('button[type=submit]');
  form.dataset.bheOriginalSubmit=submit?.textContent||'Save';
  const holder=document.createElement('section');
  holder.className='bhe-calendar';
  holder.dataset.bheCalendar='true';
  holder.innerHTML='<div class="bhe-calendar-top"><label><strong>📅 Entry date</strong><input data-bhe-day name="history_date" type="date" max="'+today()+'" value="'+today()+'" aria-label="Select old entry date"></label><button type="button" data-bhe-today>Today</button></div>'+
   '<strong class="bhe-muted" data-bhe-badge hidden>HISTORICAL RECORD · Completed stay / backdated entry</strong><p class="bhe-hint" data-bhe-hint>Aaj ki entry normal live flow se save hogi.</p>'+
   '<div class="bhe-extra" data-bhe-extra hidden>'+(kind==='room'?
     '<p class="bhe-muted"><strong>Old register mode:</strong> guest details aur old room bill save honge. Live room change, payment collection, aur photo ID upload nahi hoga. ID photos yahan select karne par bhi save nahi hongi.</p><div class="bhe-fields"><label>Old register room number<input name="history_room_number" maxlength="60" placeholder="e.g. 101"></label><label>Old room bill (₹)<input name="history_room_amount" type="number" min="0" step=".01" value="0"></label><label>Amount already received (₹)<input name="history_room_received" type="number" min="0" step=".01" value="0"></label><label>Actual payment received date<input name="history_room_received_date" type="date" min="2000-01-01" max="'+today()+'"></label><label>Payment method<select name="history_room_method"><option value="">Not recorded</option><option>Cash</option><option>UPI</option><option>Card</option><option>Bank Transfer</option><option>Other</option></select></label></div>':
     '<p class="bhe-muted"><strong>Old bill date is the Entry date selected above.</strong> Items aur received amount isi POS form mein bharein. Sirf Payment date badalne se bill ki date nahi badalti. Old bill register mein save hoga; naya payment request nahi jayega.</p><p class="bhe-muted">If money was already received, select its actual original receipt date and method below. Enter 0 in Received amount only if nothing was received. These are reference records, not new collections.</p><div class="bhe-fields"><label>Original POS receipt date<input name="history_pos_received_date" type="date" min="2000-01-01" max="'+today()+'" disabled></label><label>Original POS payment method<select name="history_pos_method" disabled><option value="">Choose method</option><option>Cash</option><option>UPI</option><option>Card</option><option>Bank Transfer</option><option>Other</option></select></label></div>')+
   '<div class="bhe-actions"><strong>Saved old records</strong><button type="button" data-bhe-month aria-pressed="false">View whole month</button></div>'+
   '<div data-bhe-list aria-live="polite"></div></div>'+
   '<p class="bhe-status" data-bhe-status role="status" aria-live="polite"></p>';
  form.prepend(holder);
  if(kind==='room'){const amount=getField(form,'history_room_received'),receivedDate=getField(form,'history_room_received_date'),method=getField(form,'history_room_method');const syncReceipt=()=>{const has=Number(amount.value)>0;receivedDate.disabled=!has;receivedDate.required=has;method.disabled=!has;method.required=has;receivedDate.max=today();if(!has){receivedDate.value='';method.value='';}};amount.addEventListener('input',syncReceipt);form.addEventListener('reset',()=>setTimeout(syncReceipt,0));syncReceipt();}
  const date=holder.querySelector('[data-bhe-day]');
  date.addEventListener('change',()=>{holder.querySelector('[data-bhe-month]').setAttribute('aria-pressed','false');renderState(form,kind,true)});
  holder.querySelector('[data-bhe-today]').addEventListener('click',()=>{date.value=today();renderState(form,kind,true)});
  holder.querySelector('[data-bhe-month]').addEventListener('click',e=>{const isOn=e.currentTarget.getAttribute('aria-pressed')==='true';e.currentTarget.setAttribute('aria-pressed',String(!isOn));void loadRows(form,kind)});
  form.addEventListener('reset',()=>{delete form.dataset.bheSavedSignature;const resetValue=date.defaultValue;setTimeout(()=>{if(!form.isConnected)return;if(!date.value||date.value===resetValue)date.value=today();renderState(form,kind,false)},0)});
  renderState(form,kind);
 }
 function scan(){
  // Live check-in is never an old-register entry. Past stays use the separate form.
  const pos=document.querySelector('#orderForm');
  if(pos)decorate(pos,'pos');
 }
 function schedule(){if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;scan()})}
 async function loadRows(form,kind){
  const token={};historyRequests.set(form,token);
  const list=form?.querySelector?.('[data-bhe-list]');
  if(!list)return;
  if(!isHistorical(form)){list.textContent='';return;}
  const id=scope(kind),user=ctx?.getUser?.()?.id;
  if(!ctx?.sb||!id||!user){
   // Never leave a previous owner's / property's historical rows visible after access is lost.
   list.textContent='';
   status(form,'Owner login or property selection missing. Sign in again to view saved records.',true);
   return;
  }
  const date=currentDate(form);
  const monthSelected=()=>form.querySelector('[data-bhe-month]')?.getAttribute('aria-pressed')==='true';
  const month=monthSelected(),session=ctx;
  const current=()=>historyRequests.get(form)===token&&ctx===session&&ctx.getUser?.()?.id===user&&form.isConnected&&currentDate(form)===date&&scope(kind)===id&&isHistorical(form)&&monthSelected()===month;
  const first=date.slice(0,7)+'-01',last=plusDay(new Date(Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7)),0,12)).toISOString().slice(0,10));
  const key=kind==='room'?'property_id':'restaurant_id';
  list.textContent='Reading saved records…';
  const q=ctx.sb.from('bite_owner_historical_entries')
   .select('id,record_date,customer_name,room_number,amount,received_amount,received_date,guest_count,visit_type,recorded_at')
   .eq('entry_kind',kind).eq(key,id).gte('record_date',month?first:date).lt('record_date',month?last:plusDay(date))
   .order('record_date',{ascending:false}).order('recorded_at',{ascending:false}).order('id',{ascending:false}).limit(historyLimit+1);
  try{
   const {data,error}=await q;
   if(!current())return;
   if(error)throw error;
   const summary=historyListSummary(data);
   if(!summary.complete){list.innerHTML=line('More than '+historyLimit+' records for this period. Use a shorter period or the full POS / Guest Register report. No partial total shown.');return;}
   const rows=summary.rows,total=summary.total;
   list.innerHTML='<p class="bhe-totals">'+(month?'Month':'Date')+': '+rows.length+' record(s) · '+currency(total)+' billed</p>'+
    (rows.length?rows.map(x=>'<div class="bhe-record"><span><strong>'+safe(x.customer_name)+'</strong><small>'+safe(x.record_date)+' · '+safe(kind==='room'?'Room '+x.room_number:x.visit_type==='takeaway'?'Takeaway':(x.guest_count||'?')+' dine-in guests')+'</small></span><span><strong>'+currency(x.amount)+'</strong><small>Received '+currency(x.received_amount)+(Number(x.received_amount)>0?' · '+safe(x.received_date||'Receipt date not recorded'):'')+'</small></span></div>').join(''):
      line('Is date ka koi purana record abhi save nahi hai.'));
  }catch(error){if(current())list.innerHTML=line('Purane records load nahi hue: '+(error.message||'Network error'));}
 }
 function number(value,label){
  const n=Number(value);
  if(!Number.isFinite(n)||n<0||n>100000000||Math.abs(n*100-Math.round(n*100))>0.00001)throw new Error(label+' sahi rakhein (maximum two decimal places).');
  return Math.round(n*100)/100;
 }
 async function save(form,kind){
  const id=scope(kind),date=currentDate(form),user=ctx?.getUser?.()?.id;
  if(!ctx?.sb||!id||!user)throw new Error('Owner login ya property selection missing.');
  if(!validDate(date)||date<'2000-01-01'||date>=today())throw new Error('Purani date 01 Jan 2000 se aaj ke pehle tak chunein. Aaj ki entry normal mode mein banegi.');
  const name=String(getField(form,kind==='room'?'full_name':'customer_name')?.value||'').trim()|| (kind==='pos'?'Walk-in guest':'');
  const phone=String(getField(form,kind==='room'?'phone':'customer_phone')?.value||'').trim();
  if(!name||name.length>120||phone.length>24)throw new Error('Guest name / phone check karein.');
  const values={request_id:null,entry_kind:kind,property_id:kind==='room'?id:null,restaurant_id:kind==='pos'?id:null,
   record_date:date,customer_name:name,customer_phone:phone,created_by:user};
  if(kind==='room'){
   if(!['owner','manager'].includes(root.BiteHospitality?.prop?.()?.role))throw Error('Old register access is unavailable.');
   const departure=getField(form,'departure')?.value;
   const arrivalTime=getField(form,'arrival_time')?.value||'',departureTime=getField(form,'departure_time')?.value||'';
   if(!validCompletedStay(date,departure,today(),arrivalTime,departureTime))throw new Error('Choose completed past stay dates. For same-day stays, enter actual arrival and later departure times.');
   if(date===departure){const session=ctx;let ready;try{const result=await session.sb.rpc('bite_historical_same_day_ready',{p_property:id});if(result.error)throw result.error;ready=result.data;}catch{throw Error('Same-day historical save is not available on this server yet. Keep the original dates unchanged.');}if(ctx!==session||ctx.getUser?.()?.id!==user||scope(kind)!==id||currentDate(form)!==date||getField(form,'departure')?.value!==departure||!form.isConnected)throw Error('The historical form or workspace changed. Reopen the original record.');if(ready?.version!==1||ready.property_id!==id||ready.same_day!==true)throw Error('Same-day historical save is not available on this server yet. Keep the original dates unchanged.');}
   const rId=getField(form,'room_id')?.value;
   const room=root.BiteHospitality?.getWorkspace?.()?.rooms?.find(r=>r.id===rId);
   const roomNumber=String(getField(form,'history_room_number')?.value||room?.number||'').trim();
   if(!roomNumber)throw new Error('Old register ka room number likhein.');
   if(roomNumber.length>60)throw new Error('Room number maximum 60 characters.');
   if(!String(getField(form,'history_room_amount')?.value??'').trim()||!String(getField(form,'history_room_received')?.value??'').trim())throw Error('Enter the original bill and received amounts; use 0 only when actually zero.');
   const amount=number(getField(form,'history_room_amount')?.value,'Room bill'),
    received=number(getField(form,'history_room_received')?.value,'Received amount');
   if(received>amount)throw new Error('Received amount bill se zyada nahi ho sakta.');
   values.departure_date=departure;values.room_number=roomNumber;values.amount=amount;values.received_amount=received;
   values.guest_count=Number(getField(form,'adults')?.value||1)+Number(getField(form,'children')?.value||0);
   if(!Number.isInteger(values.guest_count)||values.guest_count<1||values.guest_count>200)throw new Error('Guest count check karein.');
   Object.assign(values,historicalReceipt(received,getField(form,'history_room_received_date')?.value,getField(form,'history_room_method')?.value,today()));
   values.guest_details=Object.fromEntries(['original_serial','country','address','email','id_type','id_last4','arrived_from','next_destination','transport','vehicle_number','booking_reference','booking_source','compliance_note','male','female','children','arrival_time','departure_time'].map(key=>[key,String(getField(form,key)?.value||'').slice(0,500)]));
   values.notes=String(getField(form,'compliance_note')?.value||'').slice(0,500);
   // Identity files from the live form are never silently copied into historical storage.
   values.items=[];
  }else{
   if(root.BiteHospitality?.roomPOSSelected?.())throw new Error('Old POS bill ko live room khata mein transfer nahi kar sakte. Room charge ko hata kar save karein.');
   if(getField(form,'channel')?.value&&!String(getField(form,'channel').value).startsWith('POS - '))throw new Error('Old date is only for restaurant POS billing.');
   if(root.document.getElementById('posReplaceOrderId')?.value)throw new Error('An existing live bill cannot be replaced as a historical record.');
   const rows=[...form.querySelectorAll('#orderItemRows .order-item-row')];
   const items=rows.map(row=>({name:String(row.querySelector('.item-name')?.value||'').trim(),
    quantity:Number(row.querySelector('.item-quantity')?.value),unit_price:Number(row.querySelector('.item-price')?.value)}));
   if(!items.length||items.length>150||items.some(x=>!x.name||x.name.length>120||!Number.isFinite(x.quantity)||x.quantity<=0||!Number.isFinite(x.unit_price)||x.unit_price<0))throw new Error('Old POS bill ke items aur rates check karein.');
   const amount=number(items.reduce((n,x)=>n+Math.round(x.quantity*x.unit_price*100)/100,0),'Bill total');
   const writtenPaid=String(getField(form,'paid_amount')?.value??'').trim();
   if(!writtenPaid)throw Error('Enter the original received amount; use 0 only when actually zero.');
   const paid=number(writtenPaid,'Received amount');
   if(paid>amount)throw new Error('Received amount bill total se zyada nahi ho sakta.');
   const visit=root.BitePOSVisits?.selected?.()||{visitType:'dine_in',guestCount:1};
   if(!['dine_in','takeaway'].includes(visit.visitType))throw new Error('Dine-in ya takeaway select karein.');
   values.visit_type=visit.visitType;values.guest_count=visit.visitType==='dine_in'?Number(visit.guestCount)||1:null;
   values.amount=amount;values.received_amount=paid;
   // Never inherit the live POS defaults (today/Cash) for an old receipt.
   Object.assign(values,historicalReceipt(paid,getField(form,'history_pos_received_date')?.value,getField(form,'history_pos_method')?.value,today()));
   values.items=items;
   values.notes='Historical POS record only; no live receipt or settlement';
  }
  const pendingKey='bite_historical_request:'+kind+':'+user+':'+id,signature=JSON.stringify(values);
  if(form.dataset.bheSavedSignature===signature)throw new Error('Yeh old record already save ho chuka hai. Next record ke liye details badlein.');
  let pending=null;try{pending=JSON.parse(localStorage.getItem(pendingKey)||'null')}catch{}
  if(pending&&pending.signature!==signature)throw new Error('Pichhli old entry ka response pending hai. Pehle wahi details dobara Save karke verify karein.');
  if(!pending){pending={request_id:root.crypto.randomUUID(),signature};localStorage.setItem(pendingKey,JSON.stringify(pending))}
  values.request_id=pending.request_id;
  let {data,error}=await ctx.sb.from('bite_owner_historical_entries').insert(values).select('id').single();
  if(error){
   // A response lost after commit must never produce a second historical entry.
   const check=await ctx.sb.from('bite_owner_historical_entries').select('id').eq('request_id',pending.request_id).maybeSingle();
   if(check.data?.id){data=check.data;error=null;}
  }
  if(error){if(error.code==='P0001'&&String(error.message).includes('H15_ROOM_OVERLAP:')){localStorage.removeItem(pendingKey);throw Error('Room number and dates overlap an existing old record. Review saved history before correcting and trying again.');}throw error;}
  if(!data?.id)throw new Error('Record confirmation unavailable. Retry unchanged details.');
  localStorage.removeItem(pendingKey);
  form.dataset.bheSavedSignature=signature;
  // The historical bill is confirmed: do not leave it as an unsubmitted live POS draft.
  if(kind==='pos')try{await root.BitePOS?.finishOrder?.()}catch(e){console.warn('Historical POS saved; draft cleanup needs retry',e)}
  await loadRows(form,kind);
  return data.id;
 }
 function mountPastRoom(target){
  if(!target||!['owner','manager'].includes(root.BiteHospitality?.prop?.()?.role)||!scope('room')||!ctx?.getUser?.()?.id)return;
  const key=scope('room'),user=ctx.getUser().id;
  if(target.querySelector('#bhPastStayForm'))return;
  target.innerHTML='<form id="bhPastStayForm" class="bh-panel bh-form bhe-past-form"><h2>Add past record</h2><p class="bh-note">Completed stays only. For same-day stays, enter both original times from the register; do not estimate them. Live rooms and accounts stay unchanged.</p>'+
   '<div class="bh-form-grid"><label class="bh-field"><span>Original register number</span><input name="original_serial" maxlength="60"></label>'+
   '<label class="bh-field"><span>Guest name *</span><input name="full_name" maxlength="120" required autocomplete="off"></label>'+
   '<label class="bh-field"><span>Mobile (if recorded)</span><input name="phone" maxlength="24" type="tel"></label>'+
   '<label class="bh-field"><span>Original room number *</span><input name="history_room_number" maxlength="60" required></label>'+
   '<label class="bh-field"><span>Original arrival date *</span><input name="history_date" type="date" min="2000-01-01" max="'+safe(today())+'" required></label>'+
   '<label class="bh-field"><span>Actual departure date *</span><input name="departure" type="date" min="2000-01-01" max="'+safe(today())+'" required></label>'+
   '<label class="bh-field"><span>Original arrival time (required for same day)</span><input name="arrival_time" type="time"></label>'+
   '<label class="bh-field"><span>Actual departure time (required for same day)</span><input name="departure_time" type="time"></label>'+
   '<label class="bh-field"><span>Total guests *</span><input name="adults" type="number" min="1" max="200" step="1" required></label>'+
   '<label class="bh-field"><span>Original total bill (₹) *</span><input name="history_room_amount" type="number" min="0" step=".01" required></label>'+
   '<label class="bh-field"><span>Already received (₹) *</span><input name="history_room_received" type="number" min="0" step=".01" required></label>'+
   '<label class="bh-field"><span>Actual receipt date</span><input name="history_room_received_date" type="date" min="2000-01-01" max="'+safe(today())+'" disabled></label>'+
   '<label class="bh-field"><span>Original payment method</span><select name="history_room_method" disabled><option value="">Choose method</option><option>Cash</option><option>UPI</option><option>Card</option><option>Bank Transfer</option><option>Other</option></select></label></div>'+
   '<details><summary>Other details from paper register</summary><div class="bh-form-grid"><label class="bh-field"><span>Address</span><input name="address" maxlength="500"></label><label class="bh-field"><span>Arriving from</span><input name="arrived_from" maxlength="120"></label><label class="bh-field"><span>Next destination</span><input name="next_destination" maxlength="120"></label><label class="bh-field"><span>Vehicle number</span><input name="vehicle_number" maxlength="30"></label><label class="bh-field"><span>Notes</span><input name="compliance_note" maxlength="500"></label></div></details>'+
   '<p data-bhe-status class="bhe-status" role="status" aria-live="polite"></p><div class="bh-actions"><button type="submit" class="btn">Save past record</button><button type="button" class="btn secondary" data-bhe-next hidden>Add another record</button></div></form>';
  const form=target.querySelector('form'),submit=form.querySelector('[type=submit]'),next=form.querySelector('[data-bhe-next]'),amount=getField(form,'history_room_received');
  let busy=false,confirmed=false;
  const current=()=>form.isConnected&&scope('room')===key&&ctx?.getUser?.()?.id===user&&['owner','manager'].includes(root.BiteHospitality?.prop?.()?.role);
  const receipt=()=>{const required=Number(amount.value)>0;for(const name of ['history_room_received_date','history_room_method']){const input=getField(form,name);input.required=required;input.disabled=!required;if(!required)input.value='';}};
  amount.addEventListener('input',receipt);
  next.addEventListener('click',()=>{if(busy||!confirmed||!current())return;form.reset();delete form.dataset.bheSavedSignature;confirmed=false;for(const el of form.querySelectorAll('input,select'))el.disabled=false;receipt();next.hidden=true;submit.disabled=false;status(form,'');getField(form,'full_name').focus();});
  form.addEventListener('submit',async e=>{e.preventDefault();e.stopImmediatePropagation();if(busy||confirmed||!current())return;
   busy=true;submit.disabled=true;status(form,'Saving old record…');
   try{await save(form,'room');if(!current())return;confirmed=true;for(const el of form.querySelectorAll('input,select'))el.disabled=true;next.hidden=false;status(form,'Past record saved.');target.dispatchEvent(new Event('bite-past-saved',{bubbles:true}));}
   catch(error){if(current())status(form,'Save failed: '+(error.message||String(error)),true);}
   finally{busy=false;if(current())submit.disabled=confirmed;}
  });
 }
 function onSubmit(e){
  const form=e.target;
  const kind=form?.id==='bhCheckinForm'?'room':form?.id==='orderForm'?'pos':null;
  if(!kind)return;
  // A past PAYMENT date is not the record/bill date. Prevent silent creation
  // of today's POS order when staff intended to import an old POS bill.
  if(kind==='pos'&&!isHistorical(form)){
   const paymentDate=getField(form,'payment_date')?.value||'';
   if(validDate(paymentDate)&&paymentDate<today()){
    e.preventDefault();e.stopImmediatePropagation();
    const dateField=getField(form,'history_date');
    if(dateField){
     dateField.value=paymentDate;
     dateField.dispatchEvent(new Event('change',{bubbles:true}));
     status(form,'Bill date was Today but payment date was '+paymentDate+'. Old register mode selected. Review the date and press Save old POS record to confirm; no live sale was created.',true);
     dateField.scrollIntoView?.({behavior:'smooth',block:'center'});
     dateField.focus?.({preventScroll:true});
    }else root.alert?.('Purane bill ke liye Entry date chunein; payment date alag hai.');
    return;
   }
  }
  if(!isHistorical(form))return;
  e.preventDefault();e.stopImmediatePropagation();
  const btn=form.querySelector('button[type=submit]');
  if(btn?.disabled)return;
  if(btn)btn.disabled=true;
  status(form,'Saving old record online…');
  const recordDate=currentDate(form);
  void save(form,kind).then(()=>{
   status(form,'✓ Old '+(kind==='room'?'room':'POS')+' record saved online for '+recordDate+'. Live status/payment unchanged.');
   if(kind==='pos'){
    root.closeModal?.('orderModal');
    void root.BitePOSReports?.refresh?.(true);
    root.alert?.('✓ '+recordDate+' ka purana POS bill online register mein save ho gaya. Reports > Calendar mein dekh sakte hain.');
   }
  }).catch(error=>status(form,'Save failed: '+(error.message||String(error)),true))
    .finally(()=>{if(btn)btn.disabled=false;});
 }
 function init(options){
  ctx=options;
  if(!ctx?.sb||observer)return;
  document.addEventListener('submit',onSubmit,true);
  document.addEventListener('change',e=>{if(e.target?.id==='orderChannel')schedule()},true);
  observer=new MutationObserver(schedule);
  observer.observe(document.body,{childList:true,subtree:true});
  scan();
 }
 root.BiteOwnerHistory={init,scan,isHistorical,validDate,validCompletedStay,historicalReceipt,plusDay,historyListSummary,loadRows,mountPastRoom};
})(window);
