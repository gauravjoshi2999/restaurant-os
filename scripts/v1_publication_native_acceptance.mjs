// New acceptance only; real local Auth/PostgREST and reviewed schema-only baseline.
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { root, loadLocalConfig, connect, api, rpc, deniedRpc, expectOK, evidence } from './owner_pro_supabase_lib.mjs';
const config=await loadLocalConfig(process.argv[2]);
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED,'1');
const db=await connect(config);
const checks=[];
const remainingOnly=process.env.BITE_PUBLICATION_REMAINING_ONLY==='1';
const restaurantOnly=process.env.BITE_PUBLICATION_RESTAURANT_ONLY==='1';
assert.ok(!restaurantOnly||remainingOnly,'restaurant-only run requires retained evidence mode');
const done=name=>{checks.push(name);console.log('PASS '+name)};
const call=(a,n,b)=>rpc(config,a,n,b);
const deny=(a,n,b,c=['42501'])=>deniedRpc(config,a,n,b,c);
const get=async(a,p)=>expectOK(await api(config,a,'/rest/v1/'+p),p);
const listing=(p,action,rev,channel='hotel',outlet=null)=>({p_property:p,p_channel:channel,p_outlet:outlet,p_action:action,p_expected:rev,p_note:''});
const presence=(a,p)=>call(a,'bite_property_public_presence_v1',{p_property:p});
const command=(a,p,action,payload)=>call(a,'bite_property_command',{p_property:p,p_action:action,p_payload:payload,p_request:randomUUID()});
const site=(p,action,rev)=>({p_property:p,p_action:action,p_expected_revision:rev,p_description:action==='submit'?'Synthetic website':null,p_area:action==='submit'?'Sample area':null,p_business_phone:action==='submit'?'':null,p_outlet:null,p_consent:action==='submit'?true:null});
const directory={p_type:'all',p_search:'Synthetic publication',p_offset:0};
async function account(label){
 const email='pub-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+'aA9!';
 const u=expectOK(await api(config,{token:config.SERVICE_ROLE_KEY},'/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Synthetic '+label,role:'platform_admin'}}}),'create synthetic user');
 const s=expectOK(await api(config,null,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),'native sign in');
 assert.equal(s.user.id,u.id);const a={id:u.id,email,token:s.access_token};
 assert.equal(expectOK(await api(config,a,'/auth/v1/user'),'verify user').id,u.id);
 return a;
}
async function revokeDuringHttp(admin,hotel){
 const holder=await connect(config);
 let pending;
 try{
  const pid=(await holder.query('select pg_backend_pid() pid')).rows[0].pid;
  await holder.query('BEGIN');
  await holder.query("set local statement_timeout='15s'");
  await holder.query('select id from public.bite_properties where id=$1 for update',[hotel]);
  pending=api(config,admin,'/rest/v1/rpc/bite_property_listing_command_v1',{method:'POST',body:listing(hotel,'approve',1)});
  let waiter;
  for(let i=0;i<50;i++){
   waiter=(await db.query('select pid from pg_stat_activity where $1=any(pg_blocking_pids(pid))',[pid])).rows[0];
   if(waiter)break;
   await new Promise(r=>setTimeout(r,100));
  }
  assert.ok(waiter&&waiter.pid!==pid,'actual HTTP request must block on property lock');
  console.log('HTTP_LOCK_PROOF holder='+pid+' waiter='+waiter.pid);
  await holder.query('delete from public.platform_admins where user_id=$1',[admin.id]);
  await holder.query('COMMIT');
  const result=await pending;assert.equal(result.ok,false);assert.equal(result.data?.code,'42501');
 }finally{
  await holder.query('ROLLBACK').catch(()=>{});
  if(pending)await pending.catch(()=>{});
  await holder.end();
 }
}
try{
 const sources=[
 ['docs/sql/universal_property_directory_candidate.sql','c27b8b7740f009a5682a727ee8afa5fd1c64811b'],
 ['docs/sql/property_public_presence_candidate.sql','5e232facd06c52b39bc0ae9d3296947963a39563'],
 ['docs/sql/property_stay_preview_mapping_candidate.sql','5aefd2f11723003a41a574fb5780adf183f2ede1'],
 ['qa-growth/docs/sql/g06_public_website_candidate.sql','5b2d945ad9efae0269b0442ec1366611fa3b730f']];
 const native=async()=>(await db.query("select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args,md5(pg_get_functiondef(p.oid)) hash from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('auth','storage') and p.prokind='f' order by 1,2,3")).rows;
 const before=await native();
 assert.equal((await db.query('select count(*)::int n from auth.users')).rows[0].n,0);
 await db.query('BEGIN');
 try{
  for(const [path,expected] of sources){
   const bytes=await readFile(root+path);
   const hash=createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
   assert.equal(hash,expected,path);console.log('SOURCE',path,hash);
   const s=bytes.toString('utf8');
   await db.query(path.startsWith('qa-growth/')?s.replace(/^begin;$/mi,'').replace(/^commit;$/mi,''):s);
  }
  assert.deepEqual(await native(),before);
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e}
 await db.query("notify pgrst, 'reload schema'");
 if(!remainingOnly){
 done('Reviewed native schema accepts canonical V1 and pinned G06 SQL; native Auth/Storage functions unchanged');
 const tables=(await db.query("select c.relname,c.relrowsecurity rls,has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') a,has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') u from pg_class c join pg_namespace n on n.oid=c.relnamespace where (n.nspname='private' and c.relname in ('bite_hotel_publication_v1','bite_restaurant_public_consent_v1','bite_public_presence_events_v1')) or (n.nspname='bite_growth_internal' and c.relname='website')")).rows;
 assert.equal(tables.length,4);assert.ok(tables.every(x=>x.rls&&!x.a&&!x.u));
 const procs=(await db.query("select p.proname,p.prosecdef,has_function_privilege('anon',p.oid,'EXECUTE') a,has_function_privilege('authenticated',p.oid,'EXECUTE') u from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('bite_admin_property_directory_v1','bite_property_public_presence_v1','bite_property_listing_command_v1','bite_owner_stay_preview_v1','bite_admin_outlet_mapping_review_v1','bite_public_target_stay_offers_v1','bite_growth_site_public_v1','bite_growth_site_status_v1','bite_growth_site_manage_v1','bite_growth_site_queue_v1')")).rows;
 assert.equal(procs.length,10);for(const p of procs){assert.equal(p.prosecdef,false);assert.equal(p.u,true);assert.equal(p.a,['bite_public_target_stay_offers_v1','bite_growth_site_public_v1'].includes(p.proname))}
 done('Four candidate tables RLS-enabled without direct grants; ten invoker endpoints, two anonymous reads');
 }
 const owner=await account('owner'),other=await account('other'),staff=await account('staff'),admin=await account('admin');
 await db.query('insert into public.platform_admins(user_id) values($1)',[admin.id]);
 for(let i=0;;i++){const ready=await api(config,admin,'/rest/v1/rpc/bite_admin_property_directory_v1',{method:'POST',body:directory});if(ready.data?.code!=='PGRST202'){expectOK(ready,'directory cache');break}assert.ok(i<40);await new Promise(r=>setTimeout(r,250))}
 const create=(a,type)=>call(a,'bite_create_property',{p_name:'Synthetic publication '+type,p_type:type,p_request:randomUUID()});
 const hotel=restaurantOnly?null:await create(owner,'hotel'),food=await create(owner,'restaurant'),hybrid=restaurantOnly?null:await create(other,'hybrid');
 if(!remainingOnly){
 assert.equal(new Set([hotel,food,hybrid]).size,3);
 const dir=await call(admin,'bite_admin_property_directory_v1',directory);
 assert.equal(dir.total_count,3);assert.deepEqual(dir.rows.map(x=>x.business_type).sort(),['hotel','hybrid','restaurant']);
 await deny(owner,'bite_admin_property_directory_v1',directory);
 await deny(null,'bite_admin_property_directory_v1',directory,['42501','PGRST202']);
 done('Real Auth sessions and canonical three-business-type directory; user metadata cannot grant Admin');
 }
 if(!restaurantOnly)await command(owner,hotel,'member',{email:staff.email,role:'receptionist',active:true});
 if(!remainingOnly){
 assert.equal((await presence(owner,hotel)).hotel.state,'draft');
 assert.equal((await presence(admin,hotel)).property_id,hotel);
 for(const a of [other,staff]){await deny(a,'bite_property_public_presence_v1',{p_property:hotel});await deny(a,'bite_property_listing_command_v1',listing(hotel,'submit',0))}
 await deny(null,'bite_property_listing_command_v1',listing(hotel,'submit',0),['42501','PGRST202']);
 assert.deepEqual(await get(other,'bite_properties?id=eq.'+hotel+'&select=id'),[]);
 const write=await api(config,other,'/rest/v1/bite_properties?id=eq.'+hotel,{method:'PATCH',body:{name:'Unauthorized'},headers:{Prefer:'return=representation'}});
 if(write.ok)assert.deepEqual(write.data,[]);
 assert.equal((await db.query('select name from public.bite_properties where id=$1',[hotel])).rows[0].name,'Synthetic publication hotel');
 done('Actual cross-tenant and staff JWT denials, anonymous command denial and direct RLS read/write protection');
 }
 if(remainingOnly)console.log(restaurantOnly?'RETAINED_9_PRIOR_GROUPS; restaurant-only; no previous group assertions re-executed':'RETAINED_4_PRIOR_GROUPS; no previous group assertions re-executed; fixture setup only');
 if(!restaurantOnly){
 await db.query("update public.bite_properties set address='Synthetic public address' where id=$1",[hotel]);
 await command(owner,hotel,'room_save',{number:'PUB101',room_type:'Synthetic public room',nightly_rate:1200,adults:2,children:0});
 await call(owner,'bite_owner_publish_room_type',{p_property:hotel,p_room_type:'Synthetic public room',p_nightly_rate:1200});
 const dates=(await db.query("select ((now() at time zone 'Asia/Kolkata')::date+3)::text a,((now() at time zone 'Asia/Kolkata')::date+4)::text d")).rows[0];
 const search={p_property:hotel,p_arrival:dates.a,p_departure:dates.d,p_adults:2,p_children:0};
 const offers=()=>call(null,'bite_public_target_stay_offers_v1',search);
 const {p_property,...globalSearch}=search;
 const globalOffers=()=>call(null,'bite_public_stay_availability',globalSearch);
 const bound=(await db.query("select p.proname,p.prosecdef,p.prosqlbody is not null bound,has_function_privilege('anon',p.oid,'EXECUTE') anon from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('bite_public_target_stay_offers_v1','bite_public_stay_availability')")).rows;
 assert.equal(bound.length,2);assert.ok(bound.every(x=>x.bound&&!x.prosecdef&&x.anon));
 assert.equal((await db.query("select has_schema_privilege('anon','private','USAGE') usage,has_function_privilege('anon','private.bite_stay_offer_projection_v1(uuid,date,date,integer,integer,boolean)','EXECUTE') projection")).rows[0].usage,false);
 assert.equal((await db.query("select has_function_privilege('anon','private.bite_stay_offer_projection_v1(uuid,date,date,integer,integer,boolean)','EXECUTE') allowed")).rows[0].allowed,false);
 assert.deepEqual(await offers(),[]);assert.deepEqual(await globalOffers(),[]);
 done('Fixed anonymous targeted and global hotel RPCs with pre-bound invoker wrappers; no private schema usage or raw projection grant');
 const preview=await call(owner,'bite_owner_stay_preview_v1',search);assert.equal(preview.published,false);assert.equal(preview.offers.length,1);
 for(const a of [other,staff])await deny(a,'bite_owner_stay_preview_v1',search);
 await deny(null,'bite_owner_stay_preview_v1',search,['42501','PGRST202']);
 await call(owner,'bite_property_listing_command_v1',listing(hotel,'submit',0));
 await deny(owner,'bite_property_listing_command_v1',listing(hotel,'approve',1));
 await revokeDuringHttp(admin,hotel);
 assert.equal(expectOK(await api(config,admin,'/auth/v1/user'),'revoked Admin still authenticated').id,admin.id);
 await deny(admin,'bite_property_listing_command_v1',listing(hotel,'approve',1));await deny(admin,'bite_admin_property_directory_v1',directory);
 assert.equal((await presence(owner,hotel)).hotel.revision,1);
 assert.equal((await db.query('select count(*)::int n from private.bite_public_presence_events_v1 where property_id=$1',[hotel])).rows[0].n,1);
 done('Actual HTTP in-flight Admin revocation with blocking PID proof; still-authenticated JWT denied; unchanged state and event count');
 await db.query('insert into public.platform_admins(user_id) values($1)',[admin.id]);
 await call(admin,'bite_property_listing_command_v1',listing(hotel,'approve',1));assert.deepEqual(await offers(),[]);
 await call(owner,'bite_property_listing_command_v1',listing(hotel,'publish',2));assert.deepEqual(await offers(),preview.offers);assert.deepEqual(await globalOffers(),preview.offers);
 assert.deepEqual(Object.keys((await offers())[0]).sort(),['address','name','nightly_rate','property_id','room_type']);
 done('Real hotel publication and private preview HTTP; exact five-field public payload');
 await call(owner,'bite_growth_site_manage_v1',site(hotel,'submit',0));
 await call(admin,'bite_growth_site_manage_v1',site(hotel,'approve',1));
 await call(admin,'bite_growth_site_manage_v1',site(hotel,'publish',2));
 const publicSite=await call(null,'bite_growth_site_public_v1',{p_property:hotel});
 assert.equal(publicSite.property_id,hotel);assert.deepEqual(Object.keys(publicSite).sort(),['area','business_phone','description','name','outlet_id','property_id','type']);
 await deny(other,'bite_growth_site_status_v1',{p_property:hotel});
 await deny(staff,'bite_growth_site_manage_v1',site(hotel,'withdraw',3));
 await deny(owner,'bite_growth_site_queue_v1',{});
 await call(owner,'bite_property_listing_command_v1',listing(hotel,'pause',3));assert.deepEqual(await offers(),[]);assert.deepEqual(await globalOffers(),[]);
 assert.equal(await call(null,'bite_growth_site_public_v1',{p_property:hotel}),null);
 done('Native G06 boundary: canonical hotel pause hides site and offer; private access denied');
 const mapping=await call(admin,'bite_admin_outlet_mapping_review_v1',{p_property:food});assert.equal(mapping.outlet_count,0);
 await deny(owner,'bite_admin_outlet_mapping_review_v1',{p_property:food});
 assert.equal((await db.query('select count(*)::int n from public.bite_property_outlets where property_id=$1',[food])).rows[0].n,0);
 done('Admin-only mapping HTTP review does not auto-link');
 }
 const app=await command(owner,food,'outlet_application',{name:'Synthetic publication outlet',city:'Synthetic City',address:'Synthetic public address',phone:'9000000000',contact_person:'Synthetic Owner'});
 const outlet=app.id;assert.ok(outlet);
 expectOK(await api(config,owner,'/rest/v1/menu_items',{method:'POST',body:{restaurant_id:outlet,name:'Synthetic Menu Item',price:50,is_available:true,dietary_type:'veg',is_vegetarian:true}}),'menu setup');
 const review=async(action)=>{const row=(await get(admin,'restaurants?id=eq.'+outlet+'&select=updated_at'))[0];return {p_restaurant_id:outlet,p_action:action,p_note:'Synthetic review',p_expected_updated_at:row.updated_at}};
 await call(admin,'bite_super_admin_review_v1',await review('approve'));
 await deny(admin,'bite_super_admin_review_v1',await review('publish'));
 assert.equal((await presence(owner,food)).restaurants[0].published,false);
 await call(owner,'bite_property_listing_command_v1',listing(food,'consent',0,'restaurant',outlet));
 await call(admin,'bite_super_admin_review_v1',await review('publish'));
 assert.equal((await presence(owner,food)).restaurants[0].published,true);
 // While consent is still current, even the owner cannot use direct Data API
 // publication changes to bypass the canonical revision and consent command.
 await command(owner,food,'member',{email:staff.email,role:'cashier',active:true});
 const state=async()=>(await db.query("select r.is_published published,r.status,r.onboarding_status,c.consent,c.revision,(select count(*)::int from private.bite_public_presence_events_v1 e where e.restaurant_id=r.id) events from public.restaurants r join private.bite_restaurant_public_consent_v1 c on c.restaurant_id=r.id where r.id=$1",[outlet])).rows[0];
 const original=await state();
 assert.deepEqual(original,{published:true,status:'Active',onboarding_status:'approved',consent:true,revision:1,events:1});
 for(const a of [owner,other,staff]){
  const direct=await api(config,a,'/rest/v1/restaurants?id=eq.'+outlet,{method:'PATCH',body:{is_published:false},headers:{Prefer:'return=representation'}});
  if(direct.ok)assert.deepEqual(direct.data,[]);
  assert.deepEqual(await state(),original,'direct unpublish must leave consent and publication unchanged');
 }
 for(const a of [other,staff])await deny(a,'bite_property_listing_command_v1',listing(food,'pause',1,'restaurant',outlet));
 await deny(owner,'bite_property_listing_command_v1',listing(food,'pause',0,'restaurant',outlet),['40001']);
 assert.deepEqual(await state(),original);
 const paused=await call(owner,'bite_property_listing_command_v1',listing(food,'pause',1,'restaurant',outlet));
 assert.equal(paused.state,'withdrawn');assert.equal(paused.revision,2);
 assert.equal((await presence(owner,food)).restaurants[0].published,false);
 assert.deepEqual(await state(),{...original,published:false,consent:false,revision:2,events:2});
 await deny(admin,'bite_super_admin_review_v1',await review('publish'));
 const directPublish=await api(config,owner,'/rest/v1/restaurants?id=eq.'+outlet,{method:'PATCH',body:{is_published:true},headers:{Prefer:'return=representation'}});
 if(directPublish.ok)assert.deepEqual(directPublish.data,[]);
 assert.deepEqual(await state(),{...original,published:false,consent:false,revision:2,events:2});
 // Restore consent alone; legacy available-menu requirement must still block publication.
 await call(owner,'bite_property_listing_command_v1',listing(food,'consent',2,'restaurant',outlet));
 await db.query('update public.menu_items set is_available=false where restaurant_id=$1',[outlet]);
 const noMenu=await api(config,admin,'/rest/v1/rpc/bite_super_admin_review_v1',{method:'POST',body:await review('publish')});
 assert.equal(noMenu.ok,false,'missing available menu must still block Admin publish');
 assert.equal((await state()).published,false);
 await db.query('update public.menu_items set is_available=true where restaurant_id=$1',[outlet]);
 await call(admin,'bite_super_admin_review_v1',await review('publish'));
 assert.deepEqual(await state(),{...original,published:true,consent:true,revision:3,events:3});
 done('Native restaurant first publication requires consent; owner pause unpublishes and blocks republish');
 assert.equal(checks.length,restaurantOnly?1:remainingOnly?6:10);
 await evidence('v1-publication-native',{status:'passed',checks,source:'native local Auth and REST with reviewed schema-only catalog',fullProductionAcceptance:false,priorChecksRerun:0});
 console.log(restaurantOnly?'V1_PUBLICATION_NATIVE_RESTAURANT_1_PASS':remainingOnly?'V1_PUBLICATION_NATIVE_REMAINING_6_PASS':'V1_PUBLICATION_NATIVE_HTTP_10_PASS');
}catch(e){
 await evidence('v1-publication-native',{status:'failed',checks,priorChecksRerun:0});
 throw e;
}finally{await db.end()}
