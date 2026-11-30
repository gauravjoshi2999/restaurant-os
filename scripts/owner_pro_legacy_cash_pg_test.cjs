/* Isolated combined integration: audited legacy closing reopen, original guards and versioned reclose.
 * Synthetic empty DB only. Existing scoped hospitality functions are never stubbed.
 * Broad prerequisite table shapes come from checked-in sanitized metadata fixtures.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
if(!process.env.BITE_QA_PG_MODULE&&process.env.BITE_ALLOW_DISPOSABLE_PG!=='1')throw Error('Explicit disposable PostgreSQL opt-in required.');
const {Client}=require(process.env.BITE_QA_PG_MODULE||'pg');
const config={host:process.env.PGHOST||'127.0.0.1',port:Number(process.env.PGPORT||5432),user:process.env.PGUSER||'postgres',password:process.env.PGPASSWORD};
if(!['127.0.0.1','localhost','::1'].includes(config.host))throw Error('Only disposable loopback PostgreSQL is permitted.');
const ROOT=path.resolve(__dirname,'..'),DB='bite_pro_legacy_cash_test',owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',rid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
if(!/^bite_pro_[a-z0-9_]+_test$/.test(DB))throw Error('Invalid disposable database name.');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');let c;const results=[];
async function q(sql,args=[]){return(await c.query(sql,args)).rows;}
async function rpc(name,args){return(await q(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args.map(v=>Array.isArray(v)?JSON.stringify(v):v)))[0].result;}
async function sign(id=owner){await c.query('reset role');await q("select set_config('request.jwt.claim.sub',$1,false)",[id]);await c.query('set role authenticated');}
async function admin(sql,args=[]){await c.query('reset role');try{return await q(sql,args);}finally{await c.query('set role authenticated').catch(()=>{});}}
async function rejected(label,operation,pattern){await c.query('savepoint rejected');let error;try{await operation();}catch(e){error=e;}await c.query('rollback to savepoint rejected');await c.query('release savepoint rejected');assert(error,label+' must reject');if(pattern)assert.match(error.message,pattern);pass(label);}
function pass(label){results.push(label);console.log('PASS '+label);}
async function file(f){try{let sql=read(f).replace(/^\\.*$/gm,'').replace(/create role (authenticated|anon) nologin;/gi,(_,r)=>`do $$begin if not exists(select 1 from pg_roles where rolname='${r}') then create role ${r} nologin;end if;end$$;`);await c.query(sql);}catch(e){throw Error(f+': '+e.message+' '+(e.where||''));}}
async function augment(){
 const metadata=read('scripts/owner_pro_operations_pg_fixture.sql');
 // Keep the existing canonical hospitality/auth functions. Add only missing table
 // columns needed by the full restaurant/operations contracts. Baseline seed rows
 // predate metadata columns, so newly added columns are nullable in this fixture.
 for(const m of metadata.matchAll(/^create table public\.([a-z_]+)\(\n([\s\S]*?)\n\);/gm)){
  const table=m[1],exists=(await q('select to_regclass($1) r',['public.'+table]))[0].r;
  if(!exists){await c.query(m[0]);continue;}
  const columns=new Set((await q("select column_name from information_schema.columns where table_schema='public' and table_name=$1",[table])).map(x=>x.column_name));
  for(const line of m[2].split('\n')){const col=line.trim().replace(/,$/,''),name=col.match(/^"([^"]+)"/)?.[1];if(!name)continue;
   if(!columns.has(name))await c.query(`alter table public.${table} add column `+col.replace(/\s+not null/ig,''));
   else if(/\sdefault\s/i.test(col))await c.query(`alter table public.${table} alter column "${name}" set default `+col.split(/\sdefault\s/i)[1].replace(/\snot null$/i,''));
  }
 }
 for(const line of metadata.split('\n').filter(s=>/^alter table public\..+ add constraint /.test(s))){const m=line.match(/^alter table public\.([a-z_]+) add constraint ([a-z_0-9]+) /),has=(await q('select 1 from pg_constraint where conrelid=$1::regclass and conname=$2',['public.'+m[1],m[2]])).length;if(has||['menu_items_restaurant_id_id_unique','order_items_v3_priced_snapshot_consistent'].includes(m[2]))continue;if(line.includes('PRIMARY KEY')&&(await q("select 1 from pg_constraint where conrelid=$1::regclass and contype='p'",['public.'+m[1]])).length)continue;await c.query(line);}
 // Restore the actual generated subtotal (information_schema.column_default does not include generated expressions).
 await c.query('alter table public.order_items drop column line_total;alter table public.order_items add column line_total numeric(14,2) generated always as(round(quantity*unit_price,2)) stored');
 // Production table shapes absent from the hotel-only fixture.
 await c.query(`
 create table if not exists public.restaurant_tables(id uuid primary key default gen_random_uuid(),restaurant_id uuid,table_name text,area text,seats integer,is_active boolean default true,notes text,sort_order integer default 0,created_by uuid,created_at timestamptz default now(),updated_at timestamptz default now(),unique(restaurant_id,table_name),unique(id,restaurant_id));
 alter table public.restaurant_pos_drafts add column if not exists created_at timestamptz default now(),add column if not exists updated_at timestamptz default now();
 create table if not exists public.restaurant_pos_visit_details(order_id uuid primary key references public.orders,restaurant_id uuid,visit_type text,guest_count integer,recorded_by uuid,created_at timestamptz default now());
 create table if not exists public.restaurant_reviews(id uuid primary key default gen_random_uuid(),restaurant_id uuid,order_id uuid,customer_id uuid,rating smallint,review text,response text,status text default 'Published');
 create table if not exists public.restaurant_delivery_handoffs(id uuid primary key default gen_random_uuid(),order_id uuid,restaurant_id uuid,is_active boolean,verified_at timestamptz,expires_at timestamptz);
 create table if not exists public.platform_settings(id integer primary key,default_commission_rate numeric default 10);
 create or replace function auth.jwt()returns jsonb language sql stable as $$select jsonb_build_object('sub',auth.uid(),'role',current_setting('role'))$$;
 create or replace function public.is_restaurant_public(p_restaurant uuid)returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.restaurants where id=p_restaurant and is_published and status='Active')$$;
 `);
 // Read-only inventoried public functions and views. Preserve all private auth,
 // permissions, hospitality write and room-posted POS guards from the real chain.
 for(const m of metadata.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_]+)[\s\S]*?AS \$function\$[\s\S]*?\$function\$;?/g)){if(m[1]==='has_restaurant_role')continue;await c.query(m[0]);}
 for(const m of metadata.matchAll(/create view public\.([a-z_]+)[\s\S]*?;/g)){await c.query(`drop view if exists public.${m[1]} cascade`);await c.query(m[0]);}
 await c.query('create trigger combined_stock_nonnegative before insert on public.restaurant_stock_movements for each row execute function public.guard_restaurant_stock_movement()');
 await c.query('grant select,insert,update,delete on all tables in schema public to authenticated;grant usage on schema public,private,auth to authenticated');
}
async function concurrentChecks({pid,day,next_day,rid,owner,workspace,ops,legacyReopenId}){
 const a=new Client({...config,database:DB}),b=new Client({...config,database:DB});await a.connect();await b.connect();
 const begin=async client=>{await client.query('begin');await client.query("select set_config('request.jwt.claim.sub',$1,true)",[owner]);await client.query('set local role authenticated');await client.query("set local statement_timeout='5000ms'");};
 const cmd=(client,action,payload,request=randomUUID())=>client.query('select public.owner_operations_command($1,$2,$3,$4,$5)result',[pid,rid,action,payload,request]);
 const payload=ws=>{const delta=ws.ledger.filter(x=>x.day===day&&x.method==='cash'&&!x.depositApplied).reduce((s,x)=>s+(x.direction==='in'?1:-1)*Number(x.amountPaise),0);return{day,opening:'1000',countedPaise:100000+delta,expectedPaise:100000+delta,sourceHash:ws.cashSnapshots[day].sourceHash,reviewed:'on',note:'Synthetic concurrent replacement',expectedClosingVersion:ws.cashSnapshots[day].closingVersion,legacyReopenId};};
 try{
  const before=await workspace();await begin(a);await begin(b);
  const written=(await a.query("insert into restaurant_cashbook_manual_entries(restaurant_id,entry_date,direction,category,amount,payment_method,description,created_by)values($1,$2,'in','Synthetic concurrency',7,'Cash','Transaction pending',$3)returning id",[rid,day,owner])).rows[0].id;
  let settled=false;const closing=cmd(b,'cash_close',payload(before)).then(x=>({ok:true,value:x})).catch(error=>({ok:false,error})).finally(()=>{settled=true;});
  await new Promise(resolve=>setTimeout(resolve,80));assert.equal(settled,false,'closing must wait on the in-flight source/property lock');
  await a.query('commit');const outcome=await closing;assert.equal(outcome.ok,false);assert.match(outcome.error.message,/Source records changed/);await b.query('rollback');
  assert.equal((await q('select count(*)::int n from restaurant_cashbook_manual_entries where id=$1',[written]))[0].n,1);pass('concurrent source write serializes before close and stale reviewed source hash rejects');
  const current=await workspace(),closed=await ops('cash_close',payload(current));assert(closed.id);
  await begin(a);let denied;try{await a.query("insert into restaurant_cashbook_manual_entries(restaurant_id,entry_date,direction,category,amount,payment_method,created_by)values($1,$2,'in','Synthetic late source',7,'Cash',$3)",[rid,day,owner]);}catch(e){denied=e;}await a.query('rollback');assert.match(denied?.message||'',/locked/i);pass('committed replacement closing blocks a later source transaction');
  // Separate day: simultaneous exact reopen requests return the same immutable
  // receipt, and neither can release one source without the other.
  const original=await rpc('close_restaurant_cashbook_day',[rid,next_day,1000,1000,'Synthetic concurrent original']);assert(original);
  const review=await rpc('owner_operations_workspace',[pid,rid,next_day,next_day,next_day,next_day,null]);
  const releasePayload={day:next_day,legacySourceHash:review.legacyCashReview.sourceHash,reason:'Synthetic concurrent reopen review',reviewed:'on'},request=randomUUID();
  await begin(a);const first=(await cmd(a,'legacy_cash_reopen',releasePayload,request)).rows[0].result;await begin(b);let secondSettled=false;
  const second=cmd(b,'legacy_cash_reopen',releasePayload,request).then(x=>x.rows[0].result).finally(()=>{secondSettled=true;});await new Promise(resolve=>setTimeout(resolve,80));assert.equal(secondSettled,false);await a.query('commit');assert.deepEqual(await second,first);await b.query('commit');
  assert.equal((await admin('select count(*)::int n from private.owner_legacy_cash_reopens where request_id=$1',[request]))[0].n,1);pass('simultaneous same-request reopen creates one immutable event and stable response');
  const oldCount=(await q('select count(*)::int n from orders where restaurant_id=$1',[rid]))[0].n;
  await q("insert into orders(id,restaurant_id,order_code,customer_name,customer_phone,amount,channel,status,delivery_type,created_by,order_date)values($1,$2,'SYNTHETIC-ONLINE','Synthetic paid order','7770000002',20,'Own Platform','Received','pickup',$3,$4::date+interval'12 hours')",[randomUUID(),rid,owner,day]);
  assert.equal((await q('select count(*)::int n from orders where restaurant_id=$1',[rid]))[0].n,oldCount+1);pass('original online order activation exclusion remains intact');
 }finally{await a.query('rollback').catch(()=>{});await b.query('rollback').catch(()=>{});await a.end();await b.end();}
}

async function main(){
 const a=new Client({...config,database:'postgres'});await a.connect();await a.query(`drop database if exists ${DB} with(force)`);await a.query(`create database ${DB}`);await a.end();c=new Client({...config,database:DB});await c.connect();await c.query("set timezone='Asia/Kolkata'");
 await c.query("do $$begin if not exists(select 1 from pg_roles where rolname='service_role')then create role service_role nologin;end if;end$$");
 const yaml=read('.github/workflows/qa.yml'),part=yaml.slice(yaml.indexOf('psql -v ON_ERROR_STOP=1 -f scripts/universal_owner_pg_fixture.sql'),yaml.indexOf('psql -v ON_ERROR_STOP=1 -f scripts/owner_front_desk_pg_test.sql'));
 for(const f of [...part.matchAll(/psql -v ON_ERROR_STOP=1 -f (\S+)/g)].map(x=>x[1]).filter(x=>!x.includes('_test.sql')))await file(f);
 await augment();
 for(const f of ['scripts/fixtures/owner_pro_room_live_functions.sql','supabase/migrations/20261113135056_bite_priced_options_foundation_guarded.sql','scripts/fixtures/owner_pro_restaurant_legacy_guards.sql','supabase/migrations/20261113142518_bite_v3_option_snapshot_immutable_guard.sql','supabase/migrations/20261130021937_owner_professional_restaurant.sql','supabase/hotel_historical_receipt_dates.sql','supabase/hotel_historical_overlap_guard.sql','supabase/migrations/20261130021956_owner_professional_hotel_workflows.sql','supabase/migrations/20261130022055_owner_professional_operations.sql'])await file(f);

 await file('scripts/fixtures/owner_pro_legacy_cash_functions.sql');
 if(process.env.BITE_LEGACY_SERIALIZED==='1')await file('supabase/migrations/20261113212500_cashbook_day_serialization.sql');
 await file('supabase/migrations/20261130030647_owner_professional_legacy_cash_reopen.sql');
 pass('actual hospitality, restaurant, operations and additive legacy cash migrations compile together');
 await c.query('begin');await sign();
 const p=(await q('select p.* from public.bite_properties p join public.bite_property_outlets o on o.property_id=p.id where o.restaurant_id=$1',[rid]))[0],pid=p.id;
 const dates=(await q("select ((now()at time zone'Asia/Kolkata')::date-7)::text as day,((now()at time zone'Asia/Kolkata')::date-6)::text as next_day,((now()at time zone'Asia/Kolkata')::date-8)::text as previous_day,date_trunc('month',now()-interval'1 month')::date::text as month"))[0];const {day,next_day,previous_day,month}=dates;
 const ops=(action,payload,request=randomUUID())=>rpc('owner_operations_command',[pid,rid,action,payload,request]);
 const workspace=()=>rpc('owner_operations_workspace',[pid,rid,previous_day,next_day,day,day,month]);
 await rpc('bite_property_command',[pid,'config',{name:p.name,business_type:'hybrid',address:p.address,phone:p.phone,capabilities:['hotel_rooms','reservations','guest_register','folios','hotel_incidentals','housekeeping','room_service','charge_to_room','restaurant_pos','restaurant_menu','dine_in','takeaway','online_food_orders','inventory','staff_management','expenses','reporting'],tax_profile:p.tax_profile},randomUUID()]);
 const customer=(await ops('customer_save',{name:'Synthetic legacy audit customer',phone:'7770000001',opening:'0',note:'Synthetic test'})).id;
 await ops('customer_due',{id:customer,amount:'1000',day:previous_day,note:'Synthetic prior opening balance',reference:'SYNTHETIC-OPEN'});
 const purchase=randomUUID();await q('insert into restaurant_purchases(id,restaurant_id,purchase_date,supplier_name_snapshot,total_amount,paid_amount,payment_method,created_by)values($1,$2,$3,\'Synthetic supplier\',500,0,\'Unpaid\',$4)',[purchase,rid,previous_day,owner]);
 const order=randomUUID();await q("insert into orders(id,restaurant_id,order_code,customer_name,customer_phone,amount,channel,status,delivery_type,created_by,order_date,restaurant_customer_id)values($1,$2,'SYNTHETIC-AUDIT','Synthetic customer','7770000001',1000,'POS - Counter','Received','pickup',$3,$4::date+interval'12 hours',$5)",[order,rid,owner,previous_day,customer]);
 for(const status of ['Accepted','Preparing','Ready','Handed Over','Completed'])await q('update orders set status=$1 where id=$2',[status,order]);
 await q("insert into restaurant_order_payments(order_id,restaurant_id,amount,payment_method,payment_date,created_by)values($1,$2,100,'Cash',$3,$4)",[order,rid,previous_day,owner]);
 const payableOrder=()=>q("insert into restaurant_order_payments(order_id,restaurant_id,amount,payment_method,payment_date,created_by)values($1,$2,10,'Cash',$3,$4) returning id",[order,rid,day,owner]);
 const refundOrder=()=>q("insert into restaurant_order_refunds(order_id,restaurant_id,refund_date,cancelled_sale_amount,refund_amount,payment_method,reason,created_by)values($1,$2,$3,5,5,'Cash','Synthetic actual cash returned',$4) returning id",[order,rid,day,owner]);
 const khata=()=>rpc('record_restaurant_khata_receipt',[rid,customer,10,day,'Cash',randomUUID(),'SYNTHETIC','Actual synthetic receipt',false]);
 const supplier=()=>rpc('record_restaurant_supplier_payment',[rid,purchase,10,day,'Cash',randomUUID(),'SYNTHETIC']);
 const manual=(date=day,amount=1)=>q("insert into restaurant_cashbook_manual_entries(restaurant_id,entry_date,direction,category,amount,payment_method,description,created_by)values($1,$2,'in','Synthetic adjustment',$3,'Cash','Synthetic source',$4)returning id",[rid,date,amount,owner]);
 const restaurantExpense=()=>q("insert into restaurant_expenses(restaurant_id,expense_date,category,title,amount,payment_method,created_by)values($1,$2,'Other','Synthetic expense',2,'Cash',$3)returning id",[rid,day,owner]);
 const hotelExpense=()=>ops('expense_save',{title:'Synthetic hotel expense',category:'Other',workspace:'hotel',amount:'3',initialMethod:'cash',day});
 const employee=randomUUID();await q('insert into restaurant_employees(id,restaurant_id,full_name,joining_date,created_by)values($1,$2,$3,$4,$5)',[employee,rid,'Synthetic employee',previous_day,owner]);
 const payroll=()=>q("insert into restaurant_employee_payments(restaurant_id,employee_id,payment_date,period_month,payment_type,amount,payment_method,created_by)values($1,$2,$3,$4,'Advance',4,'Cash',$5)returning id",[rid,employee,day,month,owner]);
 const beforeManual=(await manual(previous_day))[0].id;
 const legacyId=await rpc('close_restaurant_cashbook_day',[rid,day,1000,1000,'Synthetic original close']);
 let report=await rpc('bite_property_report',[pid,day,day]);
 const shift=await rpc('bite_property_command',[pid,'close_shift',{shift_date:day,opening_cash:1000,counted_cash:1000,notes:'Synthetic original property close',source_hash:report.source_hash,lock_journals:true},randomUUID()]);
 const originalRestaurant=(await q('select to_jsonb(c) value from restaurant_cashbook_closings c where id=$1',[legacyId]))[0].value;
 const originalShift=(await q('select to_jsonb(c) value from bite_property_shift_closings c where property_id=$1 and shift_date=$2',[pid,day]))[0].value;
 let ws=await workspace();assert.equal(ws.legacyCashLocks.length,2);assert.equal(ws.legacyCashReview.canReopen,true);
 const activePayload={day,legacySourceHash:ws.legacyCashReview.sourceHash,reason:'Correct an omitted synthetic receipt',reviewed:'on'},request=randomUUID();
 for(const[label,fn]of[['POS payment',payableOrder],['POS refund',refundOrder],['Khata receipt',khata],['supplier payment',supplier],['manual source',manual],['restaurant expense',restaurantExpense],['hotel expense',hotelExpense],['payroll advance',payroll]])await rejected(label+' rejected under original locks',()=>fn(),/closed|locked/i);
 await rejected('source date cannot be moved into a locked day',()=>q('update restaurant_cashbook_manual_entries set entry_date=$1 where id=$2',[day,beforeManual]),/closed|locked/i);
 await rejected('reopen requires reviewed source hash',()=>ops('legacy_cash_reopen',{...activePayload,legacySourceHash:'stale'}),/changed|review/i);
 await rejected('reopen requires explicit review and reason',()=>ops('legacy_cash_reopen',{...activePayload,reviewed:'off',reason:'short'}),/review|reason/i);
 await sign(other);await rejected('foreign property member cannot reopen',()=>ops('legacy_cash_reopen',activePayload),/denied|member|access|Owner/i);await sign();
 await c.query('savepoint revoke_scope');await admin('update bite_property_members set active=false where property_id=$1 and user_id=$2',[pid,owner]);await rejected('retained outlet Owner without active property membership denied',()=>ops('legacy_cash_reopen',activePayload),/denied|access|Owner|membership/i);await c.query('rollback to revoke_scope');await c.query('release revoke_scope');
 await c.query('savepoint owner_matrix');await admin("update bite_property_members set role='manager'where property_id=$1 and user_id=$2",[pid,owner]);await rejected('Manager with close rights cannot reopen legacy snapshots',()=>ops('legacy_cash_reopen',activePayload),/Owner|owner|denied/i);await c.query('rollback to owner_matrix');await c.query('release owner_matrix');
 await c.query('savepoint outlet_owner');await admin("update restaurant_members set role='manager'where restaurant_id=$1 and user_id=$2",[rid,owner]);ws=await workspace();assert.equal(ws.legacyCashReview.canReopen,false);await rejected('property Owner without affected outlet ownership cannot reopen',()=>ops('legacy_cash_reopen',activePayload),/Owner|owner|required/i);await c.query('rollback to outlet_owner');await c.query('release outlet_owner');

 await c.query('savepoint all_outlets');const extraOutlet=randomUUID();await admin('insert into restaurants(id,name,created_by)values($1,$2,$3)',[extraOutlet,'Synthetic additional outlet',other]);await admin("insert into restaurant_members(restaurant_id,user_id,role)values($1,$2,'owner')on conflict(restaurant_id,user_id)do update set role=excluded.role",[extraOutlet,other]);await admin('insert into bite_property_outlets(property_id,restaurant_id)values($1,$2)on conflict(restaurant_id)do update set property_id=excluded.property_id',[pid,extraOutlet]);await admin('delete from restaurant_members where restaurant_id=$1 and user_id=$2',[extraOutlet,owner]);ws=await workspace();assert.equal(ws.legacyCashReview.canReopen,false);assert(ws.legacyCashReview.requiredOutletIds.includes(extraOutlet));await rejected('combined property lock requires Owner for every affected outlet',()=>ops('legacy_cash_reopen',activePayload),/Owner|required/i);await c.query('rollback to all_outlets');await c.query('release all_outlets');
 await c.query('savepoint platform');await admin('insert into platform_admins(user_id)values($1)',[owner]);await rejected('platform Admin cannot use Owner reopening authority',()=>ops('legacy_cash_reopen',activePayload),/Owner|denied|access|membership/i);await c.query('rollback to platform');await c.query('release platform');
 await c.query('savepoint audit_failure');await admin("create function private.legacy_test_fail_audit()returns trigger language plpgsql as $$begin if new.source_kind='restaurant'then raise exception 'Synthetic audit failure';end if;return new;end$$;create trigger legacy_test_fail_audit before insert on private.owner_legacy_cash_reopen_sources for each row execute function private.legacy_test_fail_audit()");await rejected('second source audit failure rolls back the complete release',()=>ops('legacy_cash_reopen',activePayload),/Synthetic audit failure/);assert.equal((await admin('select count(*)::int n from private.owner_legacy_cash_reopens'))[0].n,0);assert.equal((await workspace()).legacyCashLocks.length,2);await c.query('rollback to audit_failure');await c.query('release audit_failure');
 const reopened=await ops('legacy_cash_reopen',activePayload,request);assert.equal(reopened.releasedCount,2);assert(reopened.id);
 assert.deepEqual(await ops('legacy_cash_reopen',activePayload,request),reopened);
 assert.equal(await rpc('owner_operations_request_status',[pid,rid,'legacy_cash_reopen',request]),true);
 assert.equal((await admin('select count(*)::int n from private.owner_legacy_cash_reopens where property_id=$1',[pid]))[0].n,1);
 assert.equal((await admin('select count(*)::int n from private.owner_legacy_cash_reopen_sources where reopen_id=$1',[reopened.id]))[0].n,2);
 await rejected('same request cannot change reviewed details',()=>ops('legacy_cash_reopen',{...activePayload,reason:'Different supplied reason'},request),/different/i);
 pass('one atomic release journals both sources and exact retry/lost-response recovery only once');
 assert.deepEqual((await q('select to_jsonb(c) value from restaurant_cashbook_closings c where id=$1',[legacyId]))[0].value,originalRestaurant);
 assert.deepEqual((await q('select to_jsonb(c) value from bite_property_shift_closings c where property_id=$1 and shift_date=$2',[pid,day]))[0].value,originalShift);
 ws=await workspace();assert.equal(ws.legacyCashLocks.length,0);assert.equal(ws.legacyCashReopens.length,1);assert.equal(ws.legacyCashReopens[0].sources.length,2);assert.equal(ws.cashSnapshots[day].legacyReopenId,reopened.id);
 await rpc('bite_property_report',[pid,day,day]);pass('legacy snapshots and report history remain unchanged after reopening');
 await rejected('old restaurant close cannot masquerade as reclose',()=>rpc('close_restaurant_cashbook_day',[rid,day,1000,1000,'Synthetic original close']),/version|reopened/i);
 await rejected('old property close cannot overwrite released original',()=>rpc('bite_property_command',[pid,'close_shift',{shift_date:day,opening_cash:1000,counted_cash:1000,notes:'Synthetic wrong reclose',source_hash:report.source_hash,lock_journals:true},randomUUID()]),/version/i);
 await rejected('restaurant snapshot deletion denied',()=>q('delete from restaurant_cashbook_closings where id=$1',[legacyId]),/immutable|permission|policy/i);
 await rejected('property original snapshot mutation denied',()=>admin("update bite_property_shift_closings set locked=false where property_id=$1 and shift_date=$2",[pid,day]),/immutable/i);
 await rejected('reopen audit cannot be rewritten by trusted code',()=>admin("update private.owner_legacy_cash_reopens set reason='Modified reason' where id=$1",[reopened.id]),/append-only/i);
 await rejected('direct authenticated audit insert is denied',()=>q('insert into private.owner_legacy_cash_reopens(property_id,day,request_id,actor_id,reason,source_hash,sources)values($1,$2,$3,$4,\'Synthetic forged event\',\'x\',\'[{}]\')',[pid,next_day,randomUUID(),owner]),/permission|policy/i);
 const sourceIds={};for(const[label,fn]of[['POS payment',payableOrder],['POS refund',refundOrder],['Khata receipt',khata],['supplier payment',supplier],['manual source',manual],['restaurant expense',restaurantExpense],['hotel expense',hotelExpense],['payroll advance',payroll]])sourceIds[label]=await fn();
 pass('all eight real payment/refund/Khata/supplier/manual/restaurant/hotel/payroll paths work after authorized release');
 ws=await workspace();const cashPayload={day,opening:'1000',countedPaise:100000+ws.ledger.filter(x=>x.day===day&&x.method==='cash'&&!x.depositApplied).reduce((s,x)=>s+(x.direction==='in'?1:-1)*Number(x.amountPaise),0),expectedPaise:0,sourceHash:ws.cashSnapshots[day].sourceHash,reviewed:'on',note:'Synthetic reviewed replacement closing',legacyReopenId:reopened.id,expectedClosingVersion:ws.cashSnapshots[day].closingVersion};cashPayload.expectedPaise=cashPayload.countedPaise;
 await rejected('reclose requires reviewed release identity',()=>ops('cash_close',{...cashPayload,legacyReopenId:null}),/version|review/i);
 await rejected('reclose rejects stale closing version',()=>ops('cash_close',{...cashPayload,expectedClosingVersion:0}),/version/i);
 await rejected('reclose rejects stale source records',()=>ops('cash_close',{...cashPayload,sourceHash:'stale'}),/Source records changed/i);
 const closed=await ops('cash_close',cashPayload);ws=await workspace();const version=ws.cashClosings.find(x=>x.id===closed.id);assert.equal(version.version,2);assert.equal(version.legacyReopenId,reopened.id);assert.equal(ws.legacyCashLocks.length,0);
 for(const[label,fn]of[['POS payment',payableOrder],['POS refund',refundOrder],['Khata receipt',khata],['supplier payment',supplier],['manual source',manual],['restaurant expense',restaurantExpense],['hotel expense',hotelExpense],['payroll advance',payroll]])await rejected(label+' blocked by replacement version',()=>fn(),/closed|locked/i);
 const dayManual=sourceIds['manual source'][0].id;await rejected('source date cannot be moved out of a reclosed day',()=>q('update restaurant_cashbook_manual_entries set entry_date=$1 where id=$2',[next_day,dayManual]),/closed|locked/i);
 await rejected('legacy reset GUC cannot bypass replacement lock',async()=>{await q("select set_config('bite.owner_data_reset',$1,true)",[pid]);return hotelExpense();},/closed|locked/i);
 await ops('cash_reopen',{id:closed.id,day,reason:'Synthetic second reviewed reopening'});await manual();ws=await workspace();const again={...cashPayload,expectedClosingVersion:ws.cashSnapshots[day].closingVersion,sourceHash:ws.cashSnapshots[day].sourceHash,countedPaise:cashPayload.countedPaise+100,expectedPaise:cashPayload.expectedPaise+100};const closedAgain=await ops('cash_close',again);ws=await workspace();assert.equal(ws.cashClosings.find(x=>x.id===closedAgain.id).version,3);assert.equal(ws.cashClosings.find(x=>x.id===closed.id).status,'reopened');pass('modern reopen/reclose retains legacy lineage and appends version 3');
 await ops('cash_reopen',{id:closedAgain.id,day,reason:'Synthetic concurrency review setup'});
 await c.query('commit');
 await concurrentChecks({pid,day,next_day,rid,owner,workspace,ops,legacyReopenId:reopened.id});
 console.log(JSON.stringify({suite:'owner-professional-legacy-cash-reopen',checks:results.length,status:'passed',results}));

}
main().catch(e=>{console.error(e.stack,e.where||'');process.exitCode=1;}).finally(async()=>{if(c)await c.end();});
