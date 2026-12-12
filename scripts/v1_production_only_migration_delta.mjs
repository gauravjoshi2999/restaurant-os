// Remaining release compatibility only; no historical scenario scripts are executed.
// This uses an empty, egress-blocked native stack. Never target a linked project.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {root,loadLocalConfig,connect,api,rpc,expectOK,evidence} from './owner_pro_supabase_lib.mjs';
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED,'1');
const config=await loadLocalConfig(process.argv[2]),db=await connect(config);
const checks=[],pass=x=>{checks.push(x);console.log('PASS '+x)};
const pins=[["docs/sql/hotel_manual_ota_reference_candidate.sql","5be038c23099829c2b5695dc4ecb21317e5e685e"],["supabase/owner_shared_expense_projection_candidate.sql","7a46f40b03293157436e050fe34c0bbd4ffd4207"],["docs/sql/universal_property_directory_candidate.sql","c27b8b7740f009a5682a727ee8afa5fd1c64811b"],["docs/sql/property_public_presence_candidate.sql","5e232facd06c52b39bc0ae9d3296947963a39563"],["docs/sql/property_stay_preview_mapping_candidate.sql","5aefd2f11723003a41a574fb5780adf183f2ede1"],["docs/sql/live_checkout_durable_guard_candidate.sql","1bee0a4246781b63cf53be949d8503d98da86967"],["supabase/verified_refund_observation_candidate.sql","fc36a3e7f78faeaee954c0b3fe951151c4350b43"],["supabase/weekly_settlement_drafts.sql","9d8713fcadf90dd644332605bca8365a69f636ed"],["supabase/migrations/20261210080231_smart_order_eta.sql","ceb9283e2952912532fd2e0a1a73cf9e84a13462"],["docs/sql/owner_outlet_claim_candidate.sql","712a1d7df49a933ad65e1fa93783206af7259b1f"]];
const schemas="('public','private','bite_private','auth','storage')";
const qi=x=>'"'+x.replaceAll('"','""')+'"';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const rows=async(q,p)=> (await db.query(q,p)).rows;
// A full deterministic catalog fingerprint, including access and constraints.
// OIDs and stats are excluded: transactional DDL may allocate discarded OIDs.
async function catalog(){
 const result={};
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
const sqlSources=[];
assert.equal(pins.length,10);
assert.ok(pins.every(([p])=>!p.includes('sandbox_refund_reconciliation')));
// Existing sandbox objects can exist; their catalog definitions must not change.
function sandboxCatalog(c){return Object.fromEntries(Object.entries(c).filter(([k])=>!['schemas','defaultAcl'].includes(k)).map(([k,v])=>[k,v.filter(row=>[row.proname,row.relname,row.tablename,row.conname,row.tgname,row.policyname,row.definition].some(x=>typeof x==='string'&&/sandbox/i.test(x)))]));}
const sandboxDeltaKeys=['public.bite_owner_adjust_preparation_v1','public.bite_customer_preparation_v1','public.bite_outlet_claim_status_v1','public.bite_request_outlet_claim_v1'];
for(const [path,expected] of pins){
 const bytes=await readFile(root+path);
 const actual=createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
 assert.equal(actual,expected,'Changed pinned source '+path);
 let sql=bytes.toString('utf8');
 // Only strip the single explicit outer transaction pair. Never silently
 // flatten nested transaction control or permit an embedded COMMIT.
 const begins=sql.match(/^begin;\s*$/gmi)||[],commits=sql.match(/^commit;\s*$/gmi)||[];
 assert.equal(begins.length,commits.length,path+' transaction markers');
 assert.ok(begins.length<=1,path+' multiple transaction markers');
 if(begins.length)sql=sql.replace(/^begin;\s*$/mi,'').replace(/^commit;\s*$/mi,'');
 assert.ok(!/^(?:rollback|commit|begin|start transaction)\s*;/mi.test(sql),path+' unsafe transaction boundary');
 sqlSources.push({path,sql});
}
async function install(){
 for(const {path,sql} of sqlSources){await db.query(sql);console.log('APPLIED '+path)}
}
try{
 // A genuine native local user and canonical property are rollback sentinels.
 const email='release-rollback-'+randomUUID()+'@example.invalid',password=randomUUID()+'aA9!';
 const user=expectOK(await api(config,{token:config.SERVICE_ROLE_KEY},'/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Synthetic Rollback'}}}),'disposable account');
 const login=expectOK(await api(config,null,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),'disposable login');
 const actor={id:user.id,token:login.access_token};
 const property=await rpc(config,actor,'bite_create_property',{p_name:'Synthetic rollback sentinel',p_type:'hybrid',p_request:randomUUID()});
 const inventory=await dataInventory(),beforeData=await dataFingerprint(inventory),before=await catalog(),beforeSec=await security();
 const beforeHash=digest(before), sandboxBefore=sandboxCatalog(before);
 assert.ok(sandboxBefore.relations.some(r=>r.relname==='bite_sandbox_order_drafts'),'Expected existing sandbox baseline');
 assert.ok(sandboxBefore.routines.some(r=>r.proname==='bite_my_sandbox_orders'),'Expected existing sandbox RPC baseline');
 assert.ok(!before.columns.some(r=>r.relname==='bite_sandbox_order_drafts'&&['sandbox_refunded_paise','sandbox_refund_revision'].includes(r.attname)),'Baseline must not contain the excluded sandbox refund candidate');
 assert.ok(!before.routines.some(r=>r.proname==='bite_sandbox_refund_guard'));
 // Test one real database transaction through all remaining candidate files.
 await db.query('BEGIN');
 try{
  await install();
  const staged=await catalog();
  assert.deepEqual(sandboxCatalog(staged),sandboxBefore,'Staged production-only catalog must not change sandbox objects');
  assert.ok(!staged.columns.some(r=>r.relname==='bite_sandbox_order_drafts'&&['sandbox_refunded_paise','sandbox_refund_revision'].includes(r.attname)));
  assert.notEqual(digest(staged),beforeHash,'Candidate migration did not actually alter catalog');
  assert.deepEqual(await dataFingerprint(inventory),beforeData,'Staged DDL modified existing data');
  await db.query('ROLLBACK');
 }catch(e){await db.query('ROLLBACK');throw e}
 const rolled=await catalog();
 assert.equal(digest(rolled),beforeHash,'Rollback did not restore exact catalog fingerprint');
 assert.deepEqual(await dataFingerprint(inventory),beforeData,'Rollback lost or changed existing rows');
 pass('Ten production-candidate SQL files (sandbox refund excluded) installed together; exact rollback restored catalog and synthetic rows');
 // Install again solely to review the committed schema, not to rerun old tests.
 await db.query('BEGIN');try{await install();await db.query('COMMIT')}catch(e){await db.query('ROLLBACK');throw e}
 const final=await catalog(),afterSec=await security();
 assert.deepEqual(sandboxCatalog(final),sandboxBefore,'Committed production-only catalog must not change sandbox objects');
 assert.ok(!final.columns.some(r=>r.relname==='bite_sandbox_order_drafts'&&['sandbox_refunded_paise','sandbox_refund_revision'].includes(r.attname)));
 assert.ok(!final.routines.some(r=>r.proname==='bite_sandbox_refund_guard'));
 for(const name of sandboxDeltaKeys){const f=afterSec.exposed.filter(x=>x.schema+'.'+x.name===name);assert.equal(f.length,1,name);assert.ok(f[0].authenticated&&!f[0].anon&&!f[0].definer,name);}
 pass('Sandbox catalog unchanged and four production ETA/Owner Claim public RPCs authenticated-only');
 assert.notEqual(digest(final),beforeHash);
 assert.deepEqual(await dataFingerprint(inventory),beforeData,'Committed migration modified existing rows');
 assert.deepEqual(afterSec.usage,beforeSec.usage,'Schema usage permissions changed');
 const prior=new Map(beforeSec.exposed.map(t=>[key(t),t])),after=new Map(afterSec.exposed.map(t=>[key(t),t]));
 const contractChanges=[],lost=[];
 for(const [name,old] of prior){
  if(!old.anon&&!old.authenticated)continue;
  const current=after.get(name);
  if(!current||old.anon&&!current.anon||old.authenticated&&!current.authenticated||old.arguments!==current.arguments||old.result!==current.result)lost.push(name);
 }
 for(const [name,now] of after){const old=prior.get(name);if(JSON.stringify(old)!==JSON.stringify(now))contractChanges.push({name,old:old||null,now})}
 // No previous client RPC was removed, widened anonymously, or changed shape.
 const widenedAnon=afterSec.exposed.filter(x=>x.anon&&!prior.get(key(x))?.anon).map(key);
 const expectedAnon=new Set(['public.bite_public_target_stay_offers_v1(p_property uuid, p_arrival date, p_departure date, p_adults integer, p_children integer)']);
 const unexpectedAnon=widenedAnon.filter(x=>!expectedAnon.has(x));
 const beforeUnsafe=new Set(beforeSec.tables.filter(unsafe).map(key));
 const newUnsafe=afterSec.tables.filter(unsafe).map(key).filter(k=>!beforeUnsafe.has(k));
 const beforeFnUnsafe=new Set(beforeSec.exposed.filter(unsafeFunctions).map(key));
 const newFnUnsafe=afterSec.exposed.filter(unsafeFunctions).map(key).filter(k=>!beforeFnUnsafe.has(k));
 const priorTables=new Set(beforeSec.tables.map(key));
 const privateNew=afterSec.tables.filter(t=>t.schema!=='public'&&!priorTables.has(key(t))&&['r','p'].includes(t.kind));
 const privateUnsafe=privateNew.filter(t=>!t.rls||t.anon||t.authenticated).map(key);
 const serviceOnly=['bite_claim_live_checkout_v1','bite_record_live_checkout_unpaid_v1','bite_record_live_checkout_paid_conflict_v1','bite_record_verified_refund_observation'];
 const serviceErrors=serviceOnly.filter(n=>!afterSec.exposed.some(t=>t.name===n&&t.service&&!t.anon&&!t.authenticated));
 const review={lost,widenedAnon,unexpectedAnon,newUnsafe,newFnUnsafe,privateUnsafe,serviceErrors,contractChanges,privateNew:privateNew.map(key)};
 await evidence('v1-production-only-catalog-delta',{beforeCatalogSha256:beforeHash,afterCatalogSha256:digest(final),existingTables:inventory.length,review,oldTestsRerun:0});
 assert.deepEqual(lost,[],'Existing old-client public RPC contract changed');
 assert.deepEqual(unexpectedAnon,[],'Unexpected newly anonymous public function');
 assert.deepEqual(newUnsafe,[],'New exposed unsafe relation');
 assert.deepEqual(newFnUnsafe,[],'New callable definer lacks fixed search path');
 assert.deepEqual(privateUnsafe,[],'New private relation has direct client access or lacks RLS');
 assert.deepEqual(serviceErrors,[],'Service-only RPC exposure changed');
 pass('Committed combined catalog preserves old RPC signatures and ACLs; only reviewed public addition; no new unprotected relations or mutable-search-path callable definer');
 await db.query("notify pgrst, 'reload schema'");
 // Old-client property read on the same authenticated identity; no old acceptance suite.
 const [sentinel]=await rows("select id,name from public.bite_properties where id=$1",[property]);
 assert.equal(sentinel?.name,'Synthetic rollback sentinel');
 assert.deepEqual(await dataFingerprint(inventory),beforeData);
 pass('Pre-existing synthetic owner/property and all existing row projections preserved after committed migration');
 await evidence('v1-production-only-migration-rollback',{status:'passed',checks,pinned:pins,existingTables:inventory.length,beforeCatalogSha256:beforeHash,afterCatalogSha256:digest(final),rollbackCatalogExact:true,sandboxRefundExcluded:true,sandboxCatalogUnchanged:true,productionSqlFiles:10,oldTestsRerun:0,realProviderCalls:0,scope:'production-only ten-file delta after existing disposable bootstrap; no sandbox refund candidate, hosted production migration, post-commit destructive rollback or live acceptance'});
 console.log('V1_PRODUCTION_ONLY_MIGRATION_DELTA_4_PASS');
}catch(e){await evidence('v1-production-only-migration-rollback',{status:'failed',checks,oldTestsRerun:0});throw e}finally{await db.end()}
