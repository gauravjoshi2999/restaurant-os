'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const {create}=require('../assets/owner-stock-safe-save.js');
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'];
const p={restaurant_id:ids[0],inventory_item_id:ids[1],created_by:ids[2],movement_type:'adjustment_in',quantity:2,movement_date:'2026-12-03',unit_cost:null,expiry_date:null,reference:null,notes:'Synthetic test'};
function setup(){
 const cache=new Map(),rows=new Map(),inserts=[];
 let fault='none',current=true,storageFailure=false;
 const storage={getItem:k=>cache.get(k)??null,setItem(k,v){if(storageFailure)throw Error('quota');cache.set(k,v)},removeItem:k=>cache.delete(k)};
 const client={from(table){assert.equal(table,'restaurant_stock_movements');const f={};return {
  async insert(row){inserts.push({...row});if(fault==='reject')return {error:{code:'23514'}};
   if(fault==='unknown')throw Error('no connection');
   if(rows.has(row.id))return {error:{code:'23505'}};
   rows.set(row.id,{...row});if(fault==='lost')throw Error('lost response');return {error:null}},
  select(){return this},eq(k,v){f[k]=v;return this},async maybeSingle(){if(fault==='unknown'||fault==='lost')throw Error('offline');
   const row=rows.get(f.id);return {error:null,data:row&&row.restaurant_id===f.restaurant_id&&row.created_by===f.created_by?row:null}}
 } }};
 const newAPI=()=>create({storage,crypto:webcrypto});
 const submit=(api,payload=p,allowNew=true)=>api.save({client,payload,stillCurrent:()=>current,allowNew});
 return {cache,rows,inserts,storage,newAPI,submit,setFault:v=>fault=v,setCurrent:v=>current=v,setStorageFailure:v=>storageFailure=v};
}
test('P116 committed stock adjustment with lost response is recovered after reload without another INSERT',async()=>{
 const h=setup();h.setFault('lost');assert.equal((await h.submit(h.newAPI())).ok,false);
 assert.equal(h.rows.size,1);assert.equal(h.cache.size,1);
 h.setFault('none');assert.equal((await h.submit(h.newAPI(),p,false)).ok,true);
 assert.equal(h.rows.size,1);assert.equal(h.inserts.length,1);assert.equal(h.cache.size,0);
});
test('P116 unresolved prior attempt blocks a different amount and retries the exact same ID',async()=>{
 const h=setup();h.setFault('unknown');assert.equal((await h.submit(h.newAPI())).ok,false);
 h.setFault('none');assert.equal((await h.submit(h.newAPI(),{...p,quantity:3})).ok,false);
 assert.equal(h.inserts.length,1);assert.equal((await h.submit(h.newAPI())).ok,true);
 assert.equal(h.rows.size,1);assert.equal(h.inserts[0].id,h.inserts[1].id);
});
test('P116 unavailable retry storage and revoked scope never start an insert',async()=>{
 const h=setup();h.setStorageFailure(true);assert.equal((await h.submit(h.newAPI())).ok,false);
 h.setStorageFailure(false);h.setCurrent(false);assert.equal((await h.submit(h.newAPI())).ok,false);
 assert.equal(h.inserts.length,0);
});
test('P116 a definite first server rejection permits a corrected new movement',async()=>{
 const h=setup();h.setFault('reject');assert.equal((await h.submit(h.newAPI())).ok,false);
 assert.equal(h.cache.size,0);h.setFault('none');assert.equal((await h.submit(h.newAPI(),{...p,quantity:1})).ok,true);
 assert.notEqual(h.inserts[0].id,h.inserts[1].id);
});
test('P116 mismatched recovered record is never accepted or replaced',async()=>{
 const h=setup();h.setFault('lost');await h.submit(h.newAPI());h.setFault('none');
 h.rows.get(h.inserts[0].id).quantity=3;
 assert.equal((await h.submit(h.newAPI())).ok,false);assert.equal(h.inserts.length,1);
});

test('P116 blocked session storage getter fails before any write',async()=>{
 const h=setup();const api=create({getStorage(){throw Error('disabled')},crypto:webcrypto});
 assert.equal((await h.submit(api)).ok,false);assert.equal(h.inserts.length,0);
});
