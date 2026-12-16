-- Production pilot gate, default closed. Existing pending attempts can still be recovered.
create table private.bite_paid_subscription_pilot_properties(
 property_id uuid primary key references public.bite_properties(id),
 enabled boolean not null default false
);
alter table private.bite_paid_subscription_pilot_properties enable row level security;
revoke all on private.bite_paid_subscription_pilot_properties from public,anon,authenticated,service_role;
create function private.bite_paid_subscription_pilot_allowed(p_property uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from private.bite_paid_subscription_pilot_properties where property_id=p_property and enabled);
$$;
revoke all on function private.bite_paid_subscription_pilot_allowed(uuid) from public,anon,authenticated,service_role;
create or replace function public.bite_prepare_paid_subscription(
 p_property uuid,p_actor uuid,p_request uuid,p_catalog_version integer,p_offer_code text
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 attempt private.bite_paid_subscription_attempts%rowtype;
 offer private.bite_subscription_offers%rowtype;
 request_at timestamptz:=statement_timestamp();
begin
 perform 1 from public.bite_properties where id=p_property for update;
 if not found or not private.bite_paid_subscription_owner(p_property,p_actor) then
  raise exception 'Active property Owner required' using errcode='42501';
 end if;
 if p_request is null or p_catalog_version is null or p_offer_code is null then
  raise exception 'Checkout request and offer required' using errcode='22023';
 end if;

 select * into attempt from private.bite_paid_subscription_attempts
 where property_id=p_property and request_id=p_request;
 if found then
  if (attempt.owner_id,attempt.catalog_version,attempt.offer_code)
     is distinct from (p_actor,p_catalog_version,p_offer_code) then
   raise exception 'Checkout request does not match the saved offer' using errcode='22023';
  end if;
 else
  if not private.bite_paid_subscription_pilot_allowed(p_property) then
   raise exception 'Paid subscription purchase is not available for this property yet' using errcode='22023';
  end if;
  -- A local timeout is not proof that a provider order can no longer be paid.
  if exists(select 1 from private.bite_paid_subscription_attempts where property_id=p_property and status='pending') then
   raise exception 'Verify the existing checkout before opening another one' using errcode='22023';
  end if;
  select * into offer from private.bite_subscription_offers o
  where o.catalog_version=p_catalog_version and o.offer_code=p_offer_code and o.sale_enabled
    and o.catalog_version=(select max(v.catalog_version) from private.bite_subscription_offers v)
  for share;
  if not found then raise exception 'Paid offer unavailable' using errcode='22023'; end if;

  if offer.extra_pos_bills is not null and not exists(
   select 1 from private.bite_paid_subscription_terms t
   join private.bite_paid_subscription_attempts a on a.id=t.receipt_id
   where t.property_id=p_property and t.starts_at<=request_at and t.ends_at>request_at
     and a.offer_snapshot->>'tier'='starter'
  ) then raise exception 'Recharge requires an active Starter subscription' using errcode='22023'; end if;

  if offer.room_limit is not null and (select count(*) from public.bite_rooms r
    where r.property_id=p_property and r.active)>offer.room_limit then
   raise exception 'Current active rooms exceed this plan limit' using errcode='22023';
  end if;

  if offer.billing_months is not null and exists(
   select 1 from private.bite_paid_subscription_terms
   where property_id=p_property and starts_at>request_at
  ) then raise exception 'A plan change is already scheduled' using errcode='22023'; end if;

  insert into private.bite_paid_subscription_attempts(
   property_id,owner_id,request_id,catalog_version,offer_code,offer_snapshot,amount_paise,currency,created_at,expires_at
  ) values(p_property,p_actor,p_request,offer.catalog_version,offer.offer_code,to_jsonb(offer)-'sale_enabled',
   offer.amount_paise,offer.currency,date_trunc('second',request_at),
   date_trunc('second',request_at)+interval '20 minutes') returning * into attempt;
 end if;
 return jsonb_build_object('attempt_id',attempt.id,'amount_paise',attempt.amount_paise,
  'currency',attempt.currency,'status',attempt.status,'offer',attempt.offer_snapshot,'expires_at',attempt.expires_at);
end;
$$;
revoke all on function public.bite_prepare_paid_subscription(uuid,uuid,uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.bite_prepare_paid_subscription(uuid,uuid,uuid,integer,text) to service_role;


-- Staged read-only Owner subscription status, separate from sandbox/trial usage.
create or replace function public.bite_paid_subscription_status(p_property uuid,p_actor uuid)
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
   from private.bite_subscription_offers where private.bite_paid_subscription_pilot_allowed(p_property) and sale_enabled and catalog_version=(select max(catalog_version) from private.bite_subscription_offers)),'[]'::jsonb));
end;
$$;
revoke all on function public.bite_paid_subscription_status(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.bite_paid_subscription_status(uuid,uuid) to service_role;
