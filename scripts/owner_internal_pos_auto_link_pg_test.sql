\set ON_ERROR_STOP on
-- Run only on a fresh disposable cluster, using psql -d bite_owner_internal_pos_qa.
begin;
do $$begin
 if current_database()<>'bite_owner_internal_pos_qa' or to_regnamespace('auth') is not null or
    to_regnamespace('storage') is not null or to_regnamespace('private') is not null or
    exists(select 1 from pg_tables where schemaname='public') then
   raise exception 'An empty isolated owner-start QA database is required';
 end if;
end$$;
\ir ../scripts/universal_owner_pg_fixture.sql
\ir ../supabase/migrations/20261116094006_universal_owner_platform.sql
\ir ../scripts/owner_completion_fixture.sql
\ir ../supabase/migrations/20261116104349_owner_operational_completion.sql
\ir ../supabase/migrations/20261116105700_owner_room_discount_guard.sql
\ir ../scripts/owner_pos_guard_fixture.sql
\ir ../scripts/owner_remaining_fixture.sql
\ir ../supabase/migrations/20261116135719_owner_remaining_workflows.sql
create role service_role nologin;
\ir ../supabase/migrations/20261128150245_property_trial_metering.sql
alter table auth.users add column role text, add column aud text, add column email_confirmed_at timestamptz, add column deleted_at timestamptz, add column banned_until timestamptz, add column is_anonymous boolean;
create function auth.role() returns text language sql stable as $$select current_setting('request.jwt.claim.role',true)$$;
alter table public.menu_categories alter column id set default gen_random_uuid(),add column name text,add column is_active boolean;
alter table public.menu_items alter column id set default gen_random_uuid(), add column category_id uuid references public.menu_categories,add column name text,add column price numeric,add column dietary_type text,add column is_vegetarian boolean,add column is_available boolean,add column owner_pos boolean,add column owner_qr boolean,add column owner_online boolean,add column owner_room boolean,add column sort_order int;
alter table public.menu_items add check (
 (dietary_type='veg' and is_vegetarian) or (dietary_type in ('egg','nonveg') and not is_vegetarian)
);
create table public.restaurant_tables(restaurant_id uuid references public.restaurants,table_name text,sort_order integer,created_by uuid);
\ir ../supabase/migrations/20261221000100_verified_owner_start.sql
\ir ../supabase/migrations/20261128154000_paid_subscription_offers.sql
\ir ../supabase/migrations/20261129163630_paid_subscription_ledger.sql
create temp table cases(kind text primary key,property uuid,actor uuid,outlet uuid);
do $test$
declare k text; actor uuid; pid uuid; outlet uuid; doc jsonb;
begin
 foreach k in array array['existing','rejected','unverified','no_application'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,role,aud,email_confirmed_at) values(actor,actor::text||'@example.invalid','authenticated','authenticated',now());
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  doc:=jsonb_build_object('name','Isolated old pending','type','hybrid','owner','Fixture','city','Test','address','Test address','phone','9000000000','rooms','[]'::jsonb,'menu','[]'::jsonb,'tables',0);
  if k='no_application' then
   pid:=public.bite_create_property('Missing application','hybrid',gen_random_uuid());
   outlet:=null;
  else
   pid:=public.bite_start_owner_v1(actor,gen_random_uuid(),doc);
   select restaurant_id into strict outlet from public.bite_outlet_applications where property_id=pid;
   if k='existing' then
    update public.bite_properties set capabilities=array_append(capabilities,'online_food_orders') where id=pid;
   elsif k='rejected' then
    perform set_config('request.jwt.claim.sub','66666666-6666-4666-8666-666666666666',true);
    update public.restaurants set onboarding_status='rejected' where id=outlet;
   else update auth.users set email_confirmed_at=null where id=actor;end if;
  end if;
  insert into cases values(k,pid,actor,outlet);
 end loop;
end $test$;
create temp table original_registration_guard as
 select oid,pg_get_triggerdef(oid) as definition,tgenabled,tgfoid
 from pg_trigger where tgrelid='public.orders'::regclass and tgname='bite_registration_order_guard';
