/* Disposable PostgreSQL acceptance. Synthetic identifiers/data only. Never production. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
if(!process.env.BITE_QA_PG_MODULE&&process.env.BITE_ALLOW_DISPOSABLE_PG!=='1')throw Error('Set BITE_QA_PG_MODULE or BITE_ALLOW_DISPOSABLE_PG=1 for this disposable local fixture.');
const {Client}=require(process.env.BITE_QA_PG_MODULE||'pg');
const config={host:process.env.PGHOST||'127.0.0.1',port:Number(process.env.PGPORT||5432),user:process.env.PGUSER||'postgres',password:process.env.PGPASSWORD};
if(!['127.0.0.1','localhost','::1'].includes(config.host))throw Error('This fixture only permits disposable loopback PostgreSQL.');
const repo=path.resolve(__dirname,'..'),db='bite_pro_hotel_test',owner='11111111-1111-4111-8111-111111111111',foreignOwner='22222222-2222-4222-8222-222222222222',reception='33333333-3333-4333-8333-333333333333';
if(!/^bite_pro_[a-z0-9_]+_test$/.test(db))throw Error('Invalid disposable database name.');
let c,property,guest,front,back,day,rooms=[];let checks=0;
async function sql(q,args=[]){return (await c.query(q,args)).rows;}
async function api(name,args){return (await sql(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) value`,args))[0].value;}
async function as(user=owner){await c.query('reset role');await sql("select set_config('request.jwt.claim.sub',$1,false)",[user]);await c.query('set role authenticated');}
async function admin(q,args=[]){await c.query('reset role');try{return await sql(q,args);}finally{await c.query('set role authenticated');}}
async function bad(label,fn,pattern){await c.query('savepoint reject');let error;try{await fn();}catch(e){error=e;}await c.query('rollback to savepoint reject');await c.query('release savepoint reject');assert(error,label+' should reject');if(pattern)assert.match(error.message,pattern,label);checks++;console.log('PASS '+label);}
function ok(label,condition=true){assert(condition,label);checks++;console.log('PASS '+label);}
async function cmd(action,payload,id=crypto.randomUUID()){return api('bite_owner_pro_hotel_command',[property,action,payload,id]);}
async function quote(spec){return api('bite_owner_pro_hotel_quote',[property,spec]);}
function spec(room,extra={}){return {mode:'checkin',arrival:day,departure:day,arrival_time:'12:00',departure_time:'18:00',rooms:[{room_id:room,nightly_rate:1000,adults:1,children:0}],...extra};}
function reg(){return {flow_version:3,male:1,female:0,children:0,arrived_from:'Synthetic origin',next_destination:'Synthetic destination',transport:'Other',id_front:front,id_back:back,guest_snapshot:{full_name:'Synthetic Guest',phone:'7777777771',country:'India',address:'Synthetic address',email:'',id_type:'Masked ID',id_last4:'1234'},additional_ids:[]};}
async function book(sp,extra={}){const q=await quote(sp);return cmd('book',{quote:sp,quote_hash:q.hash,guest_id:guest,registration:reg(),...extra});}
(async()=>{const a=new Client({...config,database:'postgres'});await a.connect();await a.query(`drop database if exists ${db} with (force)`);await a.query(`create database ${db}`);await a.end();c=new Client({...config,database:db});await c.connect();await c.query("set timezone='Asia/Kolkata'");const yaml=fs.readFileSync(path.join(repo,'.github/workflows/qa.yml'),'utf8'),part=yaml.slice(yaml.indexOf('psql -v ON_ERROR_STOP=1 -f scripts/universal_owner_pg_fixture.sql'),yaml.indexOf('psql -v ON_ERROR_STOP=1 -f scripts/owner_front_desk_pg_test.sql'));const files=[...part.matchAll(/psql -v ON_ERROR_STOP=1 -f (\S+)/g)].map(x=>x[1]).filter(x=>!x.includes('_test.sql'));files.push('supabase/hotel_historical_receipt_dates.sql','supabase/hotel_historical_overlap_guard.sql','supabase/migrations/20261130021956_owner_professional_hotel_workflows.sql','supabase/hotel_historical_same_day_candidate.sql','supabase/hotel_historical_same_day_professional_candidate.sql','supabase/migrations/20261202115000_owner_group_arrival.sql','supabase/migrations/20261202153000_customer_stay_requests.sql','supabase/migrations/20261202160000_customer_prearrival_identity.sql');for(const file of files){let text=fs.readFileSync(path.join(repo,file),'utf8').replace(/^\\.*$/gm,'').replace(/create role (authenticated|anon) nologin;/gi,(_,r)=>`do $$begin if not exists(select 1 from pg_roles where rolname='${r}') then create role ${r} nologin;end if;end$$;`);try{
 if(file==='supabase/hotel_historical_same_day_professional_candidate.sql'){
  // Model a later, unrelated change outside historical_room. The patch must preserve it.
  const readDef=async()=> (await sql("select pg_get_functiondef('private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)'::regprocedure) value"))[0].value;
  const before=await readDef();
  const guard="Business day is closed; use an authorized correction on an open day";
  assert(before.includes(guard));
  const changed=before.replace(guard,guard+' [synthetic later closing guard]');
  await c.query(changed);
  const actualBefore=await readDef();
  await c.query(text);
  const actualAfter=await readDef();
  const oldSection=text.split('$old$')[1],newSection=text.split('$new$')[1];
  assert.equal(actualBefore.split(oldSection).length,2);
  assert.equal(actualAfter,actualBefore.replace(oldSection,()=>newSection));
  assert(actualAfter.includes('[synthetic later closing guard]'));
  console.log('PASS historical-only patch preserves unrelated later closing guard and function metadata');
 }else await c.query(text);
 }catch(e){throw Error(file+': '+e.message+' '+(e.where||''));}}
await c.query(fs.readFileSync(path.join(repo,'docs/sql/hotel_noop_amendment_candidate.sql'),'utf8'));
await c.query(fs.readFileSync(path.join(repo,'docs/sql/hotel_manual_ota_reference_candidate.sql'),'utf8'));
await c.query(fs.readFileSync(path.join(repo,'docs/sql/hotel_checkin_receivers_candidate.sql'),'utf8'));
// Booking pre check-in on this disposable database only. Mirror the hosted pgcrypto namespace.
await c.query(`create schema if not exists extensions;
do $test$
begin
 if not exists(select from pg_roles where rolname='service_role') then create role service_role nologin; end if;
 if to_regprocedure('extensions.gen_random_bytes(integer)') is null then
  if to_regprocedure('public.gen_random_bytes(integer)') is not null then
    execute 'create function extensions.gen_random_bytes(integer) returns bytea language sql as ''select public.gen_random_bytes($1)''';
  else create extension if not exists pgcrypto schema extensions;end if;
 end if;
end $test$;`);
await c.query(fs.readFileSync(path.join(repo,'docs/sql/bite_precheck_v1.sql'),'utf8'));
await c.query('begin');await as();property=await api('bite_create_property',['Synthetic Owner Professional Hotel','hotel',crypto.randomUUID()]);day=(await sql("select (now() at time zone 'Asia/Kolkata')::date::text as business_date"))[0].business_date;guest=(await api('bite_property_command',[property,'guest_save',{full_name:'Synthetic Guest',phone:'7777777771',address:'Synthetic address',country:'India'},crypto.randomUUID()])).id;for(let n=1;n<=7;n++){rooms.push((await api('bite_property_command',[property,'room_save',{number:String(100+n),room_type:'Synthetic room',floor:'1',nightly_rate:1000,adults:3,children:2},crypto.randomUUID()])).id);}front=crypto.randomUUID();back=crypto.randomUUID();for(const id of [front,back])await admin("insert into public.bite_guest_documents(id,property_id,guest_id,kind,mime_type,byte_size,object_path,status,created_by,completed_at) values($1,$2,$3,'masked_id','image/png',20,$4,'ready',$5,now())",[id,property,guest,property+'/'+guest+'/'+id+'.png',owner]);
await c.query('savepoint checkin_receivers');
assert.equal((await api('bite_owner_pro_hotel_workspace',[property])).named_checkin_receipts,true);
const nextDay=(await sql('select ($1::date+1)::text d',[day]))[0].d;
// The desk must not use a mistaken arrival reversal as a way to discharge debt.
for(const paid of [false,true]){
 await c.query('savepoint mistaken_arrival');
 const r=await book(spec(rooms[0],{departure:nextDay,departure_time:'11:00'}),paid?{advance:{amount:125,method:'Cash',account_note:'Synthetic reception'}}:{});
 const id=r.stays[0].id;
 const state=async()=> (await admin('select status,owner_pro_version as version from public.bite_stays where id=$1',[id]))[0];
 const payload={id,expected_version:(await state()).version,reason:'Wrong room tapped at reception',status:'cancelled',retain:0};
 const key=crypto.randomUUID(),reverse=()=>cmd('cancel',payload,key);
 if(paid){
   await bad('Do not reverse a checked-in room with a real receipt',reverse,/activity|receipt|payment/i);
   assert.equal((await state()).status,'in_house');
 }else{
   const result=await reverse();
   assert.deepEqual(await reverse(),result);
   assert.equal((await state()).status,'cancelled');
   const ledger=await admin("select f.status, count(*) filter(where e.kind='reversal')::int as reversals from public.bite_folios f join public.bite_folio_entries e on e.folio_id=f.id where f.stay_id=$1 group by f.status",[id]);
   assert.equal(ledger[0].status,'settled');assert.ok(ledger[0].reversals>0);
   ok('Same-day mistaken arrival reversed once, retained folio and room charge reversal');
 }
 await c.query('rollback to savepoint mistaken_arrival');await c.query('release savepoint mistaken_arrival');
}
await c.query('savepoint precheck');
{
 const sp=spec(rooms[0],{mode:'reserve',departure:nextDay,departure_time:'11:00'});
 const stay=(await book(sp)).stays[0].id;
 const staff=(action,rev=null)=>api('bite_pc_staff',[property,stay,action,rev,null]);
 assert.equal((await staff('list')).enabled,false);
 await admin("insert into private.bite_pc_enabled values($1,'Synthetic property policy only','Synthetic privacy notice only')",[property]);
 await as(foreignOwner);await bad('P014 unrelated owner denied invitation',()=>staff('issue'));await as();
 const issued=await staff('issue');
 await staff('sent',issued.revision);
 const open=[issued.token,null,null,null,null];
 await bad('P016 direct authenticated guest endpoint denied',()=>api('bite_pc_guest',open));
 await c.query('reset role');await c.query('set role service_role');
 const page=await api('bite_pc_guest',open);
 const {validate}=await import('../supabase/functions/bite-precheck/validation.mjs');
 const input=validate({action:'submit',token:issued.token,revision:page.revision,data:{notice:page.notice,name:'Synthetic Guest',city:'Synthetic address',phone:'7777777771',country:'India',time:'12:00',request:'',companions:[],policy:true,privacy:true,masked:true,idType:'Aadhaar',last4:'1234'}});
 assert.equal((await api('bite_pc_guest',Object.values(input))).submitted,true);
 await bad('single-use invitation refuses replay',()=>api('bite_pc_guest',open));
 await as();
 const revision=async()=> (await staff('list')).rows[stay].revision;
 const submitted=await revision();
 assert.equal((await staff('review',submitted)).data.last4,'1234');
 await bad('unapproved guest cannot prefill',()=>staff('prefill',submitted));
 await staff('approve',submitted);
 const checked=await staff('prefill',await revision());
 assert.equal(checked.data.name,'Synthetic Guest');
 const row=(await admin('select status,owner_pro_version,guest_id from public.bite_stays where id=$1',[stay]))[0];
 assert.equal(row.status,'reserved');assert.equal(row.guest_id,guest);
 const check={...sp,mode:'checkin',stay_id:stay},q=await quote(check);
 const payload={quote:check,quote_hash:q.hash,guest_id:guest,expected_version:row.owner_pro_version,registration:reg()},key=crypto.randomUUID();
 const saved=await cmd('book',payload,key);
 assert.equal(saved.stays[0].id,stay);
 assert.deepEqual(await cmd('book',payload,key),saved);
 assert.equal((await staff('list')).rows[stay],undefined);
 assert.equal((await admin('select status from public.bite_stays where id=$1',[stay]))[0].status,'in_house');
 ok('P014 P016 owner approval leaves room reserved until canonical check-in, retry and revocation');
}
await c.query('rollback to savepoint precheck');
for(const [index,transport] of ['Car','Bike'].entries()){
 const roomSpec=spec(rooms[index],{departure:nextDay,departure_time:'11:00'});
 const receipt={amount:125,method:'Bank Transfer',account_note:'Synthetic Receiver',verified:false};
 const booking=await book(roomSpec,{registration:{...reg(),transport,vehicle_number:''},advance:receipt,security:{...receipt,amount:25}});
 const rows=await admin("select kind,status,account_note,amount::int amount from public.bite_folio_entries where folio_id=$1 and kind in ('deposit_hold','payment') order by kind",[booking.stays[0].folio_id]);
 assert.deepEqual(rows,[{kind:'deposit_hold',status:'pending',account_note:'Synthetic Receiver',amount:25},{kind:'payment',status:'pending',account_note:'Synthetic Receiver',amount:125}]);
 ok(transport+' overnight check-in without plate records advance and refundable deposit separately for named receiver');
}
const splitSpec=spec(rooms[3],{mode:'reserve',departure:nextDay,rooms:[rooms[3],rooms[4]].map(room_id=>({room_id,nightly_rate:1000,adults:1,children:0}))});
const splitQuote=await quote(splitSpec),splitRequest=crypto.randomUUID();
const splitPayload={quote:splitSpec,quote_hash:splitQuote.hash,guest_id:guest,advance:{amount:1200,method:'Bank Transfer',account_note:'Group Receiver',verified:false}};
const splitBooking=await cmd('book',splitPayload,splitRequest);
assert.deepEqual(await cmd('book',splitPayload,splitRequest),splitBooking);
const splitRows=await admin("select amount::int amount,account_note,status from public.bite_folio_entries where folio_id=any($1::uuid[]) and kind='advance' order by amount",[splitBooking.stays.map(x=>x.folio_id)]);
assert.deepEqual(splitRows,[200,1000].map(amount=>({amount,account_note:'Group Receiver',status:'pending'})));
ok('group amount allocated exactly once to its receiver across separate folios');
await c.query('rollback to checkin_receivers');await c.query('release checkin_receivers');
const sp=spec(rooms[0]),q=await quote(sp),payload={quote:sp,quote_hash:q.hash,guest_id:guest,registration:reg(),advance:{amount:300,method:'Cash'},security:{amount:100,method:'Cash'}},rid=crypto.randomUUID();const booked=await cmd('book',payload,rid),sid=booked.stays[0].id,fid=booked.stays[0].folio_id;ok('same-day check-in canonical stay/folio',!!sid&&!!fid);assert.deepEqual(await cmd('book',payload,rid),booked);ok('same request replay returns same result');await bad('changed-payload replay rejected',()=>cmd('book',{...payload,notes:'changed'},rid),/different details/);let ws=await api('bite_owner_pro_hotel_workspace',[property]);let fol=ws.folios.find(x=>x.id===fid);assert.equal(Number(fol.totals.charges),1000);assert.equal(Number(fol.totals.paid),300);assert.equal(Number(fol.totals.deposit_held),100);ok('rent, receipt, deposit remain separate');await bad('actual occupied immediate re-check-in rejected',()=>quote(spec(rooms[0],{arrival_time:'19:00',departure_time:'20:00'})),/occupied|not inspected/);await bad('overlapping same-day reservation rejected',()=>quote({...sp,mode:'reserve',arrival_time:'13:00',departure_time:'14:00'}),/unavailable|overlap/);await quote({...sp,mode:'reserve',arrival_time:'19:00',departure_time:'20:00'});ok('planned later turnover reservation remains quotable');
await require('./owner_pro_stay_boundaries.cjs')({db:c,admin,api,cmd,quote,spec,book,property,rooms,day,stayId:sid,folioId:fid});
await cmd('payment',{folio_id:fid,amount:100,method:'UPI',reference:'synthetic-ref',verified:false});ws=await api('bite_owner_pro_hotel_workspace',[property]);fol=ws.folios.find(x=>x.id===fid);assert.equal(Number(fol.totals.paid),300);assert.equal(Number(fol.totals.pending),100);ok('unverified UPI remains pending');await bad('pending receipt blocks checkout',()=>cmd('checkout',{stay_ids:[sid],expected_balance:700,cash:600,upi:0,card:0,apply_deposit:true}),/pending/);const pending=ws.entries.find(x=>x.folio_id===fid&&x.status==='pending');await api('bite_property_command',[property,'payment_confirm',{folio_id:fid,id:pending.id,reference:'verified-synthetic-bank-ref',description:'Synthetic verified receipt'},crypto.randomUUID()]);
const charge=await cmd('charge_add',{id:sid,folio_id:fid,amount:100,description:'Synthetic extra',reason:'Synthetic requested service'});ok('incidental charge uses canonical ledger',!!charge.id);ws=await api('bite_owner_pro_hotel_workspace',[property]);const added=ws.entries.find(x=>x.id===charge.id);const split=await cmd('payer_split',{folio_id:fid,name:'Synthetic second payer',entry_ids:[charge.id],payment_amount:50});ws=await api('bite_owner_pro_hotel_workspace',[property]);assert.equal(Number(ws.folios.find(x=>x.id===fid).totals.charges),1100);assert.equal(Number(ws.folios.find(x=>x.id===fid).totals.paid),400);assert.equal(ws.payer_allocations.filter(x=>x.payer_id===split.id).length,2);ok('payer split allocates charge and receipt without new sale/receipt');await bad('same charge cannot be allocated twice',()=>cmd('payer_split',{folio_id:fid,name:'Duplicate payer',entry_ids:[charge.id],payment_amount:0}),/already allocated/);
await as(foreignOwner);await bad('other owner cannot read workspace',()=>api('bite_owner_pro_hotel_workspace',[property]),/access denied/);await bad('other owner cannot issue hotel command',()=>cmd('payment',{folio_id:fid,amount:1,method:'Cash'}),/access denied/);await as();await api('bite_save_staff_access',[property,reception,'','receptionist',true,['guest_entry','reservation_entry','checkin']]);await as(reception);let entryWs=await api('bite_owner_pro_hotel_workspace',[property]);assert.equal(entryWs.folios.length,0);assert.equal(entryWs.entries.length,0);ok('entry-only reception sees no folio/ledger');await bad('entry-only reception cannot payment',()=>cmd('payment',{folio_id:fid,amount:1,method:'Cash'}),/permission|allowed|denied/i);// Keep the synthetic stay active through the local test day; CI may run after 18:00 IST.
const recBooked=await book(spec(rooms[1],{departure_time:'23:59'}));ok('entry-only reception can check in without finance',!!recBooked.stays[0].id);await as();
const current=await api('bite_owner_pro_hotel_workspace',[property]);const currentF=current.folios.find(x=>x.id===fid);const balance=Number(currentF.totals.balance);const checkoutPayload={stay_ids:[sid],expected_balance:balance,cash:balance-100,upi:0,card:0,apply_deposit:true,deposit_returned:false,allow_credit:false};const cr=crypto.randomUUID();const out=await cmd('checkout',checkoutPayload,cr);ok('atomic deposit application and checkout',!!out.stays[0].invoice?.number);assert.deepEqual(await cmd('checkout',checkoutPayload,cr),out);ok('checkout retry does not duplicate receipt/invoice');
const issuedState=async()=> (await admin("select f.invoice_number,f.invoice_snapshot,f.status,(select count(*)::int from public.bite_folio_entries where folio_id=f.id) entry_count,(select count(*)::int from public.bite_owner_pro_hotel_events where property_id=f.property_id and entity_id=$2 and kind='checkout') checkout_count from public.bite_folios f where f.id=$1",[fid,sid]))[0];
const issuedBefore=await issuedState();
await bad('new request ID cannot check out the same completed stay',()=>cmd('checkout',checkoutPayload,crypto.randomUUID()),/Checkout selection changed/);
assert.deepEqual(await issuedState(),issuedBefore);assert.equal(issuedBefore.checkout_count,1);ok('new-key checkout retry preserves invoice snapshot, receipt count and checkout event');
ws=await api('bite_owner_pro_hotel_workspace',[property]);assert.equal(Number(ws.folios.find(x=>x.id===fid).totals.balance),0);assert.equal(ws.stays.find(x=>x.id===sid).status,'checked_out');assert.equal(ws.rooms.find(x=>x.id===rooms[0]).housekeeping,'ready');ok('housekeeping OFF makes checked-out room ready');

 // P046: simulate a pre-existing maintenance flag on an active room in the
 // disposable fixture only. Normal room_status must reject blocking occupied rooms.
 await c.query('savepoint p046_maintenance_checkout');
 for(const hk of [false,true]){
  await c.query('savepoint p046_mode');
  await admin("insert into public.bite_property_ui_preferences(property_id,show_housekeeping) values($1,$2) on conflict(property_id) do update set show_housekeeping=excluded.show_housekeeping",[property,hk]);
  const occupied=await book(spec(rooms[4]));
  const st=occupied.stays[0];
  await bad('P046 normal occupied room block denied; housekeeping '+hk,()=>api('bite_property_command',[property,'room_status',{id:rooms[4],status:'blocked',note:'Synthetic occupied maintenance'},crypto.randomUUID()]),/Move guest before blocking|occupied/i);
  await admin("update public.bite_rooms set housekeeping='blocked',status_note='Synthetic pre-existing maintenance' where property_id=$1 and id=$2",[property,rooms[4]]);
  const before=await api('bite_owner_pro_hotel_workspace',[property]);
  const due=Number(before.folios.find(x=>x.id===st.folio_id).totals.balance);
  const request=crypto.randomUUID(),pay={stay_ids:[st.id],expected_balance:due,cash:due,upi:0,card:0,apply_deposit:false,deposit_returned:false,allow_credit:false};
  const closed=await cmd('checkout',pay,request);
  assert(closed.stays[0].invoice?.number);
  assert.deepEqual(await cmd('checkout',pay,request),closed);
  const after=await api('bite_owner_pro_hotel_workspace',[property]);
  assert.equal(after.stays.find(x=>x.id===st.id).status,'checked_out');
  assert.equal(Number(after.folios.find(x=>x.id===st.folio_id).totals.balance),0);
  assert.equal(after.rooms.find(x=>x.id===rooms[4]).housekeeping,'blocked');
  await bad('P046 blocked checkout room cannot be booked; housekeeping '+hk,()=>quote(spec(rooms[4],{arrival_time:'19:00',departure_time:'20:00'})),/unavailable|blocked|maintenance/i);
  ok('P046 maintenance-blocked room remains blocked after checkout and exact retry; housekeeping '+hk);
  await c.query('rollback to p046_mode');await c.query('release p046_mode');
 }
 await c.query('rollback to p046_maintenance_checkout');await c.query('release p046_maintenance_checkout');

const tomorrow=(await sql("select ($1::date+1)::text d",[day]))[0].d,next=(await sql("select ($1::date+2)::text d",[day]))[0].d;const reservation=await book(spec(rooms[2],{mode:'reserve',arrival:tomorrow,departure:next}),{advance:{amount:400,method:'Cash'}});const res=reservation.stays[0];ws=await api('bite_owner_pro_hotel_workspace',[property]);const v=ws.stays.find(x=>x.id===res.id).owner_pro_version;await bad('no-show before arrival cutoff rejected',()=>cmd('cancel',{id:res.id,expected_version:v,status:'noshow',retain:0,reason:'Synthetic no-show',refund_recorded:true}),/cutoff/);const canceled=await cmd('cancel',{id:res.id,expected_version:v,status:'cancelled',retain:100,method:'Cash',reason:'Synthetic cancellation',refund_recorded:true});ok('reserved advance cancellation keeps fee and records refund',!!canceled.invoice?.number);ws=await api('bite_owner_pro_hotel_workspace',[property]);assert.equal(Number(ws.folios.find(x=>x.id===res.folio_id).totals.balance),0);assert.equal(Number(ws.folios.find(x=>x.id===res.folio_id).totals.charges),100);assert.equal(ws.refund_links.filter(x=>x.folio_id===res.folio_id).reduce((n,x)=>n+Number(x.amount),0),300);ok('cancellation conservation: 400 receipt, 100 charge, 300 refund');
await c.query('savepoint additional_guards');
await api('bite_save_staff_access',[property,'55555555-5555-4555-8555-555555555555','','accountant',true,['folios']]);await as('55555555-5555-4555-8555-555555555555');let financeOnly=await api('bite_owner_pro_hotel_workspace',[property]);assert(financeOnly.stays.length>0&&financeOnly.rooms.length>0);assert(financeOnly.guests.every(g=>!('phone'in g)&&!('address'in g)));assert(financeOnly.stays.every(s=>!('registration'in s)));ok('finance-only account receives useful folio labels without private register');await as();
await api('bite_save_staff_access',[property,reception,'','manager',true,['payment_entry','folios']]);await as(reception);const replayID=crypto.randomUUID(),replayPayload={folio_id:recBooked.stays[0].folio_id,amount:10,method:'Cash'};await cmd('payment',replayPayload,replayID);await as();await api('bite_save_staff_access',[property,reception,'','receptionist',true,['guest_entry','reservation_entry','checkin']]);await as(reception);await bad('revoked finance permission blocks old request replay',()=>cmd('payment',replayPayload,replayID),/allowed|permission|denied/i);await as();
ws=await api('bite_owner_pro_hotel_workspace',[property]);const sourceRoom=ws.entries.find(x=>x.folio_id===recBooked.stays[0].folio_id&&x.category==='room'&&x.kind==='charge'),releasePayer=await cmd('payer_split',{folio_id:recBooked.stays[0].folio_id,name:'Synthetic allocation release',entry_ids:[sourceRoom.id],payment_amount:0});await cmd('payer_reset',{folio_id:recBooked.stays[0].folio_id,payer_id:releasePayer.id,reason:'Synthetic reallocation review'});ws=await api('bite_owner_pro_hotel_workspace',[property]);assert(!ws.payers.some(p=>p.id===releasePayer.id));assert(ws.owner_events.some(x=>x.kind==='payer_reset'&&x.before_state.allocations.length));ok('payer release retains audit without rewriting canonical ledger');
await cmd('guest_edit',{id:guest,guest:{full_name:'Synthetic corrected profile',phone:'7777777771',address:'Synthetic address',country:'India'},reason:'Synthetic spelling correction'});ws=await api('bite_owner_pro_hotel_workspace',[property]);assert(ws.owner_events.some(x=>x.kind==='guest_edit'&&x.reason==='Synthetic spelling correction'));assert.equal(ws.stays.find(x=>x.id===sid).registration.guest_snapshot.full_name,'Synthetic Guest');ok('guest profile correction audited and old registration snapshot unchanged');await c.query('rollback to additional_guards');await c.query('release additional_guards');

 {
 // P035: returning guest keeps original stay documents; new front is verified,
 // audited and linked only to a new stay. Storage metadata is synthetic here.
 await c.query('savepoint p035_repeat_guest_id');
 const previousRegistration=(await admin("select registration from public.bite_stays where id=$1",[sid]))[0].registration;
 const previousInvoice=await issuedState();
 const newFront=crypto.randomUUID(),replacementDetails={kind:'masked_id',mime_type:'image/png',byte_size:8,redacted_confirmed:true};
 const beginArgs=[property,guest,newFront,'begin',replacementDetails];
 const started=await api('bite_guest_document_command',beginArgs);
 assert.equal(started.status,'pending');
 assert.deepEqual(await api('bite_guest_document_command',beginArgs),started);
 const repeatSpec=spec(rooms[4],{departure_time:'23:59'}),repeatQuote=await quote(repeatSpec);
 const repeatPayload={quote:repeatSpec,quote_hash:repeatQuote.hash,guest_id:guest,registration:{...reg(),id_front:newFront}};
 const beforeStayCount=(await admin("select count(*)::int n from public.bite_stays where property_id=$1 and guest_id=$2",[property,guest]))[0].n;
 await bad('P035 pending replacement ID cannot create a returning guest stay',()=>cmd('book',repeatPayload),/private ID|verified|document/i);
 assert.equal((await admin("select count(*)::int n from public.bite_stays where property_id=$1 and guest_id=$2",[property,guest]))[0].n,beforeStayCount);
 await bad('P035 finish without private upload is denied',()=>api('bite_guest_document_command',[property,guest,newFront,'finish',{}]),/upload|confirm/i);
 await sql("select set_config('storage.operation','object.upload',true)");
 await sql("insert into storage.objects(bucket_id,name,metadata,owner_id) values('bite-guest-documents',$1,$2,$3)",[started.object_path,{size:8,mimetype:'image/png'},owner]);
 const finishArgs=[property,guest,newFront,'finish',{}],finished=await api('bite_guest_document_command',finishArgs);
 assert.equal(finished.status,'ready');assert.deepEqual(await api('bite_guest_document_command',finishArgs),finished);
 assert.equal((await admin("select count(*)::int n from public.bite_property_audit where property_id=$1 and entity_id=$2 and action='guest_document_complete'",[property,newFront]))[0].n,1);
 ok('P035 replacement private copy completion is audited exactly once on retry');
 const repeatKey=crypto.randomUUID(),repeat=await cmd('book',repeatPayload,repeatKey);
 assert.deepEqual(await cmd('book',repeatPayload,repeatKey),repeat);
 const repeated=(await admin("select guest_id,registration from public.bite_stays where id=$1",[repeat.stays[0].id]))[0];
 assert.equal(repeated.guest_id,guest);assert.equal(repeated.registration.id_front,newFront);assert.equal(repeated.registration.id_back,back);
 assert.deepEqual((await admin("select registration from public.bite_stays where id=$1",[sid]))[0].registration,previousRegistration);
 assert.deepEqual(await issuedState(),previousInvoice);
 const copies=await api('bite_guest_document_list',[property,guest]);
 for(const id of [front,back,newFront])assert(copies.some(row=>row.id===id&&row.status==='ready'));
 assert.equal((await admin("select count(*)::int n from public.bite_stays where property_id=$1 and guest_id=$2",[property,guest]))[0].n,beforeStayCount+1);
 ok('P035 repeat stay links new front and existing back, keeps previous registration, invoice and private copies');
 await as(foreignOwner);await bad('P035 foreign owner cannot list replacement private document',()=>api('bite_guest_document_list',[property,guest]),/denied/i);await as();
 await c.query('rollback to p035_repeat_guest_id');await c.query('release p035_repeat_guest_id');
 }

// Corrections preserve original entries, and room moves preserve used-night history.
await c.query('savepoint tax_parity');await admin("update public.bite_properties set tax_profile=jsonb_build_object('reviewed',true,'gstin','SYNTHETIC-QA','room_rate',7,'incidental_rate',0) where id=$1",[property]);const taxSpec=spec(rooms[6],{mode:'reserve',arrival:tomorrow,departure:tomorrow});const taxQuote=await quote(taxSpec);assert.equal(Number(taxQuote.total),1070);const taxBooking=await book(taxSpec);await admin("update public.bite_properties set tax_profile=jsonb_set(tax_profile,'{room_rate}','18') where id=$1",[property]);const keepTax=await quote({...taxSpec,mode:'amend',stay_id:taxBooking.stays[0].id});assert.equal(Number(keepTax.total),1070);await cmd('payment',{folio_id:taxBooking.stays[0].folio_id,amount:1070,method:'Cash'});await bad('day-use advance cannot exceed captured agreed quote',()=>cmd('payment',{folio_id:taxBooking.stays[0].folio_id,amount:1,method:'Cash'}),/exceeds/);ok('configured 7 percent room tax preserved after later property tax change');await c.query('rollback to tax_parity');await c.query('release tax_parity');
await c.query('savepoint correction_scenario');ws=await api('bite_owner_pro_hotel_workspace',[property]);const rs=ws.stays.find(x=>x.id===recBooked.stays[0].id);const amendSpec=spec(rooms[1],{mode:'amend',departure_time:'23:59',stay_id:rs.id,rooms:[{room_id:rooms[1],nightly_rate:1200,adults:1,children:0}]});const aq=await quote(amendSpec);await cmd('stay_amend',{id:rs.id,expected_version:rs.owner_pro_version,quote:amendSpec,quote_hash:aq.hash,reason:'Synthetic agreed rent correction'});ws=await api('bite_owner_pro_hotel_workspace',[property]);const rfolio=ws.folios.find(x=>x.stay_id===rs.id);assert.equal(Number(rfolio.totals.charges),1200);assert(ws.entries.some(x=>x.folio_id===rfolio.id&&x.kind==='charge'&&Number(x.amount)===1000));assert(ws.entries.some(x=>x.folio_id===rfolio.id&&x.kind==='reversal'&&Number(x.amount)===1000));ok('day-use rent correction keeps original and appends reversal/replacement');const live=ws.stays.find(x=>x.id===rs.id),moveSpec=spec(rooms[2],{mode:'amend',departure_time:'23:59',stay_id:rs.id,move:true,rooms:[{room_id:rooms[2],nightly_rate:1500,adults:1,children:0}]});const mq=await quote(moveSpec);await cmd('room_move',{id:rs.id,expected_version:live.owner_pro_version,quote:moveSpec,quote_hash:mq.hash,reason:'Synthetic room transfer'});ws=await api('bite_owner_pro_hotel_workspace',[property]);assert.equal(ws.stays.find(x=>x.id===rs.id).room_id,rooms[2]);assert.equal(Number(ws.folios.find(x=>x.id===rfolio.id).totals.charges),1500);assert(ws.owner_events.some(x=>x.entity_id===rs.id&&x.kind==='room_move'));ok('room move changes allocation with canonical charge correction and history');await c.query('rollback to correction_scenario');await c.query('release correction_scenario');
await c.query('savepoint overnight_move');const priorArrival=(await sql("select ($1::date-2)::text value",[day]))[0].value;await admin("update public.bite_stays set day_use=false,arrival=$2::date,departure=$3::date,room_tax_rate=7,room_occupied_from=($2::date+time '12:00')at time zone 'Asia/Kolkata',scheduled_arrival_at=($2::date+time '12:00')at time zone 'Asia/Kolkata',expected_checkout_at=($3::date+time '23:59')at time zone 'Asia/Kolkata' where id=$1",[recBooked.stays[0].id,priorArrival,tomorrow]);await admin("update public.bite_folio_entries set amount=3000,tax_amount=210,tax_rate=7,service_from=$2::date,service_to=$3::date,unit_rate=1000,policy_tag=null where folio_id=$1 and kind='charge'and category='room'",[recBooked.stays[0].folio_id,priorArrival,tomorrow]);const segmentSpec=spec(rooms[2],{mode:'amend',stay_id:recBooked.stays[0].id,move:true,arrival:priorArrival,departure:tomorrow,departure_time:'23:59',rooms:[{room_id:rooms[2],nightly_rate:1500,adults:1,children:0}]});const segmentQuote=await quote(segmentSpec);assert.equal(Number(segmentQuote.total),3745);ws=await api('bite_owner_pro_hotel_workspace',[property]);const segmentStay=ws.stays.find(x=>x.id===recBooked.stays[0].id);await cmd('room_move',{id:segmentStay.id,expected_version:segmentStay.owner_pro_version,quote:segmentSpec,quote_hash:segmentQuote.hash,reason:'Synthetic overnight move'});ws=await api('bite_owner_pro_hotel_workspace',[property]);assert.equal(Number(ws.folios.find(x=>x.id===recBooked.stays[0].folio_id).totals.charges),3745);ok('overnight move preserves two used nights and captured tax, reprices only one future night');await c.query('rollback to overnight_move');await c.query('release overnight_move');
await c.query('savepoint departure_move');await admin("update public.bite_stays set day_use=false,arrival=$2::date,departure=$3::date,room_occupied_from=($2::date+time '12:00')at time zone 'Asia/Kolkata',scheduled_arrival_at=($2::date+time '12:00')at time zone 'Asia/Kolkata',expected_checkout_at=($3::date+time '23:59')at time zone 'Asia/Kolkata' where id=$1",[recBooked.stays[0].id,priorArrival,day]);await admin("update public.bite_folio_entries set amount=2000,tax_amount=0,tax_rate=0,service_from=$2::date,service_to=$3::date,unit_rate=1000,policy_tag=null where folio_id=$1 and kind='charge'and category='room'",[recBooked.stays[0].folio_id,priorArrival,day]);const lastDayMove=await quote({...segmentSpec,departure:day});assert.equal(Number(lastDayMove.total),2000);ok('departure-day room move does not invent another overnight charge');await c.query('rollback to departure_move');await c.query('release departure_move');
await c.query('savepoint family_scenario');const companion=crypto.randomUUID(),cf=crypto.randomUUID(),cb=crypto.randomUUID();for(const id of [cf,cb])await admin("insert into public.bite_guest_documents(id,property_id,guest_id,kind,mime_type,byte_size,object_path,status,created_by,completed_at,subject_key) values($1,$2,$3,'masked_id','image/png',20,$4,'ready',$5,now(),$6)",[id,property,guest,property+'/'+guest+'/'+id+'.png',owner,companion]);const party={name:'Synthetic Guest B',subject_key:companion,id_front:cf,id_back:cb},familyReg={...reg(),male:2,additional_ids:[party]};const groupSpec=spec(rooms[3],{rooms:[{room_id:rooms[3],nightly_rate:1000,adults:2,children:0,registration:{...familyReg,family_guest_ids:[party]}},{room_id:rooms[4],nightly_rate:1200,adults:1,children:0,registration:reg()}]});const gq=await quote(groupSpec);const gb=await cmd('book',{quote:groupSpec,quote_hash:gq.hash,guest_id:guest,registration:familyReg,family_name:'Synthetic family',advance:{amount:500,method:'Cash'},security:{amount:100,method:'Cash'}});ok('family check-in allocates rooms atomically',gb.stays.length===2&&!!gb.group_id);const target=gb.stays[0];ws=await api('bite_owner_pro_hotel_workspace',[property]);const due=Number(ws.folios.find(x=>x.id===target.folio_id).totals.balance);const gout=await cmd('checkout',{stay_ids:[target.id],expected_balance:due,cash:0,upi:0,card:0,apply_deposit:true,allow_credit:true,due_date:next,credit_reason:'Synthetic approved guest credit'});ok('selected family room credit checkout issues canonical invoice',Number(gout.stays[0].invoice.credit.amount)===due-100);ws=await api('bite_owner_pro_hotel_workspace',[property]);assert.equal(ws.stays.find(x=>x.id===gb.stays[1].id).status,'in_house');ok('unselected family room remains in house');const recovery=crypto.randomUUID(),recoveryPayload={folio_id:target.folio_id,amount:100,method:'Cash',verified:false};await cmd('payment',recoveryPayload,recovery);await cmd('payment',recoveryPayload,recovery);ws=await api('bite_owner_pro_hotel_workspace',[property]);assert.equal(Number(ws.folios.find(x=>x.id===target.folio_id).totals.balance),due-200);assert.equal(Number(ws.folios.find(x=>x.id===target.folio_id).invoice_snapshot.credit.amount),due-100);ok('credit recovery receipt once and original invoice immutable');await c.query('rollback to family_scenario');await c.query('release family_scenario');


 // Explicit independent V1 scenario tests, not a new feature or production migration.
 // Phone group booking exactly three rooms/two nights, indivisible-per-room
 // allocation (₹14,000) and original advance. All synthetic and rolled back.
 await c.query('savepoint v1_three_room_booking');
 const groupEnd=(await sql("select ($1::date+3)::text d",[day]))[0].d;
 const packageRooms=rooms.slice(3,6),rates=[2333.33,2333.33,2333.34];
 const packageSpec=spec(packageRooms[0],{mode:'reserve',arrival:tomorrow,departure:groupEnd,arrival_time:'12:00',departure_time:'11:00',
  rooms:packageRooms.map((room_id,i)=>({room_id,nightly_rate:rates[i],adults:1,children:0}))});
 const scopeCounts=async()=> (await admin("select (select count(*)::int from public.bite_stays where property_id=$1) stays,(select count(*)::int from public.bite_folios where property_id=$1) folios,(select count(*)::int from public.bite_booking_groups where property_id=$1) groups,(select count(*)::int from public.bite_folio_entries where property_id=$1) entries",[property]))[0];
 const beforePackage=await scopeCounts(),packageQuote=await quote(packageSpec);
 assert.equal(Math.round(Number(packageQuote.total)*100),1400000);
 assert.deepEqual(packageQuote.rooms.map(x=>Math.round(Number(x.quote.total)*100)),[466666,466666,466668]);
 const packagePayload={quote:packageSpec,quote_hash:packageQuote.hash,guest_id:guest,source:'phone',family_name:'Synthetic phone group',advance:{amount:1500,method:'Cash'}};
 const packageRequest=crypto.randomUUID(),packageBooking=await cmd('book',packagePayload,packageRequest);
 assert.ok(packageBooking.group_id);assert.equal(packageBooking.stays.length,3);
 assert.equal(new Set(packageBooking.stays.map(x=>x.id)).size,3);assert.equal(new Set(packageBooking.stays.map(x=>x.folio_id)).size,3);
 assert.deepEqual(await cmd('book',packagePayload,packageRequest),packageBooking);
 const packageIds=packageBooking.stays.map(x=>x.id),packageFolios=packageBooking.stays.map(x=>x.folio_id);
 const packageRows=await admin("select id,room_id,status,group_id,arrival::text,departure::text,booking_source from public.bite_stays where id=any($1::uuid[])",[packageIds]);
 assert.equal(packageRows.length,3);
 assert.ok(packageRows.every(x=>x.status==='reserved'&&x.group_id===packageBooking.group_id&&x.arrival===tomorrow&&x.departure===groupEnd&&x.booking_source==='phone'));
 assert.deepEqual(packageRows.map(x=>x.room_id).sort(),packageRooms.slice().sort());
 const packageEntries=async(kind)=>(await admin("select count(*)::int n,coalesce(sum(amount)*100,0)::bigint::text paise from public.bite_folio_entries where folio_id=any($1::uuid[]) and kind=$2",[packageFolios,kind]))[0];
 assert.deepEqual(await packageEntries('advance'),{n:1,paise:'150000'});
 assert.deepEqual(await packageEntries('charge'),{n:0,paise:'0'});
 const afterPackage=await scopeCounts();assert.deepEqual(afterPackage,{stays:beforePackage.stays+3,folios:beforePackage.folios+3,groups:beforePackage.groups+1,entries:beforePackage.entries+1});
 ok('P011/P022 phone group three rooms two nights exact 1400000 paise and one 150000 paise advance, replay preserves all sources');
 await bad('P014 future reserved room unavailable despite no current occupant',()=>quote(spec(packageRooms[0],{mode:'reserve',arrival:tomorrow,departure:groupEnd})),/unavailable|overlap/i);
 assert.deepEqual(await scopeCounts(),afterPackage);
 const cancelTarget=packageBooking.stays[0],packageWorkspace=await api('bite_owner_pro_hotel_workspace',[property]);
 const cancelVersion=packageWorkspace.stays.find(x=>x.id===cancelTarget.id).owner_pro_version;
 const cancelPayload={id:cancelTarget.id,expected_version:cancelVersion,status:'cancelled',retain:100,method:'Cash',reason:'Synthetic selected room cancelled',refund_recorded:true};
 const cancelRequest=crypto.randomUUID(),cancelResult=await cmd('cancel',cancelPayload,cancelRequest);
 assert.deepEqual(await cmd('cancel',cancelPayload,cancelRequest),cancelResult);
 const remainingPackage=await api('bite_owner_pro_hotel_workspace',[property]);
 assert.equal(remainingPackage.stays.find(x=>x.id===cancelTarget.id).status,'cancelled');
 assert.ok(packageBooking.stays.slice(1).every(x=>remainingPackage.stays.find(y=>y.id===x.id).status==='reserved'));
 assert.equal(Number(remainingPackage.folios.find(x=>x.id===cancelTarget.folio_id).totals.balance),0);
 assert.equal(Number(remainingPackage.folios.find(x=>x.id===cancelTarget.folio_id).totals.charges),100);
 assert.equal(remainingPackage.refund_links.filter(x=>x.folio_id===cancelTarget.folio_id).reduce((n,x)=>n+Number(x.amount),0),1400);
 ok('P018 selected group room cancellation retains 100 and returns 1400 once, other rooms remain reserved');
 await c.query('rollback to v1_three_room_booking');await c.query('release v1_three_room_booking');
 await c.query('savepoint v1_maintenance_quote');
 const maintenanceRoom=rooms[5],maintenanceSpec=spec(maintenanceRoom,{mode:'reserve',arrival:tomorrow,departure:groupEnd});
 const validQuote=await quote(maintenanceSpec);
 const invalidCapacity={...maintenanceSpec,rooms:[{...maintenanceSpec.rooms[0],adults:4}]};
 await bad('P023 adult capacity exceeded at authoritative quote',()=>quote(invalidCapacity),/capacity/i);
 await bad('P023 child capacity exceeded at authoritative quote',()=>quote({...maintenanceSpec,rooms:[{...maintenanceSpec.rooms[0],children:3}]}),/capacity/i);
 await api('bite_property_command',[property,'room_status',{id:maintenanceRoom,status:'blocked',note:'Synthetic maintenance after quote'},crypto.randomUUID()]);
 const blockedBefore=await scopeCounts();
 await bad('P015 confirmed quote cannot book room blocked after review',()=>cmd('book',{quote:maintenanceSpec,quote_hash:validQuote.hash,guest_id:guest,source:'phone',advance:{amount:100,method:'Cash'}}),/unavailable|blocked|maintenance/i);
 assert.deepEqual(await scopeCounts(),blockedBefore);
 ok('P015 stale maintenance quote leaves no stay, folio, group or receipt');
 await c.query('rollback to v1_maintenance_quote');await c.query('release v1_maintenance_quote');
 // P025: actual next-reservation conflict; separate safe move then extension.
 {
 await c.query('savepoint v1_extension_overlap');
 const extendRoom=rooms[4],alternativeRoom=rooms[5];
 const extendBase=spec(extendRoom,{arrival_time:'00:01',departure:tomorrow,departure_time:'11:00'});
 const extendStay=(await book(extendBase,{advance:{amount:300,method:'Cash'}})).stays[0];
 const nextBooking=(await book(spec(extendRoom,{mode:'reserve',arrival:tomorrow,departure:next,arrival_time:'12:00',departure_time:'11:00'}))).stays[0];
 const extBefore=await api('bite_owner_pro_hotel_workspace',[property]);
 const extVersion=extBefore.stays.find(x=>x.id===extendStay.id).owner_pro_version;
 const extSpec={...extendBase,mode:'amend',stay_id:extendStay.id,departure:next};
 const extCounts=await scopeCounts();
 await bad('P025 extending into next reserved interval is denied',()=>quote(extSpec),/unavailable|overlap|reserved/i);
 const denied=await api('bite_owner_pro_hotel_workspace',[property]);
 assert.equal(denied.stays.find(x=>x.id===extendStay.id).owner_pro_version,extVersion);
 assert.deepEqual(denied.folios.find(x=>x.id===extendStay.folio_id).totals,extBefore.folios.find(x=>x.id===extendStay.folio_id).totals);
 assert.deepEqual(await scopeCounts(),extCounts);
 const moveSpec={...extendBase,mode:'amend',move:true,stay_id:extendStay.id,rooms:[{...extendBase.rooms[0],room_id:alternativeRoom}]};
 const moveQuote=await quote(moveSpec);
 await cmd('room_move',{id:extendStay.id,expected_version:extVersion,quote:moveSpec,quote_hash:moveQuote.hash,reason:'Synthetic move to available room'});
 const moved=await api('bite_owner_pro_hotel_workspace',[property]);
 assert.equal(moved.stays.find(x=>x.id===extendStay.id).room_id,alternativeRoom);
 const newSpec={...extSpec,rooms:moveSpec.rooms},newQuote=await quote(newSpec);
 await cmd('stay_amend',{id:extendStay.id,expected_version:moved.stays.find(x=>x.id===extendStay.id).owner_pro_version,quote:newSpec,quote_hash:newQuote.hash,reason:'Synthetic extension after safe move'});
 const extended=await api('bite_owner_pro_hotel_workspace',[property]);
 assert.equal(extended.stays.find(x=>x.id===extendStay.id).departure,next);
 assert.equal(extended.stays.find(x=>x.id===nextBooking.id).status,'reserved');
 assert.equal(extended.stays.find(x=>x.id===nextBooking.id).room_id,extendRoom);
 assert.equal(Number(extended.folios.find(x=>x.id===extendStay.folio_id).totals.paid),300);
 assert.equal(Number(extended.folios.find(x=>x.id===extendStay.folio_id).totals.charges),2000);
 ok('P025 safe move and extension preserve original advance and next reservation');
 await c.query('rollback to v1_extension_overlap');await c.query('release v1_extension_overlap');
 // P028: the current backend records a manual external source and reference,
 // using its existing compliance note. No remote provider integration.
 await c.query('savepoint v1_manual_ota');
 const otaSpec=spec(rooms[5],{mode:'reserve',arrival:tomorrow,departure:next}),otaQuote=await quote(otaSpec);
 const otaNotes='Synthetic external booking note',otaRef='Synthetic OTA / QA-OTA-42',otaKey=crypto.randomUUID();
 const otaPayload={quote:otaSpec,quote_hash:otaQuote.hash,guest_id:guest,source:'external_booking',notes:otaNotes,booking_reference:otaRef};
 const otaBefore=await scopeCounts();
 await bad('P028 missing external reference rejected by server',()=>cmd('book',{...otaPayload,booking_reference:''}),/external booking reference/i);
 await bad('P028 overlong external reference rejected by server',()=>cmd('book',{...otaPayload,booking_reference:'x'.repeat(121)}),/external booking reference/i);
 assert.deepEqual(await scopeCounts(),otaBefore);
 const ota=await cmd('book',otaPayload,otaKey);
 assert.deepEqual(await cmd('book',otaPayload,otaKey),ota);
 const otaRow=(await admin('select booking_source,booking_reference,compliance_note,status from public.bite_stays where property_id=$1 and id=$2',[property,ota.stays[0].id]))[0];
 assert.deepEqual(otaRow,{booking_source:'external_booking',booking_reference:otaRef,compliance_note:otaNotes,status:'reserved'});
 const otaAfter=await scopeCounts();
 assert.equal(otaAfter.stays,otaBefore.stays+1);assert.equal(otaAfter.entries,otaBefore.entries);
 ok('P028 manual OTA source/reference retained exactly, replay creates no extra stay or receipt');
 const dayOta=await book(spec(rooms[4],{mode:'reserve',arrival:tomorrow,departure:tomorrow,arrival_time:'12:00',departure_time:'18:00'}),{source:'external_booking',booking_reference:otaRef,notes:otaNotes});
 assert.equal((await admin('select booking_reference from public.bite_stays where id=$1',[dayOta.stays[0].id]))[0].booking_reference,otaRef);
 ok('P028 day-use external reference also stored by canonical booking');
 await c.query('rollback to v1_manual_ota');await c.query('release v1_manual_ota');
 }


await c.query('savepoint group_arrival');
const gaAcl=(await admin("select has_function_privilege('anon','public.bite_owner_pro_group_arrival(uuid,uuid,jsonb,uuid)','execute') as anonymous,has_function_privilege('authenticated','public.bite_owner_pro_group_arrival(uuid,uuid,jsonb,uuid)','execute') as authenticated"))[0];
assert.deepEqual(gaAcl,{anonymous:false,authenticated:true});

const gaRooms=[];
for(const number of ['QA-GA-1','QA-GA-2']){
 const result=await api('bite_property_command',[property,'room_save',{number,room_type:'Synthetic',nightly_rate:1000,adults:2,children:1},crypto.randomUUID()]);
 gaRooms.push(result.id);
}
const gaBooking=await book(spec(gaRooms[0],{mode:'reserve',departure:tomorrow,departure_time:'11:00',
 rooms:gaRooms.map(room_id=>({room_id,nightly_rate:1000,adults:1,children:0}))}),{advance:{amount:400,method:'Cash'}});
const gaStays=gaBooking.stays.slice().sort((a,b)=>a.room_id.localeCompare(b.room_id));
const gaIds=gaStays.map(x=>x.id),gaFolios=gaStays.map(x=>x.folio_id);
const gaWs=await api('bite_owner_pro_hotel_workspace',[property]);
const gaPayload=Object.fromEntries(gaIds.map(id=>[id,{version:gaWs.stays.find(x=>x.id===id).owner_pro_version,registration:reg()}]));
const gaCall=(payload=gaPayload,request=crypto.randomUUID())=>api('bite_owner_pro_group_arrival',[property,gaBooking.group_id,payload,request]);
await as(foreignOwner);
await bad('another property cannot check in this group',()=>gaCall(),/access denied/);
await as(owner);
await bad('subset cannot confirm the group',()=>gaCall({[gaIds[0]]:gaPayload[gaIds[0]]}),/Group rooms changed/);
const staleGa=structuredClone(gaPayload);staleGa[gaIds[1]].version+=1;
await bad('stale last room rejects entire group',()=>gaCall(staleGa),/Group room or arrival date changed/);
const missingGa=structuredClone(gaPayload);missingGa[gaIds[1]].registration.id_back=null;
await bad('missing ID in final room rolls back earlier room',()=>gaCall(missingGa),/Private ID|Distinct front and back/);
const leftReserved=await admin("select count(*)::int n from public.bite_stays where id=any($1::uuid[]) and status='reserved'",[gaIds]);
assert.equal(leftReserved[0].n,2);
const gaEntries=async(kind)=>(await admin("select count(*)::int n,coalesce(sum(amount),0)::int total from public.bite_folio_entries where folio_id=any($1::uuid[]) and kind=$2",[gaFolios,kind]))[0];
assert.deepEqual(await gaEntries('charge'),{n:0,total:0});
assert.deepEqual(await gaEntries('advance'),{n:1,total:400});

 // Individual arrival must reuse the reserved stay/folio while leaving the
 // other member reserved and the previously received advance untouched.
 await c.query('savepoint v1_partial_arrival');
 const partialStay=gaStays[0],partialOther=gaStays[1];
 const partialSpec=spec(partialStay.room_id,{mode:'checkin',stay_id:partialStay.id,departure:tomorrow,departure_time:'11:00'});
 const partialQuote=await quote(partialSpec),partialPayload={quote:partialSpec,quote_hash:partialQuote.hash,guest_id:guest,registration:reg(),expected_version:gaWs.stays.find(x=>x.id===partialStay.id).owner_pro_version};
 const partialKey=crypto.randomUUID(),partialResult=await cmd('book',partialPayload,partialKey);
 assert.deepEqual(await cmd('book',partialPayload,partialKey),partialResult);
 assert.equal(partialResult.stays[0].id,partialStay.id);assert.equal(partialResult.stays[0].folio_id,partialStay.folio_id);
 const partialRows=await admin("select id,status,group_id from public.bite_stays where id=any($1::uuid[])",[gaIds]);
 assert.equal(partialRows.find(x=>x.id===partialStay.id).status,'in_house');
 assert.equal(partialRows.find(x=>x.id===partialOther.id).status,'reserved');
 assert.ok(partialRows.every(x=>x.group_id===gaBooking.group_id));
 assert.deepEqual(await gaEntries('charge'),{n:1,total:1000});
 assert.deepEqual(await gaEntries('advance'),{n:1,total:400});
 assert.deepEqual(await gaEntries('payment'),{n:0,total:0});
 ok('P019 partial group arrival reuses one stay/folio, other remains reserved, shared advance unchanged');
 await c.query('rollback to v1_partial_arrival');await c.query('release v1_partial_arrival');

const gaRequest=crypto.randomUUID(),gaConfirmed=await gaCall(gaPayload,gaRequest);
assert.equal(gaConfirmed.confirmed,true);
assert.deepEqual(gaConfirmed.stays.map(x=>x.id).sort(),gaIds.slice().sort());
assert.deepEqual(gaConfirmed.stays.map(x=>x.folio_id).sort(),gaFolios.slice().sort());
assert.deepEqual(await gaCall(gaPayload,gaRequest),gaConfirmed);
const gaRows=await admin("select status,register_number from public.bite_stays where id=any($1::uuid[])",[gaIds]);
assert.equal(gaRows.filter(x=>x.status==='in_house').length,2);
assert.equal(new Set(gaRows.map(x=>x.register_number)).size,2);
assert.deepEqual(await gaEntries('charge'),{n:2,total:2000});
assert.deepEqual(await gaEntries('advance'),{n:1,total:400});
assert.deepEqual(await gaEntries('payment'),{n:0,total:0});
await bad('same request with different details is denied',()=>gaCall(staleGa,gaRequest),/different details/);
ok('group transaction preserves stays, folios, register and single existing advance');
await c.query('rollback to group_arrival');await c.query('release group_arrival');
await c.query('savepoint historical_register');const historicDay=(await sql("select ($1::date-5)::text value",[day]))[0].value,historicEnd=(await sql("select ($1::date-4)::text value",[day]))[0].value,oldCounts=(await sql('select (select count(*) from bite_stays)::int stays,(select count(*) from bite_folio_entries)::int entries'))[0],historicalID=crypto.randomUUID(),historicalPayload={record_date:historicDay,departure_date:historicEnd,room_number:'Original 901',customer_name:'Synthetic historical guest',customer_phone:'',guest_count:2,amount:1000,received_amount:700,received_date:historicEnd,payment_method:'UPI',guest_details:{original_serial:'OLD-001',address:'Synthetic old address',id_last4:'1234'},reason:'Synthetic original register transcription'};const historic=await cmd('historical_room',historicalPayload,historicalID);assert.deepEqual(await cmd('historical_room',historicalPayload,historicalID),historic);ws=await api('bite_owner_pro_hotel_workspace',[property]);const hr=ws.historical.find(x=>x.id===historic.id);assert.equal(hr.received_date,historicEnd);assert.equal(Number(hr.received_amount),700);assert.deepEqual((await sql('select (select count(*) from bite_stays)::int stays,(select count(*) from bite_folio_entries)::int entries'))[0],oldCounts);ok('historical room snapshot and receipt date saved once without live stay/folio effects');await bad('overlapping historical room record rejected',()=>cmd('historical_room',{...historicalPayload,room_number:' original 901 ',customer_name:'Other synthetic old guest'}),/H15_ROOM_OVERLAP/);await bad('historical received amount requires actual receipt date',()=>cmd('historical_room',{...historicalPayload,room_number:'Original 902',received_date:null}),/receipt date/);await bad('historical register cannot contain a future checkout',()=>cmd('historical_room',{...historicalPayload,room_number:'Original 903',departure_date:tomorrow}),/completed historical/);const timed={...historicalPayload,departure_date:historicDay,room_number:'Original timed 904',guest_details:{original_serial:'DAY-001',arrival_time:'08:00',departure_time:'11:00'}};const firstTimedRequest=crypto.randomUUID(),firstTimed=await cmd('historical_room',timed,firstTimedRequest);assert.deepEqual(await cmd('historical_room',timed,firstTimedRequest),firstTimed);ws=await api('bite_owner_pro_hotel_workspace',[property]);assert.equal(ws.historical.find(x=>x.id===firstTimed.id).guest_details.departure_time,'11:00');await cmd('historical_room',{...timed,guest_details:{original_serial:'DAY-002',arrival_time:'11:00',departure_time:'14:00'}});await bad('Professional same-day overlap rejected',()=>cmd('historical_room',{...timed,guest_details:{arrival_time:'10:00',departure_time:'12:00'}}),/H15_ROOM_OVERLAP/);await bad('Professional same-day missing actual time rejected',()=>cmd('historical_room',{...timed,guest_details:{arrival_time:'08:00'}}),/actual arrival/);await bad('Professional same-day reversed times rejected',()=>cmd('historical_room',{...timed,guest_details:{arrival_time:'15:00',departure_time:'14:00'}}),/actual arrival/);assert.deepEqual((await sql('select (select count(*) from bite_stays)::int stays,(select count(*) from bite_folio_entries)::int entries'))[0],oldCounts);ok('Professional timed snapshots preserve exact retry without live stays/folios');await as(reception);await bad('entry-only reception cannot create historical financial snapshot',()=>cmd('historical_room',historicalPayload),/Owner|manager|Folio|permission|allowed/i);await as();await c.query('rollback to historical_register');await c.query('release historical_register');
await c.query('savepoint closed_day');await admin("insert into public.bite_property_shift_closings(property_id,shift_date,opening_cash,counted_cash,expected_cash,difference,snapshot,created_by,locked) values($1,((now() at time zone 'Asia/Kolkata')-interval '11 hours')::date,0,0,0,0,'{}',$2,true)",[property,owner]);await bad('locked 11AM business day blocks new receipt',()=>cmd('payment',{folio_id:recBooked.stays[0].folio_id,amount:1,method:'Cash'}),/closed|locked/i);await c.query('rollback to closed_day');await c.query('release closed_day');
// A representative QA-only workspace comes from the real local RPC schema.
await book(spec(rooms[2]),{advance:{amount:200,method:'Cash'}});await book(spec(rooms[3],{mode:'reserve',arrival:tomorrow,departure:next}));await admin("insert into public.bite_property_ui_preferences(property_id,show_housekeeping) values($1,true) on conflict(property_id) do update set show_housekeeping=true",[property]);await api('bite_property_command',[property,'room_status',{id:rooms[5],status:'dirty',note:'Synthetic preparation'},crypto.randomUUID()]);await api('bite_property_command',[property,'room_status',{id:rooms[6],status:'blocked',note:'Synthetic maintenance'},crypto.randomUUID()]);const task=await cmd('task_save',{room_id:rooms[5],title:'Synthetic checkout preparation',priority:'high',note:'Synthetic checklist'});await cmd('task_complete',{id:task.id});await bad('incomplete cleaning checklist rejected',()=>cmd('task_complete',{id:task.id,checklist:{bed:true}}),/checklist/);await cmd('task_complete',{id:task.id,checklist:{bed:true,bath:true,amenities:true,inspection:true}});ws=await api('bite_owner_pro_hotel_workspace',[property]);assert.equal(ws.rooms.find(x=>x.id===rooms[5]).housekeeping,'cleaning');ok('cleaning completion requires supervisor readiness');

const onlineType='Synthetic online room type';
const onlineRoom=(await api('bite_property_command',[property,'room_save',{
 number:'WEB-01',room_type:onlineType,nightly_rate:1450,adults:2,children:1
},crypto.randomUUID()])).id;
const onlineDates=(await sql("select ($1::date+25)::text arrival, ($1::date+27)::text departure",[day]))[0];
const onlineSearch=[onlineDates.arrival,onlineDates.departure,2,1];
assert.deepEqual(await api('bite_public_stay_availability',onlineSearch),[]);
await api('bite_owner_publish_room_type',[property,onlineType,1200]);
await c.query('set local role anon');
const offers=await api('bite_public_stay_availability',onlineSearch);
assert.deepEqual(offers.map(x=>[x.property_id,x.room_type,Number(x.nightly_rate)]),[[property,onlineType,1200]]);
assert.deepEqual(Object.keys(offers[0]).sort(),['address','name','nightly_rate','property_id','room_type']);
await bad('anonymous stay search cannot enumerate private rooms or submit',()=>api('bite_customer_stay_requests',[]),/permission denied/i);
await as(foreignOwner);
const onlineKey=crypto.randomUUID();
const requestArgs=[onlineKey,property,onlineType,...onlineSearch,'Synthetic Online Guest','+91 77777 77770',1200];
await bad('client cannot choose a different rate',()=>api('bite_customer_stay_request',[...requestArgs.slice(0,-1),1]),/rate changed/);
const requestId=await api('bite_customer_stay_request',requestArgs);
assert.equal(await api('bite_customer_stay_request',requestArgs),requestId);
await bad('identical pending request blocked across fresh request keys',
 ()=>api('bite_customer_stay_request',[crypto.randomUUID(),...requestArgs.slice(1)]),/already pending/);
assert.equal((await api('bite_customer_stay_requests',[]))[0].status,'pending');
await bad('another property owner cannot list this property requests',()=>api('bite_owner_stay_requests',[property]),/access denied/);
await bad('another property owner cannot confirm this property request',()=>api('bite_owner_decide_stay_request',[property,requestId,true]),/access denied/);
await as(reception);
assert.deepEqual(await api('bite_customer_stay_requests',[]),[]);
await bad('different customer cannot withdraw the request',()=>api('bite_customer_withdraw_stay_request',[requestId]),/unavailable/);
await bad('staff cannot publish listing',()=>api('bite_owner_publish_room_type',[property,onlineType,1200]),/Only the property owner/);
const secondRequest=await api('bite_customer_stay_request',[crypto.randomUUID(),...requestArgs.slice(1,7),'Synthetic Second Guest','7777777769',1200]);
await as();
assert.equal((await api('bite_owner_stay_requests',[property])).requests.length,2);
const onlineStay=await api('bite_owner_decide_stay_request',[property,requestId,true]);
assert.equal(await api('bite_owner_decide_stay_request',[property,requestId,true]),onlineStay);
assert.deepEqual(await api('bite_public_stay_availability',onlineSearch),[]);
await bad('overlapping online request cannot create a second booking',()=>api('bite_owner_decide_stay_request',[property,secondRequest,true]),/still available/);
const stayRows=await admin('select id,room_id,nightly_rate,booking_reference,status from public.bite_stays where id=$1',[onlineStay]);
assert.deepEqual(stayRows.map(s=>[s.room_id,Number(s.nightly_rate),s.booking_reference,s.status]),
 [[onlineRoom,1200,'BITE-'+requestId,'reserved']]);
assert.equal((await admin("select count(*)::int count from public.bite_folio_entries e join public.bite_folios f on f.id=e.folio_id where f.stay_id=$1",[onlineStay]))[0].count,0);
await api('bite_owner_decide_stay_request',[property,secondRequest,false]);
await as(foreignOwner);
const myOnline=(await api('bite_customer_stay_requests',[]))[0];
assert.equal(myOnline.status,'confirmed');
assert.equal(Number(myOnline.confirmed_total),2400);
assert.equal(myOnline.stay_id,undefined);
await bad('confirmed request cannot be withdrawn',()=>api('bite_customer_withdraw_stay_request',[requestId]),/unavailable/);
await as(reception);
assert.equal((await api('bite_customer_stay_requests',[]))[0].status,'declined');
const withdrawDates=[onlineDates.departure,(await sql("select ($1::date+1)::text date",[onlineDates.departure]))[0].date];
const withdrawId=await api('bite_customer_stay_request',[crypto.randomUUID(),property,onlineType,...withdrawDates,1,0,'Synthetic Withdraw Guest','7777777768',1200]);
await api('bite_customer_withdraw_stay_request',[withdrawId]);
await api('bite_customer_withdraw_stay_request',[withdrawId]);
assert.equal((await api('bite_customer_stay_requests',[])).find(r=>r.id===withdrawId).status,'withdrawn');
await as();

const identity=(action,side=null,mime=null,bytes=null,consent=false)=>
 api('bite_customer_prearrival_identity',[requestId,action,side,mime,bytes,consent]);
const reviewIdentity=accept=>api('bite_owner_prearrival_identity',[property,onlineStay,accept]);
await as(reception);
await bad('other customer cannot access confirmed booking ID slots',()=>identity('status'),/unavailable/);
await as(foreignOwner);
await bad('customer cannot review their own ID as hotel',()=>reviewIdentity(true),/permission required/);
await bad('ID upload without consent is denied',()=>identity('begin','front','image/jpeg',321),/confirm consent/);
const copies=[];
for(const side of ['front','back']){
 const slot=await identity('begin',side,'image/jpeg',321,true);
 assert.equal((await identity('begin',side,'image/jpeg',321,true)).object_path,slot.object_path);
 await bad('customer cannot finish before verified storage metadata',()=>identity('finish',side),/verify the upload/);
 await sql("select set_config('storage.operation','object.upload',true)");
 await sql("insert into storage.objects(bucket_id,name,metadata,owner_id) values('bite-guest-documents',$1,$2,$3)",
  [slot.object_path,{size:321,mimetype:'image/jpeg'},foreignOwner]);
 assert.equal((await identity('finish',side)).submitted,true);
 assert.equal((await identity('finish',side)).submitted,true);
 copies.push(slot.object_path);
}
await sql("select set_config('storage.operation','object.get_authenticated',true)");
assert.deepEqual(await sql("select name from storage.objects where name=any($1)",[copies]),[]);
await as(reception);
await sql("select set_config('storage.operation','object.upload',true)");
await bad('different user cannot write the issued private ID path',
 ()=>sql("insert into storage.objects(bucket_id,name,metadata,owner_id) values('bite-guest-documents',$1,$2,$3)",
 [copies[0],{size:321,mimetype:'image/jpeg'},reception]),/row-level security/);
await as();
const preview=await reviewIdentity(false);
assert.equal(preview.length,2);
assert.deepEqual(new Set(preview.map(x=>x.path)),new Set(copies));
assert.deepEqual((await admin("select distinct status from public.bite_guest_documents where object_path=any($1)",[copies])).map(x=>x.status),['pending']);
await sql("select set_config('storage.operation','object.sign',true)");
assert.deepEqual(await sql("select name from storage.objects where name=any($1)",[copies]),[]);
await sql("select set_config('storage.operation','object.get_authenticated',true)");
assert.deepEqual(await sql("select name from storage.objects where name=any($1)",[copies]),[]);
const onlineGuest=(await admin('select guest_id from public.bite_stays where id=$1',[onlineStay]))[0].guest_id;
const readArgs=[property,onlineGuest,preview[0].id];
assert.equal((await api('bite_guest_document_read',readArgs)).prearrival_review,true);
assert.equal(await api('bite_prearrival_document_authorized',readArgs),true);
await as(foreignOwner);
assert.equal(await api('bite_prearrival_document_authorized',readArgs),false);
await bad('customer cannot use staff proxy for a submitted copy',
 ()=>api('bite_guest_document_read',readArgs),/access denied/);
await as();
assert.deepEqual(await reviewIdentity(true),preview);
assert.deepEqual(await reviewIdentity(true),preview);
assert.deepEqual((await admin("select distinct status from public.bite_guest_documents where object_path=any($1)",[copies])).map(x=>x.status),['ready']);
assert.equal((await admin("select count(*)::int count from public.bite_property_audit where action='prearrival_id_reviewed' and entity_id=any($1)",
 [preview.map(x=>x.id)]))[0].count,2);
ok('pre-arrival IDs require consent, correct customer and storage proof; staff review makes both copies ready exactly once');

await api('bite_owner_publish_room_type',[property,onlineType,null]);
assert.deepEqual(await api('bite_public_stay_availability',[...withdrawDates,1,0]),[]);
ok('online opt-in, date overlap, role scoping, canonical reservation, price, replay and withdrawal');

const fixture=structuredClone(ws),qaProperty='cccccccc-cccc-4ccc-8ccc-cccccccccccc',map=new Map([[property,qaProperty]]),uuid=(kind,i)=>{const text=crypto.createHash('sha256').update('bite-owner-pro-synthetic:'+kind+':'+i).digest('hex');return text.slice(0,8)+'-'+text.slice(8,12)+'-4'+text.slice(13,16)+'-8'+text.slice(17,20)+'-'+text.slice(20,32)};const numbers=new Map(ws.rooms.map(x=>[x.id,x.number]));for(const table of ['rooms','guests','groups','stays','folios','entries','tasks','payers','payer_allocations','refund_links']){const rows=[...(ws[table]||[])].sort((a,b)=>String(a.number||numbers.get(a.room_id)||a.full_name||a.description||a.kind||'').localeCompare(String(b.number||numbers.get(b.room_id)||b.full_name||b.description||b.kind||''))||String(a.status||'').localeCompare(String(b.status||'')));rows.forEach((x,i)=>{if(x.id)map.set(x.id,uuid(table,i));});}const replace=x=>Array.isArray(x)?x.map(replace):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[map.get(k)||k,replace(v)])):typeof x==='string'?map.get(x)||x:x;const sanitized=replace(fixture);sanitized._qa={synthetic:true,notice:'Synthetic acceptance data only. Not production or real guest data.',property_id:qaProperty,owner_id:owner};sanitized._qa_property={id:qaProperty,name:'Synthetic QA Hotel',business_type:'hybrid',timezone:'Asia/Kolkata',address:'Synthetic property address',phone:'',capabilities:['expenses','staff_management','reporting','hotel_rooms','guest_register','reservations','folios','housekeeping','hotel_incidentals','restaurant_pos','restaurant_menu','dine_in','takeaway','online_food_orders','inventory','room_service','charge_to_room'],permissions:[],role:'owner',tax_profile:{gstin:'',reviewed:false},hotel_policy:{reviewed:false},checkin_time:'12:00:00',checkout_time:'11:00:00'};
if(process.env.BITE_WRITE_QA_FIXTURE==='1'){fs.mkdirSync(path.join(repo,'scripts/fixtures'),{recursive:true});fs.writeFileSync(path.join(repo,'scripts/fixtures/owner_pro_hotel_data.json'),JSON.stringify(sanitized,null,2)+'\n');console.log('WROTE synthetic hotel workspace fixture');}

await c.query('commit');
const raceSpec=spec(rooms[4]),raceQuote=await quote(raceSpec),racePayload={quote:raceSpec,quote_hash:raceQuote.hash,guest_id:guest,registration:reg()},otherClient=new Client({...config,database:db});await otherClient.connect();await otherClient.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);await otherClient.query('set role authenticated');const race=await Promise.allSettled([cmd('book',racePayload),otherClient.query('select public.bite_owner_pro_hotel_command($1,$2,$3,$4) result',[property,'book',racePayload,crypto.randomUUID()])]);await otherClient.end();assert.equal(race.filter(x=>x.status==='fulfilled').length,1);assert.equal(Number((await sql("select count(*) n from public.bite_stays where property_id=$1 and room_id=$2 and status='in_house'",[property,rooms[4]]))[0].n),1);ok('concurrent check-in writers produce one stay/folio winner');
// Separate authenticated receptionists with independently quoted request IDs.
await as();const secondReception='55555555-5555-4555-8555-555555555555';
for(const actor of [reception,secondReception])await api('bite_save_staff_access',[property,actor,'','receptionist',true,['guest_entry','reservation_entry','checkin']]);
const future=(await sql("select ($1::date+5)::text a,($1::date+6)::text z",[day]))[0];
const reserveSpec=spec(rooms[0],{mode:'reserve',arrival:future.a,departure:future.z});
await as(reception);const q1=await quote(reserveSpec);
const second=new Client({...config,database:db});let r2;
await second.connect();try{
 await second.query("select set_config('request.jwt.claim.sub',$1,false)",[secondReception]);await second.query('set role authenticated');
 r2=(await second.query('select public.bite_owner_pro_hotel_quote($1,$2) result',[property,reserveSpec])).rows[0].result;
 const payload1={quote:reserveSpec,quote_hash:q1.hash,guest_id:guest,registration:reg()},payload2={...payload1,quote_hash:r2.hash};
 const reserved=await Promise.allSettled([cmd('book',payload1),second.query('select public.bite_owner_pro_hotel_command($1,$2,$3,$4) result',[property,'book',payload2,crypto.randomUUID()])]);
 assert.equal(reserved.filter(x=>x.status==='fulfilled').length,1);
 assert.match(reserved.find(x=>x.status==='rejected').reason.message,/unavailable|overlap|room.*occupied/i);
}finally{await second.end();}
await as();
const reservationCounts=(await admin("select count(*)::int stays,count(f.id)::int folios from public.bite_stays s left join public.bite_folios f on f.stay_id=s.id where s.property_id=$1 and s.room_id=$2 and s.arrival=$3::date and s.departure=$4::date and s.status='reserved'",[property,rooms[0],future.a,future.z]))[0];
assert.deepEqual(reservationCounts,{stays:1,folios:1});ok('two receptionists competing for one future room create exactly one reservation and folio');
console.log(JSON.stringify({suite:'owner-professional-hotel',checks,status:'passed'}));await c.end();})().catch(async error=>{console.error(error.stack||error.message);try{if(c){await c.query('rollback');await c.end();}}catch{}process.exitCode=1;});
