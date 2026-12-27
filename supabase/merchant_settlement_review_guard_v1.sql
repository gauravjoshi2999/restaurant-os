-- Additive checks for Own Platform reconciliation and weekly drafts.
-- Apply atomically after weekly_settlement_drafts and refund observation.
-- No fee posting, decision, provider call, settlement creation or data backfill.
set local lock_timeout = '2s';
set local statement_timeout = '15s';

create function private.bite_merchant_refund_review_v1(p_order uuid)
returns boolean language sql volatile security definer set search_path = ''
as $$
  select exists (select from private.bite_refund_no_reissue_v1 h where h.order_id=p_order)
      or exists (select from public.bite_refund_jobs j where j.order_id=p_order
          and (j.status is distinct from 'rejected'
            or j.attempts is distinct from 0
            or j.provider_status is distinct from 'NOT_INITIATED'
            or j.provider_checked_at is null))
      or exists (select from public.bite_owner_refund_requests r where r.order_id=p_order
          and r.status is distinct from 'rejected')
      or exists (select from public.restaurant_order_refunds r where r.order_id=p_order);
$$;
revoke all on function private.bite_merchant_refund_review_v1(uuid)
  from public,anon,authenticated,service_role;

-- Both fee entry points target this column, even on a replay with an equal fee.
-- Provider observation only updates payment_status and refund_amount_actual.
create function private.bite_guard_merchant_fee_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.channel is distinct from 'Own Platform' and new.channel is distinct from 'Own Platform' then
    return new;
  end if;
  if old.payment_status is distinct from 'paid' or old.refund_amount_actual is distinct from 0
    or old.settlement_status is null or old.settlement_status not in ('not_ready','unsettled')
    or old.is_demo is distinct from false or old.currency is distinct from 'INR'
    or (to_jsonb(old)-'provider_fee_actual') is distinct from (to_jsonb(new)-'provider_fee_actual')
    or new.provider_fee_actual is null or new.provider_fee_actual < 0
    or new.provider_fee_actual::text in ('NaN','Infinity','-Infinity')
    or (old.provider_fee_actual is not null and new.provider_fee_actual is distinct from old.provider_fee_actual)
    or exists (select from public.restaurant_settlement_items s where s.order_financial_id=old.id)
    or not exists (select from public.orders o where o.id=old.order_id
      and o.restaurant_id=old.restaurant_id and o.status='Completed'
      and o.channel='Own Platform' and not o.is_demo and o.amount=old.customer_payable_amount)
    or private.bite_merchant_refund_review_v1(old.order_id) then
    raise exception 'Fee entry requires an unchanged, completed and paid order clear of refund and settlement holds'
      using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function private.bite_guard_merchant_fee_v1() from public,anon,authenticated,service_role;

-- Re-evaluate server state when attaching an order. A stale or disputed line
-- aborts the whole weekly draft, including its header, instead of omitting it.
create function private.bite_guard_merchant_line_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare f public.order_financials%rowtype;
begin
  if tg_op='UPDATE' then
    if new is distinct from old then
      raise exception 'Settlement lines are immutable' using errcode='23514';
    end if;
    return new;
  end if;
  select * into f from public.order_financials where id=new.order_financial_id for update;
  if not found or f.channel is distinct from 'Own Platform' or f.is_demo is distinct from false
    or f.payment_status is distinct from 'paid' or f.refund_amount_actual is distinct from 0
    or f.currency is distinct from 'INR' or f.provider_fee_actual is null
    or f.provider_fee_actual::text in ('NaN','Infinity','-Infinity')
    or f.settlement_status is null or f.settlement_status not in ('not_ready','unsettled')
    or new.provider_fee_actual is distinct from f.provider_fee_actual
    or new.refund_amount is distinct from f.refund_amount_actual
    or new.commission_amount is distinct from f.commission_amount
    or new.order_amount is distinct from round(f.food_subtotal-f.restaurant_discount,2)
    or not exists (select from public.restaurant_settlements s join public.orders o
        on o.restaurant_id=s.restaurant_id and o.id=f.order_id
      where s.id=new.settlement_id and s.restaurant_id=f.restaurant_id and s.status='draft'
        and s.currency=f.currency and not o.is_demo and o.channel=f.channel
        and o.status='Completed' and o.amount=f.customer_payable_amount
        and (o.order_date at time zone 'Asia/Kolkata')::date between s.period_start and s.period_end)
    or private.bite_merchant_refund_review_v1(f.order_id) then
    raise exception 'Review order, refund and fee evidence before including this settlement line'
      using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function private.bite_guard_merchant_line_v1() from public,anon,authenticated,service_role;

-- A refund can open after a draft was prepared. Preserve the refund path and
-- re-check the linked records before the draft can advance.
create function private.bite_guard_merchant_release_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare line record; lines integer:=0;
  gross numeric:=0; fees numeric:=0; commission numeric:=0;
begin
  if new.status not in ('pending','processing','paid') then return new; end if;
  if tg_op='INSERT' then
    raise exception 'Prepare a settlement draft first' using errcode='23514';
  end if;
  for line in
    select f.order_id,f.restaurant_id,f.payment_status,f.refund_amount_actual,f.settlement_status,
           f.provider_fee_actual,s.provider_fee_actual as line_fee,o.status as order_status,
           s.order_amount,s.commission_amount,s.refund_amount,f.commission_amount as source_commission,
           round(f.food_subtotal-f.restaurant_discount,2) as source_amount
    from public.restaurant_settlement_items s
    join public.order_financials f on f.id=s.order_financial_id
    join public.orders o on o.id=f.order_id and o.restaurant_id=f.restaurant_id
    where s.settlement_id=old.id order by f.id for update of f
  loop
    lines:=lines+1;
    gross:=gross+line.order_amount;
    fees:=fees+line.line_fee;
    commission:=commission+line.commission_amount;
    if line.restaurant_id is distinct from new.restaurant_id or line.order_status is distinct from 'Completed'
      or line.payment_status is distinct from 'paid' or line.refund_amount_actual is distinct from 0
      or line.settlement_status is distinct from 'included' or line.provider_fee_actual is null
      or line.provider_fee_actual is distinct from line.line_fee
      or line.refund_amount is distinct from 0 or line.order_amount is distinct from line.source_amount
      or line.commission_amount is distinct from line.source_commission
      or private.bite_merchant_refund_review_v1(line.order_id) then
      raise exception 'Settlement needs renewed financial review' using errcode='23514';
    end if;
  end loop;
  if lines=0 or lines<>(select count(*) from public.restaurant_settlement_items where settlement_id=old.id) then
    raise exception 'Settlement lines incomplete' using errcode='23514';
  end if;
  if new.currency is distinct from 'INR' or new.gross_order_value is distinct from gross
    or new.commission_total is distinct from commission or new.provider_fees_actual is distinct from fees
    or new.refunds_actual is distinct from 0
    or new.net_payable is distinct from round(gross-commission-fees+new.other_adjustments,2) then
    raise exception 'Settlement totals no longer match the reviewed lines' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function private.bite_guard_merchant_release_v1() from public,anon,authenticated,service_role;

create trigger bite_guard_merchant_fee_v1 before update of provider_fee_actual
  on public.order_financials for each row execute function private.bite_guard_merchant_fee_v1();
create trigger bite_guard_merchant_line_v1 before insert or update
  on public.restaurant_settlement_items for each row execute function private.bite_guard_merchant_line_v1();
create trigger bite_guard_merchant_release_v1 before insert or update of status
  on public.restaurant_settlements for each row execute function private.bite_guard_merchant_release_v1();
