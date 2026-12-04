/* Owner A12 — safe existing HR payment save, using the original payment ledger.
 * No additional Cashbook, bank transfer or payroll record is created.
 * The database trigger enforces the approved due cap for every Salary/Bonus insert.
 */
(function(root){
 'use strict';
 const methods=['Cash','UPI','Card','Bank Transfer','Other'];
 const types=['Salary','Advance','Bonus','Deduction'];
 const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
 const cols='id,restaurant_id,employee_id,payment_date,period_month,payment_type,amount,payment_method,reference,notes,created_by';
 const definiteReject=new Set(['23503','23514','42501','22P02','22003','P0001']);
 const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&
  Number.isFinite(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;
 const monthOK=s=>s===null||typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])-01$/.test(s);
 function normalize(data){
  if(!uuid(data?.restaurant_id)||!uuid(data.employee_id)||!uuid(data.created_by)||
   !dateOK(data.payment_date)||!monthOK(data.period_month)||
   !types.includes(data.payment_type)||!methods.includes(data.payment_method))
   throw Error('Choose a valid employee, payment date, salary month, type and actual payment mode.');
  const n=(typeof data.amount==='number'||typeof data.amount==='string'&&data.amount.trim())?Number(data.amount):NaN;
  if(!Number.isFinite(n)||n<=0||n>99999999.99||Math.abs(n*100-Math.round(n*100))>1e-6)
   throw Error('Enter a positive payment with no more than two decimal places.');
  const reference=String(data.reference||'').trim();
  const notes=String(data.notes||'').trim();
  if(reference.length>100||notes.length>250)throw Error('Payment reference or note is too long.');
  return {restaurant_id:data.restaurant_id,employee_id:data.employee_id,
   payment_date:data.payment_date,period_month:data.period_month,
   payment_type:data.payment_type,amount:Math.round(n*100)/100,
   payment_method:data.payment_method,reference:reference||null,notes:notes||null,
   created_by:data.created_by};
 }
 function match(row,input){
  return !!row&&row.id===input.id&&
   ['restaurant_id','employee_id','payment_date','period_month','payment_type','payment_method','created_by']
    .every(k=>(row[k]??null)===(input[k]??null))&&
   row.amount!==null&&row.amount!==undefined&&Number(row.amount)===input.amount&&
   (row.reference??null)===(input.reference??null)&&
   (row.notes??null)===(input.notes??null);
 }
 function create({storage,getStorage=()=>storage,crypto:crypt}={}){
  let inFlight=false;
  const fail=message=>({ok:false,message});
  const uncertain='Payment status is uncertain. Keep the original payment details and retry; check the HR register before recording another payment.';
  function key(p){return 'bite_staff_payment_pending_v1:'+p.created_by+':'+p.restaurant_id}
  function read(k){
   const raw=getStorage().getItem(k);if(raw===null)return null;
   const v=JSON.parse(raw);
   if(!uuid(v?.id)||!/^([0-9a-f]{64})$/.test(v?.digest||''))throw Error('Invalid pending payment marker');
   return v;
  }
  function clear(k,v){
   try{const now=read(k);if(!now||now.id!==v.id||now.digest!==v.digest)return false;
    getStorage().removeItem(k);return read(k)===null}catch{return false}
  }
  async function save({client,data,stillCurrent}={}){
   if(inFlight)return {ok:false,busy:true,message:'Payment save is already in progress.'};
   if(!client?.from||stillCurrent?.()!==true)return fail('Owner session or restaurant changed. Payment was not submitted.');
   let p;try{p=normalize(data)}catch(e){return fail(e.message)}
   inFlight=true;
   try{
    let k,marker,digest;
    try{
     k=key(p);
     const bytes=await crypt.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(p)));
     digest=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
     marker=read(k);
    }catch{return fail('Safe payment retry storage unavailable. No payment submitted.')}
    if(stillCurrent()!==true)return fail('Owner session changed. No payment submitted.');
    const retry=!!marker;
    if(marker&&marker.digest!==digest)return fail(uncertain);
    if(!marker){
     try{
      marker={id:crypt.randomUUID(),digest};if(!uuid(marker.id))throw Error('Invalid request ID');
      getStorage().setItem(k,JSON.stringify(marker));
      const saved=read(k);if(saved?.id!==marker.id||saved.digest!==marker.digest)throw Error('Pending request not persisted');
     }catch{return fail('Safe payment retry storage unavailable. No payment submitted.')}
    }
    const record={...p,id:marker.id};
    const verified=(recovered=false)=>({ok:true,verified:true,message:clear(k,marker)?
     (recovered?'Earlier payment was already saved. No duplicate was created.':'Payment recorded once in the existing HR ledger.'):
     'Payment recorded; retry marker could not be cleared. Review the HR register before another payment.'});
    const lookup=async()=>{
     if(stillCurrent()!==true)throw Error('Payment scope changed');
     const response=await client.from('restaurant_employee_payments').select(cols).eq('id',record.id)
      .eq('restaurant_id',record.restaurant_id).eq('created_by',record.created_by).maybeSingle();
     if(stillCurrent()!==true||!response||response.error||response.data===undefined)throw Error('Payment status unverified');
     return response.data;
    };
    if(retry){
     let previous;try{previous=await lookup()}catch{return fail(uncertain)}
     if(previous)return match(previous,record)?verified(true):fail('Original payment does not match. Review HR register; no new payment submitted.');
    }
    if(stillCurrent()!==true)return fail(uncertain);
    let result;try{result=await client.from('restaurant_employee_payments').insert(record)}catch{}
    if(stillCurrent()!==true)return fail(uncertain);
    if(result?.error===null)return verified();
    let previous;try{previous=await lookup()}catch{return fail(uncertain)}
    if(previous)return match(previous,record)?verified(true):fail('Original payment does not match. Review HR register; no new payment submitted.');
    if(!retry&&definiteReject.has(result?.error?.code)&&clear(k,marker))return fail('Payment rejected. Check approved balance and the entered details.');
    return fail(uncertain);
   }finally{inFlight=false}
  }
  // Scope changes must not erase an unresolved request.
  return {normalize,match,save,reset(){},isBusy:()=>inFlight};
 }
 if(typeof module==='object'&&module.exports)module.exports={normalize,match,create};
 else root.BiteOwnerSafeStaffPayment=create({getStorage:()=>root.sessionStorage,crypto:root.crypto});
})(typeof window!=='undefined'?window:globalThis);
