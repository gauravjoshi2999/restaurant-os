// New scope only: all 23 locked SQL files against the previously reviewed pre-candidate baseline.
// No historical scenario runner, linked project, provider call, or live migration.
// Reuse the existing disposable native Auth/Storage, network and catalog guardrails.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {root,migrations,sha256,loadLocalConfig,connect,api,rpc,expectOK,evidence,verifyManagedDefaultPrivileges} from './owner_pro_supabase_lib.mjs';

assert.equal(process.env.BITE_OWNER_PRO_DISPOSABLE,'1');
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED,'1');
const config=await loadLocalConfig(process.argv[2]);
const reviewed = JSON.parse(await readFile(`${root}docs/owner-professional/migration-reference-review.json`, 'utf8'));
assert.deepEqual(reviewed.migrations.map(item => item.migration), migrations, 'Only the reviewed ordered migration set is permitted');
const source = await Promise.all(migrations.map(async (name, index) => {
  const sql = await readFile(`${root}supabase/migrations/${name}`, 'utf8');
  assert.equal(sha256(sql), reviewed.migrations[index].sha256, `Reviewed migration changed: ${name}`);
  return { name, sql, sha256: sha256(sql) };
}));
const bookingSources = await Promise.all([
  ['20261202153000_customer_stay_requests.sql','6087692201bd2c0facbc873e688fe4daf35b354dfe9fe81a36f3c73516b8b87d'],
  ['20261202160000_customer_prearrival_identity.sql','5fe617851145b5e8f90b5591fbded580443394e87486508cf3241990092c2807'],
].map(async ([name, checksum]) => {
  const sql = await readFile(`${root}supabase/migrations/${name}`, 'utf8');
  assert.equal(sha256(sql), checksum, 'Reviewed booking migration changed: '+name);
  return {name, sql, sha256: checksum};
}));
const baseline = await readFile(`${root}scripts/fixtures/owner_pro_supabase_baseline.sql`, 'utf8');
const manifest = JSON.parse(await readFile(`${root}scripts/fixtures/owner_pro_supabase_baseline.manifest.json`, 'utf8'));
assert.equal(sha256(baseline), manifest.sha256, 'Source baseline checksum mismatch');
const db = await connect(config);
const native = async () => (await db.query(`select n.nspname schema, p.proname name, pg_get_function_identity_arguments(p.oid) args, md5(pg_get_functiondef(p.oid)) hash from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in('auth','storage') and p.prokind='f' order by n.nspname,p.proname,args`)).rows;

