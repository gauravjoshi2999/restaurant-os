-- CLOSED HOSTED BITE QA STAGING ONLY. Never production/recovery.
-- Exact existing reviewed customer stay baseline and lock deltas 16, 17, 18.
-- No business seeds, new users, listing publication, existing restaurant row updates,
-- provider dispatch, payment, or broad authenticated grants.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='120s';
SET LOCAL search_path=public,pg_catalog;
SET LOCAL check_function_bodies=true;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.website_booking_scope(uuid)') IS NULL
 OR (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR (SELECT count(*) FROM auth.users)<>1
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets)
 OR EXISTS(SELECT 1 FROM public.bite_property_members)
 OR (SELECT count(*) FROM public.restaurants)<>1
 OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published)
 OR has_table_privilege('authenticated','public.restaurants','INSERT,UPDATE,DELETE')
 OR has_table_privilege('anon','public.restaurants','INSERT,UPDATE,DELETE')
 OR has_schema_privilege('authenticated','private','USAGE')
 OR to_regclass('private.bite_public_room_types') IS NOT NULL
 OR to_regprocedure('public.guard_restaurant_approval_fields()') IS NOT NULL
 OR to_regprocedure('public.guard_restaurant_publication()') IS NOT NULL
 THEN RAISE EXCEPTION 'Not the exact isolated staging predecessor'; END IF;
END $guard$;
-- Canonical guard definitions and triggers absent from this previously read-only outlet staging.
CREATE OR REPLACE FUNCTION public.guard_restaurant_approval_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if not public.is_platform_admin() then
    if new.onboarding_status is distinct from old.onboarding_status
       or new.onboarding_reviewed_at is distinct from old.onboarding_reviewed_at
       or new.onboarding_reviewed_by is distinct from old.onboarding_reviewed_by
       or new.onboarding_rejection_reason is distinct from old.onboarding_rejection_reason
       or new.is_published is distinct from old.is_published
       or new.status is distinct from old.status then
      raise exception 'Only Bite platform administrators can change restaurant approval or publication status'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.guard_restaurant_publication()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE'
     and new.is_published is distinct from old.is_published
     and not public.is_platform_admin() then
    raise exception 'Only the Platform Super Admin can publish or unpublish a restaurant.';
  end if;

  if new.is_published then
    if new.status is distinct from 'Active' then
      raise exception 'A restaurant must be Active before it can be published.';
    end if;

    if not exists (
      select 1
      from public.menu_items mi
      where mi.restaurant_id = new.id
        and mi.is_available = true
    ) then
      raise exception 'Add at least one available menu item before publishing this restaurant.';
    end if;
  end if;

  return new;
end;
$function$;
CREATE TRIGGER restaurants_guard_approval_fields BEFORE UPDATE ON restaurants FOR EACH ROW EXECUTE FUNCTION guard_restaurant_approval_fields();
CREATE TRIGGER trg_guard_restaurant_publication BEFORE INSERT OR UPDATE ON restaurants FOR EACH ROW EXECUTE FUNCTION guard_restaurant_publication();
-- Exact additive column from reviewed 20261130021956_owner_professional_hotel_workflows.sql; required by public availability.
alter table public.bite_stays add column if not exists room_occupied_from timestamptz;
-- Baseline source 2c6e9ae223def33534cb734fac9f8a5879bb8668; transaction delimiters only removed.
create table private.bite_public_room_types (
 property_id uuid not null references public.bite_properties(id),
 room_type text not null check (char_length(room_type) between 1 and 120),
 nightly_rate numeric(12,2) not null check (nightly_rate > 0),
 primary key (property_id, room_type)
);

create table private.bite_customer_stay_requests (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,
 property_id uuid not null references public.bite_properties(id),
 room_type text not null,
 arrival date not null,
 departure date not null check (departure > arrival),
 adults integer not null check (adults between 1 and 20),
 children integer not null check (children between 0 and 20),
 guest_name text not null check (char_length(guest_name) between 1 and 120),
 phone text not null check (phone ~ '^\+?[0-9]{7,15}$'),
 nightly_rate numeric(12,2) not null,
 status text not null default 'pending' check (status in ('pending','confirmed','declined','withdrawn')),
 stay_id uuid references public.bite_stays(id) on delete set null,
 confirmed_total numeric(12,2),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid,
 unique (customer_id, request_id)
);
create index bite_stay_requests_property on private.bite_customer_stay_requests(property_id,created_at desc);
create index bite_stay_requests_customer on private.bite_customer_stay_requests(customer_id,created_at desc);
alter table private.bite_public_room_types enable row level security;
alter table private.bite_customer_stay_requests enable row level security;
revoke all on private.bite_public_room_types, private.bite_customer_stay_requests from public,anon,authenticated;

-- Use the same active intervals and property-local times as the Owner reservation quote.
create function private.bite_public_free_rooms(
 p_property public.bite_properties, p_type text, p_arrival date, p_departure date,
 p_adults integer, p_children integer
) returns table(id uuid, number text)
language sql stable set search_path='' as $fn$
 select r.id,r.number from public.bite_rooms r
 where r.property_id=p_property.id and r.room_type=p_type and r.active and r.housekeeping<>'blocked'
 and (r.adults is null or r.adults>=p_adults) and (r.children is null or r.children>=p_children)
 and not exists (
  select 1 from public.bite_stays s
  where s.property_id=p_property.id and s.room_id=r.id and s.status in ('reserved','in_house')
  and (daterange(s.arrival,s.departure,'[)') && daterange(p_arrival,p_departure,'[)')
   or tstzrange(coalesce(s.room_occupied_from,s.scheduled_arrival_at,(s.arrival+p_property.checkin_time) at time zone p_property.timezone),
    coalesce(s.expected_checkout_at,(s.departure+p_property.checkout_time) at time zone p_property.timezone),'[)')
   && tstzrange((p_arrival+p_property.checkin_time) at time zone p_property.timezone,
                (p_departure+p_property.checkout_time) at time zone p_property.timezone,'[)'))
 )
$fn$;

create function private.bite_public_stay_availability(p_arrival date,p_departure date,p_adults integer,p_children integer)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 if p_departure-p_arrival is null or p_departure-p_arrival not between 1 and 30
    or p_adults is null or p_adults not between 1 and 20 or p_children is null or p_children not between 0 and 20 then
  raise exception 'Choose dates for 1–30 nights and valid guest counts' using errcode='22023';
 end if;
 return coalesce((
  select jsonb_agg(to_jsonb(offers)) from (
   select p.id as property_id,p.name,p.address,o.room_type,o.nightly_rate
   from private.bite_public_room_types o join public.bite_properties p on p.id=o.property_id
   where p.capabilities @> array['hotel_rooms','reservations','guest_register']::text[]
   and p_arrival between (now() at time zone p.timezone)::date and (now() at time zone p.timezone)::date+365
   and exists(select 1 from private.bite_public_free_rooms(p,o.room_type,p_arrival,p_departure,p_adults,p_children))
   order by p.name,p.id,o.room_type limit 100
  ) offers
 ),'[]'::jsonb);
end $fn$;

create function private.bite_customer_stay_request(
 p_request uuid,p_property uuid,p_room_type text,p_arrival date,p_departure date,
 p_adults integer,p_children integer,p_guest_name text,p_phone text,p_nightly_rate numeric
) returns uuid language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid();
 r private.bite_customer_stay_requests;
 p public.bite_properties;
 rate numeric;
 guest_name text:=btrim(p_guest_name);
 phone text:=regexp_replace(btrim(p_phone),'[ ()-]','','g');
