-- Only on existing disposable cashbook CI database (vendor fixture already loaded).
do $$begin if current_database()<>'bite_cashbook_ci' then raise exception 'CI fixture only';end if;end$$;
alter table public.bite_live_checkout_intents add column customer_id uuid, add column provider_attempted_at timestamptz,
 add column created_at timestamptz not null default now(), add column updated_at timestamptz not null default now();
update public.bite_live_checkout_intents set customer_id=id where customer_id is null;
alter table public.bite_live_checkout_intents alter column customer_id set not null;
grant update on public.bite_live_checkout_intents to service_role;
