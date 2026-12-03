'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {addLine,validAttempt}=require('../assets/customer-smart-room.js');
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002';
test('same room food selection merges quantity, variants remain distinct',()=>{const x={menu_item_id:a,quantity:1,option_choice_ids:[b],note:''};const first=addLine([],x);const second=addLine(first,x);assert.equal(second.length,1);assert.equal(second[0].quantity,2);assert.equal(first[0].quantity,1);assert.equal(addLine(second,{...x,option_choice_ids:[]}).length,2);});
test('guest cart rejects invalid quantity and overflow',()=>{for(const quantity of [0,-1,21,1.5])assert.throws(()=>addLine([],{menu_item_id:a,quantity,option_choice_ids:[]}));assert.throws(()=>addLine([{menu_item_id:a,quantity:20,option_choice_ids:[],note:''}],{menu_item_id:a,quantity:1,option_choice_ids:[]}));});

test('saved complimentary request validates independently of food and retains canonical retry key',()=>{const x={kind:'service',key:a,service:'water',note:'Two bottles'};assert.equal(validAttempt(x),true);assert.equal(validAttempt({...x,service:'paid'}),false);assert.equal(validAttempt({...x,note:'x'.repeat(251)}),false);assert.equal(validAttempt({...x,key:'bad'}),false);assert.equal(validAttempt({kind:'food',key:a,restaurant:b,lines:[],quoteToken:'a'.repeat(32)}),false);});
