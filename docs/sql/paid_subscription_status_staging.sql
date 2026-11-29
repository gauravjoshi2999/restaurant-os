-- Staged read-only Owner subscription status, separate from sandbox/trial usage.
create function public.bite_paid_subscription_status(p_property uuid,p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 t record;
 active_term jsonb;
 next_term jsonb;
 latest_end timestamptz;
 pending jsonb;
 pending_owner uuid;
 now_at timestamptz:=statement_timestamp();
begin
 if not private.bite_paid_subscription_owner(p_property,p_actor) then
  raise exception 'Active property Owner required' using errcode='42501';
 end if;
 select t0.receipt_id,t0.starts_at,t0.ends_at,a.offer_snapshot into t
 from private.bite_paid_subscription_terms t0
 join private.bite_paid_subscription_attempts a on a.id=t0.receipt_id
 where t0.property_id=p_property and t0.starts_at<=now_at and t0.ends_at>now_at
 order by t0.starts_at desc limit 1;
 if found then
  active_term:=jsonb_build_object('term_id',t.receipt_id,'starts_at',t.starts_at,'ends_at',t.ends_at,
   'offer',t.offer_snapshot,'issued_pos_bills',(select count(*) from private.bite_paid_subscription_bill_usage where term_id=t.receipt_id),
   'included_pos_bills_used',(select count(*) from private.bite_paid_subscription_bill_usage where term_id=t.receipt_id and bucket='included'));
 end if;
 select jsonb_build_object('starts_at',t0.starts_at,'ends_at',t0.ends_at,'offer',a.offer_snapshot)
 into next_term from private.bite_paid_subscription_terms t0
 join private.bite_paid_subscription_attempts a on a.id=t0.receipt_id
 where t0.property_id=p_property and t0.starts_at>now_at order by t0.starts_at limit 1;
 select max(ends_at) into latest_end from private.bite_paid_subscription_terms where property_id=p_property;
 select owner_id,case when owner_id=p_actor then jsonb_build_object(
  'attempt_id',id,'request_id',request_id,'catalog_version',catalog_version,
  'offer_code',offer_code,'amount_paise',amount_paise,'currency',currency,'expires_at',expires_at) end
 into pending_owner,pending from private.bite_paid_subscription_attempts where property_id=p_property and status='pending';
 return jsonb_build_object(
  'status',case when active_term is not null then 'active' when latest_end is not null and latest_end<=now_at then 'expired' else 'not_subscribed' end,
  'active_term',active_term,'next_term',next_term,'recharge_balance',private.bite_paid_recharge_balance(p_property),
  'active_rooms',(select count(*) from public.bite_rooms where property_id=p_property and active),
  'pending_checkout',pending,'pending_other_owner',coalesce(pending_owner<>p_actor,false),
  'available_offer_codes',coalesce((select jsonb_agg(offer_code order by offer_code)
   from private.bite_subscription_offers where sale_enabled and catalog_version=(select max(catalog_version) from private.bite_subscription_offers)),'[]'::jsonb));
end;
$$;
revoke all on function public.bite_paid_subscription_status(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.bite_paid_subscription_status(uuid,uuid) to service_role;
