// Smart Order ETA delta on the previously reviewed combined native catalog.
// This uses an empty, egress-blocked native stack. Never target a linked project.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {root,loadLocalConfig,connect,api,rpc,expectOK,evidence} from './owner_pro_supabase_lib.mjs';
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED,'1');
const config=await loadLocalConfig(process.argv[2]),db=await connect(config);
const checks=[],pass=x=>{checks.push(x);console.log('PASS '+x)};
const pins=[["docs/sql/hotel_manual_ota_reference_candidate.sql","5be038c23099829c2b5695dc4ecb21317e5e685e"],["supabase/owner_shared_expense_projection_candidate.sql","7a46f40b03293157436e050fe34c0bbd4ffd4207"],["docs/sql/universal_property_directory_candidate.sql","c27b8b7740f009a5682a727ee8afa5fd1c64811b"],["docs/sql/property_public_presence_candidate.sql","5e232facd06c52b39bc0ae9d3296947963a39563"],["docs/sql/property_stay_preview_mapping_candidate.sql","5aefd2f11723003a41a574fb5780adf183f2ede1"],["docs/sql/live_checkout_durable_guard_candidate.sql","1bee0a4246781b63cf53be949d8503d98da86967"],["supabase/verified_refund_observation_candidate.sql","fc36a3e7f78faeaee954c0b3fe951151c4350b43"],["supabase/weekly_settlement_drafts.sql","9d8713fcadf90dd644332605bca8365a69f636ed"],["docs/sql/sandbox_refund_reconciliation_candidate.sql","33597d75593c62af712ab99f626916a0ee6ab917"]];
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
const mode=process.argv[3],migrationPath='supabase/migrations/20261210080231_smart_order_eta.sql';
const migration=await readFile(root+migrationPath,'utf8');
assert.equal(createHash('sha256').update(migration).digest('hex'),'044ac7ece727e043c6fd5e83edf3b8c6ba05f721fc8e9764bba26351102edf0d');
async function account(label){
 const email='smart-eta-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+'aA9!';
 const user=expectOK(await api(config,{token:config.SERVICE_ROLE_KEY},'/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Synthetic '+label}}}),'create disposable account');
 const login=expectOK(await api(config,null,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),'disposable login');
 assert.equal(login.user.id,user.id);return {id:user.id,token:login.access_token};
}
async function denied(actor,name,body){const r=await api(config,actor,'/rest/v1/rpc/'+name,{method:'POST',body});assert.equal(r.ok,false);assert.equal(r.data?.code,'42501');}
try{
 if(mode==='prepare'){
  await db.query('BEGIN');try{await install();await db.query('COMMIT')}catch(e){await db.query('ROLLBACK');throw e}
  await db.query("notify pgrst, 'reload schema'");
  console.log('Reviewed combined dependencies installed; no historical assertions invoked');
 }else if(mode==='verify'){
  const owner=await account('owner'),admin=await account('admin'),customer=await account('customer'),other=await account('other');
  await db.query('insert into public.platform_admins(user_id) values($1)',[admin.id]);
  const p=await rpc(config,owner,'bite_create_property',{p_name:'Synthetic ETA Kitchen',p_type:'restaurant',p_request:randomUUID()});
  const rid=(await rpc(config,owner,'bite_property_command',{p_property:p,p_action:'outlet_application',p_payload:{name:'Synthetic ETA Kitchen',city:'Synthetic City',address:'Synthetic address',phone:'9000000000',contact_person:'Synthetic Owner'},p_request:randomUUID()})).id;
  expectOK(await api(config,owner,'/rest/v1/restaurants?id=eq.'+rid,{method:'PATCH',body:{accepts_pickup:true,accepts_delivery:false,minimum_order_amount:0,opening_time:'00:00',closing_time:'00:00',is_temporarily_closed:false}}),'fixture outlet');
  expectOK(await api(config,owner,'/rest/v1/menu_items',{method:'POST',body:{restaurant_id:rid,name:'Synthetic Meal',price:200,is_available:true,dietary_type:'veg',is_vegetarian:true}}),'fixture menu');
  async function review(action){const row=expectOK(await api(config,admin,'/rest/v1/restaurants?id=eq.'+rid+'&select=updated_at'),'fixture revision')[0];return rpc(config,admin,'bite_super_admin_review_v1',{p_restaurant_id:rid,p_action:action,p_note:'Synthetic ETA integration',p_expected_updated_at:row.updated_at});}
  await review('approve');await rpc(config,owner,'bite_property_listing_command_v1',{p_property:p,p_channel:'restaurant',p_outlet:rid,p_action:'consent',p_expected:0,p_note:''});await review('publish');
  const order=randomUUID(),intent=randomUUID();
  await db.query('BEGIN');
  try{
   await db.query("select set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claims','{\"role\":\"service_role\"}',true),set_config('app.verified_checkout_activation','true',true)");
   await db.query("insert into public.orders(id,restaurant_id,order_code,channel,amount,status,order_date,created_by,customer_id,delivery_type,is_demo) values($1,$2,$3,'Own Platform',200,'Received',now(),$4,$4,'pickup',false)",[order,rid,'SYN-'+order,customer.id]);
   await db.query("insert into public.bite_live_checkout_intents(id,customer_id,restaurant_id,amount,currency,status,provider_order_id,activated_order_id,delivery_type,provider_attempted_at) values($1,$2,$3,200,'INR','activated',$4,$5,'pickup',now())",[intent,customer.id,rid,'bite_live_'+intent.replaceAll('-',''),order]);
   await db.query("insert into public.order_financials(id,order_id,restaurant_id,channel,food_subtotal,commissionable_food_value,commission_rate,commission_amount,customer_payable_amount,payment_status,provider_fee_actual,settlement_status,is_demo) values($1,$2,$3,'Own Platform',200,200,10,20,200,'paid',2,'not_ready',false)",[randomUUID(),order,rid]);
   await db.query('COMMIT');
  }catch(e){await db.query('ROLLBACK');throw e}
  const action=(action,payload)=>rpc(config,owner,'bite_owner_order_action_v1',{p_restaurant_id:rid,p_property_id:p,p_request_id:randomUUID(),p_action:action,p_payload:payload});
  await action('accept',{id:order,status:'Received',eta:20,note:'Synthetic private kitchen note'});
  const prior=(await db.query("select max(changed_at)::text started from public.order_status_history where order_id=$1 and to_status='Preparing'",[order])).rows[0];assert.ok(prior.started,'Actual canonical status-history trigger required');
  const inventory=await dataInventory(),beforeData=await dataFingerprint(inventory),before=await catalog(),beforeSec=await security();
  assert.equal((await rows("select to_regprocedure('public.bite_owner_adjust_preparation_v1(uuid,uuid,uuid,jsonb)') is null absent"))[0].absent,true);
  await db.query('BEGIN');try{await db.query(migration);assert.notEqual(digest(await catalog()),digest(before));assert.deepEqual(await dataFingerprint(inventory),beforeData);await db.query('ROLLBACK')}catch(e){await db.query('ROLLBACK');throw e}
  assert.equal(digest(await catalog()),digest(before));assert.deepEqual(await dataFingerprint(inventory),beforeData);
  pass('ETA DDL rollback restores reviewed combined catalog and synthetic row hashes');
  await db.query('BEGIN');try{await db.query(migration);await db.query('COMMIT')}catch(e){await db.query('ROLLBACK');throw e}
  const after=await catalog(),sec=await security();
  assert.deepEqual(await dataFingerprint(inventory),beforeData);
  for(const k of Object.keys(before).filter(k=>k!=='routines'))assert.deepEqual(after[k],before[k],'Unexpected change '+k);
  const keyFn=x=>x.nspname+'.'+x.proname+'('+x.args+')';
  const oldMap=new Map(before.routines.map(x=>[keyFn(x),x])),newMap=new Map(after.routines.map(x=>[keyFn(x),x]));
  const additions=after.routines.filter(x=>!oldMap.has(keyFn(x))).map(x=>x.nspname+'.'+x.proname).sort();
  assert.deepEqual(additions,['private.bite_adjust_preparation_v1','private.bite_customer_preparation_projection_v1','public.bite_customer_preparation_v1','public.bite_owner_adjust_preparation_v1']);
  for(const [k,old] of oldMap){const n=newMap.get(k);assert.ok(n,k);if(old.nspname==='public'&&old.proname==='bite_owner_restaurant_contract_v1'){assert.equal(n.acl,old.acl);assert.equal(n.owner,old.owner);}else assert.deepEqual(n,old,k);}
  assert.deepEqual(sec.tables,beforeSec.tables);assert.deepEqual(sec.usage,beforeSec.usage);
  for(const fn of sec.exposed.filter(x=>['bite_owner_adjust_preparation_v1','bite_customer_preparation_v1'].includes(x.name))){assert.equal(fn.anon,false);assert.equal(fn.authenticated,true);assert.equal(fn.definer,false);}
  pass('Committed ETA migration preserves prior tables, triggers, policies, routines and ACLs apart from reviewed additive functions and feature flag');
  await db.query("notify pgrst, 'reload schema'");
  const projectionBody={p_order_id:order};
  for(let i=0;;i++){const r=await api(config,customer,'/rest/v1/rpc/bite_customer_preparation_v1',{method:'POST',body:projectionBody});if(r.data?.code!=='PGRST202'){assert.ok(r.ok);break;}assert.ok(i<20,'Schema reload timed out');await new Promise(r=>setTimeout(r,250));}
  const first=await rpc(config,customer,'bite_customer_preparation_v1',projectionBody);
  assert.equal(first.eta_minutes,20);assert.deepEqual(Object.keys(first).sort(),['eta_minutes','order_id','ready_at']);
  assert.equal(await rpc(config,other,'bite_customer_preparation_v1',projectionBody),null);
  await denied(null,'bite_customer_preparation_v1',projectionBody);
  assert.deepEqual(expectOK(await api(config,customer,'/rest/v1/bite_owner_order_preparation?order_id=eq.'+order),'private preparation RLS'),[]);
  const prep=expectOK(await api(config,owner,'/rest/v1/bite_owner_order_preparation?order_id=eq.'+order+'&select=updated_at,eta_minutes'),'Owner preparation revision')[0];
  const body={p_restaurant_id:rid,p_property_id:p,p_request_id:randomUUID(),p_payload:{id:order,status:'Preparing',eta:30,expected_updated_at:prep.updated_at}};
  await denied(customer,'bite_owner_adjust_preparation_v1',body);await denied(null,'bite_owner_adjust_preparation_v1',body);
  const saved=await rpc(config,owner,'bite_owner_adjust_preparation_v1',body);
  const next=await rpc(config,customer,'bite_customer_preparation_v1',projectionBody);
  assert.equal(saved.eta_minutes,30);assert.equal(next.eta_minutes,30);assert.equal(next.ready_at,saved.ready_at);assert.equal(Date.parse(next.ready_at)-Date.parse(first.ready_at),600000);
  const flag=await rpc(config,owner,'bite_owner_restaurant_contract_v1',{p_restaurant_id:rid,p_property_id:p});assert.equal(flag.order_eta_adjustment,true);assert.equal(flag.atomic_pos,true);
  pass('Real native Auth and PostgREST expose only owned ETA, deny anonymous/customer mutation and synchronize server-confirmed adjustment');
  await evidence('smart-eta-native',{status:'passed',checks,priorSuitesRerun:0,scope:'reviewed native baseline + pinned combined candidates + actual ETA migration; synthetic Auth/API only, no providers'});
  console.log('SMART_ETA_NATIVE_3_PASS');
 }else throw Error('Choose prepare or verify');
}finally{await db.end()}
