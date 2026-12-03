-- STAGING CANDIDATE. Not a deployed migration.
-- Apply only after verified backup/restore and coordinated Edge/provider rollout.
-- One unresolved external payment attempt per authenticated customer; drafts remain allowed.
-- Keep provider evidence on the canonical intent. No new billing or ledger.
begin;
alter table public.bite_live_checkout_intents
 add column if not exists provider_reconciliation_state text,
 add column if not exists provider_reconciled_at timestamptz,
 add column if not exists provider_reconciled_attempt_at timestamptz,
 add column if not exists provider_reconciled_reference text,
 add column if not exists provider_reconciled_order_state text,
 add column if not exists provider_reconciled_payment_states text[];

-- Do not backfill unpaid from historical expiry, age, 404, or client claims.
create or replace function public.bite_claim_live_checkout_v1(
 p_customer uuid,p_intent uuid,p_expected_attempt timestamptz,p_expected_reference text
) returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare i public.bite_live_checkout_intents%rowtype;
 other_id uuid; claimed timestamptz;
begin
 if p_customer is null or p_intent is null then
  raise exception 'Scoped payment claim required' using errcode='22023';
 end if;
 -- Serialize the existing customer checkout namespace, not all restaurants.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bite-checkout-user:'||p_customer::text,0));
 select * into i from public.bite_live_checkout_intents where id=p_intent and customer_id=p_customer for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 if i.status<>'awaiting_payment' or i.provider_attempted_at is distinct from p_expected_attempt
    or i.provider_order_id is distinct from p_expected_reference then
  return jsonb_build_object('status','payment_check_required');
 end if;
 select x.id into other_id from public.bite_live_checkout_intents x
 where x.customer_id=p_customer and x.id<>p_intent and (
  x.status='payment_verified'
  or (x.status='activated' and x.activated_order_id is null)
  or ((x.provider_attempted_at is not null or x.provider_order_id is not null)
      and not (x.status='activated' and x.activated_order_id is not null)
      and not (x.status='expired' and x.provider_reconciliation_state is not distinct from 'unpaid'
           and x.provider_reconciled_at is not null
           and x.provider_reconciled_attempt_at is not distinct from x.provider_attempted_at
           and x.provider_reconciled_reference is not distinct from x.provider_order_id))
 ) order by x.created_at,x.id limit 1;
 if found then return jsonb_build_object('status','previous_payment_unresolved','intent_id',other_id);end if;
 -- A checkout prepared before a different payment was activated may be a retry
 -- with a new client key. Require review/new intent, not silent second charge.
 select x.id into other_id from public.bite_live_checkout_intents x
 where x.customer_id=p_customer and x.id<>p_intent
   and x.status='activated' and x.activated_order_id is not null
   and x.updated_at>=i.created_at
 order by x.updated_at desc,x.id limit 1;
 if found then return jsonb_build_object('status','previous_order_review','intent_id',other_id);end if;
 claimed:=greatest(clock_timestamp(),coalesce(i.provider_attempted_at+'1 microsecond'::interval,'-infinity'::timestamptz));
 update public.bite_live_checkout_intents set provider_attempted_at=claimed,updated_at=clock_timestamp(),
  provider_reconciliation_state=null,provider_reconciled_at=null,provider_reconciled_attempt_at=null,
  provider_reconciled_reference=null,provider_reconciled_order_state=null,provider_reconciled_payment_states=null
 where id=p_intent and customer_id=p_customer;
 return jsonb_build_object('status','claimed','claimed_at',claimed);
end $fn$;

