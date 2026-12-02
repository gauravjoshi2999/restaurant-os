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

test('group arrivals show progress and reopen the canonical room check-in',async()=>{
 const data=structuredClone(fixture);
 const current=data.stays.find(s=>s.status==='reserved');
 const arrived=data.stays.find(s=>s.status==='in_house');
 const groupId='synthetic-arrival-group';
 Object.assign(current,{arrival:'2026-11-30',group_id:groupId});
 arrived.group_id=groupId;
 data.groups.push({id:groupId,name:'Synthetic group',property_id:current.property_id,payer_guest_id:current.guest_id});
 const tomorrow={...current,id:'future-room',room_id:data.rooms[4].id,arrival:'2026-12-01'};
 const occupied={...current,id:'occupied-room',room_id:arrived.room_id};
 data.stays.push(tomorrow,occupied);
 const h=harness(data);
 h.A.s.uiLanguage='en';
 await h.module.load(h.A.scope());
 h.A.p={id:current.id};
 const detail=h.A.routes['reservation-detail'].render();
 assert.match(detail,/Group room check-in/);
 assert.match(detail,/Check-in complete for 1 of 4 rooms/);
 assert.equal((detail.match(/data-act="h-group-arrival"/g)||[]).length,1);
 assert.match(detail,/Open check-in on the booked arrival date/);
 assert.match(detail,/is occupied/);
 assert.doesNotMatch(detail,/data-act="h-start"/);
 h.A.p={id:groupId};
 assert.match(h.A.routes['hotel-group'].render(),/data-act="h-group-arrival"/);
 const writesBefore=h.calls.length;
 await h.A.actions['h-group-arrival']({id:current.id,groupId});
 assert.equal(h.A.view,'checkin');
 assert.equal(h.A.s.hotel.draft.bookingId,current.id);
 assert.equal(h.A.s.hotel.draft.rooms[0],current.room_id);
 assert.equal(h.A.s.hotel.draft.advance,0);
 assert.equal(h.calls.length,writesBefore);
 await assert.rejects(()=>h.A.actions['h-group-arrival']({id:current.id,groupId:'other-group'}),/Group changed/);
 await assert.rejects(()=>h.A.actions['h-group-arrival']({id:tomorrow.id,groupId}),/booked arrival date/);
 await assert.rejects(()=>h.A.actions['h-group-arrival']({id:arrived.id,groupId}),/pending arrival/);
 await assert.rejects(()=>h.A.actions['h-group-arrival']({id:occupied.id,groupId}),/is occupied/);
 h.state.key='scope-b';
 await assert.rejects(()=>h.A.actions['h-group-arrival']({id:current.id,groupId}),/Group changed/);
 h.state.key='scope-a';
 h.state.role='receptionist';h.state.perms=['guest_entry'];
 await assert.rejects(()=>h.A.actions['h-group-arrival']({id:current.id,groupId}),/अनुमति/);
 h.A.p={id:groupId};
 assert.doesNotMatch(h.A.routes['hotel-group'].render(),/data-act="h-group-arrival"/);
});

