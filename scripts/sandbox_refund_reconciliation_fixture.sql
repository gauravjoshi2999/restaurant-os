-- Disposable existing cashbook CI database only.
do $$begin if current_database()<>'bite_cashbook_ci' then raise exception 'CI fixture only';end if;end$$;
create table public.bite_sandbox_order_drafts(
 id uuid primary key,customer_id uuid not null,restaurant_id uuid not null,created_at timestamptz not null default now(),
 payable_amount numeric(12,2) not null check(payable_amount>=1),delivery_type text not null,items jsonb not null default '[]',
 payment_status text not null constraint bite_sandbox_order_drafts_payment_status_check check(payment_status in ('unpaid','pending','sandbox_paid','failed')),
 fulfillment_status text not null);
alter table public.bite_sandbox_order_drafts enable row level security;
create policy sandbox_own_read on public.bite_sandbox_order_drafts for select to authenticated using(customer_id=auth.uid());
grant select on public.bite_sandbox_order_drafts to authenticated;
grant select,update on public.bite_sandbox_order_drafts to service_role;
create table if not exists public.menu_items(id uuid primary key,restaurant_id uuid not null,name text);
grant select on public.menu_items to authenticated;
insert into public.bite_sandbox_order_drafts(id,customer_id,restaurant_id,payable_amount,delivery_type,payment_status,fulfillment_status) values
('a1111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',119,'pickup','sandbox_paid','Received'),
('a2222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222',119,'pickup','sandbox_paid','Received');