-- Only an authenticated server which fetched the provider order AND the entire
-- payments list may call this function. These are normalized observations,
-- never browser-provided evidence. PAID/unknown/404 cannot release this guard.
create or replace function public.bite_record_live_checkout_unpaid_v1(
 p_customer uuid,p_intent uuid,p_expected_attempt timestamptz,p_expected_reference text,
 p_provider_reference text,p_amount numeric,p_currency text,p_order_state text,p_payment_states text[]
) returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare i public.bite_live_checkout_intents%rowtype; canonical text;
begin
 if p_customer is null or p_intent is null then raise exception 'Scoped reconciliation required' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bite-checkout-user:'||p_customer::text,0));
 select * into i from public.bite_live_checkout_intents where id=p_intent and customer_id=p_customer for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 canonical:='bite_live_'||replace(i.id::text,'-','');
 if i.status='activated' and i.activated_order_id is not null then
  return jsonb_build_object('status','activated','order_id',i.activated_order_id);
 end if;
 if i.status not in('awaiting_payment','expired')
    or (i.provider_attempted_at is null and i.provider_order_id is null)
    or i.provider_attempted_at is distinct from p_expected_attempt
    or i.provider_order_id is distinct from p_expected_reference
    or (i.provider_order_id is not null and i.provider_order_id<>canonical)
    or p_provider_reference is distinct from canonical
    or p_amount is distinct from i.amount or p_currency is distinct from 'INR' or i.currency<>'INR'
    or p_order_state is null or p_order_state not in('EXPIRED','TERMINATED')
    or p_payment_states is null or array_position(p_payment_states,null) is not null
    or not (p_payment_states <@ array['FAILED','USER_DROPPED','NOT_ATTEMPTED']::text[]) then
  return jsonb_build_object('status','payment_check_required');
 end if;
 if i.provider_reconciliation_state='paid_conflict' then
  return jsonb_build_object('status','payment_check_required');
 end if;
 update public.bite_live_checkout_intents set status='expired',provider_order_id=canonical,
  provider_reconciliation_state='unpaid',provider_reconciled_at=clock_timestamp(),
  provider_reconciled_attempt_at=i.provider_attempted_at,provider_reconciled_reference=canonical,
  provider_reconciled_order_state=p_order_state,provider_reconciled_payment_states=p_payment_states,
  updated_at=clock_timestamp()
 where id=i.id and customer_id=p_customer;
 return jsonb_build_object('status','expired','verified_unpaid',true);
end $fn$;

-- A late authenticated PAID observation against an expired intent invalidates
-- unpaid evidence without inventing an order or refund. Support must reconcile.
create or replace function public.bite_record_live_checkout_paid_conflict_v1(
 p_customer uuid,p_intent uuid,p_provider_reference text,p_amount numeric,p_currency text
) returns boolean language plpgsql security invoker set search_path='' as $fn$
declare i public.bite_live_checkout_intents%rowtype;
begin
 if p_customer is null or p_intent is null then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bite-checkout-user:'||p_customer::text,0));
 select * into i from public.bite_live_checkout_intents where id=p_intent and customer_id=p_customer for update;
 if not found or i.status<>'expired' or (i.provider_attempted_at is null and i.provider_order_id is null)
    or p_provider_reference is distinct from ('bite_live_'||replace(i.id::text,'-',''))
    or (i.provider_order_id is not null and i.provider_order_id<>p_provider_reference)
    or p_amount is distinct from i.amount or p_currency is distinct from 'INR' or i.currency<>'INR' then return false;end if;
 update public.bite_live_checkout_intents set provider_reconciliation_state='paid_conflict',
  provider_reconciled_at=clock_timestamp(),provider_reconciled_attempt_at=i.provider_attempted_at,
  provider_reconciled_reference=p_provider_reference,provider_reconciled_order_state='PAID',
  provider_reconciled_payment_states=null,updated_at=clock_timestamp()
 where id=i.id and customer_id=p_customer;
 return true;
end $fn$;
revoke all on function public.bite_claim_live_checkout_v1(uuid,uuid,timestamptz,text) from public,anon,authenticated;
revoke all on function public.bite_record_live_checkout_unpaid_v1(uuid,uuid,timestamptz,text,text,numeric,text,text,text[]) from public,anon,authenticated;
revoke all on function public.bite_record_live_checkout_paid_conflict_v1(uuid,uuid,text,numeric,text) from public,anon,authenticated;
grant execute on function public.bite_claim_live_checkout_v1(uuid,uuid,timestamptz,text) to service_role;
grant execute on function public.bite_record_live_checkout_unpaid_v1(uuid,uuid,timestamptz,text,text,numeric,text,text,text[]) to service_role;
grant execute on function public.bite_record_live_checkout_paid_conflict_v1(uuid,uuid,text,numeric,text) to service_role;
commit;
