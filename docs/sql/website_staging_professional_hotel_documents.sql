-- CLOSED HOSTED BITE QA STAGING ONLY. Never production or private recovery.
-- Exact canonical baseline 71a1835fa6563ed57bd5a0a43702e7a2608b6984, locked reviewed deltas #13 and #14.
-- No provider actions, real ID records, actual payments, new Auth users, public publication or persistent test data.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='120s';
SET LOCAL search_path=public,pg_catalog;
SET LOCAL check_function_bodies=true;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.website_listing_scope(uuid)') IS NULL
 OR (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR (SELECT count(*) FROM auth.users)<>1
 OR (SELECT count(*) FROM public.restaurants)<>1
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.bite_stays)
 OR EXISTS(SELECT 1 FROM public.bite_guest_documents)
 OR EXISTS(SELECT 1 FROM storage.buckets)
 OR EXISTS(SELECT 1 FROM storage.objects)
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='storage')
 OR has_schema_privilege('authenticated','private','USAGE')
 OR to_regclass('public.bite_owner_historical_entries') IS NOT NULL
 OR to_regprocedure('private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)') IS NOT NULL
 OR to_regprocedure('private.bite_guest_document_command(uuid,uuid,uuid,text,jsonb)') IS NOT NULL
 OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal AND t.tgenabled='O')<>35
 THEN RAISE EXCEPTION 'Not the exact isolated staging predecessor'; END IF;
END $guard$;
-- Exact historical read dependency. No historical write path is opened.
CREATE TABLE "public"."bite_owner_historical_entries" (
  "id" uuid NOT NULL,
  "request_id" uuid NOT NULL,
  "entry_kind" text NOT NULL,
  "property_id" uuid,
  "restaurant_id" uuid,
  "record_date" date NOT NULL,
  "departure_date" date,
  "customer_name" text NOT NULL,
  "customer_phone" text NOT NULL,
  "room_number" text NOT NULL,
  "guest_count" integer,
  "visit_type" text,
  "amount" numeric(12,2) NOT NULL,
  "received_amount" numeric(12,2) NOT NULL,
  "payment_method" text,
  "items" jsonb NOT NULL,
  "guest_details" jsonb NOT NULL,
  "notes" text NOT NULL,
  "created_by" uuid NOT NULL,
  "recorded_at" timestamp with time zone NOT NULL,
  "received_date" date
);
ALTER TABLE "public"."bite_owner_historical_entries" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_owner_historical_entries" ALTER COLUMN "customer_phone" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_owner_historical_entries" ALTER COLUMN "room_number" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_owner_historical_entries" ALTER COLUMN "received_amount" SET DEFAULT 0;
ALTER TABLE "public"."bite_owner_historical_entries" ALTER COLUMN "items" SET DEFAULT '[]'::jsonb;
ALTER TABLE "public"."bite_owner_historical_entries" ALTER COLUMN "guest_details" SET DEFAULT '{}'::jsonb;
ALTER TABLE "public"."bite_owner_historical_entries" ALTER COLUMN "notes" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_owner_historical_entries" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."bite_owner_historical_entries" ALTER COLUMN "recorded_at" SET DEFAULT now();
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_historical_completed_room" CHECK (entry_kind <> 'room'::text OR departure_date <= (now() AT TIME ZONE 'Asia/Kolkata'::text)::date) NOT VALID;
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_historical_guest_details" CHECK (jsonb_typeof(guest_details) = 'object'::text AND octet_length(guest_details::text) <= 12000);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_historical_items" CHECK (jsonb_typeof(items) = 'array'::text AND jsonb_array_length(items) <= 150 AND (entry_kind = 'room'::text OR jsonb_array_length(items) > 0) AND octet_length(items::text) <= 25000);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_historical_past_only" CHECK (record_date >= '2000-01-01'::date AND record_date < (now() AT TIME ZONE 'Asia/Kolkata'::text)::date);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_historical_pos_visit" CHECK (entry_kind = 'room'::text OR (visit_type = ANY (ARRAY['dine_in'::text, 'takeaway'::text])) AND (visit_type = 'takeaway'::text OR guest_count IS NOT NULL));
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_historical_received_date_valid" CHECK (received_date IS NULL OR received_amount > 0::numeric AND received_date >= '2000-01-01'::date AND received_date <= (now() AT TIME ZONE 'Asia/Kolkata'::text)::date AND payment_method IS NOT NULL) NOT VALID;
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_historical_scope" CHECK (entry_kind = 'room'::text AND property_id IS NOT NULL AND restaurant_id IS NULL AND departure_date > record_date OR entry_kind = 'pos'::text AND restaurant_id IS NOT NULL AND property_id IS NULL AND departure_date IS NULL);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_amount_check" CHECK (amount >= 0::numeric);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_check" CHECK (received_amount >= 0::numeric AND received_amount <= amount);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_customer_name_check" CHECK (length(btrim(customer_name)) >= 1 AND length(btrim(customer_name)) <= 120);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_customer_phone_check" CHECK (length(customer_phone) <= 24);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_entry_kind_check" CHECK (entry_kind = ANY (ARRAY['room'::text, 'pos'::text]));
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_guest_count_check" CHECK (guest_count >= 1 AND guest_count <= 200);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_notes_check" CHECK (length(notes) <= 500);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_payment_method_check" CHECK (payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text]));
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_request_id_key" UNIQUE (request_id);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_room_number_check" CHECK (length(room_number) <= 60);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_visit_type_check" CHECK (visit_type = ANY (ARRAY['dine_in'::text, 'takeaway'::text]));
CREATE INDEX bite_historical_pos_receipt_date_idx ON public.bite_owner_historical_entries USING btree (restaurant_id, received_date) WHERE ((entry_kind = 'pos'::text) AND (received_date IS NOT NULL));
CREATE INDEX bite_historical_room_receipt_date_idx ON public.bite_owner_historical_entries USING btree (property_id, received_date) WHERE ((entry_kind = 'room'::text) AND (received_date IS NOT NULL));
CREATE INDEX bite_owner_historical_pos_day_idx ON public.bite_owner_historical_entries USING btree (restaurant_id, record_date DESC) WHERE (entry_kind = 'pos'::text);
CREATE INDEX bite_owner_historical_room_day_idx ON public.bite_owner_historical_entries USING btree (property_id, record_date DESC) WHERE (entry_kind = 'room'::text);
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id) ON DELETE RESTRICT;
ALTER TABLE "public"."bite_owner_historical_entries" ADD CONSTRAINT "bite_owner_historical_entries_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."bite_owner_historical_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."bite_owner_historical_entries" NO FORCE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.bite_historical_room_overlap_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare room_key text;
begin
 if new.entry_kind<>'room' then return new;end if;
 if auth.uid() is null or not exists(select 1 from public.bite_property_members m where m.property_id=new.property_id and m.user_id=auth.uid() and m.active and m.role in ('owner','manager')) then
  raise exception 'Historical register access denied' using errcode='42501';end if;
 room_key:=lower(btrim(new.room_number));
 if room_key='' then raise exception 'Historical room number required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(new.property_id::text||':'||room_key,0));
 if exists(select 1 from public.bite_owner_historical_entries e
  where e.entry_kind='room' and e.property_id=new.property_id and lower(btrim(e.room_number))=room_key
  and e.request_id<>new.request_id and e.record_date<new.departure_date and new.record_date<e.departure_date) then
  raise exception 'H15_ROOM_OVERLAP: Review the existing historical room record before saving.' using errcode='P0001';
 end if;
 return new;
end
$function$;
CREATE TRIGGER bite_historical_room_overlap BEFORE INSERT ON bite_owner_historical_entries FOR EACH ROW EXECUTE FUNCTION bite_historical_room_overlap_guard();
-- Exact canonical guest document contracts.
CREATE OR REPLACE FUNCTION private.bite_guest_document_command_before_staff_permissions(p_property uuid, p_guest uuid, p_document uuid, p_action text, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d public.bite_guest_documents; g uuid; object_meta jsonb; object_owner text; ext text; subject uuid;
begin
 if auth.uid() is null or not private.bite_can(p_property,'guest_register') then
  raise exception 'Guest document access denied' using errcode='42501';
 end if;
 -- Serialize per-person and whole-party copy limits, including unknown-response retries.
 select id into g from public.bite_guests where property_id=p_property and id=p_guest for update;
 if g is null then raise exception 'Guest not found in this property' using errcode='P0002'; end if;
 if p_document is null then raise exception 'Document request ID required' using errcode='22023'; end if;
 select * into d from public.bite_guest_documents where id=p_document for update;
 if d.id is not null and (d.property_id<>p_property or d.guest_id<>p_guest) then
  raise exception 'Document does not belong to this guest' using errcode='42501';
 end if;
 if p_action='begin' then
  subject:=nullif(p_details->>'subject_key','')::uuid;
  if coalesce(p_details->>'kind','') not in ('masked_id','travel_record','supporting_record') or
     coalesce(p_details->>'mime_type','') not in ('image/jpeg','image/png','application/pdf') or
     coalesce(p_details->>'byte_size','') !~ '^[0-9]{1,7}$' or
     not coalesce((p_details->>'redacted_confirmed')::boolean,false) then
   raise exception 'Choose a supported masked copy and confirm necessary, redacted information only' using errcode='22023';
  end if;
  if (p_details->>'byte_size')::integer not between 1 and 4194304 then
   raise exception 'Document must be at most 4 MB' using errcode='22023';
  end if;
  if d.id is not null then
   if d.created_by<>auth.uid() or d.status='deleted' or d.kind<>p_details->>'kind' or
      d.mime_type<>p_details->>'mime_type' or d.byte_size<>(p_details->>'byte_size')::integer or d.subject_key is distinct from subject then
    raise exception 'Document request already has different details. Refresh before retrying' using errcode='22023';
   end if;
  else
   if (select count(*) from public.bite_guest_documents where property_id=p_property and guest_id=p_guest and status<>'deleted')>=80 then raise exception 'Retained party copy limit reached. Remove unnecessary copies first'using errcode='22023';end if;
   if (select count(*) from public.bite_guest_documents where property_id=p_property and guest_id=p_guest and status<>'deleted'and subject_key is not distinct from subject)>=5 then
    raise exception 'Five copies already exist. Remove an unnecessary or unfinished copy first' using errcode='22023';
   end if;
   ext:=case p_details->>'mime_type' when 'image/jpeg' then '.jpg' when 'image/png' then '.png' else '.pdf' end;
   insert into public.bite_guest_documents(id,property_id,guest_id,kind,mime_type,byte_size,object_path,created_by,subject_key)
    values(p_document,p_property,p_guest,p_details->>'kind',p_details->>'mime_type',(p_details->>'byte_size')::integer,
     p_property::text||'/'||p_guest::text||'/'||p_document::text||ext,auth.uid(),subject) returning * into d;
   insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
    values(p_property,auth.uid(),'guest_document_begin',p_document,p_document);
  end if;
 elsif p_action='finish' then
  if d.id is null or d.status='deleted' or d.created_by<>auth.uid() then
   raise exception 'Your unfinished document upload is required' using errcode='42501';
  end if;
  if d.status='pending' then
   select metadata,owner_id into object_meta,object_owner from storage.objects
    where bucket_id='bite-guest-documents' and name=d.object_path;
   if object_meta is null or coalesce(object_meta->>'size','') !~ '^[0-9]{1,7}$' or
      (object_meta->>'size')::integer<>d.byte_size or object_meta->>'mimetype' is distinct from d.mime_type or
      object_owner is distinct from d.created_by::text then
    raise exception 'Upload not confirmed. Retry the same file, or remove the unfinished copy' using errcode='22023';
   end if;
   update public.bite_guest_documents set status='ready',completed_at=now() where id=d.id returning * into d;
   insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
    values(p_property,auth.uid(),'guest_document_complete',p_document,p_document);
  end if;
 elsif p_action='forget' then
  if d.id is null then raise exception 'Document not found' using errcode='P0002'; end if;
  if exists(select 1 from storage.objects where bucket_id='bite-guest-documents' and name=d.object_path) then
   raise exception 'File deletion is not confirmed. Retry Remove; the copy is still retained' using errcode='22023';
  end if;
  if d.status<>'deleted' then
   update public.bite_guest_documents set status='deleted',deleted_at=now() where id=d.id returning * into d;
   insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
    values(p_property,auth.uid(),'guest_document_delete',p_document,p_document);
  end if;
 else raise exception 'Unknown document action' using errcode='22023';
 end if;
 return jsonb_build_object('id',d.id,'object_path',d.object_path,'status',d.status);
end $function$;
CREATE OR REPLACE FUNCTION private.bite_guest_document_command(p_property uuid, p_guest uuid, p_document uuid, p_action text, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if p_action='forget' and private.bite_property_role(p_property) is distinct from 'owner' then raise exception 'Only the owner can delete a saved ID copy' using errcode='42501';end if;
 if p_action in('begin','finish') and not private.bite_staff_can(p_property,'guest_entry') then raise exception 'Owner permission required for guest ID entry' using errcode='42501';end if;
 return private.bite_guest_document_command_before_staff_permissions(p_property,p_guest,p_document,p_action,p_details);
end $function$;
CREATE OR REPLACE FUNCTION private.bite_document_access(p_path text, p_upload boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select private.bite_can(d.property_id,'guest_register') and
  case when p_upload then d.status='pending' and d.created_by=(select auth.uid())
   else d.status in ('ready','pending') end
  from public.bite_guest_documents d where d.object_path=p_path),false)
$function$;
CREATE OR REPLACE FUNCTION private.bite_guest_document_list(p_property uuid, p_guest uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not private.bite_can(p_property,'guest_register') then
  raise exception 'Guest document access denied' using errcode='42501';
 end if;
 if not exists(select 1 from public.bite_guests where property_id=p_property and id=p_guest) then
  raise exception 'Guest not found in this property' using errcode='P0002';
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'kind',d.kind,'mime_type',d.mime_type,
  'byte_size',d.byte_size,'object_path',d.object_path,'status',d.status,'created_at',d.created_at,
  'subject_key',d.subject_key,'can_finish',d.created_by=auth.uid()) order by d.created_at desc),'[]'::jsonb)
  from public.bite_guest_documents d where d.property_id=p_property and d.guest_id=p_guest and d.status<>'deleted');
