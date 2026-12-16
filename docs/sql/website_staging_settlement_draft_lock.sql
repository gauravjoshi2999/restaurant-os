-- Existing isolated staging only, exact lock #21. Financial calls remain disabled.
-- Canonical base c66f54a652c496a8da1bc116e19245697a4450ba; exact delta 9d8713fcadf90dd644332605bca8365a69f636ed.
BEGIN;
DO $pre$ BEGIN
 IF to_regclass('public.restaurant_settlement_items') IS NOT NULL
 OR to_regprocedure('public.record_order_payment_reconciliation(uuid,numeric,numeric)') IS NOT NULL
 OR to_regprocedure('public.create_weekly_settlement_draft(uuid,date,date)') IS NOT NULL
 OR to_regprocedure('public.bite_hold_draft_on_refund()') IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.restaurant_settlements) OR EXISTS(SELECT 1 FROM public.bite_refund_jobs)
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR EXISTS(SELECT 1 FROM bite_partner_stage_private.website_secondary_identity)
 THEN RAISE EXCEPTION 'Unexpected settlement staging state'; END IF;
END $pre$;
create table if not exists public.restaurant_settlement_items (
  settlement_id uuid not null references public.restaurant_settlements(id) on delete restrict,
  order_financial_id uuid not null references public.order_financials(id) on delete restrict,
  order_amount numeric(14,2) not null check (order_amount >= 0),
  commission_amount numeric(14,2) not null check (commission_amount >= 0),
  refund_amount numeric(14,2) not null default 0 check (refund_amount >= 0),
  primary key (settlement_id, order_financial_id),
  unique (order_financial_id)
);

ALTER TABLE public.restaurant_settlement_items ENABLE ROW LEVEL SECURITY;
create policy "restaurant members and platform admins read settlement items"
on public.restaurant_settlement_items for select to authenticated
using (
  public.is_platform_admin()
  or exists (
    select 1 from public.restaurant_settlements rs
    where rs.id = restaurant_settlement_items.settlement_id
      and public.is_restaurant_member(rs.restaurant_id)
  )
);

alter table public.restaurant_settlement_items
  add column if not exists provider_fee_actual numeric(14,2) not null default 0
  check (provider_fee_actual >= 0);

create unique index if not exists restaurant_settlements_one_period_per_restaurant
  on public.restaurant_settlements (restaurant_id, period_start, period_end);

