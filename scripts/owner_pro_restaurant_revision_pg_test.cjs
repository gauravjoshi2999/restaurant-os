/* Disposable PostgreSQL regression: actual restaurant row shape, RLS and
 * catalog-captured Owner/Admin guard chain. No application/customer data. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
if(!process.env.BITE_QA_PG_MODULE&&process.env.BITE_ALLOW_DISPOSABLE_PG!=='1')throw Error('Explicit disposable PostgreSQL opt-in required.');
const {Client}=require(process.env.BITE_QA_PG_MODULE||'pg');
const connection={host:process.env.PGHOST||'127.0.0.1',port:Number(process.env.PGPORT||5432),user:process.env.PGUSER||'postgres',password:process.env.PGPASSWORD};
if(!['127.0.0.1','localhost','::1'].includes(connection.host))throw Error('Only disposable loopback PostgreSQL is permitted.');
const DB='bite_pro_restaurant_revision_test';
if(!/^bite_pro_[a-z0-9_]+_test$/.test(DB))throw Error('Unsafe disposable database name.');
const repo=path.resolve(__dirname,'..'),migration='supabase/migrations/20261130031921_owner_professional_restaurant_revision.sql';
const I={owner:randomUUID(),other:randomUUID(),manager:randomUUID(),staff:randomUUID(),admin:randomUUID(),r:randomUUID(),r2:randomUUID(),future:randomUUID(),p:randomUUID(),p2:randomUUID()};
const clients=[],checks=[];
const read=f=>fs.readFileSync(path.join(repo,f),'utf8');
async function open(database=DB,name='revision-admin'){const c=new Client({...connection,database,application_name:name});await c.connect();clients.push(c);await c.query("set statement_timeout='8s';set lock_timeout='6s';set timezone='UTC'");return c;}
async function sign(c,user){await c.query('reset role');await c.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);await c.query('set role authenticated');}
function pass(label){checks.push(label);console.log('PASS '+label);}
async function main(){
 const server=await open('postgres');await server.query(`drop database if exists ${DB} with(force)`);await server.query(`create database ${DB}`);await server.end();clients.splice(clients.indexOf(server),1);
 const admin=await open(),c=await open(DB,'revision-owner'),peer=await open(DB,'revision-concurrent-owner');
 await admin.query(read('scripts/fixtures/owner_pro_restaurant_revision_base.sql'));
 await admin.query('insert into auth.users(id)select unnest($1::uuid[])',[[I.owner,I.other,I.manager,I.staff,I.admin]]);
 await admin.query('insert into platform_admins(user_id)values($1)',[I.admin]);
 await admin.query("insert into restaurants(id,name,created_by,status,onboarding_status,updated_at)values($1,'Synthetic revision outlet A',$4,'Active','approved','2026-01-01 00:00:00+00'),($2,'Synthetic revision outlet B',$5,'Lead added','pending','2026-01-01 00:00:00+00'),($3,'Synthetic future revision',$4,'Active','approved','2200-01-01 00:00:00+00')",[I.r,I.r2,I.future,I.owner,I.other]);
 await admin.query('insert into bite_businesses(id,owner_id)values($1,$2),($3,$4)',[I.p,I.owner,I.p2,I.other]);
 await admin.query("insert into bite_properties(id,business_id,name,capabilities)values($1,$1,'Synthetic property A',array['restaurant_menu']),($2,$2,'Synthetic property B',array['restaurant_menu'])",[I.p,I.p2]);
 await admin.query("insert into bite_property_members(property_id,user_id,role)values($1,$2,'owner'),($1,$3,'manager'),($1,$4,'cashier'),($5,$6,'owner')",[I.p,I.owner,I.manager,I.staff,I.p2,I.other]);
 await admin.query('insert into bite_property_outlets values($1,$2)',[I.p,I.r]);
 await admin.query('insert into bite_outlet_applications values($1,$2)',[I.p2,I.r2]);
 await admin.query("insert into restaurant_members(restaurant_id,user_id,role)values($1,$2,'manager'),($1,$3,'staff')",[I.r,I.manager,I.staff]);
 await admin.query('insert into menu_items(restaurant_id,is_available)values($1,true)',[I.r]);
 await sign(c,I.owner);await sign(peer,I.owner);
 const row=async(id=I.r,client=admin)=>(await client.query("select id,updated_at::text as version,(extract(epoch from updated_at)*1000000)::bigint::text as micros,contact_person,city,default_delivery_fee,platform_commission_rate,is_published,status,onboarding_status from restaurants where id=$1",[id])).rows[0];
 const audit=async(id=I.r)=>(await admin.query('select count(*)::int n from bite_operation_audit where entity_id=$1',[id])).rows[0].n;
 const beforeBaseline=await row();await c.query("update restaurants set contact_person='Synthetic baseline change'where id=$1",[I.r]);assert.equal((await row()).version,beforeBaseline.version);pass('Existing actual guard chain reproduces the missing restaurant revision before the migration');
 const guardSnapshot=async()=>(await admin.query("select t.tgname,pg_get_triggerdef(t.oid) as trigger_definition,md5(pg_get_functiondef(t.tgfoid)) as function_md5 from pg_trigger t where t.tgrelid='public.restaurants'::regclass and not t.tgisinternal and t.tgname<>'zz_owner_professional_restaurant_revision'order by t.tgname")).rows;
 const accessSnapshot=async()=>({acl:(await admin.query("select relacl::text from pg_class where oid='public.restaurants'::regclass")).rows[0].relacl,policies:(await admin.query("select policyname,permissive,roles,cmd,qual,with_check from pg_policies where schemaname='public'and tablename='restaurants'order by policyname")).rows});
 const originalGuards=await guardSnapshot(),originalAccess=await accessSnapshot(),originalRow=await row(),originalAudit=await audit();assert.equal(originalGuards.length,9);
 await admin.query(read(migration));
 assert.deepEqual(await guardSnapshot(),originalGuards);assert.deepEqual(await accessSnapshot(),originalAccess);assert.equal((await row()).version,originalRow.version);assert.equal(await audit(),originalAudit);
 const order=(await admin.query("select tgname from pg_trigger where tgrelid='public.restaurants'::regclass and not tgisinternal and (tgtype&2)=2 and (tgtype&16)=16 order by tgname")).rows.map(r=>r.tgname);assert.equal(order.at(-1),'zz_owner_professional_restaurant_revision');
 const proc=(await admin.query("select p.prosecdef,p.proconfig,has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_execute,has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute from pg_proc p where p.oid='private.owner_professional_restaurant_revision()'::regprocedure")).rows[0];assert.equal(proc.prosecdef,false);assert.deepEqual(proc.proconfig,['search_path=""']);assert.equal(proc.auth_execute,false);assert.equal(proc.anon_execute,false);pass('Additive migration leaves all nine guards, table grants/RLS, current rows and audit unchanged; new invoker trigger runs last');
 let before=await row(),updated=await c.query("update restaurants set contact_person='Synthetic legacy writer'where id=$1 returning updated_at::text as version",[I.r]);assert.equal(updated.rowCount,1);let after=await row();assert(BigInt(after.micros)>BigInt(before.micros));assert.equal(updated.rows[0].version,after.version);pass('Legacy direct UPDATE advances the same server-owned revision without requiring a new RPC');
 const auditBeforeStale=await audit();assert.equal((await c.query("update restaurants set contact_person='Stale writer'where id=$1 and updated_at=$2::timestamptz returning id",[I.r,before.version])).rowCount,0);assert.equal((await row()).contact_person,'Synthetic legacy writer');assert.equal(await audit(),auditBeforeStale);pass('Stale UI compare-and-swap affects zero rows and creates no phantom audit event');
 before=await row();updated=await c.query("update restaurants set default_delivery_fee=25.05 where id=$1 and updated_at=$2::timestamptz returning updated_at::text as version",[I.r,before.version]);assert.equal(updated.rowCount,1);assert(BigInt((await row()).micros)>BigInt(before.micros));pass('Fresh UI compare-and-swap succeeds and returns its exact microsecond revision');
 // Hold the first real row lock, verify a second authenticated connection waits,
 // then commit. PostgreSQL rechecks the second writer's stale WHERE predicate.
 before=await row();await c.query('begin');const winner=await c.query("update restaurants set default_delivery_fee=41.25 where id=$1 and updated_at=$2::timestamptz returning id",[I.r,before.version]);assert.equal(winner.rowCount,1);
 const second=peer.query("update restaurants set default_delivery_fee=99.99 where id=$1 and updated_at=$2::timestamptz returning id",[I.r,before.version]);
 let waited=false;for(let attempt=0;attempt<50;attempt++){const activity=(await admin.query('select wait_event_type from pg_stat_activity where pid=$1',[peer.processID])).rows[0];if(activity?.wait_event_type==='Lock'){waited=true;break;}await new Promise(resolve=>setTimeout(resolve,10));}
 assert(waited,'Second real connection must be waiting on the first row lock');await c.query('commit');assert.equal((await second).rowCount,0);assert.equal(Number((await row()).default_delivery_fee),41.25);pass('Two concurrent authenticated writers using one revision produce exactly one winner after row-lock recheck');
 await c.query('begin');const txNow=(await c.query('select now()::text as time')).rows[0].time;before=await row();
 const firstTx=(await c.query("update restaurants set contact_person='Same transaction one'where id=$1 returning (extract(epoch from updated_at)*1000000)::bigint::text as micros",[I.r])).rows[0];
 const nextTx=(await c.query("update restaurants set contact_person='Same transaction two'where id=$1 returning (extract(epoch from updated_at)*1000000)::bigint::text as micros",[I.r])).rows[0];
 assert(BigInt(nextTx.micros)>BigInt(firstTx.micros));assert.equal((await c.query('select now()::text as time')).rows[0].time,txNow);await c.query('commit');pass('Two changes inside one transaction advance monotonically even though transaction now() is constant');
 for(const value of ['1900-01-01 00:00:00+00','2500-01-01 00:00:00+00',null,'infinity','-infinity']){
  before=await row();const result=await c.query("update restaurants set updated_at=$2::timestamptz where id=$1 returning isfinite(updated_at)as finite,updated_at<=clock_timestamp()+interval'1 second'as near_clock",[I.r,value]);assert.equal(result.rowCount,1);after=await row();assert(BigInt(after.micros)>BigInt(before.micros));assert.equal(result.rows[0].finite,true);assert.equal(result.rows[0].near_clock,true);
 }
 pass('Caller past/future/NULL/infinite timestamps cannot set or regress the next revision');
 before=await row();await c.query('update restaurants set city=city where id=$1',[I.r]);assert(BigInt((await row()).micros)>BigInt(before.micros));pass('A SQL row UPDATE with unchanged field values still advances its CAS revision');
 const futureBefore=await row(I.future);await c.query("update restaurants set contact_person='Future-stamp legacy correction'where id=$1",[I.future]);assert.equal(BigInt((await row(I.future)).micros)-BigInt(futureBefore.micros),1n);pass('A future legacy timestamp advances by one microsecond instead of moving backwards to the wall clock');
 const rejected=async(label,sql,args,pattern)=>{const old=await row(),oldAudit=await audit();await assert.rejects(()=>c.query(sql,args),pattern);assert.equal((await row()).version,old.version);assert.equal(await audit(),oldAudit);pass(label);};
 await rejected('Existing Owner approval/publication restriction still rejects and cannot change revision',"update restaurants set is_published=true,updated_at=null where id=$1",[I.r],/platform administrator|Platform Super Admin/i);
 await rejected('Existing Owner commission restriction still rejects',"update restaurants set platform_commission_rate=25 where id=$1",[I.r],/administrators.*commission/i);
 await rejected('Existing unapproved restaurant name change still rejects',"update restaurants set name='Forged identity'where id=$1",[I.r],/approval.*Settings|require Platform Admin approval/i);
 await rejected('Existing unapproved restaurant address change still rejects',"update restaurants set address='Forged address'where id=$1",[I.r],/require Platform Admin approval/i);
 await sign(c,I.manager);await rejected('Existing linked property staff owner-only guard still rejects Manager operations',"update restaurants set contact_person='Unauthorized manager edit'where id=$1",[I.r],/Owner has not allowed/i);
 await sign(c,I.other);assert.equal((await c.query("update restaurants set city='Foreign edit'where id=$1 returning id",[I.r])).rowCount,0);await sign(c,I.staff);assert.equal((await c.query("update restaurants set city='Staff edit'where id=$1 returning id",[I.r])).rowCount,0);await c.query('reset role');await c.query('set role anon');await assert.rejects(()=>c.query("update restaurants set city='Anonymous edit'where id=$1",[I.r]),/permission denied/i);pass('Foreign Owner, staff and anonymous writes remain blocked by original access controls');
 await sign(c,I.admin);await rejected('Existing Platform Admin operational-field guard still rejects kitchen changes',"update restaurants set estimated_prep_minutes=45 where id=$1",[I.r],/Only the Restaurant Owner/i);
 before=await row();await c.query('update restaurants set platform_commission_rate=12.50,is_published=true where id=$1',[I.r]);after=await row();assert.equal(Number(after.platform_commission_rate),12.5);assert.equal(after.is_published,true);assert(BigInt(after.micros)>BigInt(before.micros));pass('Allowed Platform Admin commission/publication update still succeeds with a new revision');
 const noMenuBefore=await row(I.r2);await assert.rejects(()=>c.query("update restaurants set status='Active',onboarding_status='approved',is_published=true where id=$1",[I.r2]),/available menu item/i);assert.equal((await row(I.r2)).version,noMenuBefore.version);
 await admin.query('insert into menu_items(restaurant_id,is_available)values($1,true)',[I.r2]);await c.query("update restaurants set status='Active',onboarding_status='approved',is_published=true where id=$1",[I.r2]);assert.equal((await row(I.r2)).is_published,true);assert.equal((await admin.query('select count(*)::int n from bite_property_outlets where property_id=$1 and restaurant_id=$2',[I.p2,I.r2])).rows[0].n,1);pass('Publication menu prerequisite and approved-outlet AFTER trigger remain authoritative');
 const newest=await row();const audited=(await admin.query("select (detail->'after'->>'updated_at')::timestamptz::text as version from bite_operation_audit where entity_id=$1 and action='restaurants:UPDATE' order by id desc limit 1",[I.r])).rows[0];assert.equal(audited.version,newest.version);assert.deepEqual(await guardSnapshot(),originalGuards);assert.deepEqual(await accessSnapshot(),originalAccess);pass('Existing audit receives the final server revision and all original guards/grants/RLS remain unchanged');
 console.log(JSON.stringify({status:'passed',postgres:(await admin.query('show server_version')).rows[0].server_version,groupCount:checks.length,checks},null,2));
}
main().catch(error=>{console.error(error.stack||error);process.exitCode=1;}).finally(async()=>{await Promise.allSettled(clients.map(c=>c.end()));});