end $function$;
CREATE OR REPLACE FUNCTION private.bite_guest_document_read(p_property uuid, p_guest uuid, p_document uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d public.bite_guest_documents;
begin
 if auth.uid() is null or not private.bite_can(p_property,'guest_register') then
  raise exception 'Guest document access denied' using errcode='42501';
 end if;
 select * into d from public.bite_guest_documents where id=p_document and property_id=p_property and guest_id=p_guest and status='ready';
 if d.id is null then raise exception 'Retained copy not found' using errcode='P0002'; end if;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
  values(p_property,auth.uid(),'guest_document_download_request',p_document,gen_random_uuid());
 return jsonb_build_object('id',d.id,'kind',d.kind,'mime_type',d.mime_type,'byte_size',d.byte_size,'object_path',d.object_path);
end $function$;
CREATE OR REPLACE FUNCTION public.bite_guest_document_command(p_property uuid, p_guest uuid, p_document uuid, p_action text, p_details jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select private.bite_guest_document_command(p_property,p_guest,p_document,p_action,p_details) $function$;
CREATE OR REPLACE FUNCTION public.bite_guest_document_list(p_property uuid, p_guest uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select private.bite_guest_document_list(p_property,p_guest) $function$;
CREATE OR REPLACE FUNCTION public.bite_guest_document_read(p_property uuid, p_guest uuid, p_document uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select private.bite_guest_document_read(p_property,p_guest,p_document) $function$;
-- Exact reviewed Professional Hotel baseline, outer transaction delimiters removed.
-- Owner Professional hotel presentation contracts. Additive, canonical-ledger only.
-- No production fixture, provider call, alternative sale ledger or privilege flag.
-- Apply only after the existing hotel/account/private-document migration chain.

alter table public.bite_stays add column if not exists room_occupied_from timestamptz;
alter table public.bite_stays add column if not exists day_use boolean not null default false;
alter table public.bite_stays add column if not exists owner_pro_version bigint not null default 0;
alter table public.bite_guests add column if not exists owner_note text not null default '';
alter table public.bite_service_tasks add column if not exists owner_title text not null default '';
alter table public.bite_service_tasks add column if not exists owner_priority text not null default 'normal';
alter table public.bite_service_tasks add column if not exists owner_checklist jsonb not null default '{}'::jsonb;

-- The existing positive-night invariant remains for every non-day-use stay.
do $migration$
declare constraint_name text;
begin
 for constraint_name in select conname from pg_constraint where conrelid='public.bite_stays'::regclass
  and contype='c' and pg_get_constraintdef(oid) ~ 'departure > arrival' loop
  execute format('alter table public.bite_stays drop constraint %I',constraint_name);
 end loop;
 alter table public.bite_stays add constraint bite_stays_owner_pro_dates check
  ((not day_use and departure>arrival) or (day_use and departure=arrival
   and scheduled_arrival_at is not null and expected_checkout_at is not null
   and expected_checkout_at>scheduled_arrival_at));
end $migration$;

alter table public.bite_folio_entries drop constraint bite_room_allocation_valid;
alter table public.bite_folio_entries add constraint bite_room_allocation_valid check
 ((service_from is null and service_to is null and unit_rate is null) or
  (service_from is not null and service_to is not null and unit_rate is not null and category='room' and unit_rate between 0 and 999999999999.99
   and (service_to>service_from or (service_to=service_from and policy_tag like 'day_use:%'))));

create table public.bite_folio_payers (
 id uuid primary key default gen_random_uuid(),property_id uuid not null,folio_id uuid not null,
 name text not null check(length(btrim(name)) between 1 and 120),created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),unique(property_id,id),unique(property_id,folio_id,id),
 foreign key(property_id,folio_id) references public.bite_folios(property_id,id)
);
create table public.bite_folio_payer_allocations (
 id uuid primary key default gen_random_uuid(),property_id uuid not null,folio_id uuid not null,payer_id uuid not null,
 entry_id uuid not null references public.bite_folio_entries(id),amount numeric(14,2) not null check(amount>0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(payer_id,entry_id),foreign key(property_id,folio_id,payer_id) references public.bite_folio_payers(property_id,folio_id,id),
 foreign key(property_id,folio_id) references public.bite_folios(property_id,id)
);
create index bite_folio_payer_allocations_scope on public.bite_folio_payer_allocations(property_id,folio_id,entry_id);
create table public.bite_folio_refund_links (
 refund_id uuid primary key references public.bite_folio_entries(id),property_id uuid not null,folio_id uuid not null,
 receipt_id uuid not null references public.bite_folio_entries(id),amount numeric(14,2) not null check(amount>0),
 foreign key(property_id,folio_id) references public.bite_folios(property_id,id)
);
create table public.bite_owner_pro_hotel_events (
 id bigint generated always as identity primary key,property_id uuid not null references public.bite_properties(id),
 entity_id uuid not null,kind text not null,reason text not null default '',before_state jsonb,after_state jsonb,
 actor_id uuid not null references auth.users(id),request_id uuid not null,created_at timestamptz not null default now()
);
create index bite_owner_pro_hotel_events_scope on public.bite_owner_pro_hotel_events(property_id,entity_id,created_at desc);

alter table public.bite_folio_payers enable row level security;
alter table public.bite_folio_payer_allocations enable row level security;
alter table public.bite_folio_refund_links enable row level security;
alter table public.bite_owner_pro_hotel_events enable row level security;
create policy owner_pro_payer_read on public.bite_folio_payers for select to authenticated using(private.bite_can(property_id,'folios'));
create policy owner_pro_allocation_read on public.bite_folio_payer_allocations for select to authenticated using(private.bite_can(property_id,'folios'));
create policy owner_pro_refund_link_read on public.bite_folio_refund_links for select to authenticated using(private.bite_can(property_id,'folios'));
create policy owner_pro_event_read on public.bite_owner_pro_hotel_events for select to authenticated using
 (private.bite_can(property_id,'guest_register') and
  (kind in('book','guest_note','guest_edit','room_note','room_move','task_save','task_complete') or private.bite_can(property_id,'folios')));
revoke all on public.bite_folio_payers,public.bite_folio_payer_allocations,public.bite_folio_refund_links,public.bite_owner_pro_hotel_events from public,anon,authenticated;
grant select on public.bite_folio_payers,public.bite_folio_payer_allocations,public.bite_folio_refund_links,public.bite_owner_pro_hotel_events to authenticated;

create function private.bite_owner_pro_stay_guard() returns trigger
language plpgsql security definer set search_path='' as $fn$
declare p public.bite_properties; starts timestamptz; ends timestamptz;
begin
 if TG_OP='UPDATE' then new.owner_pro_version:=old.owner_pro_version+1;end if;
 if new.status not in('reserved','in_house') then return new;end if;
 select * into strict p from public.bite_properties where id=new.property_id for update;
 starts:=coalesce(new.room_occupied_from,new.scheduled_arrival_at,(new.arrival+p.checkin_time) at time zone p.timezone);
 ends:=coalesce(new.expected_checkout_at,(new.departure+p.checkout_time) at time zone p.timezone);
 if ends<=starts then raise exception 'Departure must be after arrival' using errcode='22023';end if;
 if exists(select 1 from public.bite_stays s where s.property_id=new.property_id and s.room_id=new.room_id and s.id<>new.id
  and s.status in('reserved','in_house') and (s.day_use or new.day_use)
  and tstzrange(coalesce(s.room_occupied_from,s.scheduled_arrival_at,(s.arrival+p.checkin_time) at time zone p.timezone),
   coalesce(s.expected_checkout_at,(s.departure+p.checkout_time) at time zone p.timezone),'[)') && tstzrange(starts,ends,'[)')) then
  raise exception 'Room dates/times overlap another reservation. Refresh availability.' using errcode='23P01';
 end if;
 if new.status='in_house' and exists(select 1 from public.bite_stays s where s.property_id=new.property_id and s.room_id=new.room_id and s.id<>new.id and s.status='in_house') then
  raise exception 'Room is still occupied. Complete the previous checkout first.' using errcode='23P01';
 end if;
 return new;
end $fn$;
revoke all on function private.bite_owner_pro_stay_guard() from public,anon,authenticated;
create trigger bite_owner_pro_stay_guard before insert or update of room_id,arrival,departure,status,scheduled_arrival_at,expected_checkout_at,room_occupied_from,nightly_rate,registration on public.bite_stays
 for each row execute function private.bite_owner_pro_stay_guard();


-- Preserve already-used room segments when changing rooms/rent mid-stay.
-- Returned lines are a quote; no ledger mutation occurs here.
create function private.bite_owner_pro_move_segments(p_property uuid,p_stay uuid,p_rate numeric) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
declare s public.bite_stays;f public.bite_folios;p public.bite_properties;e public.bite_folio_entries;
 today date;start_date date;end_date date;past_days integer;span integer;net numeric;tax numeric;tax_rate numeric;result jsonb:='[]';
begin
 if not private.bite_can(p_property,'folios') then raise exception 'Folio access required for room move quote' using errcode='42501';end if;
 select * into strict p from public.bite_properties where id=p_property;
 select * into strict s from public.bite_stays where property_id=p_property and id=p_stay and status='in_house';
 select * into strict f from public.bite_folios where property_id=p_property and stay_id=s.id;
 today:=(now() at time zone p.timezone)::date;
 if s.departure<today then raise exception 'Extend the overdue stay before moving rooms';end if;
 if not s.day_use then
  for e in select x.* from public.bite_folio_entries x where x.property_id=p_property and x.folio_id=f.id and x.kind='charge' and x.category='room' and x.status='confirmed'
   and (x.policy_tag is null or x.policy_tag like 'room_move:%') and not exists(select 1 from public.bite_folio_entries rev where rev.reversal_of=x.id) loop
   start_date:=coalesce(e.service_from,s.arrival);end_date:=coalesce(e.service_to,s.departure);span:=greatest(1,end_date-start_date);past_days:=greatest(0,least(end_date,today)-start_date);
   net:=round(e.amount*past_days/span,2);tax:=round(e.tax_amount*past_days/span,2);
   if net>0 then result:=result||jsonb_build_array(jsonb_build_object('amount',net,'tax',tax,'unit_rate',coalesce(e.unit_rate,e.amount/span),'from',start_date,'to',least(end_date,today),'tax_rate',case when coalesce(e.tax_rate,0)>0 then e.tax_rate when e.tax_amount>0 then s.room_tax_rate else 0 end,'label','Previously used room nights'));end if;
  end loop;
 end if;
 net:=p_rate*case when s.day_use then 1 else greatest(0,s.departure-greatest(today,s.arrival)) end;
 tax_rate:=s.room_tax_rate;
 if net>0 then result:=result||jsonb_build_array(jsonb_build_object('amount',net,'tax',round(net*tax_rate/100,2),'unit_rate',p_rate,'from',greatest(today,s.arrival),'to',s.departure,'tax_rate',tax_rate,'label','Remaining agreed room rent'));end if;
 return result;
end $fn$;
revoke all on function private.bite_owner_pro_move_segments(uuid,uuid,numeric) from public,anon,authenticated;

create function private.bite_owner_pro_hotel_quote(p_property uuid,p_payload jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
declare p public.bite_properties;r public.bite_rooms;u jsonb;rows jsonb:='[]';a date;z date;atime time;ztime time;starts timestamptz;ends timestamptz;
 ignore_id uuid;rate numeric;room_amount numeric;tax_rate numeric;tax numeric;total numeric:=0;mode text;seen uuid[]:='{}';hk boolean;old_quote jsonb;segments jsonb;move_stay public.bite_stays;existing_stay public.bite_stays;
begin
 if auth.uid() is null or not private.bite_can(p_property,'reservations') or not private.bite_can(p_property,'guest_register') then raise exception 'Hotel entry access denied' using errcode='42501';end if;
 select * into strict p from public.bite_properties where id=p_property;
 if jsonb_typeof(p_payload->'rooms') is distinct from 'array' or jsonb_array_length(p_payload->'rooms') not between 1 and 15 then raise exception 'Choose 1 to 15 rooms';end if;
 a:=(p_payload->>'arrival')::date;z:=(p_payload->>'departure')::date;atime:=(p_payload->>'arrival_time')::time;ztime:=(p_payload->>'departure_time')::time;
 mode:=coalesce(p_payload->>'mode','reserve');ignore_id:=nullif(p_payload->>'stay_id','')::uuid;
 if ignore_id is not null then select * into existing_stay from public.bite_stays where property_id=p_property and id=ignore_id;if not found then raise exception 'Existing stay unavailable';end if;end if;
 if mode not in('reserve','checkin','amend') or a is null or z is null or atime is null or ztime is null or z<a or z-a>365 then raise exception 'Check stay dates and times';end if;
 starts:=(a+atime) at time zone p.timezone;ends:=(z+ztime) at time zone p.timezone;
 if ends<=starts then raise exception 'Departure time must follow arrival';end if;
 if mode='checkin' and a<>(now() at time zone p.timezone)::date then raise exception 'Choose today for immediate check-in; reserve other dates';end if;
 if mode='reserve' and a<(now() at time zone p.timezone)::date then raise exception 'Use the historical register for a past stay';end if;
 if coalesce((p_payload->>'move')::boolean,false) then
  select * into move_stay from public.bite_stays where property_id=p_property and id=ignore_id and status='in_house';
  if not found or a<>move_stay.arrival or z<>move_stay.departure then raise exception 'Room move must retain original stay dates';end if;
  starts:=greatest(starts,now());if starts>=ends then raise exception 'Extend the overdue stay before moving rooms';end if;
 end if;
 hk:=coalesce((select show_housekeeping from public.bite_property_ui_preferences where property_id=p_property),false);
 for u in select value from jsonb_array_elements(p_payload->'rooms') loop
  select * into r from public.bite_rooms where id=(u->>'room_id')::uuid and property_id=p_property and active;
  if not found or r.housekeeping='blocked' or r.id=any(seen) then raise exception 'Selected room unavailable or repeated';end if;seen:=array_append(seen,r.id);
  if (u->>'adults')::integer not between 1 and 20 or coalesce((u->>'children')::integer,0) not between 0 and 20 then raise exception 'Check room guest counts';end if;
  if r.adults is not null and (u->>'adults')::integer>r.adults or r.children is not null and coalesce((u->>'children')::integer,0)>r.children then raise exception 'Room guest capacity exceeded';end if;
  if mode='checkin' and ((hk and r.housekeeping<>'ready') or exists(select 1 from public.bite_stays s where s.property_id=p_property and s.room_id=r.id and s.id is distinct from ignore_id and s.status='in_house')) then raise exception 'Room is occupied or not inspected ready';end if;
  if exists(select 1 from public.bite_stays s where s.property_id=p_property and s.room_id=r.id and s.id is distinct from ignore_id and s.status in('reserved','in_house') and
   tstzrange(coalesce(s.room_occupied_from,s.scheduled_arrival_at,(s.arrival+p.checkin_time) at time zone p.timezone),coalesce(s.expected_checkout_at,(s.departure+p.checkout_time) at time zone p.timezone),'[)')&&tstzrange(starts,ends,'[)')) then raise exception 'Room unavailable for these dates and times';end if;
  rate:=(u->>'nightly_rate')::numeric;
  if rate is null or rate<0 or rate>9999999999.99 or rate<>round(rate,2) then raise exception 'Enter a valid agreed room rate';end if;
  if z>a and ignore_id is null and mode<>'amend' then
   old_quote:=public.bite_reservation_quote(p_property,jsonb_build_object('room_id',r.id,'arrival',a,'departure',z,'adults',u->'adults','children',coalesce(u->'children','0'),'nightly_rate',rate,'terms_at_checkin',true,'mode',case when mode='checkin' then 'checkin' else 'reserve' end,'stay_id',ignore_id));
   room_amount:=(old_quote->>'room')::numeric;tax:=(old_quote->>'room_tax')::numeric;
   if room_amount is null or tax is null or old_quote->>'total' is null then raise exception 'Trusted reservation quote unavailable';end if;
  else
   tax_rate:=case when ignore_id is not null then existing_stay.room_tax_rate when coalesce((p.tax_profile->>'reviewed')::boolean,false) then coalesce((p.tax_profile->>'room_rate')::numeric,0) else 0 end;
   room_amount:=rate*greatest(1,z-a);tax:=round(room_amount*tax_rate/100,2);
   old_quote:=jsonb_build_object('room',room_amount,'room_tax',tax,'total',room_amount+tax,'early_fee',0,'early_tax',0);
  end if;
  if coalesce((p_payload->>'move')::boolean,false) then
   segments:=private.bite_owner_pro_move_segments(p_property,ignore_id,rate);
   select coalesce(sum((x->>'amount')::numeric),0),coalesce(sum((x->>'tax')::numeric),0) into room_amount,tax from jsonb_array_elements(segments)x;
   old_quote:=jsonb_build_object('room',room_amount,'room_tax',tax,'total',room_amount+tax,'early_fee',0,'early_tax',0,'segments',segments);
  end if;
  rows:=rows||jsonb_build_array(jsonb_build_object('room_id',r.id,'room_number',r.number,'nightly_rate',rate,'adults',u->'adults','children',coalesce(u->'children','0'),'quote',old_quote));
  total:=total+(old_quote->>'total')::numeric;
 end loop;
 return jsonb_build_object('rooms',rows,'total',total,'arrival',a,'departure',z,'arrival_time',atime,'departure_time',ztime,'day_use',a=z,'hash',md5(rows::text||p_payload::text||p.tax_profile::text||p.hotel_policy::text));
end $fn$;
create function public.bite_owner_pro_hotel_quote(p_property uuid,p_payload jsonb) returns jsonb language sql security invoker set search_path='' as $fn$
 select private.bite_owner_pro_hotel_quote(p_property,p_payload)
$fn$;
revoke all on function private.bite_owner_pro_hotel_quote(uuid,jsonb),public.bite_owner_pro_hotel_quote(uuid,jsonb) from public,anon,authenticated;
grant execute on function private.bite_owner_pro_hotel_quote(uuid,jsonb),public.bite_owner_pro_hotel_quote(uuid,jsonb) to authenticated;

create function private.bite_owner_pro_registration(p_property uuid,p_guest uuid,p_registration jsonb,p_adults integer,p_children integer,p_arrival date) returns void
language plpgsql security definer set search_path='' as $fn$
declare g public.bite_guests;person jsonb;side text;
begin
 select * into g from public.bite_guests where property_id=p_property and id=p_guest;
 if not found or length(btrim(g.address))=0 then raise exception 'Guest and permanent address are required';end if;
 if jsonb_typeof(p_registration) is distinct from 'object'
  or coalesce((p_registration->>'male')::integer,-1)<0 or coalesce((p_registration->>'female')::integer,-1)<0
  or (p_registration->>'male')::integer+(p_registration->>'female')::integer<>p_adults
  or coalesce((p_registration->>'children')::integer,0)<>p_children then raise exception 'Check registration guest counts';end if;
 if length(btrim(coalesce(p_registration->>'arrived_from',''))) not between 1 and 120
  or length(btrim(coalesce(p_registration->>'next_destination',''))) not between 1 and 120
  or coalesce(p_registration->>'transport','') not in('Car','Bike','Bus','Train','Other')
  or (p_registration->>'transport' in('Car','Bike') and length(btrim(coalesce(p_registration->>'vehicle_number','')))<4) then raise exception 'Complete arrival, destination and transport details';end if;
 if g.is_oci or lower(btrim(g.country)) not in('india','indian','bharat','भारत') then
  perform private.bite_validate_foreign_details(p_registration->'foreign_details',p_arrival);
  if lower(btrim(p_registration->'foreign_details'->>'nationality'))<>lower(btrim(g.country)) then raise exception 'Nationality does not match guest profile';end if;
 end if;
 if coalesce(p_registration->>'id_front','')=coalesce(p_registration->>'id_back','') then raise exception 'Distinct front and back ID copies are required';end if;
 foreach side in array array['front','back'] loop
  if not exists(select 1 from public.bite_guest_documents d where d.property_id=p_property and d.guest_id=p_guest and d.id=nullif(p_registration->>('id_'||side),'')::uuid and d.subject_key is null and d.status='ready' and d.kind='masked_id') then raise exception 'Private ID % copy is not verified',side;end if;
 end loop;
 if jsonb_typeof(coalesce(p_registration->'additional_ids','[]'))<>'array'
  or jsonb_array_length(coalesce(p_registration->'additional_ids','[]'))>p_adults+p_children-1 then raise exception 'Additional IDs exceed guest count';end if;
 if (select count(distinct x->>'subject_key') from jsonb_array_elements(coalesce(p_registration->'additional_ids','[]'))x)<>jsonb_array_length(coalesce(p_registration->'additional_ids','[]')) then raise exception 'Additional guest identities cannot repeat';end if;
 for person in select value from jsonb_array_elements(coalesce(p_registration->'additional_ids','[]')) loop
  if length(btrim(coalesce(person->>'name','')))=0 or nullif(person->>'subject_key','') is null or person->>'id_front'=person->>'id_back' then raise exception 'Named additional guest and distinct ID sides required';end if;
  foreach side in array array['front','back'] loop
   if not exists(select 1 from public.bite_guest_documents d where d.property_id=p_property and d.guest_id=p_guest and d.id=nullif(person->>('id_'||side),'')::uuid and d.subject_key=(person->>'subject_key')::uuid and d.status='ready' and d.kind='masked_id') then raise exception 'Additional guest ID % is not verified',side;end if;
  end loop;
  if person?'foreign_details' then perform private.bite_validate_foreign_details(person->'foreign_details',p_arrival,'party_');end if;
 end loop;
end $fn$;
revoke all on function private.bite_owner_pro_registration(uuid,uuid,jsonb,integer,integer,date) from public,anon,authenticated;

create function private.bite_owner_pro_hotel_command(p_property uuid,p_action text,p_payload jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $fn$
#variable_conflict use_variable
declare
 actor uuid:=auth.uid();p public.bite_properties;prior public.bite_property_commands;role_name text;
 s public.bite_stays;f public.bite_folios;r public.bite_rooms;entry public.bite_folio_entries;task public.bite_service_tasks;
 entity uuid;fid uuid;gid uuid;rid uuid;pid uuid;eid uuid;old_room uuid;guest_id uuid;child uuid;request_child uuid;
 result jsonb;before_value jsonb;after_value jsonb;quote jsonb;spec jsonb;u jsonb;reg jsonb;part jsonb;t jsonb;recs jsonb:='[]';snapshot jsonb;
 reason text:=btrim(coalesce(p_payload->>'reason',''));method text;mode text;status text;permission_name text;
 amount numeric;other_amount numeric;remaining numeric;available numeric;rate numeric;tax numeric;net numeric;paid_amount numeric;
 expected numeric;cash numeric;upi numeric;card numeric;received numeric;remaining_cash numeric;remaining_upi numeric;remaining_card numeric;
 a date;z date;business_day date;starts timestamptz;ends timestamptz;verified boolean;is_day_use boolean;apply_deposit boolean;
 counter integer:=0;adults integer;children integer;room_ids uuid[]:='{}';folio_ids uuid[]:='{}';charge_ids uuid[];seen uuid[]:='{}';
begin
 if actor is null or p_property is null or p_request is null or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Authenticated property request required' using errcode='42501';end if;
 role_name:=private.bite_property_role(p_property);
 if role_name is null then raise exception 'Property access denied' using errcode='42501';end if;
 if p_action not in('book','stay_amend','room_move','room_note','room_archive','guest_note','guest_edit','historical_room','charge_add','charge_edit','charge_void','payer_split','payer_reset','payment','refund','deposit','checkout','cancel','task_save','task_complete','service_next') then raise exception 'Unknown hotel operation' using errcode='22023';end if;
 select * into strict p from public.bite_properties where id=p_property for update;
 business_day:=((now() at time zone 'Asia/Kolkata')-interval '11 hours')::date;
 entity:=nullif(p_payload->>'id','')::uuid;fid:=nullif(p_payload->>'folio_id','')::uuid;
 permission_name:=case p_action when 'book' then 'reservation_entry' when 'room_move' then 'stay_manage' when 'stay_amend' then 'stay_manage'
  when 'room_note' then 'housekeeping_work' when 'room_archive' then 'room_manage' when 'guest_note' then 'guest_entry' when 'guest_edit' then 'guest_entry' when 'historical_room' then 'guest_entry'
  when 'charge_add' then 'room_charge' when 'charge_edit' then 'discount' when 'charge_void' then 'discount' when 'payer_split' then 'checkout' when 'payer_reset' then 'checkout'
  when 'payment' then 'payment_entry' when 'refund' then 'refund' when 'deposit' then 'payment_entry'
  when 'checkout' then 'checkout' when 'cancel' then 'stay_manage' when 'task_save' then 'housekeeping_work'
  when 'task_complete' then 'housekeeping_work' when 'service_next' then 'room_service_work' end;
 if not private.bite_staff_can(p_property,permission_name) then raise exception 'Owner has not allowed this operation: %',permission_name using errcode='42501';end if;
 if p_action in('historical_room','stay_amend','charge_edit','charge_void','payer_split','payer_reset','refund','room_archive') and role_name not in('owner','manager') then raise exception 'Owner or manager authorization required' using errcode='42501';end if;
 if p_action in('historical_room','stay_amend','room_move','charge_add','charge_edit','charge_void','payer_split','payer_reset','payment','refund','deposit','checkout') and not private.bite_can(p_property,'folios') then raise exception 'Folio access denied' using errcode='42501';end if;
 if p_action='book' and (not private.bite_can(p_property,'reservations') or not private.bite_can(p_property,'guest_register') or (p_payload->'quote'->>'mode'='checkin' and not private.bite_staff_can(p_property,'checkin'))) then raise exception 'Current check-in access denied' using errcode='42501';end if;
 select * into prior from public.bite_property_commands where property_id=p_property and request_id=p_request;
 if found then
  if prior.created_by<>actor or prior.action<>'owner_pro_'||p_action or prior.payload<>p_payload then raise exception 'Request ID already used for different details' using errcode='22023';end if;
  return prior.result;
 end if;
 if p_action in('book','stay_amend','room_move','charge_add','charge_edit','charge_void','payment','refund','deposit','checkout','cancel') and to_regprocedure('private.owner_ops_assert_open_day(uuid,date)') is not null then
  execute 'select private.owner_ops_assert_open_day($1,$2)' using p_property,business_day;
 end if;
 if p_action not in('book','historical_room','room_note','guest_note','guest_edit','task_save','task_complete','service_next','room_archive') and exists(select 1 from public.bite_property_shift_closings where property_id=p_property and locked and shift_date=business_day) then raise exception 'Business day is closed; use an authorized correction on an open day';end if;

 if p_action='book' then
  if not private.bite_can(p_property,'reservations') or not private.bite_can(p_property,'guest_register') then raise exception 'Hotel entry access denied' using errcode='42501';end if;
  spec:=p_payload->'quote';quote:=private.bite_owner_pro_hotel_quote(p_property,spec);
  if nullif(p_payload->>'quote_hash','') is distinct from quote->>'hash' then raise exception 'Availability or price changed. Review a fresh quote.' using errcode='40001';end if;
  mode:=spec->>'mode';if mode not in('reserve','checkin') then raise exception 'Choose reserve or check-in';end if;a:=(spec->>'arrival')::date;z:=(spec->>'departure')::date;is_day_use:=a=z;
  starts:=(a+(spec->>'arrival_time')::time) at time zone p.timezone;ends:=(z+(spec->>'departure_time')::time) at time zone p.timezone;
  guest_id:=(p_payload->>'guest_id')::uuid;
  if not exists(select 1 from public.bite_guests where id=guest_id and property_id=p_property) then raise exception 'Guest unavailable in current property' using errcode='42501';end if;
  if mode='checkin' and not private.bite_staff_can(p_property,'checkin') then raise exception 'Check-in permission required' using errcode='42501';end if;
  if mode='checkin' and jsonb_array_length(spec->'rooms')>1 then
   part:=coalesce(p_payload->'registration'->'additional_ids',spec->'rooms'->0->'registration'->'family_guest_ids','[]'::jsonb);
   if jsonb_array_length(coalesce(part,'[]'))<1 then raise exception 'Family check-in requires two guest identities';end if;
  end if;
  if (select sum((x->>'adults')::integer+coalesce((x->>'children')::integer,0)) from jsonb_array_elements(spec->'rooms')x)>40 then raise exception 'Maximum 40 family guests';end if;
  if mode='checkin' and jsonb_array_length(spec->'rooms')>1 then
   perform private.bite_owner_pro_registration(p_property,guest_id,coalesce(p_payload->'registration',spec->'rooms'->0->'registration')||jsonb_build_object('additional_ids',part,'male',(select sum((x->>'adults')::integer) from jsonb_array_elements(spec->'rooms')x),'female',0,'children',(select sum(coalesce((x->>'children')::integer,0)) from jsonb_array_elements(spec->'rooms')x)),(select sum((x->>'adults')::integer)::integer from jsonb_array_elements(spec->'rooms')x),(select sum(coalesce((x->>'children')::integer,0))::integer from jsonb_array_elements(spec->'rooms')x),a);
  end if;
  if jsonb_array_length(spec->'rooms')>1 then
   if entity is not null or nullif(spec->>'stay_id','') is not null then raise exception 'An existing single booking cannot become a new group';end if;
   insert into public.bite_booking_groups(property_id,name,payer_guest_id) values(p_property,left(coalesce(nullif(btrim(p_payload->>'family_name'),''),'Family booking'),120),guest_id) returning id into gid;
  end if;
  for u in select value from jsonb_array_elements(spec->'rooms') loop
   counter:=counter+1;rid:=(u->>'room_id')::uuid;adults:=(u->>'adults')::integer;children:=coalesce((u->>'children')::integer,0);rate:=(u->>'nightly_rate')::numeric;
   reg:=coalesce(u->'registration',p_payload->'registration');
   if mode='checkin' then
    reg:=reg||jsonb_build_object('male',adults-coalesce((u->>'female')::integer,0),'female',coalesce((u->>'female')::integer,0),'children',children,'room_occupants',coalesce(u->>'note',''));
    if not (u?'registration') and counter>1 then reg:=reg||jsonb_build_object('additional_ids','[]'::jsonb);end if;
    perform private.bite_owner_pro_registration(p_property,guest_id,reg,adults,children,a);
   end if;
   entity:=nullif(spec->>'stay_id','')::uuid;
   if entity is not null then
    select * into s from public.bite_stays where property_id=p_property and id=entity and bite_stays.status='reserved' for update;
    if not found or s.guest_id<>guest_id then raise exception 'Reservation changed or belongs to another guest';end if;
    if s.owner_pro_version<>coalesce((p_payload->>'expected_version')::bigint,-1) then raise exception 'Reservation changed. Reopen it.' using errcode='40001';end if;
    select * into strict f from public.bite_folios where property_id=p_property and stay_id=s.id;
    if mode<>'checkin' then raise exception 'Use the amendment review to edit an existing reservation';end if;
    update public.bite_stays set room_id=rid,arrival=a,departure=z,day_use=is_day_use,nightly_rate=rate,
     adults=adults,children=children,scheduled_arrival_at=starts,standard_checkout_at=ends,expected_checkout_at=ends,
     arrival_time=(spec->>'arrival_time')::time,registration=reg||jsonb_build_object('registered_at',now()),
     register_number=coalesce(register_number,(select coalesce(max(x.register_number),0)+1 from public.bite_stays x where x.property_id=p_property)) where id=s.id;
    entity:=s.id;fid:=f.id;
   elsif not is_day_use then
    part:=jsonb_build_object('guest_id',guest_id,'room_id',rid,'arrival',a,'departure',z,'arrival_time',spec->>'arrival_time','adults',adults,'children',children,'nightly_rate',rate,'terms_at_checkin',true,'booking_mode',mode,'booking_source',coalesce(p_payload->>'source','walk_in'),'compliance_note',left(coalesce(p_payload->>'notes',''),250));
    if mode='checkin' then part:=part||jsonb_build_object('registration',reg);end if;
    result:=public.bite_property_command(p_property,'reserve',part,md5(p_request::text||':reserve:'||counter)::uuid);
    entity:=(result->>'id')::uuid;fid:=(result->>'folio_id')::uuid;
    update public.bite_stays set group_id=gid,scheduled_arrival_at=starts,standard_checkout_at=ends,expected_checkout_at=ends where id=entity;
   else
    tax:=case when coalesce((p.tax_profile->>'reviewed')::boolean,false) then coalesce((p.tax_profile->>'room_rate')::numeric,0) else 0 end;
    insert into public.bite_stays(property_id,guest_id,room_id,group_id,arrival,departure,day_use,adults,children,nightly_rate,room_tax_rate,policy_snapshot,scheduled_arrival_at,standard_checkout_at,expected_checkout_at,arrival_time,booking_source,compliance_note,registration,register_number)
     values(p_property,guest_id,rid,gid,a,z,true,adults,children,rate,tax,p.hotel_policy||jsonb_build_object('terms_at_checkin',true,'day_use',true,'checkin_time',spec->>'arrival_time','checkout_time',spec->>'departure_time'),starts,ends,ends,(spec->>'arrival_time')::time,coalesce(p_payload->>'source','walk_in'),left(coalesce(p_payload->>'notes',''),250),case when mode='checkin' then reg||jsonb_build_object('registered_at',now()) end,case when mode='checkin' then (select coalesce(max(x.register_number),0)+1 from public.bite_stays x where x.property_id=p_property) end) returning id into entity;
    insert into public.bite_folios(property_id,stay_id) values(p_property,entity) returning id into fid;
   end if;
   if mode='checkin' then
    if not is_day_use then perform public.bite_property_command(p_property,'checkin',jsonb_build_object('id',entity),md5(p_request::text||':checkin:'||counter)::uuid);
    else
     if not private.bite_staff_can(p_property,'checkin') then raise exception 'Check-in permission denied' using errcode='42501';end if;
     select * into strict s from public.bite_stays where id=entity;
     if rate>0 then insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,tax_rate,created_by,service_from,service_to,unit_rate,policy_tag)
      values(p_property,fid,'charge','room','Agreed day-use room rent',rate,round(rate*s.room_tax_rate/100,2),s.room_tax_rate,actor,a,z,rate,'day_use:'||p_request::text);end if;
     update public.bite_stays set status='in_house',checked_in_at=now() where id=entity;
     if private.bite_can(p_property,'folios') then perform private.bite_apply_bill_tax(p_property,fid,case when nullif(p.tax_profile->>'gstin','') is null then 'plain' else 'gst' end);end if;
    end if;
   end if;
   if mode='checkin' and not is_day_use then
    update public.bite_folio_entries set service_from=a,service_to=z,unit_rate=rate where property_id=p_property and folio_id=fid and kind='charge' and category='room' and policy_tag is null and service_from is null;
   end if;
   recs:=recs||jsonb_build_array(jsonb_build_object('id',entity,'folio_id',fid,'room_id',rid));
  end loop;
  amount:=coalesce((p_payload->'advance'->>'amount')::numeric,0);
  if amount<0 or amount<>round(amount,2) or amount>(quote->>'total')::numeric then raise exception 'Advance exceeds reviewed bill';end if;
  if amount>0 then
   if not private.bite_staff_can(p_property,'payment_entry') or not private.bite_can(p_property,'folios') then raise exception 'Payment permission required for advance' using errcode='42501';end if;
   method:=p_payload->'advance'->>'method';verified:=coalesce((p_payload->'advance'->>'verified')::boolean,false);
   if method not in('Cash','UPI','Card','Bank Transfer','Other') then raise exception 'Valid advance method required';end if;
   if method<>'Cash' and verified and (not private.bite_staff_can(p_property,'payment_verify') or length(btrim(coalesce(p_payload->'advance'->>'reference','')))=0) then raise exception 'Verified receipt permission and actual reference required';end if;
   remaining:=amount;
   for u in select value from jsonb_array_elements(recs) loop
    fid:=(u->>'folio_id')::uuid;
    available:=(select (q->'quote'->>'total')::numeric from jsonb_array_elements(quote->'rooms')q where q->>'room_id'=u->>'room_id');
    paid_amount:=least(remaining,available);
    if paid_amount>0 then insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,method,status,reference,created_by)
     values(p_property,fid,case when mode='reserve' then 'advance' else 'payment' end,'payment','Booking / check-in receipt',paid_amount,method,case when method='Cash' or verified then 'confirmed' else 'pending' end,left(coalesce(p_payload->'advance'->>'reference',''),100),actor);end if;
    remaining:=remaining-paid_amount;
   end loop;
  end if;
  amount:=coalesce((p_payload->'security'->>'amount')::numeric,0);
  if amount>0 then
   fid:=(recs->0->>'folio_id')::uuid;
   part:=p_payload->'security';result:=public.bite_property_command(p_property,'deposit_hold',part||jsonb_build_object('folio_id',fid,'description','Refundable check-in security'),md5(p_request::text||':security')::uuid);
   if part->>'method'<>'Cash' and coalesce((part->>'verified')::boolean,false) then perform public.bite_property_command(p_property,'payment_confirm',part||jsonb_build_object('id',result->>'id','folio_id',fid,'description','Security receipt verified'),md5(p_request::text||':security-verify')::uuid);end if;
  elsif amount<0 then raise exception 'Security cannot be negative';end if;
  result:=jsonb_build_object('id',coalesce(gid,(recs->0->>'id')::uuid),'group_id',gid,'stays',recs,'confirmed',true);
  entity:=coalesce(gid,(recs->0->>'id')::uuid);
 elsif p_action in('room_note','room_archive') then
  select * into r from public.bite_rooms where property_id=p_property and id=entity for update;
  if not found then raise exception 'Room unavailable';end if;before_value:=to_jsonb(r);
  if p_action='room_archive' then
   if length(reason)<3 then raise exception 'Enter an archive reason';end if;
   result:=public.bite_property_command(p_property,'room_save',jsonb_build_object('id',r.id,'number',r.number,'room_type',r.room_type,'floor',r.floor,'nightly_rate',r.nightly_rate,'adults',r.adults,'children',r.children,'active',false),md5(p_request::text||':archive')::uuid);
  else
   if length(coalesce(p_payload->>'note',''))>250 then raise exception 'Room note must be at most 250 characters';end if;
   result:=public.bite_property_command(p_property,'room_privacy',jsonb_build_object('id',r.id,'note',p_payload->>'note','do_not_disturb',r.do_not_disturb,'cleaning_requested',r.cleaning_requested),md5(p_request::text||':note')::uuid);
  end if;
  after_value:=(select to_jsonb(x) from public.bite_rooms x where x.id=r.id);result:=coalesce(result,'{}')||jsonb_build_object('id',r.id,'confirmed',true);
 elsif p_action='guest_edit' then
  if not private.bite_can(p_property,'guest_register') then raise exception 'Guest access denied' using errcode='42501';end if;
  if length(reason) not between 3 and 250 then raise exception 'Guest correction reason required';end if;
  select to_jsonb(g) into before_value from public.bite_guests g where g.property_id=p_property and g.id=entity for update;
  if not found then raise exception 'Guest unavailable';end if;
  if jsonb_typeof(p_payload->'guest') is distinct from 'object' then raise exception 'Guest details required';end if;
  result:=public.bite_property_command(p_property,'guest_save',(p_payload->'guest')||jsonb_build_object('id',entity),md5(p_request::text||':guest')::uuid);
  after_value:=(select to_jsonb(g) from public.bite_guests g where g.property_id=p_property and g.id=entity);
 elsif p_action='guest_note' then
  if not private.bite_can(p_property,'guest_register') then raise exception 'Guest permission denied' using errcode='42501';end if;
  if length(coalesce(p_payload->>'note',''))>2000 then raise exception 'Guest note must be at most 2000 characters';end if;
  select jsonb_build_object('note',owner_note) into before_value from public.bite_guests where property_id=p_property and id=entity for update;
  if not found then raise exception 'Guest unavailable';end if;
  update public.bite_guests set owner_note=coalesce(p_payload->>'note','') where property_id=p_property and id=entity;
  after_value:=jsonb_build_object('note',p_payload->>'note');result:=jsonb_build_object('id',entity,'confirmed',true);
 elsif p_action in('stay_amend','room_move') then
  if length(reason) not between 3 and 250 then raise exception 'Enter a change reason (3–250 characters)';end if;
  select * into s from public.bite_stays where property_id=p_property and id=entity for update;
  if not found or s.status not in('reserved','in_house') then raise exception 'Only an active reservation/stay can be changed';end if;
  if s.owner_pro_version<>coalesce((p_payload->>'expected_version')::bigint,-1) then raise exception 'Stay changed. Reopen the current record.' using errcode='40001';end if;
  select * into strict f from public.bite_folios where property_id=p_property and stay_id=s.id for update;
  if f.status<>'open' or f.invoice_number is not null or f.invoice_snapshot is not null or f.checkout_policy is not null then raise exception 'Issued or finalized checkout terms cannot be amended';end if;
  if exists(select 1 from public.bite_folio_payer_allocations pa join public.bite_folio_entries pe on pe.id=pa.entry_id where pa.property_id=p_property and pa.folio_id=f.id and pe.category='room' and pe.kind='charge') then raise exception 'Release the affected room-charge payer allocation before amending rent';end if;
  before_value:=to_jsonb(s);old_room:=s.room_id;spec:=p_payload->'quote';
  if spec->>'stay_id' is distinct from s.id::text or spec->>'mode'<>'amend' or coalesce((spec->>'move')::boolean,false) is distinct from (p_action='room_move') or jsonb_array_length(spec->'rooms')<>1 then raise exception 'Review the selected stay amendment';end if;
  quote:=private.bite_owner_pro_hotel_quote(p_property,spec);
  if nullif(p_payload->>'quote_hash','') is distinct from quote->>'hash' then raise exception 'Price or availability changed. Review again.' using errcode='40001';end if;
  u:=spec->'rooms'->0;rid:=(u->>'room_id')::uuid;a:=(spec->>'arrival')::date;z:=(spec->>'departure')::date;rate:=(u->>'nightly_rate')::numeric;
  starts:=(a+(spec->>'arrival_time')::time) at time zone p.timezone;ends:=(z+(spec->>'departure_time')::time) at time zone p.timezone;
  if s.status='in_house' and rid<>s.room_id then
   select * into strict r from public.bite_rooms where property_id=p_property and id=rid and active;
   if exists(select 1 from public.bite_stays x where x.property_id=p_property and x.room_id=rid and x.id<>s.id and x.status='in_house')
    or r.housekeeping='blocked' or (coalesce((select show_housekeeping from public.bite_property_ui_preferences where property_id=p_property),false) and r.housekeeping<>'ready') then raise exception 'Target room is occupied or not inspected ready';end if;
  end if;
  if p_action='room_move' and (a<>s.arrival or z<>s.departure) then raise exception 'Room move cannot change stay dates';end if;
  if p_action='room_move' and rate<>s.nightly_rate and role_name not in('owner','manager') then raise exception 'Manager approval required for changed rent' using errcode='42501';end if;
  if s.status='in_house' and (rate<>s.nightly_rate or a<>s.arrival or z<>s.departure) then
   if role_name not in('owner','manager') then raise exception 'Owner/manager amendment required' using errcode='42501';end if;
   for entry in select x.* from public.bite_folio_entries x where x.property_id=p_property and x.folio_id=f.id and x.kind='charge' and x.category='room' and x.status='confirmed'
    and (x.policy_tag is null or x.policy_tag like 'day_use%' or x.policy_tag like 'room_move:%') and not exists(select 1 from public.bite_folio_entries rev where rev.reversal_of=x.id) loop
    if entry.service_from is null and not s.day_use then update public.bite_folio_entries set service_from=s.arrival,service_to=s.departure,unit_rate=entry.amount/greatest(1,s.departure-s.arrival) where id=entry.id;end if;
    perform public.bite_property_command(p_property,'reverse',jsonb_build_object('id',entry.id,'folio_id',f.id,'description',reason),md5(p_request::text||':reverse:'||entry.id)::uuid);
   end loop;
   if p_action='room_move' then
    counter:=0;for part in select value from jsonb_array_elements(quote->'rooms'->0->'quote'->'segments') loop
     counter:=counter+1;
     insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,tax_rate,created_by,service_from,service_to,unit_rate,policy_tag)
      values(p_property,f.id,'charge','room',left(part->>'label'||': '||reason,250),(part->>'amount')::numeric,(part->>'tax')::numeric,(part->>'tax_rate')::numeric,actor,(part->>'from')::date,(part->>'to')::date,(part->>'unit_rate')::numeric,case when part->>'from'=part->>'to' then 'day_use:' else 'room_move:' end||p_request::text||':'||counter);
    end loop;
   else
    net:=(quote->'rooms'->0->'quote'->>'room')::numeric;tax:=(quote->'rooms'->0->'quote'->>'room_tax')::numeric;
    if net>0 then insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,tax_rate,created_by,service_from,service_to,unit_rate,policy_tag)
     values(p_property,f.id,'charge','room','Agreed room terms correction: '||reason,net,tax,case when net>0 then round(tax/net*100,3) else 0 end,actor,a,z,rate,case when a=z then 'day_use:'||p_request::text end);end if;
   end if;
  end if;
  update public.bite_stays set room_id=rid,room_occupied_from=case when old_room<>rid and s.status='in_house' then now() else s.room_occupied_from end,arrival=a,departure=z,day_use=a=z,nightly_rate=rate,adults=(u->>'adults')::integer,children=coalesce((u->>'children')::integer,0),scheduled_arrival_at=starts,standard_checkout_at=ends,expected_checkout_at=ends,arrival_time=(spec->>'arrival_time')::time where id=s.id;
  if s.status='in_house' and old_room<>rid then
   update public.bite_rooms set housekeeping=case when coalesce((select show_housekeeping from public.bite_property_ui_preferences where property_id=p_property),false) then 'dirty' else 'ready' end,do_not_disturb=false,cleaning_requested=false where property_id=p_property and id=old_room;
   if coalesce((select show_housekeeping from public.bite_property_ui_preferences where property_id=p_property),false) then perform private.bite_ensure_cleaning(p_property,old_room,null,'Room move: inspect vacated room');end if;
  end if;
  after_value:=(select to_jsonb(x) from public.bite_stays x where x.id=s.id);result:=jsonb_build_object('id',s.id,'folio_id',f.id,'confirmed',true,'totals',private.bite_folio_totals(f.id));
 elsif p_action='charge_add' then
  if length(btrim(coalesce(p_payload->>'description',''))) not between 1 and 200 or length(reason)<3 then raise exception 'Charge description and reason required';end if;
  select * into f from public.bite_folios where property_id=p_property and id=fid and bite_folios.status='open' for update;
  if not found then raise exception 'Open current folio required';end if;
  pid:=nullif(p_payload->>'payer_id','')::uuid;
  if pid is not null and not exists(select 1 from public.bite_folio_payers where property_id=p_property and folio_id=fid and id=pid) then raise exception 'Payer unavailable';end if;
  result:=public.bite_property_command(p_property,'charge',jsonb_build_object('folio_id',fid,'amount',(p_payload->>'amount')::numeric,'description',left(p_payload->>'description'||' · '||reason,250)),md5(p_request::text||':charge')::uuid);
  eid:=(result->>'id')::uuid;
  if pid is not null then
   select * into strict entry from public.bite_folio_entries where property_id=p_property and id=eid;
   insert into public.bite_folio_payer_allocations(property_id,folio_id,payer_id,entry_id,amount,created_by) values(p_property,fid,pid,eid,entry.amount+entry.tax_amount,actor);
  end if;entity:=fid;
 elsif p_action in('charge_edit','charge_void') then
  if length(reason) not between 3 and 250 then raise exception 'Enter a correction reason';end if;
  select * into entry from public.bite_folio_entries where property_id=p_property and id=(p_payload->>'entry_id')::uuid and folio_id=fid for update;
  select * into f from public.bite_folios where property_id=p_property and id=fid for update;
  if entry.id is null or f.status<>'open' or entry.kind<>'charge' or entry.status<>'confirmed' or exists(select 1 from public.bite_folio_entries where reversal_of=entry.id) then raise exception 'Current open charge required';end if;
  if entry.amount+entry.tax_amount<>coalesce((p_payload->>'expected_amount')::numeric,-1) then raise exception 'Charge changed. Review it again.' using errcode='40001';end if;
  if entry.source_order_id is not null and p_action='charge_edit' then raise exception 'Correct linked food through the original POS source';end if;
  if exists(select 1 from public.bite_folio_payer_allocations where entry_id=entry.id) then raise exception 'Review payer allocation before correcting this charge';end if;
  before_value:=to_jsonb(entry);
  result:=public.bite_property_command(p_property,'reverse',jsonb_build_object('id',entry.id,'folio_id',fid,'description',reason),md5(p_request::text||':reverse')::uuid);
  if p_action='charge_edit' then
   amount:=(p_payload->>'amount')::numeric;if amount<=0 or amount<>round(amount,2) then raise exception 'Positive corrected amount required';end if;
   rate:=coalesce(entry.tax_rate,0);net:=round(amount/(1+rate/100),2);tax:=amount-net;
   insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,tax_rate,created_by,service_from,service_to,unit_rate)
    values(p_property,fid,'charge',entry.category,left(entry.description||' · correction',250),net,tax,rate,actor,entry.service_from,entry.service_to,entry.unit_rate) returning id into eid;
   result:=jsonb_build_object('id',eid,'reversal_of',entry.id,'confirmed',true);
  end if;entity:=fid;after_value:=result;
 elsif p_action='payer_split' then
  select * into f from public.bite_folios where property_id=p_property and id=fid for update;
  if not found or f.status<>'open' or f.invoice_number is not null then raise exception 'Open unissued folio required';end if;
  if length(btrim(coalesce(p_payload->>'name',''))) not between 1 and 120 then raise exception 'Enter payer name';end if;
  select array_agg(value::uuid) into charge_ids from jsonb_array_elements_text(p_payload->'entry_ids');
  if coalesce(array_length(charge_ids,1),0)=0 or (select count(distinct x) from unnest(charge_ids)x)<>array_length(charge_ids,1) then raise exception 'Choose unique charges';end if;
  insert into public.bite_folio_payers(property_id,folio_id,name,created_by) values(p_property,fid,btrim(p_payload->>'name'),actor) returning id into pid;
  available:=0;
  foreach eid in array charge_ids loop
   select * into entry from public.bite_folio_entries where property_id=p_property and folio_id=fid and id=eid and kind='charge' and bite_folio_entries.status='confirmed';
   if not found or exists(select 1 from public.bite_folio_entries where reversal_of=eid) or exists(select 1 from public.bite_folio_payer_allocations where entry_id=eid) then raise exception 'Selected charge is unavailable or already allocated';end if;
   amount:=entry.amount+entry.tax_amount;available:=available+amount;
   insert into public.bite_folio_payer_allocations(property_id,folio_id,payer_id,entry_id,amount,created_by) values(p_property,fid,pid,eid,amount,actor);
  end loop;
  remaining:=coalesce((p_payload->>'payment_amount')::numeric,0);
  if remaining<0 or remaining>available or remaining<>round(remaining,2) then raise exception 'Payment allocation exceeds payer charges';end if;
  for entry in select x.* from public.bite_folio_entries x where x.property_id=p_property and x.folio_id=fid and x.kind in('payment','advance','deposit_apply') and x.status='confirmed' order by x.created_at,x.id loop
   amount:=least(remaining,entry.amount-coalesce((select sum(x.amount) from public.bite_folio_payer_allocations x where x.entry_id=entry.id),0)-coalesce((select sum(x.amount) from public.bite_folio_refund_links x where x.receipt_id=entry.id),0));
   if amount>0 then insert into public.bite_folio_payer_allocations(property_id,folio_id,payer_id,entry_id,amount,created_by) values(p_property,fid,pid,entry.id,amount,actor);remaining:=remaining-amount;end if;
  end loop;
  if remaining<>0 then raise exception 'Receipt allocation exceeds unallocated confirmed receipts';end if;
  entity:=fid;result:=jsonb_build_object('id',pid,'folio_id',fid,'confirmed',true);
 elsif p_action='payer_reset' then
  if length(reason)<3 then raise exception 'Allocation release reason required';end if;
  select * into f from public.bite_folios where property_id=p_property and id=fid and bite_folios.status='open' and invoice_number is null for update;
  if not found then raise exception 'Open unissued folio required';end if;
  pid:=(p_payload->>'payer_id')::uuid;
  select jsonb_build_object('payer',to_jsonb(payer_row),'allocations',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.bite_folio_payer_allocations x where x.payer_id=payer_row.id)) into before_value from public.bite_folio_payers payer_row where payer_row.id=pid and payer_row.property_id=p_property and payer_row.folio_id=fid;
  if before_value is null then raise exception 'Payer unavailable';end if;
  delete from public.bite_folio_payer_allocations where property_id=p_property and folio_id=fid and payer_id=pid;
  delete from public.bite_folio_payers where property_id=p_property and folio_id=fid and id=pid;
  entity:=fid;result:=jsonb_build_object('id',fid,'released_payer_id',pid,'confirmed',true);
 elsif p_action='payment' then
  select * into f from public.bite_folios where property_id=p_property and id=fid for update;
  if not found then raise exception 'Folio unavailable';end if;
  amount:=(p_payload->>'amount')::numeric;part:=p_payload||jsonb_build_object('description','Guest payment');
  if f.status='settled' then
   result:=public.bite_property_command(p_property,'hotel_credit_receipt',part,md5(p_request::text||':credit-receipt')::uuid);
  else
   select * into strict s from public.bite_stays where property_id=p_property and id=f.stay_id;
   if s.status='reserved' and s.day_use then
    t:=private.bite_folio_totals(f.id);tax:=s.room_tax_rate;
    if amount is null or amount<=0 or amount<>round(amount,2) or amount>round(s.nightly_rate*(1+tax/100),2)-(t->>'paid')::numeric-(t->>'pending')::numeric then raise exception 'Advance exceeds current day-use quote';end if;
    method:=p_payload->>'method';if coalesce(method,'') not in('Cash','UPI','Card','Bank Transfer','Other') then raise exception 'Choose actual receipt method';end if;
    insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,method,status,reference,created_by) values(p_property,f.id,'advance','payment','Day-use booking receipt',amount,method,case when method in('Cash','Other') then 'confirmed' else 'pending' end,left(coalesce(p_payload->>'reference',''),100),actor) returning id into eid;
    result:=jsonb_build_object('id',eid,'folio_id',f.id,'confirmed',true);
   else result:=public.bite_property_command(p_property,'payment',part,md5(p_request::text||':receipt')::uuid);eid:=(result->>'id')::uuid;end if;
   if p_payload->>'method'<>'Cash' and coalesce((p_payload->>'verified')::boolean,false) then perform public.bite_property_command(p_property,'payment_confirm',part||jsonb_build_object('id',eid),md5(p_request::text||':verify')::uuid);end if;
   pid:=nullif(p_payload->>'payer_id','')::uuid;
   if pid is not null then
    if not exists(select 1 from public.bite_folio_payers where property_id=p_property and folio_id=fid and id=pid) then raise exception 'Payer unavailable';end if;
    select coalesce(sum(case when e.kind='charge' then a.amount when e.kind in('payment','advance','deposit_apply') and e.status='confirmed' then -a.amount else 0 end),0) into available from public.bite_folio_payer_allocations a join public.bite_folio_entries e on e.id=a.entry_id where a.property_id=p_property and a.folio_id=fid and a.payer_id=pid;
    if amount>available then raise exception 'Receipt exceeds this payer balance';end if;
    insert into public.bite_folio_payer_allocations(property_id,folio_id,payer_id,entry_id,amount,created_by) values(p_property,fid,pid,eid,amount,actor);
   end if;
  end if;entity:=fid;result:=coalesce(result,'{}')||jsonb_build_object('confirmed',true);
 elsif p_action='refund' then
  select * into entry from public.bite_folio_entries where property_id=p_property and folio_id=fid and id=(p_payload->>'receipt_id')::uuid and kind in('payment','advance') and bite_folio_entries.status='confirmed' for update;
  if not found then raise exception 'Confirmed original receipt required';end if;
  amount:=(p_payload->>'amount')::numeric;
  if amount<=0 or amount<>round(amount,2) or amount>entry.amount-coalesce((select sum(x.amount) from public.bite_folio_refund_links x where x.receipt_id=entry.id),0) then raise exception 'Refund exceeds remaining original receipt';end if;
  result:=public.bite_property_command(p_property,'refund',jsonb_build_object('folio_id',fid,'amount',amount,'description',reason,'method',entry.method,'reference',coalesce(p_payload->>'reference','')),md5(p_request::text||':refund')::uuid);
  insert into public.bite_folio_refund_links(refund_id,property_id,folio_id,receipt_id,amount) values((result->>'id')::uuid,p_property,fid,entry.id,amount);
  entity:=fid;result:=result||jsonb_build_object('confirmed',true);
 elsif p_action='deposit' then
  status:=p_payload->>'operation';
  if coalesce(status,'') not in('in','apply','return') then raise exception 'Choose deposit action';end if;
  if status<>'apply' and coalesce(p_payload->>'method','') not in('Cash','UPI','Card','Bank Transfer','Other') then raise exception 'Choose actual receipt/return method';end if;
  result:=public.bite_property_command(p_property,case status when 'in' then 'deposit_hold' when 'apply' then 'deposit_apply' else 'deposit_return' end,p_payload||jsonb_build_object('description',reason),md5(p_request::text||':deposit')::uuid);
  if status='in' and p_payload->>'method'<>'Cash' and coalesce((p_payload->>'verified')::boolean,false) then perform public.bite_property_command(p_property,'payment_confirm',p_payload||jsonb_build_object('id',result->>'id','description','Security receipt verified'),md5(p_request::text||':verify')::uuid);end if;
  entity:=fid;result:=coalesce(result,'{}')||jsonb_build_object('confirmed',true);

 elsif p_action='checkout' then
  if jsonb_typeof(p_payload->'stay_ids') is distinct from 'array' or jsonb_array_length(p_payload->'stay_ids') not between 1 and 15 then raise exception 'Select 1 to 15 current stays';end if;
  select array_agg(value::uuid order by value::uuid) into seen from jsonb_array_elements_text(p_payload->'stay_ids');
  if (select count(distinct v) from unnest(seen)v)<>array_length(seen,1) then raise exception 'Repeated checkout selection';end if;
  cash:=coalesce((p_payload->>'cash')::numeric,0);upi:=coalesce((p_payload->>'upi')::numeric,0);card:=coalesce((p_payload->>'card')::numeric,0);
  if least(cash,upi,card)<0 or cash<>round(cash,2) or upi<>round(upi,2) or card<>round(card,2) then raise exception 'Enter exact receipt amounts';end if;
  if upi+card>0 and (not private.bite_staff_can(p_property,'payment_verify') or p_payload->'verified' is distinct from 'true'::jsonb or length(btrim(coalesce(p_payload->>'reference','')))=0) then raise exception 'Verify actual non-cash receipt and reference';end if;
  remaining_cash:=cash;remaining_upi:=upi;remaining_card:=card;expected:=0;
  foreach entity in array seen loop
   select * into s from public.bite_stays where property_id=p_property and id=entity and bite_stays.status='in_house' for update;
   if not found then raise exception 'Checkout selection changed. Reopen current stays.' using errcode='40001';end if;
   select * into strict f from public.bite_folios where property_id=p_property and stay_id=s.id and bite_folios.status='open' for update;
   t:=private.bite_folio_totals(f.id);
   if (t->>'pending')::numeric<>0 then raise exception 'Verify or void pending receipts before checkout';end if;
   if (t->>'balance')::numeric<0 then raise exception 'Refund the guest credit before checkout';end if;
   expected:=expected+(t->>'balance')::numeric;
   folio_ids:=array_append(folio_ids,f.id);
  end loop;
  if expected is distinct from (p_payload->>'expected_balance')::numeric then raise exception 'Bill changed. Review a fresh checkout.' using errcode='40001';end if;
  counter:=0;
  foreach fid in array folio_ids loop
   counter:=counter+1;select * into strict f from public.bite_folios where id=fid and property_id=p_property;
   select * into strict s from public.bite_stays where id=f.stay_id and property_id=p_property;
   if f.checkout_policy is null and coalesce((s.policy_snapshot->>'reviewed')::boolean,false) then
    quote:=private.bite_policy_quote(s.id,now());
    if (quote->>'early_credit')::numeric>0 or (quote->>'late_fee')::numeric>0 then
     if p_payload->'policy_quotes'->>s.id::text is distinct from quote->>'quote_hash' then raise exception 'Review the current early/late checkout policy first';end if;
     perform public.bite_property_command(p_property,'apply_checkout_policy',jsonb_build_object('folio_id',fid,'quote_hash',quote->>'quote_hash'),md5(p_request::text||':policy:'||fid)::uuid);
    end if;
   end if;
   t:=private.bite_folio_totals(fid);available:=(t->>'deposit_held')::numeric;
   if coalesce((p_payload->>'apply_deposit')::boolean,false) and available>0 then
    amount:=least(available,greatest(0,(t->>'balance')::numeric));
    if amount>0 then perform public.bite_property_command(p_property,'deposit_apply',jsonb_build_object('folio_id',fid,'amount',amount,'description','Reviewed checkout security application'),md5(p_request::text||':deposit-apply:'||fid)::uuid);end if;
    available:=available-amount;
   end if;
   if available>0 then
    if p_payload->'deposit_returned' is distinct from 'true'::jsonb then raise exception 'Confirm actual security return before checkout';end if;
    perform public.bite_property_command(p_property,'deposit_return',jsonb_build_object('folio_id',fid,'amount',available,'method',coalesce(p_payload->>'return_method','Cash'),'description','Security returned at checkout','reference',coalesce(p_payload->>'return_reference','')),md5(p_request::text||':deposit-return:'||fid)::uuid);
   end if;
   t:=private.bite_folio_totals(fid);remaining:=greatest(0,(t->>'balance')::numeric);
   foreach method in array array['Cash','UPI','Card'] loop
    amount:=least(remaining,case method when 'Cash' then remaining_cash when 'UPI' then remaining_upi else remaining_card end);
    if amount>0 then
     part:=jsonb_build_object('folio_id',fid,'amount',amount,'method',method,'description','Final checkout receipt','reference',case when method='Cash' then '' else coalesce(p_payload->>'reference','') end,'account_note',coalesce(p_payload->>'account_note',''));
     result:=public.bite_property_command(p_property,'payment',part,md5(p_request::text||':payment:'||fid||':'||method)::uuid);
     if method<>'Cash' then perform public.bite_property_command(p_property,'payment_confirm',part||jsonb_build_object('id',result->>'id'),md5(p_request::text||':verify:'||fid||':'||method)::uuid);end if;
     remaining:=remaining-amount;
     if method='Cash' then remaining_cash:=remaining_cash-amount;elsif method='UPI' then remaining_upi:=remaining_upi-amount;else remaining_card:=remaining_card-amount;end if;
    end if;
   end loop;
   t:=private.bite_folio_totals(fid);
   if (t->>'balance')::numeric>0 then
    if p_payload->'allow_credit' is distinct from 'true'::jsonb then raise exception 'Receipt is less than the checkout balance';end if;
    result:=public.bite_property_command(p_property,'hotel_credit_checkout',jsonb_build_object('folio_id',fid,'balance',(t->>'balance')::numeric,'due_date',p_payload->>'due_date','reason',p_payload->>'credit_reason'),md5(p_request::text||':credit:'||fid)::uuid);
   else result:=public.bite_property_command(p_property,'checkout',jsonb_build_object('folio_id',fid),md5(p_request::text||':checkout:'||fid)::uuid);end if;
   recs:=recs||jsonb_build_array(result);
  end loop;
  if remaining_cash+remaining_upi+remaining_card<>0 then raise exception 'Receipt exceeds final checkout amount';end if;
  result:=jsonb_build_object('id',seen[1],'stays',recs,'confirmed',true);entity:=seen[1];
 elsif p_action='cancel' then
  if length(reason) not between 3 and 250 then raise exception 'Record cancellation reason';end if;
  select * into s from public.bite_stays where property_id=p_property and id=entity for update;
  if not found then raise exception 'Booking unavailable';end if;
  if s.owner_pro_version<>coalesce((p_payload->>'expected_version')::bigint,-1) then raise exception 'Booking changed. Reopen it.' using errcode='40001';end if;
  if s.status='in_house' then
   result:=public.bite_front_desk_command(p_property,'cancel_checkin',jsonb_build_object('id',s.id,'reason',reason),md5(p_request::text||':mistake')::uuid);
  else
   if s.status<>'reserved' then raise exception 'Only an unarrived booking can be cancelled';end if;
   status:=case when p_payload->>'status'='noshow' then 'no_show' else 'cancelled' end;
   if status='no_show' and now()<coalesce(s.room_occupied_from,s.scheduled_arrival_at,(s.arrival+p.checkin_time) at time zone p.timezone) then raise exception 'Arrival cutoff has not passed';end if;
   select * into strict f from public.bite_folios where property_id=p_property and stay_id=s.id and bite_folios.status='open' for update;fid:=f.id;
   t:=private.bite_folio_totals(fid);amount:=coalesce((p_payload->>'retain')::numeric,0);
   if (t->>'pending')::numeric<>0 then raise exception 'Resolve pending booking receipts before cancellation';end if;
   if (t->>'charges')::numeric<>0 then raise exception 'Review existing booking charges before cancellation';end if;
   if amount<0 or amount<>round(amount,2) or amount>(t->>'paid')::numeric+(t->>'deposit_held')::numeric then raise exception 'Retained amount exceeds available advance/security';end if;
   if (t->>'paid')::numeric+(t->>'deposit_held')::numeric+amount>0 then
    if role_name not in('owner','manager') or not private.bite_can(p_property,'folios') or not private.bite_staff_can(p_property,'refund') then raise exception 'Manager with refund permission must settle this booking' using errcode='42501';end if;
    if p_payload->'refund_recorded' is distinct from 'true'::jsonb then raise exception 'Confirm the actual refund/security return';end if;
   end if;
   if amount>0 then
    rate:=case when coalesce((p.tax_profile->>'reviewed')::boolean,false) and nullif(p.tax_profile->>'gstin','') is not null then coalesce((p.tax_profile->>'incidental_rate')::numeric,0) else 0 end;
    net:=round(amount/(1+rate/100),2);
    insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,tax_rate,created_by) values(p_property,fid,'charge','incidental','Agreed cancellation fee: '||reason,net,amount-net,rate,actor);
   end if;
   t:=private.bite_folio_totals(fid);available:=(t->>'deposit_held')::numeric;
   other_amount:=least(available,greatest(0,(t->>'balance')::numeric));
   if other_amount>0 then perform public.bite_property_command(p_property,'deposit_apply',jsonb_build_object('folio_id',fid,'amount',other_amount,'description','Security applied to agreed cancellation fee'),md5(p_request::text||':cancel-apply')::uuid);end if;
   if available-other_amount>0 and coalesce(p_payload->>'method','') not in('Cash','UPI','Card','Bank Transfer','Other') then raise exception 'Choose actual security return method';end if;
   if available-other_amount>0 then perform public.bite_property_command(p_property,'deposit_return',jsonb_build_object('folio_id',fid,'amount',available-other_amount,'description','Booking security returned: '||reason,'method',coalesce(p_payload->>'method','Cash'),'reference',coalesce(p_payload->>'reference','')),md5(p_request::text||':cancel-return')::uuid);end if;
   t:=private.bite_folio_totals(fid);remaining:=greatest(0,-(t->>'balance')::numeric);
   for entry in select x.* from public.bite_folio_entries x where x.property_id=p_property and x.folio_id=fid and x.kind in('payment','advance') and x.status='confirmed' order by created_at,id loop
    available:=entry.amount-coalesce((select sum(l.amount) from public.bite_folio_refund_links l where l.receipt_id=entry.id),0);other_amount:=least(remaining,available);
    if other_amount>0 then
     part:=public.bite_property_command(p_property,'refund',jsonb_build_object('folio_id',fid,'amount',other_amount,'description','Booking refund: '||reason,'method',entry.method,'reference',coalesce(p_payload->>'reference','')),md5(p_request::text||':cancel-refund:'||entry.id)::uuid);
     insert into public.bite_folio_refund_links values((part->>'id')::uuid,p_property,fid,entry.id,other_amount);remaining:=remaining-other_amount;
    end if;
   end loop;
   t:=private.bite_folio_totals(fid);
   if (t->>'balance')::numeric<>0 or (t->>'deposit_held')::numeric<>0 then raise exception 'Cancellation settlement does not balance';end if;
   before_value:=to_jsonb(s);
   update public.bite_stays set status=status where id=s.id;
   if amount>0 then
    snapshot:=jsonb_build_object('number',private.bite_next_invoice_number(p_property),'issued_at',now(),'document_type','cancellation','cancellation_reason',reason,
     'property',jsonb_build_object('name',p.name,'address',p.address,'phone',p.phone),'tax_profile',p.tax_profile-'primary_account',
     'guest',(select jsonb_build_object('name',g.full_name,'address',g.address) from public.bite_guests g where g.id=s.guest_id),'room',(select jsonb_build_object('number',q.number,'room_type',q.room_type) from public.bite_rooms q where q.id=s.room_id),
     'stay',(to_jsonb(s)-'registration')||jsonb_build_object('status',status),'totals',t,'entries',(select coalesce(jsonb_agg(to_jsonb(x)-'created_by'-'account_note' order by x.created_at),'[]') from public.bite_folio_entries x where x.folio_id=fid));
    snapshot:=snapshot||jsonb_build_object('gst',private.bite_invoice_gst(snapshot));
   end if;
   update public.bite_folios set status='settled',settled_at=now(),invoice_number=snapshot->>'number',invoice_snapshot=snapshot where id=fid;
   result:=jsonb_build_object('id',s.id,'folio_id',fid,'invoice',snapshot,'confirmed',true);after_value:=jsonb_build_object('status',status,'retained',amount);
  end if;
 elsif p_action='historical_room' then
  if not private.bite_can(p_property,'guest_register')then raise exception 'Guest register access required'using errcode='42501';end if;
  if coalesce((p_payload->>'guest_count')::integer,0)not between 1 and 200 then raise exception 'Enter original guest count';end if;
  a:=(p_payload->>'record_date')::date;z:=(p_payload->>'departure_date')::date;amount:=(p_payload->>'amount')::numeric;paid_amount:=(p_payload->>'received_amount')::numeric;
  if a is null or z is null or a<'2000-01-01' or a>=(now()at time zone p.timezone)::date or z<=a or z>(now()at time zone p.timezone)::date then raise exception 'Choose completed historical stay dates';end if;
  if amount is null or paid_amount is null or amount<0 or paid_amount<0 or paid_amount>amount or amount<>round(amount,2) or paid_amount<>round(paid_amount,2) then raise exception 'Enter original bill and received amounts';end if;
  if length(btrim(coalesce(p_payload->>'room_number','')))not between 1 and 60 or length(btrim(coalesce(p_payload->>'customer_name','')))not between 1 and 120 or length(reason)not between 3 and 500 then raise exception 'Original room, guest name and source note required';end if;
  if paid_amount>0 and (coalesce(p_payload->>'payment_method','')not in('Cash','UPI','Card','Bank Transfer','Other')or nullif(p_payload->>'received_date','')is null or (p_payload->>'received_date')::date<'2000-01-01' or (p_payload->>'received_date')::date>(now()at time zone p.timezone)::date)then raise exception 'Actual original receipt date and method required';end if;
  spec:=coalesce(p_payload->'guest_details','{}'::jsonb);
  if jsonb_typeof(spec)<>'object' or coalesce(spec->>'id_last4','')!~'^[a-zA-Z0-9]{0,4}$' then raise exception 'Keep only the masked ID last four characters';end if;
  select coalesce(jsonb_object_agg(k,left(coalesce(spec->>k,''),500)),'{}')into spec from unnest(array['original_serial','country','address','email','id_type','id_last4','arrived_from','next_destination','transport','vehicle_number','booking_reference','booking_source','male','female','children','arrival_time'])k;
  insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,customer_phone,room_number,guest_count,amount,received_amount,received_date,payment_method,guest_details,notes,created_by)
  values(p_request,'room',p_property,a,z,btrim(p_payload->>'customer_name'),left(coalesce(p_payload->>'customer_phone',''),24),btrim(p_payload->>'room_number'),(p_payload->>'guest_count')::integer,amount,paid_amount,case when paid_amount>0 then (p_payload->>'received_date')::date end,case when paid_amount>0 then p_payload->>'payment_method' end,spec,reason,actor)returning id into entity;
  result:=jsonb_build_object('id',entity,'record_type','historical_register_only','confirmed',true);after_value:=result;
 elsif p_action in('task_save','task_complete','service_next') then
  if p_action='task_save' and entity is null then
   rid:=(p_payload->>'room_id')::uuid;
   select * into r from public.bite_rooms where property_id=p_property and id=rid and active for update;
   if not found or not private.bite_can(p_property,'housekeeping') then raise exception 'Housekeeping room unavailable' using errcode='42501';end if;
   perform private.bite_ensure_cleaning(p_property,rid,(select x.id from public.bite_stays x where x.room_id=rid and x.status='in_house'),left(coalesce(p_payload->>'note',''),250));
   select * into task from public.bite_service_tasks where property_id=p_property and room_id=rid and kind='cleaning' and bite_service_tasks.status not in('completed','cancelled') order by created_at desc limit 1 for update;
   entity:=task.id;
  else select * into task from public.bite_service_tasks where property_id=p_property and id=entity for update;end if;
  if task.id is null then raise exception 'Current task unavailable';end if;
  before_value:=to_jsonb(task);
  if p_action='task_save' then
   if task.kind<>'cleaning' or role_name not in('owner','manager','housekeeping') then raise exception 'Housekeeping permission required';end if;
   if length(btrim(coalesce(p_payload->>'title',''))) not between 1 and 120 or p_payload->>'priority' not in('normal','high') then raise exception 'Enter task title and priority';end if;
   if task.status in('completed','cancelled') then raise exception 'Finished task is read only';end if;
   if task.assigned_to is not null and task.assigned_to<>actor and role_name not in('owner','manager') then raise exception 'Task belongs to another staff member';end if;
   if nullif(p_payload->>'assigned_to','')::uuid is distinct from task.assigned_to then
    if nullif(p_payload->>'assigned_to','') is null then
     if role_name not in('owner','manager') then raise exception 'Manager assigns staff';end if;
     update public.bite_service_tasks set assigned_to=null,status=case when bite_service_tasks.status='assigned' then 'requested' else bite_service_tasks.status end where id=task.id;
    else
     perform public.bite_property_command(p_property,'task_update',jsonb_build_object('id',task.id,'status',case when task.status in('requested','assigned') then 'assigned' else task.status end,'assigned_to',p_payload->>'assigned_to','note',p_payload->>'note'),md5(p_request::text||':assign')::uuid);
    end if;
   end if;
   update public.bite_service_tasks set owner_title=btrim(p_payload->>'title'),owner_priority=p_payload->>'priority',note=left(coalesce(p_payload->>'note',''),250),updated_at=now() where id=task.id;
  else
   status:=case when p_action='service_next' and task.kind='room_service' then case task.status when 'requested' then 'in_progress' when 'assigned' then 'in_progress' when 'in_progress' then 'ready' when 'ready' then 'completed' end
    when p_action='task_complete' and task.kind='cleaning' then case task.status when 'requested' then 'in_progress' when 'assigned' then 'in_progress' when 'in_progress' then 'completed' end end;
   if status is null then raise exception 'Task has no valid next step';end if;
   if task.kind='cleaning' and status='completed' then
    if p_payload->'checklist' is distinct from '{"bed":true,"bath":true,"amenities":true,"inspection":true}'::jsonb then raise exception 'Complete the cleaning checklist';end if;
    update public.bite_service_tasks set owner_checklist=p_payload->'checklist' where id=task.id;
   end if;
   perform public.bite_property_command(p_property,'task_update',jsonb_build_object('id',task.id,'status',status,'note',coalesce(p_payload->>'note',task.note)),md5(p_request::text||':task')::uuid);
  end if;
  after_value:=(select to_jsonb(x) from public.bite_service_tasks x where x.id=entity);result:=jsonb_build_object('id',entity,'confirmed',true);
 end if;
 if result is null then raise exception 'Operation did not produce a confirmed result';end if;
 insert into public.bite_property_commands(property_id,request_id,action,payload,result,created_by,created_at) values(p_property,p_request,'owner_pro_'||p_action,p_payload,result,actor,now());
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id) values(p_property,actor,'owner_pro_'||p_action,entity,p_request);
 insert into public.bite_owner_pro_hotel_events(property_id,entity_id,kind,reason,before_state,after_state,actor_id,request_id) values(p_property,coalesce(entity,fid),p_action,reason,before_value,coalesce(after_value,result),actor,p_request);
 return result;
