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
CREATE FUNCTION public.is_platform_admin() RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $f$ SELECT auth.uid()='11111111-1111-4111-8111-111111111111'::uuid $f$;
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

-- Use actual production registration and support routine bodies; reduced synthetic tables only.
ALTER TABLE public.bite_properties ALTER COLUMN id SET DEFAULT gen_random_uuid(), ADD COLUMN business_id uuid, ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.bite_property_outlets ADD UNIQUE(restaurant_id);
CREATE TABLE public.bite_businesses(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid UNIQUE,name text);
CREATE TABLE public.bite_property_audit(property_id uuid,actor_id uuid,action text,entity_id uuid,request_id uuid);
CREATE TABLE public.owner_support_tickets(id uuid PRIMARY KEY,property_id uuid,restaurant_id uuid,owner_id uuid NOT NULL,category text NOT NULL,subject text NOT NULL,message text NOT NULL,status text NOT NULL DEFAULT 'Open',admin_response text,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.owner_support_ticket_events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,ticket_id uuid,event_kind text,previous_status text,status text,response text,actor_id uuid,actor_role text,occurred_at timestamptz DEFAULT clock_timestamp());
CREATE FUNCTION private.bite_staff_permissions(uuid) RETURNS text[] LANGUAGE sql STABLE SET search_path='' AS $f$ SELECT ARRAY[]::text[] $f$;
CREATE OR REPLACE FUNCTION private.append_owner_support_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare admin boolean:=public.is_platform_admin();begin
 if auth.uid()is null then raise exception 'Authenticated support actor required'using errcode='42501';end if;
 if tg_op='INSERT'then
  if not private.bite_support_scope_owner(new.property_id,new.restaurant_id,new.owner_id)then raise exception 'Invalid support requester'using errcode='42501';end if;
  insert into public.owner_support_ticket_events(ticket_id,event_kind,status,response,actor_id,actor_role)values(new.id,'Opened',new.status,null,auth.uid(),'owner');
 elsif tg_op='UPDATE'then
  if not admin and not(private.bite_support_scope_owner(old.property_id,old.restaurant_id,old.owner_id)
   and new.owner_id=old.owner_id and new.restaurant_id is not distinct from old.restaurant_id and new.property_id is not distinct from old.property_id
   and new.admin_response is not distinct from old.admin_response and(new.status=old.status or new.status in('Open','Resolved')))then raise exception 'Support status change not authorized'using errcode='42501';end if;
  if(old.status,old.admin_response)is distinct from(new.status,new.admin_response)then
   insert into public.owner_support_ticket_events(ticket_id,event_kind,previous_status,status,response,actor_id,actor_role)
   values(new.id,'Updated',old.status,new.status,case when admin then new.admin_response else null end,auth.uid(),case when admin then 'platform_admin'else 'owner'end);
  end if;
 end if;return new;
end$function$
;
CREATE OR REPLACE FUNCTION private.bite_staff_can(p_property uuid, p_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select auth.uid() is not null and coalesce(private.bite_property_role(p_property)='owner' or
 (private.bite_property_role(p_property) is not null and p_permission=any(private.bite_staff_permissions(p_property))),false)
$function$
;
CREATE OR REPLACE FUNCTION private.bite_can(p_property uuid, p_capability text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select case when p_capability='manage_modules' then private.bite_property_role(p_property)='owner'
 when p_capability='membership' then private.bite_property_role(p_property) is not null
 else p_capability=any(p.capabilities) and private.bite_staff_can(p_property,p_capability) end
 from public.bite_properties p where p.id=p_property),false)