begin
 if actor is null then raise exception 'Sign in to request a stay' using errcode='42501'; end if;
 if p_request is null or p_departure-p_arrival is null or p_departure-p_arrival not between 1 and 30
    or p_adults is null or p_adults not between 1 and 20 or p_children is null or p_children not between 0 and 20
    or guest_name is null or char_length(guest_name) not between 1 and 120
    or phone is null or phone !~ '^\+?[0-9]{7,15}$' then
  raise exception 'Check dates, guest counts, name and mobile number' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('bite:stay-request:'||actor::text,0));
 select * into r from private.bite_customer_stay_requests where customer_id=actor and request_id=p_request;
 if found then
  if (r.property_id,r.room_type,r.arrival,r.departure,r.adults,r.children,r.guest_name,r.phone,r.nightly_rate)
     is distinct from (p_property,p_room_type,p_arrival,p_departure,p_adults,p_children,guest_name,phone,p_nightly_rate) then
   raise exception 'Request key already used for different details' using errcode='22023';
  end if;
  return r.id;
 end if;
 if (select count(*) from private.bite_customer_stay_requests
     where customer_id=actor and created_at>now()-interval '1 day')>=10 then
  raise exception 'Daily booking request limit reached' using errcode='22023';
 end if;

 select * into p from public.bite_properties where id=p_property for update;
 if not found or not (p.capabilities @> array['hotel_rooms','reservations','guest_register']::text[])
    or p_arrival not between (now() at time zone p.timezone)::date and (now() at time zone p.timezone)::date+365 then
  raise exception 'This stay is no longer available' using errcode='22023';
 end if;
 select nightly_rate into rate from private.bite_public_room_types where property_id=p_property and room_type=p_room_type;
 if not found or rate is distinct from p_nightly_rate
    or not exists(select 1 from private.bite_public_free_rooms(p,p_room_type,p_arrival,p_departure,p_adults,p_children)) then
  raise exception 'Availability or room rate changed. Search again.' using errcode='40001';
 end if;
 if exists(select 1 from private.bite_customer_stay_requests
           where customer_id=actor and property_id=p_property and room_type=p_room_type
           and arrival=p_arrival and departure=p_departure and status='pending') then
  raise exception 'A request for these dates and room type is already pending' using errcode='22023';
 end if;
 insert into private.bite_customer_stay_requests(customer_id,request_id,property_id,room_type,arrival,departure,adults,children,guest_name,phone,nightly_rate)
 values(actor,p_request,p_property,p_room_type,p_arrival,p_departure,p_adults,p_children,guest_name,phone,rate)
 returning * into r;
 return r.id;
end $fn$;

create function private.bite_customer_stay_requests() returns jsonb
language sql stable security definer set search_path='' as $fn$
 select coalesce(jsonb_agg(to_jsonb(items) order by items.created_at desc),'[]'::jsonb)
 from (
  select r.id,p.name,r.room_type,r.arrival,r.departure,r.adults,r.children,r.nightly_rate,
   case when r.status='confirmed' and (s.id is null or s.status in ('cancelled','noshow')) then 'cancelled' else r.status end as status,
   r.confirmed_total,r.created_at
  from private.bite_customer_stay_requests r
  join public.bite_properties p on p.id=r.property_id
  left join public.bite_stays s on s.id=r.stay_id
  where r.customer_id=(select auth.uid())
  order by r.created_at desc limit 100
 ) items
$fn$;

create function private.bite_customer_withdraw_stay_request(p_id uuid) returns void
language plpgsql security definer set search_path='' as $fn$
begin
 update private.bite_customer_stay_requests set status='withdrawn',reviewed_at=now()
 where id=p_id and customer_id=(select auth.uid()) and status='pending';
 if not found and not exists(select 1 from private.bite_customer_stay_requests
  where id=p_id and customer_id=(select auth.uid()) and status='withdrawn') then
  raise exception 'This pending request is unavailable' using errcode='22023';
 end if;
end $fn$;

create function private.bite_owner_stay_requests(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
begin
 if not private.bite_can(p_property,'reservations') or not private.bite_can(p_property,'guest_register')
    or not private.bite_staff_can(p_property,'reservation_entry') then
  raise exception 'Reservation access denied' using errcode='42501';
 end if;
 return jsonb_build_object(
  'can_publish',private.bite_property_role(p_property)='owner',
  'room_types',coalesce((
   select jsonb_agg(jsonb_build_object('room_type',t.room_type,'nightly_rate',o.nightly_rate) order by t.room_type)
   from (select room_type from public.bite_rooms where property_id=p_property and active
         union select room_type from private.bite_public_room_types where property_id=p_property) t
   left join private.bite_public_room_types o on o.property_id=p_property and o.room_type=t.room_type
  ),'[]'::jsonb),
  'requests',coalesce((
   select jsonb_agg(to_jsonb(items) order by (items.status='pending') desc,items.created_at desc)
   from (
    select id,room_type,arrival,departure,adults,children,guest_name,phone,nightly_rate,status,stay_id,created_at
    from private.bite_customer_stay_requests where property_id=p_property
    order by (status='pending') desc,created_at desc limit 60
   ) items
  ),'[]'::jsonb)
 );
end $fn$;

create function private.bite_owner_publish_room_type(p_property uuid,p_room_type text,p_nightly_rate numeric)
returns void language plpgsql security definer set search_path='' as $fn$
begin
 perform 1 from public.bite_properties where id=p_property for update;
 if private.bite_property_role(p_property) is distinct from 'owner' then
  raise exception 'Only the property owner can change online listings' using errcode='42501';
 end if;
 if p_nightly_rate is null then
  delete from private.bite_public_room_types where property_id=p_property and room_type=p_room_type;
  return;
 end if;
 if not private.bite_can(p_property,'hotel_rooms') or not private.bite_can(p_property,'reservations')
    or not private.bite_can(p_property,'guest_register')
    or not exists(select 1 from public.bite_rooms where property_id=p_property and active and room_type=p_room_type) then
  raise exception 'Add an active room of this type before publishing';
 end if;
 if p_nightly_rate not between 0.01 and 999999.99 or p_nightly_rate<>round(p_nightly_rate,2) then
  raise exception 'Enter a valid nightly rate' using errcode='22023';
 end if;
 insert into private.bite_public_room_types(property_id,room_type,nightly_rate)
 values (p_property,p_room_type,p_nightly_rate)
 on conflict (property_id,room_type) do update set nightly_rate=excluded.nightly_rate;
end $fn$;

create function private.bite_owner_decide_stay_request(p_property uuid,p_id uuid,p_confirm boolean)
returns uuid language plpgsql security definer set search_path='' as $fn$
declare
 p public.bite_properties;
 r private.bite_customer_stay_requests;
 room_id uuid;
 guest_id uuid;
 booking jsonb;
 reserved_id uuid;
 total numeric;
 decision text:=case when p_confirm then 'confirmed' else 'declined' end;
begin
 if p_confirm is null then raise exception 'Choose confirm or decline' using errcode='22023'; end if;
 select * into p from public.bite_properties where id=p_property for update;
 if not found or not private.bite_can(p_property,'reservations') or not private.bite_can(p_property,'guest_register')
    or not private.bite_staff_can(p_property,'reservation_entry')
    or (p_confirm and not private.bite_staff_can(p_property,'guest_entry')) then
  raise exception 'Reservation access denied' using errcode='42501';
 end if;
 select * into r from private.bite_customer_stay_requests where property_id=p_property and id=p_id for update;
 if not found then raise exception 'Booking request unavailable'; end if;
 if r.status=decision then return r.stay_id; end if;
 if r.status<>'pending' then raise exception 'This request has already been resolved'; end if;

 if p_confirm then
  if r.arrival<(now() at time zone p.timezone)::date then raise exception 'The requested dates have passed'; end if;
  select id into room_id from private.bite_public_free_rooms(p,r.room_type,r.arrival,r.departure,r.adults,r.children)
  order by number,id limit 1;
  if not found then raise exception 'No room of this type is still available'; end if;
  -- Reuse an exact, unambiguous contact match. Never overwrite an existing guest.
  select case when count(*)=1 then (array_agg(g.id))[1] end into guest_id
  from public.bite_guests g where g.property_id=p_property and g.phone=r.phone
    and lower(btrim(g.full_name))=lower(r.guest_name);
  if guest_id is null then
   insert into public.bite_guests(property_id,full_name,phone)
   values(p_property,r.guest_name,r.phone) returning id into guest_id;
  end if;
  booking:=public.bite_property_command(p_property,'reserve',
   jsonb_build_object('guest_id',guest_id,'room_id',room_id,'arrival',r.arrival,'departure',r.departure,
    'adults',r.adults,'children',r.children,'nightly_rate',r.nightly_rate,'terms_at_checkin',true,
    'booking_mode','reserve','booking_source','external_booking','booking_reference','BITE-'||r.id::text),
   md5('bite-online-request:'||r.id::text)::uuid);
  reserved_id:=(booking->>'id')::uuid;
  select nightly_rate*(departure-arrival)+round(nightly_rate*(departure-arrival)*room_tax_rate/100,2)
   into strict total from public.bite_stays where id=reserved_id and property_id=p_property;
 end if;

 update private.bite_customer_stay_requests set status=decision,reviewed_at=now(),reviewed_by=auth.uid(),
  stay_id=reserved_id,confirmed_total=total where id=r.id;
 return reserved_id;
end $fn$;

create function public.bite_public_stay_availability(p_arrival date,p_departure date,p_adults integer,p_children integer)
returns jsonb language sql stable security invoker set search_path=''
 return private.bite_public_stay_availability(p_arrival,p_departure,p_adults,p_children);
revoke all on function private.bite_public_stay_availability(date,date,integer,integer) from public,anon,authenticated;
grant execute on function private.bite_public_stay_availability(date,date,integer,integer) to anon,authenticated;

create function public.bite_customer_stay_request(p_request uuid,p_property uuid,p_room_type text,p_arrival date,p_departure date,
 p_adults integer,p_children integer,p_guest_name text,p_phone text,p_nightly_rate numeric)
returns uuid language sql volatile security invoker set search_path='' as $fn$
 select private.bite_customer_stay_request(p_request,p_property,p_room_type,p_arrival,p_departure,p_adults,p_children,p_guest_name,p_phone,p_nightly_rate)
$fn$;
revoke all on function private.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric) from public,anon,authenticated;
grant execute on function private.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric) to authenticated;