end $fn$;
create function public.bite_owner_pro_hotel_command(p_property uuid,p_action text,p_payload jsonb,p_request uuid) returns jsonb
language sql security invoker set search_path='' as $fn$ select private.bite_owner_pro_hotel_command(p_property,p_action,p_payload,p_request) $fn$;
revoke all on function private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid),public.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid),public.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid) to authenticated;

-- Inherit the established workspace's field-level visibility. Extra metadata is
-- only attached under the same explicit capability and current membership.
create function private.bite_owner_pro_hotel_workspace(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
declare v jsonb;begin
 if auth.uid() is null or not private.bite_can(p_property,'membership') then raise exception 'Property access denied' using errcode='42501';end if;
 v:=private.bite_hotel_workspace(p_property);
 v:=v||jsonb_build_object('show_housekeeping',coalesce((select show_housekeeping from public.bite_property_ui_preferences where property_id=p_property),false),'assignment_members',coalesce(v->'task_members','[]'::jsonb),'server_time',now());
 if private.bite_can(p_property,'folios') then
  if not private.bite_can(p_property,'reservations') then
   v:=v||jsonb_build_object('stays',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'property_id',s.property_id,'room_id',s.room_id,'guest_id',s.guest_id,'group_id',s.group_id,'arrival',s.arrival,'departure',s.departure,'day_use',s.day_use,'status',s.status,'nightly_rate',s.nightly_rate,'room_tax_rate',s.room_tax_rate,'adults',s.adults,'children',s.children,'scheduled_arrival_at',s.scheduled_arrival_at,'expected_checkout_at',s.expected_checkout_at,'arrival_time',s.arrival_time,'owner_pro_version',s.owner_pro_version)),'[]') from public.bite_stays s where s.property_id=p_property));
  end if;
  if not private.bite_can(p_property,'guest_register') then
   v:=v||jsonb_build_object('guests',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'full_name',g.full_name)),'[]') from public.bite_guests g where g.property_id=p_property));
  end if;
  if not private.bite_can(p_property,'hotel_rooms') then
   v:=v||jsonb_build_object('rooms',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'number',r.number,'room_type',r.room_type,'active',r.active)),'[]') from public.bite_rooms r where r.property_id=p_property));
  end if;
  v:=v||jsonb_build_object('payers',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at),'[]') from public.bite_folio_payers x where property_id=p_property),
   'payer_allocations',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.bite_folio_payer_allocations x where property_id=p_property),
   'refund_links',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.bite_folio_refund_links x where property_id=p_property),
   'checkout_quotes',(select coalesce(jsonb_object_agg(s.id,private.bite_policy_quote(s.id,now())),'{}') from public.bite_stays s join public.bite_folios f on f.stay_id=s.id and f.property_id=s.property_id where s.property_id=p_property and s.status='in_house' and f.status='open' and f.checkout_policy is null));
 end if;
 if private.bite_property_role(p_property)in('owner','manager') and private.bite_can(p_property,'guest_register') then
  v:=v||jsonb_build_object('historical',(select coalesce(jsonb_agg(case when private.bite_can(p_property,'folios')then to_jsonb(h)else to_jsonb(h)-array['amount','received_amount','received_date','payment_method']end order by h.record_date desc),'[]')from public.bite_owner_historical_entries h where h.property_id=p_property and h.entry_kind='room'));
 end if;
 if private.bite_can(p_property,'guest_register') then
  v:=v||jsonb_build_object('owner_events',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]') from public.bite_owner_pro_hotel_events x where property_id=p_property and (kind in('book','guest_note','guest_edit','room_note','room_move','task_save','task_complete') or private.bite_can(p_property,'folios'))));
 end if;
 return v;
