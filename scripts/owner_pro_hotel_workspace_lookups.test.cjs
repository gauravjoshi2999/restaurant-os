'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./owner_pro_hotel.test.cjs');
const fixture=require('./fixtures/owner_pro_hotel_data.json');
const plain=x=>JSON.parse(JSON.stringify(x));
const cents=n=>Math.round(Number(n)*100);
const amount=x=>x.reduce((n,v)=>n+v.amountPaise,0);
function verify(db,hotel){
 assert.equal(hotel.stays.length,db.stays.length);
 assert.equal(hotel.guests.length,db.guests.length);
 for(const raw of db.stays){
  const s=hotel.stays.find(x=>x.id===raw.id);
  assert.ok(s);
  const f=db.folios.find(x=>x.stay_id===raw.id);
  assert.equal(s.folioId,f?.id);
  const entries=db.entries.filter(x=>x.folio_id===f?.id);
  for(const x of entries.filter(x=>['charge','discount'].includes(x.kind))){
   const rows=s.charges.filter(z=>z.id===x.id);
   const gross=cents(x.amount)+cents(x.tax_amount);
   assert.equal(amount(rows),(x.kind==='discount'?-1:1)*gross);
   const allocations=db.payer_allocations.filter(z=>z.folio_id===f.id&&z.entry_id===x.id);
   for(const a of allocations)assert.ok(rows.some(z=>z.payerId===a.payer_id&&z.amountPaise===(x.kind==='discount'?-1:1)*cents(a.amount)));
  }
  for(const x of entries.filter(x=>['payment','advance','deposit_apply'].includes(x.kind))){
   const rows=s.payments.filter(z=>z.id===x.id);
   assert.equal(amount(rows),cents(x.amount));
   assert.equal(rows.reduce((n,z)=>n+z.refundedPaise,0),db.refund_links.filter(z=>z.receipt_id===x.id).reduce((n,z)=>n+cents(z.amount),0));
   const allocations=db.payer_allocations.filter(z=>z.folio_id===f.id&&z.entry_id===x.id).sort((a,b)=>String(a.id).localeCompare(String(b.id)));
   assert.deepEqual(plain(rows.slice(0,allocations.length).map(z=>z.payerId)),allocations.map(z=>z.payer_id));
  }
  assert.deepEqual(plain(s.activity.map(z=>z.title)),db.owner_events.filter(x=>x.entity_id===raw.id||x.entity_id===f?.id).map(x=>x.kind.replaceAll('_',' ')));
 }
}
test('Hotel response-local lookups preserve canonical guest, folio, allocations, refunds and group ordering',async()=>{
 const db=structuredClone(fixture);
 const groupId='synthetic-group';
 db.groups=[{id:groupId,payer_guest_id:db.guests[0].id}];
 db.stays[0].group_id=groupId;db.stays[2].group_id=groupId;
 const first=db.stays[0],later=db.stays[1];
 first.created_at='2026-11-01T00:00:00Z';
 first.registration={...first.registration,id_front:'synthetic-front',id_back:'synthetic-back'};
 later.created_at='2026-12-01T00:00:00Z';
 later.registration={...later.registration,id_front:'incomplete-front',id_back:null};
 for(const s of db.stays.slice(2))if(s.registration){s.registration.id_front=null;s.registration.id_back=null;}
 const h=harness(db);await h.module.load(h.A.scope());
 const hotel=h.A.s.hotel;verify(db,hotel);
 assert.equal(hotel.guests[0].frontId,'synthetic-front');
 assert.equal(hotel.guests[0].backId,'synthetic-back');
 assert.equal(hotel.guests[0].registration.id_front,'incomplete-front');
 const group=hotel.groups.find(x=>x.id===groupId);
 assert.deepEqual(plain(group.stayIds),db.stays.filter(x=>x.group_id===groupId).map(x=>x.id));
 assert.equal(group.arrival,db.stays.filter(x=>x.group_id===groupId).map(x=>x.arrival).sort()[0]);
 assert.equal(group.departure,db.stays.filter(x=>x.group_id===groupId).map(x=>x.departure).sort().at(-1));
});
test('Hotel lookup buckets are rebuilt after reload and removed on scope clear',async()=>{
 const db=structuredClone(fixture),h=harness(db);
 await h.module.load(h.A.scope());verify(db,h.A.s.hotel);
 // Simulate a new authorized response with no old rows; never retain old guest/finance objects.
 for(const key of ['guests','stays','folios','entries','groups','payers','payer_allocations','refund_links','owner_events','tasks'])db[key]=[];
 await h.module.load(h.A.scope());
 for(const key of ['guests','stays','groups','invoices','service'])assert.equal(h.A.s.hotel[key].length,0);
 h.module.clear();assert.equal(h.A.s.hotel.rooms.length,0);
 assert.equal(h.A.hotelRooms().length,0);
});


test('hotel read deadline releases stalled navigation, ignores late rows and permits a fresh retry',async()=>{
 const db=structuredClone(fixture),h=harness(db);let late,timer,cleared=0;
 const original=h.A.rpc;h.A.rpc=()=>new Promise(resolve=>{late=resolve;});
 h.context.setTimeout=fn=>{timer=fn;return 7;};h.context.clearTimeout=()=>{cleared++;};
 const pending=h.module.load(h.A.scope());const rejected=assert.rejects(pending,{code:'BITE_READ_TIMEOUT'});timer();await rejected;
 late(db);await Promise.resolve();assert.equal(h.A.s.hotel.rooms.length,0);assert.equal(cleared,1);
 h.A.rpc=original;await h.module.load(h.A.scope());assert.equal(h.A.s.hotel.rooms.length,db.rooms.filter(r=>r.active!==false).length);
});