create function public.bite_customer_stay_requests()
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select private.bite_customer_stay_requests()
$fn$;
revoke all on function private.bite_customer_stay_requests() from public,anon,authenticated;
grant execute on function private.bite_customer_stay_requests() to authenticated;

create function public.bite_customer_withdraw_stay_request(p_id uuid)
returns void language sql volatile security invoker set search_path='' as $fn$
 select private.bite_customer_withdraw_stay_request(p_id)
$fn$;
revoke all on function private.bite_customer_withdraw_stay_request(uuid) from public,anon,authenticated;
grant execute on function private.bite_customer_withdraw_stay_request(uuid) to authenticated;

create function public.bite_owner_stay_requests(p_property uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select private.bite_owner_stay_requests(p_property)
$fn$;
revoke all on function private.bite_owner_stay_requests(uuid) from public,anon,authenticated;
grant execute on function private.bite_owner_stay_requests(uuid) to authenticated;

create function public.bite_owner_publish_room_type(p_property uuid,p_room_type text,p_nightly_rate numeric)
returns void language sql volatile security invoker set search_path='' as $fn$
 select private.bite_owner_publish_room_type(p_property,p_room_type,p_nightly_rate)
$fn$;
revoke all on function private.bite_owner_publish_room_type(uuid,text,numeric) from public,anon,authenticated;
grant execute on function private.bite_owner_publish_room_type(uuid,text,numeric) to authenticated;

create function public.bite_owner_decide_stay_request(p_property uuid,p_id uuid,p_confirm boolean)
returns uuid language sql volatile security invoker set search_path='' as $fn$
 select private.bite_owner_decide_stay_request(p_property,p_id,p_confirm)
$fn$;
revoke all on function private.bite_owner_decide_stay_request(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function private.bite_owner_decide_stay_request(uuid,uuid,boolean) to authenticated;

revoke all on function private.bite_public_free_rooms(public.bite_properties,text,date,date,integer,integer)
 from public,anon,authenticated;
revoke all on function public.bite_public_stay_availability(date,date,integer,integer) from public,anon,authenticated;
grant execute on function public.bite_public_stay_availability(date,date,integer,integer) to anon,authenticated;

revoke all on function
 public.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric),
 public.bite_customer_stay_requests(),public.bite_customer_withdraw_stay_request(uuid),
 public.bite_owner_stay_requests(uuid),public.bite_owner_publish_room_type(uuid,text,numeric),
 public.bite_owner_decide_stay_request(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function
 public.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric),
 public.bite_customer_stay_requests(),public.bite_customer_withdraw_stay_request(uuid),
 public.bite_owner_stay_requests(uuid),public.bite_owner_publish_room_type(uuid,text,numeric),
 public.bite_owner_decide_stay_request(uuid,uuid,boolean) to authenticated;


-- Exact reviewed delta 16.
-- REVIEW CANDIDATE ONLY. No migration or production activation.
-- Property identity is canonical; the existing restaurant directory and review remain unchanged.
-- No guest, staff, auth profile, payment, private address or document data is projected.
CREATE OR REPLACE FUNCTION private.bite_admin_property_directory_v1(p_type text, p_search text, p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.is_platform_admin(),false) THEN
  RAISE EXCEPTION 'Super Admin access required' USING errcode='42501';
 END IF;
 IF p_type IS NULL OR p_type NOT IN ('all','restaurant','hotel','hybrid')
    OR p_search IS NULL OR char_length(p_search)>120 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN
  RAISE EXCEPTION 'Invalid property directory filter' USING errcode='22023';
 END IF;
 WITH matching AS (
  SELECT p.id,p.name,p.business_type,p.created_at
  FROM public.bite_properties p
  WHERE (p_type='all' OR p.business_type=p_type)
    AND (btrim(p_search)='' OR position(lower(btrim(p_search)) in lower(p.name))>0)
 ), paged AS (
  SELECT * FROM matching ORDER BY created_at DESC,id LIMIT 25 OFFSET p_offset
 ), projected AS (
  SELECT p.id,p.name,p.business_type,p.created_at,
    (SELECT count(*) FROM public.bite_property_members m WHERE m.property_id=p.id AND m.role='owner' AND m.active IS TRUE) AS active_owner_count,
    (SELECT count(*) FROM public.bite_property_outlets o WHERE o.property_id=p.id) AS outlet_count,
    (SELECT count(*) FROM public.bite_property_outlets o JOIN public.restaurants r ON r.id=o.restaurant_id
       WHERE o.property_id=p.id AND public.is_restaurant_public(r.id)) AS published_outlet_count,
    (SELECT count(*) FROM private.bite_public_room_types rt WHERE rt.property_id=p.id) AS configured_public_room_types,
    coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.name,a.id) FROM
      (SELECT r.id,r.name,r.onboarding_status,public.is_restaurant_public(r.id) AS published
       FROM public.bite_property_outlets o JOIN public.restaurants r ON r.id=o.restaurant_id
       WHERE o.property_id=p.id ORDER BY r.name,r.id LIMIT 25) a),'[]'::jsonb) AS outlets
  FROM paged p
 )
 SELECT jsonb_build_object(
   'rows',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC,a.id) FROM projected a),'[]'::jsonb),
   'total_count',(SELECT count(*) FROM matching),
   'checked_at',now()) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.bite_admin_property_directory_v1(text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_admin_property_directory_v1(text,text,integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.bite_admin_property_directory_v1(p_type text,p_search text,p_offset integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT private.bite_admin_property_directory_v1(p_type,p_search,p_offset)
$$;
REVOKE ALL ON FUNCTION public.bite_admin_property_directory_v1(text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_admin_property_directory_v1(text,text,integer) TO authenticated;

-- Exact reviewed delta 17.
-- REVIEW CANDIDATE ONLY, after universal_property_directory_candidate.sql.
-- No production activation, no automatic consent/backfill, no financial changes.
-- Legacy already-published food outlets retain visibility until reviewed; newly public
-- transitions require actual owner consent. Existing hotel rates are NOT consent.
CREATE TABLE private.bite_hotel_publication_v1(
 property_id uuid PRIMARY KEY REFERENCES public.bite_properties(id),
 state text NOT NULL CHECK(state IN ('pending_review','approved_unpublished','published','paused','changes_requested')),
 revision integer NOT NULL CHECK(revision>0),
 consent_by uuid, consent_at timestamptz, reviewed_by uuid, reviewed_at timestamptz,
 review_note text, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.bite_restaurant_public_consent_v1(
 restaurant_id uuid PRIMARY KEY REFERENCES public.restaurants(id) ON DELETE CASCADE,
 property_id uuid NOT NULL REFERENCES public.bite_properties(id),
 owner_id uuid NOT NULL, consent boolean NOT NULL,
 revision integer NOT NULL CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.bite_public_presence_events_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), property_id uuid NOT NULL,
 restaurant_id uuid, channel text NOT NULL CHECK(channel IN ('hotel','restaurant')),
 actor_id uuid NOT NULL, action text NOT NULL, revision integer NOT NULL,
 previous_state text NOT NULL, next_state text NOT NULL, note text,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.bite_hotel_publication_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.bite_restaurant_public_consent_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.bite_public_presence_events_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.bite_hotel_publication_v1,private.bite_restaurant_public_consent_v1,private.bite_public_presence_events_v1 FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.bite_hotel_listing_ready_v1(p_property uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT EXISTS(SELECT 1 FROM public.bite_properties p
  WHERE p.id=p_property AND p.business_type IN ('hotel','hybrid')
   AND p.capabilities @> ARRAY['hotel_rooms','reservations','guest_register']::text[]
   AND length(btrim(coalesce(p.name,'')))>=2 AND length(btrim(coalesce(p.address,'')))>=3
   AND EXISTS(SELECT 1 FROM private.bite_public_room_types rt JOIN public.bite_rooms r
     ON r.property_id=rt.property_id AND r.room_type=rt.room_type
     WHERE rt.property_id=p.id AND rt.nightly_rate>0 AND r.active AND r.housekeeping<>'blocked'))
$f$;
CREATE FUNCTION private.bite_hotel_public_listing_enabled_v1(p_property uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT private.bite_hotel_listing_ready_v1(p_property) AND EXISTS(
  SELECT 1 FROM private.bite_hotel_publication_v1 h
  JOIN public.bite_property_members m ON m.property_id=h.property_id AND m.user_id=h.consent_by AND m.active AND m.role='owner'
  WHERE h.property_id=p_property AND h.state='published' AND h.consent_at IS NOT NULL AND h.reviewed_by IS NOT NULL AND h.reviewed_at IS NOT NULL)
$f$;
CREATE FUNCTION private.bite_food_consent_valid_v1(p_restaurant uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT EXISTS(SELECT 1 FROM private.bite_restaurant_public_consent_v1 c
  JOIN public.bite_property_outlets o ON o.property_id=c.property_id AND o.restaurant_id=c.restaurant_id
  JOIN public.bite_properties p ON p.id=c.property_id AND p.business_type IN ('restaurant','hybrid')
  JOIN public.bite_property_members m ON m.property_id=c.property_id AND m.user_id=c.owner_id AND m.role='owner' AND m.active
  JOIN public.restaurant_members rm ON rm.restaurant_id=c.restaurant_id AND rm.user_id=c.owner_id AND rm.role='owner'
  WHERE c.restaurant_id=p_restaurant AND c.consent)
$f$;
CREATE FUNCTION private.bite_food_owner_pause_allowed_v1(p_restaurant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $f$
 SELECT auth.uid() IS NOT NULL AND NOT coalesce(public.is_platform_admin(),false) AND EXISTS(
  SELECT 1 FROM private.bite_restaurant_public_consent_v1 c
  JOIN public.bite_property_outlets o ON o.property_id=c.property_id AND o.restaurant_id=c.restaurant_id
  JOIN public.bite_property_members m ON m.property_id=c.property_id AND m.user_id=auth.uid() AND m.role='owner' AND m.active
  JOIN public.restaurant_members rm ON rm.restaurant_id=c.restaurant_id AND rm.user_id=auth.uid() AND rm.role='owner'
  WHERE c.restaurant_id=p_restaurant AND c.owner_id=auth.uid() AND NOT c.consent)
$f$;
REVOKE ALL ON FUNCTION private.bite_hotel_listing_ready_v1(uuid),private.bite_hotel_public_listing_enabled_v1(uuid),private.bite_food_consent_valid_v1(uuid),private.bite_food_owner_pause_allowed_v1(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_food_owner_pause_allowed_v1(uuid) TO authenticated;
-- Preserve the existing approval guard, allowing only a narrowly authorized owner
-- unpublish (not approval, review or publication) after consent has been revoked.
DO $patch$
DECLARE original text; anchor text:=$a$  if not public.is_platform_admin() then
    if new.onboarding_status$a$; replacement text:=$b$  if not public.is_platform_admin() then
    if old.is_published IS TRUE AND new.is_published IS FALSE
       AND new.onboarding_status IS NOT DISTINCT FROM old.onboarding_status
       AND new.onboarding_reviewed_at IS NOT DISTINCT FROM old.onboarding_reviewed_at
       AND new.onboarding_reviewed_by IS NOT DISTINCT FROM old.onboarding_reviewed_by
       AND new.onboarding_rejection_reason IS NOT DISTINCT FROM old.onboarding_rejection_reason
       AND new.status IS NOT DISTINCT FROM old.status
       AND private.bite_food_owner_pause_allowed_v1(old.id) THEN
      RETURN NEW;
    END IF;
    if new.onboarding_status$b$;
BEGIN
 SELECT pg_get_functiondef('public.guard_restaurant_approval_fields()'::regprocedure) INTO original;
 IF (length(original)-length(replace(original,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Restaurant approval guard compatibility changed'; END IF;
 EXECUTE replace(original,anchor,replacement);
END $patch$;
-- The legacy publication trigger is independent of the approval-fields trigger.
-- Preserve its Active/menu requirements and Admin-only publication; permit only
-- an authorized true-to-false transition after the canonical consent withdrawal.
DO $publication_patch$
DECLARE original text;
 anchor text:=$a$     and not public.is_platform_admin() then
    raise exception 'Only the Platform Super Admin can publish or unpublish a restaurant.';$a$;
 replacement text:=$b$     and not public.is_platform_admin()
     and not (old.is_published IS TRUE AND new.is_published IS FALSE
       AND new.onboarding_status IS NOT DISTINCT FROM old.onboarding_status
       AND new.onboarding_reviewed_at IS NOT DISTINCT FROM old.onboarding_reviewed_at
       AND new.onboarding_reviewed_by IS NOT DISTINCT FROM old.onboarding_reviewed_by
       AND new.onboarding_rejection_reason IS NOT DISTINCT FROM old.onboarding_rejection_reason
       AND new.status IS NOT DISTINCT FROM old.status
       AND private.bite_food_owner_pause_allowed_v1(old.id)) then
    raise exception 'Only the Platform Super Admin can publish or unpublish a restaurant.';$b$;
BEGIN
 SELECT pg_get_functiondef('public.guard_restaurant_publication()'::regprocedure) INTO original;
 IF (length(original)-length(replace(original,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Restaurant publication guard compatibility changed'; END IF;
 EXECUTE replace(original,anchor,replacement);
END $publication_patch$;
CREATE FUNCTION private.bite_guard_new_food_publication_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 IF NEW.is_published IS TRUE AND NEW.status='Active' AND NEW.onboarding_status='approved' THEN
  IF TG_OP='UPDATE' THEN
   IF OLD.is_published IS TRUE AND OLD.status='Active' AND OLD.onboarding_status='approved' THEN RETURN NEW; END IF;
  END IF;
  IF NOT private.bite_food_consent_valid_v1(NEW.id) THEN
   RAISE EXCEPTION 'Verified outlet owner consent is required before publication' USING errcode='42501';
  END IF;
 END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION private.bite_guard_new_food_publication_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER bite_guard_new_food_publication_v1 BEFORE INSERT OR UPDATE OF is_published,status,onboarding_status ON public.restaurants
 FOR EACH ROW EXECUTE FUNCTION private.bite_guard_new_food_publication_v1();
-- Both public discovery and the direct request endpoint must apply the same gate.
-- Patch exact existing bodies, retaining original quote/availability and replay logic.
DO $patch$
DECLARE original text; anchor text; replacement text;
BEGIN
 SELECT pg_get_functiondef('private.bite_public_stay_availability(date,date,integer,integer)'::regprocedure) INTO original;
 anchor:=$a$   where p.capabilities @> array['hotel_rooms','reservations','guest_register']::text[]$a$;
 replacement:=anchor||E'\n   and private.bite_hotel_public_listing_enabled_v1(p.id)';
 IF (length(original)-length(replace(original,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Public hotel search compatibility changed'; END IF;
 EXECUTE replace(original,anchor,replacement);
 SELECT pg_get_functiondef('private.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric)'::regprocedure) INTO original;
 anchor:=$a$ if not found or not (p.capabilities @> array['hotel_rooms','reservations','guest_register']::text[])$a$;
 replacement:=anchor||E'\n    or not private.bite_hotel_public_listing_enabled_v1(p.id)';
 IF (length(original)-length(replace(original,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Public hotel request compatibility changed'; END IF;
 EXECUTE replace(original,anchor,replacement);
END $patch$;
CREATE FUNCTION private.bite_property_public_presence_v1(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
DECLARE p public.bite_properties; h private.bite_hotel_publication_v1; is_admin boolean; owner boolean;
BEGIN
 is_admin:=coalesce(public.is_platform_admin(),false);
 owner:=coalesce(private.bite_property_role(p_property)='owner',false);
 IF auth.uid() IS NULL OR NOT (is_admin OR owner) THEN RAISE EXCEPTION 'Property listing access denied' USING errcode='42501'; END IF;
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=p_property;
 SELECT * INTO h FROM private.bite_hotel_publication_v1 WHERE property_id=p_property;
 RETURN jsonb_build_object('version',1,'property_id',p.id,'name',p.name,'business_type',p.business_type,
  'admin',is_admin,'hotel',jsonb_build_object('applicable',p.business_type IN ('hotel','hybrid'),
   'state',coalesce(h.state,'draft'),'revision',coalesce(h.revision,0),'ready',private.bite_hotel_listing_ready_v1(p.id),
   'published_eligible',private.bite_hotel_public_listing_enabled_v1(p.id),'note',h.review_note,
   'configured_room_types',(SELECT count(*) FROM private.bite_public_room_types WHERE property_id=p.id)),
  'restaurants',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'approval',r.onboarding_status,
   'published',public.is_restaurant_public(r.id),'consent',private.bite_food_consent_valid_v1(r.id),
   'revision',coalesce(c.revision,0),'reason',r.onboarding_rejection_reason,
   'can_manage',owner AND EXISTS(SELECT 1 FROM public.restaurant_members m WHERE m.restaurant_id=r.id AND m.user_id=auth.uid() AND m.role='owner'))
   ORDER BY r.name,r.id)
   FROM public.bite_property_outlets o JOIN public.restaurants r ON r.id=o.restaurant_id
   LEFT JOIN private.bite_restaurant_public_consent_v1 c ON c.restaurant_id=r.id
   WHERE o.property_id=p.id),'[]'::jsonb),'checked_at',now());
END $f$;
CREATE FUNCTION private.bite_property_listing_command_v1(p_property uuid,p_channel text,p_outlet uuid,p_action text,p_expected integer,p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE actor uuid:=auth.uid(); p public.bite_properties; h private.bite_hotel_publication_v1;
 c private.bite_restaurant_public_consent_v1; r public.restaurants; is_admin boolean; owner boolean;
 rev integer; before_state text; next_state text; note text:=btrim(coalesce(p_note,''));
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Listing access denied' USING errcode='42501'; END IF;
 is_admin:=coalesce(public.is_platform_admin(),false);
 owner:=coalesce(private.bite_property_role(p_property)='owner',false);
 IF NOT (is_admin OR owner) THEN RAISE EXCEPTION 'Listing access denied' USING errcode='42501'; END IF;
 IF p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647 OR length(note)>1000 OR p_action IS NULL THEN RAISE EXCEPTION 'Invalid listing request' USING errcode='22023'; END IF;
 -- Same lock as public hotel request and canonical reservation commands.
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=p_property FOR UPDATE;
 -- Recheck entry role after waiting on the property lock. Hold the
 -- authoritative grant until commit; do not elevate or fall back after role changes.
 IF is_admin THEN
  PERFORM 1 FROM public.platform_admins WHERE user_id=actor FOR SHARE;
  IF NOT FOUND OR NOT coalesce(public.is_platform_admin(),false) THEN RAISE EXCEPTION 'Listing access denied' USING errcode='42501'; END IF;
 ELSIF coalesce(public.is_platform_admin(),false) THEN
  RAISE EXCEPTION 'Listing access denied' USING errcode='42501';
 END IF;
 owner:=coalesce(private.bite_property_role(p_property)='owner',false);
 IF NOT (is_admin OR owner) THEN RAISE EXCEPTION 'Listing access denied' USING errcode='42501'; END IF;
 IF p_channel='hotel' THEN
  IF p_outlet IS NOT NULL OR p.business_type NOT IN ('hotel','hybrid') THEN RAISE EXCEPTION 'Hotel channel unavailable' USING errcode='22023'; END IF;
  SELECT * INTO h FROM private.bite_hotel_publication_v1 WHERE property_id=p.id;
  rev:=coalesce(h.revision,0);before_state:=coalesce(h.state,'draft');
  IF p_expected<>rev THEN RAISE EXCEPTION 'Listing changed. Refresh first.' USING errcode='40001'; END IF;
  IF p_action='submit' AND owner AND before_state<>'published' THEN
   IF NOT private.bite_hotel_listing_ready_v1(p.id) THEN RAISE EXCEPTION 'Complete hotel profile and at least one active public room type' USING errcode='22023'; END IF;
   next_state:='pending_review';h.consent_by:=actor;h.consent_at:=now();h.reviewed_by:=NULL;h.reviewed_at:=NULL;h.review_note:=NULL;
  ELSIF p_action='approve' AND is_admin AND before_state='pending_review' THEN
   IF NOT private.bite_hotel_listing_ready_v1(p.id) OR NOT EXISTS(SELECT 1 FROM public.bite_property_members m WHERE m.property_id=p.id AND m.user_id=h.consent_by AND m.role='owner' AND m.active) THEN RAISE EXCEPTION 'Current owner consent and hotel readiness required' USING errcode='22023'; END IF;
   next_state:='approved_unpublished';h.reviewed_by:=actor;h.reviewed_at:=now();h.review_note:=NULL;
  ELSIF p_action='publish' AND owner AND before_state='approved_unpublished' THEN
   IF h.consent_by IS DISTINCT FROM actor OR h.reviewed_by IS NULL OR NOT private.bite_hotel_listing_ready_v1(p.id) THEN RAISE EXCEPTION 'Current consent, approval and readiness required' USING errcode='22023'; END IF;
   next_state:='published';
  ELSIF p_action='pause' AND owner AND before_state IN ('published','approved_unpublished','pending_review') THEN
   next_state:='paused';h.consent_by:=NULL;h.consent_at:=NULL;h.reviewed_by:=NULL;h.reviewed_at:=NULL;h.review_note:=NULL;
  ELSIF p_action='request_changes' AND is_admin AND before_state IN ('pending_review','approved_unpublished','published') AND length(note)>=5 THEN
   next_state:='changes_requested';h.reviewed_by:=actor;h.reviewed_at:=now();h.review_note:=note;h.consent_by:=NULL;h.consent_at:=NULL;
  ELSE RAISE EXCEPTION 'Listing action not allowed for this role or state' USING errcode='42501';
  END IF;
  INSERT INTO private.bite_hotel_publication_v1(property_id,state,revision,consent_by,consent_at,reviewed_by,reviewed_at,review_note,updated_at)
   VALUES(p.id,next_state,rev+1,h.consent_by,h.consent_at,h.reviewed_by,h.reviewed_at,h.review_note,now())
   ON CONFLICT(property_id) DO UPDATE SET state=excluded.state,revision=excluded.revision,consent_by=excluded.consent_by,
    consent_at=excluded.consent_at,reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at,review_note=excluded.review_note,updated_at=excluded.updated_at;
 ELSIF p_channel='restaurant' THEN
  IF NOT owner OR p.business_type NOT IN ('restaurant','hybrid') OR p_outlet IS NULL OR p_action NOT IN ('consent','pause') THEN RAISE EXCEPTION 'Outlet owner action required' USING errcode='42501'; END IF;
  SELECT * INTO r FROM public.restaurants WHERE id=p_outlet FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.bite_property_outlets o JOIN public.restaurant_members rm ON rm.restaurant_id=o.restaurant_id
   WHERE o.property_id=p.id AND o.restaurant_id=p_outlet AND rm.user_id=actor AND rm.role='owner') THEN RAISE EXCEPTION 'Verified outlet owner required' USING errcode='42501'; END IF;
  SELECT * INTO c FROM private.bite_restaurant_public_consent_v1 WHERE restaurant_id=p_outlet;
  rev:=coalesce(c.revision,0);
  IF p_expected<>rev THEN RAISE EXCEPTION 'Listing changed. Refresh first.' USING errcode='40001'; END IF;
  before_state:=CASE WHEN c.consent IS TRUE THEN 'consented' WHEN c.consent IS FALSE THEN 'withdrawn' ELSE 'not_recorded' END;
  next_state:=CASE WHEN p_action='consent' THEN 'consented' ELSE 'withdrawn' END;
  INSERT INTO private.bite_restaurant_public_consent_v1(restaurant_id,property_id,owner_id,consent,revision,updated_at)
   VALUES(p_outlet,p.id,actor,p_action='consent',rev+1,now())
   ON CONFLICT(restaurant_id) DO UPDATE SET property_id=excluded.property_id,owner_id=excluded.owner_id,consent=excluded.consent,revision=excluded.revision,updated_at=excluded.updated_at;
  IF p_action='pause' AND r.is_published THEN UPDATE public.restaurants SET is_published=false,updated_at=now() WHERE id=p_outlet; END IF;
 ELSE RAISE EXCEPTION 'Invalid channel' USING errcode='22023';
 END IF;
 INSERT INTO private.bite_public_presence_events_v1(property_id,restaurant_id,channel,actor_id,action,revision,previous_state,next_state,note)
 VALUES(p.id,p_outlet,p_channel,actor,p_action,rev+1,before_state,next_state,nullif(note,''));
 RETURN jsonb_build_object('state',next_state,'revision',rev+1,'property_id',p.id,'channel',p_channel);
END $f$;
REVOKE ALL ON FUNCTION private.bite_property_public_presence_v1(uuid),private.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_property_public_presence_v1(uuid),private.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text) TO authenticated;
CREATE FUNCTION public.bite_property_public_presence_v1(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_property_public_presence_v1(p_property) $f$;
CREATE FUNCTION public.bite_property_listing_command_v1(p_property uuid,p_channel text,p_outlet uuid,p_action text,p_expected integer,p_note text)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_property_listing_command_v1(p_property,p_channel,p_outlet,p_action,p_expected,p_note) $f$;
REVOKE ALL ON FUNCTION public.bite_property_public_presence_v1(uuid),public.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_property_public_presence_v1(uuid),public.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text) TO authenticated;

-- Exact reviewed delta 18.
-- Recovery-gated candidate; install after property_public_presence_candidate.sql.
-- Common public projection; only owner/admin can inspect unpublished offers.
CREATE FUNCTION private.bite_stay_offer_projection_v1(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer,p_preview boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $f$
BEGIN
 IF p_preview IS NULL OR (p_preview AND p_property IS NULL) OR p_departure-p_arrival IS NULL OR p_departure-p_arrival NOT BETWEEN 1 AND 30 OR p_adults IS NULL OR p_adults NOT BETWEEN 1 AND 20 OR p_children IS NULL OR p_children NOT BETWEEN 0 AND 20 THEN
 RAISE EXCEPTION 'Choose dates for 1–30 nights and valid guest counts' USING errcode='22023'; END IF;
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(offers) ORDER BY offers.name,offers.property_id,offers.room_type) FROM (
 SELECT p.id AS property_id,p.name,p.address,o.room_type,o.nightly_rate
 FROM private.bite_public_room_types o JOIN public.bite_properties p ON p.id=o.property_id
 WHERE (p_property IS NULL OR p.id=p_property)
 AND p.capabilities @> array['hotel_rooms','reservations','guest_register']::text[]
 AND CASE WHEN p_preview THEN private.bite_hotel_listing_ready_v1(p.id) ELSE private.bite_hotel_public_listing_enabled_v1(p.id) END
 AND p_arrival BETWEEN (now() AT TIME ZONE p.timezone)::date AND (now() AT TIME ZONE p.timezone)::date+365
 AND EXISTS(SELECT 1 FROM private.bite_public_free_rooms(p,o.room_type,p_arrival,p_departure,p_adults,p_children))
 ORDER BY p.name,p.id,o.room_type LIMIT 100
 ) offers),'[]'::jsonb);
END $f$;
REVOKE ALL ON FUNCTION private.bite_stay_offer_projection_v1(uuid,date,date,integer,integer,boolean) FROM PUBLIC,anon,authenticated;
DO $p$ DECLARE original text; BEGIN
 SELECT pg_get_functiondef('private.bite_public_stay_availability(date,date,integer,integer)'::regprocedure) INTO original;
 IF position('private.bite_hotel_public_listing_enabled_v1(p.id)' in original)=0 OR position('private.bite_public_free_rooms(p,o.room_type,p_arrival,p_departure,p_adults,p_children)' in original)=0 OR position('order by p.name,p.id,o.room_type limit 100' in original)=0 THEN RAISE EXCEPTION 'Public search compatibility changed'; END IF;
END $p$;
CREATE OR REPLACE FUNCTION private.bite_public_stay_availability(p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
BEGIN RETURN private.bite_stay_offer_projection_v1(NULL,p_arrival,p_departure,p_adults,p_children,false); END $f$;
CREATE FUNCTION private.bite_public_target_stay_offers_v1(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
BEGIN IF p_property IS NULL THEN RAISE EXCEPTION 'Choose a hotel' USING errcode='22023'; END IF;
 RETURN private.bite_stay_offer_projection_v1(p_property,p_arrival,p_departure,p_adults,p_children,false); END $f$;
CREATE FUNCTION private.bite_owner_stay_preview_v1(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 IF auth.uid() IS NULL OR NOT (coalesce(public.is_platform_admin(),false) OR coalesce(private.bite_property_role(p_property)='owner',false)) THEN RAISE EXCEPTION 'Hotel preview access denied' USING errcode='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bite_properties p WHERE p.id=p_property AND p.business_type IN ('hotel','hybrid')) THEN RAISE EXCEPTION 'Hotel preview unavailable' USING errcode='22023'; END IF;
 RETURN jsonb_build_object('version',1,'property_id',p_property,'published',private.bite_hotel_public_listing_enabled_v1(p_property),'offers',private.bite_stay_offer_projection_v1(p_property,p_arrival,p_departure,p_adults,p_children,true));
END $f$;
REVOKE ALL ON FUNCTION private.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer),private.bite_owner_stay_preview_v1(uuid,date,date,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_owner_stay_preview_v1(uuid,date,date,integer,integer) TO authenticated;
-- PostgreSQL 17 pre-bound SQL bodies resolve the narrowly granted private
-- functions at installation. Anonymous execution does not require USAGE on
-- the private schema, nor a public SECURITY DEFINER function.
CREATE OR REPLACE FUNCTION public.bite_public_stay_availability(p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
RETURN private.bite_public_stay_availability(p_arrival,p_departure,p_adults,p_children);
REVOKE ALL ON FUNCTION public.bite_public_stay_availability(date,date,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_public_stay_availability(date,date,integer,integer) TO anon,authenticated;
CREATE FUNCTION public.bite_public_target_stay_offers_v1(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
RETURN private.bite_public_target_stay_offers_v1(p_property,p_arrival,p_departure,p_adults,p_children);
CREATE FUNCTION public.bite_owner_stay_preview_v1(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_owner_stay_preview_v1(p_property,p_arrival,p_departure,p_adults,p_children) $f$;
REVOKE ALL ON FUNCTION public.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer),public.bite_owner_stay_preview_v1(uuid,date,date,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_owner_stay_preview_v1(uuid,date,date,integer,integer) TO authenticated;
-- Same-name matching is review-only: never link, assign an owner, or publish automatically.
CREATE FUNCTION private.bite_admin_outlet_mapping_review_v1(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
DECLARE p public.bite_properties;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.is_platform_admin(),false) THEN RAISE EXCEPTION 'Super Admin required' USING errcode='42501'; END IF;
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=p_property;
 IF p.business_type NOT IN ('restaurant','hybrid') THEN RAISE EXCEPTION 'Restaurant mapping not applicable' USING errcode='22023'; END IF;
 RETURN jsonb_build_object('version',1,'property_id',p.id,'outlet_count',(SELECT count(*) FROM public.bite_property_outlets WHERE property_id=p.id),
 'candidates',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.name,t.id) FROM (
 SELECT r.id,r.name,EXISTS(SELECT 1 FROM public.bite_property_outlets o WHERE o.restaurant_id=r.id) AS already_linked,
 EXISTS(SELECT 1 FROM public.bite_property_members m JOIN public.restaurant_members rm ON rm.restaurant_id=r.id AND rm.user_id=m.user_id AND rm.role='owner' WHERE m.property_id=p.id AND m.active AND m.role='owner') AS shared_active_owner
 FROM public.restaurants r WHERE lower(btrim(r.name))=lower(btrim(p.name)) ORDER BY r.name,r.id LIMIT 25
 ) t),'[]'::jsonb));
END $f$;
REVOKE ALL ON FUNCTION private.bite_admin_outlet_mapping_review_v1(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_admin_outlet_mapping_review_v1(uuid) TO authenticated;
CREATE FUNCTION public.bite_admin_outlet_mapping_review_v1(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_admin_outlet_mapping_review_v1(p_property) $f$;
REVOKE ALL ON FUNCTION public.bite_admin_outlet_mapping_review_v1(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_admin_outlet_mapping_review_v1(uuid) TO authenticated;

-- Narrow ALL source privileges before commit. Customer/admin accounts remain unmapped.
REVOKE ALL ON FUNCTION private.bite_public_stay_availability(date,date,integer,integer),
private.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric),
private.bite_customer_stay_requests(),
private.bite_customer_withdraw_stay_request(uuid),
private.bite_owner_stay_requests(uuid),
private.bite_owner_publish_room_type(uuid,text,numeric),
private.bite_owner_decide_stay_request(uuid,uuid,boolean),
private.bite_admin_property_directory_v1(text,text,integer),
private.bite_property_public_presence_v1(uuid),
private.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text),
private.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer),
private.bite_owner_stay_preview_v1(uuid,date,date,integer,integer),
private.bite_admin_outlet_mapping_review_v1(uuid),
public.bite_public_stay_availability(date,date,integer,integer),
public.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric),
public.bite_customer_stay_requests(),
public.bite_customer_withdraw_stay_request(uuid),
public.bite_owner_stay_requests(uuid),
public.bite_owner_publish_room_type(uuid,text,numeric),
public.bite_owner_decide_stay_request(uuid,uuid,boolean),
public.bite_admin_property_directory_v1(text,text,integer),
public.bite_property_public_presence_v1(uuid),
public.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text),
public.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer),
public.bite_owner_stay_preview_v1(uuid,date,date,integer,integer),
public.bite_admin_outlet_mapping_review_v1(uuid),
private.bite_public_free_rooms(public.bite_properties,text,date,date,integer,integer),
private.bite_hotel_listing_ready_v1(uuid),
private.bite_hotel_public_listing_enabled_v1(uuid),
private.bite_food_consent_valid_v1(uuid),
private.bite_food_owner_pause_allowed_v1(uuid),
private.bite_guard_new_food_publication_v1(),
private.bite_stay_offer_projection_v1(uuid,date,date,integer,integer,boolean),
public.guard_restaurant_approval_fields(),
public.guard_restaurant_publication() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON TABLE private.bite_public_room_types,private.bite_customer_stay_requests,private.bite_hotel_publication_v1,private.bite_restaurant_public_consent_v1,private.bite_public_presence_events_v1 FROM PUBLIC,anon,authenticated,service_role;
-- Existing restaurant rows are not changed. Public read contracts use the exact
-- pre-bound SQL wrappers and consent-gated canonical projections.
GRANT EXECUTE ON FUNCTION public.bite_public_stay_availability(date,date,integer,integer),
 private.bite_public_stay_availability(date,date,integer,integer),
 public.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer),
 private.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer) TO anon,authenticated;
-- Owner scoped staging adapter: no Admin elevation, no public publish or Customer requests.
CREATE FUNCTION bite_partner_stage_private.website_listing_scope(p_property uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 IF coalesce(public.is_platform_admin(),false) THEN RAISE EXCEPTION 'Separate Admin identity required' USING errcode='42501'; END IF;
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_room_type(p_property uuid,p_room_type text,p_nightly_rate numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_listing_scope(p_property);
 PERFORM private.bite_owner_publish_room_type(p_property,p_room_type,p_nightly_rate);
 RETURN;
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_listing_presence(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_listing_scope(p_property);
 RETURN private.bite_property_public_presence_v1(p_property);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_listing_preview(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_listing_scope(p_property);
 RETURN private.bite_owner_stay_preview_v1(p_property,p_arrival,p_departure,p_adults,p_children);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_listing_command(p_property uuid,p_channel text,p_outlet uuid,p_action text,p_expected integer,p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_listing_scope(p_property);
 IF p_channel IS DISTINCT FROM 'hotel' OR p_outlet IS NOT NULL OR p_action IS NULL OR p_action NOT IN ('submit','pause') THEN
  RAISE EXCEPTION 'Only Owner submit or pause in closed staging' USING errcode='42501';
 END IF;
 RETURN private.bite_property_listing_command_v1(p_property,p_channel,p_outlet,p_action,p_expected,p_note);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_listing_requests(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_listing_scope(p_property);
 RETURN private.bite_owner_stay_requests(p_property);
END $s$;
-- Staging-only canonical profile config branch, preserving property type,
-- enabled capabilities and tax profile. No existing table grants.
DO $patch$
DECLARE target regprocedure:='bite_partner_stage_private.website_reservation_command(uuid,text,jsonb,uuid)'::regprocedure; orig text:=pg_get_functiondef(target);
 anchor text:=$a$p_action NOT IN ('room_save','guest_save','reserve','cancel')$a$;
 replace_with text:=$b$p_action NOT IN ('room_save','guest_save','reserve','cancel','config')$b$;
 anchor2 text:=$a$ IF p_action='room_save' AND EXISTS$a$;
 replace2 text:=$b$ IF p_action='config' THEN
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_payload) k WHERE k NOT IN ('name','address','phone','business_type','capabilities','tax_profile'))
  OR NOT EXISTS(SELECT 1 FROM public.bite_properties p WHERE p.id=p_property AND p.business_type='hotel' AND p_payload->>'business_type'='hotel'
    AND jsonb_typeof(p_payload->'capabilities')='array' AND to_jsonb(p.capabilities)=p_payload->'capabilities'
    AND p.tax_profile IS NOT DISTINCT FROM p_payload->'tax_profile')
  OR length(btrim(coalesce(p_payload->>'name',''))) NOT BETWEEN 1 AND 120
  OR length(btrim(coalesce(p_payload->>'address',''))) NOT BETWEEN 3 AND 500
  OR length(coalesce(p_payload->>'phone',''))>20 THEN
   RAISE EXCEPTION 'Only scoped hotel identity configuration is available' USING errcode='22023';
  END IF;
 ELSIF p_action='room_save' AND EXISTS$b$;
BEGIN
 IF array_length(string_to_array(orig,anchor),1)<>2 OR array_length(string_to_array(orig,anchor2),1)<>2 THEN RAISE EXCEPTION 'Staging reservation adapter changed'; END IF;
 EXECUTE replace(replace(orig,anchor,replace_with),anchor2,replace2);
END $patch$;
CREATE OR REPLACE FUNCTION public.bite_owner_publish_room_type(p_property uuid,p_room_type text,p_nightly_rate numeric)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_room_type(p_property,p_room_type,p_nightly_rate) $s$;
CREATE OR REPLACE FUNCTION public.bite_property_public_presence_v1(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_listing_presence(p_property) $s$;
CREATE OR REPLACE FUNCTION public.bite_owner_stay_preview_v1(p_property uuid,p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_listing_preview(p_property,p_arrival,p_departure,p_adults,p_children) $s$;
CREATE OR REPLACE FUNCTION public.bite_property_listing_command_v1(p_property uuid,p_channel text,p_outlet uuid,p_action text,p_expected integer,p_note text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_listing_command(p_property,p_channel,p_outlet,p_action,p_expected,p_note) $s$;
CREATE OR REPLACE FUNCTION public.bite_owner_stay_requests(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_listing_requests(p_property) $s$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_listing_scope(uuid),bite_partner_stage_private.website_room_type(uuid,text,numeric),bite_partner_stage_private.website_listing_presence(uuid),bite_partner_stage_private.website_listing_preview(uuid,date,date,integer,integer),bite_partner_stage_private.website_listing_command(uuid,text,uuid,text,integer,text),bite_partner_stage_private.website_listing_requests(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_room_type(uuid,text,numeric),bite_partner_stage_private.website_listing_presence(uuid),bite_partner_stage_private.website_listing_preview(uuid,date,date,integer,integer),bite_partner_stage_private.website_listing_command(uuid,text,uuid,text,integer,text),bite_partner_stage_private.website_listing_requests(uuid),
 public.bite_owner_publish_room_type(uuid,text,numeric),public.bite_property_public_presence_v1(uuid),public.bite_owner_stay_preview_v1(uuid,date,date,integer,integer),public.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text),public.bite_owner_stay_requests(uuid) TO authenticated;
-- Real hosted SQL boundary verification, rollback only, no actual consent or listing.
DO $verify$
DECLARE actor uuid; sid uuid; claims jsonb; pid uuid; rid uuid; scope uuid:=gen_random_uuid(); d date:=(now() AT TIME ZONE 'Asia/Kolkata')::date+3; props jsonb; caps jsonb; tax jsonb; v jsonb; preview jsonb; own_requests jsonb; p_name text:='ROLLBACK ONLY - listing verification';
BEGIN
 SELECT i.user_id,s.id INTO STRICT actor,sid FROM bite_partner_stage_private.website_owner_identity i
 JOIN LATERAL(SELECT a.id FROM auth.sessions a WHERE a.user_id=i.user_id AND (a.not_after IS NULL OR a.not_after>now()) ORDER BY a.created_at DESC LIMIT 1)s ON true;
 BEGIN
  claims:=jsonb_build_object('sub',actor::text,'role','authenticated','session_id',sid::text,'exp',floor(extract(epoch FROM now()+interval '5 minutes')));
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  PERFORM set_config('request.jwt.claim',claims::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT public.bite_create_property(p_name,'hotel',gen_random_uuid()) INTO pid;
  EXECUTE 'SET LOCAL ROLE NONE';
  SELECT to_jsonb(p.capabilities),p.tax_profile INTO STRICT caps,tax FROM public.bite_properties p WHERE p.id=pid;
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.bite_property_command(pid,'config',jsonb_build_object('name',p_name,'address','QA rollback address','phone','','business_type','hotel','capabilities',caps,'tax_profile',tax),gen_random_uuid());
  SELECT (public.bite_property_command(pid,'room_save',jsonb_build_object('number','QA-L1','room_type','QA Preview','nightly_rate',100,'adults',2,'children',1),gen_random_uuid())->>'id')::uuid INTO rid;
  PERFORM public.bite_owner_publish_room_type(pid,'QA Preview',100);
  SELECT public.bite_property_public_presence_v1(pid) INTO v;
  IF v->'hotel'->>'state' IS DISTINCT FROM 'draft' OR v->'hotel'->>'ready' IS DISTINCT FROM 'true' OR v->'hotel'->>'published_eligible' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Private draft readiness mismatch'; END IF;
  SELECT public.bite_owner_stay_preview_v1(pid,d,d+1,1,0) INTO preview;
  IF preview->>'published' IS DISTINCT FROM 'false' OR jsonb_array_length(preview->'offers')<>1 THEN RAISE EXCEPTION 'Owner preview failed'; END IF;
  SELECT public.bite_public_stay_availability(d,d+1,1,0) INTO v;
  IF v IS DISTINCT FROM '[]'::jsonb OR public.bite_public_target_stay_offers_v1(pid,d,d+1,1,0) IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Unpublished hotel leaked'; END IF;
  SELECT public.bite_property_listing_command_v1(pid,'hotel',NULL,'submit',0,'ROLLBACK ONLY') INTO v;
  IF v->>'state' IS DISTINCT FROM 'pending_review' OR v->>'revision' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'Scoped submit failed'; END IF;
  BEGIN PERFORM public.bite_property_listing_command_v1(pid,'hotel',NULL,'approve',1,''); RAISE EXCEPTION 'Owner approval unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.bite_property_listing_command_v1(pid,'hotel',NULL,'publish',1,''); RAISE EXCEPTION 'Owner publication unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.bite_admin_property_directory_v1('all','',0); RAISE EXCEPTION 'Admin directory exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.bite_owner_stay_preview_v1(scope,d,d+1,1,0); RAISE EXCEPTION 'Unknown property leaked'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SELECT public.bite_owner_stay_requests(pid) INTO own_requests;
  IF own_requests->'requests' IS DISTINCT FROM '[]'::jsonb OR jsonb_array_length(own_requests->'room_types')<>1 THEN RAISE EXCEPTION 'Unexpected request rows'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_set(claims,'{session_id}',to_jsonb(scope::text))::text,true);
  PERFORM set_config('request.jwt.claim',jsonb_set(claims,'{session_id}',to_jsonb(scope::text))::text,true);
  BEGIN PERFORM public.bite_property_public_presence_v1(pid); RAISE EXCEPTION 'Wrong session accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'SET LOCAL ROLE NONE';
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
  PERFORM set_config('request.jwt.claim','{"role":"anon"}',true);
  EXECUTE 'SET LOCAL ROLE anon';
  IF public.bite_public_stay_availability(d,d+1,1,0) IS DISTINCT FROM '[]'::jsonb OR public.bite_public_target_stay_offers_v1(pid,d,d+1,1,0) IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Anonymous unpublished data leak'; END IF;
  BEGIN PERFORM public.bite_property_public_presence_v1(pid); RAISE EXCEPTION 'Anon private presence exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'SET LOCAL ROLE NONE';
  IF (SELECT count(*) FROM private.bite_hotel_publication_v1 WHERE property_id=pid AND state='pending_review')<>1 OR EXISTS(SELECT 1 FROM private.bite_customer_stay_requests) THEN RAISE EXCEPTION 'Canonical listing state mismatch'; END IF;
  RAISE EXCEPTION USING ERRCODE='BX003',MESSAGE='Rollback-only listing boundary verified';
 EXCEPTION WHEN SQLSTATE 'BX003' THEN NULL;
 END;
END $verify$;
DO $post$
DECLARE t text;r text;
BEGIN
 IF EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_rooms)
 OR EXISTS(SELECT 1 FROM public.bite_property_commands) OR EXISTS(SELECT 1 FROM public.bite_property_audit)
 OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published)
 OR (SELECT count(*) FROM public.restaurants)<>1 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR has_function_privilege('authenticated','public.bite_admin_property_directory_v1(text,text,integer)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_owner_decide_stay_request(uuid,uuid,boolean)','EXECUTE')
 OR NOT has_function_privilege('anon','public.bite_public_stay_availability(date,date,integer,integer)','EXECUTE')
 OR has_schema_privilege('authenticated','private','USAGE')
 THEN RAISE EXCEPTION 'Unexpected publication or access state'; END IF;
 FOREACH t IN ARRAY ARRAY['private.bite_public_room_types','private.bite_customer_stay_requests','private.bite_hotel_publication_v1','private.bite_restaurant_public_consent_v1','private.bite_public_presence_events_v1'] LOOP
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=t::regclass) THEN RAISE EXCEPTION 'RLS disabled'; END IF;
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Unexpected private ACL'; END IF;
  END LOOP;
  EXECUTE format('SELECT count(*) FROM %s',t);
 END LOOP;
 IF EXISTS(SELECT 1 FROM private.bite_public_room_types) OR EXISTS(SELECT 1 FROM private.bite_customer_stay_requests)
 OR EXISTS(SELECT 1 FROM private.bite_hotel_publication_v1) OR EXISTS(SELECT 1 FROM private.bite_restaurant_public_consent_v1) OR EXISTS(SELECT 1 FROM private.bite_public_presence_events_v1) THEN RAISE EXCEPTION 'Verification rows persisted'; END IF;
END $post$;
COMMIT;
