-- P139 operator reconciliation, SELECT only. Use a trusted SQL connection.
-- Bind $1 to lowercase Hex(SHA256(UTF8('bite-p139-merchant-20261212/' ||
-- exact Cashfree order_id))) and $2 to the successful INR payment in paise.
-- Do not store actual references or input hashes in the public repository.
-- This query cannot verify a provider payment or allow a financial operation.
-- It checks the supplied evidence against the BITE ledger without returning IDs.
with evidence as (
  select $1::text as fingerprint, $2::bigint as paise
), matched as (
  select i.id, i.customer_id, i.restaurant_id, i.activated_order_id, i.amount,
         i.provider_order_id = 'bite_live_' || replace(i.id::text, '-', '') as canonical,
         i.status = 'activated' and i.currency = 'INR' and i.amount * 100 = e.paise as same_payment
  from public.bite_live_checkout_intents i
  cross join evidence e
  where e.fingerprint ~ '^[0-9a-f]{64}$' and e.paise > 0
    and encode(sha256(convert_to('bite-p139-merchant-20261212/' || i.provider_order_id, 'UTF8')), 'hex') = e.fingerprint
), linked as (
  select i.*,
         o.id is not null and not o.is_demo and o.channel = 'Own Platform'
           and o.customer_id = i.customer_id and o.restaurant_id = i.restaurant_id
           and o.amount = i.amount as same_order,
         o.status in ('Rejected', 'Cancelled') as reversed,
         f.id is not null and not f.is_demo and f.restaurant_id = i.restaurant_id
           and f.currency = 'INR' and f.customer_payable_amount = i.amount
           and f.payment_status = 'paid' as paid_ledger,
         f.provider_fee_actual is not null as actual_fee_recorded,
         f.refund_amount_actual as posted_refund,
         exists(select 1 from public.restaurant_settlement_items si where si.order_financial_id=f.id) as has_settlement_item,
         r.id is not null as has_job, r.restaurant_id=i.restaurant_id and r.customer_id=i.customer_id
           and r.amount=i.amount and nullif(btrim(r.provider_refund_id),'') is not null as same_full_refund,
         r.status as job_state, r.approved_at is not null and r.approved_by is not null as admin_decision,
         r.auto_authorized_at is not null as automatic_decision, r.attempts,
         r.provider_checked_at is not null and r.provider_status = 'NOT_INITIATED' as last_seen_uninitiated,
         (select count(*) from public.bite_refund_jobs other where other.provider_refund_id=r.provider_refund_id) as refund_reference_count,
         (select count(*) from public.bite_live_checkout_intents other where other.activated_order_id=i.activated_order_id) as intent_count
  from matched i
  left join public.orders o on o.id=i.activated_order_id
  left join public.order_financials f on f.order_id=o.id
  left join public.bite_refund_jobs r on r.order_id=o.id
), summary as (
  select (select count(*) from matched) as merchant_matches, count(*) as joined_rows,
         bool_and((canonical and same_payment and same_order and paid_ledger and intent_count=1) is true) as exact_ledger,
         bool_and(reversed is true) as cancelled_or_rejected,
         bool_and(has_job and same_full_refund is true and refund_reference_count=1) as one_full_refund,
         bool_and((job_state='pending_approval' and not admin_decision and not automatic_decision
                   and attempts=0 and last_seen_uninitiated and posted_refund=0) is true) as waiting,
         bool_or(has_settlement_item) as included_in_settlement,
         bool_and(actual_fee_recorded) as collection_fee_recorded
  from linked
)
select merchant_matches, joined_rows,
       case
         when merchant_matches<>1 then 'STOP_REFERENCE_COUNT'
         when joined_rows<>1 then 'STOP_AMBIGUOUS_LEDGER'
         when exact_ledger is not true then 'STOP_PAYMENT_SCOPE'
         when cancelled_or_rejected is not true then 'STOP_ORDER_STATE'
         when included_in_settlement is not false then 'STOP_RECONCILE_SETTLEMENT'
         when one_full_refund is not true then 'STOP_REFUND_SCOPE'
         when waiting is true then 'HOLD_PENDING_ADMIN_APPROVAL'
         else 'HOLD_RECONCILE_PROVIDER_AND_LEDGER'
       end as review,
       case when merchant_matches=1 and joined_rows=1 and exact_ledger then collection_fee_recorded end as collection_fee_recorded,
       case when merchant_matches=1 and joined_rows=1 and exact_ledger then included_in_settlement end as included_in_settlement,
       false as execution_authorized
from summary;
