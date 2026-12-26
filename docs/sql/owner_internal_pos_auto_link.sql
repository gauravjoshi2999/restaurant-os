-- Private internal POS attachment, independent of public listing approval.
-- Run only after exact-head and Main QA; no new subscription, payment or order.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';
do $guard$
begin
 if (select btrim(prosrc) from pg_proc where oid='private.bite_outlet_enabled(uuid,text)'::regprocedure) is distinct from btrim($old$
 select coalesce((select p_capability=any(p.capabilities) from public.bite_property_outlets o
  join public.bite_properties p on p.id=o.property_id where o.restaurant_id=p_restaurant),true)
$old$)
 or (select btrim(prosrc) from pg_proc where oid='private.bite_registration_order_guard()'::regprocedure) is distinct from btrim($old$
begin
 if exists (
   select 1 from private.bite_owner_registrations s
    where s.restaurant_id=new.restaurant_id
      and not exists (
         select 1 from public.bite_property_outlets o
         join public.restaurants r on r.id=o.restaurant_id
         where o.property_id=s.property_id and o.restaurant_id=s.restaurant_id
           and r.onboarding_status='approved' and r.status='Active'
      )
 ) then
   raise exception 'Restaurant approval required' using errcode='42501';
 end if;
 return new;
end
$old$) then
  raise exception 'Unexpected existing POS or marketplace guard; review drift';
 end if;
 -- Preserve the original trigger's identity, enabled state, guarded column
 -- and function binding. Abort rather than repair unexpected production drift.
 if not exists(
  select 1 from pg_trigger t
   where t.tgrelid='public.orders'::regclass and t.tgname='bite_registration_order_guard'
    and not t.tgisinternal and t.tgenabled='O' and t.tgtype=23 and t.tgqual is null
    and t.tgfoid='private.bite_registration_order_guard()'::regprocedure
    and t.tgattr::text=(select attnum::text from pg_attribute
      where attrelid='public.orders'::regclass and attname='restaurant_id' and not attisdropped)
 ) or exists(select 1 from pg_trigger t where t.tgrelid='public.orders'::regclass
   and t.tgname='bite_registration_channel_guard') then
  raise exception 'Unexpected original registration trigger or channel guard; review drift';
 end if;
end $guard$;

-- An application is not an ownership claim. Derive the relationship from
-- the canonical property, identity, application and existing owner membership.
create function private.bite_pending_internal_eligible(p_property uuid,p_restaurant uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(
  select 1 from public.bite_outlet_applications a
  join public.bite_properties p on p.id=a.property_id
  join public.bite_businesses b on b.id=p.business_id
  join public.restaurants r on r.id=a.restaurant_id
  join auth.users u on u.id=b.owner_id
  where a.property_id=p_property and a.restaurant_id=p_restaurant
   and p.business_type in ('restaurant','hybrid')
   and array['restaurant_pos','restaurant_menu']::text[] <@ p.capabilities
   and a.submitted_by=b.owner_id and r.created_by=b.owner_id
   and r.status='Lead added' and r.onboarding_status='pending' and r.is_published=false
   and u.email is not null and u.email_confirmed_at is not null and u.deleted_at is null
   and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=now())
   and not exists(select 1 from public.platform_admins x where x.user_id=b.owner_id)
   and exists(select 1 from public.bite_property_members m where m.property_id=p.id
     and m.user_id=b.owner_id and m.role='owner' and m.active)
   and (select count(*) from public.bite_property_members m where m.property_id=p.id and m.role='owner' and m.active)=1
   and exists(select 1 from public.restaurant_members m where m.restaurant_id=r.id and m.user_id=b.owner_id and m.role='owner')
   and (select count(*) from public.restaurant_members m where m.restaurant_id=r.id and m.role='owner')=1
   and not exists(select 1 from public.bite_property_outlets o
      where (o.property_id=p.id and o.restaurant_id<>r.id) or (o.restaurant_id=r.id and o.property_id<>p.id))
   and not exists(select 1 from public.bite_outlet_applications other
      join public.restaurants rr on rr.id=other.restaurant_id
      where other.property_id=p.id and other.restaurant_id<>r.id and rr.onboarding_status='pending')
 );
$$;
revoke all on function private.bite_pending_internal_eligible(uuid,uuid) from public,anon,authenticated,service_role;

