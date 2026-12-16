-- Existing isolated hosted website staging only; not a production release.
-- Canonical baseline blob eaceb8968ad4854d5b942149193005cac267ff4c; private helpers and public contracts locked.
-- No seed, active trigger, provider, payment, or new API role grant.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '45s';
SET LOCAL search_path = pg_catalog, public;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.owner_scope(uuid)') IS NULL
 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private')<>11
 OR to_regprocedure('private.bite_can(uuid,text)') IS NULL
 OR to_regprocedure('private.bite_folio_totals(uuid)') IS NULL
 OR EXISTS(SELECT 1 FROM public.bite_property_members)
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY(ARRAY['bite_property_expenses','bite_folio_refund_requests','bite_outlet_applications','bite_invoice_series','bite_property_ui_preferences']::text[]))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='private' AND p.proname=ANY(ARRAY['bite_financial_year','bite_check_room_timing','bite_reservation_quote','bite_hotel_workspace_before_remaining','bite_hotel_workspace_before_staff_permissions','bite_hotel_workspace','bite_owner_context_before_remaining','bite_owner_context_before_staff_permissions','bite_owner_context','bite_create_property']::text[])) OR (n.nspname='public' AND p.proname=ANY(ARRAY['bite_create_property','bite_reservation_quote','bite_hotel_workspace','bite_owner_context']::text[])))
 THEN RAISE EXCEPTION 'Not expected isolated staging permission foundation'; END IF;
END $guard$;
CREATE TABLE "public"."bite_property_expenses" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "description" text NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "expense_date" date NOT NULL,
  "method" text NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
ALTER TABLE public.bite_property_expenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_property_expenses FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE "public"."bite_property_expenses" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_property_expenses" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_property_expenses" ADD CONSTRAINT "bite_property_expenses_amount_check" CHECK (amount > 0::numeric AND amount <= 999999999999.99);
ALTER TABLE "public"."bite_property_expenses" ADD CONSTRAINT "bite_property_expenses_description_check" CHECK (length(TRIM(BOTH FROM description)) >= 1 AND length(TRIM(BOTH FROM description)) <= 250);
ALTER TABLE "public"."bite_property_expenses" ADD CONSTRAINT "bite_property_expenses_method_check" CHECK (method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text]));
ALTER TABLE "public"."bite_property_expenses" ADD CONSTRAINT "bite_property_expenses_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_property_expenses" ADD CONSTRAINT "bite_property_expenses_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_property_expenses" ADD CONSTRAINT "bite_property_expenses_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
CREATE INDEX bite_property_expenses_scope ON public.bite_property_expenses USING btree (property_id, expense_date);
CREATE TABLE "public"."bite_folio_refund_requests" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "folio_id" uuid NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "method" text NOT NULL,
  "status" text NOT NULL,
  "reason" text NOT NULL,
  "reference" text NOT NULL,
  "entry_id" uuid,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
