-- Rollback-only isolated PostgreSQL test, never production. Original stay search/request
-- bodies from 20261202153000_customer_stay_requests.sql, fixture tables contain synthetic data only.
BEGIN;
CREATE SCHEMA private;
GRANT USAGE ON SCHEMA private TO authenticated,anon;
CREATE TABLE public.bite_properties(id uuid PRIMARY KEY,name text,address text,business_type text,capabilities text[],timezone text DEFAULT 'Asia/Kolkata',checkin_time time DEFAULT '12:00',checkout_time time DEFAULT '11:00');
CREATE TABLE public.bite_property_members(property_id uuid,user_id uuid,role text,active boolean);
CREATE TABLE public.bite_property_outlets(property_id uuid,restaurant_id uuid);
CREATE TABLE public.restaurant_members(restaurant_id uuid,user_id uuid,role text);
CREATE TABLE public.restaurants(id uuid PRIMARY KEY,name text,onboarding_status text,status text,is_published boolean,updated_at timestamptz DEFAULT now(),onboarding_reviewed_at timestamptz,onboarding_reviewed_by uuid,onboarding_rejection_reason text);
CREATE TABLE public.bite_rooms(id uuid PRIMARY KEY,property_id uuid,room_type text,number text,active boolean,housekeeping text,adults integer,children integer);
CREATE TABLE public.bite_stays(id uuid PRIMARY KEY,property_id uuid,room_id uuid,status text,arrival date,departure date,room_occupied_from timestamptz,scheduled_arrival_at timestamptz,expected_checkout_at timestamptz);
CREATE TABLE private.bite_public_room_types(property_id uuid,room_type text,nightly_rate numeric,PRIMARY KEY(property_id,room_type));
CREATE TABLE private.bite_customer_stay_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),customer_id uuid,request_id uuid,property_id uuid,room_type text,arrival date,departure date,adults integer,children integer,guest_name text,phone text,nightly_rate numeric,status text DEFAULT 'pending',created_at timestamptz DEFAULT now(),UNIQUE(customer_id,request_id));
-- Synthetic authoritative grant fixture for the canonical role-lock correction.
CREATE TABLE public.platform_admins(user_id uuid PRIMARY KEY);
INSERT INTO public.platform_admins VALUES ('11111111-1111-4111-8111-111111111111');
CREATE FUNCTION public.is_platform_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $f$ SELECT EXISTS(SELECT 1 FROM public.platform_admins WHERE user_id=auth.uid()) $f$;
CREATE OR REPLACE FUNCTION private.bite_property_role(p_property uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select m.role from public.bite_property_members m
 where m.property_id=p_property and m.user_id=(select auth.uid()) and m.active
 and not public.is_platform_admin()
$function$
;
CREATE OR REPLACE FUNCTION public.is_restaurant_public(p_restaurant_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.restaurants r
    where r.id = p_restaurant_id
      and r.is_published = true
      and r.status = 'Active'
      and r.onboarding_status = 'approved'
  );
$function$
;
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
$function$
;
CREATE TRIGGER restaurants_guard_approval_fields BEFORE UPDATE ON public.restaurants FOR EACH ROW EXECUTE FUNCTION public.guard_restaurant_approval_fields();
-- Exact legacy second guard, including its existing menu/Active validation.
CREATE TABLE public.menu_items(restaurant_id uuid,is_available boolean);
INSERT INTO public.menu_items VALUES ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',true),('cccccccc-1111-4111-8111-cccccccccccc',true);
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
CREATE TRIGGER trg_guard_restaurant_publication BEFORE INSERT OR UPDATE ON public.restaurants FOR EACH ROW EXECUTE FUNCTION public.guard_restaurant_publication();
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


CREATE FUNCTION public.bite_public_stay_availability(p_arrival date,p_departure date,p_adults integer,p_children integer) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $f$ SELECT private.bite_public_stay_availability(p_arrival,p_departure,p_adults,p_children) $f$;
CREATE FUNCTION public.bite_customer_stay_request(p_request uuid,p_property uuid,p_room_type text,p_arrival date,p_departure date,p_adults integer,p_children integer,p_guest_name text,p_phone text,p_nightly_rate numeric) RETURNS uuid LANGUAGE sql SET search_path='' AS $f$ SELECT private.bite_customer_stay_request(p_request,p_property,p_room_type,p_arrival,p_departure,p_adults,p_children,p_guest_name,p_phone,p_nightly_rate) $f$;
REVOKE ALL ON FUNCTION private.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric),public.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric),public.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric) TO authenticated;
CREATE FUNCTION pg_temp.ok(v boolean,n text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',n; END IF; END $f$;
CREATE FUNCTION pg_temp.denied(q text,code text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN IF SQLSTATE=code THEN RETURN; END IF; RAISE; END; RAISE EXCEPTION 'Expected %: %',code,q; END $f$;
INSERT INTO public.bite_properties(id,name,address,business_type,capabilities) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Hybrid A','Public address','hybrid',ARRAY['hotel_rooms','reservations','guest_register']),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Hotel B','Public address','hotel',ARRAY['hotel_rooms','reservations','guest_register']),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Food C','Public address','restaurant',ARRAY['restaurant_pos']);
INSERT INTO public.bite_property_members VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','owner',true),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','reception',true),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','44444444-4444-4444-8444-444444444444','owner',true),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','44444444-4444-4444-8444-444444444444','owner',true);
INSERT INTO public.restaurants(id,name,onboarding_status,status,is_published) VALUES
 ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa','Food A','approved','Active',false),
 ('cccccccc-1111-4111-8111-cccccccccccc','Legacy food','approved','Active',true);
