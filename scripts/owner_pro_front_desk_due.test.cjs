'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./owner_pro_hotel.test.cjs');
const fixture=require('./fixtures/owner_pro_hotel_data.json');
const base='2026-11-30T10:59:00+05:30';
async function setup(){
 const db=structuredClone(fixture);db.server_time=base;
 const [departure,closed,arrival,old,dayUse]=db.stays;
 Object.assign(departure,{status:'in_house',departure:'2026-11-30',expected_checkout_at:'2026-11-30T11:00:00+05:30'});
 Object.assign(closed,{status:'checked_out',departure:'2026-11-30',expected_checkout_at:'2026-11-30T09:00:00+05:30'});
 Object.assign(arrival,{status:'reserved',arrival:'2026-11-30',departure:'2026-12-01',scheduled_arrival_at:'2026-11-30T12:00:00+05:30'});
 Object.assign(old,{status:'reserved',arrival:'2026-11-27',departure:'2026-11-28',scheduled_arrival_at:'2026-11-27T12:00:00+05:30'});
 Object.assign(dayUse,{status:'in_house',departure:'2026-11-30',expected_checkout_at:'2026-11-30T18:00:00+05:30'});
 const h=harness(db);h.A.s.uiLanguage='en';
 let clock=Date.parse('2026-12-05T20:00:00Z');
 h.context.Date=class extends Date{constructor(...v){super(...(v.length?v:[clock]));}static now(){return clock;}};
 const advance=minutes=>{clock+=minutes*60000;};
 await h.module.load(h.A.scope());
 return {...h,db,departure,closed,arrival,old,dayUse,advance};
}
const notice=(h,s)=>h.module.notices().find(n=>n.params.id===s.id);
test('front desk uses exact configured checkout time and stable overdue escalation without writes',async()=>{
 const h=await setup(),before=notice(h,h.departure);
 assert.equal(before.title,'Checkout today');
 assert.equal(notice(h,h.dayUse).title,'Checkout today');
 h.advance(1);
 const late=notice(h,h.departure);
 assert.equal(late.title,'Checkout overdue');assert.notEqual(late.id,before.id);
 assert.equal(notice(h,h.departure).id,late.id);
 assert.equal(notice(h,h.dayUse).title,'Checkout today');
 const html=h.A.routes.hotel.render();
 assert.match(html,/Checkout overdue/);assert.match(html,/Extend stay/);
 assert.equal(h.A.s.hotel.stays.find(s=>s.id===h.departure.id).status,'inhouse');
 assert.equal(h.calls.filter(x=>x.name!=='bite_owner_pro_hotel_workspace').length,0);
 assert.equal(notice(h,h.closed),undefined);
});
test('old unresolved arrivals remain visible even outside default date range; same-day late arrival is distinct',async()=>{
 const h=await setup();
 assert.equal(notice(h,h.old).title,'Arrival overdue');
 assert.equal(notice(h,h.arrival).title,'Arrival today');
 const html=h.A.routes.hotel.render();
 assert.match(html,/Pending arrivals/);assert.match(html,new RegExp(h.old.id));
 const bookings=h.A.routes.reservations.render();
 assert.match(bookings,/Pending arrivals outside selected dates/);assert.match(bookings,new RegExp(h.old.id));
 h.advance(61);
 assert.equal(notice(h,h.arrival).title,'Arrival overdue');
 assert.equal(h.A.s.hotel.stays.find(s=>s.id===h.arrival.id).status,'reserved');
 assert.equal(h.calls.filter(x=>x.name!=='bite_owner_pro_hotel_workspace').length,0);
});
test('resolved stays and revoked finance never expose checkout actions or stale notifications',async()=>{
 const h=await setup();h.advance(61);
 h.state.role='receptionist';h.state.perms=['guest_entry','reservations','hotel_rooms','guest_register'];
 assert.equal(notice(h,h.departure).route,'hotel-stay');
 const html=h.A.routes.hotel.render();
 assert.doesNotMatch(html,/data-act="h-checkout-start"|data-act="h-amend"|data-act="h-open-folio"/);
 h.module.clear();assert.equal(h.module.notices().length,0);
});