end $fn$;
create function public.bite_owner_pro_hotel_workspace(p_property uuid) returns jsonb language sql security invoker set search_path='' as $fn$ select private.bite_owner_pro_hotel_workspace(p_property) $fn$;
revoke all on function private.bite_owner_pro_hotel_workspace(uuid),public.bite_owner_pro_hotel_workspace(uuid) from public,anon,authenticated;
grant execute on function private.bite_owner_pro_hotel_workspace(uuid),public.bite_owner_pro_hotel_workspace(uuid) to authenticated;
notify pgrst,'reload schema';


-- Reviewed #13, exact source.
-- Review candidate. All four definitions change atomically after the recovery gate.
-- Preserve installed amendments and ACLs. Reject missing, duplicate or changed source anchors.
do $patch$
declare
 patch record;
 original text;
 updated text;
begin
 for patch in select * from (values
 ('private.bite_owner_pro_registration(uuid,uuid,jsonb,integer,integer,date)',
  $s$or (p_registration->>'transport' in('Car','Bike') and length(btrim(coalesce(p_registration->>'vehicle_number','')))<4)$s$,
  $s$or length(btrim(coalesce(p_registration->>'vehicle_number','')))>24$s$),
 ('private.bite_hotel_account_command_before_staff_permissions(uuid,text,jsonb,uuid)',
  $s$or(cfg->>'transport'in('Car','Bike')and length(trim(coalesce(cfg->>'vehicle_number','')))<4)$s$,
  $s$or(length(trim(coalesce(cfg->>'vehicle_number','')))>24)$s$),
 ('private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)',
  $s$if paid_amount>0 then insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,method,status,reference,created_by)$s$,
  $s$if paid_amount>0 then insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,method,status,reference,account_note,created_by)$s$),
 ('private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)',
  $s$left(coalesce(p_payload->'advance'->>'reference',''),100),actor);end if;$s$,
  $s$left(coalesce(p_payload->'advance'->>'reference',''),100),case when method='Cash' then '' else left(btrim(coalesce(p_payload->'advance'->>'account_note','')),80) end,actor);end if;$s$),
 ('public.bite_owner_pro_hotel_workspace(uuid)',
  $s$select private.bite_owner_pro_hotel_workspace(p_property)$s$,
  $s$select private.bite_owner_pro_hotel_workspace(p_property) || jsonb_build_object('named_checkin_receipts',true)$s$)
 ) as edits(signature,old_part,new_part)
 loop
  original:=pg_get_functiondef(patch.signature::regprocedure);
  if array_length(string_to_array(original,patch.old_part),1)<>2 or strpos(original,patch.new_part)>0 then
   raise exception 'Reviewed source changed for %',patch.signature;
  end if;
  updated:=replace(original,patch.old_part,patch.new_part);
  execute updated;
  if pg_get_functiondef(patch.signature::regprocedure) is distinct from updated then
   raise exception 'Unexpected definition after updating %',patch.signature;
  end if;
 end loop;
