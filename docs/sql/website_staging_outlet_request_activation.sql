-- CLOSED BITE HOSTED QA STAGING ONLY. Never production or recovery.
-- Exact locked #23 claim source and canonical support creation/event dependencies.
-- Actual pending-request path only: no actual approval, linking, publication, POS sale,
-- notification, paid resource, real data or persistent synthetic records.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='120s';
SET LOCAL search_path=public,pg_catalog;
SET LOCAL check_function_bodies=true;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.website_pro_hotel_command(uuid,text,jsonb,uuid)') IS NULL
 OR (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR (SELECT count(*) FROM auth.users)<>1
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets)
 OR EXISTS(SELECT 1 FROM public.bite_outlet_applications)
 OR (SELECT count(*) FROM public.restaurants)<>1
 OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published OR (status='Active' AND onboarding_status='approved'))
 OR to_regclass('public.owner_support_tickets') IS NOT NULL
 OR to_regclass('public.owner_support_ticket_events') IS NOT NULL
 OR to_regprocedure('private.bite_outlet_claim_status_v1(uuid)') IS NOT NULL
 OR has_schema_privilege('authenticated','private','USAGE')
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.bite_outlet_applications'::regclass AND conname='bite_outlet_applications_restaurant_id_fkey' AND condeferrable AND condeferred)
 OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal AND t.tgenabled='O')<>37
 THEN RAISE EXCEPTION 'Not the exact isolated predecessor'; END IF;
END $guard$;
-- Exact minimal canonical support queue and event dependency, no screenshot or thread write surface.
CREATE TABLE "public"."owner_support_tickets" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL,
  "category" text NOT NULL,
  "subject" text NOT NULL,
  "message" text NOT NULL,
  "status" text NOT NULL,
  "admin_response" text,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."owner_support_ticket_events" (
  "id" bigint GENERATED ALWAYS AS IDENTITY (SEQUENCE NAME "public"."owner_support_ticket_events_id_seq" START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE) NOT NULL,
  "ticket_id" uuid NOT NULL,
  "event_kind" text NOT NULL,
  "previous_status" text,
  "status" text NOT NULL,
  "response" text,
  "occurred_at" timestamp with time zone NOT NULL
);
ALTER TABLE "public"."owner_support_tickets" ALTER COLUMN "owner_id" SET DEFAULT auth.uid();
ALTER TABLE "public"."owner_support_tickets" ALTER COLUMN "status" SET DEFAULT 'Open'::text;
ALTER TABLE "public"."owner_support_tickets" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."owner_support_tickets" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."owner_support_tickets" ADD CONSTRAINT "owner_support_tickets_admin_response_check" CHECK (admin_response IS NULL OR char_length(btrim(admin_response)) >= 1 AND char_length(btrim(admin_response)) <= 2000);
ALTER TABLE "public"."owner_support_tickets" ADD CONSTRAINT "owner_support_tickets_category_check" CHECK (category = ANY (ARRAY['Orders'::text, 'POS'::text, 'Accounts'::text, 'Hotel'::text, 'Technical'::text, 'Other'::text]));
ALTER TABLE "public"."owner_support_tickets" ADD CONSTRAINT "owner_support_tickets_message_check" CHECK (char_length(btrim(message)) >= 5 AND char_length(btrim(message)) <= 2000);
ALTER TABLE "public"."owner_support_tickets" ADD CONSTRAINT "owner_support_tickets_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."owner_support_tickets" ADD CONSTRAINT "owner_support_tickets_status_check" CHECK (status = ANY (ARRAY['Open'::text, 'In Progress'::text, 'Resolved'::text, 'Closed'::text]));
ALTER TABLE "public"."owner_support_tickets" ADD CONSTRAINT "owner_support_tickets_subject_check" CHECK (char_length(btrim(subject)) >= 3 AND char_length(btrim(subject)) <= 120);
ALTER TABLE "public"."owner_support_ticket_events" ALTER COLUMN "occurred_at" SET DEFAULT clock_timestamp();
ALTER TABLE "public"."owner_support_ticket_events" ADD CONSTRAINT "owner_support_ticket_events_event_kind_check" CHECK (event_kind = ANY (ARRAY['Opened'::text, 'Updated'::text]));
ALTER TABLE "public"."owner_support_ticket_events" ADD CONSTRAINT "owner_support_ticket_events_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."owner_support_ticket_events" ADD CONSTRAINT "owner_support_ticket_events_previous_status_check" CHECK (previous_status = ANY (ARRAY['Open'::text, 'In Progress'::text, 'Resolved'::text, 'Closed'::text]));
ALTER TABLE "public"."owner_support_ticket_events" ADD CONSTRAINT "owner_support_ticket_events_response_check" CHECK (response IS NULL OR char_length(btrim(response)) >= 1 AND char_length(btrim(response)) <= 2000);
ALTER TABLE "public"."owner_support_ticket_events" ADD CONSTRAINT "owner_support_ticket_events_status_check" CHECK (status = ANY (ARRAY['Open'::text, 'In Progress'::text, 'Resolved'::text, 'Closed'::text]));
CREATE INDEX owner_support_ticket_admin_queue_idx ON public.owner_support_tickets USING btree (status, created_at DESC);
CREATE INDEX owner_support_ticket_owner_scope_idx ON public.owner_support_tickets USING btree (restaurant_id, owner_id, created_at DESC);
CREATE INDEX owner_support_event_ticket_idx ON public.owner_support_ticket_events USING btree (ticket_id, id);
ALTER TABLE "public"."owner_support_tickets" ADD CONSTRAINT "owner_support_tickets_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE "public"."owner_support_tickets" ADD CONSTRAINT "owner_support_tickets_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."owner_support_ticket_events" ADD CONSTRAINT "owner_support_ticket_events_ticket_id_fkey" FOREIGN KEY (ticket_id) REFERENCES owner_support_tickets(id) ON DELETE RESTRICT;
ALTER TABLE "public"."owner_support_tickets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."owner_support_tickets" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."owner_support_ticket_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."owner_support_ticket_events" NO FORCE ROW LEVEL SECURITY;
alter table public.owner_support_ticket_events
 add column actor_id uuid references auth.users(id) on delete restrict,
 add column actor_role text check(actor_role in ('owner','platform_admin'));