const schemas="('public','private','bite_private','auth','storage','extensions')";
const qi=x=>'"'+x.replaceAll('"','""')+'"';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const rows=async(q,p)=> (await db.query(q,p)).rows;
// A full deterministic catalog fingerprint, including access and constraints.
// OIDs and stats are excluded: transactional DDL may allocate discarded OIDs.
async function catalog(){
 const result={};
 result.extensions=await rows("select e.extname,e.extversion,n.nspname from pg_extension e join pg_namespace n on n.oid=e.extnamespace order by 1");
 result.schemas=await rows("select nspname,nspowner::regrole::text owner,nspacl::text acl from pg_namespace where nspname in "+schemas+" order by 1");
 result.routines=await rows("select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args,pg_get_functiondef(p.oid) def,p.proacl::text acl,p.proowner::regrole::text owner from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in "+schemas+" and p.prokind in ('f','p','w') order by 1,2,3");
 result.relations=await rows("select n.nspname,c.relname,c.relkind,c.relowner::regrole::text owner,c.relacl::text acl,c.relrowsecurity,c.relforcerowsecurity,c.reloptions,case when c.relkind in ('v','m') then pg_get_viewdef(c.oid,true) end as viewdef from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in "+schemas+" order by 1,2");
 result.columns=await rows("select n.nspname,c.relname,a.attname,a.attnum,format_type(a.atttypid,a.atttypmod) datatype,a.attnotnull,a.attidentity,a.attgenerated,a.attacl::text acl,pg_get_expr(d.adbin,d.adrelid) default_expr from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where n.nspname in "+schemas+" and a.attnum>0 and not a.attisdropped order by 1,2,4");
 result.constraints=await rows("select n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid,true) definition,k.convalidated from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in "+schemas+" order by 1,2,3");
 result.indexes=await rows("select n.nspname,c.relname,pg_get_indexdef(c.oid) definition,i.indisvalid from pg_index i join pg_class c on c.oid=i.indexrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in "+schemas+" order by 1,2");
 result.triggers=await rows("select n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid,true) definition,t.tgenabled from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in "+schemas+" and not t.tgisinternal order by 1,2,3");
 result.policies=await rows("select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies where schemaname in "+schemas+" order by 1,2,3");
 result.defaultAcl=await rows("select d.defaclrole::regrole::text owner,coalesce(n.nspname,'') schema,d.defaclobjtype,d.defaclacl::text acl from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace order by 1,2,3");
 return result;
}
async function dataInventory(){
 // Existing columns only, so additive columns do not masquerade as a data mutation.
 // All contents here are synthetic; only hashes and counts are emitted.
 return rows("select n.nspname schema,c.relname name,array_agg(a.attname::text order by a.attnum) columns from pg_class c join pg_namespace n on n.oid=c.relnamespace join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped where c.relkind in ('r','p') and (n.nspname in ('public','private','bite_private') or (n.nspname='auth' and c.relname='users') or (n.nspname='storage' and c.relname in ('objects','buckets'))) group by 1,2 order by 1,2");
}
async function dataFingerprint(inventory){
 const list=[];
 for(const t of inventory){
  const cols=t.columns.map(qi).join(','),ident=qi(t.schema)+'.'+qi(t.name);
  const [v]=await rows("select count(*)::text n,md5(coalesce(string_agg(x,'|' order by x),'')) hash from (select to_jsonb(r)::text x from (select "+cols+" from "+ident+") r) q");
  list.push([t.schema,t.name,v.n,v.hash]);
 }
 return list;
}
async function security(){
 const tables=await rows("select n.nspname schema,c.relname name,c.relkind kind,c.relrowsecurity rls,c.reloptions opts,has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') anon,has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') authenticated from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','bite_private') and c.relkind in ('r','p','v','m') order by 1,2");
 const exposed=await rows("select n.nspname schema,p.proname name,pg_get_function_identity_arguments(p.oid) args,pg_get_function_arguments(p.oid) arguments,pg_get_function_result(p.oid) result,p.prosecdef definer,p.proconfig config,has_function_privilege('anon',p.oid,'EXECUTE') anon,has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated,has_function_privilege('service_role',p.oid,'EXECUTE') service from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' order by 1,2,3");
 const usage=await rows("select nspname,has_schema_privilege('anon',oid,'USAGE') anon,has_schema_privilege('authenticated',oid,'USAGE') authenticated from pg_namespace where nspname in "+schemas+" order by 1");
 return {tables,exposed,usage};
}
const key=t=>t.schema+'.'+t.name+(t.args===undefined?'':'('+t.args+')');
const unsafe=t=>(t.anon||t.authenticated)&&((['r','p'].includes(t.kind)&&!t.rls)||(['v','m'].includes(t.kind)&&!(t.opts||[]).includes('security_invoker=true')));
const unsafeFunctions=t=>t.definer&&(t.anon||t.authenticated)&&!(t.config||[]).some(v=>v.startsWith('search_path='));

