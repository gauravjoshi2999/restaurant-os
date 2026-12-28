/* Canonical-fixture UI acceptance, with no browser/server/backend connection. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-hotel.js'),'utf8'),core=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-core.js'),'utf8');
const n=process.binding('natives'),mod={exports:{}};new Function('exports','module',n['internal/deps/acorn/acorn/dist/acorn'])(mod.exports,mod);const tree=mod.exports.parse(core,{ecmaVersion:'latest'});let helpers;
(function walk(x){if(!x||typeof x!=='object')return;if(x.type==='CallExpression'&&x.callee.object?.name==='Object'&&x.callee.property?.name==='assign'&&x.arguments[0]?.name==='A'&&x.arguments[1]?.type==='ObjectExpression'&&!helpers)helpers=core.slice(x.arguments[1].start,x.arguments[1].end);for(const y of Object.values(x))if(Array.isArray(y))y.forEach(walk);else if(y&&typeof y==='object')walk(y);})(tree);
const expected=['hotel','room-detail','hotel-stay','checkin','family-checkin','reservations','reservation-detail','guest-register','guest-profile','guest-id','guest-bills','hotel-folio','checkout','hotel-invoice','hotel-group','housekeeping','room-service','hotel-history'];
function harness(workspace,access={}){let module;const state={role:'owner',key:'scope-a',perms:null,...access},property={id:workspace.rooms?.[0]?.property_id||'00000000-0000-4000-8000-000000000001',name:'Synthetic QA Hotel',city:'Synthetic',timezone:'Asia/Kolkata',tax_profile:{},role:'owner'},calls=[];const A={s:{settings:{housekeeping:true,roomService:true,businessStart:'11:00'},property},today:'2026-11-30',p:{},view:'hotel',routes:{},actions:{},forms:{},dom:{getElementById(){return null},querySelector(){return null}},ctx:{getAccess:()=>({property}),getUser:()=>({id:'synthetic-owner'})},can(k){if(!k)return true;if(state.role==='owner')return true;if(k==='finance'||k==='perm:folios'||k==='cap:folios')return false;if(k.startsWith('cap:'))return true;if(k==='guestEntry')return true;return state.perms?.includes(k.replace('perm:',''))||false},scope(){return {propertyId:property.id,userId:'synthetic-owner',role:state.role,key:state.key}},current(s){return s.key===state.key},assertCurrent(s){if(!this.current(s))throw Error('stale scope')},route(id,meta,render){this.routes[id]={...meta,render}},on(id,fn,required){this.actions[id]=fn;(this._actionMeta||={})[id]={required}},form(id,fn,required){this.forms[id]=fn;(this._formMeta||={})[id]={required}},refresh(){},async go(id,p={}){this.view=id;this.p=p},close(){},toast(){},modal(o){this.dialog=o},confirm(o){this.confirmed=o},unavailable(t,r){this.dialog={title:t,body:r}},async rpc(name,args){calls.push({name,args});if(name==='bite_owner_pro_hotel_workspace')return structuredClone(workspace);throw Error('Unexpected RPC '+name)},async command(name,payload){calls.push({name,payload});return {id:'confirmed'}},async mutate(key,fn){return fn()},async idempotent(action,payload,fn){return fn(crypto.randomUUID())},invalidate(){},ready(){return true},uid(){return crypto.randomUUID()},copy(){},download(){},print(){},csv(rows){return rows.map(r=>r.join(',')).join('\n')},values(v){return v||{}}};const root={BiteOwnerProfessional:{register(name,fn){assert.equal(name,'hotel');module=fn(A)}},crypto:crypto.webcrypto,URL,addEventListener(){},navigator:{onLine:true}};const context={window:root,console,icons:{document:''},Blob,File:global.File,TextEncoder,structuredClone,URL,URLSearchParams,Intl,Date,setTimeout,clearTimeout};vm.createContext(context);Object.assign(A,vm.runInContext('('+helpers+')',context));A.values=v=>v||{};A.moneyPaise=n=>Number.isSafeInteger(n)?'₹'+(n/100):'—';vm.runInContext(source,context);return {A,module,state,calls,root,property,context};}
module.exports={harness};
async function checkoutCorrections(){
 const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/owner_pro_hotel_data.json'),'utf8'));
 const active=fixture.stays.filter(s=>s.status==='in_house'),s=active[0],peer=active[1],f=fixture.folios.find(x=>x.stay_id===s.id),other=fixture.folios.find(x=>x.stay_id===peer.id);
 Object.assign(s,{day_use:false,arrival:'2026-11-29',departure:'2026-12-01',nightly_rate:1500});
 const rent=fixture.entries.find(x=>x.folio_id===f.id&&x.category==='room'&&x.kind==='charge');
 Object.assign(rent,{amount:3000,service_from:s.arrival,service_to:s.departure,unit_rate:1500});
 const food={...rent,id:crypto.randomUUID(),category:'food',amount:120,description:'Synthetic food retained',source_order_id:crypto.randomUUID()};
 const payment={...rent,id:crypto.randomUUID(),kind:'payment',category:'payment',amount:500,method:'UPI',status:'pending',description:'Synthetic pending UPI'};
 const unrelated={...payment,id:crypto.randomUUID(),folio_id:other.id,description:'Other room pending receipt'};
 fixture.entries=fixture.entries.filter(x=>x.folio_id!==f.id||x.id===rent.id);
 fixture.entries.push(food,payment,unrelated);
 f.totals={charges:3120,paid:0,balance:3120,pending:500,deposit_held:0};
 other.totals.pending=500;
 fixture.checkout_quotes={};
 const h=harness(fixture);await h.module.load(h.A.scope());
 const A=h.A;const before=h.calls.length;
 await A.actions['h-checkout-start']({ids:[s.id]});
 let html=A.routes.checkout.render();
 assert.match(html,/data-act="h-amend"/);assert.match(html,/data-act="h-pending-list"/);
 assert.match(html,/₹3120/);assert.match(html,/₹500/);
 assert.match(html,/type="submit" disabled/);
 await assert.rejects(()=>A.forms['h-checkout']({cash:3120,upi:0,card:0}),/pending receipt|Verify or void/);
 await A.actions['h-pending-list']({id:s.id});
 assert.match(A.dialog.body,/Synthetic pending UPI/);assert.doesNotMatch(A.dialog.body,/Other room pending receipt/);
 assert.match(A.dialog.body,/h-pending-receipt/);
 await assert.rejects(()=>A.actions['h-pending-receipt']({id:s.id,entry:unrelated.id}),/Pending receipt unavailable/);
 await A.actions['h-amend']({id:s.id});assert.match(A.dialog.body,/h-amend-review/);assert.match(A.dialog.body,/2026-12-01/);
 assert.match(A.dialog.body,/1500/);assert.equal(h.calls.length,before,'opening reviews and blocked checkout do not call RPC');
 const originalRpc=A.rpc;
 A.rpc=async(name,args)=>{if(name==='bite_owner_pro_hotel_quote'){h.calls.push({name,args});return {total:1500,hash:'synthetic-review-only'};}return originalRpc.call(A,name,args);};
 await A.forms['h-amend-review']({id:s.id,arrival:s.arrival,departure:'2026-11-30',arrivalTime:A.s.hotel.stays.find(x=>x.id===s.id).arrivalTime,departureTime:A.s.hotel.stays.find(x=>x.id===s.id).departureTime,rate:'1500',reason:'Owner agreed unused night removed'});
 assert.equal(h.calls.at(-1).args.p_payload.stay_id,s.id);assert.equal(h.calls.at(-1).args.p_payload.departure,'2026-11-30');
 assert.match(A.confirmed.body,/₹1500/);assert.match(A.confirmed.body,/refund नहीं/);
 assert.equal(h.calls.filter(x=>x.name==='bite_owner_pro_hotel_command').length,0);
 // Read-only projection of the reviewed amendment and verified receipt; no real write.
 A.s.hotel.checkout.cash=3120;A.s.hotel.checkout.reference='old draft reference';A.s.hotel.checkout.method='upi';
 Object.assign(s,{departure:'2026-11-30',owner_pro_version:s.owner_pro_version+1});rent.amount=1500;rent.service_to=s.departure;payment.status='confirmed';
 f.totals={charges:1620,paid:500,balance:1120,pending:0,deposit_held:0};
 await h.module.load(A.scope());html=A.routes.checkout.render();
 assert.match(html,/₹1620/);assert.match(html,/₹1120/);assert.match(html,/₹120/);assert.doesNotMatch(html,/data-act="h-pending-list"/);
 assert.doesNotMatch(html,/type="submit" disabled/);assert.equal(A.s.hotel.checkout.cash,1120);assert.equal(A.s.hotel.checkout.method,'cash');assert.equal(A.s.hotel.checkout.reference,undefined);
 // A selected second room with a pending receipt must still block group checkout.
 await A.actions['h-checkout-start']({ids:[s.id,peer.id]});assert.match(A.routes.checkout.render(),/type="submit" disabled/);
 await assert.rejects(()=>A.forms['h-checkout']({cash:0}),/pending receipt|Verify or void/);
 // Manager/reception with folio/check-out but without stay amendment or receipt verification.
 h.state.role='manager';const priorCan=A.can;A.can=k=>['perm:payment_verify','perm:stay_manage'].includes(k)?false:k==='cap:folios'||k==='perm:folios'||k==='perm:checkout'?true:priorCan.call(A,k);
 await A.actions['h-checkout-start']({ids:[peer.id]});html=A.routes.checkout.render();assert.doesNotMatch(html,/data-act="h-amend"/);assert.match(html,/data-act="h-pending-list"/);
 await A.actions['h-pending-list']({id:peer.id});assert.doesNotMatch(A.dialog.body,/data-act="h-pending-receipt"/);
 await assert.rejects(()=>A.actions['h-pending-receipt']({id:peer.id,entry:unrelated.id}),/अनुमति/);
 assert.equal(h.calls.filter(x=>x.name==='bite_owner_pro_hotel_command'||x.payload).length,0,'no financial writes');
 console.log('PASS checkout corrections: exact room, immutable review, pending receipt isolation, group gate, draft refresh, least privilege, zero writes');
}
if(require.main===module)(async()=>{await checkoutCorrections();if(process.env.BITE_CHECKOUT_ONLY==='1')return;const empty={rooms:[],guests:[],stays:[],folios:[],entries:[],groups:[],tasks:[],show_housekeeping:true};let h=harness(empty);assert.deepEqual(Object.keys(h.A.routes),expected);await h.module.load(h.A.scope());for(const id of expected){h.A.view=id;h.A.p={};const html=h.A.routes[id].render();assert.equal(typeof html,'string',id);assert(!/undefined|NaN/.test(html),id+' has unresolved display');}console.log('PASS all 18 routes render verified empty records');assert(!/A\.(post|save|log|recordSale)\s*\(/.test(source));assert(!/localStorage|sessionStorage/.test(source));assert(!h.A.actions['h-demo-id']&&!h.A.actions['h-clock-change']);console.log('PASS no browser-ledger/demonstration business effects');
assert.match(source,/if\(el\.name==='isOci'\)d\.isOci=el\.checked===true/,'OCI can be explicitly unchecked after a prior checked state');
assert.match(source,/field\('चेक-इन तारीख','arrival'/,'Arrival date must not be labelled as time');
assert.match(source,/field\('चेकआउट तारीख','departure'/,'Departure date must not be labelled as time');
assert.match(source,/visits\.find\(s=>s\.registration\?\.id_front&&s\.registration\?\.id_back\)/,'Use a complete existing private ID pair for repeat guests');
assert.match(source,/h-checkin-id-view/,'Returning guest gets authorized private ID review');
console.log('PASS OCI toggle, date labels and returning guest private ID review guards');assert.match(source,/actionHotel\('h-id-file'[\s\S]*?finally\{\s*el\.value='';/,'ID photo input must clear after success or failure so the same camera file can be retried');console.log('PASS ID photo picker allows same-file retry after a failed preparation');
const fixturePath=path.join(__dirname,'fixtures/owner_pro_hotel_data.json');if(fs.existsSync(fixturePath)){const fixture=JSON.parse(fs.readFileSync(fixturePath,'utf8'));h=harness(fixture);await h.module.load(h.A.scope());
 const unchanged=h.A.s.hotel.stays.find(stay=>stay.status==='inhouse');
 assert(unchanged,'fixture must include an occupied stay');
 await h.A.actions['h-booking-new']({});
 assert.doesNotMatch(h.A.dialog.body,/external_booking|bookingReference/);
 await h.A.actions['h-group-booking-new']({});
 assert.doesNotMatch(h.A.dialog.body,/external_booking|bookingReference/);
 await assert.rejects(()=>h.A.forms['h-group-booking-save']({name:'Synthetic QA Guest',phone:'9876543210',city:'Synthetic address',country:'India',arrival:'2026-12-10',departure:'2026-12-12',arrivalTime:'12:00',departureTime:'11:00',source:'external_booking',bookingReference:'Synthetic OTA'}),/booking source|बुकिंग का स्रोत/);
 h=harness({...fixture,manual_ota_reference:true});await h.module.load(h.A.scope());
 await h.A.actions['h-booking-new']({});
 assert.match(h.A.dialog.body,/external_booking/);
 await h.A.actions['h-group-booking-new']({});
 assert.match(h.A.dialog.body,/external_booking/);
 const beforeOta=h.calls.length;
 await assert.rejects(()=>h.A.forms['h-booking-save']({id:'',name:'Synthetic guest',phone:'7777777771',city:'Synthetic',source:'external_booking',notes:'',roomId:h.A.s.hotel.rooms[0].id,arrival:'2026-11-30',departure:'2026-12-01',arrivalTime:'12:00',departureTime:'11:00',rate:'1000',adults:'1',children:'0',advance:'0',method:'cash'}),/OTA|संदर्भ/);
 assert.equal(h.calls.length,beforeOta);
 console.log('PASS P028 manual external booking is exposed and missing reference fails before RPC');
 const priorCalls=h.calls.length;
 await assert.rejects(()=>h.A.forms['h-amend-review']({id:unchanged.id,arrival:unchanged.arrival,departure:unchanged.departure,
  arrivalTime:unchanged.arrivalTime,departureTime:unchanged.departureTime,rate:(unchanged.rate/100).toFixed(2),reason:'Unchanged extension'}),
  /बदलाव करें|Change a date/);
 assert.equal(h.calls.length,priorCalls,'unchanged terms must not request a quote or a write');
 console.log('PASS L050 unchanged stay terms are refused before the RPC');
const hs=h.A.s.hotel,s=hs.stays.find(s=>s.status==='inhouse'),g=hs.guests[0];for(const id of expected){h.A.view=id;h.A.p=id==='hotel-invoice'?{ids:[s.id]}:id==='guest-profile'||id==='guest-id'?{id:g.id}:id==='room-detail'?{id:hs.rooms[0].id}:id==='hotel-group'?{id:hs.groups[0]?.id}:id==='reservation-detail'?{id:hs.stays.find(s=>s.status==='reserved')?.id}:{id:s.id};const html=h.A.routes[id].render();assert.equal(typeof html,'string');assert(!/undefined|NaN/.test(html),id+' has unresolved values');}console.log('PASS all 18 routes render synthetic canonical workspace');assert.equal(h.A.hotelRooms().every(r=>r.roomId.includes('-')&&r.stayId.includes('-')&&r.folioId.includes('-')),true);console.log('PASS room POS hook preserves actual UUID identities');const notices=h.module.notices();assert(notices.length>0);assert(notices.every(n=>n.id&&n.title&&n.body&&n.route&&n.params.id&&['guest-arrival','guest-checkout'].includes(n.kind)));console.log('PASS hotel notice projection uses current due stays and exact detail targets');await h.A.actions['h-history-add']({});assert(h.A.dialog.body.includes('h-history-save'));await h.A.forms['h-history-save']({name:'Synthetic historical guest',phone:'',roomNumber:'Old 901',people:'2',arrival:'2026-11-01',departure:'2026-11-02',amount:'1000',received:'700',receivedDate:'2026-11-02',method:'upi',reason:'Original register record',idLast4:'1234'});assert(h.A.confirmed);console.log('PASS old register entry opens complete review without creating a live stay');
await h.A.actions['h-payment']({id:s.id});assert(h.A.dialog.body.includes('h-payment-save'));const reserved=hs.stays.find(x=>x.status==='reserved');await h.A.actions['h-payment']({id:reserved.id});assert(h.A.dialog.body.includes('max="1000"'));await h.A.forms['h-payment-save']({id:reserved.id,amount:'1000',method:'cash',payer:'main'});assert(h.A.confirmed);console.log('PASS reserved booking accepts advance against quote before rent charge exists');await h.A.actions['h-invoice']({ids:[s.id]});assert(h.A.routes['hotel-invoice'].render().includes('Proforma'));h.state.role='receptionist';h.state.perms=['guest_entry','reservation_entry','checkin','hotel_rooms','guest_register','reservations'];await assert.rejects(()=>h.A.forms['h-payment-save']({id:s.id,amount:1,method:'cash'}),/अनुमति/);await assert.rejects(()=>h.A.actions['h-invoice-print']({}),/Folio access/);console.log('PASS stale financial callbacks reject revoked reception access');h.A.view='hotel';h.A.p={};const readonly=h.A.routes.hotel.render();assert(!/data-act="h-open-folio"/.test(readonly));console.log('PASS entry-only rendering removes folio action');h.state.perms.push('stay_manage');reserved.totals=null;await h.A.actions['h-cancel']({id:reserved.id});assert(h.A.dialog.body.includes('h-cancel-save')&&!h.A.dialog.body.includes('name="retain"'));await h.A.forms['h-cancel-save']({id:reserved.id,reason:'Wrong booking',status:'cancelled'});assert(h.A.confirmed);console.log('PASS non-finance cancellation offers no financial fields and defers server settlement guard');h.module.clear();assert.equal(h.A.s.hotel.stays.length,0);assert.equal(h.A.hotelRooms().length,0);assert.equal(h.module.notices().length,0);console.log('PASS scope clear drops all hotel / POS targets');}
console.log(JSON.stringify({suite:'owner-professional-hotel-ui',status:'passed',routes:expected.length}));})().catch(e=>{console.error(e.stack);process.exitCode=1});
