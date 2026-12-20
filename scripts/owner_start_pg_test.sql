\set ON_ERROR_STOP on
-- Run only on a fresh disposable cluster, using psql -d bite_owner_start_qa.
begin;
do $$begin
 if current_database()<>'bite_owner_start_qa' or to_regnamespace('auth') is not null or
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
\ir owner_start_fixture.sql
set constraints all immediate;
rollback;
