-- Candidate: one-time 168-hour grace following enrolled trial expiry.
-- Run only after reviewed source, isolated evidence, recovery and release approval.
-- This changes new issuance only. No changes to trial dates, payment, refund,
-- tenant memberships, RLS, old folios, stored receipts, or historical data.
begin;
create function private.bite_new_business_entitlement(p_property uuid,p_at timestamptz)
returns text language sql stable security invoker set search_path='' as $policy$
 select case
  when exists(select from private.bite_paid_subscription_terms t
    join private.bite_paid_subscription_attempts a on a.id=t.receipt_id and a.property_id=t.property_id
    join private.bite_paid_subscription_receipts r on r.attempt_id=a.id
    where t.property_id=p_property and a.status='paid' and r.verified_at<=p_at
      and t.starts_at<=p_at and t.ends_at>p_at) then 'paid'
  when exists(select from private.bite_paid_subscription_terms t where t.property_id=p_property) then 'locked'
  when exists(select from private.bite_property_trials t where t.property_id=p_property
    and t.starts_at<=p_at and p_at<t.ends_at) then 'trial'
  when exists(select from private.bite_property_trials t where t.property_id=p_property
    and t.starts_at<=p_at and t.ends_at<=p_at and p_at<t.ends_at+interval '168 hours') then 'grace'
  when exists(select from private.bite_property_trials t where t.property_id=p_property) then 'locked'
  else 'legacy'
 end
$policy$;
revoke all on function private.bite_new_business_entitlement(uuid,timestamptz) from public,anon,authenticated,service_role;

-- Preserve completed/history imports, reservation arrival, existing room moves,
-- extensions, folio corrections and checkout. Only a NEW active stay (or
-- reactivation/reassignment of a non-active stay) needs new-operation entitlement.
create function private.bite_guard_new_entitled_stay() returns trigger
language plpgsql security definer set search_path='' as $guard$
begin
 if new.status not in ('reserved','in_house') then return new;end if;
 if tg_op='UPDATE' then
  if old.property_id=new.property_id and old.status in ('reserved','in_house') then return new;end if;
 end if;
 perform 1 from public.bite_properties where id=new.property_id for update;
 if private.bite_new_business_entitlement(new.property_id,statement_timestamp())='locked' then
  raise exception 'Trial and grace period ended. Active plan required for new bookings. Existing reservations and checkout remain available.' using errcode='42501';
 end if;
 return new;
end $guard$;
revoke all on function private.bite_guard_new_entitled_stay() from public,anon,authenticated,service_role;
create trigger bite_new_entitled_stay after insert or update of status,property_id on public.bite_stays
 for each row execute function private.bite_guard_new_entitled_stay();

-- AFTER INSERT avoids blocking a no-op duplicate insert (ON CONFLICT DO NOTHING).
-- A denied insert rolls back within the complete canonical POS transaction.
-- Only existing stay-authorized room charges keep their established exception.
-- Do not alter marketplace availability or payment/recharge services.
create function private.bite_guard_new_entitled_pos() returns trigger
language plpgsql security definer set search_path='' as $guard$
declare pid uuid;
begin
 if coalesce(new.is_demo,false) or coalesce(new.channel,'') not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then return new;end if;
 if tg_op='UPDATE' then
  if old.restaurant_id=new.restaurant_id and not coalesce(old.is_demo,false)
     and old.channel in ('POS - Counter','POS - Takeaway','POS - Dine-in') then return new;end if;
 end if;
 select o.property_id into pid from public.bite_property_outlets o where o.restaurant_id=new.restaurant_id;
 if not found then return new;end if;
 perform 1 from public.bite_properties where id=pid for update;
 if coalesce(new.order_code,'') like 'POS-ROOM-%'
    and coalesce(current_setting('bite.staff_room_charge_scope',true),'')=pid::text
    and private.bite_can(pid,'charge_to_room') then return new;end if;
 if private.bite_new_business_entitlement(pid,statement_timestamp())='locked' then
  raise exception 'Trial and grace period ended. Active plan required for new POS bills. Existing bills remain available.' using errcode='42501';
 end if;
 return new;
end $guard$;
revoke all on function private.bite_guard_new_entitled_pos() from public,anon,authenticated,service_role;
create trigger bite_new_entitled_pos after insert or update of restaurant_id,channel,is_demo on public.orders
 for each row execute function private.bite_guard_new_entitled_pos();