const gitBlob=bytes=>createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
const lockBytes=await readFile(root+'docs/qa/v1-release-source-lock-20261214.json');
assert.equal(gitBlob(lockBytes),'2d0455f99349a527ac1d2b111e0c7cdcb7c4414e','Immutable release lock changed');
const lock=JSON.parse(lockBytes);
assert.equal(lock.source_revision,'3e3b9b44cb2e47db3c752eeb22584b1135aef575');
assert.equal(lock.release_authorized,false);
assert.equal(lock.rollback_accepted,false);
assert.equal(lock.review_only,true);
assert.equal(lock.sql_sources.length,23);
assert.equal(new Set(lock.sql_sources.map(x=>x.path)).size,23);
const wrapped=new Set([1,2,3,4,5,6,7,8,9,10,11,12,14,15,19,20,21]);
const sqlSources=[];
for(const [i,pin] of lock.sql_sources.entries()){
 assert.equal(pin.order,i+1);
 assert.equal(pin.phase,i<13?'reviewed-prerequisite':'reviewed-delta');
 assert.match(pin.path,/^(?:supabase\/(?:migrations\/)?|docs\/sql\/)[a-z0-9_]+\.sql$/);
 assert.doesNotMatch(pin.path,/sandbox|p139_no_reissue/);
 const bytes=await readFile(root+pin.path);
 assert.equal(bytes.length,pin.bytes);
 assert.equal(gitBlob(bytes),pin.git_blob);
 let sql=bytes.toString('utf8');
 const begin=sql.match(/^[ \t]*begin;[ \t]*$/gmi)||[];
 const commit=sql.match(/^[ \t]*commit;[ \t]*$/gmi)||[];
 assert.equal(begin.length,wrapped.has(pin.order)?1:0,pin.path);
 assert.equal(commit.length,begin.length,pin.path);
 if(begin.length){
   sql=sql.replace(/^[ \t]*begin;[ \t]*$/mi,'').replace(/^[ \t]*commit;[ \t]*$/mi,'');
 }
 assert.doesNotMatch(sql,/^[ \t]*(?:begin|commit|rollback|start transaction|prepare transaction|commit prepared)\s*;/mi,pin.path);
 const local=sql.match(/^[ \t]*set local [^\r\n]+;[ \t]*$/gmi)||[];
 assert.deepEqual(local,pin.order===12?['set local search_path=pg_catalog,extensions,public;']:[],pin.path+' unexpected local setting');
 sqlSources.push({...pin,sql});
}
async function baselineReady(){
 // Identical 14-file reviewed baseline, not a production replay.
   const before = await native();
  assert.ok(before.some(row => row.schema === 'auth' && row.name === 'uid'));
  assert.ok(before.some(row => row.schema === 'storage' && row.name === 'foldername'));
  const initial = (await db.query("select (select count(*) from auth.users)::int users,(select count(*) from storage.objects)::int objects,(select count(*) from information_schema.tables where table_schema in('public','private') and table_type='BASE TABLE')::int app_tables")).rows[0];
  assert.deepEqual(initial, { users: 0, objects: 0, app_tables: 0 });
  assert.equal(manifest.application_object_owner, 'postgres');
  const managedDefaultsBefore = await verifyManagedDefaultPrivileges(db, manifest.managed_default_privileges);
  await db.query("select set_config('bite.managed_defaults_verified','on',false)");
  await db.query(baseline);
  assert.deepEqual(await verifyManagedDefaultPrivileges(db, manifest.managed_default_privileges), managedDefaultsBefore, 'Native managed default ACLs changed during application installation');
  assert.deepEqual(await native(), before, 'Baseline must preserve the actual native Auth/Storage function implementations');
  const pristine = (await db.query("select (select count(*) from auth.users)::int users,(select count(*) from storage.objects)::int objects,(select count(*) from vault.secrets)::int secrets")).rows[0];
  assert.deepEqual(pristine, { users: 0, objects: 0, secrets: 0 }, 'No production identities, objects or provider credentials belong in this gate');
  for (const migration of [...source,...bookingSources]) {
    await db.query(migration.sql);
    console.log(`Applied reviewed migration: ${migration.name}`);
  }

  assert.deepEqual(await native(),before,'Preserve native Auth/Storage');
  assert.deepEqual(await verifyManagedDefaultPrivileges(db,manifest.managed_default_privileges),managedDefaultsBefore);
  return {before,managedDefaultsBefore};
}
async function installCombined(){
 const [original]=await rows("select pg_catalog.current_setting('search_path') as path,pg_catalog.txid_current()::text as xid");
 for(const p of sqlSources){
  await db.query(p.sql);
  // Preserve original per-file SET LOCAL behavior inside the shared envelope.
  // Weekly-settlement trailing verification remains read-only in this transaction.
  await db.query("select pg_catalog.set_config('search_path',$1,true)",[original.path]);
  const [after]=await rows("select pg_catalog.current_setting('search_path') as path,pg_catalog.txid_current()::text as xid");
  assert.deepEqual(after,original,'Source escaped transaction or leaked search path: '+p.path);
  console.log('LOCKED_SOURCE '+p.order+'/23 '+p.path);
 }
}
const allowedNewAnon=new Set(['bite_room_guest_entry_v1','bite_room_guest_view_v1','bite_room_guest_quote_v1','bite_guest_food_submit_v1','bite_guest_food_status_v1','bite_guest_food_list_v1','bite_guest_assistance_submit_v1','bite_guest_assistance_list_v1','bite_public_target_stay_offers_v1']);
function reviewCompatibility(beforeSec,afterSec){
 const before=new Map(beforeSec.exposed.map(x=>[key(x),x]));
 const after=new Map(afterSec.exposed.map(x=>[key(x),x]));
 const lost=[];
 for(const [k,old] of before){
  if(!old.anon&&!old.authenticated)continue;
  const current=after.get(k);
  if(!current||old.anon&&!current.anon||old.authenticated&&!current.authenticated||old.arguments!==current.arguments||old.result!==current.result)lost.push(k);
 }
 assert.deepEqual(lost,[],'Existing public RPC signature or caller grant lost');
 const widened=afterSec.exposed.filter(x=>x.anon&&!before.get(key(x))?.anon);
 assert.ok(widened.every(x=>allowedNewAnon.has(x.name)),'Unexpected newly anonymous RPC');
 assert.deepEqual(new Set(widened.map(x=>x.name)),allowedNewAnon,'Reviewed public endpoint set drift');
 const unsafeBefore=new Set(beforeSec.tables.filter(unsafe).map(key));
 assert.deepEqual(afterSec.tables.filter(unsafe).map(key).filter(k=>!unsafeBefore.has(k)),[],'New exposed unsafe relation');
 const unsafeFnBefore=new Set(beforeSec.exposed.filter(unsafeFunctions).map(key));
 assert.deepEqual(afterSec.exposed.filter(unsafeFunctions).map(key).filter(k=>!unsafeFnBefore.has(k)),[],'New callable definer without fixed search path');
 const prior=new Set(beforeSec.tables.map(key));
 const newPrivate=afterSec.tables.filter(x=>x.schema!=='public'&&!prior.has(key(x))&&['r','p'].includes(x.kind));
 assert.ok(newPrivate.every(x=>x.rls&&!x.anon&&!x.authenticated),'Unsafe new private relation');
 assert.deepEqual(afterSec.usage,beforeSec.usage,'Schema usage changed');
 for(const n of ['bite_claim_live_checkout_v1','bite_record_live_checkout_unpaid_v1','bite_record_live_checkout_paid_conflict_v1','bite_record_verified_refund_observation']){
  const matching=afterSec.exposed.filter(x=>x.name===n);
  assert.ok(matching.length===1&&matching[0].service&&!matching[0].anon&&!matching[0].authenticated,n+' role access');
 }
 for(const n of ['bite_outlet_claim_status_v1','bite_request_outlet_claim_v1']){
  const matching=afterSec.exposed.filter(x=>x.name===n);
  assert.ok(matching.length===1&&matching[0].authenticated&&!matching[0].anon&&!matching[0].definer,n+' role access');
 }
 return {lostPublicContracts:lost.length,newReviewedAnon:widened.map(x=>x.name).sort(),newPrivateRelations:newPrivate.length};
}
const checks=[];
try{
 const managed=await baselineReady();
 await db.query("notify pgrst, 'reload schema'");
 for(let i=0;;i++){
  const response=await api(config,null,'/rest/v1/rpc/bite_owner_pro_hotel_workspace',{method:'POST',body:{p_property:randomUUID()}});
  if(response.data?.code!=='PGRST202')break;
  assert.ok(i<40,'Native schema reload timed out');await new Promise(r=>setTimeout(r,250));
 }
 // One disposable native identity/property solely to check old-client read compatibility.
 const email='atomic-release-'+randomUUID()+'@example.invalid',password=randomUUID()+'aA9!';
 const user=expectOK(await api(config,{token:config.SERVICE_ROLE_KEY},'/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Synthetic atomic review'}}}),'disposable user');
 const login=expectOK(await api(config,null,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),'disposable login');
 assert.equal(login.user.id,user.id);
 const actor={id:user.id,token:login.access_token};
 const property=await rpc(config,actor,'bite_create_property',{p_name:'Synthetic atomic rollback sentinel',p_type:'hotel',p_request:randomUUID()});
 const oldWorkspace=await rpc(config,actor,'bite_owner_pro_hotel_workspace',{p_property:property});
 assert.ok(oldWorkspace&&typeof oldWorkspace==='object'&&!Array.isArray(oldWorkspace));
 const inventory=await dataInventory(),beforeData=await dataFingerprint(inventory),beforeCatalog=await catalog(),beforeSec=await security();
 const initialHash=digest(beforeCatalog);
 let stagedHash;
 await db.query('BEGIN');
 try{
  await installCombined();
  const staged=await catalog();stagedHash=digest(staged);
  assert.notEqual(stagedHash,initialHash);
  assert.deepEqual(await dataFingerprint(inventory),beforeData,'Candidate transaction changed existing row projections');
  reviewCompatibility(beforeSec,await security());
  await db.query('ROLLBACK');
 }catch(error){await db.query('ROLLBACK');throw error}
 assert.equal(digest(await catalog()),initialHash,'Atomic rollback must restore complete reviewed catalog including extension metadata');
 assert.deepEqual(await dataFingerprint(inventory),beforeData,'Atomic rollback altered existing rows');
 checks.push('All 23 locked sources share one transaction; rollback restores existing catalog and rows');
 // Verify the same forward-only compatible backend after a disposable commit.
 await db.query('BEGIN');
 try{
  await installCombined();
  assert.equal(digest(await catalog()),stagedHash,'Second envelope catalog differs from reviewed staged catalog');
  assert.deepEqual(await dataFingerprint(inventory),beforeData);
  await db.query('COMMIT');
 }catch(error){await db.query('ROLLBACK');throw error}
 const final=await catalog(),afterSec=await security();
 assert.equal(digest(final),stagedHash);
 const compatibility=reviewCompatibility(beforeSec,afterSec);
 assert.deepEqual(await native(),managed.before);
 assert.deepEqual(await verifyManagedDefaultPrivileges(db,manifest.managed_default_privileges),managed.managedDefaultsBefore);
 assert.deepEqual(await dataFingerprint(inventory),beforeData);
 checks.push('Committed additive backend preserves old public contracts and existing rows; new private/financial role boundaries checked');
 await db.query("notify pgrst, 'reload schema'");
 let updated;
 for(let i=0;;i++){
  updated=await rpc(config,actor,'bite_owner_pro_hotel_workspace',{p_property:property});
  if(updated?.named_checkin_receipts===true&&updated?.guest_service_inbox)break;
  assert.ok(i<40,'Updated workspace not available');await new Promise(r=>setTimeout(r,250));
 }
 for(const k of Object.keys(oldWorkspace))assert.ok(Object.hasOwn(updated,k),'Old workspace key missing: '+k);
 assert.deepEqual(await dataFingerprint(inventory),beforeData);
 checks.push('Same authenticated old workspace RPC succeeds after commit and retains all previous keys plus named receipts and guest inbox');
 await evidence('v1-atomic-release-rehearsal',{status:'passed',checks,pinnedSourceCount:23,initialCatalogSha256:initialHash,stagedCatalogSha256:stagedHash,existingTables:inventory.length,compatibility,originalLockBlob:'2d0455f99349a527ac1d2b111e0c7cdcb7c4414e',scope:'Disposable native pre-candidate baseline; combined precommit rollback and postcommit old workspace compatibility only; not production migration or hosted rollback acceptance',oldScenarioSuitesRerun:0,providerCalls:0,releaseAuthorized:false});
 console.log('V1_ATOMIC_23_SOURCE_REHEARSAL_PASS');
}catch(error){await evidence('v1-atomic-release-rehearsal',{status:'failed',checks,oldScenarioSuitesRerun:0,releaseAuthorized:false});throw error}
finally{await db.end()}