end
$patch$;

-- Reviewed #14, exact source, outer transaction delimiters removed.
-- P028 review candidate; apply only to disposable QA until production recovery is verified.
do $patch$
declare
 target regprocedure:='private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)'::regprocedure;
 definition text:=pg_get_functiondef(target);
 old_values text[]:=array[$a$   entity:=nullif(spec->>'stay_id','')::uuid;
   if entity is not null then$a$,$a$'booking_source',coalesce(p_payload->>'source','walk_in'),'compliance_note',left(coalesce(p_payload->>'notes',''),250)$a$,$a$expected_checkout_at,arrival_time,booking_source,compliance_note,registration,register_number)$a$,$a$coalesce(p_payload->>'source','walk_in'),left(coalesce(p_payload->>'notes',''),250),case when mode='checkin'$a$];
 new_values text[]:=array[$a$   entity:=nullif(spec->>'stay_id','')::uuid;
   if entity is null and p_payload->>'source'='external_booking' and length(btrim(coalesce(p_payload->>'booking_reference',''))) not between 3 and 120 then raise exception 'Record the external booking reference (3-120 characters)' using errcode='22023';end if;
   if entity is not null then$a$,$a$'booking_source',coalesce(p_payload->>'source','walk_in'),'booking_reference',case when p_payload->>'source'='external_booking' then btrim(p_payload->>'booking_reference') else '' end,'compliance_note',left(coalesce(p_payload->>'notes',''),250)$a$,$a$expected_checkout_at,arrival_time,booking_source,booking_reference,compliance_note,registration,register_number)$a$,$a$coalesce(p_payload->>'source','walk_in'),case when p_payload->>'source'='external_booking' then btrim(p_payload->>'booking_reference') else '' end,left(coalesce(p_payload->>'notes',''),250),case when mode='checkin'$a$];
 i integer;
