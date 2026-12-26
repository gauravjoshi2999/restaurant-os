'use strict';
const {harness}=require('./owner_pro_hotel.test.cjs'),test=require('node:test'),assert=require('node:assert/strict');
async function hotel(){
 const fixture=structuredClone(require('./fixtures/owner_pro_hotel_data.json'));
 fixture.guest_service_inbox={food:[{id:'food',status:'ready',items:[{quantity:1,item_name:'Test meal'}],room_number:'101',quoted_total:320}],assistance:[{id:'checkout',status:'in_progress',service:'checkout'},{id:'water',status:'requested',service:'water'}]};
 const h=harness(fixture);
 const {A}=h;await h.module.load(A.scope());const stay=A.s.hotel.stays.find(x=>x.status==='inhouse');assert.ok(stay);
 const rpc=[];A.rpc=async(name,p)=>{rpc.push([name,p]);return {id:p.p_task,posted:false,status:p.p_action==='accept'?'in_progress':'completed'}};
 return {...h,A,stay,rpc};
}
for(const name of ['h-smart-room-link','h-smart-room-revoke']){
 test(name+' is only available to an eligible active stay',async()=>{
 const {A,state,stay,rpc}=await hotel();await assert.rejects(A.actions[name]({id:'absent'}));
 state.role='housekeeping';state.perms=['hotel_rooms'];await assert.rejects(A.actions[name]({id:stay.id}));assert.equal(rpc.length,0)});
 test(name+' refuses a changed property after confirmation opens',async()=>{
 const {A,state,stay,rpc}=await hotel();await A.actions[name]({id:stay.id});assert.ok(A.confirmed);
 state.key='scope-b';await assert.rejects(A.confirmed.onConfirm());assert.equal(rpc.length,0)});
 test(name+' blocks an expired stay while confirmation is open',async()=>{
 const {A,stay,rpc}=await hotel();await A.actions[name]({id:stay.id});stay.status='checked_out';
 await assert.rejects(A.confirmed.onConfirm());assert.equal(rpc.length,0)});
}
test('food fulfilment requires confirmation and a posted receipt from the server',async()=>{
 const {A,rpc}=await hotel();
 await assert.rejects(A.actions['h-guest-food-next']({id:'food',status:'requested'}));
 await A.actions['h-guest-food-next']({id:'food',status:'ready'});assert.equal(rpc.length,0);
 await assert.rejects(A.confirmed.onConfirm(),/not confirmed/);assert.equal(rpc[0][1].p_expected,'ready');assert.equal(rpc[0][1].p_action,'fulfill');
 assert.equal(rpc[0][1].p_property,A.scope().propertyId);
});
test('a guest checkout request cannot close a stay and water service is non-financial',async()=>{
 const {A,rpc}=await hotel();await assert.rejects(A.actions['h-guest-service-next']({id:'checkout',status:'in_progress'}),/Reception/);
 assert.equal(rpc.length,0);await A.actions['h-guest-service-next']({id:'water',status:'requested'});
 assert.equal(rpc.length,1);assert.equal(rpc[0][0],'bite_guest_assistance_staff_v1');assert.equal(rpc[0][1].p_task,'water');
});test('P092 hotel without restaurant has private guest assistance but no food entry',async()=>{
 const {A,stay,rpc}=await hotel();
 A.s.mode='hotel';A.s.settings.roomService=false;
 const can=A.can.bind(A);
 A.can=permission=>!['cap:room_service','cap:charge_to_room','cap:restaurant_pos'].includes(permission)&&can(permission);
 A.view='room-detail';A.p={id:stay.roomId};
 const room=A.routes[A.view].render();
 assert.ok(room.includes('h-smart-room-link'));
 assert.ok(!room.includes('h-manual-food-open'));
 await A.actions['h-smart-room-link']({id:stay.id});
 assert.ok(A.confirmed);assert.equal(rpc.length,0);
 A.view='hotel-stay';A.p={id:stay.id};
 assert.ok(A.routes[A.view].render().includes('h-smart-room-link'));
 A.view='hotel';A.p={};
 assert.ok(A.routes.hotel.render().includes('h-guest-service-next'));
});