alter table public.owner_support_tickets add column if not exists property_id uuid references public.bite_properties(id)on delete restrict;
alter table public.owner_support_tickets alter column restaurant_id drop not null;
alter table public.owner_support_tickets add constraint owner_support_scope_required check(restaurant_id is not null or property_id is not null);
create index owner_support_ticket_property_scope_idx on public.owner_support_tickets(property_id,owner_id,created_at desc)where property_id is not null;
create function private.bite_support_scope_owner(p_property uuid,p_restaurant uuid,p_owner uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid()is not null and auth.uid()=p_owner and not public.is_platform_admin()and
 case when p_property is null then p_restaurant is not null and public.has_restaurant_role(p_restaurant,array['owner'])
 else private.bite_can(p_property,'manage_modules')and(p_restaurant is null or(public.has_restaurant_role(p_restaurant,array['owner'])and exists(select 1 from public.bite_property_outlets where property_id=p_property and restaurant_id=p_restaurant)))end
$$;
create or replace function private.append_owner_support_event()returns trigger language plpgsql security definer set search_path=''as $$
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
end$$;
create function public.bite_create_owner_support_ticket(p_property uuid,p_restaurant uuid,p_category text,p_subject text,p_message text,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''as $$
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
end$$;
CREATE OR REPLACE FUNCTION public.owner_support_touch_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.updated_at := clock_timestamp();
  return new;
end;$function$;
CREATE TRIGGER owner_support_event_append AFTER INSERT OR UPDATE ON owner_support_tickets FOR EACH ROW EXECUTE FUNCTION private.append_owner_support_event();
CREATE TRIGGER owner_support_touch BEFORE UPDATE ON owner_support_tickets FOR EACH ROW EXECUTE FUNCTION owner_support_touch_updated_at();
-- Exact locked reviewed source #23.
-- Review-only candidate; use the existing property-scoped support queue.
-- A claim is a request for human verification, never an ownership grant or publication.
CREATE FUNCTION private.bite_outlet_claim_status_v1(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
DECLARE p public.bite_properties;t public.owner_support_tickets;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(private.bite_property_role(p_property)='owner',false) THEN RAISE EXCEPTION 'Active property Owner required' USING errcode='42501';END IF;
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=p_property;
 IF p.business_type NOT IN ('restaurant','hybrid') THEN RAISE EXCEPTION 'Outlet claim not applicable' USING errcode='22023';END IF;
 SELECT * INTO t FROM public.owner_support_tickets s WHERE s.property_id=p_property AND s.owner_id=auth.uid() AND s.restaurant_id IS NULL AND s.category='Other' AND s.subject='Existing restaurant ownership review' AND s.message='Owner requests verification of an existing restaurant outlet for this property. No mapping or publication authorized by this request.' ORDER BY (s.status IN ('Open','In Progress')) DESC,s.created_at DESC,s.id DESC LIMIT 1;
 RETURN jsonb_build_object('version',1,'property_id',p_property,'linked',EXISTS(SELECT 1 FROM public.bite_property_outlets WHERE property_id=p_property),'ticket_id',t.id,'status',t.status,'updated_at',t.updated_at);
END $f$;
CREATE FUNCTION private.bite_request_outlet_claim_v1(p_property uuid,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE p public.bite_properties;t public.owner_support_tickets;result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(private.bite_property_role(p_property)='owner',false) THEN RAISE EXCEPTION 'Active property Owner required' USING errcode='42501';END IF;
 IF p_request IS NULL THEN RAISE EXCEPTION 'Request ID required' USING errcode='22023';END IF;
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=p_property FOR UPDATE;
 IF NOT coalesce(private.bite_property_role(p_property)='owner',false) THEN RAISE EXCEPTION 'Property access changed' USING errcode='42501';END IF;
 IF p.business_type NOT IN ('restaurant','hybrid') THEN RAISE EXCEPTION 'Outlet claim not applicable' USING errcode='22023';END IF;
 -- A reused key must still refer to this exact owner, property and claim payload.
 SELECT * INTO t FROM public.owner_support_tickets WHERE id=p_request;
 IF FOUND THEN
  IF t.property_id IS DISTINCT FROM p_property OR t.owner_id IS DISTINCT FROM auth.uid() OR t.restaurant_id IS NOT NULL OR t.category<>'Other' OR t.subject<>'Existing restaurant ownership review' OR t.message<>'Owner requests verification of an existing restaurant outlet for this property. No mapping or publication authorized by this request.' THEN RAISE EXCEPTION 'Request ID already used for another operation' USING errcode='22023';END IF;
  RETURN jsonb_build_object('version',1,'property_id',p_property,'ticket_id',t.id,'status',t.status,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.bite_property_outlets WHERE property_id=p_property) THEN RAISE EXCEPTION 'Outlet already linked; use existing support' USING errcode='22023';END IF;
 SELECT * INTO t FROM public.owner_support_tickets s WHERE s.property_id=p_property AND s.owner_id=auth.uid() AND s.restaurant_id IS NULL AND s.category='Other' AND s.subject='Existing restaurant ownership review' AND s.message='Owner requests verification of an existing restaurant outlet for this property. No mapping or publication authorized by this request.' AND s.status IN ('Open','In Progress') ORDER BY s.created_at DESC,s.id DESC LIMIT 1;
 IF FOUND THEN RETURN jsonb_build_object('version',1,'property_id',p_property,'ticket_id',t.id,'status',t.status,'replayed',true);END IF;
 result:=public.bite_create_owner_support_ticket(p_property,NULL,'Other','Existing restaurant ownership review','Owner requests verification of an existing restaurant outlet for this property. No mapping or publication authorized by this request.',p_request);
 RETURN jsonb_build_object('version',1,'property_id',p_property,'ticket_id',result->>'id','status',result->>'status','replayed',false);
END $f$;
REVOKE ALL ON FUNCTION private.bite_outlet_claim_status_v1(uuid),private.bite_request_outlet_claim_v1(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_outlet_claim_status_v1(uuid),private.bite_request_outlet_claim_v1(uuid,uuid) TO authenticated;
CREATE FUNCTION public.bite_outlet_claim_status_v1(p_property uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_outlet_claim_status_v1(p_property) $f$;
CREATE FUNCTION public.bite_request_outlet_claim_v1(p_property uuid,p_request uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_request_outlet_claim_v1(p_property,p_request) $f$;
REVOKE ALL ON FUNCTION public.bite_outlet_claim_status_v1(uuid),public.bite_request_outlet_claim_v1(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_outlet_claim_status_v1(uuid),public.bite_request_outlet_claim_v1(uuid,uuid) TO authenticated;

REVOKE ALL ON TABLE public.owner_support_tickets,public.owner_support_ticket_events FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SEQUENCE public.owner_support_ticket_events_id_seq FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.bite_support_scope_owner(uuid,uuid,uuid),private.append_owner_support_event(),public.bite_create_owner_support_ticket(uuid,uuid,text,text,text,uuid),public.owner_support_touch_updated_at(),
 private.bite_outlet_claim_status_v1(uuid),private.bite_request_outlet_claim_v1(uuid,uuid),public.bite_outlet_claim_status_v1(uuid),public.bite_request_outlet_claim_v1(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Require the pre-existing confirmed Owner's live session plus active property
-- ownership. Only restaurant/hybrid properties with no outlet mapping.
CREATE FUNCTION bite_partner_stage_private.website_outlet_scope(p_property uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_owner_context();
 IF private.bite_property_role(p_property) IS DISTINCT FROM 'owner'
 OR NOT EXISTS(SELECT 1 FROM public.bite_properties p WHERE p.id=p_property AND p.business_type IN ('restaurant','hybrid') AND 'restaurant_menu'=ANY(p.capabilities))
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets WHERE property_id=p_property)
 THEN RAISE EXCEPTION 'Scoped unlinked restaurant or hybrid Owner required' USING errcode='42501'; END IF;
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_claim_status(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_outlet_scope(p_property);
 RETURN private.bite_outlet_claim_status_v1(p_property);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_claim_request(p_property uuid,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_outlet_scope(p_property);
 RETURN private.bite_request_outlet_claim_v1(p_property,p_request);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_outlet_application(p_property uuid,p_payload jsonb,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
DECLARE result jsonb; rid uuid;
BEGIN
 PERFORM bite_partner_stage_private.website_outlet_scope(p_property);
 PERFORM 1 FROM public.bite_properties WHERE id=p_property FOR UPDATE;
 PERFORM bite_partner_stage_private.website_outlet_scope(p_property);
 IF p_request IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_payload) k WHERE k NOT IN ('name','city','address','phone','contact_person'))
 OR length(btrim(coalesce(p_payload->>'name',''))) NOT BETWEEN 1 AND 120
 OR length(btrim(coalesce(p_payload->>'city',''))) NOT BETWEEN 1 AND 100
 OR length(btrim(coalesce(p_payload->>'address',''))) NOT BETWEEN 3 AND 500
 OR coalesce(p_payload->>'phone','') !~ '^[+0-9 ()-]{7,20}$'
 OR length(coalesce(p_payload->>'contact_person',''))>120
 THEN RAISE EXCEPTION 'Valid new outlet application required' USING errcode='22023'; END IF;
 -- Original property/staff command creates a distinct pending unpublished outlet.
 -- No approval or association is possible through this adapter.
 result:=private.bite_property_command(p_property,'outlet_application',p_payload,p_request);
 rid:=(result->>'id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.bite_outlet_applications a JOIN public.restaurants r ON r.id=a.restaurant_id
 JOIN public.restaurant_members m ON m.restaurant_id=r.id AND m.user_id=auth.uid() AND m.role='owner'
 WHERE a.property_id=p_property AND a.restaurant_id=rid AND a.submitted_by=auth.uid()
 AND r.onboarding_status='pending' AND r.status='Lead added' AND NOT r.is_published)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets WHERE restaurant_id=rid OR property_id=p_property)
 OR EXISTS(SELECT 1 FROM bite_partner_stage_private.website_owner_identity WHERE restaurant_id=rid)
 THEN RAISE EXCEPTION 'Pending-only outlet contract violation'; END IF;
 RETURN result;
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_application_status(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_outlet_scope(p_property);
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'status',r.onboarding_status,'published',r.is_published,'submitted_at',r.onboarding_submitted_at) ORDER BY a.created_at DESC),'[]'::jsonb)
 FROM public.bite_outlet_applications a JOIN public.restaurants r ON r.id=a.restaurant_id
 WHERE a.property_id=p_property AND a.submitted_by=auth.uid());
END $s$;
CREATE OR REPLACE FUNCTION public.bite_outlet_claim_status_v1(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_claim_status(p_property) $s$;
CREATE OR REPLACE FUNCTION public.bite_request_outlet_claim_v1(p_property uuid,p_request uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_claim_request(p_property,p_request) $s$;
CREATE FUNCTION public.bite_website_outlet_application_status(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_application_status(p_property) $s$;
-- Preserve existing hotel adapter for every other action, including its deny list.
DO $route$
DECLARE definition text:=pg_get_functiondef('public.bite_property_command(uuid,text,jsonb,uuid)'::regprocedure);
BEGIN
 IF array_length(string_to_array(definition,'SELECT bite_partner_stage_private.website_reservation_command(p_property,p_action,p_payload,p_request)'),1)<>2
 THEN RAISE EXCEPTION 'Existing hotel command route drift'; END IF;
END $route$;
CREATE OR REPLACE FUNCTION public.bite_property_command(p_property uuid,p_action text,p_payload jsonb,p_request uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$
 SELECT CASE WHEN p_action='outlet_application' THEN bite_partner_stage_private.website_outlet_application(p_property,p_payload,p_request)
 ELSE bite_partner_stage_private.website_reservation_command(p_property,p_action,p_payload,p_request) END
$s$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_outlet_scope(uuid),bite_partner_stage_private.website_claim_status(uuid),bite_partner_stage_private.website_claim_request(uuid,uuid),bite_partner_stage_private.website_outlet_application(uuid,jsonb,uuid),bite_partner_stage_private.website_application_status(uuid),
 public.bite_outlet_claim_status_v1(uuid),public.bite_request_outlet_claim_v1(uuid,uuid),public.bite_website_outlet_application_status(uuid),public.bite_property_command(uuid,text,jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_claim_status(uuid),bite_partner_stage_private.website_claim_request(uuid,uuid),bite_partner_stage_private.website_outlet_application(uuid,jsonb,uuid),bite_partner_stage_private.website_application_status(uuid),
 public.bite_outlet_claim_status_v1(uuid),public.bite_request_outlet_claim_v1(uuid,uuid),public.bite_website_outlet_application_status(uuid),public.bite_property_command(uuid,text,jsonb,uuid) TO authenticated;
-- Execute only new rollback-only request flows; never approve or publish.
DO $verify$
DECLARE actor uuid; sid uuid; claims jsonb; pid uuid; hid uuid; rid uuid; wrong uuid:=gen_random_uuid(); key uuid:=gen_random_uuid(); appkey uuid:=gen_random_uuid(); v jsonb; again jsonb; body jsonb;
BEGIN
 SELECT i.user_id,s.id INTO STRICT actor,sid FROM bite_partner_stage_private.website_owner_identity i
 JOIN LATERAL(SELECT a.id FROM auth.sessions a WHERE a.user_id=i.user_id AND (a.not_after IS NULL OR a.not_after>now()) ORDER BY a.created_at DESC LIMIT 1)s ON true;
 BEGIN
  claims:=jsonb_build_object('sub',actor::text,'role','authenticated','session_id',sid::text,'exp',floor(extract(epoch FROM now()+interval '5 minutes')));
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  PERFORM set_config('request.jwt.claim',claims::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT public.bite_create_property('ROLLBACK ONLY - claim','restaurant',gen_random_uuid()) INTO pid;
  SELECT public.bite_create_property('ROLLBACK ONLY - application','hybrid',gen_random_uuid()) INTO hid;
  SELECT public.bite_outlet_claim_status_v1(pid) INTO v;
  IF v->>'ticket_id' IS NOT NULL OR v->>'linked' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Initial claim status invalid'; END IF;
  SELECT public.bite_request_outlet_claim_v1(pid,key) INTO v;
  IF v->>'status' IS DISTINCT FROM 'Open' OR v->>'ticket_id' IS DISTINCT FROM key::text OR v->>'replayed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Claim creation failed'; END IF;
  SELECT public.bite_request_outlet_claim_v1(pid,key) INTO again;
  IF again->>'ticket_id' IS DISTINCT FROM key::text OR again->>'replayed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Claim exact replay failed'; END IF;
  SELECT public.bite_request_outlet_claim_v1(pid,gen_random_uuid()) INTO again;
  IF again->>'ticket_id' IS DISTINCT FROM key::text OR again->>'replayed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Open duplicate claim prevention failed'; END IF;
  SELECT public.bite_outlet_claim_status_v1(pid) INTO v;
  IF v->>'ticket_id' IS DISTINCT FROM key::text OR v->>'status' IS DISTINCT FROM 'Open' OR v->>'linked' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Claim status not canonical'; END IF;
  BEGIN PERFORM public.bite_request_outlet_claim_v1(hid,key); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Cross-property claim request accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.bite_outlet_claim_status_v1(wrong); RAISE EXCEPTION 'Unknown property claim exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  body:=jsonb_build_object('name','ROLLBACK ONLY - pending outlet','city','QA','address','QA rollback address','phone','0000000000','contact_person','QA');
  SELECT public.bite_property_command(hid,'outlet_application',body,appkey) INTO v;
  rid:=(v->>'id')::uuid;
  IF rid IS NULL OR v->>'status' IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Canonical pending application failed'; END IF;
  SELECT public.bite_property_command(hid,'outlet_application',body,appkey) INTO again;
  IF again IS DISTINCT FROM v THEN RAISE EXCEPTION 'Application request replay failed'; END IF;
  SELECT public.bite_website_outlet_application_status(hid) INTO v;
  IF jsonb_array_length(v)<>1 OR v->0->>'id' IS DISTINCT FROM rid::text OR v->0->>'status' IS DISTINCT FROM 'pending' OR v->0->>'published' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Pending application status projection failed'; END IF;
  BEGIN PERFORM public.bite_property_command(hid,'attach_outlet',jsonb_build_object('restaurant_id',rid),gen_random_uuid()); RAISE EXCEPTION 'Pending outlet link unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.bite_property_command(hid,'outlet_application',body||jsonb_build_object('is_published',true),gen_random_uuid()); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Publication payload accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_set(claims,'{session_id}',to_jsonb(wrong::text))::text,true);
  PERFORM set_config('request.jwt.claim',jsonb_set(claims,'{session_id}',to_jsonb(wrong::text))::text,true);
  BEGIN PERFORM public.bite_outlet_claim_status_v1(pid); RAISE EXCEPTION 'Invalid session read allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'SET LOCAL ROLE NONE';
  IF (SELECT count(*) FROM public.owner_support_tickets WHERE id=key AND property_id=pid AND owner_id=actor AND restaurant_id IS NULL AND status='Open' AND admin_response IS NULL)<>1
  OR (SELECT count(*) FROM public.owner_support_ticket_events WHERE ticket_id=key AND actor_id=actor AND actor_role='owner' AND event_kind='Opened')<>1
  OR (SELECT count(*) FROM public.owner_support_tickets)<>1 OR (SELECT count(*) FROM public.owner_support_ticket_events)<>1
  OR (SELECT count(*) FROM public.bite_outlet_applications WHERE property_id=hid AND restaurant_id=rid AND submitted_by=actor)<>1
  OR (SELECT count(*) FROM public.restaurant_members WHERE restaurant_id=rid AND user_id=actor AND role='owner')<>1
  OR (SELECT count(*) FROM public.restaurants)<>2
  OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published OR (status='Active' AND onboarding_status='approved'))
  OR EXISTS(SELECT 1 FROM public.bite_property_outlets) OR EXISTS(SELECT 1 FROM public.platform_admins)
  THEN RAISE EXCEPTION 'Canonical request/no-approval postcondition failed'; END IF;
  RAISE EXCEPTION USING ERRCODE='BX006',MESSAGE='New scoped claims/applications verified, rollback only';
 EXCEPTION WHEN SQLSTATE 'BX006' THEN NULL;
 END;
END $verify$;
DO $post$
DECLARE r text;t text;f text;
BEGIN
 IF EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_property_outlets)
 OR EXISTS(SELECT 1 FROM public.bite_outlet_applications) OR EXISTS(SELECT 1 FROM public.owner_support_tickets) OR EXISTS(SELECT 1 FROM public.owner_support_ticket_events)
 OR (SELECT count(*) FROM public.restaurants)<>1 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR (SELECT count(*) FROM auth.users)<>1 OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published OR (status='Active' AND onboarding_status='approved'))
 OR has_schema_privilege('authenticated','private','USAGE')
 OR NOT has_function_privilege('authenticated','public.bite_request_outlet_claim_v1(uuid,uuid)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.bite_property_command(uuid,text,jsonb,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Unexpected retained state'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  FOREACH t IN ARRAY ARRAY['public.owner_support_tickets','public.owner_support_ticket_events'] LOOP
   IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=t::regclass)
    OR has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Unsafe support table ACL'; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['private.bite_outlet_claim_status_v1(uuid)','private.bite_request_outlet_claim_v1(uuid,uuid)','public.bite_create_owner_support_ticket(uuid,uuid,text,text,text,uuid)','private.bite_support_scope_owner(uuid,uuid,uuid)'] LOOP
   IF has_function_privilege(r,f,'EXECUTE') THEN RAISE EXCEPTION 'Unsafe internal support ACL'; END IF;
  END LOOP;
  IF r<>'authenticated' AND (has_function_privilege(r,'public.bite_outlet_claim_status_v1(uuid)','EXECUTE') OR has_function_privilege(r,'public.bite_request_outlet_claim_v1(uuid,uuid)','EXECUTE') OR has_function_privilege(r,'public.bite_website_outlet_application_status(uuid)','EXECUTE')) THEN RAISE EXCEPTION 'Unsafe public request ACL'; END IF;
 END LOOP;
END $post$;
NOTIFY pgrst,'reload schema';
COMMIT;
