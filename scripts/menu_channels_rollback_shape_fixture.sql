-- Shape-only fixture for a disposable database. Business behavior is covered by the
-- separate real Auth/REST, quote, POS and paid-snapshot tests.
\set ON_ERROR_STOP on
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql as $$ select null::uuid $$;

\set menu_rehearsal_baseline true
\ir menu_channels_supabase_fixture.sql
create schema if not exists private;

\i :legacy_quote_file

create function public.bite_prepare_live_checkout(p_restaurant_id uuid,text,uuid,text,jsonb) returns integer
language sql as $$ select count(*)::integer from public.menu_items where true and restaurant_id=p_restaurant_id and is_available; $$;
create function public.create_bite_sandbox_order_draft(p_restaurant_id uuid,text,uuid,text,jsonb) returns integer
language sql as $$ select count(*)::integer from public.menu_items where true and restaurant_id=p_restaurant_id and is_available; $$;
create function public.bite_reorder_items(uuid) returns integer
language sql as $$ select count(*)::integer from (select mi.id,mi.price,mi.is_available from public.menu_items mi) q $$;
create function public.bite_storefront(text) returns integer language sql as $$
 select (select count(*) from public.menu_items m where m.restaurant_id=r.id and m.is_available)+
 (select count(*) from public.menu_items m where m.restaurant_id=r.id and m.is_available)+
 (select count(*) from public.menu_items m where m.restaurant_id=r.id and m.is_available)
 from (select null::uuid id) r
$$;
create function public.bite_super_admin_review_v1(uuid,text,text,timestamptz) returns boolean
language sql as $$ select exists(select from public.menu_items WHERE restaurant_id=r.id AND is_available)
 from (select null::uuid id) r $$;
create function public.guard_restaurant_publication() returns boolean
language sql as $$ select exists(select from public.menu_items mi where mi.restaurant_id is not null and mi.is_available = true) $$;
create function public.place_customer_order(uuid,text,uuid,text,jsonb) returns uuid language plpgsql as $$
begin
 perform mi.id from public.menu_items mi where mi.restaurant_id=$1 and mi.is_available;
 perform mi.id from public.menu_items mi where mi.restaurant_id=$1 and mi.is_available;
 return null;
end $$;

create table public.bite_property_outlets(property_id uuid,restaurant_id uuid);
create table public.order_items(order_id uuid,item_name text,quantity numeric,unit_price numeric,menu_item_id uuid);
create function private.create_order_with_items_and_table(p_restaurant_id uuid,text,text,text,text,jsonb,uuid)
returns uuid language plpgsql as $$
declare v_order_id uuid; v_item jsonb;
begin
 insert into public.order_items(order_id,item_name,quantity,unit_price)
  values(v_order_id,btrim(v_item->>'name'),(v_item->>'quantity')::numeric,(v_item->>'unit_price')::numeric);
 return v_order_id;
end $$;

insert into public.menu_items(id,restaurant_id,name,price,is_available)
values('a0000000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','Legacy synthetic',125,true);

create table public.menu_rollback_baseline as
select p.oid,pg_get_functiondef(p.oid) body,p.proacl
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('public','private') and p.prokind='f';

create function public.assert_menu_rehearsal_rolled_back() returns void language plpgsql as $$
begin
 if exists(select from information_schema.columns where table_schema='public'
     and table_name='menu_items' and column_name in('available_online','available_pos','available_room','available_qr'))
  or exists(select from pg_policy where polname like 'bite_menu%')
  or to_regprocedure('public.bite_claim_channel_payment_attempt(uuid,uuid)') is not null
  or to_regprocedure('public.bite_quote_menu_options_v2_for_channel(uuid,jsonb,boolean)') is not null
  or to_regprocedure('private.bite_pos_catalog_item(uuid,uuid)') is not null
  or exists(select from public.menu_rollback_baseline b left join pg_proc p on p.oid=b.oid
     where b.body is distinct from pg_get_functiondef(p.oid) or p.proacl is distinct from b.proacl)
  or (select price from public.menu_items where name='Legacy synthetic') is distinct from 125::numeric then
  raise exception 'Master Menu rehearsal left residual schema, function changes or altered item data';
 end if;
end $$;
