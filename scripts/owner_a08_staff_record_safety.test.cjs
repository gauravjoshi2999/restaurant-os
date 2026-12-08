'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync('index.html','utf8');
const section=(a,b)=>{const start=html.indexOf(a),end=html.indexOf(b,start+1);assert.ok(start>0&&end>start);return html.slice(start,end)};
test('A08 employee deactivation keeps prior attendance, leave, payroll and khata records untouched',()=>{
 const code=section('async function deleteHREmployee(id){','async function saveHRAttendance(){');
 assert.match(code,/update\(\{status:'Inactive'\}\)/);
 assert.match(code,/\.eq\('restaurant_id',rid\)\.eq\('status','Active'\)/);
 assert.match(code,/data\?\.length!==1/);
 assert.doesNotMatch(code,/\.delete\(/);
 assert.match(html,/>Deactivate<\/button>/);
});
test('A08 correction validates selected business date and preserves previous snapshot and reason',()=>{
 const code=section('async function saveHRAttendance(){','async function saveHRLeave(){');
 assert.match(code,/date>localDateInput\(\)/);
 assert.match(code,/getElementById\('hrAttendanceDate'\)/);
 assert.match(code,/reason\.length<5/);
 assert.match(code,/Previously/);
 assert.match(code,/\.eq\('updated_at',before.updated_at\)/);
 assert.match(code,/\.eq\('attendance_date',date\)/);
 assert.match(code,/currentUser\?\.id!==userId/);
 assert.match(code,/message\.dataset\.saving/);
 assert.doesNotMatch(code,/\.upsert\(/);
});
test('A08 leave reviewer cannot overwrite a completed decision or treat rejection as approval',()=>{
 const code=section('async function reviewHRLeave(id,status){','async function saveHREmployeePayment(){');
 assert.match(code,/row=hrLeaves\.find\(/);
 assert.match(code,/reason \(required\)/);
 assert.match(code,/\.eq\('status','Pending'\)/);
 assert.match(code,/approved_by:status==='Approved'\?userId:null/);
 assert.match(code,/if\(data\?\.length!==1\)/);
});
test('A08 compensation and payment flows are unchanged in the existing Owner app',()=>{
 assert.match(html,/async function saveHREmployeePayment\(\)/);
 assert.match(html,/restaurant_employee_payments/);
 assert.match(html,/restaurant_employee_attendance/);
 assert.match(html,/restaurant_employee_leaves/);
});

test('A08–A10 reject incomplete attendance, future salary dates and stale reports',()=>{
 assert.match(html,/checkOut&&!checkIn/);
 assert.match(html,/record.payment_date>localDateInput\(\)/);
 assert.match(html,/version===reportLoadVersion&&key===reportKey\(\)/);
 assert.match(html,/if\(!reportReady\(\)\)\{alert\('Refresh verified report before export/);
 assert.match(html,/Report details incomplete/);
});

test('A13 reviews are explicitly tenant scoped, stale replies are ignored and failed text is retained',()=>{
 const code=section('var ownerReviewVersion=0','async function loadCustomerOrderRequestsWorkspace(){');
 assert.match(code,/currentOwnerReviewScope\(\)===scope/);
 assert.match(code,/ownerReviewRows=rows/);
 assert.equal((code.match(/\.eq\('restaurant_id',rid\)/g)||[]).length,2);
 assert.match(code,/drafts=ownerReviewDrafts/);
 assert.match(code,/drafts.set\(key,raw\)/);
 assert.match(code,/ownerReviewDrafts===drafts/);
 assert.match(code,/data!==true/);
 assert.match(code,/Draft kept/);
 assert.match(code,/message.length<3\|\|message.length>500/);
 const logout=section('async function logout(){','async function loadCloudData(');
 const firstAwait=logout.search(/\bawait\b/);
 assert.ok(firstAwait>0,'logout contains asynchronous cleanup');
 const synchronous=logout.slice(0,firstAwait);
 assert.match(synchronous,/\bclearOwnerReviews\(\);/,'reviews clear before the first network wait');
});
test('A14 delivery settings require current owner scope, valid PINs and exact money',()=>{
 const code=section('async function saveDeliveryZone(e)','async function toggleDeliveryZone(id)');
 assert.match(code,/access.role!=='owner'\|\|rid!==access.restaurantId/);
 assert.match(code,/new Set\(pins\).size!==pins.length/);
 assert.match(code,/Math.abs\(fee\*100-Math.round\(fee\*100\)\)/);
 assert.match(code,/currentUser\?\.id!==zoneUser/);
});

test('PDF A13 review has original tenant-scoped saved order context, not a payment confirmation',()=>{
 const code=section('var ownerReviewVersion=0','async function loadCustomerOrderRequestsWorkspace(){');
 assert.match(code,/Open linked order/);
 assert.match(code,/order_code,customer_name,status,amount,order_date/);
 assert.match(code,/Saved order record · not payment or refund verification/);
});
