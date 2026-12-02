const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./owner_pro_hotel.test.cjs');
require('../assets/owner-hospitality.js');
const helpers=globalThis.BiteHospitality;
const fixture=require('./fixtures/owner_pro_hotel_data.json');
test('professional group booking uses exact package allocation and canonical server review',async()=>{
 const h=harness(structuredClone(fixture));h.root.BiteHospitality=helpers;
 await h.module.load(h.A.scope());
 const rooms=h.A.s.hotel.rooms.filter(r=>r.condition!=='blocked').slice(0,3);
 assert.equal(rooms.length,3);
 await h.A.actions['h-group-booking-new']({});
 assert.match(h.A.dialog.body,/h-group-booking-save/);
 const request={name:'Synthetic QA Guest',phone:'9876543210',city:'Synthetic address',country:'India',arrival:'2026-12-10',departure:'2026-12-12',arrivalTime:'12:00',departureTime:'11:00',packageRent:'14000',rooms:rooms.map(r=>r.id),advance:'1500',method:'cash'};
 for(const r of rooms){request['adults_'+r.id]='1';request['children_'+r.id]='0';}
 let quoteSpec,book,incomplete=false;
 h.A.rpc=async(name,args)=>{if(name==='bite_owner_pro_hotel_quote'){quoteSpec=args.p_payload;return {total:14000,hash:'synthetic-quote'};}if(name==='bite_owner_pro_hotel_command'){book=args;return {confirmed:true,stays:args.p_payload.quote.rooms.slice(0,incomplete?1:undefined).map((r,i)=>({id:'reservation-'+i,room_id:r.room_id}))};}throw Error(name);};
 await h.A.forms['h-group-booking-save'](request);
 assert.equal(quoteSpec.mode,'reserve');assert.equal(quoteSpec.rooms.length,3);
 assert.equal(quoteSpec.rooms.reduce((sum,u)=>sum+Math.round(u.nightly_rate*100)*2,0),1400000);
 assert.equal(book,undefined);assert(h.A.confirmed);
 await h.A.confirmed.onConfirm();
 assert.equal(book.p_action,'book');assert.equal(book.p_payload.advance.amount,1500);
 assert.equal(book.p_payload.quote_hash,'synthetic-quote');assert.equal(book.p_payload.quote.rooms.length,3);
 await assert.rejects(()=>h.A.forms['h-group-booking-save']({...request,rooms:[rooms[0].id,rooms[0].id]}),/distinct rooms/);
 incomplete=true;
 await h.A.forms['h-group-booking-save'](request);
 await assert.rejects(()=>h.A.confirmed.onConfirm(),/बुकिंग की पुष्टि नहीं मिली|Booking confirmation is incomplete/);
});
test('professional routes register the new welcome, advance and group booking actions',async()=>{
 const h=harness(structuredClone(fixture));h.root.BiteHospitality=helpers;await h.module.load(h.A.scope());
 assert.equal(typeof h.A.actions['h-booking-welcome'],'function');
 assert.equal(typeof h.A.actions['h-booking-advance-receipt'],'function');
 assert.equal(typeof h.A.forms['h-booking-welcome-send'],'function');
 assert.match(h.A.routes.reservations.render(),/h-group-booking-new/);
});