ALTER TABLE public.bite_folio_refund_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_folio_refund_requests FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE "public"."bite_folio_refund_requests" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_folio_refund_requests" ALTER COLUMN "status" SET DEFAULT 'requested'::text;
ALTER TABLE "public"."bite_folio_refund_requests" ALTER COLUMN "reference" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_folio_refund_requests" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_folio_refund_requests" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."bite_folio_refund_requests" ADD CONSTRAINT "bite_folio_refund_requests_amount_check" CHECK (amount >= 0.01 AND amount <= 999999999999.99);
ALTER TABLE "public"."bite_folio_refund_requests" ADD CONSTRAINT "bite_folio_refund_requests_entry_id_key" UNIQUE (entry_id);
ALTER TABLE "public"."bite_folio_refund_requests" ADD CONSTRAINT "bite_folio_refund_requests_method_check" CHECK (method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text]));
ALTER TABLE "public"."bite_folio_refund_requests" ADD CONSTRAINT "bite_folio_refund_requests_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_folio_refund_requests" ADD CONSTRAINT "bite_folio_refund_requests_reason_check" CHECK (length(TRIM(BOTH FROM reason)) >= 1 AND length(TRIM(BOTH FROM reason)) <= 250);
ALTER TABLE "public"."bite_folio_refund_requests" ADD CONSTRAINT "bite_folio_refund_requests_reference_check" CHECK (length(reference) <= 100);
ALTER TABLE "public"."bite_folio_refund_requests" ADD CONSTRAINT "bite_folio_refund_requests_status_check" CHECK (status = ANY (ARRAY['requested'::text, 'processing'::text, 'paid'::text, 'failed'::text, 'cancelled'::text]));
ALTER TABLE "public"."bite_folio_refund_requests" ADD CONSTRAINT "bite_folio_refund_requests_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_folio_refund_requests" ADD CONSTRAINT "bite_folio_refund_requests_entry_id_fkey" FOREIGN KEY (entry_id) REFERENCES bite_folio_entries(id);
ALTER TABLE "public"."bite_folio_refund_requests" ADD CONSTRAINT "bite_folio_refund_requests_property_id_folio_id_fkey" FOREIGN KEY (property_id, folio_id) REFERENCES bite_folios(property_id, id);
CREATE INDEX bite_refund_requests_scope ON public.bite_folio_refund_requests USING btree (property_id, folio_id, status);
CREATE TABLE "public"."bite_outlet_applications" (
  "restaurant_id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "submitted_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
ALTER TABLE public.bite_outlet_applications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_outlet_applications FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE "public"."bite_outlet_applications" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_outlet_applications" ADD CONSTRAINT "bite_outlet_applications_pkey" PRIMARY KEY (restaurant_id);
ALTER TABLE "public"."bite_outlet_applications" ADD CONSTRAINT "bite_outlet_applications_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_outlet_applications" ADD CONSTRAINT "bite_outlet_applications_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "public"."bite_outlet_applications" ADD CONSTRAINT "bite_outlet_applications_submitted_by_fkey" FOREIGN KEY (submitted_by) REFERENCES auth.users(id);
CREATE TABLE "public"."bite_invoice_series" (
  "property_id" uuid NOT NULL,
  "financial_year" text NOT NULL,
  "prefix" text NOT NULL,
  "next_number" integer NOT NULL,
  "last_number" integer NOT NULL
);
ALTER TABLE public.bite_invoice_series ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_invoice_series FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE "public"."bite_invoice_series" ALTER COLUMN "prefix" SET DEFAULT 'B'::text;
ALTER TABLE "public"."bite_invoice_series" ALTER COLUMN "next_number" SET DEFAULT 1;
ALTER TABLE "public"."bite_invoice_series" ALTER COLUMN "last_number" SET DEFAULT 0;
ALTER TABLE "public"."bite_invoice_series" ADD CONSTRAINT "bite_invoice_series_next_number_check" CHECK (next_number >= 1 AND next_number <= 1000000);
ALTER TABLE "public"."bite_invoice_series" ADD CONSTRAINT "bite_invoice_series_pkey" PRIMARY KEY (property_id, financial_year);
ALTER TABLE "public"."bite_invoice_series" ADD CONSTRAINT "bite_invoice_series_prefix_check" CHECK (prefix ~ '^[A-Z0-9]{1,3}$'::text);
ALTER TABLE "public"."bite_invoice_series" ADD CONSTRAINT "bite_invoice_series_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
CREATE TABLE "public"."bite_property_ui_preferences" (
  "property_id" uuid NOT NULL,
  "show_housekeeping" boolean NOT NULL
);
ALTER TABLE public.bite_property_ui_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_property_ui_preferences FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE "public"."bite_property_ui_preferences" ALTER COLUMN "show_housekeeping" SET DEFAULT false;
ALTER TABLE "public"."bite_property_ui_preferences" ADD CONSTRAINT "bite_property_ui_preferences_pkey" PRIMARY KEY (property_id);
ALTER TABLE "public"."bite_property_ui_preferences" ADD CONSTRAINT "bite_property_ui_preferences_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id) ON DELETE CASCADE;
CREATE OR REPLACE FUNCTION private.bite_financial_year(p_at timestamp with time zone, p_timezone text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select to_char(make_date(extract(year from p_at at time zone p_timezone)::int-case when extract(month from p_at at time zone p_timezone)<4 then 1 else 0 end,4,1),'YY')||'-'||
 to_char(make_date(extract(year from p_at at time zone p_timezone)::int+case when extract(month from p_at at time zone p_timezone)>=4 then 1 else 0 end,4,1),'YY')
$function$;

CREATE OR REPLACE FUNCTION private.bite_check_room_timing(p_property uuid, p_room uuid, p_arrival date, p_departure date, p_ignore uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$declare pr public.bite_properties;begin
 select * into strict pr from public.bite_properties where id=p_property;
 if exists(select 1 from public.bite_stays s where s.property_id=p_property and s.room_id=p_room and s.id is distinct from p_ignore and s.status in ('reserved','in_house')
 and s.departure=p_arrival and coalesce(s.expected_checkout_at,(s.departure+pr.checkout_time) at time zone pr.timezone)+make_interval(mins=>coalesce((s.policy_snapshot->>'turnover_minutes')::integer,0))>(p_arrival+pr.checkin_time) at time zone pr.timezone) then raise exception 'Approved late checkout and cleaning time conflict with this arrival';end if;
end $function$;

CREATE OR REPLACE FUNCTION private.bite_reservation_quote(p_property uuid, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pr public.bite_properties;r public.bite_rooms;prior public.bite_stays;a date;d date;rate numeric;nightly numeric;total numeric;early numeric:=0;fee_tax numeric;cfg jsonb;v jsonb;ignored uuid;begin
 if not private.bite_can(p_property,'reservations') then raise exception 'Reservation access denied' using errcode='42501';end if;
 select * into strict pr from public.bite_properties where id=p_property;
 select * into strict r from public.bite_rooms where id=(p_details->>'room_id')::uuid and property_id=p_property and active;
 ignored:=nullif(p_details->>'stay_id','')::uuid;
 if ignored is not null then select * into strict prior from public.bite_stays where id=ignored and property_id=p_property and status='reserved';end if;
 cfg:=case when ignored is null then pr.hotel_policy else prior.policy_snapshot end;
 a:=(p_details->>'arrival')::date;d:=(p_details->>'departure')::date;
 if a is null or d is null or d<=a or d-a>365 or coalesce((p_details->>'adults')::integer,0) not between 1 and (case when coalesce((p_details->>'terms_at_checkin')::boolean,false)or coalesce((prior.policy_snapshot->>'terms_at_checkin')::boolean,false)then 20 else coalesce(r.adults,20)end) or coalesce((p_details->>'children')::integer,0) not between 0 and (case when coalesce((p_details->>'terms_at_checkin')::boolean,false)or coalesce((prior.policy_snapshot->>'terms_at_checkin')::boolean,false)then 20 else coalesce(r.children,20)end) then raise exception 'Check stay dates and room occupancy';end if;
 if r.housekeeping='blocked' or exists(select 1 from public.bite_stays where room_id=r.id and id is distinct from ignored and status in ('reserved','in_house') and daterange(arrival,departure,'[)')&&daterange(a,d,'[)')) then raise exception 'Room unavailable for these dates';end if;
 perform private.bite_check_room_timing(p_property,r.id,a,d,ignored);
 if p_details->>'mode'='checkin' then
  if r.housekeeping='blocked'or(coalesce((select pref.show_housekeeping from public.bite_property_ui_preferences pref where pref.property_id=p_property),false)and r.housekeeping<>'ready')or exists(select 1 from public.bite_stays where room_id=r.id and id is distinct from ignored and status='in_house') then raise exception 'Room is not inspected Ready for arrival';end if;
  if coalesce((cfg->>'reviewed')::boolean,false) and now()<(a+coalesce((cfg->>'checkin_time')::time,pr.checkin_time)) at time zone pr.timezone then early:=coalesce((cfg->>'early_checkin_fee')::numeric,0);end if;
 end if;
 nightly:=case when ignored is not null then prior.nightly_rate else coalesce((p_details->>'nightly_rate')::numeric,r.nightly_rate) end;
 rate:=case when ignored is not null then prior.room_tax_rate when coalesce((pr.tax_profile->>'reviewed')::boolean,false)and nullif(pr.tax_profile->>'gstin','')is not null then case when nightly>7500 then 18 else 5 end else 0 end;
 if nightly is null or nightly not between 0 and 9999999999.99 or nightly<>round(nightly,2) then raise exception 'Enter a valid agreed nightly rent';end if;
 if ignored is null and nightly<>r.nightly_rate and private.bite_property_role(p_property) not in ('owner','manager')and not coalesce((p_details->>'terms_at_checkin')::boolean,false)then raise exception 'Manager approval required for rent override' using errcode='42501';end if;
 fee_tax:=case when ignored is not null or coalesce((pr.tax_profile->>'reviewed')::boolean,false) then coalesce((cfg->>'fee_tax_rate')::numeric,0) else 0 end;
 total:=nightly*(d-a);
 v:=jsonb_build_object('room',total,'room_tax',round(total*rate/100,2),'early_fee',early,'early_tax',round(early*fee_tax/100,2),'total',total+round(total*rate/100,2)+early+round(early*fee_tax/100,2),'nightly_rate',nightly,'policy',cfg);
 return v||jsonb_build_object('quote_hash',md5(v::text));
end $function$;

CREATE OR REPLACE FUNCTION private.bite_hotel_workspace_before_remaining(p_property uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb; begin
 if not private.bite_can(p_property,'membership') then raise exception 'Property access denied' using errcode='42501'; end if;
 result:=jsonb_build_object('rooms','[]'::jsonb,'guests','[]'::jsonb,'stays','[]'::jsonb,'folios','[]'::jsonb,'entries','[]'::jsonb,'audit','[]'::jsonb);
 if private.bite_can(p_property,'hotel_rooms') then result:=result||jsonb_build_object('rooms',(select coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('occupied',exists(select 1 from public.bite_stays s where s.room_id=r.id and s.status='in_house')) order by r.number),'[]'::jsonb) from public.bite_rooms r where property_id=p_property)); end if;
 if private.bite_can(p_property,'manage_modules') then result:=result||jsonb_build_object('members',(select coalesce(jsonb_agg(jsonb_build_object('user_id',m.user_id,'role',m.role,'active',m.active,'email',u.email,
 'display_name',coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email,'Staff account'))),'[]'::jsonb) from public.bite_property_members m join auth.users u on u.id=m.user_id where m.property_id=p_property)); end if;
 if private.bite_can(p_property,'expenses') then result:=result||jsonb_build_object('expenses',(select coalesce(jsonb_agg(e order by e.expense_date desc),'[]'::jsonb) from public.bite_property_expenses e where property_id=p_property)); end if;
 if private.bite_can(p_property,'guest_register') then result:=result||jsonb_build_object('guests',(select coalesce(jsonb_agg(g order by g.created_at desc),'[]'::jsonb) from public.bite_guests g where property_id=p_property)); end if;
 if private.bite_can(p_property,'reservations') then result:=result||jsonb_build_object('stays',(select coalesce(jsonb_agg(s order by s.created_at desc),'[]'::jsonb) from public.bite_stays s where property_id=p_property),
 'groups',(select coalesce(jsonb_agg(g),'[]'::jsonb) from public.bite_booking_groups g where property_id=p_property)); end if;
 if private.bite_can(p_property,'folios') then result:=result||jsonb_build_object('folios',(select coalesce(jsonb_agg(to_jsonb(f)||jsonb_build_object('totals',private.bite_folio_totals(f.id))),'[]'::jsonb) from public.bite_folios f where property_id=p_property),
 'entries',(select coalesce(jsonb_agg(to_jsonb(e)||jsonb_build_object('source_items',(select coalesce(jsonb_agg(jsonb_build_object('name',i.item_name,'quantity',i.quantity,'unit_price',i.unit_price)),'[]'::jsonb) from public.order_items i where i.order_id=e.source_order_id)) order by e.created_at),'[]'::jsonb) from public.bite_folio_entries e where property_id=p_property)); end if;
 if private.bite_can(p_property,'reporting') then result:=result||jsonb_build_object('audit',(select coalesce(jsonb_agg(a),'[]'::jsonb) from (select id,action,entity_id,created_at from public.bite_property_audit where property_id=p_property order by id desc limit 100) a)); end if;
 return result;
end $function$;

CREATE OR REPLACE FUNCTION private.bite_hotel_workspace_before_staff_permissions(p_property uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb;begin
 v:=private.bite_hotel_workspace_before_remaining(p_property);
 v:=v||jsonb_build_object('tasks',(select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object('items',(select coalesce(jsonb_agg(jsonb_build_object('name',item_name,'quantity',quantity)),'[]'::jsonb) from public.order_items where order_id=t.order_id))order by t.created_at),'[]'::jsonb) from public.bite_service_tasks t where t.property_id=p_property and ((t.kind='cleaning' and private.bite_can(p_property,'housekeeping')) or (t.kind='room_service' and private.bite_can(p_property,'room_service')))));
 if private.bite_can(p_property,'housekeeping') or private.bite_can(p_property,'room_service') then v:=v||jsonb_build_object('task_members',(select coalesce(jsonb_agg(jsonb_build_object('user_id',m.user_id,'role',m.role,'name',coalesce(nullif(u.raw_user_meta_data->>'full_name',''),m.role||' account'))),'[]'::jsonb) from public.bite_property_members m join auth.users u on u.id=m.user_id where m.property_id=p_property and m.active and m.role in ('owner','manager','housekeeping','cashier')));end if;
 if private.bite_can(p_property,'folios') then v:=v||jsonb_build_object('refund_requests',(select coalesce(jsonb_agg(r order by r.created_at),'[]'::jsonb) from public.bite_folio_refund_requests r where r.property_id=p_property));end if;
 if private.bite_can(p_property,'guest_register') then v:=v||jsonb_build_object('compliance',(select coalesce(jsonb_agg(c),'[]'::jsonb) from public.bite_stay_compliance c where c.property_id=p_property));end if;
 if private.bite_can(p_property,'manage_modules') then
  v:=v||jsonb_build_object('outlet_applications',(select coalesce(jsonb_agg(jsonb_build_object('restaurant_id',r.id,'name',r.name,'status',r.status,'onboarding_status',r.onboarding_status,'reason',r.onboarding_rejection_reason)),'[]'::jsonb) from public.bite_outlet_applications a join public.restaurants r on r.id=a.restaurant_id where a.property_id=p_property),
   'available_outlets',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'city',r.city,'eligible',r.status='Active' and r.onboarding_status='approved')),'[]'::jsonb) from public.restaurant_members m join public.restaurants r on r.id=m.restaurant_id where m.user_id=auth.uid() and m.role='owner' and not exists(select 1 from public.bite_property_outlets o where o.restaurant_id=r.id)));
 end if;
 v:=v||jsonb_build_object('register_version',1);
 if private.bite_can(p_property,'guest_register')then v:=v||jsonb_build_object('next_register_number',(select coalesce(max(register_number),0)+1 from public.bite_stays where property_id=p_property));end if;
 if private.bite_can(p_property,'manage_modules')then v:=v||jsonb_build_object('invoice_series',(select to_jsonb(s)from public.bite_invoice_series s where property_id=p_property and financial_year=private.bite_financial_year(now(),'Asia/Kolkata')));end if;
 if private.bite_can(p_property,'reservations')then
  v:=v||jsonb_build_object('checkin_attempts',(select coalesce(jsonb_agg(jsonb_build_object('request_id',c.request_id,'action',c.action,'id',c.result->'id','folio_id',c.result->'folio_id')order by c.created_at),'[]'::jsonb)from public.bite_property_commands c where c.property_id=p_property and c.created_by=auth.uid()and c.created_at>=now()-interval '24 hours'and c.action in('guest_save','reserve','checkin')));
 end if;
 return v;end $function$;

