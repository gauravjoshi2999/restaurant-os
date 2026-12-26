\set ON_ERROR_STOP on
-- Run only on a fresh disposable cluster, using psql -d bite_owner_workspace_qa.
begin;
do $$begin
 if current_database()<>'bite_owner_workspace_qa' or to_regnamespace('auth') is not null or
    to_regnamespace('storage') is not null or to_regnamespace('private') is not null or
    exists(select 1 from pg_tables where schemaname='public') then
   raise exception 'An empty isolated workspace QA database is required';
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
commit;
\ir ../supabase/migrations/20261116170330_owner_housekeeping_ui_preferences_20261116.sql
\ir ../supabase/migrations/20261130021943_owner_professional_preferences.sql

-- Fresh disposable fixtures created using the actual pre-release property API.
create temp table workspace_cases(kind text, property_id uuid, actor_id uuid, request_id uuid, expected text);
do $test$
declare kind text; mode text; actor uuid; req uuid; pid uuid;
begin
 foreach kind in array array['hotel','hybrid','restaurant'] loop
  foreach mode in array array['missing','legacy','professional','inactive'] loop
   actor:=gen_random_uuid();req:=gen_random_uuid();
   insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
   perform set_config('request.jwt.claim.sub',actor::text,false);
   pid:=public.bite_create_property('Workspace fixture '||mode,kind,req);
   if exists(select 1 from public.bite_property_ui_preferences where property_id=pid) then raise exception 'Expected old missing assignment';end if;
   if mode in ('legacy','professional') then
    insert into public.bite_property_ui_preferences(property_id,owner_workspace,show_housekeeping,owner_revision,owner_preferences)
    values(pid,mode,true,3,'{"sound":true}'::jsonb);
   elsif mode='inactive' then
    update public.bite_property_members set active=false where property_id=pid and user_id=actor;
   end if;
   insert into workspace_cases values(kind,pid,actor,req,mode);
  end loop;
 end loop;
end
$test$;

\ir ../docs/sql/owner_workspace_auto_assignment.sql
do $test$
declare c record; r public.bite_property_ui_preferences;
begin
 for c in select * from workspace_cases loop
  select * into r from public.bite_property_ui_preferences where property_id=c.property_id;
  if c.expected='inactive' then
   if found then raise exception 'Inactive owner backfilled'; end if;
  elsif c.expected='missing' then
   if not found or r.owner_workspace<>'professional' or r.show_housekeeping or r.owner_revision<>0 or r.owner_preferences<>'{}'::jsonb then
    raise exception 'Missing property not correctly assigned';
   end if;
  else
   if not found or r.owner_workspace<>c.expected or not r.show_housekeeping or r.owner_revision<>3 or r.owner_preferences<>'{"sound":true}'::jsonb then
    raise exception 'Existing preference changed';
   end if;
  end if;
 end loop;
 if has_column_privilege('authenticated','public.bite_property_ui_preferences','owner_workspace','UPDATE')
    or has_column_privilege('authenticated','public.bite_property_ui_preferences','owner_workspace','INSERT')
    or has_table_privilege('anon','public.bite_property_ui_preferences','SELECT') then raise exception 'Presentation ACL changed'; end if;
end
$test$;

-- Actual verified onboarding path for all supported modes, plus replay and pending outlet boundary.
begin;
do $test$
declare kind text; actor uuid; req uuid; pid uuid; second uuid; doc jsonb; outlet uuid;
begin
 foreach kind in array array['hotel','hybrid','restaurant'] loop
  actor:=gen_random_uuid();req:=gen_random_uuid();
  insert into auth.users(id,email,role,aud,email_confirmed_at) values(actor,actor::text||'@example.invalid','authenticated','authenticated',now());
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor)::text,true);
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  doc:=jsonb_build_object('name','New workspace fixture','type',kind,'owner','Fixture','city','Test','address','Test address','phone','9000000000',
   'rooms',case when kind='restaurant' then '[]' else '[{"number":"101","type":"Standard","rate":1400,"adults":2,"children":0}]' end::jsonb,
   'menu',case when kind='hotel' then '[]' else '[{"name":"Tea","price":20,"diet":"veg"}]' end::jsonb,
   'tables',case when kind='hotel' then 0 else 1 end);
  pid:=public.bite_start_owner_v1(actor,req,doc);
  if not exists(select 1 from public.bite_property_ui_preferences where property_id=pid and owner_workspace='professional')
     or not(public.bite_owner_context() @> jsonb_build_array(jsonb_build_object('id',pid,'role','owner')))
     or not exists(select 1 from public.bite_properties where id=pid and business_type=kind and not 'online_food_orders'=any(capabilities))
     or exists(select 1 from public.bite_property_outlets where property_id=pid) then raise exception 'Registration assignment/scope failed'; end if;
  if kind<>'hotel' then
   select restaurant_id into strict outlet from public.bite_outlet_applications where property_id=pid;
   if not exists(select 1 from public.restaurants where id=outlet and not is_published and onboarding_status='pending') then raise exception 'Outlet approval weakened';end if;
  end if;
  if kind<>'restaurant' and public.bite_property_trial_usage(pid)->>'status' is distinct from 'trial' then raise exception 'Trial changed';end if;
  -- Same canonical property call with same ID is a replay; do not override explicit rollback.
  update public.bite_property_ui_preferences set owner_workspace='legacy' where property_id=pid;
  second:=public.bite_create_property('New workspace fixture',kind,req);
  if second<>pid or not exists(select 1 from public.bite_property_ui_preferences where property_id=pid and owner_workspace='legacy') then raise exception 'Replay or rollback overwritten'; end if;
 end loop;
end
$test$;
rollback;

-- Reapplying the reviewed migration must not reset existing choices or create duplicates.
\ir ../docs/sql/owner_workspace_auto_assignment.sql
do $test$
begin
 if exists(select 1 from workspace_cases c left join public.bite_property_ui_preferences p on p.property_id=c.property_id
  where (c.expected='inactive' and p.property_id is not null)
     or (c.expected='legacy' and p.owner_workspace is distinct from 'legacy')
     or (c.expected in ('missing','professional') and p.owner_workspace is distinct from 'professional')) then
  raise exception 'Replay changed assignment';
 end if;
end
$test$;

-- As a real authenticated DB role, the protected field cannot be written nor read cross-tenant.
begin;
select set_config('request.jwt.claim.sub',(select actor_id::text from workspace_cases where expected='missing' limit 1),true);
select set_config('fixture.other_property',(select property_id::text from workspace_cases where expected='legacy' limit 1),true);
set local role authenticated;
do $test$
begin
 if exists(select 1 from public.bite_property_ui_preferences where property_id=current_setting('fixture.other_property')::uuid) then raise exception 'Cross-tenant preference exposed'; end if;
 begin
  update public.bite_property_ui_preferences set owner_workspace='legacy';
  raise exception 'Unauthorized workspace update succeeded';
 exception when insufficient_privilege then null;end;
end
$test$;
rollback;
select 'owner workspace: backfill, all three real onboarding modes, stable override, idempotency and tenant ACL passed' result;
