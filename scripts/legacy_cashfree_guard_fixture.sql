\set ON_ERROR_STOP on
do $$ begin if current_database()<>'bite_legacy_guard_ci' then raise exception 'Synthetic CI database only';end if;end $$;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin;end if;
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin;end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin;end if;
end $$;
create table public.orders(id uuid primary key,customer_id uuid,restaurant_id uuid not null,amount numeric(12,2) not null,status text not null,channel text not null,is_demo boolean not null);
create table public.order_financials(id uuid primary key,order_id uuid unique not null,restaurant_id uuid not null,channel text not null,customer_payable_amount numeric(14,2) not null,currency text not null,payment_status text not null,refund_amount_actual numeric(14,2) not null,settlement_status text not null,is_demo boolean not null);
create table public.bite_live_checkout_intents(id uuid primary key,activated_order_id uuid unique);
grant select,update on public.orders,public.order_financials to service_role;
grant select on public.bite_live_checkout_intents to service_role;
-- Model the order-cancellation observation without executing a refund or creating a financial job.
create table public.cancel_observations(order_id uuid primary key,paid_seen boolean not null);
create function public.observe_fixture_cancel() returns trigger language plpgsql set search_path='' as $fn$
begin
 if new.status='Cancelled' and old.status<>'Cancelled' then
  insert into public.cancel_observations values(new.id,(select payment_status='paid' from public.order_financials where order_id=new.id));
 end if;return new;
end $fn$;
create trigger fixture_cancel after update of status on public.orders for each row execute function public.observe_fixture_cancel();
insert into public.orders
select ('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 '20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',123.45,
 case when i=3 then 'Cancelled' else 'Received' end,case when i=6 then 'POS' else 'Own Platform' end,i=5
from generate_series(1,11) i;
insert into public.order_financials
select ('40000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 '30000000-0000-4000-8000-000000000001','Own Platform',123.45,'INR',
 case when i=4 then 'refunded' when i=7 then 'failed' else 'pending' end,case when i=4 then 123.45 else 0 end,
 case when i=8 then 'settled' else 'not_ready' end,false
from generate_series(1,11) i;
insert into public.bite_live_checkout_intents values ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000009');
