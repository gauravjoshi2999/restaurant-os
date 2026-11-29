-- The paid ledger is independent of trial usage and the provider sandbox.
-- Only a server that has verified the provider evidence may record a payment.
create table private.bite_paid_subscription_attempts (
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.bite_properties(id),
 owner_id uuid not null references auth.users(id),
 request_id uuid not null,
 catalog_version integer not null,
 offer_code text not null,
 offer_snapshot jsonb not null,
 amount_paise integer not null check (amount_paise>0),
 currency text not null check (currency='INR'),
 created_at timestamptz not null,
 expires_at timestamptz not null check (expires_at>created_at),
 status text not null default 'pending' check (status in ('pending','paid','closed')),
 unique(property_id,request_id),
 foreign key(catalog_version,offer_code) references private.bite_subscription_offers(catalog_version,offer_code)
);
create unique index bite_paid_subscription_open_attempt
 on private.bite_paid_subscription_attempts(property_id) where status='pending';

create table private.bite_paid_subscription_receipts (
 attempt_id uuid primary key references private.bite_paid_subscription_attempts(id),
 provider_payment_id text not null unique check (provider_payment_id ~ '^[0-9]{1,32}$'),
 verified_at timestamptz not null default statement_timestamp()
);

create table private.bite_paid_subscription_terms (
 receipt_id uuid primary key references private.bite_paid_subscription_receipts(attempt_id),
 property_id uuid not null references public.bite_properties(id),
 starts_at timestamptz not null,
 ends_at timestamptz not null check (ends_at>starts_at)
);
create index bite_paid_subscription_property_terms
 on private.bite_paid_subscription_terms (property_id,ends_at desc);

alter table private.bite_paid_subscription_attempts enable row level security;
alter table private.bite_paid_subscription_receipts enable row level security;
alter table private.bite_paid_subscription_terms enable row level security;
revoke all on private.bite_paid_subscription_attempts,private.bite_paid_subscription_receipts,
 private.bite_paid_subscription_terms from public,anon,authenticated,service_role;

create function private.bite_paid_subscription_owner(p_property uuid,p_actor uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from public.bite_property_members
  where property_id=p_property and user_id=p_actor and role='owner' and active)
  and not exists(select 1 from public.platform_admins where user_id=p_actor);
$$;
revoke all on function private.bite_paid_subscription_owner(uuid,uuid) from public,anon,authenticated,service_role;

