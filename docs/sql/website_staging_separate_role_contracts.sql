-- CLOSED BITE HOSTED QA STAGING ONLY. Never production or recovery.
-- Canonical review and outlet attachment; separate explicitly designated
-- confirmed test identities required. No identity enrollment or Admin grant.
-- No publication, POS sale, real payment, data seed or original QA outlet edit.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='90s';
SET LOCAL search_path=public,pg_catalog;
SET LOCAL check_function_bodies=true;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.website_pending_menu_scope(uuid,uuid)') IS NULL
 OR to_regprocedure('bite_website_guest_private.room_entry(uuid,text)') IS NULL
 OR (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR (SELECT count(*) FROM auth.users)<>1 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_outlet_applications)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets)
 OR (SELECT count(*) FROM public.restaurants)<>1
 OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published OR onboarding_status='approved')
 OR to_regclass('public.platform_audit_logs') IS NOT NULL OR to_regclass('public.restaurant_delivery_zones') IS NOT NULL
 OR to_regclass('public.restaurant_delivery_zone_pincodes') IS NOT NULL
 OR to_regclass('bite_partner_stage_private.website_secondary_identity') IS NOT NULL
 OR to_regprocedure('public.bite_super_admin_review_v1(uuid,text,text,timestamptz)') IS NOT NULL
 OR to_regprocedure('private.bite_super_admin_review_v1(uuid,text,text,timestamptz)') IS NOT NULL
 OR to_regprocedure('private.bite_attach_approved_outlet()') IS NOT NULL
 OR has_schema_privilege('authenticated','private','USAGE') OR has_schema_privilege('anon','private','USAGE')
 OR has_any_column_privilege('authenticated','public.restaurants','INSERT,UPDATE')
 OR has_any_column_privilege('authenticated','public.orders','INSERT,UPDATE')
 OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal AND t.tgenabled='O')<>44
 THEN RAISE EXCEPTION 'Not the exact isolated staging predecessor'; END IF;