INSERT INTO public.bite_property_outlets VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','cccccccc-1111-4111-8111-cccccccccccc');
INSERT INTO public.restaurant_members VALUES
 ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','owner'),
 ('cccccccc-1111-4111-8111-cccccccccccc','44444444-4444-4444-8444-444444444444','owner');
INSERT INTO public.bite_rooms VALUES
 ('aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Deluxe','101',true,'ready',2,1),
 ('bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Deluxe','101',true,'ready',2,1);
INSERT INTO private.bite_public_room_types VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Deluxe',1200),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Deluxe',1400);
SELECT pg_temp.ok(jsonb_array_length(public.bite_public_stay_availability(current_date+1,current_date+2,2,0))=2,'BEFORE: room configuration alone exposed both hotels');
\ir ../docs/sql/property_public_presence_candidate.sql
SELECT pg_temp.ok(NOT has_function_privilege('anon','public.bite_property_public_presence_v1(uuid)','execute'),'anonymous private status denied');
SELECT pg_temp.ok(NOT has_function_privilege('anon','public.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text)','execute'),'anonymous commands denied');
SELECT pg_temp.ok(NOT has_table_privilege('authenticated','private.bite_hotel_publication_v1','SELECT'),'authenticated no direct consent table access');
SET LOCAL ROLE anon;
SELECT pg_temp.ok(jsonb_array_length(public.bite_public_stay_availability(current_date+1,current_date+2,2,0))=0,'draft hotels hidden');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
SELECT pg_temp.denied($q$SELECT public.bite_property_public_presence_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$q$,'42501');
SELECT pg_temp.denied($q$SELECT public.bite_property_listing_command_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','hotel',null,'submit',0,'')$q$,'42501');
SELECT set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
SELECT pg_temp.denied($q$SELECT public.bite_property_public_presence_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$q$,'42501');
SELECT pg_temp.denied($q$SELECT public.bite_property_listing_command_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','restaurant','aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa','consent',0,'')$q$,'42501');
SELECT pg_temp.ok((public.bite_property_public_presence_v1('cccccccc-cccc-4ccc-8ccc-cccccccccccc')#>>'{restaurants,0,published}')::boolean AND NOT (public.bite_property_public_presence_v1('cccccccc-cccc-4ccc-8ccc-cccccccccccc')#>>'{restaurants,0,consent}')::boolean,'legacy published retained without inventing consent');
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
SELECT pg_temp.ok(public.bite_property_public_presence_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')#>>'{hotel,state}'='draft','owner sees draft and existing configuration separately');
SELECT pg_temp.denied($q$SELECT public.bite_property_listing_command_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','hotel',null,'publish',0,'')$q$,'42501');
SELECT pg_temp.ok(public.bite_property_listing_command_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','hotel',null,'submit',0,'')->>'state'='pending_review','owner submits hotel consent');
SELECT pg_temp.denied($q$SELECT public.bite_property_listing_command_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','hotel',null,'approve',1,'')$q$,'42501');
SELECT pg_temp.denied($q$SELECT public.bite_property_listing_command_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','hotel',null,'submit',0,'')$q$,'40001');
SELECT pg_temp.ok(jsonb_array_length(public.bite_public_stay_availability(current_date+1,current_date+2,2,0))=0,'pending review hidden');
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
SELECT pg_temp.ok(public.bite_property_listing_command_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','hotel',null,'approve',1,'')->>'state'='approved_unpublished','admin approval separate');
SELECT pg_temp.ok(jsonb_array_length(public.bite_public_stay_availability(current_date+1,current_date+2,2,0))=0,'approved hotel still hidden');
RESET ROLE;
SELECT pg_temp.denied($q$UPDATE public.restaurants SET is_published=true WHERE id='aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'$q$,'42501');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
SELECT pg_temp.ok(public.bite_property_listing_command_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','restaurant','aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa','consent',0,'')->>'state'='consented','owner food consent recorded');
SELECT pg_temp.ok(NOT (public.bite_property_public_presence_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')#>>'{restaurants,0,published}')::boolean,'food consent does not publish');
SELECT pg_temp.ok(public.bite_property_listing_command_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','hotel',null,'publish',2,'')->>'state'='published','owner publishes approved hotel');
SELECT pg_temp.ok(NOT (public.bite_property_public_presence_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')#>>'{restaurants,0,published}')::boolean,'hotel independent of food');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
UPDATE public.restaurants SET is_published=true WHERE id='aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
SET LOCAL ROLE anon;
SELECT pg_temp.ok(jsonb_array_length(public.bite_public_stay_availability(current_date+1,current_date+2,2,0))=1,'published hotel only');
SELECT pg_temp.ok((public.bite_public_stay_availability(current_date+1,current_date+2,2,0)#>>'{0,nightly_rate}')::numeric=1200,'customer exact rate');
SELECT pg_temp.ok(jsonb_array_length(public.bite_public_stay_availability(current_date+1,current_date+2,3,0))=0,'no false capacity');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',true);
SELECT pg_temp.denied($q$SELECT public.bite_customer_stay_request('11111111-2222-4222-8222-111111111111','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Deluxe',current_date+1,current_date+2,2,0,'QA Guest','9876543210',1400)$q$,'22023');
SELECT pg_temp.denied($q$SELECT public.bite_customer_stay_request('11111111-2222-4222-8222-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Deluxe',current_date+1,current_date+2,2,0,'QA Guest','9876543210',1100)$q$,'40001');
SELECT set_config('test.request_id',public.bite_customer_stay_request('11111111-2222-4222-8222-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Deluxe',current_date+1,current_date+2,2,0,'QA Guest','9876543210',1200)::text,true);
SELECT pg_temp.ok(public.bite_customer_stay_request('11111111-2222-4222-8222-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Deluxe',current_date+1,current_date+2,2,0,'QA Guest','9876543210',1200)::text=current_setting('test.request_id'),'exact request replay');
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
SELECT pg_temp.ok(public.bite_property_listing_command_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','hotel',null,'pause',3,'')->>'state'='paused','owner pause hotel');
SELECT pg_temp.ok((public.bite_property_public_presence_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')#>>'{restaurants,0,published}')::boolean,'food still published when hotel pauses');
SELECT set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',true);
SELECT pg_temp.ok(jsonb_array_length(public.bite_public_stay_availability(current_date+1,current_date+2,2,0))=0,'paused hotel hidden');
SELECT pg_temp.denied($q$SELECT public.bite_customer_stay_request('22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Deluxe',current_date+2,current_date+3,2,0,'QA Guest','9876543210',1200)$q$,'22023');
SELECT pg_temp.ok(public.bite_customer_stay_request('11111111-2222-4222-8222-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Deluxe',current_date+1,current_date+2,2,0,'QA Guest','9876543210',1200)::text=current_setting('test.request_id'),'prior request replay preserved after pause');
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
SELECT pg_temp.ok(public.bite_property_listing_command_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','restaurant','aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa','pause',1,'')->>'state'='withdrawn','owner withdraws food consent');
SELECT pg_temp.ok(NOT (public.bite_property_public_presence_v1('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')#>>'{restaurants,0,published}')::boolean,'food unpublishes atomically');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
SELECT pg_temp.denied($q$UPDATE public.restaurants SET is_published=true WHERE id='aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'$q$,'42501');
SELECT pg_temp.ok((SELECT count(*) FROM private.bite_customer_stay_requests)=1,'one durable request, no duplicate');
SELECT pg_temp.ok((SELECT count(*) FROM private.bite_public_presence_events_v1)=6,'audit every consent/approval/publish/pause action');
SELECT pg_temp.ok((SELECT count(*) FROM public.bite_stays)=0,'request not a fabricated stay');
SELECT 'PUBLIC_PRESENCE_LIFECYCLE_PASS' AS result;
ROLLBACK;
