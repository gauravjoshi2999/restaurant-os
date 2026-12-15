-- Hosted isolated Partner staging only. No production or recovery project.
-- Exact canonical structural statements, helper bodies and SELECT policies from
-- fixture blob eaceb8968ad4854d5b942149193005cac267ff4c. No fixture replay, seed data, public RPC, trigger,
-- provider action, or grants to browser/server API roles.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '45s';
SET LOCAL search_path = pg_catalog, public;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.owner_scope(uuid)') IS NULL
 OR to_regnamespace('private') IS NOT NULL
 OR (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity AND c.relname=ANY(ARRAY['bite_businesses','bite_properties','bite_property_members','bite_property_outlets','bite_rooms','bite_guests','bite_booking_groups','bite_stays','bite_guest_documents','bite_stay_compliance','bite_folios','bite_folio_entries','bite_guest_folio_links','bite_service_tasks']::text[]))<>14
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY(ARRAY['bite_property_staff_permissions','bite_property_audit','bite_property_commands']::text[]))
 OR EXISTS(SELECT 1 FROM public.bite_property_members)
 THEN RAISE EXCEPTION 'Not the expected isolated staging foundation'; END IF;
END $guard$;
CREATE SCHEMA private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE "public"."bite_property_staff_permissions" (
  "property_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "permissions" text[] NOT NULL,
  "updated_by" uuid NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
ALTER TABLE public.bite_property_staff_permissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_property_staff_permissions FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE "public"."bite_property_staff_permissions" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."bite_property_staff_permissions" ADD CONSTRAINT "bite_property_staff_permissions_pkey" PRIMARY KEY (property_id, user_id);
ALTER TABLE "public"."bite_property_staff_permissions" ADD CONSTRAINT "bite_property_staff_permissions_property_id_user_id_fkey" FOREIGN KEY (property_id, user_id) REFERENCES bite_property_members(property_id, user_id) ON DELETE CASCADE;
ALTER TABLE "public"."bite_property_staff_permissions" ADD CONSTRAINT "bite_property_staff_permissions_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id);
CREATE TABLE "public"."bite_property_audit" (
  "id" bigint GENERATED ALWAYS AS IDENTITY (SEQUENCE NAME "public"."bite_property_audit_id_seq" START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE) NOT NULL,
  "property_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "action" text NOT NULL,
  "entity_id" uuid,
  "request_id" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
ALTER TABLE public.bite_property_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_property_audit FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE "public"."bite_property_audit" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_property_audit" ADD CONSTRAINT "bite_property_audit_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_property_audit" ADD CONSTRAINT "bite_property_audit_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_property_audit" ADD CONSTRAINT "bite_property_audit_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
CREATE INDEX bite_property_audit_scope ON public.bite_property_audit USING btree (property_id, created_at DESC);
CREATE TABLE "public"."bite_property_commands" (
  "property_id" uuid NOT NULL,
  "request_id" uuid NOT NULL,
  "action" text NOT NULL,
  "payload" jsonb NOT NULL,
  "result" jsonb NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
ALTER TABLE public.bite_property_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_property_commands FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE "public"."bite_property_commands" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_property_commands" ADD CONSTRAINT "bite_property_commands_pkey" PRIMARY KEY (property_id, request_id);
ALTER TABLE "public"."bite_property_commands" ADD CONSTRAINT "bite_property_commands_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_property_commands" ADD CONSTRAINT "bite_property_commands_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
REVOKE ALL ON SEQUENCE public.bite_property_audit_id_seq FROM PUBLIC, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.bite_property_role(p_property uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select m.role from public.bite_property_members m
 where m.property_id=p_property and m.user_id=(select auth.uid()) and m.active
 and not public.is_platform_admin()
$function$;

CREATE OR REPLACE FUNCTION private.bite_staff_defaults(p_role text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case when p_role in('manager','receptionist') then array['hotel_rooms','guest_register','reservations','folios','hotel_incidentals','guest_entry','reservation_entry','checkin']
 when p_role='cashier' then array['restaurant_pos','restaurant_menu','dine_in','takeaway','pos_entry','payment_entry']
 when p_role='housekeeping' then array['hotel_rooms','housekeeping','housekeeping_work']
 when p_role='accountant' then array['reporting','folios','expenses'] else '{}'::text[] end
$function$;

CREATE OR REPLACE FUNCTION private.bite_staff_permissions(p_property uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select coalesce(s.permissions,private.bite_staff_defaults(m.role)) from public.bite_property_members m
 left join public.bite_property_staff_permissions s using(property_id,user_id)
 where m.property_id=p_property and m.user_id=(select auth.uid()) and m.active and not public.is_platform_admin()),'{}'::text[])
$function$;

CREATE OR REPLACE FUNCTION private.bite_staff_can(p_property uuid, p_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select auth.uid() is not null and coalesce(private.bite_property_role(p_property)='owner' or
 (private.bite_property_role(p_property) is not null and p_permission=any(private.bite_staff_permissions(p_property))),false)
$function$;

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
$function$;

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
$function$;

CREATE OR REPLACE FUNCTION private.bite_outlet_enabled(p_restaurant uuid, p_capability text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select p_capability=any(p.capabilities) from public.bite_property_outlets o
  join public.bite_properties p on p.id=o.property_id where o.restaurant_id=p_restaurant),true)
$function$;

CREATE OR REPLACE FUNCTION private.bite_assert_staff_action(p_property uuid, p_action text, p_payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare permission text;
begin
 if auth.uid() is null or private.bite_property_role(p_property) is null then raise exception 'Property access denied' using errcode='42501';end if;
 -- Permission changes and commands lock the same property, so revocation cannot race a write.
 perform 1 from public.bite_properties where id=p_property for update;
 if private.bite_property_role(p_property)='owner' then return;end if;
 -- Confirming a saved reservation resubmits its unchanged allocation. This is
 -- part of check-in entry, while an actual room/date/count edit needs stay_manage.
 if p_action='reservation_edit' and private.bite_staff_can(p_property,'checkin')
 and (select coalesce(array_agg(k),array[]::text[]) from jsonb_object_keys(p_payload) k)<@array['id','room_id','arrival','departure','adults','children','arrival_time','terms_at_checkin']
 and exists(select 1 from public.bite_stays st where st.property_id=p_property and st.id=(p_payload->>'id')::uuid and st.status='reserved'
  and st.room_id=(p_payload->>'room_id')::uuid and st.arrival=(p_payload->>'arrival')::date and st.departure=(p_payload->>'departure')::date
  and st.adults=(p_payload->>'adults')::integer and st.children=coalesce((p_payload->>'children')::integer,0)) then return;end if;

 permission:=case
 when p_action='guest_save' then 'guest_entry'
 when p_action in('reserve','reserve_group') then 'reservation_entry'
 when p_action='checkin' then 'checkin'
 when p_action in('reservation_edit','move','extend','cancel','no_show','compliance_save') then 'stay_manage'
 when p_action in('checkout','checkout_collect','booking_checkout_collect','apply_checkout_policy','payer_split','split_bill','late_checkout') then 'checkout'
 when p_action='booking_bill' then 'folios'
 when p_action in('payment','deposit_hold','deposit_apply','deposit_return') then 'payment_entry'
 when p_action in('payment_confirm','payment_void','account_note') then 'payment_verify'
 when p_action in('charge','room_post','room_pos','room_reconcile') then 'room_charge'
 when p_action='pos_sale' then 'pos_entry'
 when p_action in('discount','reverse') then 'discount'
 when p_action in('refund','refund_request','refund_decide') then 'refund'
 when p_action='room_save' then 'room_manage'
 when p_action in('room_status','room_privacy') then 'housekeeping_work'
 when p_action='task_update' then case when exists(select 1 from public.bite_service_tasks where property_id=p_property and id=(p_payload->>'id')::uuid and kind='room_service') then 'room_service_work' else 'housekeeping_work' end
 when p_action='expense' then 'expense_entry'
 when p_action='daybook_entry' then 'daybook_entry'
 when p_action='close_shift' then 'close_day'
 when p_action='abandon_checkin' then 'reservation_entry'
 else 'owner_only' end;
 if not private.bite_staff_can(p_property,permission) then raise exception 'Owner has not allowed this action: %',p_action using errcode='42501';end if;
 if p_action='reserve' and coalesce((p_payload->>'advance_amount')::numeric,0)>0 and not private.bite_staff_can(p_property,'payment_entry') then raise exception 'Owner permission required to record an advance' using errcode='42501';end if;
 if p_action in('reserve','payment','checkout_collect') and coalesce((p_payload->>'advance_verified')::boolean,(p_payload->>'verified')::boolean,false) and not private.bite_staff_can(p_property,'payment_verify') then raise exception 'Owner permission required to verify a bank receipt' using errcode='42501';end if;
end $function$;

CREATE OR REPLACE FUNCTION private.bite_folio_totals(p_folio uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object(
  'charges',coalesce(sum(case when kind='charge' then amount+tax_amount when kind in ('discount','reversal') then -amount-tax_amount else 0 end) filter(where status='confirmed'),0),
  'paid',coalesce(sum(case when kind in ('payment','advance','deposit_apply') then amount when kind='refund' then -amount else 0 end) filter(where status='confirmed'),0),
  'balance',coalesce(sum(case when kind='charge' then amount+tax_amount when kind in ('discount','reversal','payment','advance','deposit_apply') then -amount-tax_amount when kind='refund' then amount else 0 end) filter(where status='confirmed'),0),
  'deposit_held',coalesce(sum(case when kind='deposit_hold' then amount when kind in ('deposit_return','deposit_apply') then -amount else 0 end) filter(where status='confirmed'),0),
  'pending',coalesce(sum(amount) filter(where status='pending'),0))
 from public.bite_folio_entries where folio_id=p_folio
$function$;

CREATE OR REPLACE FUNCTION private.bite_audit_search(p_property uuid, p_query text, p_before bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if not private.bite_can(p_property,'reporting') then raise exception 'Audit access denied' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(x),'[]'::jsonb) from (select id,action,entity_id,actor_id,created_at from public.bite_property_audit where property_id=p_property and (p_before is null or id<p_before) and (coalesce(p_query,'')='' or action ilike '%'||left(p_query,100)||'%' or entity_id::text ilike '%'||left(p_query,100)||'%') order by id desc limit 100) x);
end $function$;

CREATE OR REPLACE FUNCTION private.bite_room_charge_targets(p_property uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if not private.bite_can(p_property,'charge_to_room') then raise exception 'Room charge access denied' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('folio_id',f.id,'stay_id',s.id,'room',r.number,'guest',g.full_name))
 from public.bite_stays s join public.bite_folios f on f.stay_id=s.id join public.bite_rooms r on r.id=s.room_id join public.bite_guests g on g.id=s.guest_id
 where s.property_id=p_property and s.status='in_house' and f.status='open'),'[]'::jsonb);
end $function$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC, anon, authenticated, service_role;
CREATE POLICY "booking_groups_read" ON "public"."bite_booking_groups" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'reservations'::text));
CREATE POLICY "entries_read" ON "public"."bite_folio_entries" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'folios'::text));
CREATE POLICY "folios_read" ON "public"."bite_folios" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'folios'::text));
CREATE POLICY "guest_documents_read" ON "public"."bite_guest_documents" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((private.bite_can(property_id, 'guest_register'::text) AND (status <> 'deleted'::text)));
CREATE POLICY "guests_read" ON "public"."bite_guests" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'guest_register'::text));
CREATE POLICY "property_read" ON "public"."bite_properties" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(id, 'membership'::text));
CREATE POLICY "property_audit_read" ON "public"."bite_property_audit" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'reporting'::text));
CREATE POLICY "property_members_read" ON "public"."bite_property_members" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((user_id = ( SELECT auth.uid() AS uid)) OR private.bite_can(property_id, 'manage_modules'::text)));
CREATE POLICY "property_outlets_read" ON "public"."bite_property_outlets" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'membership'::text));
CREATE POLICY "staff_permissions_read" ON "public"."bite_property_staff_permissions" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((user_id = ( SELECT auth.uid() AS uid)) OR (private.bite_property_role(property_id) = 'owner'::text)));
CREATE POLICY "rooms_read" ON "public"."bite_rooms" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'hotel_rooms'::text));
CREATE POLICY "property_service_read" ON "public"."bite_service_tasks" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((((kind = 'cleaning'::text) AND private.bite_can(property_id, 'housekeeping'::text)) OR ((kind = 'room_service'::text) AND private.bite_can(property_id, 'room_service'::text))));
CREATE POLICY "property_compliance_read" ON "public"."bite_stay_compliance" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'guest_register'::text));
CREATE POLICY "stays_read" ON "public"."bite_stays" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'reservations'::text));
DO $post$
DECLARE r record; role_name name; test_id uuid:='00000000-0000-0000-0000-000000000000';
BEGIN
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private')<>11 THEN RAISE EXCEPTION 'Helper count mismatch'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename=ANY(ARRAY['bite_businesses','bite_properties','bite_property_members','bite_property_outlets','bite_rooms','bite_guests','bite_booking_groups','bite_stays','bite_guest_documents','bite_stay_compliance','bite_folios','bite_folio_entries','bite_guest_folio_links','bite_service_tasks','bite_property_staff_permissions','bite_property_audit','bite_property_commands']::text[]))<>14 THEN RAISE EXCEPTION 'Policy count mismatch'; END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role']::name[] LOOP
  IF has_schema_privilege(role_name,'private','USAGE,CREATE') OR has_sequence_privilege(role_name,'public.bite_property_audit_id_seq','USAGE,SELECT,UPDATE') THEN RAISE EXCEPTION 'Unexpected schema/sequence ACL'; END IF;
  IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND has_function_privilege(role_name,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'Unexpected helper EXECUTE'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY(ARRAY['bite_businesses','bite_properties','bite_property_members','bite_property_outlets','bite_rooms','bite_guests','bite_booking_groups','bite_stays','bite_guest_documents','bite_stay_compliance','bite_folios','bite_folio_entries','bite_guest_folio_links','bite_service_tasks','bite_property_staff_permissions','bite_property_audit','bite_property_commands']::text[]) AND (has_table_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) THEN RAISE EXCEPTION 'Unexpected API access'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity AND c.relname=ANY(ARRAY['bite_businesses','bite_properties','bite_property_members','bite_property_outlets','bite_rooms','bite_guests','bite_booking_groups','bite_stays','bite_guest_documents','bite_stay_compliance','bite_folios','bite_folio_entries','bite_guest_folio_links','bite_service_tasks','bite_property_staff_permissions','bite_property_audit','bite_property_commands']::text[]))<>17 THEN RAISE EXCEPTION 'RLS table count mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.bite_property_staff_permissions) OR EXISTS(SELECT 1 FROM public.bite_property_audit) OR EXISTS(SELECT 1 FROM public.bite_property_commands) THEN RAISE EXCEPTION 'Unexpected new data'; END IF;
 IF auth.uid() IS NOT NULL OR private.bite_property_role(test_id) IS NOT NULL OR private.bite_staff_permissions(test_id)<>'{}'::text[] OR private.bite_staff_can(test_id,'reporting') IS DISTINCT FROM false OR private.bite_can(test_id,'membership') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Unauthenticated helper denial failed'; END IF;
 BEGIN PERFORM private.bite_assert_staff_action(test_id,'checkin','{}'::jsonb); RAISE EXCEPTION 'Unauthenticated staff command unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM private.bite_room_charge_targets(test_id); RAISE EXCEPTION 'Unauthenticated room charge read unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM private.bite_audit_search(test_id,'',NULL); RAISE EXCEPTION 'Unauthenticated audit read unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (private.bite_folio_totals(test_id)->>'balance')::numeric<>0 THEN RAISE EXCEPTION 'Empty folio total mismatch'; END IF;
END $post$;
COMMIT;
