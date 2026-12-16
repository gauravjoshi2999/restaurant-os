-- Minimal contract fixture. This runs inside a network-disabled PostgreSQL container.
\set ON_ERROR_STOP 1
do $$ begin
 if current_database() <> 'bite_p141_ci' or inet_server_addr() is not null
    or current_setting('server_version_num')::int / 10000 <> 17
    or to_regclass('public.bite_live_checkout_intents') is not null then
  raise exception 'Requires empty disposable PG17 over local socket';
 end if;
end $$;
begin;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role p141_gateway login noinherit;
grant anon,authenticated,service_role to p141_gateway;
create table public.bite_live_checkout_intents(
 id uuid primary key, customer_id uuid not null,
 amount numeric(12,2) not null check (amount > 0),
 currency text not null check (currency = 'INR'),
 status text not null check(status in ('awaiting_payment','payment_verified','activated','expired','failed')),
 activated_order_id uuid, check((status='activated')=(activated_order_id is not null)),
 provider_attempted_at timestamptz, provider_order_id text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.bite_live_checkout_intents enable row level security;
grant usage on schema public to service_role,authenticated,anon;
grant select,update on public.bite_live_checkout_intents to service_role;
-- Inert identifiers only. No users, ledger, orders or external payment service.
insert into public.bite_live_checkout_intents(id,customer_id,amount,currency,status,provider_attempted_at)
select ('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 ('20000000-0000-4000-8000-'||lpad((case when i<=3 then 1 when i<=5 then 2 else 3 end)::text,12,'0'))::uuid,
 137.29, 'INR','awaiting_payment',
 case when i=6 then timestamptz '2099-01-01 00:00:00.123456+00' end
from generate_series(1,6) i;
commit;
\i /contract/guard.sql
do $$ begin
 if (select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
 ('bite_claim_live_checkout_v1','bite_record_live_checkout_unpaid_v1','bite_record_live_checkout_paid_conflict_v1')
 and not p.prosecdef and has_function_privilege('service_role',p.oid,'execute')
 and not has_function_privilege('anon',p.oid,'execute')
 and not has_function_privilege('authenticated',p.oid,'execute')) <> 3 then
  raise exception 'Unexpected SQL caller permissions';
 end if;
end $$;
select current_setting('server_version') as isolated_engine;
