begin;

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

commit;