create function private.bite_link_pending_internal(p_property uuid,p_restaurant uuid)
returns void language plpgsql set search_path='' as $$
begin
 perform 1 from public.bite_properties where id=p_property for update;
 perform 1 from public.restaurants where id=p_restaurant for update;
 if private.bite_pending_internal_eligible(p_property,p_restaurant) then
  insert into public.bite_property_outlets(property_id,restaurant_id) values(p_property,p_restaurant)
   on conflict(restaurant_id) do nothing;
 end if;
end $$;
revoke all on function private.bite_link_pending_internal(uuid,uuid) from public,anon,authenticated,service_role;

-- The existing command creates the application before the restaurant/member.
-- Defer attachment to transaction end, including the verified signup's menu
-- and trial setup; a rollback or failed signup cannot leave a linked outlet.
create function private.bite_deferred_internal_outlet_link() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform private.bite_link_pending_internal(new.property_id,new.restaurant_id);
 return new;
end $$;
revoke all on function private.bite_deferred_internal_outlet_link() from public,anon,authenticated,service_role;
create constraint trigger bite_deferred_internal_outlet_link
 after insert on public.bite_outlet_applications deferrable initially deferred
 for each row execute function private.bite_deferred_internal_outlet_link();

-- Preserve ordinary capabilities; pending/rejected applications never gain
-- the online checkout capability by virtue of the new link.
create or replace function private.bite_outlet_enabled(p_restaurant uuid,p_capability text)
returns boolean language sql stable security definer set search_path='' as $$
 select case
  when p_capability='online_food_orders' and exists(
    select 1 from public.bite_outlet_applications a join public.restaurants r on r.id=a.restaurant_id
    where a.restaurant_id=p_restaurant and not (r.status='Active' and r.onboarding_status='approved')
  ) then false
  when p_capability in ('restaurant_pos','dine_in','takeaway','room_service','charge_to_room') and exists(
    select 1 from public.bite_property_outlets o join public.bite_outlet_applications a
      on a.restaurant_id=o.restaurant_id and a.property_id=o.property_id
    join public.restaurants r on r.id=o.restaurant_id
    where o.restaurant_id=p_restaurant and not (r.status='Active' and r.onboarding_status='approved')
     and not private.bite_pending_internal_eligible(o.property_id,o.restaurant_id)
  ) then false
  else coalesce((select p_capability=any(p.capabilities) from public.bite_property_outlets o
    join public.bite_properties p on p.id=o.property_id where o.restaurant_id=p_restaurant),true)
 end
$$;

-- A private linked outlet must never turn a pending application into a
-- marketplace or other external order. Existing approved active and unrelated
-- legacy outlets retain their previous behavior. Trial/paid meters remain intact.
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
 if exists(select 1 from private.bite_paid_active_offer(pid,statement_timestamp())) then return new;end if;
 select exists(select 1 from private.bite_property_trials t
  where t.property_id=pid and t.starts_at<=statement_timestamp() and t.ends_at>statement_timestamp()
   and (room_charge or (select count(*) from private.bite_trial_pos_bills u where u.property_id=pid)<t.pos_bill_limit)) into trial_ok;
 if not trial_ok then raise exception 'An active trial with available POS allowance or active subscription is required' using errcode='42501';end if;
 return new;
end $$;
-- The original insert / restaurant_id-update trigger object stays intact.
-- Add only channel-change coverage; if the outlet really changes, the
-- original trigger handles it. Explicit no-op channel updates are unaffected.
create trigger bite_registration_channel_guard before update of channel on public.orders
 for each row when (old.channel is distinct from new.channel
   and old.restaurant_id is not distinct from new.restaurant_id)
 execute function private.bite_registration_order_guard();

-- Existing approved links, deliberate modules, pending status and financial
-- records are untouched. Missing or ambiguous applications are not invented.
do $backfill$
declare a record;
begin
 for a in select x.property_id,x.restaurant_id from public.bite_outlet_applications x
    where not exists(select 1 from public.bite_property_outlets o where o.property_id=x.property_id or o.restaurant_id=x.restaurant_id)
    order by x.property_id,x.restaurant_id loop
  perform private.bite_link_pending_internal(a.property_id,a.restaurant_id);
 end loop;
end $backfill$;
commit;