CREATE OR REPLACE FUNCTION private.bite_hotel_workspace(p_property uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb;begin
 v:=private.bite_hotel_workspace_before_staff_permissions(p_property);
 if private.bite_property_role(p_property)='owner' then
  v:=v||jsonb_build_object('members',(select coalesce(jsonb_agg(jsonb_build_object('user_id',m.user_id,'role',m.role,'active',m.active,'email',u.email,
  'display_name',coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email,'Staff account'),'permissions',coalesce(s.permissions,private.bite_staff_defaults(m.role)))),'[]'::jsonb)
  from public.bite_property_members m join auth.users u on u.id=m.user_id left join public.bite_property_staff_permissions s using(property_id,user_id) where m.property_id=p_property));
 end if;
 return v;
end $function$;

CREATE OR REPLACE FUNCTION private.bite_owner_context_before_remaining()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or public.is_platform_admin() then return '[]'::jsonb; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'business_type',p.business_type,
  'address',p.address,'phone',p.phone,'tax_profile',p.tax_profile,'checkin_time',p.checkin_time,'checkout_time',p.checkout_time,
  'role',m.role,'capabilities',(select coalesce(jsonb_agg(c),'[]'::jsonb) from unnest(p.capabilities) c where private.bite_can(p.id,c)),
  'configured_capabilities',case when m.role='owner' then to_jsonb(p.capabilities) else null end,
  'can_configure',m.role='owner','outlets',(select coalesce(jsonb_agg(o.restaurant_id),'[]'::jsonb) from public.bite_property_outlets o where o.property_id=p.id)) order by p.created_at)
  from public.bite_properties p join public.bite_property_members m on m.property_id=p.id
  where m.user_id=auth.uid() and m.active),'[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION private.bite_owner_context_before_staff_permissions()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(x||jsonb_build_object('hotel_policy',p.hotel_policy)),'[]'::jsonb) from jsonb_array_elements(private.bite_owner_context_before_remaining()) x join public.bite_properties p on p.id=(x->>'id')::uuid
