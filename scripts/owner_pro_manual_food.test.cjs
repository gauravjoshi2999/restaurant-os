/* Synthetic owner/reception UI callbacks; no production writes. */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{harness}=require('./owner_pro_hotel.test.cjs');
const outlet='11111111-1111-4111-8111-111111111111',item='22222222-2222-4222-8222-222222222222',group='33333333-3333-4333-8333-333333333333',choice='44444444-4444-4444-8444-444444444444';
async function setup(){
 const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/owner_pro_hotel_data.json'),'utf8'));fixture.guest_service_inbox={food:[],assistance:[]};
 const h=harness(fixture,{role:'receptionist',perms:['hotel_rooms','checkin','guest_entry']});const A=h.A;A.s.uiLanguage='en';A._modalSequence=0;A.modal=o=>{A._modalSequence++;A.dialog=o;};A.close=()=>{A._modalSequence++;A.dialog=null;};A.manualFoodPermission=()=>A.can('perm:hotel_rooms')&&A.can('perm:checkin')&&h.state.role==='receptionist';A.manualFoodPending=()=>null;
 const calls=[];let submitted;A.manualFoodSend=async p=>{submitted=p;return {id:'request',status:'requested',posted:false};};
 const rpc=A.rpc.bind(A);A.rpc=async(n,args)=>{if(n==='bite_guest_food_manual_menu_v1'){calls.push(n);return {outlets:[{id:outlet,name:'Synthetic restaurant',menu:[{id:item,name:'Chai',price:20,option_groups:[{id:group,name:'Size',min_select:1,max_select:1,choices:[{id:choice,name:'Cup',price_delta:0}]}]}]}]};}if(n==='bite_guest_food_manual_quote_v1'){calls.push(n);assert.equal(args.p_lines[0].quantity,2);assert.equal(args.p_lines[0].option_choice_ids[0],choice);return {status:'quote_only',food_subtotal:40,quote_token:'a'.repeat(32),lines:[{item_name:'Chai',quantity:2,options:[{name:'Cup'}]}]};}return rpc(n,args);};
 await h.module.load(A.scope());const s=A.s.hotel.stays.find(s=>s.status==='inhouse');assert.ok(s);
 return {...h,A,s,calls,getSubmitted:()=>submitted};
}
test('P102 entry-only reception selects options and quantity, reviews canonical quote and creates only pending request',async()=>{
 const {A,s,calls,getSubmitted}=await setup();assert.equal(A.can('perm:folios'),false);
 A.p={id:s.roomId};assert.match(A.routes['room-detail'].render(),/h-manual-food-open/);
 await A.actions['h-manual-food-open']({id:s.id});assert.match(A.dialog.body,/h-manual-food-pick/);
 await A.forms['h-manual-food-pick']({item});
 await assert.rejects(A.forms['h-manual-food-add']({item,quantity:'2'}),/options/);
 await A.forms['h-manual-food-add']({item,quantity:'2',choices:choice});assert.match(A.dialog.body,/2 × Chai/);
 await A.actions['h-manual-food-quote']({});assert.match(A.dialog.body,/40.00/);assert.match(A.dialog.body,/Cup/);assert.equal(getSubmitted(),undefined);
 await A.actions['h-manual-food-submit']({});const p=getSubmitted();assert.equal(p.stay,s.id);assert.equal(p.restaurant,outlet);assert.equal(p.quoteToken,'a'.repeat(32));assert.deepEqual(calls,['bite_guest_food_manual_menu_v1','bite_guest_food_manual_quote_v1']);
});
test('P102 pre-upgrade, revoked permission, pending attempt and late menu read fail closed',async()=>{
 const {A,s,state,calls}=await setup();
 A.manualFoodPending=()=>({request:'pending'});await assert.rejects(A.actions['h-manual-food-open']({id:s.id}),/previous request/);assert.match(A.routes.hotel.render(),/h-manual-food-retry/);A.manualFoodPending=()=>null;
 state.perms=['hotel_rooms'];await assert.rejects(A.actions['h-manual-food-open']({id:s.id}),/permission/);assert.equal(calls.length,0);state.perms.push('checkin');
 let release;const rpc=A.rpc;A.rpc=async(n,args)=>n==='bite_guest_food_manual_menu_v1'?new Promise(resolve=>release=resolve):rpc(n,args);const pending=A.actions['h-manual-food-open']({id:s.id});A.close();release({outlets:[]});await pending;assert.equal(A.dialog,null);
});

test('P102 cart quantities are editable; changed selection invalidates prior reviewed quote',async()=>{
 const {A,s,getSubmitted}=await setup();
 await A.actions['h-manual-food-open']({id:s.id});
 await A.forms['h-manual-food-pick']({item});
 await A.forms['h-manual-food-add']({item,quantity:'2',choices:choice});
 await A.actions['h-manual-food-quote']({});
 await A.actions['h-manual-food-quantity']({i:0,delta:1});
 assert.match(A.dialog.body,/3 × Chai/);
 await assert.rejects(async()=>A.actions['h-manual-food-submit']({}),/Review current price/);
 assert.equal(getSubmitted(),undefined);
 await A.actions['h-manual-food-quantity']({i:0,delta:-1});
 await A.actions['h-manual-food-quote']({});
 assert.match(A.dialog.body,/2 × Chai/);
 await A.actions['h-manual-food-cart']({});
 await A.actions['h-manual-food-quantity']({i:0,delta:-1});
 await assert.rejects(async()=>A.actions['h-manual-food-quantity']({i:0,delta:-1}),/between 1 and 20/);
 assert.match(A.dialog.body,/1 × Chai/);
 await A.actions['h-manual-food-remove']({i:0});
 assert.match(A.dialog.body,/No items selected/);
});

test('P087 permanent room QR is shown for authorized room, not stale scope or revoked permission',async()=>{
 const {A,s,state}=await setup();A.p={id:s.roomId};
 const html=A.routes['room-detail'].render();
 assert.match(html,/room-qr-card\.html#room-entry=/);
 assert(!/#room=[a-f0-9]{64}/.test(html));
 state.perms=['hotel_rooms'];assert.doesNotMatch(A.routes['room-detail'].render(),/room-qr-card\.html/);
 state.perms.push('checkin');state.key='scope-b';assert.doesNotMatch(A.routes['room-detail'].render(),/room-qr-card\.html/);
});