commit;
\ir ../docs/sql/owner_internal_pos_auto_link.sql
begin;
do $test$
begin
 if (select count(*) from original_registration_guard)<>1
  or not exists(select 1 from original_registration_guard s join pg_trigger t on t.oid=s.oid
    where t.tgrelid='public.orders'::regclass and t.tgname='bite_registration_order_guard'
      and pg_get_triggerdef(t.oid)=s.definition and s.tgenabled='O' and t.tgenabled=s.tgenabled
      and t.tgfoid=s.tgfoid)
  or not exists(select 1 from pg_trigger t where t.tgrelid='public.orders'::regclass
     and t.tgname='bite_registration_channel_guard' and t.tgenabled='O' and t.tgtype=19
     and t.tgfoid='private.bite_registration_order_guard()'::regprocedure and t.tgqual is not null
     and t.tgattr::text=(select attnum::text from pg_attribute where attrelid='public.orders'::regclass
       and attname='channel' and not attisdropped)) then
  raise exception 'Original guard altered or additive channel guard missing';
 end if;
end $test$;
do $test$
declare c record;
begin
 for c in select * from cases loop
  if exists(select 1 from public.bite_property_outlets o where o.property_id=c.property) is distinct from (c.kind='existing') then
   raise exception 'Backfill scope mismatch for %',c.kind;
  end if;
 end loop;
end $test$;
do $test$
declare k text; actor uuid; pid uuid; outlet uuid; doc jsonb;
begin
 foreach k in array array['hotel','hybrid','restaurant'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,role,aud,email_confirmed_at) values(actor,actor::text||'@example.invalid','authenticated','authenticated',now());
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  doc:=jsonb_build_object('name','Isolated new pending','type',k,'owner','Fixture','city','Test','address','Test address','phone','9000000000',
   'rooms','[]'::jsonb,'menu',case when k='hotel' then '[]' else '[{"name":"Tea","price":20,"diet":"veg"}]' end::jsonb,'tables',0);
  pid:=public.bite_start_owner_v1(actor,gen_random_uuid(),doc);
  select restaurant_id into outlet from public.bite_outlet_applications where property_id=pid;
  insert into cases values(k,pid,actor,outlet);
 end loop;
