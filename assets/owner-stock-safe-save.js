/* Manual stock adjustments: existing immutable ledger, same-tab retry recovery.
 * No new stock source, SQL migration, payment or purchase posting. */
(function(root){
 'use strict';
 const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
 const day=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;
 const scale=(v,n)=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v*n-Math.round(v*n))<0.00001;
 const types=['opening','adjustment_in','adjustment_out','wastage'];
 const columns='id,restaurant_id,inventory_item_id,movement_type,quantity,movement_date,unit_cost,expiry_date,reference,notes,created_by';
 const knownReject=new Set(['23503','23514','42501','22P02','22003','P0001']);
 function normalize(p){
  if(!uuid(p?.restaurant_id)||!uuid(p.inventory_item_id)||!uuid(p.created_by)||!types.includes(p.movement_type)||
     !scale(p.quantity,1000)||p.quantity<=0||p.quantity>10000000||!day(p.movement_date)||
     p.unit_cost!==null&&(!scale(p.unit_cost,100)||p.unit_cost<0||p.unit_cost>100000000)||
     p.expiry_date!==null&&!day(p.expiry_date)||
     [p.reference,p.notes].some(x=>x!==null&&typeof x!=='string'))
   throw Error('Invalid stock movement. Review the original fields.');
  return {restaurant_id:p.restaurant_id,inventory_item_id:p.inventory_item_id,movement_type:p.movement_type,
   quantity:p.quantity,movement_date:p.movement_date,unit_cost:p.unit_cost,expiry_date:p.expiry_date,
   reference:p.reference,notes:p.notes,created_by:p.created_by};
 }
 function match(row,p){
  return !!row&&row.id===p.id&&['restaurant_id','inventory_item_id','movement_type','movement_date','expiry_date','reference','notes','created_by']
   .every(k=>(row[k]??null)===(p[k]??null))&&row.quantity!==null&&row.quantity!==undefined&&Number(row.quantity)===p.quantity&&
   (p.unit_cost===null?row.unit_cost===null:row.unit_cost!==null&&row.unit_cost!==undefined&&Number(row.unit_cost)===p.unit_cost);
 }
 function create({storage,getStorage=()=>storage,crypto:crypt}={}){
  let busy=false;
  const fail=message=>({ok:false,message});
  const unresolved='Stock movement is not confirmed. Keep the original fields and retry; do not create another movement.';
  function key(p){return 'bite_stock_pending_v1:'+p.created_by+':'+p.restaurant_id}
  function read(k){
   const raw=getStorage().getItem(k);if(raw===null)return null;
   const v=JSON.parse(raw);
   if(!uuid(v?.id)||!/^([0-9a-f]{64})$/.test(v?.digest||''))throw Error('Invalid saved stock request');
   return v;
  }
  function clear(k,marker){
   try{const v=read(k);if(!v||v.id!==marker.id||v.digest!==marker.digest)return false;getStorage().removeItem(k);return read(k)===null}catch{return false}
  }
  async function save({client,payload,stillCurrent,allowNew,reviewMessage}={}){
   if(busy)return fail('Stock save already in progress.');
   if(!client?.from||stillCurrent?.()!==true)return fail('Restaurant or role changed. No movement submitted.');
   let p;try{p=normalize(payload)}catch(e){return fail(e.message)}
   busy=true;
   try{
    let k,marker,digest;
    try{
     k=key(p);
     const bytes=await crypt.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(p)));
     digest=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
     marker=read(k);
    }catch{return fail('Safe retry storage unavailable. No stock movement submitted.')}
    if(stillCurrent()!==true)return fail('Restaurant or role changed. No movement submitted.');
    const retry=!!marker;
    if(marker&&marker.digest!==digest)return fail(unresolved);
    if(!marker){
     if(allowNew!==true)return fail(reviewMessage||'Review stock movement before saving.');
     try{
      marker={id:crypt.randomUUID(),digest};
      if(!uuid(marker.id))throw Error('Invalid ID');
      getStorage().setItem(k,JSON.stringify(marker));
      const check=read(k);if(check?.id!==marker.id||check.digest!==digest)throw Error('Request not persisted');
     }catch{return fail('Safe retry storage unavailable. No stock movement submitted.')}
    }
    const record={...p,id:marker.id};
    const verified=()=>({ok:true,message:clear(k,marker)?'Stock movement saved once.':'Stock movement recorded; retry marker could not be cleared. Review history before another movement.'});
    const lookup=async()=>{
     const r=await client.from('restaurant_stock_movements').select(columns).eq('id',record.id)
      .eq('restaurant_id',p.restaurant_id).eq('created_by',p.created_by).maybeSingle();
     if(stillCurrent()!==true||!r||r.error)throw Error('Cannot verify stock movement');
     return r.data;
    };
    if(retry){
     let previous;try{previous=await lookup()}catch{return fail(unresolved)}
     if(previous)return match(previous,record)?verified():fail('Original stock request does not match. Review history; no new movement submitted.');
     if(allowNew!==true)return fail(reviewMessage||unresolved);
    }
    if(stillCurrent()!==true)return fail(unresolved);
    let result;
    try{result=await client.from('restaurant_stock_movements').insert(record)}catch{}
    if(stillCurrent()!==true)return fail(unresolved);
    if(result?.error===null)return verified();
    let existing;try{existing=await lookup()}catch{return fail(unresolved)}
    if(existing)return match(existing,record)?verified():fail('Original stock request does not match. Review history; no new movement submitted.');
    if(!retry&&knownReject.has(result?.error?.code)&&clear(k,marker))return fail('Stock movement rejected. Review stock and the entered values.');
    return fail(unresolved);
   }finally{busy=false}
  }
  return {save,isBusy:()=>busy};
 }
 if(typeof module==='object'&&module.exports)module.exports={create,normalize,match};
 else root.BiteOwnerStockSafeSave=create({getStorage:()=>root.sessionStorage,crypto:root.crypto});
})(typeof window!=='undefined'?window:globalThis);
