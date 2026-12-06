const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-hotel-accounts.js'),'utf8');
const match=source.match(/ function depositPayload\(f\)\{[\s\S]*?\n \}/);
assert.ok(match,'actual deposit payload handler exists');
const payload=vm.runInNewContext('('+match[0].trim()+')',{fieldError:(field,message)=>Object.assign(Error(message),{field})});
const base={deposit_amount:'500',deposit_method:'UPI',deposit_reference:'REF-A',deposit_account:'Account A',deposit_verified:'on'};
function rejects(values,field){assert.throws(()=>payload({...base,...values}),e=>e.field===field);}
for(const method of ['UPI','Card','Bank Transfer'])test(method+' overlong receiving account identifies account field',()=>rejects({deposit_method:method,deposit_account:'A'.repeat(81)},'deposit_account'));
test('overlong reference identifies reference field',()=>rejects({deposit_reference:'R'.repeat(101)},'deposit_reference'));
test('both overlong fields prioritize reference',()=>rejects({deposit_reference:'R'.repeat(101),deposit_account:'A'.repeat(81)},'deposit_reference'));
test('verified receipt still requires reference',()=>rejects({deposit_reference:''},'deposit_reference'));
test('valid maximum lengths preserve verified payment',()=>{const p=payload({...base,deposit_reference:'R'.repeat(100),deposit_account:'A'.repeat(80)});assert.equal(p.amount,500);assert.equal(p.verified,true);assert.equal(p.reference.length,100);assert.equal(p.account_note.length,80);});
test('cash ignores stale online fields',()=>{const p=payload({...base,deposit_method:'Cash',deposit_reference:'R'.repeat(101),deposit_account:'A'.repeat(81)});assert.equal(p.verified,false);assert.equal(p.reference,'');assert.equal(p.account_note,'');});