end $test$;
set constraints all immediate;
do $test$
declare c record; other record; bill uuid; attempt uuid;
begin
 for c in select * from cases where kind in ('existing','hotel','hybrid','restaurant') loop
  perform set_config('request.jwt.claim.sub',c.actor::text,true);
  if c.kind='hotel' then
   if exists(select 1 from public.bite_property_outlets where property_id=c.property) then raise exception 'Hotel acquired outlet';end if;
   continue;
  end if;
  if not exists(select 1 from public.bite_property_outlets where property_id=c.property and restaurant_id=c.outlet)
   or not (public.bite_owner_context() @> jsonb_build_array(jsonb_build_object('id',c.property,'outlets',jsonb_build_array(c.outlet))))
   or not exists(select 1 from public.restaurants where id=c.outlet and status='Lead added' and onboarding_status='pending' and not is_published)
   or private.bite_outlet_enabled(c.outlet,'online_food_orders')
   or not private.bite_outlet_enabled(c.outlet,'restaurant_pos') then raise exception 'Private context boundary failed %',c.kind;end if;
  begin
   insert into public.bite_live_checkout_intents(restaurant_id,status) values(c.outlet,'pending');
   raise exception 'Online checkout accepted';
  exception when insufficient_privilege then null;end;
  begin
   insert into public.orders(restaurant_id,order_code,channel,amount) values(c.outlet,'PUBLIC','Website',20);
   raise exception 'Marketplace order accepted';
  exception when insufficient_privilege then null;end;
  if c.kind='restaurant' then
   begin
    insert into public.orders(restaurant_id,order_code,channel,amount) values(c.outlet,'NO-PLAN','POS - Counter',20);
    raise exception 'No-plan bill accepted';
   exception when insufficient_privilege then null;end;
   -- Synthetic provider evidence in this isolated DB only; real catalog,
   -- receipt and paid meter participate. Production flags are not changed.
   update private.bite_subscription_offers set sale_enabled=true where offer_code='starter_year';
   attempt:=(public.bite_prepare_paid_subscription(c.property,c.actor,gen_random_uuid(),1,'starter_year')->>'attempt_id')::uuid;
   perform public.bite_record_paid_subscription(c.property,c.actor,attempt,'111111',149900,'INR');
   update private.bite_subscription_offers set sale_enabled=false where offer_code='starter_year';
  end if;
  insert into public.orders(restaurant_id,order_code,channel,amount) values(c.outlet,'PRIVATE-1','POS - Counter',20) returning id into bill;
  if c.kind='restaurant' then
   if not exists(select 1 from private.bite_paid_subscription_bill_usage where order_id=bill and property_id=c.property and bucket='included') then raise exception 'Paid usage missing';end if;
   insert into private.bite_paid_subscription_bill_usage(order_id,property_id,term_id,bucket)
    select gen_random_uuid(),c.property,attempt,'included' from generate_series(1,999);
   begin
    insert into public.orders(restaurant_id,order_code,channel,amount) values(c.outlet,'PAID-LIMIT','POS - Counter',20);
    raise exception 'Paid quota bypassed' using errcode='P9999';
   exception when raise_exception then if sqlerrm not like 'POS bill limit reached%' then raise;end if;end;
  else
   if not exists(select 1 from private.bite_trial_pos_bills where order_id=bill and property_id=c.property) then raise exception 'Trial usage missing';end if;
   update private.bite_property_trials set pos_bill_limit=1 where property_id=c.property;
   begin
    insert into public.orders(restaurant_id,order_code,channel,amount) values(c.outlet,'TRIAL-LIMIT','POS - Counter',20);
    raise exception 'Trial quota bypassed';
   exception when insufficient_privilege then null;end;
  end if;
  begin
   update public.orders set channel='Website' where id=bill;
   raise exception 'Private bill switched to public';
  exception when insufficient_privilege then null;end;
  -- Original trigger still prevents outlet-only and combined updates,
  -- including attempts to escape to a legacy outlet not in registration.
  update public.orders set channel=channel where id=bill;
  begin
   update public.orders set restaurant_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' where id=bill;
   raise exception 'Private bill moved to legacy outlet';
  exception when insufficient_privilege then
   if sqlerrm<>'Private POS bill outlet or channel cannot be changed' then raise;end if;
  end;
  begin
   update public.orders set restaurant_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',channel='Website' where id=bill;
   raise exception 'Private bill outlet and channel switched';
  exception when insufficient_privilege then
   if sqlerrm<>'Private POS bill outlet or channel cannot be changed' then raise;end if;
  end;
  if not exists(select 1 from public.orders where id=bill and restaurant_id=c.outlet and channel='POS - Counter') then
   raise exception 'Private bill changed despite guard';
  end if;
  select * into other from cases where kind='hotel';
  perform set_config('request.jwt.claim.sub',other.actor::text,true);
  begin
   insert into public.orders(restaurant_id,order_code,channel,amount) values(c.outlet,'FOREIGN','POS - Counter',20);
   raise exception 'Cross-tenant POS accepted';
  exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub','',true);
  begin
   insert into public.orders(restaurant_id,order_code,channel,amount) values(c.outlet,'ANON','POS - Counter',20);
   raise exception 'Anonymous POS accepted';
  exception when insufficient_privilege then null;end;
 end loop;
 select * into c from cases where kind='hybrid';
 perform set_config('request.jwt.claim.sub','66666666-6666-4666-8666-666666666666',true);
 update public.restaurants set onboarding_status='suspended' where id=c.outlet;
 perform set_config('request.jwt.claim.sub',c.actor::text,true);
 if private.bite_outlet_enabled(c.outlet,'restaurant_pos') then raise exception 'Suspended POS capability enabled';end if;
 begin
  insert into public.orders(restaurant_id,order_code,channel,amount) values(c.outlet,'SUSPENDED','POS - Counter',20);
  raise exception 'Suspended POS accepted';
 exception when insufficient_privilege then null;end;
 if has_function_privilege('authenticated','private.bite_link_pending_internal(uuid,uuid)','EXECUTE')
  or has_function_privilege('anon','private.bite_pending_internal_eligible(uuid,uuid)','EXECUTE')
  or has_table_privilege('authenticated','public.bite_property_outlets','INSERT') then raise exception 'Link ACL weakened';end if;
end $test$;
rollback;
select 'Internal POS: scoped existing/new attachment, no application or unverified/rejected backfill, owner context, public denial, trial and paid quota, cross-tenant and anonymous denial, suspension, ACL, original trigger identity, additive channel and outlet update guards passed' result;

\ir owner_onboarding_precheck_pg_test.sql

\ir property_trial_grace_pg_test.sql
