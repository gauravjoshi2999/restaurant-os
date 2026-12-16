const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(process.env.BITE_TEST_SOURCE||path.join(__dirname,'../assets/owner-hotel-accounts.js'),'utf8');
const match=source.match(/  const amount=form\.elements\.deposit_amount,method=form\.elements\.deposit_method,verified=form\.elements\.deposit_verified;[\s\S]*?(?=\n \}|$)/);
assert.ok(match,'actual deposit verification handler exists');
const wire=vm.runInNewContext('(function(form){'+match[0]+'\n})');
function fixture(){
 function field(value){const callbacks={};return {value,checked:true,addEventListener(name,fn){(callbacks[name]??=[]).push(fn)},emit(name){for(const fn of callbacks[name]||[])fn()}}}
 const elements={deposit_amount:field('500'),deposit_method:field('UPI'),deposit_verified:field(''),deposit_reference:field('REF-A'),deposit_account:field('Account A')};
 wire({elements});return elements;
}
for(const key of ['deposit_reference','deposit_account']){
 for(const event of ['input','change'])test(key+' edited via '+event,()=>{const f=fixture();f[key].value='new';f[key].emit(event);assert.equal(f.deposit_verified.checked,false)});
 test(key+' reverified before unchanged change',()=>{const f=fixture();f[key].value='new';f[key].emit('input');f.deposit_verified.checked=true;f[key].emit('change');assert.equal(f.deposit_verified.checked,true)});
}
test('method change clears receipt fields and verification',()=>{const f=fixture();f.deposit_method.value='Cash';f.deposit_method.emit('change');assert.equal(f.deposit_verified.checked,false);assert.equal(f.deposit_reference.value,'');assert.equal(f.deposit_account.value,'')});
test('amount change invalidates verification',()=>{const f=fixture();f.deposit_amount.value='600';f.deposit_amount.emit('change');assert.equal(f.deposit_verified.checked,false)});
