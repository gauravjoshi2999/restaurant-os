-- Isolated hosted Partner staging ONLY. No production or recovery.
-- Canonical front-desk correction/cancellation contract, exact source fixture eaceb8968ad4854d5b942149193005cac267ff4c.
-- No grant, booking or payment mutation, provider call or data seed.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog,public;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.owner_scope(uuid)') IS NULL
 OR to_regprocedure('private.bite_can(uuid,text)') IS NULL
 OR to_regprocedure('private.bite_folio_totals(uuid)') IS NULL
 OR to_regprocedure('private.bite_front_desk_command(uuid,text,jsonb,uuid)') IS NOT NULL
 OR to_regprocedure('private.bite_ensure_cleaning(uuid,uuid,uuid,text)') IS NOT NULL
 OR to_regprocedure('public.bite_front_desk_command(uuid,text,jsonb,uuid)') IS NOT NULL
 OR to_regclass('public.bite_property_shift_closings') IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.bite_properties) THEN RAISE EXCEPTION 'Not expected isolated staging boundary'; END IF;
END $guard$;
CREATE TABLE "public"."bite_property_shift_closings" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "shift_date" date NOT NULL,
  "opening_cash" numeric(14,2) NOT NULL,
  "counted_cash" numeric(14,2) NOT NULL,
  "expected_cash" numeric(14,2) NOT NULL,
  "difference" numeric(14,2) NOT NULL,
  "notes" text NOT NULL,
  "snapshot" jsonb NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "locked" boolean NOT NULL,
  "locked_at" timestamp with time zone,
  "locked_by" uuid,
  "lock_review" jsonb
);
ALTER TABLE "public"."bite_property_shift_closings" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_property_shift_closings" ALTER COLUMN "notes" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_property_shift_closings" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_property_shift_closings" ALTER COLUMN "locked" SET DEFAULT false;
ALTER TABLE "public"."bite_property_shift_closings" ADD CONSTRAINT "bite_property_shift_closings_counted_cash_check" CHECK (counted_cash >= 0::numeric);
ALTER TABLE "public"."bite_property_shift_closings" ADD CONSTRAINT "bite_property_shift_closings_opening_cash_check" CHECK (opening_cash >= 0::numeric);
ALTER TABLE "public"."bite_property_shift_closings" ADD CONSTRAINT "bite_property_shift_closings_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_property_shift_closings" ADD CONSTRAINT "bite_property_shift_closings_property_id_shift_date_key" UNIQUE (property_id, shift_date);
ALTER TABLE "public"."bite_property_shift_closings" ADD CONSTRAINT "bite_property_shift_closings_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_property_shift_closings" ADD CONSTRAINT "bite_property_shift_closings_locked_by_fkey" FOREIGN KEY (locked_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_property_shift_closings" ADD CONSTRAINT "bite_property_shift_closings_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE public.bite_property_shift_closings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_property_shift_closings FROM PUBLIC,anon,authenticated,service_role;
CREATE POLICY "property_shift_read" ON "public"."bite_property_shift_closings" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'reporting'::text));
CREATE OR REPLACE FUNCTION private.bite_ensure_cleaning(p_property uuid, p_room uuid, p_stay uuid, p_note text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$declare t uuid;begin
 select id into t from public.bite_service_tasks where property_id=p_property and room_id=p_room and stay_id is not distinct from p_stay and kind='cleaning' and status not in ('completed','cancelled');
 if t is null then insert into public.bite_service_tasks(property_id,room_id,stay_id,kind,note,created_by)values(p_property,p_room,p_stay,'cleaning',left(p_note,250),auth.uid())returning id into t;end if;return t;
end $function$;

CREATE OR REPLACE FUNCTION private.bite_front_desk_command(p_property uuid, p_action text, p_payload jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 actor uuid:=auth.uid();
 property public.bite_properties;
 stay public.bite_stays;
 folio public.bite_folios;
 prior public.bite_property_commands;
 reason text:=btrim(coalesce(p_payload->>'reason',''));
 guest_details jsonb:=p_payload->'guest';
 previous jsonb;
 result jsonb;
 business_day date;
begin
 if actor is null or p_request is null or coalesce(jsonb_typeof(p_payload),'')<>'object'
 or p_action is null or p_action not in ('correct_guest','cancel_checkin') then
  raise exception 'Invalid front desk request' using errcode='22023';
 end if;

 select * into property from public.bite_properties where id=p_property for update;
 if not found or not private.bite_can(p_property,'guest_register')
 or (p_action='correct_guest' and not private.bite_staff_can(p_property,'guest_entry'))
 or (p_action='cancel_checkin' and (
  private.bite_property_role(p_property) not in ('owner','manager')
  or not private.bite_staff_can(p_property,'stay_manage')
  or not private.bite_can(p_property,'folios')
 )) then
  raise exception 'Front desk action is unavailable for this account' using errcode='42501';
 end if;

 select * into prior from public.bite_property_commands where property_id=p_property and request_id=p_request;
 if found then
  if prior.created_by is distinct from actor or prior.action<>'front_desk_'||p_action or prior.payload<>p_payload then
   raise exception 'Request ID already used for different details';
  end if;
  return prior.result;
 end if;

 if length(reason) not between 3 and 250 then raise exception 'Enter a correction reason (3–250 characters)'; end if;
 select * into stay from public.bite_stays where property_id=p_property and id=(p_payload->>'id')::uuid for update;
 if not found then raise exception 'Stay is unavailable' using errcode='P0002'; end if;

 if p_action='correct_guest' then
  previous:=coalesce(stay.registration->'guest_snapshot','null'::jsonb);
  if not (p_payload ? 'expected_snapshot') or p_payload->'expected_snapshot' is distinct from previous then
   raise exception 'Guest details changed. Reopen the current register record.';
  end if;
  if coalesce(jsonb_typeof(guest_details),'')<>'object' or exists(
   select 1 from jsonb_each(guest_details) as detail(key,value)
   where key not in ('full_name','phone','address','country','email','id_type','id_last4') or jsonb_typeof(value)<>'string'
  ) or not guest_details ?& array['full_name','phone','address','country','email','id_type','id_last4']
  or coalesce(length(btrim(guest_details->>'full_name')),0) not between 1 and 120
  or coalesce(btrim(guest_details->>'phone'),'') !~ '^[+0-9][0-9 ()-]{6,19}$'
  or coalesce(length(btrim(guest_details->>'country')),0) not between 1 and 60
  or length(guest_details->>'address')>500 or length(guest_details->>'email')>120
  or length(guest_details->>'id_type')>40 or length(guest_details->>'id_last4')>4 then
   raise exception 'Enter valid guest details' using errcode='22023';
  end if;
  update public.bite_stays
  set registration=coalesce(registration,'{}'::jsonb)||jsonb_build_object('guest_snapshot',guest_details)
  where id=stay.id;
  result:=jsonb_build_object('id',stay.id,'confirmed',true);
 else
  business_day:=(now() at time zone property.timezone)::date;
  if stay.status<>'in_house' or (stay.checked_in_at at time zone property.timezone)::date is distinct from business_day then
   raise exception 'Only a check-in made today can be cancelled here. Use early checkout for a stay that has started.';
  end if;
  if stay.booking_source='external_booking' then
   raise exception 'Review the platform booking and settlement before using early checkout.';
  end if;
  if exists(select 1 from public.bite_property_shift_closings
   where property_id=p_property and shift_date=business_day and locked) then
   raise exception 'This business day is locked. Review the stay with accounts.';
  end if;
  select * into folio from public.bite_folios where property_id=p_property and stay_id=stay.id for update;
  if not found or folio.status<>'open' or folio.invoice_number is not null or folio.invoice_snapshot is not null then
   raise exception 'Open, unissued guest bill required';
  end if;
  if exists(select 1 from public.bite_folio_entries
   where property_id=p_property and folio_id=folio.id and
    (status<>'confirmed' or category<>'room' or kind not in ('charge','reversal') or source_order_id is not null))
  or exists(select 1 from public.bite_folio_refund_requests where property_id=p_property and folio_id=folio.id)
  or exists(select 1 from public.bite_service_tasks where property_id=p_property and stay_id=stay.id and kind='room_service') then
   raise exception 'This stay has bill activity. Review charges, payments and deposits under Guest Bill and use early checkout.';
  end if;

  insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,tax_rate,reversal_of,created_by)
  select p_property,folio.id,'reversal','room','Cancelled check-in',e.amount,e.tax_amount,e.tax_rate,e.id,actor
  from public.bite_folio_entries e
  where e.property_id=p_property and e.folio_id=folio.id and e.kind='charge'
   and not exists(select 1 from public.bite_folio_entries reversal where reversal.reversal_of=e.id);

  if (private.bite_folio_totals(folio.id)->>'balance')::numeric<>0 then
   raise exception 'Guest bill needs review before cancellation';
  end if;
  update public.bite_folios set status='settled',settled_at=now() where id=folio.id;
  update public.bite_stays set status='cancelled',
   registration=coalesce(registration,'{}'::jsonb)||
    jsonb_build_object('front_desk_cancellation',jsonb_build_object('reason',reason,'at',now()))
   where id=stay.id;
  update public.bite_rooms set housekeeping='dirty',do_not_disturb=false,cleaning_requested=false
   where id=stay.room_id and property_id=p_property;
  update public.bite_service_tasks set status='cancelled',updated_at=now()
   where property_id=p_property and stay_id=stay.id and kind='cleaning' and status not in ('completed','cancelled');
  perform private.bite_ensure_cleaning(p_property,stay.room_id,null,'Cancelled check-in: inspect room');
  result:=jsonb_build_object('id',stay.id,'folio_id',folio.id,'status','cancelled','confirmed',true);
 end if;

 insert into public.bite_property_commands(property_id,request_id,action,payload,result,created_by)
 values(p_property,p_request,'front_desk_'||p_action,p_payload,result,actor);
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
 values(p_property,actor,'front_desk_'||p_action,stay.id,p_request);
 return result;
end
$function$;

CREATE OR REPLACE FUNCTION public.bite_front_desk_command(p_property uuid, p_action text, p_payload jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 select private.bite_front_desk_command(p_property,p_action,p_payload,p_request)
$function$;
REVOKE ALL ON FUNCTION private.bite_ensure_cleaning(uuid,uuid,uuid,text), private.bite_front_desk_command(uuid,text,jsonb,uuid), public.bite_front_desk_command(uuid,text,jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
DO $post$
DECLARE r name;
BEGIN
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.bite_property_shift_closings'::regclass)
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='bite_property_shift_closings')<>1
 OR EXISTS(SELECT 1 FROM public.bite_property_shift_closings)
 OR (SELECT count(*) FROM pg_constraint WHERE conrelid='public.bite_property_shift_closings'::regclass AND contype='f' AND convalidated)<>3 THEN RAISE EXCEPTION 'Closing dependency invalid'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role']::name[] LOOP
  IF has_table_privilege(r,'public.bite_property_shift_closings','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  OR has_any_column_privilege(r,'public.bite_property_shift_closings','SELECT,INSERT,UPDATE,REFERENCES')
  OR has_function_privilege(r,'private.bite_ensure_cleaning(uuid,uuid,uuid,text)','EXECUTE')
  OR has_function_privilege(r,'private.bite_front_desk_command(uuid,text,jsonb,uuid)','EXECUTE')
  OR has_function_privilege(r,'public.bite_front_desk_command(uuid,text,jsonb,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected contract access'; END IF;
 END LOOP;
 BEGIN
  PERFORM private.bite_front_desk_command('00000000-0000-0000-0000-000000000000','correct_guest','{}'::jsonb,'00000000-0000-0000-0000-000000000001');
  RAISE EXCEPTION 'Anonymous command unexpectedly allowed';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $post$;
COMMIT;
