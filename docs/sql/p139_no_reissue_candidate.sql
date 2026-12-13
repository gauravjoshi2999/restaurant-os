-- P139 review only. Never run as a general migration. No API, provider call or job update.
-- Prerequisites: reviewed recovery, operator approval and private, independent evidence.
-- In a trusted migration session create pg_temp.p139_reviewed_hold with exactly one row:
-- job_id uuid, order_id uuid, merchant_sha256 text, amount_paise bigint.
-- Use bound parameters and the fingerprint convention in p139_merchant_refund_readback.sql.
-- No private values in Git, CI or logs. Missing input or a changed scope aborts installation.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '15s';

-- Serialize installation with all decision paths, including old clients.
lock table public.bite_refund_jobs in share row exclusive mode;
create table private.bite_refund_no_reissue_v1 (
  job_id uuid primary key references public.bite_refund_jobs(id) on delete restrict,
  order_id uuid not null unique references public.orders(id) on delete restrict,
  held_at timestamptz not null default clock_timestamp()
);
alter table private.bite_refund_no_reissue_v1 enable row level security;
revoke all on private.bite_refund_no_reissue_v1 from public, anon, authenticated, service_role;

do $bind$
declare
  target record;
  evidence record;
begin
  select job_id,order_id,merchant_sha256,amount_paise into strict evidence
    from pg_temp.p139_reviewed_hold;
  select j.id,j.order_id into strict target
    from public.bite_refund_jobs j
    join public.orders o on o.id=j.order_id
    join public.order_financials f on f.order_id=o.id
    join public.bite_live_checkout_intents i on i.activated_order_id=o.id
   where j.id=evidence.job_id and o.id=evidence.order_id
     and evidence.merchant_sha256 ~ '^[a-f0-9]{64}$'
     and encode(sha256(convert_to('bite-p139-merchant-20261212/'||i.provider_order_id,'UTF8')),'hex')=evidence.merchant_sha256
     and i.provider_order_id='bite_live_'||replace(i.id::text,'-','')
     and i.status='activated' and i.currency='INR' and i.amount*100=evidence.amount_paise
     and i.customer_id=o.customer_id and i.restaurant_id=o.restaurant_id
     and j.customer_id=o.customer_id and j.restaurant_id=o.restaurant_id
     and j.amount=i.amount and j.amount>0 and o.amount=j.amount
     and o.channel='Own Platform' and not o.is_demo and o.status in ('Cancelled','Rejected')
     and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel
     and f.currency='INR' and f.customer_payable_amount=j.amount and f.payment_status='paid'
     and f.settlement_status='not_ready' and f.refund_amount_actual=0
     and not exists(select 1 from public.restaurant_settlement_items si where si.order_financial_id=f.id)
     and j.provider_refund_id ~ '^bite_rf_[0-9a-f]{32}$'
     and j.provider_checked_at is not null and j.provider_status='NOT_INITIATED'
     and j.status='pending_approval' and j.attempts=0
     and j.approved_at is null and j.approved_by is null
     and j.auto_authorized_at is null and j.auto_rule is null
     and (select count(*) from public.bite_live_checkout_intents x where x.activated_order_id=o.id)=1
   for update of j,o,i,f;
  insert into private.bite_refund_no_reissue_v1(job_id,order_id) values(target.id,target.order_id);
end
$bind$;

create function private.bite_guard_refund_reissue_v1() returns trigger
language plpgsql security definer set search_path='' as $guard$
begin
  if not exists(select 1 from private.bite_refund_no_reissue_v1 h
                 where h.job_id=old.id or h.order_id=old.order_id) then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if tg_op='DELETE' then
    raise exception 'Refund is on a no-reissue hold' using errcode='23514';
  end if;
  -- Maintain the original identity and deny manual decisions, automatic permission and retries.
  if (new.id,new.order_id,new.customer_id,new.restaurant_id,new.amount,new.provider_refund_id)
     is distinct from (old.id,old.order_id,old.customer_id,old.restaurant_id,old.amount,old.provider_refund_id)
     or new.approved_at is not null or new.approved_by is not null
     or new.auto_authorized_at is not null or new.auto_rule is not null
     or new.attempts is distinct from 0 then
    raise exception 'Refund is on a no-reissue hold' using errcode='23514';
  end if;
  -- The existing service-only observation path posts the ledger before updating the job.
  -- Preserve later provider facts without converting the hold itself into a decision.
  if old.status='pending_approval' and new.status='pending_approval' then return new; end if;
  if new.status='succeeded' and new.provider_status='SUCCESS' and exists (
    select 1 from public.order_financials f where f.order_id=old.order_id
      and f.restaurant_id=old.restaurant_id and f.currency='INR' and f.payment_status='refunded'
      and f.customer_payable_amount=old.amount and f.refund_amount_actual=old.amount
  ) then return new; end if;
  raise exception 'Refund is on a no-reissue hold' using errcode='23514';
end
$guard$;
revoke all on function private.bite_guard_refund_reissue_v1() from public,anon,authenticated,service_role;
create trigger bite_guard_refund_reissue_v1 before update or delete on public.bite_refund_jobs
for each row execute function private.bite_guard_refund_reissue_v1();
commit;
