const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(process.env.BITE_TEST_SOURCE||path.join(__dirname,'../assets/owner-hotel-accounts.js'),'utf8');
const match=source.match(/ function wireAdvanceVerification\(form\)\{[\s\S]*?\n \}/);
assert.ok(match,'actual advance verification handler exists');
const wire=vm.runInNewContext('('+match[0].trim()+')');
function fixture(){
 function field(value){const callbacks={};return {value,checked:true,addEventListener(name,fn){(callbacks[name]??=[]).push(fn)},emit(name){for(const fn of callbacks[name]||[])fn()}}}
 const elements={advance_amount:field('1500'),advance_method:field('UPI'),advance_verified:field(''),advance_account:field('Account A'),advance_reference:field('REF-A')};
 wire({elements});return elements;
}
for(const event of ['input','change'])test('changed receiving account invalidates verification: '+event,()=>{const f=fixture();f.advance_account.value='Account B';f.advance_account.emit(event);assert.equal(f.advance_verified.checked,false)});
test('unchanged account input preserves verification',()=>{const f=fixture();f.advance_account.emit('input');assert.equal(f.advance_verified.checked,true)});
test('unchanged account change preserves verification after explicit recheck',()=>{const f=fixture();f.advance_account.value='Account B';f.advance_account.emit('input');f.advance_verified.checked=true;f.advance_account.emit('change');assert.equal(f.advance_verified.checked,true)});
test('cleared account via change invalidates verification',()=>{const f=fixture();f.advance_account.value='';f.advance_account.emit('change');assert.equal(f.advance_verified.checked,false)});
test('method switch resets account baseline',()=>{const f=fixture();f.advance_method.value='Card';f.advance_method.emit('change');assert.equal(f.advance_verified.checked,false);assert.equal(f.advance_account.value,'');f.advance_account.value='Account C';f.advance_account.emit('change');f.advance_verified.checked=true;f.advance_account.emit('input');assert.equal(f.advance_verified.checked,true)});
test('missing account field is tolerated',()=>{const f=fixture();delete f.advance_account;assert.doesNotThrow(()=>wire({elements:f}))});
