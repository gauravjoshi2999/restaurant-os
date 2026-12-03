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
