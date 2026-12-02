const {test}=require('node:test');const assert=require('node:assert/strict');
require('../assets/owner-hospitality.js');
const receipt=globalThis.BiteHospitality.reservationReceipt;
const property={id:'p',name:'Sample Hotel',role:'owner'};
function fixture(){const scope={property_id:'p'};return {groups:[{...scope,id:'g',payer_guest_id:'guest'}],guests:[{...scope,id:'guest',full_name:'Sample Guest'}],rooms:[1,2,3].map(i=>({...scope,id:'r'+i,number:String(100+i)})),stays:[1,2,3].map(i=>({...scope,id:'s'+i,group_id:'g',guest_id:'guest',room_id:'r'+i,status:'reserved',arrival:'2026-12-10',departure:'2026-12-12',nightly_rate:i===3?'2000':'2500',room_tax_rate:0})),folios:[1,2,3].map(i=>({...scope,id:'f'+i,stay_id:'s'+i,status:'open',totals:{paid:i===1?1500:0,charges:0}})),entries:[{...scope,id:'e',folio_id:'f1',kind:'advance',status:'confirmed',amount:1500}]};}
test('group receipt totals all rooms and counts advance once',()=>{const w=fixture(),before=JSON.stringify(w),r=receipt(w,property,'s2');assert.equal(r.total,14000);assert.equal(r.advance,1500);assert.equal(r.balance,12500);assert.equal(r.rooms.length,3);assert.equal(JSON.stringify(w),before);});
test('pending payment is not received',()=>{const w=fixture();w.entries.push({property_id:'p',id:'pending',folio_id:'f2',kind:'advance',status:'pending',amount:500});const r=receipt(w,property,'s1');assert.equal(r.advance,1500);assert.equal(r.pending,500);});
test('reject unconfirmed-only, refund, missing folio, cross-property and unauthorized role',()=>{for(const change of [w=>{w.entries[0].status='pending';w.folios[0].totals.paid=0;},w=>{w.entries[0].kind='refund';},w=>{w.folios.pop();},w=>{w.entries[0].property_id='other';},w=>{w.stays[2].status='cancelled';}]){const w=fixture();change(w);assert.throws(()=>receipt(w,property,'s1'));}assert.throws(()=>receipt(fixture(),{...property,role:'receptionist'},'s1'));});

test('unpaid reservation allows reviewing advance capacity without issuing a receipt',()=>{const w=fixture();w.entries=[];for(const f of w.folios){f.totals.paid=0;f.totals.pending=0;}assert.throws(()=>receipt(w,property,'s1'));const r=receipt(w,property,'s1',true);assert.equal(r.advance,0);assert.equal(r.total,14000);assert.equal(r.rooms.find(x=>x.stayId==='s1').remaining,5000);w.folios[0].totals.pending=1500;assert.equal(receipt(w,property,'s1',true).rooms.find(x=>x.stayId==='s1').remaining,3500);delete w.folios[0].totals.pending;assert.equal(receipt(w,property,'s1',true).rooms.find(x=>x.stayId==='s1').remaining,null);});
test('package pricing is exact in paise and never silently rounds the total',()=>{const allocate=globalThis.BiteHospitality.packageRoomRates;const rooms=allocate('14000','2026-12-10','2026-12-12',['r1','r2','r3']);assert.deepEqual(rooms.map(x=>Math.round(x.nightly_rate*100)),[233334,233333,233333]);assert.equal(rooms.reduce((sum,x)=>sum+Math.round(x.nightly_rate*100)*2,0),1400000);for(const args of [['14000.01','2026-12-10','2026-12-12',['r1']],['100','2026-02-30','2026-03-03',['r1']],['100','2026-12-10','2026-12-12',['r1','r1']],['-100','2026-12-10','2026-12-12',['r1']]])assert.throws(()=>allocate(...args));});

test('inclusive package matches server total exactly at applicable tax',async()=>{
 const inclusive=globalThis.BiteHospitality.inclusivePackageQuote;
 for(const [rate,target] of [[0,'14000.00'],[5,'14000.00'],[18,'14000.01']]){
  let calls=0;
  const result=await inclusive(target,'2026-12-10','2026-12-12',['r1','r2','r3'],async rates=>{
   calls++;
   const total=rates.reduce((sum,r)=>{const base=Math.round(r.nightly_rate*100)*2;return sum+base+Math.round(base*rate/100);},0);
   return {total:(total/100).toFixed(2),hash:'synthetic-verified-quote'};
  });
  assert.equal(result.quote.total,target);assert(calls<=12);
  assert.equal(result.rates.length,3);
 }
});
test('inclusive package never commits a rounded or unverified quote',async()=>{
 const inclusive=globalThis.BiteHospitality.inclusivePackageQuote;
 await assert.rejects(()=>inclusive('0.01','2026-12-10','2026-12-12',['r1'],async()=>({total:0,hash:'q'})),/exact inclusive package/);
 await assert.rejects(()=>inclusive('14000','2026-12-10','2026-12-12',['r1'],async()=>({total:14000})),/Verified booking quote/);
 await assert.rejects(()=>inclusive('14000','2026-12-10','2026-12-09',['r1'],async()=>{throw Error('Must not quote invalid dates')}),/valid dates/);
});
