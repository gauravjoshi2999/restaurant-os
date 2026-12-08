const {test}=require('node:test');const assert=require('node:assert/strict');
require('../assets/owner-hospitality.js');
const {bookingWelcome,bookingWelcomeText}=globalThis.BiteHospitality;
const p={id:'p',role:'owner',name:'Sample Hotel',address:'Sample City, India'};
function fixture(){const q={property_id:'p'};return {groups:[{...q,id:'g',payer_guest_id:'guest'}],guests:[{...q,id:'guest',full_name:'Sample Guest',phone:'9876543210',country:'India',id_last4:'9999'}],rooms:[{...q,id:'r1',number:'101'},{...q,id:'r2',number:'102'}],stays:[1,2].map(i=>({...q,id:'s'+i,group_id:'g',guest_id:'guest',room_id:'r'+i,status:'reserved',arrival:'2026-12-10',departure:'2026-12-12'}))};}
test('welcome uses lead guest, correct stay dates, group room numbers and no identity data',()=>{const w=fixture(),before=JSON.stringify(w),r=bookingWelcome(w,p,'s2');assert.equal(r.phone,'919876543210');assert.match(r.base,/10 December 2026/);assert.match(r.base,/12 December 2026/);assert.match(r.base,/Rooms: 101, 102/);assert.doesNotMatch(r.base,/9999/);assert.equal(JSON.stringify(w),before);assert.match(bookingWelcomeText(r,r.map),/https:\/\/www\.google\.com\/maps\/search/);});
test('location requires Google Maps HTTPS link; reject misleading hosts and arbitrary URLs',()=>{const r=bookingWelcome(fixture(),p,'s1');for(const link of ['https://evil.example/maps','https://www.google.com.evil.example/maps','javascript:alert(1)','http://www.google.com/maps','https://www.google.com/search','https://evil@www.google.com/maps'])assert.throws(()=>bookingWelcomeText(r,link));assert.match(bookingWelcomeText(r,'https://maps.app.goo.gl/example'),/maps\.app\.goo\.gl/);});
test('invalid phone, roles and cross-property or changed reservation fail safely',()=>{const w=fixture();w.guests[0].phone='123';assert.equal(bookingWelcome(w,p,'s1').phone,'');assert.throws(()=>bookingWelcome(w,{...p,role:'receptionist'},'s1'));w.stays[1].property_id='other';assert.throws(()=>bookingWelcome(w,p,'s1'));w.stays[1].property_id='p';w.stays[1].status='cancelled';assert.throws(()=>bookingWelcome(w,p,'s1'));});

test('reservation documents resolve only the booked guest in the authorized property',()=>{const select=globalThis.BiteHospitality.reservationDocumentGuest,w=fixture();assert.equal(select(w,p,'s1'),'guest');assert.equal(select(w,{...p,role:'receptionist'},'s2'),'guest');assert.equal(select(w,{...p,role:'accountant'},'s1'),null);assert.equal(select(w,{...p,id:'other'},'s1'),null);assert.equal(select(w,p,'missing'),null);w.stays[0].status='cancelled';assert.equal(select(w,p,'s1'),null);w.guests[0].property_id='other';assert.equal(select(w,p,'s2'),null);});

test('the reviewed Maharani Palace place is prefilled only for the matching hotel and address',()=>{
 const property={...p,name:'Hotel Maharani Palace',address:'Opposite old Collectry Rajsamand '};
 const welcome=bookingWelcome(fixture(),property,'s1');
 const verified=new URL(welcome.map);
 assert.equal(verified.hostname,'www.google.com');
 assert.match(verified.pathname,/^\/maps\/place\/FabHotel\+Maharani\+Palace/);
 assert.match(verified.pathname,/0xf5631280ab332ebb/);
 assert.ok(bookingWelcomeText(welcome,welcome.map).includes(welcome.map));
 const other=bookingWelcome(fixture(),{...property,address:'Different address, Rajasthan'},'s1');
 assert.equal(new URL(other.map).pathname,'/maps/search/');
});

test('P029 manual welcome launch never claims delivery, refuses opt-out and offers copy when launch throws',()=>{
 const {requestBookingWhatsApp}=globalThis.BiteHospitality,w=fixture(),draft=bookingWelcome(w,p,'s1'),before=JSON.stringify(w);
 let opened=[];
 const open=(...args)=>{opened.push(args);return null;};
 assert.throws(()=>requestBookingWhatsApp(draft,draft.map,false,open),/permission/);
 assert.throws(()=>requestBookingWhatsApp({...draft,phone:'invalid'},draft.map,true,open),/number/);
 assert.throws(()=>requestBookingWhatsApp(draft,'https://evil.example/maps',true,open),/Google Maps/);
 assert.equal(opened.length,0);
 assert.equal(requestBookingWhatsApp(draft,draft.map,true,open),'requested_not_confirmed');
 assert.equal(opened.length,1);
 const [url,target,features]=opened[0],u=new URL(url);
 assert.equal(u.origin,'https://wa.me');assert.equal(u.pathname,'/919876543210');
 assert.equal(u.searchParams.get('text'),bookingWelcomeText(draft,draft.map));
 assert.equal(target,'_blank');assert.equal(features,'noopener,noreferrer');
 assert.doesNotMatch(u.searchParams.get('text'),/9999/);
 assert.equal(requestBookingWhatsApp(draft,draft.map,true,()=>{throw Error('blocked');}),'manual_copy');
 assert.equal(JSON.stringify(w),before);
});
