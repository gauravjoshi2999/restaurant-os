/* Isolated combined integration: actual hotel command, POS engine and recipe source.
 * Synthetic empty DB only. Existing scoped hospitality functions are never stubbed.
 * Broad prerequisite table shapes come from checked-in sanitized metadata fixtures.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
if(!process.env.BITE_QA_PG_MODULE&&process.env.BITE_ALLOW_DISPOSABLE_PG!=='1')throw Error('Explicit disposable PostgreSQL opt-in required.');
const {Client}=require(process.env.BITE_QA_PG_MODULE||'pg');
const config={host:process.env.PGHOST||'127.0.0.1',port:Number(process.env.PGPORT||5432),user:process.env.PGUSER||'postgres',password:process.env.PGPASSWORD};
if(!['127.0.0.1','localhost','::1'].includes(config.host))throw Error('Only disposable loopback PostgreSQL is permitted.');
const ROOT=path.resolve(__dirname,'..'),DB='bite_pro_room_integration_test',owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',rid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
if(!/^bite_pro_[a-z0-9_]+_test$/.test(DB))throw Error('Invalid disposable database name.');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');let c;const results=[];
async function q(sql,args=[]){return(await c.query(sql,args)).rows;}
async function rpc(name,args){return(await q(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args.map(v=>Array.isArray(v)?JSON.stringify(v):v)))[0].result;}
async function sign(id=owner){await c.query('reset role');await q("select set_config('request.jwt.claim.sub',$1,false)",[id]);await c.query('set role authenticated');}
async function admin(sql,args=[]){await c.query('reset role');try{return await q(sql,args);}finally{await c.query('set role authenticated');}}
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
async function main(){
 const a=new Client({...config,database:'postgres'});await a.connect();await a.query(`drop database if exists ${DB} with(force)`);await a.query(`create database ${DB}`);await a.end();c=new Client({...config,database:DB});await c.connect();await c.query("set timezone='Asia/Kolkata'");
 await c.query("do $$begin if not exists(select 1 from pg_roles where rolname='service_role')then create role service_role nologin;end if;end$$");
 const yaml=read('.github/workflows/qa.yml'),part=yaml.slice(yaml.indexOf('psql -v ON_ERROR_STOP=1 -f scripts/universal_owner_pg_fixture.sql'),yaml.indexOf('psql -v ON_ERROR_STOP=1 -f scripts/owner_front_desk_pg_test.sql'));
 for(const f of [...part.matchAll(/psql -v ON_ERROR_STOP=1 -f (\S+)/g)].map(x=>x[1]).filter(x=>!x.includes('_test.sql')))await file(f);
 await augment();
 for(const f of ['scripts/fixtures/owner_pro_room_live_functions.sql','supabase/migrations/20261113135056_bite_priced_options_foundation_guarded.sql','scripts/fixtures/owner_pro_restaurant_legacy_guards.sql','supabase/migrations/20261113142518_bite_v3_option_snapshot_immutable_guard.sql','supabase/migrations/20261130021937_owner_professional_restaurant.sql','supabase/hotel_historical_receipt_dates.sql','supabase/hotel_historical_overlap_guard.sql','supabase/migrations/20261130021956_owner_professional_hotel_workflows.sql','supabase/migrations/20261130022055_owner_professional_operations.sql'])await file(f);
 await file('supabase/migrations/20261202115000_owner_group_arrival.sql');
 await file('docs/sql/hotel_checkin_receivers_candidate.sql');
 await file('docs/sql/smart_room_active_stay_candidate.sql');
 await file('docs/sql/smart_room_guest_food_candidate.sql');
 await file('docs/sql/smart_room_guest_assistance_candidate.sql');
 await file('docs/sql/owner_departures_v1.sql');
 await file('docs/sql/smart_room_guest_push_candidate.sql');
 const workspaceAcl=(await q("select p.prosecdef,has_function_privilege('anon',p.oid,'execute') as anon,has_function_privilege('authenticated',p.oid,'execute') as staff from pg_proc p where p.oid='public.bite_owner_pro_hotel_workspace(uuid)'::regprocedure"))[0];
 assert.deepEqual(workspaceAcl,{prosecdef:false,anon:false,staff:true});
 pass('P087 workspace preserves invoker permissions and denies anonymous callers');
 pass('actual hospitality, actual POS engine, restaurant and operations migrations compile together');
 await c.query('begin');await sign();
 const p=(await q('select p.* from public.bite_properties p join public.bite_property_outlets o on o.property_id=p.id where o.restaurant_id=$1',[rid]))[0];assert(p,'canonical outlet backfill must exist');const pid=p.id;
 await admin("select set_config('bite.smart_room_property',$1,true)",[pid]);
 await admin(read('docs/sql/smart_room_property_scope.sql'));
 const nonEnabledProperty=randomUUID();
 await admin("select set_config('bite.smart_room_property',$1,true)",[nonEnabledProperty]);
 await rejected('P090 deployment scope cannot be changed by a caller setting',()=>rpc('bite_room_guest_issue_v1',[nonEnabledProperty,randomUUID()]),/Smart Room permission denied/);
 await rejected('P090 other hotel cannot access manual quoting',()=>rpc('bite_guest_food_manual_menu_v1',[nonEnabledProperty,randomUUID()]),/Smart Room permission denied/);
 await rejected('P090 other hotel cannot submit manual assistance',()=>rpc('bite_guest_assistance_manual_v1',[nonEnabledProperty,randomUUID(),randomUUID(),'water','']),/Smart Room permission denied/);
 await rpc('bite_property_command',[pid,'config',{name:p.name,business_type:'hybrid',address:p.address,phone:p.phone,capabilities:['hotel_rooms','reservations','guest_register','folios','hotel_incidentals','housekeeping','room_service','charge_to_room','restaurant_pos','restaurant_menu','dine_in','takeaway','online_food_orders','inventory','staff_management','expenses','reporting'],tax_profile:p.tax_profile},randomUUID()]);
 const room=(await rpc('bite_property_command',[pid,'room_save',{number:'701',room_type:'Synthetic integration room',floor:'7',nightly_rate:1000,adults:2,children:1},randomUUID()])).id;
 const guest=(await rpc('bite_property_command',[pid,'guest_save',{full_name:'Synthetic integration guest',phone:'7777777771',address:'Synthetic address',country:'India'},randomUUID()])).id;
 const day=(await q("select (now() at time zone 'Asia/Kolkata')::date::text as business_day"))[0].business_day,front=randomUUID(),back=randomUUID();
 for(const id of [front,back])await admin("insert into bite_guest_documents(id,property_id,guest_id,kind,mime_type,byte_size,object_path,status,created_by,completed_at)values($1,$2,$3,'masked_id','image/png',20,$4,'ready',$5,now())",[id,pid,guest,pid+'/'+guest+'/'+id+'.png',owner]);
 const registration={flow_version:3,male:1,female:0,children:0,arrived_from:'Synthetic origin',next_destination:'Synthetic destination',transport:'Other',id_front:front,id_back:back,guest_snapshot:{full_name:'Synthetic integration guest',phone:'7777777771',country:'India',address:'Synthetic address',email:'',id_type:'Masked ID',id_last4:'1234'},additional_ids:[]};
 const spec={mode:'checkin',arrival:day,departure:day,arrival_time:'00:01',departure_time:'23:59',rooms:[{room_id:room,nightly_rate:1000,adults:1,children:0}]},hq=await rpc('bite_owner_pro_hotel_quote',[pid,spec]);
 const booking=await rpc('bite_owner_pro_hotel_command',[pid,'book',{quote:spec,quote_hash:hq.hash,guest_id:guest,registration},randomUUID()]),stay=booking.stays[0];
 await c.query('savepoint departures');
 await require('./owner_departures_pg.cjs')({pid,stay,admin,sign,rpc,owner,other,rejected,pass,day,room,q});
 await c.query('rollback to departures');
 await c.query('release departures');
 const menu=await rpc('bite_owner_menu_save_v1',[rid,pid,randomUUID(),{id:null,name:'Synthetic Chai',category_name:'Room drinks',dietary_type:'veg',available:true,code:'T01',favourite:false,channels:{pos:false,online:false,qr:false,room:true},variants:[{id:randomUUID(),name:'Cup',price:'20.05'},{id:randomUUID(),name:'Pot',price:'50.05'}],addon_ids:[]}]);
 const cup=(await q('select c.id from menu_option_choices c join menu_items m on m.owner_variant_group_id=c.option_group_id where m.id=$1 order by c.price_delta limit 1',[menu.id]))[0].id;
 const ops=(action,payload)=>rpc('owner_operations_command',[pid,rid,action,payload,randomUUID()]);
 const stock=await ops('stock_save',{name:'Synthetic tea leaf',category:'Pantry',unit:'kg',min:'1',rate:'100',opening:'10',day});
 await ops('recipe_save',{name:'Synthetic Chai recipe',menuId:menu.id,servings:1,ingredients:[{stockId:stock.id,quantity:0.1}]});
 const lines=[{menu_item_id:menu.id,quantity:2,option_choice_ids:[cup],note:'Less sugar'}],pq=await rpc('bite_owner_pos_quote_v1',[rid,pid,lines,'room-service']);assert.equal(Number(pq.food_subtotal),40.10);
 await c.query('savepoint group_close_journey');
 await require('./owner_pro_group_close_journey.cjs')({rpc,q,admin,pid,rid,guest,day,registration,lines,pass,rejected});
 await c.query('rollback to group_close_journey');
 await c.query('release group_close_journey');
 // Active-stay guest access uses the real hotel/POS fixture, not a fabricated room bill.
 // Fixture must use the real platform-admin approval guard; never disable it.
 await sign('66666666-6666-4666-8666-666666666666');
 await admin("update public.restaurants set is_published=true,status='Active',onboarding_status='approved' where id=$1",[rid]);
 await sign();
 const nextRoom=(await rpc('bite_property_command',[pid,'room_save',{number:'702',room_type:'Synthetic room transfer',floor:'7',nightly_rate:1000,adults:2,children:1},randomUUID()])).id;
 const session=await rpc('bite_room_guest_issue_v1',[pid,stay.id]);assert.match(session.token,/^[a-f0-9]{64}$/);
 const guestView=()=>rpc('bite_room_guest_view_v1',[session.token]);
 const projectedBill=totals=>Object.fromEntries(['charges','paid','balance','deposit_held'].map(key=>[key,totals[key]]));
 const canonicalBill=async()=>projectedBill((await admin('select private.bite_folio_totals($1) totals',[stay.folio_id]))[0].totals);
 const initialBill=await canonicalBill();
 async function anon(){await c.query('reset role');await q("select set_config('request.jwt.claim.sub','',false)");await c.query('set role anon');}
 await anon();await rejected('anonymous caller cannot issue a stay token',()=>rpc('bite_room_guest_issue_v1',[pid,stay.id]),/permission denied/);
 const view=await guestView();assert.equal(view.room_number,'701');assert.equal(view.food_enabled,true);assert.deepEqual(view.outlets.map(x=>x.id),[rid]);
 assert.ok(view.outlets[0].menu.some(x=>x.id===menu.id));
 assert.ok(view.outlets[0].menu.find(x=>x.id===menu.id).option_groups.some(g=>g.choices.some(c=>c.id===cup)));assert.ok(!JSON.stringify(view).includes('Synthetic integration guest'));assert.ok(!JSON.stringify(view).includes(stay.folio_id));
 assert.deepEqual(view.bill,initialBill);pass('P087/P090 active token sees only own canonical bill totals, no folio ID or guest identity');
 const guestQuote=await rpc('bite_room_guest_quote_v1',[session.token,rid,lines]);assert.equal(guestQuote.status,'quote_only');assert.equal(Number(guestQuote.food_subtotal),40.10);
 pass('anonymous active-stay token can see only own outlet menu and canonical room-option quote without guest identity');
 await rejected('room identifier is not guest authorization',()=>rpc('bite_room_guest_view_v1',[room]),/invalid or expired/);
 assert.equal(await rpc('bite_room_guest_entry_v1',[room,session.token]),true);pass('P087 permanent QR with valid active stay token verifies matching room');
 await rejected('P087 permanent QR without token denied',()=>rpc('bite_room_guest_entry_v1',[room,null]),/invalid or expired/);
 await rejected('P090 permanent QR substituted room denied',()=>rpc('bite_room_guest_entry_v1',[randomUUID(),session.token]),/invalid or expired/);
 await rejected('P090 permanent QR room identity as token denied',()=>rpc('bite_room_guest_entry_v1',[room,room]),/invalid or expired/);
 await rejected('guest token cannot quote competitor outlet',()=>rpc('bite_room_guest_quote_v1',[session.token,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',lines]),/unavailable/);
 for(const quantity of [0,-1,21])await rejected('guest room quantity '+quantity+' denied',()=>rpc('bite_room_guest_quote_v1',[session.token,rid,[{...lines[0],quantity}]]),/quantity/i);
 await rejected('guest cannot supply a price',()=>rpc('bite_room_guest_quote_v1',[session.token,rid,[{...lines[0],unit_price:1}]]),/prices must be calculated/);
 await sign(other);await rejected('other property owner cannot issue guest token',()=>rpc('bite_room_guest_issue_v1',[pid,stay.id]),/denied/);
 await sign();
 // P091: own-outlet association must not bypass the deliberately conservative
 // approved-public eligibility boundary. Keep private outlet ordering disabled.
 await c.query('savepoint smart_private_outlet');
 await sign('66666666-6666-4666-8666-666666666666');
 await admin("update public.restaurants set is_published=false where id=$1",[rid]);
 await anon();
 const privateOutletView=await guestView();
 assert.equal(privateOutletView.food_enabled,false);
 assert.deepEqual(privateOutletView.outlets,[]);
 await rejected('P091 linked but unpublished outlet cannot be quoted by guest',()=>rpc('bite_room_guest_quote_v1',[session.token,rid,lines]),/unavailable/);
 await sign();
 assert.deepEqual(await rpc('bite_guest_food_manual_menu_v1',[pid,stay.id]),{outlets:[]});
 pass('P091/P102 unpublished outlet absent from reception and guest menus');
 await c.query('rollback to smart_private_outlet');
 await c.query('release smart_private_outlet');
 await anon();
 assert.equal((await guestView()).food_enabled,true);
 await sign();
 const nextSession=await rpc('bite_room_guest_issue_v1',[pid,stay.id]);assert.notEqual(nextSession.token,session.token);
 await anon();await rejected('rotating session invalidates old token',guestView,/invalid or expired/);
 const nextView=()=>rpc('bite_room_guest_view_v1',[nextSession.token]);assert.equal((await nextView()).room_number,'701');
 await sign();
 await c.query('savepoint smart_transfer');
 await admin('update public.bite_stays set room_id=$2 where id=$1',[stay.id,nextRoom]);
 await admin('update public.bite_stays set room_id=$2 where id=$1',[stay.id,room]);
 await anon();await rejected('room transfer and return cannot resurrect old token',nextView,/invalid or expired/);await rejected('P088/P089 QR entry: room transfer and return cannot resurrect old token',()=>rpc('bite_room_guest_entry_v1',[room,nextSession.token]),/invalid or expired/);await sign();
 await c.query('rollback to smart_transfer');await c.query('release smart_transfer');
 await c.query('savepoint smart_checkout');await admin("update public.bite_stays set status='checked_out' where id=$1",[stay.id]);await anon();
 await rejected('checkout invalidates active service token',nextView,/invalid or expired/);await rejected('P088/P089 QR entry: checkout invalidates active service token',()=>rpc('bite_room_guest_entry_v1',[room,nextSession.token]),/invalid or expired/);await sign();
 await c.query('rollback to smart_checkout');await c.query('release smart_checkout');
 await c.query('savepoint smart_expire');await admin("update private.bite_room_guest_sessions set issued_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where stay_id=$1",[stay.id]);await anon();
 await rejected('expired active-stay token denied',nextView,/invalid or expired/);await rejected('P088/P089 QR entry: expired active-stay token denied',()=>rpc('bite_room_guest_entry_v1',[room,nextSession.token]),/invalid or expired/);await sign();
 await c.query('rollback to smart_expire');await c.query('release smart_expire');
 await c.query('savepoint smart_food_disabled');await admin("update public.bite_properties set business_type='hotel',capabilities=array_remove(array_remove(capabilities,'room_service'),'charge_to_room') where id=$1",[pid]);await anon();
 const disabled=await nextView();assert.equal(disabled.food_enabled,false);assert.deepEqual(disabled.outlets,[]);
 await rejected('hotel-only guest cannot request restaurant quote',()=>rpc('bite_room_guest_quote_v1',[nextSession.token,rid,lines]),/unavailable/);await sign();
 await c.query('rollback to smart_food_disabled');await c.query('release smart_food_disabled');
 assert.equal(await rpc('bite_room_guest_revoke_v1',[pid,stay.id]),true);await anon();await rejected('staff-revoked token denied',nextView,/invalid or expired/);await rejected('P088/P089 QR entry: staff-revoked token denied',()=>rpc('bite_room_guest_entry_v1',[room,nextSession.token]),/invalid or expired/);await sign();
 const acl=await admin("select has_table_privilege('anon','private.bite_room_guest_sessions','select') a,has_table_privilege('authenticated','private.bite_room_guest_sessions','select') b,has_function_privilege('anon','private.bite_room_guest_assert_v1(text)','execute') c");
 assert.deepEqual(acl[0],{a:false,b:false,c:false});pass('private token storage and raw context are not exposed');
 const payload={folio_id:stay.folio_id,service:'room-service',lines,quote_token:pq.quote_token,discount_amount:'0.00',discount_reason:'',note:'Synthetic room service'},request=randomUUID();
 const issue=()=>rpc('bite_owner_room_issue_v1',[rid,pid,request,payload]);const issued=await issue();assert(issued.order_id);assert.equal(Number(issued.total),40.10);
 let entries=await q('select * from bite_folio_entries where source_order_id=$1',[issued.order_id]);assert.equal(entries.length,1);assert.equal(entries[0].folio_id,stay.folio_id);assert.equal(entries[0].category,'food');assert.equal(Number(entries[0].amount),40.10);
 assert.equal((await q('select count(*)::int n from restaurant_order_payments where order_id=$1',[issued.order_id]))[0].n,0);
 assert.equal((await q('select count(*)::int n from restaurant_customer_ledger_entries where restaurant_id=$1',[rid]))[0].n,0);
 assert.equal((await q('select count(*)::int n from order_financials where order_id=$1',[issued.order_id]))[0].n,1);
 assert.equal((await q('select count(*)::int n from bite_service_tasks where order_id=$1',[issued.order_id]))[0].n,1);
 const snapshot=(await q('select * from bite_owner_room_pos_snapshots where order_id=$1',[issued.order_id]))[0];assert.equal(snapshot.quote.lines[0].menu_item_id,menu.id);assert.equal(snapshot.quote.lines[0].options[0].name,'Cup');
 pass('one real POS order produces one canonical food charge, one immutable options snapshot, one task, no separate receipt/Khata');
 const used=(await admin('select * from private.owner_recipe_uses where order_id=$1',[issued.order_id]))[0];assert.equal(used.status,'applied');assert.equal(Number(used.needs[stock.id]),0.2);
 const movement=(await q('select * from restaurant_stock_movements where owner_recipe_use_id=$1',[used.id]));assert.equal(movement.length,1);assert.equal(Number(movement[0].quantity),0.2);
 assert.deepEqual(await issue(),issued);assert.equal((await admin('select count(*)::int n from private.owner_recipe_uses where order_id=$1',[issued.order_id]))[0].n,1);assert.equal((await q('select count(*)::int n from restaurant_stock_movements where owner_recipe_use_id=$1',[used.id]))[0].n,1);
 pass('same room issue replay consumes recipe ingredients exactly once from the immutable menu identity');
 await rejected('changed payload replay rejected',()=>rpc('bite_owner_room_issue_v1',[rid,pid,request,{...payload,note:'Changed'}]),/different/);
 const otherProperty=(await admin('select property_id from bite_property_outlets where restaurant_id<>$1 limit 1',[rid]))[0].property_id;
 await rejected('wrong property room posting rejected',()=>rpc('bite_owner_room_issue_v1',[rid,otherProperty,randomUUID(),payload]),/permitted|access/);
 await rejected('posted order items remain immutable',()=>q('update order_items set unit_price=1 where order_id=$1',[issued.order_id]),/room|folio|immutable|snapshot/i);
 await rejected('room options snapshot remains immutable',()=>q("update bite_owner_room_pos_snapshots set quote='{}' where order_id=$1",[issued.order_id]),/immutable|permission/i);
 await c.query('savepoint closed_stay');await admin("update bite_stays set status='checked_out' where id=$1",[stay.id]);await rejected('closed stay cannot receive room food',()=>rpc('bite_owner_room_issue_v1',[rid,pid,randomUUID(),payload]),/occupied|room|guest/i);await c.query('rollback to closed_stay');await c.query('release closed_stay');
 await c.query('savepoint guest_food_suite');
 const serviceSession=await rpc('bite_room_guest_issue_v1',[pid,stay.id]);
 const baseline=await admin("select (select count(*)::int from orders) orders,(select count(*)::int from bite_folio_entries) entries,(select count(*)::int from private.owner_recipe_uses) stock,(select count(*)::int from restaurant_order_payments) receipts");
 const billBeforeFood=await canonicalBill();
 const requestKey=randomUUID();
 const send=()=>rpc('bite_guest_food_submit_v1',[serviceSession.token,rid,requestKey,lines,pq.quote_token]);
 await anon();const pending=await send();assert.equal(pending.status,'requested');assert.equal(pending.posted,false);assert.equal(Number(pending.quoted_total),40.10);assert.deepEqual(await send(),pending);
 assert.deepEqual((await rpc('bite_room_guest_view_v1',[serviceSession.token])).bill,billBeforeFood);pass('P093/P094 pending and replayed requests leave confirmed guest bill unchanged');
 const recovered=await rpc('bite_guest_food_list_v1',[serviceSession.token]);assert.equal(recovered.length,1);assert.equal(recovered[0].request_key,requestKey);assert.equal(recovered[0].id,pending.id);pass('guest recovers lost response from own stay request list');
 await rejected('same guest key with changed quantity rejected',()=>rpc('bite_guest_food_submit_v1',[serviceSession.token,rid,requestKey,[{...lines[0],quantity:3}],pq.quote_token]),/different details/);
 await rejected('anon cannot fulfill',()=>rpc('bite_guest_food_staff_v1',[pid,pending.id,'fulfill','ready','']),/permission denied/);
 await rejected('foreign request identity rejected',()=>rpc('bite_guest_food_status_v1',[serviceSession.token,randomUUID()]),/unavailable/);
 await sign();
 const counts=()=>admin("select (select count(*)::int from orders) orders,(select count(*)::int from bite_folio_entries) entries,(select count(*)::int from private.owner_recipe_uses) stock,(select count(*)::int from restaurant_order_payments) receipts");
 assert.deepEqual(await counts(),baseline);assert.equal((await rpc('bite_guest_food_queue_v1',[pid])).filter(x=>x.id===pending.id).length,1);
 for(const [id,quantity] of [['L056',1],['L057',2],['L058',5],['L062',1],['L063',1]]){
  await c.query('savepoint workbook_guest_food');
  try{
   let requested=[{...lines[0],quantity}];
   if(id==='L063'){
    const sandwich=await rpc('bite_owner_menu_save_v1',[rid,pid,randomUUID(),{id:null,name:'Synthetic Veg Sandwich',
     category_name:'Room meals',dietary_type:'veg',available:true,code:'V02',favourite:false,
     channels:{pos:false,online:false,qr:false,room:true},variants:[{id:randomUUID(),name:'Regular',price:'60.00'}],addon_ids:[]}]);
    const variant=(await q('select c.id from menu_option_choices c join menu_items m on m.owner_variant_group_id=c.option_group_id where m.id=$1',[sandwich.id]))[0].id;
    requested=[{menu_item_id:sandwich.id,quantity,option_choice_ids:[variant],note:''}];
   }
   await anon();
   const fresh=await rpc('bite_room_guest_quote_v1',[serviceSession.token,rid,requested]);
   const args=[serviceSession.token,rid,randomUUID(),requested,fresh.quote_token];
   const first=await rpc('bite_guest_food_submit_v1',args);
   assert.equal(first.status,'requested');
   assert.equal(first.posted,false);
   assert.equal((await rpc('bite_guest_food_submit_v1',args)).id,first.id);
   await sign();
   assert.equal((await rpc('bite_guest_food_queue_v1',[pid])).filter(row=>row.id===first.id).length,1);
   assert.deepEqual(await counts(),baseline);
   console.log('PASS workflow '+id);
  }finally{
   await c.query('rollback to savepoint workbook_guest_food');
   await c.query('release savepoint workbook_guest_food');
   await sign();
  }
 }

 pass('guest request replay retains one task without sale, charge, receipt or stock');
 await sign(other);await rejected('foreign staff cannot accept guest task',()=>rpc('bite_guest_food_staff_v1',[pid,pending.id,'accept','requested','']),/permission/);await sign();
 const act=(action,expected,reason='')=>rpc('bite_guest_food_staff_v1',[pid,pending.id,action,expected,reason]);
 await rejected('guest request cannot skip kitchen state',()=>act('fulfill','requested'),/Invalid guest food transition/);
 await rejected('legacy service action cannot bypass guest order contract',()=>rpc('bite_owner_pro_hotel_command',[pid,'service_next',{id:pending.id},randomUUID()]),/guest food request action/);
 await c.query('reset role');
 await rejected('pending request prevents direct stay checkout',()=>q("update public.bite_stays set status='checked_out' where id=$1",[stay.id]),/Resolve outstanding guest food/);
 await rejected('pending request prevents room transfer',()=>q('update public.bite_stays set room_id=$2 where id=$1',[stay.id,nextRoom]),/Resolve outstanding guest food/);
 await sign();
 assert.equal((await act('accept','requested')).status,'in_progress');assert.equal((await act('accept','requested')).status,'in_progress');
 assert.equal((await act('ready','in_progress')).status,'ready');assert.deepEqual(await counts(),baseline);
 const fulfilled=await act('fulfill','ready');assert.equal(fulfilled.status,'completed');assert.equal(fulfilled.posted,true);assert.deepEqual(await act('fulfill','ready'),fulfilled);
 const finalCounts=(await counts())[0];assert.deepEqual(finalCounts,{orders:baseline[0].orders+1,entries:baseline[0].entries+1,stock:baseline[0].stock+1,receipts:baseline[0].receipts});
 const link=(await admin('select order_id from bite_service_tasks where id=$1',[pending.id]))[0];assert(link.order_id);assert.equal((await q('select count(*)::int n from bite_service_tasks where order_id=$1',[link.order_id]))[0].n,1);
 assert.equal((await q('select count(*)::int n from bite_folio_entries where source_order_id=$1',[link.order_id]))[0].n,1);
 pass('guest fulfillment uses one canonical order, one folio charge, one recipe use, no cash receipt, original task identity');
 const billAfterFood=await canonicalBill();assert.equal(Math.round((Number(billAfterFood.charges)-Number(billBeforeFood.charges))*100),4010);
 await anon();assert.deepEqual((await rpc('bite_room_guest_view_v1',[serviceSession.token])).bill,billAfterFood);pass('P096 fulfillment/replay increases guest canonical bill exactly once');assert.equal((await rpc('bite_guest_food_status_v1',[serviceSession.token,pending.id])).posted,true);
 const rejectedRequest=await rpc('bite_guest_food_submit_v1',[serviceSession.token,rid,randomUUID(),lines,pq.quote_token]);assert.notEqual(rejectedRequest.id,pending.id);await sign();
 assert.equal((await rpc('bite_guest_food_staff_v1',[pid,rejectedRequest.id,'reject','requested','Unavailable today'])).status,'cancelled');
 assert.deepEqual(await counts(),[finalCounts]);pass('intentional reorder has distinct identity; kitchen rejection creates no charge or stock');
 const grants=(await admin("select has_table_privilege('anon','private.bite_guest_food_requests','select') a,has_function_privilege('anon','public.bite_guest_food_staff_v1(uuid,uuid,text,text,text)','execute') b"))[0];assert.deepEqual(grants,{a:false,b:false});
 // P102: no phone or guest token required for authenticated reception intake.
 await sign();
 const manualMenu=()=>rpc('bite_guest_food_manual_menu_v1',[pid,stay.id]);
 const manualView=await manualMenu();
 assert.deepEqual(manualView.outlets,view.outlets);
 assert.deepEqual(Object.keys(manualView),['outlets']);
 pass('P102 manual menu equals the authorized guest projection without identity or financial fields');
 const manualQuote=await rpc('bite_guest_food_manual_quote_v1',[pid,stay.id,rid,lines]);
 assert.equal(manualQuote.quote_token,pq.quote_token);
 const manualFoodKey=randomUUID(),manualArgs=[pid,stay.id,rid,manualFoodKey,lines,manualQuote.quote_token];
 const manualSend=()=>rpc('bite_guest_food_manual_submit_v1',manualArgs);
 const beforeManual=await counts();
 await anon();await rejected('P102 anonymous cannot enter manual room food',manualSend,/permission denied/);
 await rejected('P102 anonymous cannot read manual menu',manualMenu,/permission denied/);
 await rejected('P102 anonymous cannot recover manual request',()=>rpc('bite_guest_food_manual_recover_v1',[pid,stay.id,manualFoodKey]),/permission denied/);
 await sign(other);await rejected('P102 foreign staff cannot quote manual room food',()=>rpc('bite_guest_food_manual_quote_v1',[pid,stay.id,rid,lines]),/permission/);
 await rejected('P102 foreign staff cannot submit manual room food',manualSend,/permission/);
 await rejected('P102 foreign staff cannot read manual menu',manualMenu,/permission/);
 await rejected('P102 foreign staff cannot recover manual request',()=>rpc('bite_guest_food_manual_recover_v1',[pid,stay.id,manualFoodKey]),/permission/);
 await sign();
 await rejected('P102 wrong stay denied',()=>rpc('bite_guest_food_manual_quote_v1',[pid,randomUUID(),rid,lines]),/Active stay/);
 await rejected('P102 wrong stay cannot read manual menu',()=>rpc('bite_guest_food_manual_menu_v1',[pid,randomUUID()]),/Active stay/);
 assert.equal(await rpc('bite_guest_food_manual_recover_v1',[pid,stay.id,manualFoodKey]),null);
 await rejected('P102 stale manual quote denied',()=>rpc('bite_guest_food_manual_submit_v1',[pid,stay.id,rid,randomUUID(),lines,'stale']),/Review current food price/);
 const manualPending=await manualSend();assert.equal(manualPending.status,'requested');assert.equal(manualPending.posted,false);
 assert.deepEqual(await rpc('bite_guest_food_manual_recover_v1',[pid,stay.id,manualFoodKey]),manualPending);
 assert.equal(await rpc('bite_guest_food_manual_recover_v1',[pid,randomUUID(),manualFoodKey]),null);
 assert.equal(await rpc('bite_guest_food_manual_recover_v1',[pid,stay.id,randomUUID()]),null);
 pass('P102 original recorder can recover a lost response by exact request and stay without mutation');
 assert.deepEqual(await manualSend(),manualPending);assert.deepEqual(await counts(),beforeManual);
 assert.equal((await rpc('bite_guest_food_queue_v1',[pid])).filter(x=>x.id===manualPending.id).length,1);
 const manualRow=(await admin('select recorded_by,request_key from private.bite_guest_food_requests where task_id=$1',[manualPending.id]))[0];
 assert.equal(manualRow.recorded_by,owner);assert.equal(manualRow.request_key,manualFoodKey);
 assert.equal((await admin("select count(*)::int n from bite_property_audit where property_id=$1 and actor_id=$2 and action='guest_food_manual_recorded' and entity_id=$3",[pid,owner,manualPending.id]))[0].n,1);
 await rejected('P102 changed manual replay denied',()=>rpc('bite_guest_food_manual_submit_v1',[pid,stay.id,rid,manualFoodKey,[{...lines[0],quantity:3}],manualQuote.quote_token]),/different details/);
 await anon();
 await rejected('P102 guest cannot reuse a staff manual key',()=>rpc('bite_guest_food_submit_v1',[serviceSession.token,rid,manualFoodKey,lines,manualQuote.quote_token]),/different details/);
 await sign();
 assert.equal(await rpc('bite_room_guest_revoke_v1',[pid,stay.id]),true);
 assert.deepEqual(await manualMenu(),manualView);
 pass('P102 authorized reception menu works without a guest link');
 const withoutLink=await rpc('bite_guest_food_manual_submit_v1',[pid,stay.id,rid,randomUUID(),lines,manualQuote.quote_token]);
 assert.equal(withoutLink.posted,false);assert.notEqual(withoutLink.id,manualPending.id);
 await rpc('bite_guest_food_staff_v1',[pid,withoutLink.id,'reject','requested','Manual cancellation']);
 assert.deepEqual(await counts(),beforeManual);
 pass('P102 manual intake works without an active guest link and rejection posts nothing');
 const manualAction=(action,expected)=>rpc('bite_guest_food_staff_v1',[pid,manualPending.id,action,expected,'']);
 await manualAction('accept','requested');await manualAction('ready','in_progress');
 assert.deepEqual(await counts(),beforeManual);
 const manualDone=await manualAction('fulfill','ready');assert.equal(manualDone.posted,true);assert.deepEqual(await manualAction('fulfill','ready'),manualDone);
 assert.deepEqual(await rpc('bite_guest_food_manual_recover_v1',[pid,stay.id,manualFoodKey]),manualDone);
 const afterManual=(await counts())[0],priorManual=beforeManual[0];
 assert.deepEqual(afterManual,{orders:priorManual.orders+1,entries:priorManual.entries+1,stock:priorManual.stock+1,receipts:priorManual.receipts});
 pass('P102 manual intake shares pending queue, actor audit and exactly-once canonical fulfillment');
 await c.query('rollback to guest_food_suite');await c.query('release guest_food_suite');
 await c.query('savepoint free_guest_services');
 const assistanceLink=await rpc('bite_room_guest_issue_v1',[pid,stay.id]);
 const pushEndpoint='https://fcm.googleapis.com/fcm/send/synthetic-device-001',pushKey='B'+'A'.repeat(86);
 assert.deepEqual(await rpc('bite_guest_push_config_v1',[assistanceLink.token,null]),{enabled:false,subscribed:false});
 await admin('insert into private.bite_guest_push_config(property_id,enabled,public_key) values($1,true,$2)',[pid,pushKey]);
 await anon();
 await rejected('wrong guest token cannot subscribe',()=>rpc('bite_guest_push_set_v1',['b'.repeat(64),pushEndpoint,true]),/invalid or expired/);
 await rejected('push rejects arbitrary endpoint',()=>rpc('bite_guest_push_set_v1',[assistanceLink.token,'https://example.com/unsafe/endpoint',true]),/Invalid push subscription/);
 await rejected('guest cannot claim notification outbox',()=>rpc('bite_guest_push_claim_v1',[pushKey]),/permission denied/);
 await rejected('guest cannot read notification destinations',()=>q('select * from private.bite_guest_push_devices'),/permission denied/);
 assert.equal(await rpc('bite_guest_push_set_v1',[assistanceLink.token,pushEndpoint,true]),true);
 assert.equal(await rpc('bite_guest_push_set_v1',[assistanceLink.token,pushEndpoint,true]),true);
 assert.deepEqual(await rpc('bite_guest_push_config_v1',[assistanceLink.token,pushEndpoint]),{enabled:true,public_key:pushKey,subscribed:true});
 await sign();
 pass('push defaults off, requires valid stay, rejects unsafe endpoints and denies anonymous direct reads');

 const moneyState=()=>admin("select (select count(*)::int from orders) orders,(select count(*)::int from bite_folio_entries) entries,(select count(*)::int from private.owner_recipe_uses) stock,(select count(*)::int from restaurant_order_payments) receipts");
 const beforeFree=await moneyState(),waterKey=randomUUID();
 await anon();const water=await rpc('bite_guest_assistance_submit_v1',[assistanceLink.token,waterKey,'water','Two bottles']);
 assert.equal(water.posted,false);assert.equal(water.status,'requested');assert.deepEqual(await rpc('bite_guest_assistance_submit_v1',[assistanceLink.token,waterKey,'water','Two bottles']),water);
 await rejected('guest service replay with changed details rejected',()=>rpc('bite_guest_assistance_submit_v1',[assistanceLink.token,waterKey,'water','Changed']),/different details/);
 const checkoutReq=await rpc('bite_guest_assistance_submit_v1',[assistanceLink.token,randomUUID(),'checkout','Please review my bill']);
 const freeList=await rpc('bite_guest_assistance_list_v1',[assistanceLink.token]);assert.equal(freeList.length,2);assert.ok(freeList.every(x=>x.posted===false));
 await rejected('anonymous guest cannot access staff queue',()=>rpc('bite_guest_assistance_queue_v1',[pid]),/permission denied/);await sign();
 assert.deepEqual(await moneyState(),beforeFree);
 assert.equal((await q('select status from bite_stays where id=$1',[stay.id]))[0].status,'in_house');
 pass('free water and checkout request use tasks only, no order, folio, payment, stock or occupancy change');
 await sign(other);await rejected('foreign owner cannot accept complimentary service',()=>rpc('bite_guest_assistance_staff_v1',[pid,water.id,'accept','requested','']),/permission/);await sign();
 const freeAct=(id,action,expected)=>rpc('bite_guest_assistance_staff_v1',[pid,id,action,expected,'']);
 assert.equal((await freeAct(water.id,'accept','requested')).status,'in_progress');assert.equal((await freeAct(water.id,'accept','requested')).status,'in_progress');
 assert.equal((await admin("select count(*)::int n from private.bite_guest_push_outbox where task_id=$1",[water.id]))[0].n,1);
 assert.equal((await freeAct(water.id,'complete','in_progress')).status,'completed');
 assert.equal((await admin("select count(*)::int n from private.bite_guest_push_outbox where task_id=$1",[water.id]))[0].n,2);
 await c.query('reset role');await c.query('set role service_role');
 const leased=await q('select * from public.bite_guest_push_claim_v1($1)',[pushKey]);assert.equal(leased.length,2);assert.ok(leased.every(x=>x.endpoint===pushEndpoint&&x.attempt===1));
 assert.equal((await q('select * from public.bite_guest_push_claim_v1($1)',[pushKey])).length,0);
 await q("select public.bite_guest_push_finish_v1($1,$2,'sent')",[leased[0].id,leased[0].attempt]);
 await sign();
 pass('push transition outbox deduplicates staff replay, scoped service role leases once');

 assert.equal((await freeAct(checkoutReq.id,'accept','requested')).status,'in_progress');
 await rejected('checkout request cannot close stay by task completion',()=>freeAct(checkoutReq.id,'complete','in_progress'),/actual reception checkout/);
 const manualKey=randomUUID(),manual=()=>rpc('bite_guest_assistance_manual_v1',[pid,stay.id,manualKey,'assistance','Reception entered for guest']);
 const manualResult=await manual();assert.deepEqual(await manual(),manualResult);assert.notEqual(manualResult.id,water.id);
 assert.ok((await rpc('bite_guest_assistance_queue_v1',[pid])).some(x=>x.id===manualResult.id));assert.deepEqual(await moneyState(),beforeFree);
 pass('manual reception uses same scoped task queue; staff replay and checkout review do not create financial records');
 await admin("update private.bite_guest_assistance_requests set created_at=now()-interval '16 minutes' where task_id=$1",[manualResult.id]);
 assert.equal((await rpc('bite_guest_assistance_queue_v1',[pid])).find(x=>x.id===manualResult.id).overdue,true);pass('overdue complimentary request is visible in authorized queue');
 await c.query('savepoint hotel_only_free');await admin("update public.bite_properties set business_type='hotel',capabilities=array_remove(array_remove(array_remove(capabilities,'room_service'),'charge_to_room'),'housekeeping') where id=$1",[pid]);
 await anon();assert.equal((await rpc('bite_guest_assistance_submit_v1',[assistanceLink.token,randomUUID(),'water',''])).posted,false);
 await rejected('disabled housekeeping cannot be requested',()=>rpc('bite_guest_assistance_submit_v1',[assistanceLink.token,randomUUID(),'housekeeping','']),/disabled/);await sign();
 await c.query('rollback to hotel_only_free');await c.query('release hotel_only_free');pass('hotel-only stay retains water assistance while disabled housekeeping is denied');
 await c.query('reset role');await q("update bite_stays set status='checked_out' where id=$1",[stay.id]);await sign();
 const closed=(await admin("select phase from private.bite_guest_assistance_requests where task_id=$1",[checkoutReq.id]))[0];assert.equal(closed.phase,'completed');
 assert.equal((await admin("select phase from private.bite_guest_assistance_requests where task_id=$1",[manualResult.id]))[0].phase,'cancelled');
 assert.equal((await admin('select count(*)::int n from private.bite_guest_push_devices where stay_id=$1',[stay.id]))[0].n,0);
 assert.equal((await admin('select count(*)::int n from private.bite_guest_push_outbox'))[0].n,0);
 await anon();await rejected('closed stay cannot send complimentary service',()=>rpc('bite_guest_assistance_submit_v1',[assistanceLink.token,randomUUID(),'water','']),/invalid or expired/);await sign();
 assert.deepEqual(await moneyState(),beforeFree);pass('actual stay closure resolves complimentary tasks and revokes guest request access without sale');
 await c.query('rollback to free_guest_services');await c.query('release free_guest_services');
 await c.query('savepoint recipe_failure_case');
 const before=(await q('select count(*)::int n from orders'))[0].n;await admin("create function private.combined_force_recipe_failure()returns trigger language plpgsql as $$begin raise exception 'Synthetic recipe failure';end$$;create trigger combined_recipe_failure before insert on private.owner_recipe_uses for each row execute function private.combined_force_recipe_failure()");
 await rejected('recipe failure rolls back order, folio and immutable snapshot together',()=>rpc('bite_owner_room_issue_v1',[rid,pid,randomUUID(),payload]),/Synthetic recipe failure/);
 assert.equal((await q('select count(*)::int n from orders'))[0].n,before);assert.equal((await q('select count(*)::int n from bite_folio_entries where source_order_id is not null'))[0].n,1);assert.equal((await q('select count(*)::int n from bite_owner_room_pos_snapshots'))[0].n,1);
 await c.query('rollback to recipe_failure_case');await c.query('release recipe_failure_case');
 // Only this explicitly disposable loopback database may commit synthetic
 // setup for the multi-connection cases; never use an actual operator database.
 const boyA='44444444-4444-4444-8444-444444444444',boyB='55555555-5555-4555-8555-555555555555';
 for(const actor of [boyA,boyB])await q("select public.bite_save_staff_access($1,$2,'','housekeeping',true,$3::text[])",[pid,actor,['hotel_rooms','housekeeping','housekeeping_work']]);
 const secondSpec={...spec,rooms:[{...spec.rooms[0],room_id:nextRoom}]};
 const secondQuote=await rpc('bite_owner_pro_hotel_quote',[pid,secondSpec]);
 const secondBooking=await rpc('bite_owner_pro_hotel_command',[pid,'book',{quote:secondSpec,quote_hash:secondQuote.hash,guest_id:guest,registration},randomUUID()]);
 const raceStay=secondBooking.stays[0],raceToken=(await rpc('bite_room_guest_issue_v1',[pid,raceStay.id])).token;
 const manualRaceRoom=(await rpc('bite_property_command',[pid,'room_save',{number:'703',room_type:'Synthetic manual checkout race',floor:'7',nightly_rate:1000,adults:2,children:1},randomUUID()])).id;
 const manualRaceSpec={...spec,rooms:[{...spec.rooms[0],room_id:manualRaceRoom}]};
 const manualRaceQuote=await rpc('bite_owner_pro_hotel_quote',[pid,manualRaceSpec]);
 const manualRaceStay=(await rpc('bite_owner_pro_hotel_command',[pid,'book',{quote:manualRaceSpec,quote_hash:manualRaceQuote.hash,guest_id:guest,registration},randomUUID()])).stays[0];

 const assigned=await rpc('bite_guest_assistance_manual_v1',[pid,raceStay.id,randomUUID(),'water','Assignment check']);
 const unassigned=await rpc('bite_guest_assistance_manual_v1',[pid,raceStay.id,randomUUID(),'assistance','Concurrent claim']);
 const review=await rpc('bite_guest_assistance_manual_v1',[pid,raceStay.id,randomUUID(),'checkout','Reception review']);
 await rejected('owner cannot assign checkout to room boy',()=>rpc('bite_guest_assistance_assign_v1',[pid,review.id,boyA,'requested']),/denied/);
 await rejected('owner cannot assign service outside property',()=>rpc('bite_guest_assistance_assign_v1',[pid,assigned.id,other,'requested']),/cannot handle/);
 assert.equal((await rpc('bite_guest_assistance_assign_v1',[pid,assigned.id,boyA,'requested'])).status,'requested');
 await sign(boyB);
 assert.ok(!(await rpc('bite_guest_service_inbox_v1',[pid])).assistance.some(x=>x.id===assigned.id||x.id===review.id));
 await rejected('other room boy cannot take assigned task',()=>rpc('bite_guest_assistance_staff_v1',[pid,assigned.id,'accept','requested','']),/another staff/);
 await sign(boyA);const ownInbox=await rpc('bite_guest_service_inbox_v1',[pid]);assert.ok(ownInbox.assistance.some(x=>x.id===assigned.id));assert.ok(!ownInbox.assistance.some(x=>x.id===review.id));assert.ok(ownInbox.assistance.every(x=>x.stay_id===null));assert.equal(ownInbox.food.length,0);
 pass('explicit assignment and room-boy inbox expose assigned room service only, not checkout/food or guest identity');
 await sign();
 await c.query('commit');
 async function openActor(actor){
  const conn=new Client({...config,database:DB});await conn.connect();
  await conn.query('begin');await conn.query("set local statement_timeout='10000ms'");
  await conn.query("select set_config('request.jwt.claim.sub',$1,true)",[actor||'']);
  await conn.query(actor?'set local role authenticated':'set local role anon');return conn;
 }
 async function call(conn,name,args){
  return (await conn.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') result',args.map(v=>Array.isArray(v)?JSON.stringify(v):v))).rows[0].result;
 }
 async function twoSessions(first,second){
  const one=await openActor(first.actor);let two;
  try{
   two=await openActor(second.actor);
   // First actual RPC succeeds but remains uncommitted, holding its canonical
   // property lock. Prove the other real RPC is waiting, then release it.
   const won=await call(one,first.name,first.args);
   const later=call(two,second.name,second.args).then(value=>({value}),error=>({error}));
   let waiting=false;
   for(let tries=0;tries<100;tries++){
    const info=(await q('select $1::int=any(pg_blocking_pids($2::int)) blocked',[one.processID,two.processID]))[0];
    if(info.blocked){waiting=true;break;}await new Promise(resolve=>setTimeout(resolve,20));
   }
   await one.query('commit');
   const otherResult=await later;
   await two.query(otherResult.error?'rollback':'commit');
   assert.equal(waiting,true,'separate RPC connection must wait on the first transaction');
   return{won,...otherResult};
  }finally{await one.query('rollback').catch(()=>{});if(two){await two.query('rollback').catch(()=>{});await two.end();}await one.end();}
 }
 const staffAccept=(actor,id)=>({actor,name:'bite_guest_assistance_staff_v1',args:[pid,id,'accept','requested','']});
 const sameActor=await twoSessions(staffAccept(boyA,assigned.id),staffAccept(boyA,assigned.id));
 assert.ifError(sameActor.error);assert.deepEqual(sameActor.won,sameActor.value);assert.equal(sameActor.value.status,'in_progress');
 const twoActors=await twoSessions(staffAccept(boyA,unassigned.id),staffAccept(boyB,unassigned.id));
 assert.equal(twoActors.won.status,'in_progress');assert.match(twoActors.error?.message||'',/another staff/);
 const claimRows=await admin("select q.task_id,q.assignee,q.phase,(select count(*)::int from bite_property_audit a where a.entity_id=q.task_id and a.action='guest_service_accept') accepts from private.bite_guest_assistance_requests q where task_id in($1,$2) order by task_id",[assigned.id,unassigned.id]);
 assert.equal(claimRows.length,2);assert.ok(claimRows.every(x=>x.assignee===boyA&&x.phase==='in_progress'&&x.accepts===1));
 pass('two separate connections for same room boy and competing room boys create one assignment/accept audit per task');
 const makeFood=key=>({actor:null,name:'bite_guest_food_submit_v1',args:[raceToken,rid,key,lines,pq.quote_token]});
 const raceWorkspace=await rpc('bite_owner_pro_hotel_workspace',[pid]);
 assert.equal(raceWorkspace.named_checkin_receipts,true);
 assert.ok(Array.isArray(raceWorkspace.guest_service_inbox.food)&&Array.isArray(raceWorkspace.guest_service_inbox.assistance));
 pass('P087 installing Smart Room after named receipts preserves both workspace capabilities');
 const raceBalance=Number(raceWorkspace.folios.find(x=>x.id===raceStay.folio_id).totals.balance);
 const checkoutPayload={stay_ids:[raceStay.id],expected_balance:raceBalance,cash:raceBalance,upi:0,card:0,apply_deposit:true,deposit_returned:false,allow_credit:false};
 const checkout=()=>({actor:owner,name:'bite_owner_pro_hotel_command',args:[pid,'checkout',checkoutPayload,randomUUID()]});
 const preRace=(await admin("select (select count(*)::int from orders) orders,(select count(*)::int from bite_folio_entries where folio_id=$1 and source_order_id is not null) food",[raceStay.folio_id]))[0];
 const guestFirst=await twoSessions(makeFood(randomUUID()),checkout());
 assert.equal(guestFirst.won.status,'requested');assert.match(guestFirst.error?.message||'',/room.service|pending|outstanding|resolve/i);
 assert.equal((await q('select status from bite_stays where id=$1',[raceStay.id]))[0].status,'in_house');
 assert.deepEqual((await admin("select (select count(*)::int from orders) orders,(select count(*)::int from bite_folio_entries where folio_id=$1 and source_order_id is not null) food",[raceStay.folio_id]))[0],preRace);
 await rpc('bite_guest_food_staff_v1',[pid,guestFirst.won.id,'reject','requested','Resolve before checkout']);
 const makeManual=key=>({actor:owner,name:'bite_guest_food_manual_submit_v1',args:[pid,raceStay.id,rid,key,lines,pq.quote_token]});
 const manualFirst=await twoSessions(makeManual(randomUUID()),checkout());
 assert.equal(manualFirst.won.status,'requested');assert.match(manualFirst.error?.message||'',/room.service|pending|outstanding|resolve/i);
 assert.equal((await q('select status from bite_stays where id=$1',[raceStay.id]))[0].status,'in_house');
 await rpc('bite_guest_food_staff_v1',[pid,manualFirst.won.id,'reject','requested','Resolve manual before checkout']);
 pass('P102 separate connections manual food wins lock and pending task prevents checkout');
 const sameKey=randomUUID();
 const sameManual=await twoSessions(makeManual(sameKey),makeManual(sameKey));
 assert.ifError(sameManual.error);assert.deepEqual(sameManual.won,sameManual.value);assert.equal(sameManual.won.posted,false);
 assert.equal((await admin("select count(*)::int n from private.bite_guest_food_requests where property_id=$1 and stay_id=$2 and request_key=$3",[pid,raceStay.id,sameKey]))[0].n,1);
 assert.equal((await admin("select count(*)::int n from bite_property_audit where entity_id=$1 and action='guest_food_manual_recorded'",[sameManual.won.id]))[0].n,1);
 await rpc('bite_guest_food_staff_v1',[pid,sameManual.won.id,'reject','requested','Resolve replay before checkout']);
 pass('P094/P102 concurrent same manual key retains one task and recorder audit, no charge');
 const manualRaceWorkspace=await rpc('bite_owner_pro_hotel_workspace',[pid]);
 const manualRaceBalance=Number(manualRaceWorkspace.folios.find(x=>x.id===manualRaceStay.folio_id).totals.balance);
 const manualCheckout={actor:owner,name:'bite_owner_pro_hotel_command',args:[pid,'checkout',{...checkoutPayload,stay_ids:[manualRaceStay.id],expected_balance:manualRaceBalance,cash:manualRaceBalance},randomUUID()]};
 const manualAfterCheckout={actor:owner,name:'bite_guest_food_manual_submit_v1',args:[pid,manualRaceStay.id,rid,randomUUID(),lines,pq.quote_token]};
 const manualCheckoutFirst=await twoSessions(manualCheckout,manualAfterCheckout);
 assert.ok(manualCheckoutFirst.won.stays[0].invoice?.number);assert.match(manualCheckoutFirst.error?.message||'',/active stay/i);
 assert.equal((await admin("select count(*)::int n from private.bite_guest_food_requests where stay_id=$1",[manualRaceStay.id]))[0].n,0);
 assert.equal((await admin("select count(*)::int n from bite_folio_entries where folio_id=$1 and source_order_id is not null",[manualRaceStay.folio_id]))[0].n,0);
 pass('P097/P102 actual separate connections checkout wins against manual intake, one invoice and no orphan task or food charge');
 const checkoutFirst=await twoSessions(checkout(),makeFood(randomUUID()));
 assert.ok(checkoutFirst.won.stays[0].invoice?.number);assert.match(checkoutFirst.error?.message||'',/invalid or expired|active stay/i);
 assert.equal((await q('select status from bite_stays where id=$1',[raceStay.id]))[0].status,'checked_out');
 assert.deepEqual((await admin("select (select count(*)::int from orders) orders,(select count(*)::int from bite_folio_entries where folio_id=$1 and source_order_id is not null) food",[raceStay.folio_id]))[0],preRace);
 assert.equal((await admin("select count(*)::int n from private.bite_guest_food_requests where stay_id=$1",[raceStay.id]))[0].n,3);
 await c.query('begin');await sign();await rejected('P102 checked out stay cannot accept manual food',()=>rpc('bite_guest_food_manual_submit_v1',[pid,raceStay.id,rid,randomUUID(),lines,pq.quote_token]),/Active stay/);await c.query('rollback');await sign();
 assert.equal((await admin("select phase from private.bite_guest_assistance_requests where task_id=$1",[review.id]))[0].phase,'completed');
 pass('separate-connection checkout versus guest food in both lock orders yields one safe winner, no orphan order/charge, and one invoice');
 console.log(JSON.stringify({suite:'owner-professional-real-room-integration',checks:results.length,status:'passed',results}));
}
main().catch(e=>{console.error(e.stack,e.where||'');process.exitCode=1;}).finally(async()=>{if(c)await c.end();});
