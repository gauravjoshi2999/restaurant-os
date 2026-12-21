'use strict';
const {harness}=require('./owner_pro_hotel.test.cjs');
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('./fixtures/owner_pro_hotel_data.json');
async function roomBoard(){
 const h=harness(structuredClone(fixture));
 await h.module.load(h.A.scope());
 h.A.reviewReady=key=>key==='hotel';
 h.A.allowed=key=>key==='room-detail';
 return h;
}
test('Owner room shortcuts only carry room identifiers, room numbers and canonical availability',async()=>{
 const {A}=await roomBoard();
 const data=A.deskRooms();
 assert(data.strip.length>0&&data.strip.length<=12);
 for(const row of data.strip){
  assert.deepEqual(Object.keys(row).sort(),['id','number','state']);
  assert(A.s.hotel.rooms.some(r=>r.id===row.id&&r.number===row.number&&r.active!==false));
  assert(['ready','occupied','reserved','cleaning','blocked'].includes(row.state));
 }
 A.allowed=()=>false;
 assert.equal(A.deskRooms().strip.length,0);
});
test('A stale or unauthorized room board is hidden, including on change of property',async()=>{
 const {A,state}=await roomBoard();
 const can=A.can;
 A.can=()=>false;assert.equal(A.deskRooms(),null);
 A.can=can;state.key='other';assert.equal(A.deskRooms(),null);
 state.key='scope-a';A.reviewReady=()=>false;assert.equal(A.deskRooms(),null);
});