$function$
;
CREATE OR REPLACE FUNCTION public.bite_create_owner_support_ticket(p_property uuid, p_restaurant uuid, p_category text, p_subject text, p_message text, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare prior public.owner_support_tickets;begin
 if p_property is null or not private.bite_support_scope_owner(p_property,p_restaurant,auth.uid())then raise exception 'Active property Owner and linked outlet Owner required'using errcode='42501';end if;
 perform 1 from public.bite_properties where id=p_property for update;
 if not private.bite_support_scope_owner(p_property,p_restaurant,auth.uid())then raise exception 'Support permission changed'using errcode='42501';end if;
 if p_request is null or p_category is null or p_category not in('Orders','POS','Accounts','Hotel','Technical','Other')or p_subject is null or length(btrim(p_subject))not between 3 and 120 or p_message is null or length(btrim(p_message))not between 5 and 2000 then raise exception 'Ticket category, subject, message and request ID required';end if;
 select * into prior from public.owner_support_tickets where id=p_request;
 if found then
  if prior.owner_id<>auth.uid()or prior.property_id is distinct from p_property or prior.restaurant_id is distinct from p_restaurant or prior.category<>p_category or prior.subject<>btrim(p_subject)or prior.message<>btrim(p_message)then raise exception 'Ticket request already used for other details';end if;
  return jsonb_build_object('id',prior.id,'status',prior.status,'updated_at',prior.updated_at,'replayed',true);
 end if;
 insert into public.owner_support_tickets(id,property_id,restaurant_id,owner_id,category,subject,message)values(p_request,p_property,p_restaurant,auth.uid(),p_category,btrim(p_subject),btrim(p_message))returning * into prior;
 return jsonb_build_object('id',prior.id,'status',prior.status,'updated_at',prior.updated_at,'replayed',false);
end$function$
;
CREATE OR REPLACE FUNCTION private.bite_create_property(p_name text, p_type text, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b uuid; existing uuid; p uuid;
begin
 if auth.uid() is null or public.is_platform_admin() then raise exception 'Owner login required' using errcode='42501'; end if;
 if p_type not in ('restaurant','hotel','hybrid') or p_request is null or length(trim(p_name)) not between 1 and 120 then raise exception 'Valid property name and type required'; end if;
 insert into public.bite_businesses(owner_id,name) values(auth.uid(),trim(p_name)) on conflict(owner_id) do nothing;
 select id into b from public.bite_businesses where owner_id=auth.uid() for update;
 select entity_id into existing from public.bite_property_audit where actor_id=auth.uid() and request_id=p_request and action='create_property';
 if existing is not null then
  if not exists(select 1 from public.bite_properties where id=existing and name=trim(p_name) and business_type=p_type) then raise exception 'Request ID reused with different property'; end if;
  return existing;
 end if;
 insert into public.bite_properties(business_id,name,business_type,capabilities) values(b,trim(p_name),p_type,private.bite_default_capabilities(p_type)) returning id into p;
 insert into public.bite_property_members values(p,auth.uid(),'owner',true);
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id) values(p,auth.uid(),'create_property',p,p_request);
 return p;
end $function$
;
CREATE OR REPLACE FUNCTION private.bite_default_capabilities(p_type text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select array['expenses','staff_management','reporting']::text[] ||
 case when p_type in ('hotel','hybrid') then array['hotel_rooms','guest_register','reservations','folios','housekeeping','hotel_incidentals'] else '{}'::text[] end ||
 case when p_type in ('restaurant','hybrid') then array['restaurant_pos','restaurant_menu','dine_in','takeaway','online_food_orders','inventory'] else '{}'::text[] end ||
 case when p_type='hybrid' then array['room_service','charge_to_room'] else '{}'::text[] end
$function$
;

CREATE OR REPLACE FUNCTION private.bite_support_scope_owner(p_property uuid, p_restaurant uuid, p_owner uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select auth.uid()is not null and auth.uid()=p_owner and not public.is_platform_admin()and
 case when p_property is null then p_restaurant is not null and public.has_restaurant_role(p_restaurant,array['owner'])
 else private.bite_can(p_property,'manage_modules')and(p_restaurant is null or(public.has_restaurant_role(p_restaurant,array['owner'])and exists(select 1 from public.bite_property_outlets where property_id=p_property and restaurant_id=p_restaurant)))end
$function$
;
CREATE OR REPLACE FUNCTION public.has_restaurant_role(target_restaurant uuid, allowed_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT NOT public.is_platform_admin()
     AND EXISTS (
       SELECT 1 FROM public.restaurant_members rm
       WHERE rm.restaurant_id = target_restaurant
         AND rm.user_id = (SELECT auth.uid())
         AND rm.role = ANY(allowed_roles)
     );
$function$
;
CREATE TRIGGER owner_support_event AFTER INSERT OR UPDATE ON public.owner_support_tickets FOR EACH ROW EXECUTE FUNCTION private.append_owner_support_event();
ALTER TABLE public.owner_support_tickets ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.owner_support_tickets TO authenticated;
CREATE POLICY support_read ON public.owner_support_tickets FOR SELECT TO authenticated USING(public.is_platform_admin() OR private.bite_support_scope_owner(property_id,restaurant_id,owner_id));
CREATE FUNCTION public.bite_create_property(p_name text,p_type text,p_request uuid) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_create_property(p_name,p_type,p_request) $f$;
GRANT EXECUTE ON FUNCTION public.bite_create_property(text,text,uuid),private.bite_create_property(text,text,uuid) TO authenticated;
\ir ../docs/sql/universal_property_directory_candidate.sql
\ir ../docs/sql/property_public_presence_candidate.sql
\ir ../docs/sql/owner_outlet_claim_candidate.sql
SELECT pg_temp.ok(NOT has_function_privilege('anon','public.bite_request_outlet_claim_v1(uuid,uuid)','execute'),'anonymous claim denied');
SELECT pg_temp.ok(NOT has_function_privilege('anon','public.bite_outlet_claim_status_v1(uuid)','execute'),'anonymous status denied');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
SELECT set_config('test.restaurant',public.bite_create_property('Synthetic registered restaurant','restaurant','aaaaaaaa-0000-4000-8000-000000000001')::text,true);
SELECT set_config('test.hotel',public.bite_create_property('Synthetic registered hotel','hotel','aaaaaaaa-0000-4000-8000-000000000002')::text,true);
SELECT set_config('test.hybrid',public.bite_create_property('Synthetic registered hybrid','hybrid','aaaaaaaa-0000-4000-8000-000000000003')::text,true);
SELECT pg_temp.ok(public.bite_create_property('Synthetic registered restaurant','restaurant','aaaaaaaa-0000-4000-8000-000000000001')::text=current_setting('test.restaurant'),'actual registration retry same property');
SELECT pg_temp.ok(public.bite_property_public_presence_v1(current_setting('test.restaurant')::uuid)->'restaurants'='[]'::jsonb,'new restaurant has no invented outlet');
SELECT pg_temp.ok(public.bite_property_public_presence_v1(current_setting('test.hotel')::uuid)#>>'{hotel,state}'='draft','new hotel draft');
SELECT pg_temp.ok(public.bite_property_public_presence_v1(current_setting('test.hybrid')::uuid)#>>'{hotel,state}'='draft','new hybrid draft');
SELECT pg_temp.denied($q$SELECT public.bite_request_outlet_claim_v1(current_setting('test.hotel')::uuid,gen_random_uuid())$q$,'22023');
SELECT pg_temp.ok(public.bite_outlet_claim_status_v1(current_setting('test.restaurant')::uuid)->>'ticket_id' IS NULL,'initial claim empty');
SELECT set_config('test.ticket',public.bite_request_outlet_claim_v1(current_setting('test.restaurant')::uuid,'bbbbbbbb-0000-4000-8000-000000000001')->>'ticket_id',true);
SELECT pg_temp.ok(public.bite_request_outlet_claim_v1(current_setting('test.restaurant')::uuid,'bbbbbbbb-0000-4000-8000-000000000001')->>'ticket_id'=current_setting('test.ticket'),'same key replay');
SELECT pg_temp.ok(public.bite_request_outlet_claim_v1(current_setting('test.restaurant')::uuid,'bbbbbbbb-0000-4000-8000-000000000002')->>'ticket_id'=current_setting('test.ticket'),'fresh key reuses open claim');
SELECT pg_temp.ok(public.bite_outlet_claim_status_v1(current_setting('test.restaurant')::uuid)->>'status'='Open','owner sees canonical Open support status');
SELECT pg_temp.denied($q$SELECT public.bite_request_outlet_claim_v1(current_setting('test.hybrid')::uuid,'bbbbbbbb-0000-4000-8000-000000000001')$q$,'22023');
SELECT pg_temp.ok((SELECT count(*) FROM public.owner_support_tickets)=1,'owner reads only own canonical claim');
SELECT set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
SELECT pg_temp.denied($q$SELECT public.bite_outlet_claim_status_v1(current_setting('test.restaurant')::uuid)$q$,'42501');
SELECT pg_temp.denied($q$SELECT public.bite_request_outlet_claim_v1(current_setting('test.restaurant')::uuid,gen_random_uuid())$q$,'42501');
SELECT pg_temp.ok((SELECT count(*) FROM public.owner_support_tickets)=0,'foreign user cannot read claim');
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
SELECT pg_temp.ok((public.bite_admin_property_directory_v1('all','Synthetic registered',0)->>'total_count')::int=3,'actual three registrations visible in Admin');
SELECT pg_temp.ok((SELECT count(*) FROM public.owner_support_tickets WHERE property_id=current_setting('test.restaurant')::uuid AND restaurant_id IS NULL)=1,'Admin sees property-only claim');
SELECT pg_temp.denied($q$SELECT public.bite_request_outlet_claim_v1(current_setting('test.restaurant')::uuid,gen_random_uuid())$q$,'42501');
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM public.bite_properties)=3 AND (SELECT count(*) FROM public.bite_property_audit)=3,'exactly three properties and create audit rows');
SELECT pg_temp.ok((SELECT count(*) FROM public.bite_property_members WHERE active AND role='owner')=3,'exactly three owner memberships');
SELECT pg_temp.ok((SELECT count(*) FROM public.bite_property_outlets)=0 AND (SELECT count(*) FROM public.restaurants)=0,'claim creates no outlet or restaurant');
SELECT pg_temp.ok((SELECT count(*) FROM public.owner_support_ticket_events WHERE actor_id='22222222-2222-4222-8222-222222222222' AND event_kind='Opened')=1,'claim audited once by canonical support trigger');
SELECT pg_temp.ok((SELECT count(*) FROM private.bite_public_presence_events_v1)=0,'claim not publication consent');
SET LOCAL ROLE anon;
SELECT pg_temp.ok(public.bite_public_stay_availability(current_date+1,current_date+2,2,0)='[]'::jsonb,'new registrations not public hotels');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
UPDATE public.owner_support_tickets SET status='Closed' WHERE id=current_setting('test.ticket')::uuid;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
SELECT pg_temp.ok(public.bite_outlet_claim_status_v1(current_setting('test.restaurant')::uuid)->>'status'='Closed','closed support not ownership verified');
SELECT pg_temp.ok(NOT (public.bite_outlet_claim_status_v1(current_setting('test.restaurant')::uuid)->>'linked')::boolean,'closed ticket does not map outlet');
SELECT pg_temp.ok(public.bite_request_outlet_claim_v1(current_setting('test.restaurant')::uuid,'bbbbbbbb-0000-4000-8000-000000000001')->>'status'='Closed','old key still replays closed ticket');
RESET ROLE;
SELECT 'OWNER_CLAIM_REGISTRATION_PASS' AS result;
ROLLBACK;