-- Preserve the exact registration/outlet/actor checks. Only change the final
-- entitlement decision and allow the existing scoped room-charge path to finish
-- an occupied stay after expiry, never a public/pending-sale bypass.
create or replace function private.bite_registration_order_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare pid uuid; room_charge boolean; trial_ok boolean;
begin
 -- Guard the source as well as the destination. Moving a pending POS bill
 -- to an approved or unrelated outlet must not evade private-bill isolation.
 if tg_op='UPDATE' then
  if (new.restaurant_id is distinct from old.restaurant_id or new.channel is distinct from old.channel)
   and (exists(select 1 from private.bite_owner_registrations s where s.restaurant_id=old.restaurant_id)
     or exists(select 1 from public.bite_outlet_applications a where a.restaurant_id=old.restaurant_id))
   and not exists(
    select 1 from public.bite_property_outlets o join public.restaurants r on r.id=o.restaurant_id
    where o.restaurant_id=old.restaurant_id and r.status='Active' and r.onboarding_status='approved'
     and (exists(select 1 from private.bite_owner_registrations s where s.restaurant_id=o.restaurant_id and s.property_id=o.property_id)
       or exists(select 1 from public.bite_outlet_applications a where a.restaurant_id=o.restaurant_id and a.property_id=o.property_id))
   ) then
   raise exception 'Private POS bill outlet or channel cannot be changed' using errcode='42501';
  end if;
 end if;
 if not exists(select 1 from private.bite_owner_registrations s where s.restaurant_id=new.restaurant_id)
    and not exists(select 1 from public.bite_outlet_applications a where a.restaurant_id=new.restaurant_id) then
  return new;
 end if;
 select o.property_id into pid from public.bite_property_outlets o
  where o.restaurant_id=new.restaurant_id
    and (exists(select 1 from private.bite_owner_registrations s where s.restaurant_id=o.restaurant_id and s.property_id=o.property_id)
      or exists(select 1 from public.bite_outlet_applications a where a.restaurant_id=o.restaurant_id and a.property_id=o.property_id));
 if pid is not null and exists(select 1 from public.restaurants r where r.id=new.restaurant_id
    and r.status='Active' and r.onboarding_status='approved') then return new; end if;
 if tg_op='UPDATE' then
  if new.restaurant_id is not distinct from old.restaurant_id and new.channel is not distinct from old.channel then return new;end if;
  raise exception 'Private POS bill outlet or channel cannot be changed' using errcode='42501';
 end if;
 if pid is null or auth.uid() is null or public.is_platform_admin()
    or not private.bite_pending_internal_eligible(pid,new.restaurant_id)
    or not public.has_restaurant_role(new.restaurant_id,array['owner','manager','staff'])
    or coalesce(new.is_demo,false) or coalesce(new.channel,'') not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then
  raise exception 'Private internal POS: authorized outlet required; public approval remains required' using errcode='42501';
 end if;
 perform 1 from public.bite_properties where id=pid for update;
 if not private.bite_pending_internal_eligible(pid,new.restaurant_id) then
  raise exception 'Private outlet eligibility changed' using errcode='42501';
 end if;
 room_charge:=coalesce(new.order_code,'') like 'POS-ROOM-%'
   and coalesce(current_setting('bite.staff_room_charge_scope',true),'')=pid::text
   and private.bite_can(pid,'charge_to_room');
 if not private.bite_can(pid,'restaurant_pos') and not room_charge then
  raise exception 'Private POS requires delegated permission' using errcode='42501';
 end if;
 -- No new trial/term and no allowance changes. Paid quota/recharge is enforced
 -- by the existing paid meter in the same transaction. Trial limit is checked
 -- under the same property lock as issuance.
 if private.bite_new_business_entitlement(pid,statement_timestamp())='paid' then return new;end if;
 if room_charge and (exists(select from private.bite_property_trials t where t.property_id=pid and t.starts_at<=statement_timestamp())
   or exists(select from private.bite_paid_subscription_terms t where t.property_id=pid and t.starts_at<=statement_timestamp())) then return new;end if;
 select exists(select 1 from private.bite_property_trials t
  where t.property_id=pid and private.bite_new_business_entitlement(pid,statement_timestamp()) in ('trial','grace')
   and (room_charge or (select count(*) from private.bite_trial_pos_bills u where u.property_id=pid)<t.pos_bill_limit)) into trial_ok;
 if not trial_ok then raise exception 'An active trial with available POS allowance or active subscription is required' using errcode='42501';end if;
 return new;
end $$;