test('group review confirms current room registrations in one payment-free RPC',async()=>{
 const data=structuredClone(fixture);
 const first=data.stays.find(s=>s.status==='reserved');
 const groupId='synthetic-atomic-group';
 const prior=data.stays.find(s=>s.status==='checked_out');
 prior.guest_id=first.guest_id;
 prior.registration={id_front:'saved-front',id_back:'saved-back'};
 prior.created_at='2026-12-01T00:00:00Z';
 Object.assign(first,{arrival:'2026-11-30',group_id:groupId});
 const second={...first,id:'second-room',room_id:data.rooms[4].id};
 data.stays.push(second);
 data.groups.push({id:groupId,name:'Synthetic group',property_id:first.property_id,payer_guest_id:first.guest_id});
 const h=harness(data);
 h.A.s.uiLanguage='en';
 await h.module.load(h.A.scope());
 h.A.p={id:first.id};
 assert.match(h.A.routes['reservation-detail'].render(),/Check in all remaining rooms/);
 await h.A.actions['h-group-arrival-review']({groupId});
 assert.match(h.A.dialog.body,/Confirm room check-ins/);
 assert.equal((h.A.dialog.body.match(/type="file"/g)||[]).length,2);
 const submit=h.A.forms['h-group-arrival-confirm'];
 const values={masked_confirmed:'on',arrived_from:'Udaipur',next_destination:'Jaipur',transport:'Other',
  ['female_'+first.id]:'0',['female_'+second.id]:'1'};
 let count=0,request,partial=true;
 h.A.rpc=async(name,args)=>{
  assert.equal(name,'bite_owner_pro_group_arrival');
  count++;request=args;
  return {confirmed:true,group_id:groupId,stays:(partial?[first]:[first,second]).map(s=>({id:s.id}))};
 };
 await assert.rejects(()=>submit({...values,masked_confirmed:''}),/consent/);
 await assert.rejects(()=>submit({...values,['female_'+second.id]:'99'}),/adult women/);
 assert.equal(count,0);
 await assert.rejects(()=>submit(values),/Full confirmation/);
 partial=false;
 await submit(values);
 assert.equal(count,2);
 assert.equal(request.p_group,groupId);
 assert.deepEqual(Object.keys(request.p_rooms).sort(),[first.id,second.id].sort());
 for(const record of Object.values(request.p_rooms)){
  assert.equal(record.registration.id_front,'saved-front');
  assert.equal(record.registration.id_back,'saved-back');
  assert.equal(Object.hasOwn(record,'advance'),false);
 }
 assert.equal(request.p_rooms[second.id].registration.female,1);
 assert.equal(h.A.view,'hotel-group');
 const newFile=new Blob(['synthetic-new-id'],{type:'image/png'});
 const frontInput='group_'+first.guest_id+'_front';
 h.root.BiteGuestDocuments={prepare:async file=>file};
 const storageUploads=[];
 h.A.ctx.sb={storage:{from:bucket=>({upload:async(path,blob)=>{
  assert.equal(bucket,'bite-guest-documents');
  assert.equal(blob,newFile);
  storageUploads.push(path);
  return {error:null};
 }})}};
 const rpc=h.A.rpc;
 h.A.rpc=async(name,args)=>{
  if(name==='bite_guest_document_command'){
   assert.equal(args.p_guest,first.guest_id);
   return args.p_action==='begin'?{object_path:'synthetic/private-copy'}:{status:'ready'};
  }
  return rpc(name,args);
 };
 await submit(values,{elements:{[frontInput]:{files:[newFile]}}});
 assert.equal(storageUploads.length,1);
 assert.notEqual(request.p_rooms[first.id].registration.id_front,'saved-front');
 assert.equal(request.p_rooms[first.id].registration.id_front,request.p_rooms[second.id].registration.id_front);
 h.A.s.hotel.stays.find(s=>s.id===second.id).version++;
 await assert.rejects(()=>submit(values),/group changed/i);
 assert.equal(count,3);
});

test('welcome preview and remembered Maps link remain scoped and require fresh consent',async t=>{
 const h=harness(structuredClone(fixture));
 h.root.BiteHospitality=helpers;
 h.A.s.uiLanguage='en';
 const entries=new Map(),previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:key=>entries.get(key)??null,setItem:(key,value)=>entries.set(key,value),removeItem:key=>entries.delete(key)
 }});
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;});
 await h.module.load(h.A.scope());
 const reserved=fixture.stays.find(s=>s.status==='reserved'),id=reserved.id;
 const pin='https://maps.app.goo.gl/SyntheticHotel';
 const scope=h.A.scope(),browserOpens=[],copied=[];
 h.A.copy=value=>copied.push(value);
 h.root.open=(...args)=>browserOpens.push(args);
 await h.A.actions['h-booking-welcome']({id});
 assert.match(h.A.dialog.body,/Open in Maps/);
 assert.match(h.A.dialog.body,/Message preview/);
 assert.equal(entries.size,0);
 const form={elements:{id:{value:id},consent:{checked:true},location:{value:pin},welcome_preview:{value:''}}};
 await h.A.actions['h-booking-welcome-location']({}, {closest:()=>form,value:pin});
 assert.equal(form.elements.consent.checked,false);
 assert.match(form.elements.welcome_preview.value,/Hotel location: https:\/\/maps\.app\.goo\.gl\/SyntheticHotel/);
 await h.A.actions['h-booking-welcome-map']({}, {closest:()=>form});
 assert.deepEqual(browserOpens,[[pin,'_blank','noopener,noreferrer']]);
 const values={id,location:pin,remember_map:'on',shareAction:'copy'};
 await assert.rejects(()=>h.A.forms['h-booking-welcome-send'](values),/permission/);
 await assert.rejects(()=>h.A.forms['h-booking-welcome-send']({...values,location:'https://untrusted.example/maps',consent:'on'}),/HTTPS Google Maps/);
 assert.equal(entries.size,0);
 assert.equal(copied.length,0);
 await h.A.forms['h-booking-welcome-send']({...values,consent:'on'});
 assert.match(copied[0],/Hotel location: https:\/\/maps\.app\.goo\.gl\/SyntheticHotel/);
 assert.equal(helpers.readSavedBookingMap(scope.userId,h.property.id),pin);
 assert.equal(helpers.readSavedBookingMap('another-account',h.property.id),'');
 assert.equal(helpers.readSavedBookingMap(scope.userId,'another-property'),'');
 assert.deepEqual([...entries.values()],[pin]);
 await h.A.actions['h-booking-welcome']({id});
 assert.match(h.A.dialog.body,/This device remembers the link/);
 await h.A.actions['h-booking-welcome-forget']({id});
 assert.equal(entries.size,0);
 assert.doesNotMatch(h.A.dialog.body,/This device remembers the link/);
 assert.equal(browserOpens.length,1);
});