$function$;

CREATE OR REPLACE FUNCTION private.bite_owner_context()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(x||jsonb_build_object('permissions',private.bite_staff_permissions((x->>'id')::uuid),'can_delete_data',x->>'role'='owner')),'[]'::jsonb)
 from jsonb_array_elements(private.bite_owner_context_before_staff_permissions()) x
$function$;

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
end $function$;

CREATE OR REPLACE FUNCTION public.bite_create_property(p_name text, p_type text, p_request uuid)
 RETURNS uuid
 LANGUAGE sql
 SET search_path TO ''
AS $function$select private.bite_create_property(p_name,p_type,p_request)$function$;

CREATE OR REPLACE FUNCTION public.bite_reservation_quote(p_property uuid, p_details jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select private.bite_reservation_quote(p_property,p_details)$function$;

CREATE OR REPLACE FUNCTION public.bite_hotel_workspace(p_property uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select private.bite_hotel_workspace(p_property)$function$;

CREATE OR REPLACE FUNCTION public.bite_owner_context()
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select private.bite_owner_context()$function$;
CREATE POLICY "property_refund_read" ON "public"."bite_folio_refund_requests" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'folios'::text));
CREATE POLICY "invoice_series_read" ON "public"."bite_invoice_series" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'reporting'::text));
CREATE POLICY "property_application_read" ON "public"."bite_outlet_applications" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'manage_modules'::text));
CREATE POLICY "property_expenses_read" ON "public"."bite_property_expenses" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'expenses'::text));
CREATE POLICY "property_ui_preferences_insert_owner" ON "public"."bite_property_ui_preferences" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (private.bite_can(property_id, 'manage_modules'::text));
CREATE POLICY "property_ui_preferences_read" ON "public"."bite_property_ui_preferences" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'membership'::text));
CREATE POLICY "property_ui_preferences_update_owner" ON "public"."bite_property_ui_preferences" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (private.bite_can(property_id, 'manage_modules'::text)) WITH CHECK (private.bite_can(property_id, 'manage_modules'::text));
DO $lock$
DECLARE f record;
BEGIN
 FOR f IN SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE (n.nspname='private' AND p.proname=ANY(ARRAY['bite_financial_year','bite_check_room_timing','bite_reservation_quote','bite_hotel_workspace_before_remaining','bite_hotel_workspace_before_staff_permissions','bite_hotel_workspace','bite_owner_context_before_remaining','bite_owner_context_before_staff_permissions','bite_owner_context','bite_create_property']::text[])) OR (n.nspname='public' AND p.proname=ANY(ARRAY['bite_create_property','bite_reservation_quote','bite_hotel_workspace','bite_owner_context']::text[])) LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC, anon, authenticated, service_role',f.nspname,f.proname,f.args);
 END LOOP;
