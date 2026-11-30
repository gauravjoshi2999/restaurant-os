-- Owner reads verified payment receipts; no checkout, activation or provider mutation.
begin;
create function public.bite_owner_subscription_history(p_property uuid)
 returns jsonb language plpgsql stable security definer set search_path='' as $$
declare receipts jsonb; usage jsonb; receipt_count bigint; usage_count bigint;
begin
 if auth.uid() is null or not private.bite_paid_subscription_owner(p_property,auth.uid()) then
  raise exception 'Active property Owner required' using errcode='42501';end if;
 select count(*) into receipt_count from private.bite_paid_subscription_receipts r
  join private.bite_paid_subscription_attempts a on a.id=r.attempt_id where a.property_id=p_property;
 select coalesce(jsonb_agg(x order by verified_at desc),'[]'::jsonb) into receipts from (
  select a.id,a.offer_code,a.offer_snapshot,a.amount_paise,a.currency,r.verified_at,
   t.starts_at,t.ends_at,'verified'::text as status
  from private.bite_paid_subscription_receipts r
  join private.bite_paid_subscription_attempts a on a.id=r.attempt_id
  left join private.bite_paid_subscription_terms t on t.receipt_id=a.id
  where a.property_id=p_property order by r.verified_at desc limit 200
 ) x;
 select count(*) into usage_count from private.bite_paid_subscription_bill_usage where property_id=p_property;
 select coalesce(jsonb_agg(x),'[]'::jsonb) into usage from (
  select order_id,term_id,bucket from private.bite_paid_subscription_bill_usage
  where property_id=p_property order by order_id limit 200
 ) x;
 return jsonb_build_object('version',1,'receipts',receipts,'receipt_count',receipt_count,'usage',usage,'usage_count',usage_count);
end;
$$;
revoke all on function public.bite_owner_subscription_history(uuid) from public,anon;
grant execute on function public.bite_owner_subscription_history(uuid) to authenticated;
commit;
