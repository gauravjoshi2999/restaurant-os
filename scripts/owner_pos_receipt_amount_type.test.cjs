'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-hotel-accounts.js'),'utf8');
const handlers=['billAmountCents','findPosReceipt'].map(name=>{
 const match=source.match(new RegExp(' function '+name+'\\([^\\n]*\\)\\{[\\s\\S]*?\\n \\}'));
 assert.ok(match,name+' actual source exists');return match[0];
});
const match=vm.runInNewContext(handlers.join('\n')+'\nfindPosReceipt');
const restaurant='11111111-1111-4111-8111-111111111111',orderId='22222222-2222-4222-8222-222222222222',paymentId='33333333-3333-4333-8333-333333333333';
const order={id:orderId,restaurant,channel:'POS - Counter',status:'Received'};
function find(amount){const payment={id:paymentId,restaurant_id:restaurant,order_id:orderId,amount,payment_date:'2026-12-01'};return match({orders:[order],orderPayments:[payment]},restaurant,orderId,paymentId);}
for(const amount of [true,[100],'0x64','1e2','+100','0b1100100'])test('reject coercible non-decimal receipt amount '+JSON.stringify(amount),()=>assert.equal(find(amount),null));
for(const amount of [100.25,'100.25','0.01'])test('retain exact positive decimal receipt '+JSON.stringify(amount),()=>{const result=find(amount);assert.ok(result);assert.equal(result.payment.amount,amount);assert.equal(result.day,'2026-12-01');});
