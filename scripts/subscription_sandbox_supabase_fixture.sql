-- Run only on a disposable Supabase stack. Auth and API roles are real local services.
\set ON_ERROR_STOP on
begin;
create schema if not exists private;
grant usage on schema private to authenticated;
create table public.bite_properties(id uuid primary key, phone text);
create table public.bite_property_members(
 property_id uuid references public.bite_properties,
 user_id uuid references auth.users,
 role text not null,
 active boolean not null default true,
 primary key(property_id,user_id)
);
create table public.platform_admins(user_id uuid primary key references auth.users);
create table public.bite_property_outlets(
 property_id uuid references public.bite_properties, restaurant_id uuid unique not null
);
create table public.bite_rooms(
 id uuid primary key default gen_random_uuid(), property_id uuid references public.bite_properties,
 active boolean not null default true
);
create table public.orders(
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null,
 channel text, is_demo boolean, order_code text
);
alter table public.bite_properties enable row level security;
alter table public.bite_property_members enable row level security;
alter table public.platform_admins enable row level security;
grant select,insert,update on public.bite_property_members to service_role;
insert into public.bite_properties values
 ('f7130000-0000-4000-8000-000000000001'),('f7130000-0000-4000-8000-000000000002');
create function private.bite_property_role(p_property uuid) returns text
language sql stable security definer set search_path='' as $$
 select role from public.bite_property_members where property_id=p_property and user_id=auth.uid() and active;
$$;
\ir ../supabase/migrations/20261128154000_paid_subscription_offers.sql
\ir ../supabase/migrations/20261129110119_owner_subscription_catalog.sql
\ir ../supabase/migrations/20261128160000_subscription_sandbox_attempts.sql
\ir ../supabase/migrations/20261128162500_subscription_sandbox_receipts.sql
\ir ../supabase/migrations/20261128170000_subscription_sandbox_lifecycle.sql
insert into private.bite_subscription_sandbox_pilots(property_id,enabled_until)
 values ('f7130000-0000-4000-8000-000000000001',statement_timestamp()+interval '1 hour');
notify pgrst, 'reload schema';
commit;
