'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {addLine,validAttempt,readSavedAttempt}=require('../assets/customer-smart-room.js');
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002';
test('same room food selection merges quantity, variants remain distinct',()=>{const x={menu_item_id:a,quantity:1,option_choice_ids:[b],note:''};const first=addLine([],x);const second=addLine(first,x);assert.equal(second.length,1);assert.equal(second[0].quantity,2);assert.equal(first[0].quantity,1);assert.equal(addLine(second,{...x,option_choice_ids:[]}).length,2);});
test('guest cart rejects invalid quantity and overflow',()=>{for(const quantity of [0,-1,21,1.5])assert.throws(()=>addLine([],{menu_item_id:a,quantity,option_choice_ids:[]}));assert.throws(()=>addLine([{menu_item_id:a,quantity:20,option_choice_ids:[],note:''}],{menu_item_id:a,quantity:1,option_choice_ids:[]}));});

test('saved complimentary request validates independently of food and retains canonical retry key',()=>{const x={kind:'service',key:a,service:'water',note:'Two bottles'};assert.equal(validAttempt(x),true);assert.equal(validAttempt({...x,service:'paid'}),false);assert.equal(validAttempt({...x,note:'x'.repeat(251)}),false);assert.equal(validAttempt({...x,key:'bad'}),false);assert.equal(validAttempt({kind:'food',key:a,restaurant:b,lines:[],quoteToken:'a'.repeat(32)}),false);});

test('Smart Room storage recovery never treats malformed or unreadable pending request as empty',()=>{
 const key='fixture',pending={kind:'service',key:a,service:'water',note:'Two bottles'};
 for(const raw of ['', 'null','{}','{broken',JSON.stringify({...pending,key:[a]}),JSON.stringify({...pending,service:['water']})]){
  const storage={getItem:k=>{assert.equal(k,key);return raw;},removeItem:()=>assert.fail('Must not erase unknown attempt'),setItem:()=>assert.fail('Must not replace unknown attempt')};
  assert.deepEqual(readSavedAttempt(storage,key),{status:'blocked',attempt:null});
 }
 assert.deepEqual(readSavedAttempt({getItem:()=>{throw Error('storage denied');}},key),{status:'blocked',attempt:null});
 assert.deepEqual(readSavedAttempt({getItem:()=>null},key),{status:'empty',attempt:null});
 assert.deepEqual(readSavedAttempt({getItem:()=>JSON.stringify(pending)},key),{status:'pending',attempt:pending});
});
test('Smart Room saved food retry rejects coerced identifiers, malformed quote and oversize notes',()=>{
 const p={kind:'food',key:a,restaurant:b,lines:[{menu_item_id:a,quantity:1,option_choice_ids:[b],note:''}],quoteToken:'a'.repeat(32)};
 assert.equal(validAttempt(p),true);
 for(const invalid of [{...p,restaurant:[b]},{...p,quoteToken:['a'.repeat(32)]},{...p,lines:[{...p.lines[0],menu_item_id:[a]}]},{...p,lines:[{...p.lines[0],option_choice_ids:[[b]]}]},{...p,lines:[{...p.lines[0],note:'x'.repeat(101)}]}])assert.equal(validAttempt(invalid),false);
});

const qr=require('../assets/room-qr-entry.js');
const fixtureBase='https://example.test/restaurant-os/room-guest.html',fixtureSecret='a'.repeat(64);
test('permanent Smart Room QR carries only room identity and stable path',()=>{
 const url=qr.roomUrl(fixtureBase+'?private=ignored#room='+fixtureSecret,a);
 assert.equal(url,fixtureBase+'#room-entry='+a);
 assert.deepEqual(qr.parseRoute(new URL(url).hash),{kind:'entry',room:a});
 assert.throws(()=>qr.roomUrl(fixtureBase,fixtureSecret));
});
test('private stay link accepts only exact same origin and supported guest paths',()=>{
 assert.equal(qr.privateToken(fixtureSecret,fixtureBase),fixtureSecret);
 assert.equal(qr.privateToken(fixtureBase+'#room='+fixtureSecret,fixtureBase),fixtureSecret);
 assert.equal(qr.privateToken('https://example.test/restaurant-os/customer.html#room='+fixtureSecret,fixtureBase),fixtureSecret);
 for(const bad of ['https://evil.test/room-guest.html#room='+fixtureSecret,fixtureBase+'?key=1#room='+fixtureSecret,fixtureBase+'#room='+fixtureSecret+'&room='+fixtureSecret,fixtureBase+'#room-entry='+a,a])assert.equal(qr.privateToken(bad,fixtureBase),null);
});
test('QR verification rejects missing or substituted credential before any guest data loads',async()=>{
 let calls=0;
 const client={rpc:async(name,args)=>{calls++;assert.equal(name,'bite_room_guest_entry_v1');assert.equal(args.p_room,a);assert.equal(args.p_token,fixtureSecret);return {data:true,error:null};}};
 assert.equal(await qr.verifyEntry(client,a,a),false);assert.equal(calls,0);
 assert.equal(await qr.verifyEntry(client,a,fixtureSecret),true);assert.equal(calls,1);
 assert.equal(await qr.verifyEntry({rpc:async()=>({data:true,error:{code:'42501'}})},a,fixtureSecret),false);
 assert.equal(await qr.verifyEntry({rpc:async()=>({data:[],error:null})},a,fixtureSecret),false);
});

test('guest bill uses only explicit canonical amounts, zero and credit preserved',()=>{
 const {billSummary}=require('../assets/customer-smart-room.js');
 const valid={charges:100.25,paid:120.5,balance:-20.25,deposit_held:0,reference:'PRIVATE-ACCOUNT'};
 const html=billSummary(valid);assert.match(html,/Current room bill/);assert.match(html,/100\.25/);assert.match(html,/-20\.25/);assert.match(html,/0\.00/);assert(!html.includes('PRIVATE-ACCOUNT'));
 for(const bad of [null,{}, {...valid,balance:null},{...valid,paid:''},{...valid,charges:'100.25'},{...valid,balance:Infinity}])assert.equal(billSummary(bad),'');
});

test('P087 Cloudflare canonical room and legacy Customer links stay within the current app',()=>{
 const base='https://biteos.pages.dev/restaurant-os/room-guest';
 for(const name of ['room-guest','room-guest.html','customer','customer.html']){
  const url=new URL(name,base);url.hash='room='+fixtureSecret;
  assert.equal(qr.privateToken(url.href,base),fixtureSecret);
 }
 for(const name of ['/room-guest','other/room-guest','customer-archive','room-guest/','room-guest?address=1']){
  const url=new URL(name,base);url.hash='room='+fixtureSecret;
  assert.equal(qr.privateToken(url.href,base),null);
 }
});
test('P087 Guest and Customer entry agree on duplicate and mixed room fragments',()=>{
 const {guestToken}=require('../assets/customer-smart-room.js');
 for(const hash of ['#room='+fixtureSecret,'#room='+fixtureSecret+'&room='+fixtureSecret,
  '#room='+fixtureSecret+'&room-entry='+a,'#other=1&room='+fixtureSecret,'#room-entry='+a,'#room=invalid','']){
  const parsed=qr.parseRoute(hash);
  assert.equal(guestToken(hash),parsed?.kind==='guest'?parsed.token:null);
 }
});