-- Admin records the actual provider-confirmed payment fee and refund figures.
-- This is a manual ledger entry, not a payment-provider integration.
create or replace function public.record_order_payment_reconciliation(
  p_order_id uuid,
  p_provider_fee_actual numeric,
  p_refund_amount_actual numeric default 0
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_payable numeric(14,2);
begin
  if auth.uid() is null or not public.is_platform_admin() then
    raise exception 'Only a signed-in RestaurantOS Super Admin can record payment reconciliation.';
  end if;

  if p_provider_fee_actual is null or p_provider_fee_actual < 0
     or coalesce(p_refund_amount_actual,0) < 0 then
    raise exception 'Enter non-negative actual gateway fee and refund amounts.';
  end if;

  select customer_payable_amount into v_customer_payable
  from public.order_financials
  where order_id = p_order_id
  for update;

  if not found then
    raise exception 'Create the order financial snapshot before recording payment reconciliation.';
  end if;

  if coalesce(p_refund_amount_actual,0) > v_customer_payable then
    raise exception 'Refund amount cannot exceed the recorded customer payable amount.';
  end if;

  update public.order_financials
  set payment_status = 'paid',
      provider_fee_actual = round(p_provider_fee_actual,2),
      refund_amount_actual = round(coalesce(p_refund_amount_actual,0),2)
  where order_id = p_order_id
    and settlement_status in ('not_ready','unsettled');

  if not found then
    raise exception 'Order was already included in a settlement or could not be updated.';
  end if;
end;
$$;

revoke execute on function public.record_order_payment_reconciliation(uuid,numeric,numeric)
  from public, anon;
grant execute on function public.record_order_payment_reconciliation(uuid,numeric,numeric)
  to authenticated;

create or replace function public.create_weekly_settlement_draft(
  p_restaurant_id uuid,
  p_period_start date,
  p_period_end date
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settlement_id uuid;
  v_gross numeric(14,2);
  v_commission numeric(14,2);
  v_gateway numeric(14,2);
  v_refunds numeric(14,2);
  v_net numeric(14,2);
  v_count integer;
  v_missing_fee integer;
  v_updated integer;
  v_items jsonb;
begin
  if auth.uid() is null or not public.is_platform_admin() then
    raise exception 'Only a signed-in RestaurantOS Super Admin can prepare settlement drafts.';
  end if;

  if p_restaurant_id is null or p_period_start is null or p_period_end is null then
    raise exception 'Restaurant and settlement dates are required.';
  end if;

  if p_period_end <> p_period_start + 6 then
    raise exception 'A weekly settlement period must contain exactly 7 calendar days (start date through end date).';
  end if;

  if p_period_end >= current_date then
    raise exception 'Only a fully completed past settlement week can be drafted.';
  end if;

  if exists (
    select 1 from public.restaurant_settlements rs
    where rs.restaurant_id = p_restaurant_id
      and rs.period_start = p_period_start
      and rs.period_end = p_period_end
  ) then
    raise exception 'A settlement draft already exists for this restaurant and week.';
  end if;

  -- Lock eligible orders and financial rows in stable order. Reconciliation
  -- updates the same financial rows, so it cannot change values mid-draft.
  -- Snapshot once: totals and items must never use independent live scans.
  select count(*),
    count(*) filter (where locked.provider_fee_actual is null),
    coalesce(sum(locked.order_amount),0),
    coalesce(sum(locked.commission_amount),0),
    coalesce(sum(locked.provider_fee_actual),0),
    coalesce(sum(locked.refund_amount),0),
    coalesce(jsonb_agg(to_jsonb(locked) order by locked.order_financial_id),'[]'::jsonb)
  into v_count, v_missing_fee, v_gross, v_commission, v_gateway, v_refunds, v_items
  from (
    select f.id as order_financial_id,
      round(f.food_subtotal - f.restaurant_discount,2) as order_amount,
      f.commission_amount, f.provider_fee_actual,
      f.refund_amount_actual as refund_amount
    from public.order_financials f
    join public.orders o on o.id = f.order_id
    where f.restaurant_id = p_restaurant_id
      and f.channel = 'Own Platform'
      and o.status = 'Completed'
      and f.payment_status = 'paid'
      and (o.order_date at time zone 'Asia/Kolkata')::date between p_period_start and p_period_end
      and f.settlement_status in ('not_ready','unsettled')
    order by f.id
    for no key update of f, o
  ) locked;

  if v_missing_fee > 0 then
    raise exception 'At least one eligible order is missing its actual payment gateway fee. Record the real fee before preparing settlement.';
  end if;

  if v_count = 0 then
    raise exception 'No eligible paid and completed Own Platform orders are available for this week.';
  end if;

  -- Hold the entire week, not just the disputed order: the unique weekly
  -- settlement key would otherwise strand that order outside the batch.
  -- An approved/retryable/in-flight refund is not an actual posted refund.
  if exists (
    select 1
    from jsonb_to_recordset(v_items) as item(order_financial_id uuid)
    join public.order_financials f on f.id = item.order_financial_id
    join public.bite_refund_jobs j on j.order_id = f.order_id
    where (
      (j.status = 'rejected' and
        coalesce(j.provider_status,'NOT_INITIATED') in ('NOT_INITIATED','REJECTED','CANCELLED','FAILED'))
      or (j.status = 'succeeded' and j.provider_status = 'SUCCESS'
          and f.refund_amount_actual = j.amount)
    ) is not true
  ) then
    raise exception 'A refund requires reconciliation before this settlement week can be drafted.';
  end if;

  v_net := round(v_gross - v_commission - v_gateway - v_refunds,2);

  if v_net < 0 then
    raise exception 'Calculated restaurant payable is negative. Review discounts, fees and refunds before settlement.';
  end if;

  insert into public.restaurant_settlements (
    restaurant_id, period_start, period_end,
    gross_order_value, commission_total, provider_fees_actual,
    refunds_actual, net_payable, status, created_by
  ) values (
    p_restaurant_id, p_period_start, p_period_end,
    v_gross, v_commission, v_gateway,
    v_refunds, v_net, 'draft', auth.uid()
  )
  returning id into v_settlement_id;

  insert into public.restaurant_settlement_items (
    settlement_id, order_financial_id, order_amount,
    commission_amount, provider_fee_actual, refund_amount
  )
  select v_settlement_id, item.order_financial_id, item.order_amount,
    item.commission_amount, item.provider_fee_actual, item.refund_amount
  from jsonb_to_recordset(v_items) as item(
    order_financial_id uuid, order_amount numeric, commission_amount numeric,
    provider_fee_actual numeric, refund_amount numeric
  );

  -- Defensive compare-and-set: unexpected same-transaction changes must abort
  -- the entire draft, not publish stale header/item amounts.
  update public.order_financials f
  set settlement_status = 'included'
  from public.restaurant_settlement_items si, public.orders o
  where si.settlement_id = v_settlement_id
    and si.order_financial_id = f.id
    and o.id = f.order_id
    and f.restaurant_id = p_restaurant_id
    and f.channel = 'Own Platform'
    and o.status = 'Completed'
    and (o.order_date at time zone 'Asia/Kolkata')::date between p_period_start and p_period_end
    and f.payment_status = 'paid'
    and f.settlement_status in ('not_ready','unsettled')
    and round(f.food_subtotal - f.restaurant_discount,2) = si.order_amount
    and f.commission_amount = si.commission_amount
    and f.provider_fee_actual = si.provider_fee_actual
    and f.refund_amount_actual = si.refund_amount;
  get diagnostics v_updated = row_count;
  if v_updated <> v_count then
    raise exception 'Settlement inputs changed while drafting. No settlement was created; retry after reconciliation.';
  end if;

  -- Hold the entire week, not just the disputed order: the unique weekly
  -- settlement key would otherwise strand that order outside the batch.
  -- An approved/retryable/in-flight refund is not an actual posted refund.
  if exists (
    select 1
    from jsonb_to_recordset(v_items) as item(order_financial_id uuid)
    join public.order_financials f on f.id = item.order_financial_id
    join public.bite_refund_jobs j on j.order_id = f.order_id
    where (
      (j.status = 'rejected' and
        coalesce(j.provider_status,'NOT_INITIATED') in ('NOT_INITIATED','REJECTED','CANCELLED','FAILED'))
      or (j.status = 'succeeded' and j.provider_status = 'SUCCESS'
          and f.refund_amount_actual = j.amount)
    ) is not true
  ) then
    raise exception 'A refund requires reconciliation before this settlement week can be drafted.';
  end if;

  return v_settlement_id;
end;
$$;

revoke execute on function public.create_weekly_settlement_draft(uuid,date,date)
  from public, anon;
grant execute on function public.create_weekly_settlement_draft(uuid,date,date)
  to authenticated;

-- A refund can be created or observed after a weekly draft has been made.
-- Lock the canonical financial row even if no settlement item exists yet.
-- This serializes with draft creation without locking the refund job in the
-- draft reader. Never discard an actual refund or rewrite an issued snapshot.
create or replace function public.bite_hold_draft_on_refund()
returns trigger
language plpgsql
security definer
set search_path = ''
as $refund_hold$
declare
  v_financial_id uuid;
  v_refund numeric;
begin
  select f.id, f.refund_amount_actual into v_financial_id, v_refund
  from public.order_financials f
  where f.order_id = new.order_id
  for no key update;
  if not found then return new; end if;

  update public.restaurant_settlements rs
  set status = 'on_hold'
  from public.restaurant_settlement_items si
  where si.settlement_id = rs.id
    and si.order_financial_id = v_financial_id
    and rs.status in ('draft','pending','failed')
    and (
      v_refund is distinct from si.refund_amount
      or ((
        (new.status = 'rejected' and
          coalesce(new.provider_status,'NOT_INITIATED') in ('NOT_INITIATED','REJECTED','CANCELLED','FAILED'))
        or (new.status = 'succeeded' and new.provider_status = 'SUCCESS'
          and v_refund = new.amount)
      ) is not true)
    );
  -- Processing and paid rows are historical/in-flight provider evidence:
  -- never claim that an external transfer was stopped or reversed.
  return new;
end;
$refund_hold$;
revoke all on function public.bite_hold_draft_on_refund() from public, anon, authenticated;
drop trigger if exists bite_hold_draft_on_refund on public.bite_refund_jobs;
create trigger bite_hold_draft_on_refund
after insert or update of status, provider_status, amount on public.bite_refund_jobs
for each row execute function public.bite_hold_draft_on_refund();

-- Do not grant even service_role execution. P139 remains ACTIVE.
REVOKE ALL ON public.restaurant_settlement_items FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_order_payment_reconciliation(uuid,numeric,numeric),public.create_weekly_settlement_draft(uuid,date,date),public.bite_hold_draft_on_refund() FROM PUBLIC,anon,authenticated,service_role;
DO $post$
DECLARE r text; f text;
BEGIN
 IF EXISTS(SELECT 1 FROM public.restaurant_settlements) OR EXISTS(SELECT 1 FROM public.restaurant_settlement_items)
 OR EXISTS(SELECT 1 FROM public.bite_refund_jobs)
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.restaurant_settlement_items'::regclass)
 OR (SELECT count(*) FROM pg_constraint WHERE conrelid='public.restaurant_settlement_items'::regclass AND contype='f' AND convalidated)<>2
 OR NOT EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.restaurant_settlements_one_period_per_restaurant') AND indisunique AND indisvalid)
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.bite_refund_jobs'::regclass AND tgname='bite_hold_draft_on_refund' AND tgenabled='O')
 THEN RAISE EXCEPTION 'Unexpected settlement postcondition'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_table_privilege(r,'public.restaurant_settlement_items','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  OR has_any_column_privilege(r,'public.restaurant_settlement_items','SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Settlement items must stay locked'; END IF;
  FOREACH f IN ARRAY ARRAY['public.record_order_payment_reconciliation(uuid,numeric,numeric)','public.create_weekly_settlement_draft(uuid,date,date)','public.bite_hold_draft_on_refund()'] LOOP
   IF has_function_privilege(r,f,'EXECUTE') THEN RAISE EXCEPTION 'Settlement function must stay locked'; END IF;
  END LOOP;
 END LOOP;
END $post$;
NOTIFY pgrst,'reload schema';
COMMIT;
