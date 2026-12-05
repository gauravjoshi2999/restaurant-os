-- Staged proposal; run isolated acceptance before applying or scheduling.
-- No provider calls, sale flag updates, or scheduler activation here.
create table private.bite_subscription_reconciliation_checks(
 attempt_id uuid primary key references private.bite_paid_subscription_attempts(id),
 checked_at timestamptz not null,
 outcome text not null check(outcome in ('waiting','review','verified','closed'))
);
alter table private.bite_subscription_reconciliation_checks enable row level security;
revoke all on private.bite_subscription_reconciliation_checks from public,anon,authenticated,service_role;

create function public.bite_pending_subscription_reconciliation()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from (
  select a.id attempt_id,a.property_id,a.owner_id,a.amount_paise,a.currency,a.status
  from private.bite_paid_subscription_attempts a
  left join private.bite_subscription_reconciliation_checks c on c.attempt_id=a.id
  where a.status='pending' and a.created_at < statement_timestamp()-interval '2 minutes'
    and (c.checked_at is null or c.checked_at < statement_timestamp()-interval '5 minutes')
  order by c.checked_at nulls first,a.created_at,a.id limit 5
 ) q;
$$;
revoke all on function public.bite_pending_subscription_reconciliation() from public,anon,authenticated,service_role;
grant execute on function public.bite_pending_subscription_reconciliation() to service_role;

create function public.bite_observe_subscription_reconciliation(p_attempt uuid,p_outcome text)
returns void language sql security definer set search_path='' as $$
 insert into private.bite_subscription_reconciliation_checks(attempt_id,checked_at,outcome)
 values(p_attempt,statement_timestamp(),p_outcome)
 on conflict(attempt_id) do update set checked_at=excluded.checked_at,outcome=excluded.outcome;
$$;
revoke all on function public.bite_observe_subscription_reconciliation(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.bite_observe_subscription_reconciliation(uuid,text) to service_role;

-- Separate scheduler signature key from the food-order refund worker.
-- Run only in production deployment after verifying Vault/pgcrypto availability.
do $$begin
 if not exists(select 1 from vault.secrets where name='bite_paid_subscription_dispatch_key') then
  perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),
   'bite_paid_subscription_dispatch_key','Server-only subscription reconciliation signer');
 end if;
end$$;
create function public.bite_verify_subscription_dispatch(p_timestamp bigint,p_signature text)
returns boolean language plpgsql security definer set search_path='' as $$
declare secret_value text;
begin
 if p_timestamp is null or p_signature is null or p_signature !~ '^[a-f0-9]{64}$'
  or abs(extract(epoch from clock_timestamp())-p_timestamp)>90 then return false;end if;
 select decrypted_secret into secret_value from vault.decrypted_secrets where name='bite_paid_subscription_dispatch_key';
 if secret_value is null or length(secret_value)<>64 then return false;end if;
 return encode(extensions.hmac(p_timestamp::text||':paid-subscription-reconcile',secret_value,'sha256'),'hex')=p_signature;
end;$$;
revoke all on function public.bite_verify_subscription_dispatch(bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.bite_verify_subscription_dispatch(bigint,text) to service_role;

-- The scheduler is intentionally NOT enabled by this migration.
create function private.bite_dispatch_subscription_reconciliation()
returns void language plpgsql security definer set search_path='' as $$
declare secret_value text; ts bigint; sig text;
begin
 if not exists(select 1 from private.bite_paid_subscription_attempts where status='pending') then return;end if;
 select decrypted_secret into secret_value from vault.decrypted_secrets where name='bite_paid_subscription_dispatch_key';
 if secret_value is null or length(secret_value)<>64 then return;end if;
 ts:=extract(epoch from clock_timestamp())::bigint;
 sig:=encode(extensions.hmac(ts::text||':paid-subscription-reconcile',secret_value,'sha256'),'hex');
 perform net.http_post(url:='https://wedbgpybbgsszcmffoha.supabase.co/functions/v1/bite-paid-subscription-reconcile',
  headers:=jsonb_build_object('Content-Type','application/json','x-bite-subscription-ts',ts::text,'x-bite-subscription-signature',sig),
  body:='{}'::jsonb,timeout_milliseconds:=120000);
end;$$;
revoke all on function private.bite_dispatch_subscription_reconciliation() from public,anon,authenticated,service_role;
