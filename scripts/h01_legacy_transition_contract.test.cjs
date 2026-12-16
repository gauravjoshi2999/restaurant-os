'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {planLegacyTransition:plan}=require('./h01_legacy_transition_contract.cjs');
const old='https://gauravjoshi2999.github.io/restaurant-os/';
const target='https://bite-commercial.example.invalid/restaurant-os/';
const id='10000000-0000-4000-8000-000000000001';
test('public menu and direct customer keep restaurant identity and no extra state',()=>{
 for(const path of ['menu-qr.html?restaurant='+id,'customer.html?direct=1&restaurant='+id]){
  const actual=plan(old+path);
  assert.deepEqual(actual,{status:'public_identity_only_review',destination:target+path,release_authorized:false});
 }
});
test('permanent room identity maps with fragment, never becomes stay access',()=>{
 const path='room-guest.html#room-entry='+id;
 assert.deepEqual(plan(old+path),{status:'public_identity_only_review',destination:target+path,release_authorized:false});
});
test('private stay links cannot be forwarded, returned or logged by contract',()=>{
 for(const path of ['customer.html#room=','room-guest.html#room=','room-guest.html?room=']){
  const value=plan(old+path+'a'.repeat(64));
  assert.deepEqual(value,{status:'private_stay_reissue_required',release_authorized:false});
 }
});
test('Auth, recovery and provider callbacks stay outside transition contract',()=>{
 for(const path of ['customer.html?code=x','customer.html#access_token=x&refresh_token=y','index.html?token_hash=x&type=recovery','customer.html?order_id=x','customer.html?payment_session_id=x']){
  assert.deepEqual(plan(old+path),{status:'callback_requires_origin_review',release_authorized:false});
 }
});
test('unrecognized, altered, malformed and cross-origin links fail closed',()=>{
 for(const url of ['https://else.example.invalid/restaurant-os/menu-qr.html?restaurant='+id,old+'menu-qr.html?restaurant='+id+'&next=https://else.example.invalid',old+'menu-qr.html?restaurant='+id+'&restaurant='+id,old+'room-guest.html#room-entry='+id+'&extra=1',old+'room-guest.html#room-entry=bad',old+'customer.html?direct=0&restaurant='+id,old+'menu-qr.html?restaurant=bad',old+'room-guest.html?x=1#room-entry='+id,old+'unknown.html','https://user:pass@gauravjoshi2999.github.io/restaurant-os/menu-qr.html?restaurant='+id,old+'menu-qr.html?restaurant='+id+'#abc']){
  const result=plan(url);assert.equal(result.release_authorized,false);assert.equal('destination' in result,false);
 }
});