END $guard$;
-- Exact baseline definitions and operational contracts, source eaceb8968ad4854d5b942149193005cac267ff4c.
CREATE TABLE "public"."platform_audit_logs" (
  "id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "action" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" uuid,
  "details" jsonb NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_delivery_zones" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "name" text NOT NULL,
  "delivery_fee" numeric(12,2) NOT NULL,
  "minimum_order_amount" numeric(12,2) NOT NULL,
  "is_active" boolean NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_delivery_zone_pincodes" (
  "id" uuid NOT NULL,
  "zone_id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "postal_code" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
ALTER TABLE "public"."platform_audit_logs" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."platform_audit_logs" ALTER COLUMN "details" SET DEFAULT '{}'::jsonb;
ALTER TABLE "public"."platform_audit_logs" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_delivery_zones" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_delivery_zones" ALTER COLUMN "delivery_fee" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_delivery_zones" ALTER COLUMN "minimum_order_amount" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_delivery_zones" ALTER COLUMN "is_active" SET DEFAULT true;
ALTER TABLE "public"."restaurant_delivery_zones" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_delivery_zones" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_delivery_zones" ADD CONSTRAINT "restaurant_delivery_zones_delivery_fee_check" CHECK (delivery_fee >= 0::numeric);
ALTER TABLE "public"."restaurant_delivery_zones" ADD CONSTRAINT "restaurant_delivery_zones_id_restaurant_id_key" UNIQUE (id, restaurant_id);
ALTER TABLE "public"."restaurant_delivery_zones" ADD CONSTRAINT "restaurant_delivery_zones_minimum_order_amount_check" CHECK (minimum_order_amount >= 0::numeric);
ALTER TABLE "public"."restaurant_delivery_zones" ADD CONSTRAINT "restaurant_delivery_zones_name_check" CHECK (length(btrim(name)) >= 2 AND length(btrim(name)) <= 80);
ALTER TABLE "public"."restaurant_delivery_zones" ADD CONSTRAINT "restaurant_delivery_zones_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_delivery_zones" ADD CONSTRAINT "restaurant_delivery_zones_restaurant_id_name_key" UNIQUE (restaurant_id, name);
ALTER TABLE "public"."restaurant_delivery_zone_pincodes" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_delivery_zone_pincodes" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_delivery_zone_pincodes" ADD CONSTRAINT "restaurant_delivery_zone_pincodes_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_delivery_zone_pincodes" ADD CONSTRAINT "restaurant_delivery_zone_pincodes_postal_code_check" CHECK (postal_code ~ '^[0-9]{6}$'::text);
ALTER TABLE "public"."restaurant_delivery_zone_pincodes" ADD CONSTRAINT "restaurant_delivery_zone_pincodes_restaurant_id_postal_code_key" UNIQUE (restaurant_id, postal_code);
CREATE INDEX platform_audit_logs_actor_id_idx ON public.platform_audit_logs USING btree (actor_id);
CREATE INDEX restaurant_delivery_zones_created_by_idx ON public.restaurant_delivery_zones USING btree (created_by);
CREATE INDEX restaurant_delivery_zones_restaurant_idx ON public.restaurant_delivery_zones USING btree (restaurant_id, is_active);
CREATE INDEX restaurant_delivery_zone_pincodes_postal_idx ON public.restaurant_delivery_zone_pincodes USING btree (postal_code, restaurant_id);
CREATE INDEX restaurant_delivery_zone_pincodes_zone_restaurant_idx ON public.restaurant_delivery_zone_pincodes USING btree (zone_id, restaurant_id);
ALTER TABLE "public"."platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_delivery_zones" ADD CONSTRAINT "restaurant_delivery_zones_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_delivery_zones" ADD CONSTRAINT "restaurant_delivery_zones_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_delivery_zone_pincodes" ADD CONSTRAINT "restaurant_delivery_zone_pincodes_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_delivery_zone_pincodes" ADD CONSTRAINT "restaurant_delivery_zone_pincodes_zone_id_restaurant_id_fkey" FOREIGN KEY (zone_id, restaurant_id) REFERENCES restaurant_delivery_zones(id, restaurant_id) ON DELETE CASCADE;
ALTER TABLE "public"."platform_audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."platform_audit_logs" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."restaurant_delivery_zones" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."restaurant_delivery_zones" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."restaurant_delivery_zone_pincodes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."restaurant_delivery_zone_pincodes" NO FORCE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION private.bite_super_admin_review_v1(p_restaurant_id uuid, p_action text, p_note text, p_expected_updated_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r public.restaurants%rowtype; v_before jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Super Admin access required' USING errcode='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('approve','request_changes','pause','publish') THEN RAISE EXCEPTION 'Unknown review action'; END IF;
 SELECT * INTO r FROM public.restaurants WHERE id=p_restaurant_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Restaurant not found'; END IF;
 IF r.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'Restaurant changed. Refresh the review before saving.' USING errcode='40001'; END IF;
 v_before:=jsonb_build_object('onboarding_status',r.onboarding_status,'status',r.status,'is_published',r.is_published);
 IF p_action IN ('approve','publish') THEN
  IF length(btrim(coalesce(r.name,'')))<2 OR length(btrim(coalesce(r.address,'')))<3 OR length(btrim(coalesce(r.phone,'')))<10 THEN RAISE EXCEPTION 'Complete restaurant name, address and phone before approval'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.menu_items WHERE restaurant_id=r.id AND is_available) THEN RAISE EXCEPTION 'At least one available menu item is required'; END IF;
  IF NOT coalesce(r.accepts_pickup,false) AND NOT (coalesce(r.accepts_delivery,false) AND EXISTS(SELECT 1 FROM public.restaurant_delivery_zones z JOIN public.restaurant_delivery_zone_pincodes p ON p.zone_id=z.id AND p.restaurant_id=z.restaurant_id WHERE z.restaurant_id=r.id AND z.is_active AND p.postal_code ~ '^[1-9][0-9]{5}$')) THEN RAISE EXCEPTION 'Configure an active delivery area or enable pickup before approval'; END IF;
 END IF;
 IF p_action='publish' AND (r.onboarding_status<>'approved' OR r.status<>'Active') THEN RAISE EXCEPTION 'Approve an active restaurant before publishing'; END IF;
 IF p_action='request_changes' AND (length(btrim(coalesce(p_note,'')))<5 OR length(btrim(p_note))>1000) THEN RAISE EXCEPTION 'Explain requested changes in 5–1000 characters'; END IF;
 UPDATE public.restaurants SET
  onboarding_status=CASE WHEN p_action='approve' THEN 'approved' WHEN p_action='request_changes' THEN 'rejected' ELSE onboarding_status END,
  status=CASE WHEN p_action='approve' THEN 'Active' WHEN p_action='request_changes' THEN 'Rejected' ELSE status END,
  is_published=(p_action='publish'),
  onboarding_rejection_reason=CASE WHEN p_action='request_changes' THEN btrim(p_note) WHEN p_action='approve' THEN NULL ELSE onboarding_rejection_reason END,
  onboarding_reviewed_by=auth.uid(),onboarding_reviewed_at=now(),updated_at=now()
 WHERE id=r.id;
 INSERT INTO public.platform_audit_logs(actor_id,action,entity_type,entity_id,details)
 VALUES(auth.uid(),'restaurant_'||p_action,'restaurant',r.id,jsonb_build_object('before',v_before,'note',left(btrim(coalesce(p_note,'')),1000)));
 RETURN jsonb_build_object('saved',true,'restaurant_id',r.id,'action',p_action);
END $function$;
CREATE OR REPLACE FUNCTION private.bite_attach_approved_outlet()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$declare a record;begin
 if new.status='Active' and new.onboarding_status='approved' then
  for a in select app.property_id,b.owner_id from public.bite_outlet_applications app join public.bite_properties pr on pr.id=app.property_id join public.bite_businesses b on b.id=pr.business_id where app.restaurant_id=new.id and 'restaurant_menu'=any(pr.capabilities) loop
   if (select count(*) from public.restaurant_members where restaurant_id=new.id and role='owner')=1 and exists(select 1 from public.restaurant_members where restaurant_id=new.id and user_id=a.owner_id and role='owner') and exists(select 1 from public.bite_property_members where property_id=a.property_id and user_id=a.owner_id and role='owner' and active) and not exists(select 1 from public.bite_property_outlets where restaurant_id=new.id and property_id<>a.property_id) then
    insert into public.bite_property_outlets(property_id,restaurant_id) values(a.property_id,new.id) on conflict do nothing;
   end if;
  end loop;
 end if;return new;end $function$;
CREATE TRIGGER bite_approved_property_outlet AFTER UPDATE OF status, onboarding_status ON restaurants FOR EACH ROW EXECUTE FUNCTION private.bite_attach_approved_outlet();
REVOKE ALL ON TABLE public.platform_audit_logs,public.restaurant_delivery_zones,public.restaurant_delivery_zone_pincodes FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.bite_super_admin_review_v1(uuid,text,text,timestamptz),private.bite_attach_approved_outlet() FROM PUBLIC,anon,authenticated,service_role;
-- No self-enrollment RPC. Binding requires independent privileged, reviewed
-- authorization after two real accounts are enrolled via supported Auth UI.
CREATE TABLE bite_partner_stage_private.website_secondary_identity(
 kind text PRIMARY KEY CHECK(kind IN ('customer','admin')),
 user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
 designated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE bite_partner_stage_private.website_secondary_identity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE bite_partner_stage_private.website_secondary_identity FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION bite_partner_stage_private.website_secondary_role(p_kind text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $s$
 SELECT auth.uid() IS NOT NULL
 AND coalesce(auth.jwt()->>'role','')='authenticated'
 AND p_kind IN ('customer','admin')
 AND EXISTS(
  SELECT 1 FROM bite_partner_stage_private.website_secondary_identity i
  JOIN auth.users u ON u.id=i.user_id
  JOIN auth.sessions s ON s.user_id=u.id AND s.id::text=coalesce(auth.jwt()->>'session_id','')
  WHERE i.kind=p_kind AND u.id=auth.uid()
  AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous,true)
  AND coalesce(u.banned_until,'-infinity'::timestamptz)<=now() AND (s.not_after IS NULL OR s.not_after>now())
  AND NOT EXISTS(SELECT 1 FROM bite_partner_stage_private.website_owner_identity o WHERE o.user_id=u.id)
  AND NOT EXISTS(SELECT 1 FROM public.restaurant_members m WHERE m.user_id=u.id)
  AND NOT EXISTS(SELECT 1 FROM public.bite_property_members m WHERE m.user_id=u.id)
  AND CASE WHEN p_kind='admin' THEN EXISTS(SELECT 1 FROM public.platform_admins a WHERE a.user_id=u.id)
    ELSE NOT EXISTS(SELECT 1 FROM public.platform_admins a WHERE a.user_id=u.id) END
 )
$s$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_secondary_role(text) FROM PUBLIC,anon,authenticated,service_role;
-- The existing canonical Admin predicate is now fail-closed for unbound or
-- expired users; every existing call site still uses the same public RPC.
CREATE OR REPLACE FUNCTION bite_partner_stage_private.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $s$
 SELECT coalesce(bite_partner_stage_private.website_secondary_role('admin'),false)
$s$;
CREATE FUNCTION bite_partner_stage_private.website_admin_read_outlet(p_restaurant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $s$
 SELECT coalesce(bite_partner_stage_private.website_secondary_role('admin'),false)
 AND EXISTS(
 SELECT 1 FROM public.bite_outlet_applications a
 JOIN public.bite_properties p ON p.id=a.property_id
 JOIN public.bite_businesses b ON b.id=p.business_id
 JOIN bite_partner_stage_private.website_owner_identity i ON i.user_id=b.owner_id AND i.user_id=a.submitted_by
 JOIN public.restaurant_members m ON m.restaurant_id=a.restaurant_id AND m.user_id=i.user_id AND m.role='owner'
 JOIN public.bite_property_members pm ON pm.property_id=p.id AND pm.user_id=i.user_id AND pm.role='owner' AND pm.active
 WHERE a.restaurant_id=p_restaurant AND i.restaurant_id<>p_restaurant
 )
$s$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_admin_read_outlet(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_admin_read_outlet(uuid) TO authenticated;
-- Review UI reads only test applications, not the pre-existing Partner QA outlet.
CREATE POLICY website_admin_application_read ON public.restaurants FOR SELECT TO authenticated USING(bite_partner_stage_private.website_admin_read_outlet(id));
CREATE POLICY website_admin_application_read ON public.menu_items FOR SELECT TO authenticated USING(bite_partner_stage_private.website_admin_read_outlet(restaurant_id));
CREATE POLICY website_admin_application_read ON public.menu_categories FOR SELECT TO authenticated USING(bite_partner_stage_private.website_admin_read_outlet(restaurant_id));
CREATE POLICY website_admin_application_read ON public.restaurant_delivery_zones FOR SELECT TO authenticated USING(bite_partner_stage_private.website_admin_read_outlet(restaurant_id));
CREATE POLICY website_admin_application_read ON public.restaurant_delivery_zone_pincodes FOR SELECT TO authenticated USING(bite_partner_stage_private.website_admin_read_outlet(restaurant_id));
GRANT SELECT ON public.restaurant_delivery_zones,public.restaurant_delivery_zone_pincodes TO authenticated;
CREATE FUNCTION bite_partner_stage_private.website_admin_review(p_restaurant_id uuid,p_action text,p_note text,p_expected_updated_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
DECLARE pid uuid; result jsonb;
BEGIN
 IF NOT coalesce(bite_partner_stage_private.website_secondary_role('admin'),false)
 OR NOT bite_partner_stage_private.website_admin_read_outlet(p_restaurant_id)
 OR p_action IS NULL OR p_action NOT IN ('approve','request_changes')
 THEN RAISE EXCEPTION 'Separate authorized staging Admin and pending application required' USING errcode='42501'; END IF;
 SELECT a.property_id INTO STRICT pid FROM public.bite_outlet_applications a WHERE a.restaurant_id=p_restaurant_id;
 -- Match pending menu write lock order. Canonical review performs its own
 -- optimistic revision, readiness, menu and fulfillment checks.
 PERFORM 1 FROM public.bite_properties WHERE id=pid FOR UPDATE;
 PERFORM 1 FROM public.platform_admins WHERE user_id=auth.uid() FOR SHARE;
 IF NOT FOUND OR NOT bite_partner_stage_private.website_admin_read_outlet(p_restaurant_id)
 OR NOT EXISTS(SELECT 1 FROM public.restaurants WHERE id=p_restaurant_id AND status='Lead added' AND onboarding_status='pending' AND NOT is_published)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets WHERE property_id=pid OR restaurant_id=p_restaurant_id)
 THEN RAISE EXCEPTION 'Current pending review required' USING errcode='42501'; END IF;
 result:=private.bite_super_admin_review_v1(p_restaurant_id,p_action,p_note,p_expected_updated_at);
 IF EXISTS(SELECT 1 FROM public.restaurants WHERE id=p_restaurant_id AND is_published)
 OR (p_action='approve' AND NOT EXISTS(SELECT 1 FROM public.bite_property_outlets o JOIN public.restaurants r ON r.id=o.restaurant_id
   WHERE o.property_id=pid AND o.restaurant_id=p_restaurant_id AND r.status='Active' AND r.onboarding_status='approved' AND NOT r.is_published))
 OR NOT EXISTS(SELECT 1 FROM public.platform_audit_logs a WHERE a.actor_id=auth.uid() AND a.entity_id=p_restaurant_id AND a.action='restaurant_'||p_action)
 THEN RAISE EXCEPTION 'Canonical approval/attachment/audit postcondition failed'; END IF;
 RETURN result;
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_admin_directory(p_type text,p_search text,p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 IF NOT coalesce(bite_partner_stage_private.website_secondary_role('admin'),false) THEN RAISE EXCEPTION 'Separate authorized staging Admin required' USING errcode='42501'; END IF;
 RETURN private.bite_admin_property_directory_v1(p_type,p_search,p_offset);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_admin_mapping(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 IF NOT coalesce(bite_partner_stage_private.website_secondary_role('admin'),false)
 OR NOT EXISTS(SELECT 1 FROM public.bite_properties p JOIN public.bite_businesses b ON b.id=p.business_id JOIN bite_partner_stage_private.website_owner_identity i ON i.user_id=b.owner_id WHERE p.id=p_property)
 THEN RAISE EXCEPTION 'Separate authorized staging Admin and scoped property required' USING errcode='42501'; END IF;
 RETURN private.bite_admin_outlet_mapping_review_v1(p_property);
END $s$;
CREATE OR REPLACE FUNCTION public.bite_super_admin_review_v1(p_restaurant_id uuid,p_action text,p_note text,p_expected_updated_at timestamptz)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_admin_review(p_restaurant_id,p_action,p_note,p_expected_updated_at) $s$;
CREATE OR REPLACE FUNCTION public.bite_admin_property_directory_v1(p_type text,p_search text,p_offset integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_admin_directory(p_type,p_search,p_offset) $s$;
CREATE OR REPLACE FUNCTION public.bite_admin_outlet_mapping_review_v1(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_admin_mapping(p_property) $s$;
-- Canonical Customer request/list/withdraw contracts, scoped to one separately
-- designated confirmed test Customer. No public listing is enabled here.
CREATE FUNCTION bite_partner_stage_private.website_customer_request(p_request uuid,p_property uuid,p_room_type text,p_arrival date,p_departure date,p_adults integer,p_children integer,p_guest_name text,p_phone text,p_nightly_rate numeric)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 IF NOT coalesce(bite_partner_stage_private.website_secondary_role('customer'),false)
 OR NOT EXISTS(SELECT 1 FROM public.bite_properties p JOIN public.bite_businesses b ON b.id=p.business_id JOIN bite_partner_stage_private.website_owner_identity i ON i.user_id=b.owner_id WHERE p.id=p_property AND p.business_type='hotel')
 THEN RAISE EXCEPTION 'Separate authorized staging Customer and scoped hotel required' USING errcode='42501'; END IF;
 RETURN private.bite_customer_stay_request(p_request,p_property,p_room_type,p_arrival,p_departure,p_adults,p_children,p_guest_name,p_phone,p_nightly_rate);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_customer_requests()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 IF NOT coalesce(bite_partner_stage_private.website_secondary_role('customer'),false) THEN RAISE EXCEPTION 'Separate authorized staging Customer required' USING errcode='42501'; END IF;
 RETURN private.bite_customer_stay_requests();
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_customer_withdraw(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 IF NOT coalesce(bite_partner_stage_private.website_secondary_role('customer'),false) THEN RAISE EXCEPTION 'Separate authorized staging Customer required' USING errcode='42501'; END IF;
 PERFORM private.bite_customer_withdraw_stay_request(p_id);
END $s$;
CREATE OR REPLACE FUNCTION public.bite_customer_stay_request(p_request uuid,p_property uuid,p_room_type text,p_arrival date,p_departure date,p_adults integer,p_children integer,p_guest_name text,p_phone text,p_nightly_rate numeric)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_customer_request(p_request,p_property,p_room_type,p_arrival,p_departure,p_adults,p_children,p_guest_name,p_phone,p_nightly_rate) $s$;
CREATE OR REPLACE FUNCTION public.bite_customer_stay_requests()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_customer_requests() $s$;
CREATE OR REPLACE FUNCTION public.bite_customer_withdraw_stay_request(p_id uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_customer_withdraw(p_id) $s$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_admin_review(uuid,text,text,timestamptz),bite_partner_stage_private.website_admin_directory(text,text,integer),bite_partner_stage_private.website_admin_mapping(uuid),
 bite_partner_stage_private.website_customer_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric),bite_partner_stage_private.website_customer_requests(),bite_partner_stage_private.website_customer_withdraw(uuid),
 public.bite_super_admin_review_v1(uuid,text,text,timestamptz),public.bite_admin_property_directory_v1(text,text,integer),public.bite_admin_outlet_mapping_review_v1(uuid),
 public.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric),public.bite_customer_stay_requests(),public.bite_customer_withdraw_stay_request(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_admin_review(uuid,text,text,timestamptz),bite_partner_stage_private.website_admin_directory(text,text,integer),bite_partner_stage_private.website_admin_mapping(uuid),
 bite_partner_stage_private.website_customer_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric),bite_partner_stage_private.website_customer_requests(),bite_partner_stage_private.website_customer_withdraw(uuid),
 public.bite_super_admin_review_v1(uuid,text,text,timestamptz),public.bite_admin_property_directory_v1(text,text,integer),public.bite_admin_outlet_mapping_review_v1(uuid),
 public.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric),public.bite_customer_stay_requests(),public.bite_customer_withdraw_stay_request(uuid) TO authenticated;
-- Role denial under the real existing scoped Owner identity's simulated DB
-- session claims, including attempted editable metadata elevation. No fake
-- Admin, account creation, real approval, publication or synthetic business row.
DO $verify$
DECLARE actor uuid;sid uuid;qa uuid;claims jsonb;other uuid:=gen_random_uuid();d date:=current_date+1;
BEGIN
 SELECT i.user_id,i.restaurant_id,s.id INTO STRICT actor,qa,sid FROM bite_partner_stage_private.website_owner_identity i
 JOIN LATERAL(SELECT a.id FROM auth.sessions a WHERE a.user_id=i.user_id AND (a.not_after IS NULL OR a.not_after>now()) ORDER BY a.created_at DESC LIMIT 1)s ON true;
 claims:=jsonb_build_object('sub',actor::text,'role','authenticated','session_id',sid::text,'exp',floor(extract(epoch FROM now()+interval '5 minutes')),'user_metadata',jsonb_build_object('role','admin'),'app_metadata',jsonb_build_object('role','admin'));
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',claims::text,true);
 PERFORM set_config('request.jwt.claim',claims::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF public.is_platform_admin() OR bite_partner_stage_private.website_admin_read_outlet(qa) THEN RAISE EXCEPTION 'Owner elevated through claims'; END IF;
 BEGIN PERFORM public.bite_super_admin_review_v1(qa,'approve','',now()); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Owner approve allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.bite_admin_property_directory_v1('all','',0); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Owner admin directory allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.bite_admin_outlet_mapping_review_v1(other); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Owner mapping review allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.bite_customer_stay_request(other,other,'QA',d,d+1,1,0,'QA','0000000000',100); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Owner customer request allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.bite_customer_stay_requests(); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Owner customer list allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.bite_customer_withdraw_stay_request(other); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Owner customer withdrawal allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO bite_partner_stage_private.website_secondary_identity(kind,user_id) VALUES('admin',actor); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Self enrollment allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 EXECUTE 'SET LOCAL ROLE NONE';
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 PERFORM set_config('request.jwt.claim','{"role":"anon"}',true);
 EXECUTE 'SET LOCAL ROLE anon';
 BEGIN PERFORM public.bite_super_admin_review_v1(qa,'approve','',now()); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Anon approval allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.bite_customer_stay_requests(); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Anon customer list allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 EXECUTE 'SET LOCAL ROLE NONE';
END $verify$;
DO $post$
DECLARE r text;t text;f text;
BEGIN
 IF EXISTS(SELECT 1 FROM bite_partner_stage_private.website_secondary_identity) OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR (SELECT count(*) FROM auth.users)<>1 OR (SELECT count(*) FROM public.restaurants)<>1
 OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published OR onboarding_status='approved')
 OR EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_property_outlets)
 OR EXISTS(SELECT 1 FROM public.platform_audit_logs) OR EXISTS(SELECT 1 FROM private.bite_customer_stay_requests)
 OR has_any_column_privilege('authenticated','public.restaurants','INSERT,UPDATE')
 OR has_any_column_privilege('authenticated','public.orders','INSERT,UPDATE')
 OR has_schema_privilege('authenticated','private','USAGE')
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.restaurants'::regclass AND tgname='bite_approved_property_outlet' AND tgenabled='O')
 THEN RAISE EXCEPTION 'Unexpected retained state'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  FOREACH t IN ARRAY ARRAY['bite_partner_stage_private.website_secondary_identity','public.platform_audit_logs'] LOOP
   IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=t::regclass)
   OR has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
   OR has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Unsafe internal table privilege'; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['private.bite_super_admin_review_v1(uuid,text,text,timestamptz)','private.bite_attach_approved_outlet()','bite_partner_stage_private.website_secondary_role(text)'] LOOP
   IF has_function_privilege(r,f,'EXECUTE') THEN RAISE EXCEPTION 'Unsafe internal function privilege'; END IF;
  END LOOP;
  IF r<>'authenticated' AND (has_function_privilege(r,'public.bite_super_admin_review_v1(uuid,text,text,timestamptz)','EXECUTE')
    OR has_function_privilege(r,'public.bite_customer_stay_requests()','EXECUTE')) THEN RAISE EXCEPTION 'Unsafe role RPC privilege'; END IF;
 END LOOP;
END $post$;
NOTIFY pgrst,'reload schema';
COMMIT;
