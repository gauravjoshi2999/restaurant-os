-- CLOSED BITE HOSTED QA STAGING ONLY; never production/recovery.
-- Exact structural and canonical trigger extracts: eaceb8968ad4854d5b942149193005cac267ff4c.
-- No paid offer, payment, receipt, order, provider dispatch, or permanent business seed.
-- Existing QA orders and existing restaurant membership are untouched.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='90s';
SET LOCAL search_path=public,pg_catalog;
SET LOCAL check_function_bodies=true;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.website_owner_context()') IS NULL
 OR (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR (SELECT count(*) FROM auth.users)<>1
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets)
 OR EXISTS(SELECT 1 FROM public.bite_property_members)
 OR EXISTS(SELECT 1 FROM public.bite_stays)
 OR has_function_privilege('authenticated','public.bite_property_command(uuid,text,jsonb,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_reservation_quote(uuid,jsonb)','EXECUTE')
 OR has_schema_privilege('authenticated','private','USAGE')
 OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal)<>27
 THEN RAISE EXCEPTION 'Not exact isolated staging predecessor'; END IF;
END $guard$;
CREATE TABLE "private"."bite_subscription_offers" (
  "catalog_version" integer NOT NULL,
  "offer_code" text NOT NULL,
  "tier" text,
  "amount_paise" integer NOT NULL,
  "currency" text NOT NULL,
  "billing_months" integer,
  "pos_bill_limit" integer,
  "room_limit" integer,
  "extra_pos_bills" integer,
  "hotel_checkout_unlimited" boolean NOT NULL,
  "sale_enabled" boolean NOT NULL
);
CREATE TABLE "private"."bite_paid_subscription_attempts" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL,
  "request_id" uuid NOT NULL,
  "catalog_version" integer NOT NULL,
  "offer_code" text NOT NULL,
  "offer_snapshot" jsonb NOT NULL,
  "amount_paise" integer NOT NULL,
  "currency" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "status" text NOT NULL
);
CREATE TABLE "private"."bite_paid_subscription_receipts" (
  "attempt_id" uuid NOT NULL,
  "provider_payment_id" text NOT NULL,
  "verified_at" timestamp with time zone NOT NULL
);
CREATE TABLE "private"."bite_paid_subscription_terms" (
  "receipt_id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "starts_at" timestamp with time zone NOT NULL,
  "ends_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."bite_pos_bill_service" (
  "order_id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "service_type" text NOT NULL,
  "guest_count" integer,
  "table_id" uuid,
  "created_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_pos_visit_details" (
  "order_id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "visit_type" text NOT NULL,
  "guest_count" integer,
  "recorded_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
ALTER TABLE "private"."bite_subscription_offers" ALTER COLUMN "currency" SET DEFAULT 'INR'::text;
ALTER TABLE "private"."bite_subscription_offers" ALTER COLUMN "sale_enabled" SET DEFAULT false;
ALTER TABLE "private"."bite_subscription_offers" ADD CONSTRAINT "bite_subscription_offers_amount_paise_check" CHECK (amount_paise > 0);
ALTER TABLE "private"."bite_subscription_offers" ADD CONSTRAINT "bite_subscription_offers_billing_months_check" CHECK (billing_months = ANY (ARRAY[1, 12]));
ALTER TABLE "private"."bite_subscription_offers" ADD CONSTRAINT "bite_subscription_offers_catalog_version_check" CHECK (catalog_version > 0);
ALTER TABLE "private"."bite_subscription_offers" ADD CONSTRAINT "bite_subscription_offers_check" CHECK (tier IS NULL AND billing_months IS NULL AND pos_bill_limit IS NULL AND room_limit IS NULL AND extra_pos_bills IS NOT NULL AND NOT hotel_checkout_unlimited OR tier IS NOT NULL AND billing_months IS NOT NULL AND room_limit IS NOT NULL AND extra_pos_bills IS NULL AND hotel_checkout_unlimited AND (tier = 'starter'::text AND pos_bill_limit IS NOT NULL OR (tier = ANY (ARRAY['plus'::text, 'pro'::text])) AND pos_bill_limit IS NULL));
ALTER TABLE "private"."bite_subscription_offers" ADD CONSTRAINT "bite_subscription_offers_currency_check" CHECK (currency = 'INR'::text);
ALTER TABLE "private"."bite_subscription_offers" ADD CONSTRAINT "bite_subscription_offers_extra_pos_bills_check" CHECK (extra_pos_bills > 0);
ALTER TABLE "private"."bite_subscription_offers" ADD CONSTRAINT "bite_subscription_offers_pkey" PRIMARY KEY (catalog_version, offer_code);
ALTER TABLE "private"."bite_subscription_offers" ADD CONSTRAINT "bite_subscription_offers_pos_bill_limit_check" CHECK (pos_bill_limit > 0);
ALTER TABLE "private"."bite_subscription_offers" ADD CONSTRAINT "bite_subscription_offers_room_limit_check" CHECK (room_limit > 0);
ALTER TABLE "private"."bite_subscription_offers" ADD CONSTRAINT "bite_subscription_offers_tier_check" CHECK (tier = ANY (ARRAY['starter'::text, 'plus'::text, 'pro'::text]));
ALTER TABLE "private"."bite_paid_subscription_attempts" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "private"."bite_paid_subscription_attempts" ALTER COLUMN "status" SET DEFAULT 'pending'::text;
ALTER TABLE "private"."bite_paid_subscription_attempts" ADD CONSTRAINT "bite_paid_subscription_attempts_amount_paise_check" CHECK (amount_paise > 0);
ALTER TABLE "private"."bite_paid_subscription_attempts" ADD CONSTRAINT "bite_paid_subscription_attempts_check" CHECK (expires_at > created_at);
ALTER TABLE "private"."bite_paid_subscription_attempts" ADD CONSTRAINT "bite_paid_subscription_attempts_currency_check" CHECK (currency = 'INR'::text);
ALTER TABLE "private"."bite_paid_subscription_attempts" ADD CONSTRAINT "bite_paid_subscription_attempts_pkey" PRIMARY KEY (id);
ALTER TABLE "private"."bite_paid_subscription_attempts" ADD CONSTRAINT "bite_paid_subscription_attempts_property_id_request_id_key" UNIQUE (property_id, request_id);
ALTER TABLE "private"."bite_paid_subscription_attempts" ADD CONSTRAINT "bite_paid_subscription_attempts_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'paid'::text, 'closed'::text]));
ALTER TABLE "private"."bite_paid_subscription_receipts" ALTER COLUMN "verified_at" SET DEFAULT statement_timestamp();
ALTER TABLE "private"."bite_paid_subscription_receipts" ADD CONSTRAINT "bite_paid_subscription_receipts_pkey" PRIMARY KEY (attempt_id);
ALTER TABLE "private"."bite_paid_subscription_receipts" ADD CONSTRAINT "bite_paid_subscription_receipts_provider_payment_id_check" CHECK (provider_payment_id ~ '^[0-9]{1,32}$'::text);
ALTER TABLE "private"."bite_paid_subscription_receipts" ADD CONSTRAINT "bite_paid_subscription_receipts_provider_payment_id_key" UNIQUE (provider_payment_id);
ALTER TABLE "private"."bite_paid_subscription_terms" ADD CONSTRAINT "bite_paid_subscription_terms_check" CHECK (ends_at > starts_at);
ALTER TABLE "private"."bite_paid_subscription_terms" ADD CONSTRAINT "bite_paid_subscription_terms_pkey" PRIMARY KEY (receipt_id);
ALTER TABLE "public"."bite_pos_bill_service" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_pos_bill_service" ADD CONSTRAINT "bite_pos_bill_service_check" CHECK (service_type = 'dine_in'::text AND guest_count >= 1 AND guest_count <= 100 OR service_type = 'takeaway'::text AND guest_count IS NULL AND table_id IS NULL);
ALTER TABLE "public"."bite_pos_bill_service" ADD CONSTRAINT "bite_pos_bill_service_pkey" PRIMARY KEY (order_id);
ALTER TABLE "public"."bite_pos_bill_service" ADD CONSTRAINT "bite_pos_bill_service_service_type_check" CHECK (service_type = ANY (ARRAY['dine_in'::text, 'takeaway'::text]));
ALTER TABLE "public"."restaurant_pos_visit_details" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_pos_visit_details" ADD CONSTRAINT "bite_pos_visit_guest_count_valid" CHECK (visit_type = 'dine_in'::text AND guest_count IS NOT NULL AND guest_count >= 1 AND guest_count <= 200 OR visit_type = 'takeaway'::text AND guest_count IS NULL);
ALTER TABLE "public"."restaurant_pos_visit_details" ADD CONSTRAINT "restaurant_pos_visit_details_pkey" PRIMARY KEY (order_id);
ALTER TABLE "public"."restaurant_pos_visit_details" ADD CONSTRAINT "restaurant_pos_visit_details_visit_type_check" CHECK (visit_type = ANY (ARRAY['dine_in'::text, 'takeaway'::text]));
CREATE UNIQUE INDEX bite_paid_subscription_open_attempt ON private.bite_paid_subscription_attempts USING btree (property_id) WHERE (status = 'pending'::text);
CREATE INDEX bite_paid_subscription_property_terms ON private.bite_paid_subscription_terms USING btree (property_id, ends_at DESC);
CREATE INDEX bite_pos_bill_service_restaurant_idx ON public.bite_pos_bill_service USING btree (restaurant_id, created_at DESC);
CREATE INDEX idx_pos_visits_restaurant_created ON public.restaurant_pos_visit_details USING btree (restaurant_id, created_at DESC);
ALTER TABLE "private"."bite_paid_subscription_attempts" ADD CONSTRAINT "bite_paid_subscription_attempts_catalog_version_offer_code_fkey" FOREIGN KEY (catalog_version, offer_code) REFERENCES private.bite_subscription_offers(catalog_version, offer_code);
ALTER TABLE "private"."bite_paid_subscription_attempts" ADD CONSTRAINT "bite_paid_subscription_attempts_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id);
ALTER TABLE "private"."bite_paid_subscription_attempts" ADD CONSTRAINT "bite_paid_subscription_attempts_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "private"."bite_paid_subscription_receipts" ADD CONSTRAINT "bite_paid_subscription_receipts_attempt_id_fkey" FOREIGN KEY (attempt_id) REFERENCES private.bite_paid_subscription_attempts(id);
ALTER TABLE "private"."bite_paid_subscription_terms" ADD CONSTRAINT "bite_paid_subscription_terms_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "private"."bite_paid_subscription_terms" ADD CONSTRAINT "bite_paid_subscription_terms_receipt_id_fkey" FOREIGN KEY (receipt_id) REFERENCES private.bite_paid_subscription_receipts(attempt_id);
ALTER TABLE "public"."bite_pos_bill_service" ADD CONSTRAINT "bite_pos_bill_service_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE "public"."bite_pos_bill_service" ADD CONSTRAINT "bite_pos_bill_service_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."bite_pos_bill_service" ADD CONSTRAINT "bite_pos_bill_service_table_id_fkey" FOREIGN KEY (table_id) REFERENCES restaurant_tables(id) ON DELETE SET NULL;
ALTER TABLE "public"."restaurant_pos_visit_details" ADD CONSTRAINT "restaurant_pos_visit_details_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_pos_visit_details" ADD CONSTRAINT "restaurant_pos_visit_details_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id);
ALTER TABLE "private"."bite_subscription_offers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "private"."bite_subscription_offers" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "private"."bite_paid_subscription_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "private"."bite_paid_subscription_attempts" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "private"."bite_paid_subscription_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "private"."bite_paid_subscription_receipts" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "private"."bite_paid_subscription_terms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "private"."bite_paid_subscription_terms" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."bite_pos_bill_service" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."bite_pos_bill_service" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."restaurant_pos_visit_details" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."restaurant_pos_visit_details" NO FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.bite_subscription_offers FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON TABLE private.bite_paid_subscription_attempts FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON TABLE private.bite_paid_subscription_receipts FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON TABLE private.bite_paid_subscription_terms FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON TABLE public.bite_pos_bill_service FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON TABLE public.restaurant_pos_visit_details FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.bite_paid_active_offer(p_property uuid, p_at timestamp with time zone)
 RETURNS TABLE(term_id uuid, offer jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select t.receipt_id,a.offer_snapshot from private.bite_paid_subscription_terms t
 join private.bite_paid_subscription_attempts a on a.id=t.receipt_id
 where t.property_id=p_property and t.starts_at<=p_at and t.ends_at>p_at
 order by t.starts_at desc limit 1;
$function$;
CREATE OR REPLACE FUNCTION private.bite_limit_paid_active_rooms()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION private.bite_pos_service_from_property_command()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_order uuid;v_rid uuid;v_type text;v_guests integer;v_table uuid;
BEGIN
 IF NEW.action<>'pos_sale' OR NOT (NEW.payload ? 'service_type') THEN RETURN NEW; END IF;
 v_order:=NULLIF(NEW.result->>'order_id','')::uuid;
 v_rid:=NULLIF(NEW.payload->>'restaurant_id','')::uuid;
 v_type:=NEW.payload->>'service_type';
 v_guests:=NULLIF(NEW.payload->>'guest_count','')::integer;
 v_table:=NULLIF(NEW.payload->>'table_id','')::uuid;
 IF v_order IS NULL OR v_rid IS NULL OR v_type NOT IN ('dine_in','takeaway')
    OR NOT EXISTS (
      SELECT 1 FROM public.orders o WHERE o.id=v_order AND o.restaurant_id=v_rid
      AND o.created_by=NEW.created_by AND o.is_demo=false
      AND o.channel=CASE WHEN v_type='dine_in' THEN 'POS - Dine-in' ELSE 'POS - Takeaway' END
    ) THEN RAISE EXCEPTION 'POS property command identity/type mismatch'; END IF;
 IF v_type='dine_in' AND (v_guests IS NULL OR v_guests NOT BETWEEN 1 AND 100) THEN
  RAISE EXCEPTION 'Enter valid dine-in people count';
 END IF;
 IF v_type='takeaway' AND (v_guests IS NOT NULL OR v_table IS NOT NULL) THEN
  RAISE EXCEPTION 'Takeaway cannot include diner count or table';
 END IF;
 INSERT INTO public.bite_pos_bill_service(order_id,restaurant_id,service_type,guest_count,table_id)
 VALUES(v_order,v_rid,v_type,v_guests,v_table);
 RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION private.bite_pos_visit_from_property_command_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_restaurant uuid;
 v_order uuid;
 v_creator uuid;
 v_channel text;
 v_visit text;
 v_count integer;
begin
 if new.action <> 'pos_sale' then return new; end if;
 v_visit:=new.payload->>'pos_visit_type';
 if v_visit is null then return new; end if;
 if v_visit is null or v_visit not in('dine_in','takeaway') then
  raise exception 'Valid restaurant POS service type required' using errcode='22023';
 end if;
 if v_visit='dine_in' then
  if new.payload->>'guest_count' is null
     or (new.payload->>'guest_count')!~'^[0-9]{1,3}$' then
   raise exception 'Enter an integer number of dine-in guests' using errcode='22023';
  end if;
  v_count:=(new.payload->>'guest_count')::integer;
  if v_count not between 1 and 200 then
   raise exception 'Dine-in people must be between 1 and 200' using errcode='22023';
  end if;
 else
  if new.payload->>'guest_count' is not null then
   raise exception 'Takeaway does not count seated restaurant guests' using errcode='22023';
  end if;
 end if;
 v_restaurant:=(new.payload->>'restaurant_id')::uuid;
 v_order:=(new.result->>'order_id')::uuid;
 select o.created_by,o.channel into v_creator,v_channel from public.orders o
 where o.id=v_order and o.restaurant_id=v_restaurant
  and o.order_code='POS-'||new.request_id::text
  and o.created_at>now()-interval '5 minutes';
 if not found then
  raise exception 'POS property visit order not found' using errcode='42501';
 end if;
 if v_creator is distinct from new.created_by then
  raise exception 'POS property visit actor mismatch' using errcode='42501';
 end if;
 if v_channel is distinct from
    (case when v_visit='dine_in' then 'POS - Dine-in' else 'POS - Takeaway' end) then
  raise exception 'POS visit channel mismatch' using errcode='42501';
 end if;
 if not exists (
  select 1 from public.bite_property_outlets l
  where l.property_id=new.property_id and l.restaurant_id=v_restaurant
 ) then
  raise exception 'POS visit property access mismatch' using errcode='42501';
 end if;
 insert into public.restaurant_pos_visit_details
  (order_id,restaurant_id,visit_type,guest_count,recorded_by)
 values (v_order,v_restaurant,v_visit,v_count,new.created_by);
 return new;
end;
$function$;
REVOKE ALL ON FUNCTION private.bite_paid_active_offer(uuid,timestamptz),private.bite_limit_paid_active_rooms(),private.bite_pos_service_from_property_command(),private.bite_pos_visit_from_property_command_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON bite_pos_bill_service FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('pos_entry');
CREATE TRIGGER bite_pos_service_after_property_command AFTER INSERT ON bite_property_commands FOR EACH ROW EXECUTE FUNCTION private.bite_pos_service_from_property_command();
CREATE TRIGGER bite_pos_visit_on_property_command_v1 AFTER INSERT ON bite_property_commands FOR EACH ROW WHEN (new.action = 'pos_sale'::text) EXECUTE FUNCTION private.bite_pos_visit_from_property_command_v1();
CREATE TRIGGER bite_limit_paid_active_rooms BEFORE INSERT OR UPDATE OF active, property_id ON bite_rooms FOR EACH ROW EXECUTE FUNCTION private.bite_limit_paid_active_rooms();
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_pos_visit_details FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('pos_entry');
-- Only existing mapped Owner, hotel-only canonical reservation setup.
-- General check-in, payments, deposit/folio mutation, provider and POS writes stay locked.
CREATE FUNCTION bite_partner_stage_private.website_booking_scope(p_property uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_owner_context();
 IF private.bite_property_role(p_property) IS DISTINCT FROM 'owner'
 OR NOT EXISTS(SELECT 1 FROM public.bite_properties p WHERE p.id=p_property AND p.business_type='hotel')
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets WHERE property_id=p_property)
 THEN RAISE EXCEPTION 'Scoped staging hotel Owner required' USING errcode='42501'; END IF;
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_reservation_quote(p_property uuid,p_details jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 IF jsonb_typeof(p_details) IS DISTINCT FROM 'object' OR coalesce(p_details->>'mode','reserve')<>'reserve'
 OR coalesce((p_details->>'terms_at_checkin')::boolean,false)
 THEN RAISE EXCEPTION 'Reservation quote only in closed staging' USING errcode='22023'; END IF;
 RETURN private.bite_reservation_quote(p_property,p_details);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_reservation_command(p_property uuid,p_action text,p_payload jsonb,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 IF p_request IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR p_action IS NULL
 OR p_action NOT IN ('room_save','guest_save','reserve','cancel') THEN
  RAISE EXCEPTION 'Only scoped non-payment reservation commands available' USING errcode='42501';
 END IF;
 IF p_action='room_save' AND EXISTS(SELECT 1 FROM jsonb_object_keys(p_payload) k WHERE k NOT IN ('id','number','room_type','floor','nightly_rate','adults','children','active')) THEN
  RAISE EXCEPTION 'Unsupported room setup fields' USING errcode='22023';
 ELSIF p_action='guest_save' AND (EXISTS(SELECT 1 FROM jsonb_object_keys(p_payload) k WHERE k NOT IN ('id','full_name','phone','country','email','address','id_type','id_last4','is_oci'))
 OR coalesce(p_payload->>'id_last4','')<>'' OR coalesce(p_payload->>'id_type','')<>'') THEN
  RAISE EXCEPTION 'No identity documents or identifiers in this staged reservation path' USING errcode='22023';
 ELSIF p_action='reserve' AND (EXISTS(SELECT 1 FROM jsonb_object_keys(p_payload) k WHERE k NOT IN ('guest_id','room_id','arrival','departure','adults','children','nightly_rate','booking_source','booking_reference','booking_mode','quote_hash','compliance_note','arrival_time'))
 OR coalesce(p_payload->>'booking_mode','reserve')<>'reserve' OR nullif(p_payload->>'quote_hash','') IS NULL) THEN
  RAISE EXCEPTION 'Fresh reservation quote required; check-in/advance still gated' USING errcode='22023';
 ELSIF p_action='cancel' AND (EXISTS(SELECT 1 FROM jsonb_object_keys(p_payload) k WHERE k<>'id')
 OR NOT EXISTS(SELECT 1 FROM public.bite_stays s WHERE s.property_id=p_property AND s.id=(p_payload->>'id')::uuid AND s.status IN ('reserved','cancelled'))) THEN
  RAISE EXCEPTION 'Only existing non-occupied reservations can be cancelled here' USING errcode='42501';
 END IF;
 RETURN private.bite_hotel_account_command(p_property,p_action,p_payload,p_request);
END $s$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_booking_scope(uuid),bite_partner_stage_private.website_reservation_quote(uuid,jsonb),bite_partner_stage_private.website_reservation_command(uuid,text,jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_reservation_quote(uuid,jsonb),bite_partner_stage_private.website_reservation_command(uuid,text,jsonb,uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.bite_reservation_quote(p_property uuid,p_details jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_reservation_quote(p_property,p_details) $s$;
CREATE OR REPLACE FUNCTION public.bite_property_command(p_property uuid,p_action text,p_payload jsonb,p_request uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_reservation_command(p_property,p_action,p_payload,p_request) $s$;
REVOKE ALL ON FUNCTION public.bite_reservation_quote(uuid,jsonb),public.bite_property_command(uuid,text,jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_reservation_quote(uuid,jsonb),public.bite_property_command(uuid,text,jsonb,uuid) TO authenticated;
-- Actual hosted SQL workflow verification, in a subtransaction that MUST roll back.
-- Simulated existing scoped Owner JWT claims; not a signed token or browser acceptance.
DO $verify$
DECLARE actor uuid; sid uuid; claims jsonb; pid uuid; rid uuid; gid uuid; bid uuid; req uuid:=gen_random_uuid(); d date:=(now() AT TIME ZONE 'Asia/Kolkata')::date+2; quote jsonb; details jsonb; booked jsonb; again jsonb; rejected boolean:=false; unknown_id uuid:=gen_random_uuid();
BEGIN
 SELECT i.user_id,s.id INTO STRICT actor,sid FROM bite_partner_stage_private.website_owner_identity i
 JOIN LATERAL(SELECT a.id FROM auth.sessions a WHERE a.user_id=i.user_id AND (a.not_after IS NULL OR a.not_after>now()) ORDER BY a.created_at DESC LIMIT 1)s ON true;
 BEGIN
  claims:=jsonb_build_object('sub',actor::text,'role','authenticated','session_id',sid::text,'exp',floor(extract(epoch FROM now()+interval '5 minutes')));
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  PERFORM set_config('request.jwt.claim',claims::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT public.bite_create_property('ROLLBACK ONLY - reservation verification','hotel',gen_random_uuid()) INTO pid;
  SELECT (public.bite_property_command(pid,'room_save',jsonb_build_object('number','QA-1','room_type','QA','nightly_rate',100,'adults',2,'children',1),gen_random_uuid())->>'id')::uuid INTO rid;
  SELECT (public.bite_property_command(pid,'guest_save',jsonb_build_object('full_name','ROLLBACK ONLY','phone','0000000000','country','India'),gen_random_uuid())->>'id')::uuid INTO gid;
  IF rid IS NULL OR gid IS NULL THEN RAISE EXCEPTION 'Room or guest setup failed'; END IF;
  details:=jsonb_build_object('room_id',rid,'guest_id',gid,'arrival',d,'departure',d+1,'adults',1,'children',0,'nightly_rate',100,'booking_mode','reserve','booking_source','phone');
  SELECT public.bite_reservation_quote(pid,details||jsonb_build_object('mode','reserve')) INTO quote;
  IF nullif(quote->>'quote_hash','') IS NULL OR (quote->>'total')::numeric IS DISTINCT FROM 100::numeric THEN RAISE EXCEPTION 'Canonical quote failed'; END IF;
  details:=details||jsonb_build_object('quote_hash',quote->>'quote_hash');
  SELECT public.bite_property_command(pid,'reserve',details,req) INTO booked;
  bid:=(booked->>'id')::uuid;
  SELECT public.bite_property_command(pid,'reserve',details,req) INTO again;
  IF bid IS NULL OR booked IS DISTINCT FROM again THEN RAISE EXCEPTION 'Booking replay failed'; END IF;
  BEGIN
   PERFORM public.bite_property_command(pid,'reserve',details,gen_random_uuid());
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM NOT LIKE '%Room unavailable%' AND SQLERRM NOT LIKE '%Room already reserved%' THEN RAISE; END IF;
   rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Overlapping booking allowed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.bite_hotel_workspace(pid)->'stays') a WHERE a->>'id'=bid::text AND a->>'status'='reserved') THEN RAISE EXCEPTION 'Booking not in workspace'; END IF;
  BEGIN PERFORM public.bite_property_command(pid,'checkin',jsonb_build_object('id',bid),gen_random_uuid()); RAISE EXCEPTION 'Check-in unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.bite_reservation_quote(unknown_id,details); RAISE EXCEPTION 'Unknown property unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.bite_property_command(pid,'cancel',jsonb_build_object('id',bid),gen_random_uuid());
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.bite_hotel_workspace(pid)->'stays') a WHERE a->>'id'=bid::text AND a->>'status'='reserved') THEN RAISE EXCEPTION 'Cancellation did not release reservation'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_set(claims,'{session_id}',to_jsonb(unknown_id::text))::text,true);
  PERFORM set_config('request.jwt.claim',jsonb_set(claims,'{session_id}',to_jsonb(unknown_id::text))::text,true);
  BEGIN PERFORM public.bite_property_command(pid,'room_save','{}'::jsonb,gen_random_uuid()); RAISE EXCEPTION 'Invalid session allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'SET LOCAL ROLE NONE';
  IF (SELECT count(*) FROM public.bite_stays WHERE property_id=pid AND id=bid AND status='cancelled')<>1
  OR (SELECT count(*) FROM public.bite_folios WHERE property_id=pid AND stay_id=bid AND status='settled')<>1
  OR EXISTS(SELECT 1 FROM public.bite_folio_entries WHERE property_id=pid)
  OR EXISTS(SELECT 1 FROM public.bite_pos_bill_service)
  OR EXISTS(SELECT 1 FROM public.restaurant_pos_visit_details) THEN RAISE EXCEPTION 'Canonical cancellation/financial/linkage postcondition failed'; END IF;
  RAISE EXCEPTION USING ERRCODE='BX002',MESSAGE='Rollback-only reservation verification successful';
 EXCEPTION WHEN SQLSTATE 'BX002' THEN NULL;
 END;
END $verify$;
DO $post$
DECLARE r text; t text; f text;
BEGIN
 IF EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_property_members)
 OR EXISTS(SELECT 1 FROM public.bite_businesses) OR EXISTS(SELECT 1 FROM public.bite_rooms)
 OR EXISTS(SELECT 1 FROM public.bite_guests) OR EXISTS(SELECT 1 FROM public.bite_stays)
 OR EXISTS(SELECT 1 FROM public.bite_folios) OR EXISTS(SELECT 1 FROM public.bite_folio_entries)
 OR EXISTS(SELECT 1 FROM public.bite_property_commands) OR EXISTS(SELECT 1 FROM public.bite_property_audit)
 OR EXISTS(SELECT 1 FROM public.bite_live_checkout_intents) OR EXISTS(SELECT 1 FROM public.bite_refund_jobs)
 OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal AND t.tgenabled='O')<>32
 OR NOT has_function_privilege('authenticated','public.bite_property_command(uuid,text,jsonb,uuid)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.bite_reservation_quote(uuid,jsonb)','EXECUTE')
 OR has_schema_privilege('authenticated','private','USAGE')
 THEN RAISE EXCEPTION 'Unexpected rollback/activation state'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  FOREACH t IN ARRAY ARRAY['private.bite_subscription_offers','private.bite_paid_subscription_attempts','private.bite_paid_subscription_receipts','private.bite_paid_subscription_terms','public.bite_pos_bill_service','public.restaurant_pos_visit_details'] LOOP
   IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=t::regclass)
   OR has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
   OR has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Unsafe table privilege'; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['private.bite_paid_active_offer(uuid,timestamptz)','private.bite_limit_paid_active_rooms()','private.bite_pos_service_from_property_command()','private.bite_pos_visit_from_property_command_v1()','public.bite_booking_with_deposit(uuid,text,jsonb,uuid)','public.bite_family_booking(uuid,jsonb,uuid)','public.bite_front_desk_command(uuid,text,jsonb,uuid)'] LOOP
   IF has_function_privilege(r,to_regprocedure(f),'EXECUTE') THEN RAISE EXCEPTION 'Unsafe operational function privilege %',f; END IF;
  END LOOP;
  IF r<>'authenticated' AND (has_function_privilege(r,'public.bite_property_command(uuid,text,jsonb,uuid)','EXECUTE') OR has_function_privilege(r,'public.bite_reservation_quote(uuid,jsonb)','EXECUTE')) THEN RAISE EXCEPTION 'Unsafe reservation function privilege'; END IF;
 END LOOP;
END $post$;
COMMIT;