begin
 if strpos(definition,new_values[1])>0 then
  for i in 1..4 loop if strpos(definition,new_values[i])=0 then raise exception 'Incomplete manual OTA patch';end if;end loop;
  return;
 end if;
 for i in 1..4 loop
  if length(definition)-length(replace(definition,old_values[i],''))<>length(old_values[i]) then raise exception 'Manual OTA patch anchor mismatch %',i;end if;
  definition:=replace(definition,old_values[i],new_values[i]);
 end loop;
 execute definition;
end;
$patch$;

-- Close all source ACLs before exposing the scope-bound subset.
REVOKE ALL ON TABLE public.bite_owner_historical_entries,public.bite_folio_payers,public.bite_folio_payer_allocations,public.bite_folio_refund_links,public.bite_owner_pro_hotel_events FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SEQUENCE public.bite_owner_pro_hotel_events_id_seq FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.bite_guest_document_command_before_staff_permissions(uuid,uuid,uuid,text,jsonb),
private.bite_guest_document_command(uuid,uuid,uuid,text,jsonb),
private.bite_document_access(text,boolean),
private.bite_guest_document_list(uuid,uuid),
private.bite_guest_document_read(uuid,uuid,uuid),
private.bite_owner_pro_stay_guard(),
private.bite_owner_pro_move_segments(uuid,uuid,numeric),
private.bite_owner_pro_hotel_quote(uuid,jsonb),
private.bite_owner_pro_registration(uuid,uuid,jsonb,integer,integer,date),
private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid),
private.bite_owner_pro_hotel_workspace(uuid),
public.bite_guest_document_command(uuid,uuid,uuid,text,jsonb),
public.bite_guest_document_list(uuid,uuid),
public.bite_guest_document_read(uuid,uuid,uuid),
public.bite_owner_pro_hotel_quote(uuid,jsonb),
public.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid),
public.bite_owner_pro_hotel_workspace(uuid),
public.bite_historical_room_overlap_guard() FROM PUBLIC,anon,authenticated,service_role;
-- Internal Professional calls use the very same canonical private contracts as
-- their original public wrappers, rather than the previously narrowed staging
-- browser adapters. No new role, session, table, or general-command grant.
DO $adapt$
DECLARE original text; target regprocedure;
BEGIN
 target:='private.bite_owner_pro_hotel_quote(uuid,jsonb)'::regprocedure;
 original:=pg_get_functiondef(target);
 IF array_length(string_to_array(original,'public.bite_reservation_quote('),1)<>2 THEN RAISE EXCEPTION 'Quote caller drift'; END IF;
 EXECUTE replace(original,'public.bite_reservation_quote(','private.bite_reservation_quote(');
 target:='private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)'::regprocedure;
 original:=pg_get_functiondef(target);
 IF strpos(original,'public.bite_property_command(')=0 OR strpos(original,'public.bite_front_desk_command(')=0 THEN RAISE EXCEPTION 'Hotel command caller drift'; END IF;
 EXECUTE replace(replace(original,'public.bite_property_command(','private.bite_hotel_account_command('),'public.bite_front_desk_command(','private.bite_front_desk_command(');
