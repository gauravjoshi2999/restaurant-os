'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {harness}=require('./owner_pro_hotel.test.cjs');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/owner_pro_hotel_data.json'),'utf8'));
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const avatars=html=>[...html.matchAll(/<span class="h-avatar" aria-hidden="true">([^<]*)<\/span>/g)].map(m=>m[1]);

for(const [name,initials]of [['Synthetic Guest','SG'],['Alexandertheverylonggivenname Devendra theverylongfamilynamethatmustremainvisible','AT'],['अनन्या श्रीवास्तव','अश्री'],['श्रीकृष्ण','श्री']]){
 test('Hotel text avatars keep initials separate from the full name: '+name,async()=>{
  const workspace=structuredClone(fixture),guestId=workspace.guests[0].id;
  workspace.guests[0].full_name=name;
  for(const stay of workspace.stays)if(stay.guest_id===guestId&&stay.registration?.guest_snapshot)stay.registration.guest_snapshot.full_name=name;
  const h=harness(workspace);await h.module.load(h.A.scope());
  const stay=h.A.s.hotel.stays.find(s=>s.status==='inhouse');
  for(const [route,params]of [['hotel',{}],['hotel-stay',{id:stay.id}],['hotel-folio',{id:stay.id}],['guest-profile',{id:guestId}]]){
   h.A.view=route;h.A.p=params;const html=h.A.routes[route].render();
   assert(avatars(html).length>0,route+' must include a guest avatar');
   assert(avatars(html).every(value=>value===initials),route+' must never put the full guest name inside the fixed-size avatar');
   assert(html.includes(escape(name)),route+' must retain the adjacent full guest name');
  }
 });
}

test('Compact stay metadata retains canonical IDs and uses existing register/group labels',async()=>{
 const workspace=structuredClone(fixture),rawStay=workspace.stays.find(s=>s.status==='in_house');
 const groupId='63000000-0000-4000-8000-000000000001';
 rawStay.group_id=groupId;workspace.groups=[{id:groupId,name:'Family <A> & friends',payer_guest_id:rawStay.guest_id}];
 const registration=JSON.stringify(rawStay.registration),h=harness(workspace);await h.module.load(h.A.scope());h.A.view='hotel-folio';h.A.p={id:rawStay.id};
 const html=h.A.routes['hotel-folio'].render(),kicker=html.match(/<div class="h-kicker">([\s\S]*?)<\/div>/)[1];
 assert(kicker.includes('रजिस्टर #'+rawStay.register_number));
 assert(kicker.includes('title="Stay ID: '+rawStay.id+'"'));
 assert(kicker.includes('title="Group ID: '+groupId+'"'));
 assert(kicker.includes('Family &lt;A&gt; &amp; friends'));
 assert(!kicker.replace(/<[^>]*>/g,'').includes(rawStay.id));
 assert(html.includes('&quot;id&quot;:&quot;'+groupId+'&quot;'));
 assert.equal(JSON.stringify(workspace.stays.find(s=>s.id===rawStay.id).registration),registration);
});