-- Existing metering continues during grace; paid-term metering remains separate.
create or replace function private.bite_meter_trial_pos_bill() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 trial_property uuid;
 issued_at timestamptz:=statement_timestamp();
begin
 if new.channel is null or new.channel not in ('POS - Counter','POS - Takeaway','POS - Dine-in')
    or coalesce(new.is_demo,false) then return new; end if;

 select trial.property_id into trial_property
 from public.bite_property_outlets outlet
 join private.bite_property_trials trial on trial.property_id=outlet.property_id
 where outlet.restaurant_id=new.restaurant_id
   and private.bite_new_business_entitlement(outlet.property_id,issued_at) in ('trial','grace');
 if not found then return new; end if;

 -- Guest room food can use the POS writer. Use the authorized property scope
 -- as well as its generated order code. A plain counter bill counts as POS.
 if new.order_code like 'POS-ROOM-%'
    and current_setting('bite.staff_room_charge_scope',true)=trial_property::text then
  return new;
 end if;

 insert into private.bite_trial_pos_bills(order_id,property_id,issued_at)
 values(new.id,trial_property,issued_at)
 on conflict (order_id) do nothing;
 return new;
end;
$$;

-- Keep existing status values for older clients; add authoritative grace fields.
create or replace function public.bite_property_trial_usage(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 trial private.bite_property_trials%rowtype;
 pos_bills integer;
 active_rooms integer;
begin
 if private.bite_property_role(p_property) is distinct from 'owner' then
  raise exception 'Only the property Owner can view subscription usage' using errcode='42501';
 end if;
 select * into trial from private.bite_property_trials where property_id=p_property;
 if not found then return jsonb_build_object('status','not_enrolled'); end if;

 select count(*) into pos_bills from private.bite_trial_pos_bills where property_id=p_property;
 select count(*) into active_rooms from public.bite_rooms where property_id=p_property and active;
 return jsonb_build_object(
  'status',case when statement_timestamp()>=trial.ends_at then 'expired' else 'trial' end,
  'starts_at',trial.starts_at,'ends_at',trial.ends_at,
  'grace_ends_at',trial.ends_at+interval '168 hours',
  'grace_active',private.bite_new_business_entitlement(p_property,statement_timestamp())='grace',
  'entitlement_status',private.bite_new_business_entitlement(p_property,statement_timestamp()),
  'new_operations_allowed',private.bite_new_business_entitlement(p_property,statement_timestamp()) in ('trial','grace','paid'),
  'pos_bills_used',pos_bills,'pos_bill_limit',trial.pos_bill_limit,
  'pos_bills_remaining',greatest(0,trial.pos_bill_limit-pos_bills),
  'active_rooms',active_rooms,'room_limit',trial.room_limit,
  'rooms_remaining',greatest(0,trial.room_limit-active_rooms)
 );
end;
$$;

-- Do not change owner verification, capabilities, roles or verified paid term.
create or replace function private.bite_pc_eligible(p_id uuid) returns boolean
language sql stable security invoker set search_path='' as $eligibility$
 select exists(
  select 1 from public.bite_properties p
  join public.bite_businesses b on b.id=p.business_id
  join public.bite_property_members m on m.property_id=p.id and m.user_id=b.owner_id and m.role='owner' and m.active
  join auth.users u on u.id=b.owner_id
  where p.id=p_id and p.business_type in ('hotel','hybrid')
   and array['hotel_rooms','guest_register','reservations']::text[] <@ p.capabilities
   and u.email is not null and u.email_confirmed_at is not null and u.deleted_at is null
   and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=statement_timestamp())
   and not exists(select from public.platform_admins x where x.user_id=b.owner_id)
   and not exists(select from public.bite_property_members x where x.property_id=p.id
     and x.role='owner' and x.active and x.user_id<>b.owner_id)
   and (
    exists(select from private.bite_paid_subscription_terms t
     join private.bite_paid_subscription_attempts a on a.id=t.receipt_id and a.property_id=t.property_id
     join private.bite_paid_subscription_receipts r on r.attempt_id=a.id
     where t.property_id=p.id and a.status='paid' and r.verified_at<=statement_timestamp()
      and t.starts_at<=statement_timestamp() and t.ends_at>statement_timestamp())
    or (not exists(select from private.bite_paid_subscription_terms t where t.property_id=p.id)
     and exists(select from private.bite_property_trials t where t.property_id=p.id
      and t.starts_at<=statement_timestamp() and t.ends_at+interval '168 hours'>statement_timestamp()))
   )
 )
$eligibility$;
commit;
