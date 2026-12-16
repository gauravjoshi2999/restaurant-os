-- Review-only additive candidate. No data changes on installation.
-- The trusted Edge handlers fetch independent provider evidence before this RPC.
-- The order lock serializes cancellation; the ledger lock prevents payment state regression.
begin;
create or replace function public.bite_record_legacy_cashfree_verified_v1(
 p_order_id uuid,p_customer_id uuid,p_financial_id uuid,p_provider_reference text,
 p_provider_amount numeric,p_currency text
) returns text language plpgsql security invoker set search_path='' as $fn$
declare o public.orders%rowtype; f public.order_financials%rowtype;
begin
 if current_user <> 'service_role' then raise exception 'Service role only' using errcode='42501';end if;
 if p_order_id is null or p_customer_id is null or p_financial_id is null
    or p_provider_reference is distinct from ('bite_'||replace(p_order_id::text,'-',''))
    or p_currency is distinct from 'INR' or p_provider_amount is null
    or p_provider_amount::text in ('NaN','Infinity','-Infinity')
    or p_provider_amount<=0 or p_provider_amount<>round(p_provider_amount,2) then return 'mismatch';end if;
 select * into o from public.orders where id=p_order_id for update;
 if not found or o.customer_id is distinct from p_customer_id or o.is_demo is not false
    or o.channel is distinct from 'Own Platform' then return 'not_found';end if;
 select * into f from public.order_financials where order_id=o.id for update;
 if not found or f.id is distinct from p_financial_id or f.restaurant_id is distinct from o.restaurant_id
    or f.is_demo is not false or f.channel is distinct from 'Own Platform'
    or f.currency is distinct from 'INR' or f.customer_payable_amount is distinct from p_provider_amount
    or o.amount is distinct from p_provider_amount then return 'mismatch';end if;
 -- A legacy order reference must never finalize or override a live-checkout order.
 if exists(select 1 from public.bite_live_checkout_intents i where i.activated_order_id=o.id)
    or o.status is null or o.status not in ('Received','Accepted','Preparing','Ready','Handed Over','Completed')
    or f.refund_amount_actual is distinct from 0::numeric then return 'review_required';end if;
 if f.payment_status='paid' then return 'already_paid';end if;
 -- Failed or refunded history must be reconciled, not converted back to paid.
 if f.payment_status is null or f.payment_status not in ('unpaid','pending')
    or f.settlement_status is null or f.settlement_status not in ('not_ready','unsettled') then return 'review_required';end if;
 update public.order_financials set payment_status='paid' where id=f.id;
 if not found then return 'review_required';end if;
 return 'paid';
end $fn$;
revoke all on function public.bite_record_legacy_cashfree_verified_v1(uuid,uuid,uuid,text,numeric,text) from public,anon,authenticated;
grant execute on function public.bite_record_legacy_cashfree_verified_v1(uuid,uuid,uuid,text,numeric,text) to service_role;
commit;