END $lock$;
DO $post$
DECLARE role_name name; test_id uuid:='00000000-0000-0000-0000-000000000000';
BEGIN
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity AND c.relname=ANY(ARRAY['bite_property_expenses','bite_folio_refund_requests','bite_outlet_applications','bite_invoice_series','bite_property_ui_preferences']::text[]))<>5
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename=ANY(ARRAY['bite_property_expenses','bite_folio_refund_requests','bite_outlet_applications','bite_invoice_series','bite_property_ui_preferences']::text[]))<>7
 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='private' AND p.proname=ANY(ARRAY['bite_financial_year','bite_check_room_timing','bite_reservation_quote','bite_hotel_workspace_before_remaining','bite_hotel_workspace_before_staff_permissions','bite_hotel_workspace','bite_owner_context_before_remaining','bite_owner_context_before_staff_permissions','bite_owner_context','bite_create_property']::text[])) OR (n.nspname='public' AND p.proname=ANY(ARRAY['bite_create_property','bite_reservation_quote','bite_hotel_workspace','bite_owner_context']::text[])))<>14
 THEN RAISE EXCEPTION 'Dependency count mismatch'; END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role']::name[] LOOP
  IF has_schema_privilege(role_name,'private','USAGE,CREATE') THEN RAISE EXCEPTION 'Unexpected private schema access'; END IF;
  IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE ((n.nspname='private' AND p.proname=ANY(ARRAY['bite_financial_year','bite_check_room_timing','bite_reservation_quote','bite_hotel_workspace_before_remaining','bite_hotel_workspace_before_staff_permissions','bite_hotel_workspace','bite_owner_context_before_remaining','bite_owner_context_before_staff_permissions','bite_owner_context','bite_create_property']::text[])) OR (n.nspname='public' AND p.proname=ANY(ARRAY['bite_create_property','bite_reservation_quote','bite_hotel_workspace','bite_owner_context']::text[]))) AND has_function_privilege(role_name,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'Unexpected RPC access'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY(ARRAY['bite_property_expenses','bite_folio_refund_requests','bite_outlet_applications','bite_invoice_series','bite_property_ui_preferences']::text[]) AND (has_table_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) THEN RAISE EXCEPTION 'Unexpected table access'; END IF;
 END LOOP;
 IF auth.uid() IS NOT NULL OR private.bite_owner_context() IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Owner context denial failed'; END IF;
 BEGIN PERFORM private.bite_hotel_workspace(test_id); RAISE EXCEPTION 'Workspace unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM private.bite_reservation_quote(test_id,'{}'::jsonb); RAISE EXCEPTION 'Quote unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM private.bite_create_property('deny-only','hotel',test_id); RAISE EXCEPTION 'Creation unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_property_members) THEN RAISE EXCEPTION 'Unexpected property data'; END IF;
END $post$;
COMMIT;