END $adapt$;
-- Empty private Storage bucket: official supported SQL bucket creation, 4 MiB.
-- No insertion of storage.objects metadata or real bytes through SQL.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES('bite-guest-documents','bite-guest-documents',false,4194304,ARRAY['image/jpeg','image/png','application/pdf']::text[]);
CREATE FUNCTION bite_partner_stage_private.website_document_storage_access(p_path text,p_upload boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
DECLARE prop uuid;
BEGIN
 IF auth.uid() IS NULL THEN RETURN false; END IF;
 SELECT d.property_id INTO prop FROM public.bite_guest_documents d WHERE d.object_path=p_path;
 IF prop IS NULL THEN RETURN false; END IF;
 BEGIN
  PERFORM bite_partner_stage_private.website_booking_scope(prop);
 EXCEPTION WHEN insufficient_privilege THEN RETURN false;
 END;
 RETURN private.bite_document_access(p_path,p_upload);
END $s$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_document_storage_access(text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_document_storage_access(text,boolean) TO authenticated;
-- Canonical operation-aware boundaries, scoped to the existing confirmed
-- staging Owner session. No ordinary SELECT, signed URL, listing or replacement.
CREATE POLICY guest_docs_anon_boundary ON storage.objects AS RESTRICTIVE FOR ALL TO anon
 USING (bucket_id<>'bite-guest-documents') WITH CHECK (bucket_id<>'bite-guest-documents');
CREATE POLICY guest_docs_insert ON storage.objects FOR INSERT TO authenticated
 WITH CHECK (bucket_id='bite-guest-documents' AND bite_partner_stage_private.website_document_storage_access(name,true) AND storage.allow_only_operation('object.upload'));
CREATE POLICY guest_docs_insert_boundary ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK (bucket_id<>'bite-guest-documents' OR (bite_partner_stage_private.website_document_storage_access(name,true) AND storage.allow_only_operation('object.upload')));
CREATE POLICY guest_docs_read ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id='bite-guest-documents' AND bite_partner_stage_private.website_document_storage_access(name,false) AND storage.allow_any_operation(ARRAY['object.delete','object.delete_many']));
CREATE POLICY guest_docs_read_boundary ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING (bucket_id<>'bite-guest-documents' OR (bite_partner_stage_private.website_document_storage_access(name,false) AND storage.allow_any_operation(ARRAY['object.delete','object.delete_many'])));
CREATE POLICY guest_docs_delete ON storage.objects FOR DELETE TO authenticated
 USING (bucket_id='bite-guest-documents' AND bite_partner_stage_private.website_document_storage_access(name,false) AND storage.allow_any_operation(ARRAY['object.delete','object.delete_many']));
CREATE POLICY guest_docs_delete_boundary ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING (bucket_id<>'bite-guest-documents' OR (bite_partner_stage_private.website_document_storage_access(name,false) AND storage.allow_any_operation(ARRAY['object.delete','object.delete_many'])));
CREATE POLICY guest_docs_no_replace ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING (bucket_id<>'bite-guest-documents') WITH CHECK (bucket_id<>'bite-guest-documents');
CREATE FUNCTION bite_partner_stage_private.website_document_command(p_property uuid,p_guest uuid,p_document uuid,p_action text,p_details jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 RETURN private.bite_guest_document_command(p_property,p_guest,p_document,p_action,p_details);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_document_list(p_property uuid,p_guest uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 RETURN private.bite_guest_document_list(p_property,p_guest);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_document_read(p_property uuid,p_guest uuid,p_document uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 RETURN private.bite_guest_document_read(p_property,p_guest,p_document);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_pro_hotel_quote(p_property uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR coalesce(p_payload->>'mode','reserve') NOT IN ('reserve','checkin') OR coalesce((p_payload->>'move')::boolean,false) THEN
  RAISE EXCEPTION 'Only scoped booking and check-in quote available' USING errcode='22023';
 END IF;
 RETURN private.bite_owner_pro_hotel_quote(p_property,p_payload);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_pro_hotel_command(p_property uuid,p_action text,p_payload jsonb,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 IF p_request IS NULL OR p_action IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR p_action NOT IN ('book','checkout') THEN
  RAISE EXCEPTION 'Only scoped Professional hotel booking and checkout available' USING errcode='42501';
 END IF;
 IF p_action='book' THEN
  IF jsonb_typeof(p_payload->'quote') IS DISTINCT FROM 'object' OR coalesce(p_payload->'quote'->>'mode','') NOT IN ('reserve','checkin')
  OR coalesce((p_payload->'quote'->>'move')::boolean,false)
  OR coalesce((p_payload->'advance'->>'amount')::numeric,0)<>0
  OR coalesce((p_payload->'security'->>'amount')::numeric,0)<>0 THEN
   RAISE EXCEPTION 'No advance/security/provider collection in this staged booking path' USING errcode='42501';
  END IF;
 ELSIF p_action='checkout' THEN
  -- Checkout can record an actual internal cash receipt in this isolated
  -- hotel ledger. No online/card, security return/application, credit or provider.
  IF coalesce((p_payload->>'upi')::numeric,0)<>0 OR coalesce((p_payload->>'card')::numeric,0)<>0
  OR coalesce((p_payload->>'apply_deposit')::boolean,false) OR coalesce((p_payload->>'deposit_returned')::boolean,false)
  OR coalesce((p_payload->>'allow_credit')::boolean,false) THEN
   RAISE EXCEPTION 'Only isolated cash or already settled checkout; provider/deposit/credit gated' USING errcode='42501';
  END IF;
 END IF;
 RETURN private.bite_owner_pro_hotel_command(p_property,p_action,p_payload,p_request);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_pro_hotel_workspace(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 RETURN private.bite_owner_pro_hotel_workspace(p_property)||jsonb_build_object('named_checkin_receipts',true);
END $s$;
CREATE OR REPLACE FUNCTION public.bite_guest_document_command(p_property uuid,p_guest uuid,p_document uuid,p_action text,p_details jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_document_command(p_property,p_guest,p_document,p_action,p_details) $s$;
CREATE OR REPLACE FUNCTION public.bite_guest_document_list(p_property uuid,p_guest uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_document_list(p_property,p_guest) $s$;
CREATE OR REPLACE FUNCTION public.bite_guest_document_read(p_property uuid,p_guest uuid,p_document uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_document_read(p_property,p_guest,p_document) $s$;
CREATE OR REPLACE FUNCTION public.bite_owner_pro_hotel_quote(p_property uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_pro_hotel_quote(p_property,p_payload) $s$;
CREATE OR REPLACE FUNCTION public.bite_owner_pro_hotel_command(p_property uuid,p_action text,p_payload jsonb,p_request uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_pro_hotel_command(p_property,p_action,p_payload,p_request) $s$;
CREATE OR REPLACE FUNCTION public.bite_owner_pro_hotel_workspace(p_property uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_pro_hotel_workspace(p_property) $s$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_document_command(uuid,uuid,uuid,text,jsonb),bite_partner_stage_private.website_document_list(uuid,uuid),bite_partner_stage_private.website_document_read(uuid,uuid,uuid),bite_partner_stage_private.website_pro_hotel_quote(uuid,jsonb),bite_partner_stage_private.website_pro_hotel_command(uuid,text,jsonb,uuid),bite_partner_stage_private.website_pro_hotel_workspace(uuid),
 public.bite_guest_document_command(uuid,uuid,uuid,text,jsonb),public.bite_guest_document_list(uuid,uuid),public.bite_guest_document_read(uuid,uuid,uuid),public.bite_owner_pro_hotel_quote(uuid,jsonb),public.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid),public.bite_owner_pro_hotel_workspace(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_document_command(uuid,uuid,uuid,text,jsonb),bite_partner_stage_private.website_document_list(uuid,uuid),bite_partner_stage_private.website_document_read(uuid,uuid,uuid),bite_partner_stage_private.website_pro_hotel_quote(uuid,jsonb),bite_partner_stage_private.website_pro_hotel_command(uuid,text,jsonb,uuid),bite_partner_stage_private.website_pro_hotel_workspace(uuid),
 public.bite_guest_document_command(uuid,uuid,uuid,text,jsonb),public.bite_guest_document_list(uuid,uuid),public.bite_guest_document_read(uuid,uuid,uuid),public.bite_owner_pro_hotel_quote(uuid,jsonb),public.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid),public.bite_owner_pro_hotel_workspace(uuid) TO authenticated;
-- New, rollback-only SQL behavior checks. No fake uploaded bytes/ready ID or money.
DO $verify$
DECLARE actor uuid; sid uuid; claims jsonb; pid uuid; rid uuid; gid uuid; stayid uuid; doc uuid:=gen_random_uuid(); wrong uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); d date:=(now() AT TIME ZONE 'Asia/Kolkata')::date; spec jsonb; quote jsonb; v jsonb; docs jsonb; path text; data jsonb;
BEGIN
 SELECT i.user_id,s.id INTO STRICT actor,sid FROM bite_partner_stage_private.website_owner_identity i
 JOIN LATERAL(SELECT a.id FROM auth.sessions a WHERE a.user_id=i.user_id AND (a.not_after IS NULL OR a.not_after>now()) ORDER BY a.created_at DESC LIMIT 1)s ON true;
 BEGIN
  claims:=jsonb_build_object('sub',actor::text,'role','authenticated','session_id',sid::text,'exp',floor(extract(epoch FROM now()+interval '5 minutes')));
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  PERFORM set_config('request.jwt.claim',claims::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT public.bite_create_property('ROLLBACK ONLY - hotel workflow','hotel',gen_random_uuid()) INTO pid;
  SELECT (public.bite_property_command(pid,'room_save',jsonb_build_object('number','QA-H1','room_type','QA Day Use','nightly_rate',100,'adults',2,'children',1),gen_random_uuid())->>'id')::uuid INTO rid;
  SELECT (public.bite_property_command(pid,'guest_save',jsonb_build_object('full_name','ROLLBACK ONLY','phone','0000000000','country','India','address','QA rollback address'),gen_random_uuid())->>'id')::uuid INTO gid;
  data:=jsonb_build_object('kind','masked_id','mime_type','image/png','byte_size',16,'redacted_confirmed',true);
  SELECT public.bite_guest_document_command(pid,gid,doc,'begin',data) INTO v;
  path:=v->>'object_path';
  IF v->>'status' IS DISTINCT FROM 'pending' OR path IS DISTINCT FROM pid::text||'/'||gid::text||'/'||doc::text||'.png' THEN RAISE EXCEPTION 'Pending doc contract failed'; END IF;
  IF NOT bite_partner_stage_private.website_document_storage_access(path,true) OR bite_partner_stage_private.website_document_storage_access(path||'.wrong',true) THEN RAISE EXCEPTION 'Scoped storage helper failed'; END IF;
  BEGIN PERFORM public.bite_guest_document_command(pid,gid,doc,'finish','{}'); RAISE EXCEPTION 'Missing actual object accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.bite_guest_document_read(pid,gid,doc); RAISE EXCEPTION 'Pending doc download allowed'; EXCEPTION WHEN no_data_found THEN NULL; END;
  SELECT public.bite_guest_document_list(pid,gid) INTO docs;
  IF jsonb_array_length(docs)<>1 OR docs->0->>'status' IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Document list incorrect'; END IF;
  BEGIN PERFORM public.bite_guest_document_list(wrong,gid); RAISE EXCEPTION 'Cross-property document access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  spec:=jsonb_build_object('mode','checkin','arrival',d,'departure',d+1,'arrival_time','12:00','departure_time','11:00','rooms',jsonb_build_array(jsonb_build_object('room_id',rid,'adults',1,'children',0,'nightly_rate',100)));
  SELECT public.bite_owner_pro_hotel_quote(pid,spec) INTO quote;
  BEGIN
   PERFORM public.bite_owner_pro_hotel_command(pid,'book',jsonb_build_object('guest_id',gid,'quote',spec,'quote_hash',quote->>'hash','registration',jsonb_build_object('male',1,'female',0,'children',0,'transport','Other','arrived_from','QA','next_destination','QA','id_front',doc,'id_back',wrong)),gen_random_uuid());
   RAISE EXCEPTION USING ERRCODE='BX004',MESSAGE='Missing verified ID accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Private ID%not verified%' THEN RAISE; END IF; END;
  -- Same-day use and actual manual OTA reference are new scenarios, not replay
  -- of previous ordinary overnight reservation PASS.
  spec:=jsonb_build_object('mode','reserve','arrival',d+2,'departure',d+2,'arrival_time','12:00','departure_time','15:00','rooms',jsonb_build_array(jsonb_build_object('room_id',rid,'adults',1,'children',0,'nightly_rate',100)));
  SELECT public.bite_owner_pro_hotel_quote(pid,spec) INTO quote;
  IF quote->>'day_use' IS DISTINCT FROM 'true' OR (quote->>'total')::numeric IS DISTINCT FROM 100::numeric THEN RAISE EXCEPTION 'Day-use quote failed'; END IF;
  BEGIN
   PERFORM public.bite_owner_pro_hotel_command(pid,'book',jsonb_build_object('guest_id',gid,'quote',spec,'quote_hash',quote->>'hash','source','external_booking'),gen_random_uuid());
   RAISE EXCEPTION USING ERRCODE='BX004',MESSAGE='Missing OTA reference accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  SELECT public.bite_owner_pro_hotel_command(pid,'book',jsonb_build_object('guest_id',gid,'quote',spec,'quote_hash',quote->>'hash','source','external_booking','booking_reference','QA-OTA-ROLLBACK'),req) INTO v;
  stayid:=(v->'stays'->0->>'id')::uuid;
  IF stayid IS NULL THEN RAISE EXCEPTION 'Day-use reservation not created'; END IF;
  SELECT public.bite_owner_pro_hotel_workspace(pid) INTO v;
  IF v->>'named_checkin_receipts' IS DISTINCT FROM 'true' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v->'stays') s WHERE s->>'id'=stayid::text AND s->>'day_use'='true' AND s->>'booking_reference'='QA-OTA-ROLLBACK') THEN RAISE EXCEPTION 'Professional workspace mismatch'; END IF;
  BEGIN PERFORM public.bite_owner_pro_hotel_command(pid,'checkout',jsonb_build_object('stay_ids',jsonb_build_array(stayid),'expected_balance',0,'cash',0),gen_random_uuid()); RAISE EXCEPTION USING ERRCODE='BX004',MESSAGE='Unarrived checkout accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.bite_owner_pro_hotel_command(pid,'checkout',jsonb_build_object('stay_ids',jsonb_build_array(stayid),'expected_balance',0,'upi',1),gen_random_uuid()); RAISE EXCEPTION 'Online checkout unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.bite_guest_document_command(pid,gid,doc,'forget','{}');
  IF public.bite_guest_document_list(pid,gid) IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Pending metadata cleanup failed'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_set(claims,'{session_id}',to_jsonb(wrong::text))::text,true);
  PERFORM set_config('request.jwt.claim',jsonb_set(claims,'{session_id}',to_jsonb(wrong::text))::text,true);
  BEGIN PERFORM public.bite_guest_document_list(pid,gid); RAISE EXCEPTION 'Wrong session document access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'SET LOCAL ROLE NONE';
  IF (SELECT count(*) FROM public.bite_stays WHERE property_id=pid AND id=stayid AND day_use AND status='reserved' AND booking_source='external_booking' AND booking_reference='QA-OTA-ROLLBACK')<>1 OR EXISTS(SELECT 1 FROM public.bite_folio_entries) OR EXISTS(SELECT 1 FROM storage.objects) THEN RAISE EXCEPTION 'Unexpected booking/storage/money state'; END IF;
  RAISE EXCEPTION USING ERRCODE='BX005',MESSAGE='Rollback-only Professional hotel and pending-ID checks succeeded';
 EXCEPTION WHEN SQLSTATE 'BX005' THEN NULL;
 END;
END $verify$;
DO $post$
DECLARE t text; role_name text; f text;
BEGIN
 IF EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_rooms)
 OR EXISTS(SELECT 1 FROM public.bite_stays) OR EXISTS(SELECT 1 FROM public.bite_guests)
 OR EXISTS(SELECT 1 FROM public.bite_guest_documents) OR EXISTS(SELECT 1 FROM public.bite_property_commands)
 OR EXISTS(SELECT 1 FROM public.bite_property_audit) OR EXISTS(SELECT 1 FROM public.bite_folio_entries)
 OR EXISTS(SELECT 1 FROM public.bite_owner_pro_hotel_events) OR EXISTS(SELECT 1 FROM storage.objects)
 OR (SELECT count(*) FROM storage.buckets WHERE id='bite-guest-documents' AND NOT public AND file_size_limit=4194304 AND allowed_mime_types=ARRAY['image/jpeg','image/png','application/pdf']::text[])<>1
 OR (SELECT count(*) FROM storage.buckets)<>1
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects')<>8
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='storage.objects'::regclass)
 OR has_schema_privilege('authenticated','private','USAGE')
 OR has_function_privilege('authenticated','public.bite_booking_with_deposit(uuid,text,jsonb,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_admin_property_directory_v1(text,text,integer)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric)','EXECUTE')
 THEN RAISE EXCEPTION 'Unexpected isolated hotel/document postcondition'; END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  FOREACH t IN ARRAY ARRAY['public.bite_owner_historical_entries','public.bite_folio_payers','public.bite_folio_payer_allocations','public.bite_folio_refund_links','public.bite_owner_pro_hotel_events','public.bite_guest_documents'] LOOP
   IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=t::regclass)
    OR has_table_privilege(role_name,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege(role_name,t,'SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Unsafe table ACL % %',role_name,t; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['private.bite_guest_document_command_before_staff_permissions(uuid,uuid,uuid,text,jsonb)','private.bite_guest_document_command(uuid,uuid,uuid,text,jsonb)','private.bite_document_access(text,boolean)','private.bite_guest_document_list(uuid,uuid)','private.bite_guest_document_read(uuid,uuid,uuid)','private.bite_owner_pro_stay_guard()','private.bite_owner_pro_move_segments(uuid,uuid,numeric)','private.bite_owner_pro_hotel_quote(uuid,jsonb)','private.bite_owner_pro_registration(uuid,uuid,jsonb,integer,integer,date)','private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)','private.bite_owner_pro_hotel_workspace(uuid)'] LOOP
   IF has_function_privilege(role_name,f,'EXECUTE') THEN RAISE EXCEPTION 'Unsafe private function ACL %',f; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['public.bite_guest_document_command(uuid,uuid,uuid,text,jsonb)','public.bite_guest_document_list(uuid,uuid)','public.bite_guest_document_read(uuid,uuid,uuid)','public.bite_owner_pro_hotel_quote(uuid,jsonb)','public.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)','public.bite_owner_pro_hotel_workspace(uuid)'] LOOP
   IF has_function_privilege(role_name,f,'EXECUTE') IS DISTINCT FROM (role_name='authenticated') THEN RAISE EXCEPTION 'Unsafe scoped public ACL %',f; END IF;
  END LOOP;
 END LOOP;
END $post$;
NOTIFY pgrst,'reload schema';
COMMIT;
