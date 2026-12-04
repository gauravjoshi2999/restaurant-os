'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const moduleSource=fs.readFileSync('assets/owner-v3-staff-payment-safe-save.js','utf8');
const html=fs.readFileSync('index.html','utf8');
const sql=fs.readFileSync('supabase/migrations/20261119184500_owner_a12_salary_payment_cap.sql','utf8');
const {normalize,match,create}=require('../assets/owner-v3-staff-payment-safe-save.js');
const {webcrypto}=require('node:crypto');
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
const fresh=storage=>create({storage:storage||memory(),crypto:webcrypto});
const api=fresh();
const restaurant='11111111-1111-4111-8111-111111111111';
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const employee='33333333-3333-4333-8333-333333333333';
const payload={restaurant_id:restaurant,employee_id:employee,created_by:owner,
  payment_date:'2026-11-19',period_month:'2026-10-01',payment_type:'Salary',
  payment_method:'UPI',amount:6550,reference:'Bank reference',notes:'Real salary already paid'};
test('A12: validates tenant, payment date, exact salary period, actual method, and money precision',()=>{
 const x=api.normalize(payload);
 assert.equal(x.amount,6550);
 for(const bad of [
 {...payload,amount:0},{...payload,amount:1.001},{...payload,period_month:'2026-10-05'},
 {...payload,payment_date:'2026-02-30'},{...payload,payment_method:''},
 {...payload,payment_type:'Refund'},{...payload,restaurant_id:''}
 ])assert.throws(()=>api.normalize(bad));
});
function fixture(){
 const storage=memory(),rows=new Map(),inserts=[];
 let fault='none',current=true;
 const client={from(table){assert.equal(table,'restaurant_employee_payments');const f={};return {
  async insert(record){inserts.push({...record});if(fault==='reject')return {error:{code:'23514'}};
   if(fault==='offline')throw Error('network interrupted');
   if(rows.has(record.id))return {error:{code:'23505'}};
   rows.set(record.id,{...record});if(fault==='lost')throw Error('lost response');return {error:null}},
  select(){return this},eq(k,v){f[k]=v;return this},async maybeSingle(){if(['lost','offline'].includes(fault))throw Error('offline');
   const row=rows.get(f.id);return {error:null,data:row&&row.restaurant_id===f.restaurant_id&&row.created_by===f.created_by?row:null}}
 } }};
 const save=(module,data=payload)=>module.save({client,data,stillCurrent:()=>current});
 return {storage,rows,inserts,save,setFault:v=>fault=v,setCurrent:v=>current=v};
}
test('P119 committed payment with lost response is recovered after same-tab reload without another INSERT',async()=>{
 const h=fixture();h.setFault('lost');assert.equal((await h.save(fresh(h.storage))).ok,false);
 assert.equal(h.rows.size,1);h.setFault('none');
 const b=await h.save(fresh(h.storage));assert.equal(b.ok,true);assert.match(b.message,/No duplicate/);
 assert.equal(h.inserts.length,1);assert.equal(h.rows.size,1);
});
test('P119 changed amount or reset cannot replace unresolved request; original retry keeps same ID',async()=>{
 const h=fixture(),a=fresh(h.storage);h.setFault('offline');
 assert.equal((await h.save(a)).ok,false);a.reset();h.setFault('none');
 assert.equal((await h.save(fresh(h.storage),{...payload,amount:6500})).ok,false);
 assert.equal(h.inserts.length,1);assert.equal((await h.save(fresh(h.storage))).ok,true);
 assert.equal(h.inserts.length,2);assert.equal(h.inserts[0].id,h.inserts[1].id);assert.equal(h.rows.size,1);
});
test('A12 in-flight double click is locked while digest and save are pending',async()=>{
 const h=fixture(),a=fresh(h.storage);const first=h.save(a),second=await h.save(a);
 assert.equal(second.busy,true);assert.equal((await first).ok,true);assert.equal(h.inserts.length,1);
});
test('P119 blocked storage or revoked scope never starts payment',async()=>{
 const h=fixture();const a=create({getStorage(){throw Error('disabled')},crypto:webcrypto});
 assert.equal((await h.save(a)).ok,false);h.setCurrent(false);assert.equal((await h.save(fresh(h.storage))).ok,false);
 assert.equal(h.inserts.length,0);
});
test('P119 definite first rejection allows corrected payment; mismatched recovery remains blocked',async()=>{
 const h=fixture();h.setFault('reject');assert.equal((await h.save(fresh(h.storage))).ok,false);
 h.setFault('lost');assert.equal((await h.save(fresh(h.storage),{...payload,amount:100})).ok,false);
 assert.notEqual(h.inserts[0].id,h.inserts[1].id);h.setFault('none');
 h.rows.get(h.inserts[1].id).amount=101;
 assert.equal((await h.save(fresh(h.storage),{...payload,amount:100})).ok,false);
 assert.equal(h.inserts.length,2);
});
test('A12: original HR Save Payment uses source-verified single-flight module, not direct insert',()=>{
 const a=html.indexOf('async function saveHREmployeePayment(){');
 const b=html.indexOf("document.getElementById('hrRestaurant').addEventListener",a);
 const saving=html.slice(a,b);
 assert.match(html,/owner-v3-staff-payment-safe-save\.js\?v=20261119-a12-1/);
 assert.match(saving,/BiteOwnerSafeStaffPayment\.save/);
 assert.match(saving,/button\.disabled=true/);
 assert.match(saving,/result\.ok/);
 assert.match(saving,/access\.memberships/);
 assert.doesNotMatch(saving,/\.from\('restaurant_employee_payments'\)\.insert/);
 assert.match(sql,/new\.payment_type not in \('Salary','Bonus'\)/);
 assert.match(sql,/for update/);
 assert.match(sql,/new\.amount>v_available/);
 assert.doesNotMatch(sql,/INSERT INTO public\.restaurant_cashbook_entries/i);
 assert.doesNotMatch(moduleSource,/\.upsert\s*\(/);
});