create function public.bite_prepare_paid_subscription(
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

create function public.bite_record_paid_subscription(
 p_property uuid,p_actor uuid,p_attempt uuid,p_payment_id text,p_amount_paise integer,p_currency text
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 attempt private.bite_paid_subscription_attempts%rowtype;
 receipt private.bite_paid_subscription_receipts%rowtype;
 term private.bite_paid_subscription_terms%rowtype;
 months integer;
begin
 perform 1 from public.bite_properties where id=p_property for update;
 if not found or not private.bite_paid_subscription_owner(p_property,p_actor) then
  raise exception 'Active property Owner required' using errcode='42501';
 end if;
 select * into attempt from private.bite_paid_subscription_attempts where id=p_attempt and property_id=p_property;
 if not found or attempt.owner_id<>p_actor then raise exception 'Checkout not found' using errcode='42501'; end if;
 if p_payment_id is null or p_payment_id !~ '^[0-9]{1,32}$'
   or p_amount_paise is distinct from attempt.amount_paise or p_currency is distinct from attempt.currency then
  raise exception 'Payment evidence does not match the saved checkout' using errcode='22023';
 end if;

 select * into receipt from private.bite_paid_subscription_receipts where attempt_id=p_attempt;
 if found then
  if receipt.provider_payment_id<>p_payment_id then raise exception 'Checkout already has a different payment' using errcode='22023'; end if;
 else
  if attempt.status<>'pending' then raise exception 'Checkout is closed' using errcode='22023'; end if;
  insert into private.bite_paid_subscription_receipts(attempt_id,provider_payment_id)
   values(p_attempt,p_payment_id) on conflict(provider_payment_id) do nothing returning * into receipt;
  if not found then raise exception 'Provider payment is already recorded' using errcode='22023'; end if;
  months:=(attempt.offer_snapshot->>'billing_months')::integer;
  if months is not null then
   select greatest(receipt.verified_at,max(ends_at)) into term.starts_at
   from private.bite_paid_subscription_terms where property_id=p_property;
   insert into private.bite_paid_subscription_terms(receipt_id,property_id,starts_at,ends_at)
   values(p_attempt,p_property,term.starts_at,
    ((term.starts_at at time zone 'Asia/Kolkata')+make_interval(months=>months)) at time zone 'Asia/Kolkata');
  end if;
  update private.bite_paid_subscription_attempts set status='paid' where id=p_attempt;
 end if;
 -- The offer's credit grant is stored once, in the receipt linked to this attempt.
 return jsonb_build_object('attempt_id',p_attempt,'verified_at',receipt.verified_at,'offer',attempt.offer_snapshot);
end;
$$;
revoke all on function public.bite_record_paid_subscription(uuid,uuid,uuid,text,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.bite_record_paid_subscription(uuid,uuid,uuid,text,integer,text) to service_role;

-- Call only after the provider confirms that the order cannot accept payment and
-- its payment list has no unresolved or successful payment. Time alone is insufficient.
create function public.bite_close_unpaid_subscription(p_property uuid,p_actor uuid,p_attempt uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare
 attempt private.bite_paid_subscription_attempts%rowtype;
begin
 perform 1 from public.bite_properties where id=p_property for update;
 if not found or not private.bite_paid_subscription_owner(p_property,p_actor) then
  raise exception 'Active property Owner required' using errcode='42501';
 end if;
 select * into attempt from private.bite_paid_subscription_attempts where id=p_attempt and property_id=p_property;
 if not found or attempt.owner_id<>p_actor then raise exception 'Checkout not found' using errcode='42501'; end if;
 if attempt.status='paid' then return false; end if;
 update private.bite_paid_subscription_attempts set status='closed' where id=p_attempt and status='pending';
 return true;
end;
$$;
revoke all on function public.bite_close_unpaid_subscription(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.bite_close_unpaid_subscription(uuid,uuid,uuid) to service_role;

create table private.bite_paid_subscription_bill_usage (
 order_id uuid primary key,
 property_id uuid not null references public.bite_properties(id),
 term_id uuid not null references private.bite_paid_subscription_terms(receipt_id),
 bucket text not null check(bucket in ('included','recharge','unlimited'))
);
create index bite_paid_subscription_usage_term
 on private.bite_paid_subscription_bill_usage(term_id,bucket);
create index bite_paid_subscription_usage_recharge
 on private.bite_paid_subscription_bill_usage(property_id) where bucket='recharge';
alter table private.bite_paid_subscription_bill_usage enable row level security;
revoke all on private.bite_paid_subscription_bill_usage from public,anon,authenticated,service_role;

create function private.bite_paid_active_offer(p_property uuid,p_at timestamptz)
returns table (term_id uuid,offer jsonb)
language sql stable set search_path='' as $$
 select t.receipt_id,a.offer_snapshot from private.bite_paid_subscription_terms t
 join private.bite_paid_subscription_attempts a on a.id=t.receipt_id
 where t.property_id=p_property and t.starts_at<=p_at and t.ends_at>p_at
 order by t.starts_at desc limit 1;
$$;
revoke all on function private.bite_paid_active_offer(uuid,timestamptz) from public,anon,authenticated,service_role;

create function private.bite_paid_recharge_balance(p_property uuid) returns bigint
language sql stable set search_path='' as $$
 select coalesce((
  select sum((a.offer_snapshot->>'extra_pos_bills')::integer)
  from private.bite_paid_subscription_receipts r
  join private.bite_paid_subscription_attempts a on a.id=r.attempt_id
  where a.property_id=p_property
 ),0)-(select count(*) from private.bite_paid_subscription_bill_usage u
   where u.property_id=p_property and u.bucket='recharge');
$$;
revoke all on function private.bite_paid_recharge_balance(uuid) from public,anon,authenticated,service_role;

create function private.bite_meter_paid_pos_bill() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 property uuid;
 current_term record;
 allocation text;
 allowance integer;
begin
 if coalesce(new.is_demo,false) or coalesce(new.channel,'') not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then
  return new;
 end if;
 select o.property_id into property from public.bite_property_outlets o
 where o.restaurant_id=new.restaurant_id;
 if not found then return new; end if;

 if new.order_code like 'POS-ROOM-%'
    and current_setting('bite.staff_room_charge_scope',true)=property::text then
  return new;
 end if;

 -- Trial and legacy operations have their own existing paths.
 if not exists(select 1 from private.bite_paid_subscription_terms t where t.property_id=property) then return new; end if;
 perform 1 from public.bite_properties where id=property for update;
 select * into current_term from private.bite_paid_active_offer(property,statement_timestamp());
 if not found or exists(select 1 from private.bite_paid_subscription_bill_usage where order_id=new.id) then
  return new;
 end if;
 allowance:=(current_term.offer->>'pos_bill_limit')::integer;
 if allowance is null then allocation:='unlimited';
 elsif (select count(*) from private.bite_paid_subscription_bill_usage u
        where u.term_id=current_term.term_id and u.bucket='included')<allowance then
  allocation:='included';
 elsif private.bite_paid_recharge_balance(property)>0 then allocation:='recharge';
 else
  raise exception 'POS bill limit reached. Recharge to issue another counter bill.' using errcode='P0001';
 end if;
 insert into private.bite_paid_subscription_bill_usage(order_id,property_id,term_id,bucket)
 values(new.id,property,current_term.term_id,allocation);
 return new;
end;
$$;
revoke all on function private.bite_meter_paid_pos_bill() from public,anon,authenticated,service_role;
create trigger bite_meter_paid_pos_bill after insert on public.orders
 for each row execute function private.bite_meter_paid_pos_bill();

create function private.bite_limit_paid_active_rooms() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 allowance integer;
begin
 if not new.active then return new; end if;
 if tg_op='UPDATE' and old.active and old.property_id=new.property_id then return new; end if;
 if not exists(select 1 from private.bite_paid_subscription_terms t where t.property_id=new.property_id) then
  return new;
 end if;
 perform 1 from public.bite_properties where id=new.property_id for update;
 select (p.offer->>'room_limit')::integer into allowance
 from private.bite_paid_active_offer(new.property_id,statement_timestamp()) p;
 if allowance is not null and (select count(*) from public.bite_rooms r
        where r.property_id=new.property_id and r.active)>=allowance then
  raise exception 'Active room limit reached for this plan.' using errcode='P0001';
 end if;
 return new;
end;
$$;
revoke all on function private.bite_limit_paid_active_rooms() from public,anon,authenticated,service_role;
create trigger bite_limit_paid_active_rooms before insert or update of active,property_id on public.bite_rooms
 for each row execute function private.bite_limit_paid_active_rooms();
