'use strict';
// Disposable PostgreSQL settings/support/storage-policy tests. No network/provider calls.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {Client}=require(process.env.BITE_QA_PG_MODULE||'pg');const root=path.resolve(__dirname,'..');if(!process.env.BITE_QA_PG_MODULE&&process.env.BITE_ALLOW_DISPOSABLE_PG!=='1')throw Error('Explicit disposable PostgreSQL opt-in required.');
const database=process.env.BITE_QA_DATABASE||'bite_pro_settings';
if(!/^bite_pro_[a-z0-9_]+$/.test(database))throw Error('Only a bite_pro_ disposable database name is allowed.');
const quotedDatabase='"'+database.replace(/"/g,'""')+'"';
async function open(db=database){const c=new Client({database:db});await c.connect();return c;}
async function main(){
 const admin=await open('postgres');await admin.query(`drop database if exists ${quotedDatabase} with(force)`);await admin.query(`create database ${quotedDatabase}`);await admin.end();
 const c=await open();try{
  const load=async f=>c.query(fs.readFileSync(path.join(root,f),'utf8'));
  await load('scripts/owner_pro_operations_pg_fixture.sql');
  await c.query("do $$begin if not exists(select 1 from pg_roles where rolname='service_role')then create role service_role nologin;end if;end$$;create table platform_admins(user_id uuid primary key);create table bite_rooms(id uuid primary key default gen_random_uuid(),property_id uuid,active boolean default true);create table bite_property_audit(id bigint generated always as identity primary key,property_id uuid,actor_id uuid,action text,entity_id uuid,request_id uuid,created_at timestamptz default now());grant usage on schema storage to anon;grant select on storage.objects to anon;alter table storage.objects add column metadata jsonb not null default '{}';");
  await load('supabase/migrations/20261116170330_owner_housekeeping_ui_preferences_20261116.sql');
  await load('supabase/owner_support_ticket_foundation.sql');await load('supabase/owner_support_ticket_history_candidate.sql');
  await load('supabase/migrations/20261128154000_paid_subscription_offers.sql');await load('supabase/migrations/20261129163630_paid_subscription_ledger.sql');
  const migrations=['20261130021943_owner_professional_preferences.sql','20261130022549_owner_professional_support_threads.sql','20261130023008_owner_professional_subscription_history.sql','20261130023147_owner_professional_brand_assets.sql','20261130024559_owner_professional_support_attachments.sql'];for(const f of migrations)await load('supabase/migrations/'+f);
  console.log('PASS four root migrations compile on canonical housekeeping/support/paid-ledger chain');
  const I={owner:randomUUID(),other:randomUUID(),cashier:randomUUID(),admin:randomUUID(),p:randomUUID(),p2:randomUUID(),r:randomUUID(),r2:randomUUID()};
  await c.query('insert into auth.users(id)select unnest($1::uuid[])',[[I.owner,I.other,I.cashier,I.admin]]);await c.query('insert into platform_admins values($1)',[I.admin]);
  await c.query("insert into restaurants(id,name,created_by)values($1,'Synthetic settings outlet A',$3),($2,'Synthetic settings outlet B',$4)",[I.r,I.r2,I.owner,I.other]);
  await c.query("insert into bite_properties(id,business_id,name,business_type,capabilities)values($1,$1,'Synthetic settings property A','hybrid',array['reporting','expenses']),($2,$2,'Synthetic settings property B','hotel',array['reporting','expenses'])",[I.p,I.p2]);
  await c.query('insert into bite_property_outlets values($1,$2),($3,$4)',[I.p,I.r,I.p2,I.r2]);
  await c.query("insert into bite_property_members(property_id,user_id,role)values($1,$2,'owner'),($1,$3,'cashier'),($4,$5,'owner')",[I.p,I.owner,I.cashier,I.p2,I.other]);
  await c.query("insert into restaurant_members(restaurant_id,user_id,role)values($1,$2,'owner'),($1,$3,'staff'),($4,$5,'owner')",[I.r,I.owner,I.cashier,I.r2,I.other]);
  const sign=async(user=I.owner,client=c)=>{await client.query('reset role');await client.query("select set_config('request.jwt.claim.sub',$1,false),set_config('fixture.admin',$2,false)",[user,user===I.admin?'true':'false']);await client.query('set role authenticated');};
  const prefs=async(property=I.p)=>(await c.query('select bite_owner_professional_preferences($1) r',[property])).rows[0].r;
  const save=async(changes,revision,request=randomUUID(),property=I.p,client=c)=>(await client.query('select bite_save_owner_professional_preferences($1,$2::jsonb,$3,$4) r',[property,changes,revision,request])).rows[0].r;
  await sign();assert.equal((await prefs()).workspace,'legacy');assert.equal((await prefs()).revision,0);
  const req=randomUUID();assert.equal((await save({pureVeg:true,receiptFooter:'Synthetic fixture footer'},0,req)).revision,1);assert.equal((await save({pureVeg:true,receiptFooter:'Synthetic fixture footer'},0,req)).replayed,true);
  await assert.rejects(()=>save({pureVeg:false},0,req),/different changes/);await assert.rejects(()=>save({sound:false},0),/changed on another device/);await assert.rejects(()=>save({workspace:'professional'},1),/Unsupported preference/);await assert.rejects(()=>save({pureVeg:'yes'},1),/Boolean/);
  await c.query('insert into bite_property_ui_preferences(property_id,show_housekeeping)values($1,true)on conflict(property_id)do update set show_housekeeping=excluded.show_housekeeping',[I.p]);assert.equal((await prefs()).housekeeping,true);assert.equal((await prefs()).revision,1);
  await assert.rejects(()=>c.query("update bite_property_ui_preferences set owner_workspace='professional'where property_id=$1",[I.p]),/permission denied/);
  await assert.rejects(()=>prefs(I.p2),/membership/);await assert.rejects(()=>save({sound:false},0,randomUUID(),I.p2),/Owner/);
  await sign(I.cashier);assert.equal((await prefs()).revision,1);await assert.rejects(()=>save({sound:false},1),/Owner/);await assert.rejects(()=>c.query('insert into bite_property_ui_preferences(property_id,show_housekeeping)values($1,false)on conflict(property_id)do update set show_housekeeping=excluded.show_housekeeping',[I.p]),/row-level security/);
  await sign();const logo=I.p+'/'+randomUUID()+'.png',foreign=I.p2+'/'+randomUUID()+'.png';
  await c.query("insert into storage.objects(bucket_id,name,owner_id)values('bite-property-logos',$1,$2)",[logo,I.owner]);await save({logoPath:logo},1);assert.equal((await prefs()).preferences.logoPath,logo);
  await assert.rejects(()=>c.query("insert into storage.objects(bucket_id,name)values('bite-property-logos',$1)",[foreign]),/row-level security/);
  await assert.rejects(()=>save({logoPath:foreign},2),/Invalid property logo/);
  await sign(I.cashier);await assert.rejects(()=>c.query("insert into storage.objects(bucket_id,name)values('bite-property-logos',$1)",[I.p+'/'+randomUUID()+'.jpg']),/row-level security/);
  await sign();const ticket=randomUUID();await c.query("insert into owner_support_tickets(id,restaurant_id,category,subject,message)values($1,$2,'Technical','Synthetic support issue','Fixture support problem details')",[ticket,I.r]);
  const read=async()=>(await c.query('select *,updated_at::text as updated_at from owner_support_tickets where id=$1',[ticket])).rows[0];
  const support=async(action,message,expected,request=randomUUID())=>(await c.query('select bite_owner_support_command($1,$2,$3,$4,$5) r',[ticket,action,message,expected,request])).rows[0].r;
  let t=await read();const replyReq=randomUUID();await support('reply','More synthetic details',t.updated_at,replyReq);assert.equal((await support('reply','More synthetic details',t.updated_at,replyReq)).replayed,true);
  await assert.rejects(()=>support('reply','Changed content',t.updated_at,replyReq),/another ticket update/);
  await assert.rejects(()=>support(null,'More synthetic details',t.updated_at,replyReq),/Invalid ticket update/);
  await assert.rejects(()=>support('resolve','Resolved by fixture owner',t.updated_at),/Ticket changed/);
  t=await read();await support('resolve','Resolved by fixture owner',t.updated_at);t=await read();assert.equal(t.status,'Resolved');await assert.rejects(()=>support('reply','Cannot reply to resolved',t.updated_at),/Reopen/);await support('reopen','Problem returned in fixture',t.updated_at);t=await read();assert.equal(t.status,'Open');assert.equal(t.admin_response,null);
  assert.equal((await c.query("update owner_support_tickets set admin_response='Forged staff response'where id=$1 returning id",[ticket])).rowCount,0);
  await sign(I.other);assert.equal(await read(),undefined);await assert.rejects(()=>support('reply','Cross tenant attempt',t.updated_at),/access denied/);await sign(I.cashier);await assert.rejects(()=>support('reply','Cashier attempt',t.updated_at),/access denied/);
  await sign(I.admin);await c.query("update owner_support_tickets set status='In Progress',admin_response='Synthetic staff response'where id=$1",[ticket]);await c.query("update owner_support_tickets set status='Closed'where id=$1",[ticket]);
  await sign();t=await read();assert.equal(t.status,'Closed');assert.equal(t.admin_response,'Synthetic staff response');await support('reopen','Owner requests another review',t.updated_at);assert.equal((await read()).admin_response,'Synthetic staff response');
  const events=(await c.query('select * from owner_support_ticket_events where ticket_id=$1 order by id',[ticket])).rows;assert(events.some(x=>x.actor_role==='platform_admin'));assert(events.some(x=>x.actor_role==='owner'));assert.equal((await c.query('select count(*)::int n from owner_support_messages where id=$1',[replyReq])).rows[0].n,1);
  console.log('PASS owner/tenant/cashier preferences, CAS/replay, legacy upsert, logo RLS, owner support lifecycle/admin regression');
  await c.query('reset role');await c.query("update private.bite_subscription_offers set sale_enabled=true where offer_code='starter_year'");
  const attempt=(await c.query("select bite_prepare_paid_subscription($1,$2,$3,1,'starter_year')r",[I.p,I.owner,randomUUID()])).rows[0].r;
  await sign();assert.equal((await c.query('select bite_owner_subscription_history($1)r',[I.p])).rows[0].r.receipts.length,0,'pending attempts are not receipts');
  await assert.rejects(()=>c.query('select bite_record_paid_subscription($1,$2,$3,$4,149900,$5)',[I.p,I.owner,attempt.attempt_id,'9990001','INR']),/permission denied/);
  await c.query('reset role');await c.query('select bite_record_paid_subscription($1,$2,$3,$4,149900,$5)',[I.p,I.owner,attempt.attempt_id,'9990001','INR']);
  await c.query("insert into private.bite_paid_subscription_bill_usage(order_id,property_id,term_id,bucket)values($1,$2,$3,'included')",[randomUUID(),I.p,attempt.attempt_id]);
  await sign();let history=(await c.query('select bite_owner_subscription_history($1)r',[I.p])).rows[0].r;assert.equal(history.receipts.length,1);assert.equal(history.receipts[0].amount_paise,149900);assert.equal(history.receipts[0].status,'verified');assert(history.receipts[0].starts_at&&history.receipts[0].ends_at);assert.equal(history.usage_count,1);assert(!JSON.stringify(history).includes('9990001'),'provider payment IDs not exposed');
  await sign(I.cashier);await assert.rejects(()=>c.query('select bite_owner_subscription_history($1)',[I.p]),/Owner/);await sign(I.other);await assert.rejects(()=>c.query('select bite_owner_subscription_history($1)',[I.p]),/Owner/);await sign(I.admin);await assert.rejects(()=>c.query('select bite_owner_subscription_history($1)',[I.p]),/Owner/);
  console.log('PASS paid history uses verified receipts and terms; pending/foreign/cashier/admin denied; no payment write grant');
  // Hotel-only support and private screenshots use the same authenticated thread.
  await c.query('reset role');const hotelProperty=randomUUID();await c.query("insert into bite_properties(id,business_id,name,business_type,capabilities)values($1,$1,'Synthetic hotel-only support','hotel',array['reporting'])",[hotelProperty]);await c.query("insert into bite_property_members(property_id,user_id,role)values($1,$2,'owner'),($1,$3,'cashier')",[hotelProperty,I.owner,I.cashier]);
  await sign();const profileReq=randomUUID(),profile={city:' \tSynthetic city\n ',contactEmail:'  owner@example.invalid  '};
  assert.equal((await save(profile,0,profileReq,hotelProperty)).revision,1);assert.equal((await save(profile,0,profileReq,hotelProperty)).replayed,true);let hotelProfile=(await prefs(hotelProperty)).preferences;assert.equal(hotelProfile.city,'Synthetic city');assert.equal(hotelProfile.contactEmail,'owner@example.invalid');
  await assert.rejects(()=>save({...profile,city:'Different city'},0,profileReq,hotelProperty),/different changes/);
  for(const changes of [{city:'x'.repeat(121)},{city:12},{contactEmail:null},{contactEmail:'someone@example invalid'},{contactEmail:'a@@example.invalid'},{contactEmail:'missing-domain-dot@example'},{contactEmail:'x'.repeat(242)+'@example.test'}])await assert.rejects(()=>save(changes,1,randomUUID(),hotelProperty),/City|Profile text|contact email/);
  const maxEmail='x'.repeat(241)+'@example.test';assert.equal(maxEmail.length,254);await save({city:'x'.repeat(120),contactEmail:maxEmail},1,randomUUID(),hotelProperty);assert.equal((await prefs(hotelProperty)).preferences.contactEmail,maxEmail);await save({city:'  ',contactEmail:' \t\n '},2,randomUUID(),hotelProperty);hotelProfile=(await prefs(hotelProperty)).preferences;assert.equal(hotelProfile.city,'');assert.equal(hotelProfile.contactEmail,'');
  await sign(I.other);await assert.rejects(()=>prefs(hotelProperty),/membership/);await assert.rejects(()=>save(profile,3,randomUUID(),hotelProperty),/Owner/);await sign(I.cashier);await assert.rejects(()=>save(profile,3,randomUUID(),hotelProperty),/Owner/);await sign();
  console.log('PASS hotel-only city/contact email trim, length/type/syntax, save/read/replay and cross-scope denial');
  const hotelReq=randomUUID();const createHotel=async(message='Synthetic hotel-only support details')=>(await c.query("select bite_create_owner_support_ticket($1,null,'Hotel','Synthetic hotel-only issue',$2,$3)r",[hotelProperty,message,hotelReq])).rows[0].r;
  const hotelTicket=await createHotel();assert.equal(hotelTicket.id,hotelReq);assert.equal((await createHotel()).replayed,true);await assert.rejects(()=>createHotel('Changed hotel-only ticket message'),/other details/);
  let h=(await c.query('select *,updated_at::text as updated_at from owner_support_tickets where id=$1',[hotelReq])).rows[0];assert.equal(h.restaurant_id,null);assert.equal(h.property_id,hotelProperty);
  await c.query("select bite_owner_support_command($1,'reply','Hotel owner follow-up',$2,$3)",[hotelReq,h.updated_at,randomUUID()]);
  const attachId=randomUUID(),objectPath=hotelReq+'/'+attachId+'.png';
  await c.query("insert into storage.objects(bucket_id,name,owner_id,metadata)values('bite-support-screenshots',$1,$2,$3)",[objectPath,I.owner,{mimetype:'image/png',size:321}]);
  const attach=async(name='synthetic-screen.png',size=321,request=attachId,path=objectPath)=>(await c.query("select bite_attach_owner_support_screenshot($1,$2,$3,'image/png',$4,$5)r",[hotelReq,path,name,size,request])).rows[0].r;
  assert.equal((await attach()).replayed,false);assert.equal((await attach()).replayed,true);await assert.rejects(()=>attach('different-name.png'),/different details/);await assert.rejects(()=>attach('huge.png',2097153),/Valid private/);
  const missingId=randomUUID();await assert.rejects(()=>attach('missing.png',321,missingId,hotelReq+'/'+missingId+'.png'),/Confirmed private/);
  await assert.rejects(()=>c.query("insert into owner_support_attachments(id,ticket_id,object_path,filename,mime_type,size_bytes,actor_id)values($1,$2,$3,'forged.png','image/png',1,$4)",[randomUUID(),hotelReq,'forged',I.owner]),/permission denied/);
  assert.equal((await c.query('select count(*)::int n from owner_support_attachments where ticket_id=$1',[hotelReq])).rows[0].n,1);
  await sign(I.cashier);await assert.rejects(()=>createHotel(),/Owner/);assert.equal((await c.query('select count(*)::int n from owner_support_tickets where id=$1',[hotelReq])).rows[0].n,0);assert.equal((await c.query("select count(*)::int n from storage.objects where bucket_id='bite-support-screenshots'")).rows[0].n,0);await assert.rejects(()=>c.query("insert into storage.objects(bucket_id,name,owner_id,metadata)values('bite-support-screenshots',$1,$2,$3)",[hotelReq+'/'+randomUUID()+'.png',I.cashier,{mimetype:'image/png',size:1}]),/row-level security/);
  await sign(I.other);assert.equal((await c.query('select count(*)::int n from owner_support_attachments where ticket_id=$1',[hotelReq])).rows[0].n,0);await assert.rejects(()=>attach(),/access denied/);
  await sign(I.admin);assert.equal((await c.query('select count(*)::int n from owner_support_attachments where ticket_id=$1',[hotelReq])).rows[0].n,1);assert.equal((await c.query("select count(*)::int n from storage.objects where bucket_id='bite-support-screenshots'")).rows[0].n,1);await c.query("update owner_support_tickets set status='In Progress',admin_response='Synthetic hotel support answer'where id=$1",[hotelReq]);
  await c.query('reset role');await c.query("select set_config('request.jwt.claim.sub','',false),set_config('fixture.admin','false',false)");await c.query('set role anon');assert.equal((await c.query("select count(*)::int n from storage.objects where bucket_id='bite-support-screenshots'")).rows[0].n,0);
  await sign();assert.equal((await c.query("select count(*)::int n from owner_support_messages where ticket_id=$1",[hotelReq])).rows[0].n,1);
  await assert.rejects(()=>save({logoPath:I.p+'/'+randomUUID()+'.png'},2),/Upload the property logo/);await assert.rejects(()=>save({logoPath:I.p+'/../other/logo.png'},2),/Invalid property logo/);
  await assert.rejects(()=>c.query("insert into storage.objects(bucket_id,name)values('bite-property-logos',$1)",['------------------------------------/'+randomUUID()+'.png']),/row-level security/);
  // A concurrent permission revocation wins over a waiting preference write.
  const blocker=await open(),waitingClient=await open();await sign(I.owner,waitingClient);await blocker.query('begin');await blocker.query('select id from bite_properties where id=$1 for update',[I.p]);
  const waiting=save({sound:true},2,randomUUID(),I.p,waitingClient).then(value=>({value}),error=>({error}));
  const waitingPid=(await blocker.query("select pid from pg_stat_activity where datname=current_database()and wait_event_type='Lock'and query like 'select bite_save_owner_professional_preferences%'" )).rows[0];
  // The property lock is already held before the write starts; no timing assumption
  // is needed for correctness: commit revocation while the write must wait for it.
  await blocker.query('update bite_property_members set active=false where property_id=$1 and user_id=$2',[I.p,I.owner]);await blocker.query('commit');const blockedSave=await waiting;assert(blockedSave.error&&/Owner/.test(blockedSave.error.message));await blocker.query('update bite_property_members set active=true where property_id=$1 and user_id=$2',[I.p,I.owner]);await blocker.end();await waitingClient.end();
  console.log('PASS hotel-only support, private attachments/replay/size/object checks, Owner/Admin isolation, anonymous denial and revocation race');

  fs.writeFileSync(path.join(root,'docs/owner-professional/settings-test-evidence.json'),JSON.stringify({status:'passed',postgres:'17.11',migrations,scope:'isolated synthetic fixtures only',checks:['canonical prerequisite chain','owner scoped preferences','cross-tenant denial','cashier write denial','preference replay/mismatch/stale CAS','legacy housekeeping upsert','pilot field direct write denied','logo prefix/RLS','support null action','owner reply/resolve/reopen','support exact replay','stale ticket','admin status/response regression','provider-neutral verified history','service-only payment recorder','hotel-only ticket create/replay','private screenshots confirmed metadata','attachment replay/mismatch/size check','screenshot owner/admin read only','no public screenshot access','missing logo object rejected','malformed logo key denied','preference revocation race','hotel-only profile city/contactEmail persisted','profile trim/types/limits/basic email syntax','profile exact replay and cross-scope denial']},null,2)+'\n');
 }finally{await c.end();}
}
main().catch(e=>{console.error(e.message,e.detail||'',e.where||'',e.position||'');process.exitCode=1;});
