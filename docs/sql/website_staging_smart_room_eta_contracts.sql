-- Existing isolated website staging only. Lock #9, #10, #22 and minimal exact canonical restaurant prerequisites.
-- No production activation, food issuance, provider actions or new business rows. All new API roles remain locked until separate activation.
-- Baseline eaceb8968ad4854d5b942149193005cac267ff4c; Professional Restaurant 6f11a1593261c14beb49279c74b65c49f6c48f18; lock #9 b5362a7280de08149baafb6d47971a07fcbff770; #10 9bd0281a0667f7bf4b9cde026c6eae2719a44fd8; #22 ceb9283e2952912532fd2e0a1a73cf9e84a13462.
BEGIN;
SET LOCAL search_path=pg_catalog,public,extensions;
DO $pre$
DECLARE t text;
BEGIN
 IF EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_stays)
 OR EXISTS(SELECT 1 FROM public.bite_service_tasks) OR EXISTS(SELECT 1 FROM private.bite_room_guest_sessions)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets) OR EXISTS(SELECT 1 FROM bite_partner_stage_private.website_secondary_identity)
 OR EXISTS(SELECT 1 FROM public.platform_admins) OR EXISTS(SELECT 1 FROM public.bite_refund_jobs)
 OR (SELECT count(*) FROM public.restaurants)<>1
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname||'.'||p.proname=ANY(ARRAY['private.bite_owner_restaurant_read_scope','private.bite_owner_restaurant_assert','private.bite_owner_restaurant_begin','private.bite_owner_restaurant_finish','public.guard_pos_draft_identity','private.bite_owner_draft_guard','public.bite_owner_order_action_v1','public.bite_owner_order_signals_v1','public.bite_owner_restaurant_contract_v1','public.bite_room_charge_targets','private.bite_owner_room_snapshot_immutable','public.bite_owner_room_issue_v1','private.bite_guest_food_lock_v1','private.bite_guest_food_result_v1','private.bite_guest_food_create_v1','private.bite_guest_food_submit_v1','private.bite_guest_food_manual_authorize_v1','private.bite_guest_food_manual_stay_v1','private.bite_guest_food_manual_menu_v1','public.bite_guest_food_manual_menu_v1','private.bite_guest_food_manual_recover_v1','public.bite_guest_food_manual_recover_v1','private.bite_guest_food_manual_quote_v1','private.bite_guest_food_manual_submit_v1','public.bite_guest_food_manual_quote_v1','public.bite_guest_food_manual_submit_v1','private.bite_guest_food_status_v1','private.bite_guest_food_task_guard_v1','private.bite_guest_food_stay_guard_v1','private.bite_guest_food_staff_v1','private.bite_guest_food_queue_v1','public.bite_guest_food_submit_v1','public.bite_guest_food_status_v1','public.bite_guest_food_staff_v1','public.bite_guest_food_queue_v1','private.bite_guest_food_list_v1','public.bite_guest_food_list_v1','private.bite_guest_assistance_staff_allowed_v1','private.bite_guest_assistance_result_v1','private.bite_guest_assistance_create_v1','private.bite_guest_assistance_submit_v1','private.bite_guest_assistance_manual_v1','private.bite_guest_assistance_list_v1','private.bite_guest_assistance_guard_v1','private.bite_guest_assistance_staff_v1','private.bite_guest_assistance_queue_v1','private.bite_guest_assistance_close_v1','public.bite_guest_assistance_submit_v1','public.bite_guest_assistance_manual_v1','public.bite_guest_assistance_list_v1','public.bite_guest_assistance_staff_v1','public.bite_guest_assistance_queue_v1','private.bite_guest_assistance_assign_v1','public.bite_guest_assistance_assign_v1','public.bite_guest_service_inbox_v1','private.bite_adjust_preparation_v1','public.bite_owner_adjust_preparation_v1','private.bite_customer_preparation_projection_v1','public.bite_customer_preparation_v1']::text[]))
 OR (SELECT prosecdef FROM pg_proc WHERE oid='public.bite_owner_pro_hotel_workspace(uuid)'::regprocedure)
 OR strpos(pg_get_functiondef('public.bite_owner_pro_hotel_workspace(uuid)'::regprocedure),'bite_partner_stage_private.website_pro_hotel_workspace')=0
 THEN RAISE EXCEPTION 'Unexpected Smart Room or Restaurant staging state'; END IF;
 FOREACH t IN ARRAY ARRAY['public.bite_owner_restaurant_requests','public.bite_owner_restaurant_events','public.restaurant_pos_drafts','public.bite_owner_order_preparation','public.bite_owner_room_pos_snapshots','private.bite_guest_food_requests','private.bite_guest_assistance_requests']::text[] LOOP
  IF to_regclass(t) IS NOT NULL THEN RAISE EXCEPTION 'New contract table unexpectedly exists'; END IF;
 END LOOP;
END $pre$;
create table public.bite_owner_restaurant_requests (
 restaurant_id uuid not null references public.restaurants(id),
 request_id uuid not null,
 property_id uuid not null references public.bite_properties(id),
 actor_id uuid not null references auth.users(id),
 kind text not null,
 payload jsonb not null,
 result jsonb,
 transaction_id bigint not null default txid_current(),
 created_at timestamptz not null default now(),
 primary key(restaurant_id,request_id),
 check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=131072)
);
create table public.bite_owner_restaurant_events (
 id uuid primary key default gen_random_uuid(),
 restaurant_id uuid not null references public.restaurants(id),
 property_id uuid not null references public.bite_properties(id),
 request_id uuid not null,
 actor_id uuid not null references auth.users(id),
 event text not null,
 entity_id uuid,
 details jsonb not null default '{}',
 created_at timestamptz not null default now(),
 foreign key(restaurant_id,request_id) references public.bite_owner_restaurant_requests(restaurant_id,request_id)
);
alter table public.bite_owner_restaurant_requests enable row level security;
alter table public.bite_owner_restaurant_events enable row level security;
revoke all on public.bite_owner_restaurant_requests,public.bite_owner_restaurant_events from public,anon,authenticated;
grant select on public.bite_owner_restaurant_requests,public.bite_owner_restaurant_events to authenticated;
grant all on public.bite_owner_restaurant_requests,public.bite_owner_restaurant_events to service_role;
-- New property-bearing rows require the active property/outlet intersection,
-- even if a legacy restaurant Owner helper alone would otherwise return true.
create function private.bite_owner_restaurant_read_scope(p_restaurant uuid,p_property uuid)returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.is_platform_admin()
 and public.has_restaurant_role(p_restaurant,array['owner','manager','staff'])
 and exists(select 1 from public.bite_property_outlets o join public.bite_property_members m on m.property_id=o.property_id
  where o.property_id=p_property and o.restaurant_id=p_restaurant and m.user_id=auth.uid() and m.active)
$$;
revoke all on function private.bite_owner_restaurant_read_scope(uuid,uuid)from public,anon,authenticated;
grant execute on function private.bite_owner_restaurant_read_scope(uuid,uuid)to authenticated;
create policy owner_restaurant_request_read on public.bite_owner_restaurant_requests for select to authenticated
 using(private.bite_owner_restaurant_read_scope(restaurant_id,property_id) and actor_id=auth.uid() and public.has_restaurant_role(restaurant_id,array['owner','manager','staff']) and private.bite_restaurant_staff_can(restaurant_id,'restaurant_pos'));
create policy owner_restaurant_event_read on public.bite_owner_restaurant_events for select to authenticated
 using(private.bite_owner_restaurant_read_scope(restaurant_id,property_id) and public.has_restaurant_role(restaurant_id,array['owner']) and private.bite_restaurant_staff_can(restaurant_id,'reporting'));

create function private.bite_owner_restaurant_assert(p_restaurant uuid,p_property uuid,p_permission text,p_capability text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.is_platform_admin() or not public.has_restaurant_role(p_restaurant,array['owner','manager','staff']) then
  raise exception 'Restaurant team access required' using errcode='42501';
 end if;
 -- Same property lock as access changes/module and closing commands. A stale UI
 -- cannot retain a permission through a concurrent revocation.
 perform 1 from public.bite_properties p join public.bite_property_outlets o on o.property_id=p.id
 join public.bite_property_members m on m.property_id=p.id and m.user_id=auth.uid() and m.active
 where p.id=p_property and o.restaurant_id=p_restaurant for update of p;
 if not found or not public.has_restaurant_role(p_restaurant,array['owner','manager','staff']) or not private.bite_restaurant_staff_can(p_restaurant,p_permission)
 or not private.bite_outlet_enabled(p_restaurant,p_capability) then
  raise exception 'This property, outlet, or operation is not permitted' using errcode='42501';
 end if;
end $$;
revoke all on function private.bite_owner_restaurant_assert(uuid,uuid,text,text) from public,anon,authenticated;

create function private.bite_owner_restaurant_begin(p_restaurant uuid,p_property uuid,p_request uuid,p_kind text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.bite_owner_restaurant_requests;
begin
 if p_request is null or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Request identity and details required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('bite-owner-request:'||p_restaurant::text||':'||p_request::text,0));
 select * into r from public.bite_owner_restaurant_requests where restaurant_id=p_restaurant and request_id=p_request for update;
 if found then
  if r.actor_id<>auth.uid() or r.property_id<>p_property or r.kind<>p_kind or r.payload<>p_payload then raise exception 'Request identity reused with different details' using errcode='23505';end if;
  if r.result is null then raise exception 'Request still pending; reconcile before retry' using errcode='40001';end if;
  return r.result;
 end if;
 insert into public.bite_owner_restaurant_requests(restaurant_id,request_id,property_id,actor_id,kind,payload)
 values(p_restaurant,p_request,p_property,auth.uid(),p_kind,p_payload);
 perform set_config('bite.owner_restaurant_request',p_request::text,true);
 return null;
end $$;
create function private.bite_owner_restaurant_finish(p_restaurant uuid,p_property uuid,p_request uuid,p_kind text,p_entity uuid,p_result jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 update public.bite_owner_restaurant_requests set result=p_result where restaurant_id=p_restaurant and request_id=p_request and actor_id=auth.uid() and transaction_id=txid_current() and result is null;
 if not found then raise exception 'Mutation request scope changed' using errcode='40001';end if;
 insert into public.bite_owner_restaurant_events(restaurant_id,property_id,request_id,actor_id,event,entity_id,details)
 values(p_restaurant,p_property,p_request,auth.uid(),p_kind,p_entity,p_result);
 return p_result;
end $$;
revoke all on function private.bite_owner_restaurant_begin(uuid,uuid,uuid,text,jsonb),private.bite_owner_restaurant_finish(uuid,uuid,uuid,text,uuid,jsonb) from public,anon,authenticated;

-- Legacy rows preserve current visibility. Owner-only items must also be denied
-- by public reads and trusted quotes, not merely hidden in the new presentation.

CREATE TABLE "public"."restaurant_pos_drafts" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "created_by" uuid NOT NULL,
  "payload" jsonb NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE OR REPLACE FUNCTION public.guard_pos_draft_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if new.restaurant_id is distinct from old.restaurant_id or new.created_by is distinct from old.created_by then
  raise exception 'POS draft owner and restaurant cannot change' using errcode='42501';
 end if;
 new.updated_at=now();
 return new;
end; $function$;
ALTER TABLE "public"."restaurant_pos_drafts" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_pos_drafts" ALTER COLUMN "payload" SET DEFAULT '{}'::jsonb;
ALTER TABLE "public"."restaurant_pos_drafts" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_pos_drafts" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_pos_drafts" ADD CONSTRAINT "restaurant_pos_drafts_object" CHECK (jsonb_typeof(payload) = 'object'::text);
ALTER TABLE "public"."restaurant_pos_drafts" ADD CONSTRAINT "restaurant_pos_drafts_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_pos_drafts" ADD CONSTRAINT "restaurant_pos_drafts_size" CHECK (octet_length(payload::text) <= 65536);
CREATE INDEX restaurant_pos_drafts_owner_recent ON public.restaurant_pos_drafts USING btree (restaurant_id, created_by, updated_at DESC);
ALTER TABLE "public"."restaurant_pos_drafts" ADD CONSTRAINT "restaurant_pos_drafts_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_pos_drafts" ADD CONSTRAINT "restaurant_pos_drafts_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_pos_drafts FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('pos_entry');
CREATE TRIGGER guard_pos_draft_identity_trigger BEFORE UPDATE ON restaurant_pos_drafts FOR EACH ROW EXECUTE FUNCTION guard_pos_draft_identity();
ALTER TABLE "public"."restaurant_pos_drafts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "POS owner creates own drafts" ON "public"."restaurant_pos_drafts" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((created_by = ( SELECT auth.uid() AS uid)) AND has_restaurant_role(restaurant_id, ARRAY['owner'::text])));
CREATE POLICY "POS owner deletes own drafts" ON "public"."restaurant_pos_drafts" AS PERMISSIVE FOR DELETE TO "authenticated" USING (((created_by = ( SELECT auth.uid() AS uid)) AND has_restaurant_role(restaurant_id, ARRAY['owner'::text])));
CREATE POLICY "POS owner edits own drafts" ON "public"."restaurant_pos_drafts" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((created_by = ( SELECT auth.uid() AS uid)) AND has_restaurant_role(restaurant_id, ARRAY['owner'::text]))) WITH CHECK (((created_by = ( SELECT auth.uid() AS uid)) AND has_restaurant_role(restaurant_id, ARRAY['owner'::text])));
CREATE POLICY "POS owner reads own drafts" ON "public"."restaurant_pos_drafts" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((created_by = ( SELECT auth.uid() AS uid)) AND has_restaurant_role(restaurant_id, ARRAY['owner'::text])));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_pos_drafts" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'restaurant_pos'::text));
CREATE POLICY "property_staff_draft_delete" ON "public"."restaurant_pos_drafts" AS PERMISSIVE FOR DELETE TO "authenticated" USING (((created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM bite_property_outlets o
  WHERE ((o.restaurant_id = restaurant_pos_drafts.restaurant_id) AND private.bite_can(o.property_id, 'restaurant_pos'::text))))));
CREATE POLICY "property_staff_draft_insert" ON "public"."restaurant_pos_drafts" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM bite_property_outlets o
  WHERE ((o.restaurant_id = restaurant_pos_drafts.restaurant_id) AND private.bite_can(o.property_id, 'restaurant_pos'::text))))));
CREATE POLICY "property_staff_draft_select" ON "public"."restaurant_pos_drafts" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM bite_property_outlets o
  WHERE ((o.restaurant_id = restaurant_pos_drafts.restaurant_id) AND private.bite_can(o.property_id, 'restaurant_pos'::text))))));
CREATE POLICY "property_staff_draft_update" ON "public"."restaurant_pos_drafts" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM bite_property_outlets o
  WHERE ((o.restaurant_id = restaurant_pos_drafts.restaurant_id) AND private.bite_can(o.property_id, 'restaurant_pos'::text)))))) WITH CHECK (((created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM bite_property_outlets o
  WHERE ((o.restaurant_id = restaurant_pos_drafts.restaurant_id) AND private.bite_can(o.property_id, 'restaurant_pos'::text))))));
alter table public.restaurant_pos_drafts
 add column owner_revision bigint not null default 0,
 add column owner_status text not null default 'held' check(owner_status in('held','void','merged','issued')),
 add column owner_issued_order_id uuid references public.orders(id);
create function private.bite_owner_draft_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare authorized boolean;
begin
 select exists(select 1 from public.bite_owner_restaurant_requests r where r.restaurant_id=old.restaurant_id
  and r.request_id::text=current_setting('bite.owner_restaurant_request',true) and r.actor_id=auth.uid()
  and r.transaction_id=txid_current() and r.result is null) into authorized;
 if not authorized and old.owner_status<>'held' then raise exception 'Closed draft history cannot be changed' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;
 if not authorized and (new.owner_status<>old.owner_status or new.owner_issued_order_id is distinct from old.owner_issued_order_id) then
  raise exception 'Draft transitions require the guarded command' using errcode='42501';end if;
 new.owner_revision:=old.owner_revision+1;
 return new;
end $$;
revoke all on function private.bite_owner_draft_guard() from public,anon,authenticated;
create trigger bite_owner_draft_guard before update or delete on public.restaurant_pos_drafts for each row execute function private.bite_owner_draft_guard();


create table public.bite_owner_order_preparation (
 order_id uuid primary key references public.orders(id),restaurant_id uuid not null references public.restaurants(id),
 eta_minutes smallint check(eta_minutes between 5 and 120),internal_note text not null default '' check(length(internal_note)<=500),receiver_name text,
 updated_by uuid not null references auth.users(id),updated_at timestamptz not null default now()
);

ALTER TABLE public.bite_owner_order_preparation ENABLE ROW LEVEL SECURITY;
create policy owner_order_preparation_read on public.bite_owner_order_preparation for select to authenticated
 using(public.has_restaurant_role(restaurant_id,array['owner','manager','staff']) and private.bite_restaurant_staff_can(restaurant_id,'online_food_orders'));
create function public.bite_owner_order_action_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb;o public.orders;oid uuid;target text;note text;eta integer;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'orders_manage','online_food_orders');
 if not public.has_restaurant_role(p_restaurant_id,array['owner']) then raise exception 'Restaurant Owner must review online orders' using errcode='42501';end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'online.'||p_action,p_payload);if prior is not null then return prior;end if;
 oid:=(p_payload->>'id')::uuid;
 select * into o from public.orders where id=oid and restaurant_id=p_restaurant_id and channel='Own Platform' and not is_demo for update;
 if not found or o.status is distinct from p_payload->>'status' then raise exception 'Order status changed; reload before continuing' using errcode='40001';end if;
 note:=left(btrim(coalesce(p_payload->>'note','')),500);
 if p_action='accept' then
  if o.status not in('Received','Accepted') or not exists(select 1 from public.order_financials where order_id=oid and restaurant_id=p_restaurant_id and channel='Own Platform' and payment_status='paid' and not is_demo) then raise exception 'Verified paid incoming order required';end if;
  eta:=(p_payload->>'eta')::integer;if eta is null or eta not between 5 and 120 then raise exception 'Choose 5–120 minutes';end if;
  if o.status='Received' then update public.orders set status='Accepted',status_note='Owner accepted paid order' where id=oid;end if;
  update public.orders set status='Preparing',status_note=coalesce(nullif(note,''),'Preparation started') where id=oid;
  insert into public.bite_owner_order_preparation(order_id,restaurant_id,eta_minutes,internal_note,updated_by)values(oid,p_restaurant_id,eta,note,auth.uid())
  on conflict(order_id)do update set eta_minutes=excluded.eta_minutes,internal_note=excluded.internal_note,updated_by=excluded.updated_by,updated_at=now();
 elsif p_action='ready' then
  if o.status<>'Preparing' then raise exception 'Order is not preparing';end if;
  update public.orders set status='Ready',status_note='Items and packing checked' where id=oid;
 elsif p_action='handover' then
  if o.status<>'Ready' or p_payload->>'confirmed' is distinct from 'yes' or length(btrim(coalesce(p_payload->>'receiver','')))<2 then raise exception 'Verify the receiver and ready order';end if;
  -- Existing trigger enforces a real unexpired delivery handoff for delivery.
  update public.orders set status='Handed Over',status_note='Handed to '||left(btrim(p_payload->>'receiver'),80) where id=oid;
  if o.delivery_type is distinct from 'delivery' then update public.orders set status='Completed',status_note='Pickup receiver verified by Owner' where id=oid;end if;
  insert into public.bite_owner_order_preparation(order_id,restaurant_id,internal_note,receiver_name,updated_by)values(oid,p_restaurant_id,note,left(btrim(p_payload->>'receiver'),80),auth.uid())
  on conflict(order_id)do update set receiver_name=excluded.receiver_name,updated_by=excluded.updated_by,updated_at=now();
 elsif p_action='cancel' then
  if o.status not in('Received','Accepted','Preparing','Ready') or length(note)<3 then raise exception 'Active order and cancellation reason required';end if;
  target:=case when o.status='Received' then 'Rejected' else 'Cancelled' end;
  update public.orders set status=target,status_note=left(note,250) where id=oid;
  -- Existing trusted cancellation/refund trigger alone creates the provider job.
 else raise exception 'Unknown online order action';end if;
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'online.'||p_action,oid,
 jsonb_build_object('id',oid,'status',(select status from public.orders where id=oid)));
end $$;
revoke all on function public.bite_owner_order_action_v1(uuid,uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.bite_owner_order_action_v1(uuid,uuid,uuid,text,jsonb) to authenticated;


create function public.bite_owner_order_signals_v1(p_restaurant_id uuid,p_property_id uuid,p_order_ids uuid[])returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'orders_manage','online_food_orders');
 if p_order_ids is null or cardinality(p_order_ids)>10000 then raise exception 'A bounded order list is required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('order_id',o.id,'payment_confirmed',coalesce(f.payment_status='paid' and not f.is_demo,false))order by o.id)
 from public.orders o left join public.order_financials f on f.order_id=o.id and f.restaurant_id=o.restaurant_id
 where o.restaurant_id=p_restaurant_id and o.id=any(p_order_ids) and o.channel='Own Platform' and not o.is_demo),'[]'::jsonb);
end $$;
revoke all on function public.bite_owner_order_signals_v1(uuid,uuid,uuid[])from public,anon;
grant execute on function public.bite_owner_order_signals_v1(uuid,uuid,uuid[])to authenticated;

create function public.bite_owner_restaurant_contract_v1(p_restaurant_id uuid,p_property_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.has_restaurant_role(p_restaurant_id,array['owner','manager','staff']) or not exists(select 1 from public.bite_property_outlets o join public.bite_property_members m on m.property_id=o.property_id where o.property_id=p_property_id and o.restaurant_id=p_restaurant_id and m.user_id=auth.uid() and m.active) then raise exception 'Verified restaurant/property membership required' using errcode='42501';end if;
 return jsonb_build_object('version',1,'atomic_pos',true,'menu_channels',true,'draft_commands',true,'refund_review',true,'review_drafts',true,'order_preparation',true,'order_signals',true);
end $$;
revoke all on function public.bite_owner_restaurant_contract_v1(uuid,uuid) from public,anon;
grant execute on function public.bite_owner_restaurant_contract_v1(uuid,uuid) to authenticated;

-- Immutable server-priced options attached to the ORIGINAL canonical room POS.
-- The existing room_pos command alone creates its sale and folio food source.

CREATE OR REPLACE FUNCTION public.bite_room_charge_targets(p_property uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select private.bite_room_charge_targets(p_property)$function$;
create table public.bite_owner_room_pos_snapshots (
 order_id uuid primary key references public.orders(id),restaurant_id uuid not null references public.restaurants(id),property_id uuid not null references public.bite_properties(id),
 request_id uuid not null,folio_id uuid not null,room_id uuid,stay_id uuid,quote jsonb not null,
 discount_amount numeric(14,2) not null default 0,discount_reason text,created_at timestamptz not null default now(),
 foreign key(restaurant_id,request_id) references public.bite_owner_restaurant_requests(restaurant_id,request_id)
);
alter table public.bite_owner_room_pos_snapshots enable row level security;
revoke all on public.bite_owner_room_pos_snapshots from public,anon,authenticated;
grant select on public.bite_owner_room_pos_snapshots to authenticated;
grant insert,select on public.bite_owner_room_pos_snapshots to service_role;
create policy owner_room_snapshot_read on public.bite_owner_room_pos_snapshots for select to authenticated
 using(private.bite_owner_restaurant_read_scope(restaurant_id,property_id) and public.has_restaurant_role(restaurant_id,array['owner','manager','staff']) and private.bite_restaurant_staff_can(restaurant_id,'restaurant_pos'));
create function private.bite_owner_room_snapshot_immutable()returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Issued room item snapshots are immutable' using errcode='23514';end $$;
revoke all on function private.bite_owner_room_snapshot_immutable()from public,anon,authenticated;
create trigger owner_room_snapshot_immutable before update or delete on public.bite_owner_room_pos_snapshots for each row execute function private.bite_owner_room_snapshot_immutable();
create function public.bite_owner_room_issue_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb;q jsonb;target jsonb;items jsonb;result jsonb;ord uuid;discount numeric;draftrow public.restaurant_pos_drafts;draftid uuid;stock jsonb;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'room_charge','charge_to_room');
 if p_payload->>'service' is null or p_payload->>'service' not in('room-service','dine-in','takeaway') then raise exception 'Choose a valid food service';end if;
 if not private.bite_outlet_enabled(p_restaurant_id,case p_payload->>'service' when 'room-service' then 'room_service' when 'dine-in' then 'dine_in' else 'takeaway' end) then raise exception 'Food service is disabled' using errcode='42501';end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'room.issue',p_payload);if prior is not null then return prior;end if;
 select x into target from jsonb_array_elements(public.bite_room_charge_targets(p_property_id)) x where x->>'folio_id'=p_payload->>'folio_id';
 if target is null then raise exception 'Choose a verified occupied room and guest';end if;
 draftid:=nullif(p_payload->>'draft_id','')::uuid;
 if draftid is not null then
  select * into draftrow from public.restaurant_pos_drafts where id=draftid and restaurant_id=p_restaurant_id and created_by=auth.uid() for update;
  if not found or draftrow.owner_status<>'held' or draftrow.owner_revision is distinct from (p_payload->>'draft_revision')::bigint then raise exception 'Held bill changed' using errcode='40001';end if;
 end if;
 perform 1 from public.menu_items where restaurant_id=p_restaurant_id and id in(select (x->>'menu_item_id')::uuid from jsonb_array_elements(p_payload->'lines')x) order by id for share;
 perform 1 from public.menu_option_groups where restaurant_id=p_restaurant_id order by id for share;
 perform 1 from public.menu_option_choices where restaurant_id=p_restaurant_id order by id for share;
 q:=private.bite_owner_menu_quote(p_restaurant_id,p_payload->'lines',case when p_payload->>'service'='room-service' then 'room' else 'pos' end);
 if p_payload->>'quote_token' is distinct from md5(q::text) then raise exception 'Prices or options changed; review again' using errcode='40001';end if;
 discount:=coalesce((p_payload->>'discount_amount')::numeric,0);
 if discount<0 or discount>=(q->>'food_subtotal')::numeric or discount<>round(discount,2) then raise exception 'Invalid room food discount';end if;
 select jsonb_agg(jsonb_build_object('name',(l->>'item_name')||coalesce((select ' · '||string_agg(o->>'name',', ')from jsonb_array_elements(l->'options')o),'')||case when coalesce(l->>'note','')<>'' then ' · '||(l->>'note') else '' end,'quantity',(l->>'quantity')::numeric,'unit_price',(l->>'unit_price')::numeric))into items from jsonb_array_elements(q->'lines')l;
 result:=public.bite_property_command(p_property_id,'room_pos',jsonb_build_object('folio_id',p_payload->>'folio_id','restaurant_id',p_restaurant_id,'items',items,'channel','POS - Counter','fulfilment',case when p_payload->>'service'='room-service' then 'room_service' else 'served' end,'service_note',left(coalesce(p_payload->>'note',''),250),'discount',discount,'discount_reason',coalesce(p_payload->>'discount_reason','')),p_request_id);
 ord:=(result->>'order_id')::uuid;if ord is null then raise exception 'Canonical room order identity missing';end if;
 insert into public.bite_owner_room_pos_snapshots(order_id,restaurant_id,property_id,request_id,folio_id,room_id,stay_id,quote,discount_amount,discount_reason)
 values(ord,p_restaurant_id,p_property_id,p_request_id,(p_payload->>'folio_id')::uuid,nullif(target->>'room_id','')::uuid,nullif(target->>'stay_id','')::uuid,q,discount,p_payload->>'discount_reason');
 if to_regprocedure('private.owner_consume_recipe_order(uuid,uuid)') is not null then execute 'select private.owner_consume_recipe_order($1,$2)' into stock using ord,auth.uid();else stock:=jsonb_build_object('status','not_configured');end if;
 if draftid is not null then update public.restaurant_pos_drafts set owner_status='issued',owner_issued_order_id=ord where id=draftid;end if;
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'room.issue',ord,result||jsonb_build_object('stock',stock,'order_id',ord,'quote_token',md5(q::text),'total',(q->>'food_subtotal')::numeric-discount,'folio_id',p_payload->>'folio_id'));
end $$;
revoke all on function public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)from public,anon;
grant execute on function public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)to authenticated;

-- STAGING ONLY. Depends on smart_room_active_stay_candidate.sql.
-- Existing service_tasks row is the durable pending request, not a sale.
-- Use the canonical room POS engine only at explicit fulfillment.

create table if not exists private.bite_guest_food_requests(
 task_id uuid primary key references public.bite_service_tasks(id),
 property_id uuid not null,stay_id uuid not null,room_id uuid not null,
 restaurant_id uuid not null references public.restaurants(id),
 request_key uuid not null,issue_key uuid not null unique default gen_random_uuid(),
 recorded_by uuid references auth.users(id),
 lines jsonb not null,quote jsonb not null,quote_token text not null,
 phase text not null default 'requested' check(phase in('requested','in_progress','ready','completed','cancelled')),
 assignee uuid references auth.users(id),order_id uuid unique references public.orders(id),
 rejection_reason text,created_at timestamptz not null default now(),
 unique(stay_id,request_key),
 foreign key(property_id,stay_id) references public.bite_stays(property_id,id),
 foreign key(property_id,room_id) references public.bite_rooms(property_id,id),
 check((phase='completed')=(order_id is not null))
);
alter table private.bite_guest_food_requests enable row level security;
revoke all on private.bite_guest_food_requests from public,anon,authenticated;

-- Shared property lock serializes request, canonical checkout and room move.
create or replace function private.bite_guest_food_lock_v1(p_token text)
returns private.bite_room_guest_sessions language plpgsql security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 perform 1 from public.bite_properties where id=g.property_id for update;
 g:=private.bite_room_guest_assert_v1(p_token);
 return g;
end $fn$;
create or replace function private.bite_guest_food_result_v1(p_task uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select jsonb_build_object('id',t.id,'status',t.status,'items',g.quote->'lines',
 'quoted_total',g.quote->'food_subtotal','posted',g.order_id is not null and t.status='completed',
 'reason',g.rejection_reason,'created_at',g.created_at)
 from private.bite_guest_food_requests g join public.bite_service_tasks t on t.id=g.task_id where t.id=p_task
$fn$;

create or replace function private.bite_guest_food_create_v1(p_property uuid,p_stay uuid,p_room uuid,p_restaurant uuid,p_request uuid,p_lines jsonb,p_quote_token text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare prior private.bite_guest_food_requests;q jsonb;tid uuid:=gen_random_uuid();
begin
 if p_request is null then raise exception 'Request key required' using errcode='22023';end if;
 select * into prior from private.bite_guest_food_requests where stay_id=p_stay and request_key=p_request;
 if found then
  if prior.recorded_by is distinct from p_actor or prior.restaurant_id is distinct from p_restaurant or prior.lines is distinct from p_lines or prior.quote_token is distinct from p_quote_token then
   raise exception 'Request key reused with different details' using errcode='23505';end if;
  return private.bite_guest_food_result_v1(prior.task_id);
 end if;
 if (select count(*) from private.bite_guest_food_requests where stay_id=p_stay and phase in('requested','in_progress','ready'))>=10 then
  raise exception 'Review outstanding requests with reception first' using errcode='22023';end if;
 -- Verify own-outlet scope before acquiring any menu lock.
 q:=private.bite_room_food_quote_scoped_v1(p_property,p_restaurant,p_lines);
 perform 1 from public.menu_items where restaurant_id=p_restaurant and id in(select (l->>'menu_item_id')::uuid from jsonb_array_elements(p_lines) l) order by id for share;
 perform 1 from public.menu_option_groups where restaurant_id=p_restaurant order by id for share;
 perform 1 from public.menu_option_choices where restaurant_id=p_restaurant order by id for share;
 q:=private.bite_room_food_quote_scoped_v1(p_property,p_restaurant,p_lines);
 if p_quote_token is distinct from q->>'quote_token' or coalesce((q->>'food_subtotal')::numeric,0)<=0 then
  raise exception 'Review current food price before requesting' using errcode='40001';end if;
 insert into public.bite_service_tasks(id,property_id,kind,room_id,stay_id,status,note,owner_title)
 values(tid,p_property,'room_service',p_room,p_stay,'requested','','Guest food request');
 insert into private.bite_guest_food_requests(task_id,property_id,stay_id,room_id,restaurant_id,request_key,lines,quote,quote_token,recorded_by)
 values(tid,p_property,p_stay,p_room,p_restaurant,p_request,p_lines,q,p_quote_token,p_actor);
 if p_actor is not null then
  insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)values(p_property,p_actor,'guest_food_manual_recorded',tid,p_request);
 end if;
 return private.bite_guest_food_result_v1(tid);
end $fn$;
create or replace function private.bite_guest_food_submit_v1(p_token text,p_restaurant uuid,p_request uuid,p_lines jsonb,p_quote_token text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_guest_food_lock_v1(p_token);
 return private.bite_guest_food_create_v1(g.property_id,g.stay_id,g.room_id,p_restaurant,p_request,p_lines,p_quote_token,null);
end $fn$;

-- Manual reception intake uses an authenticated, scoped active stay, never a
-- fabricated or rotated guest token. It shares the pending task and posting path.
create or replace function private.bite_guest_food_manual_authorize_v1(p_property uuid)
returns void language plpgsql stable security definer set search_path='' as $fn$
begin
 if auth.uid() is null or coalesce(private.bite_property_role(p_property),'') not in('owner','manager','receptionist')
 or not coalesce(private.bite_can(p_property,'hotel_rooms'),false)
 or not (coalesce(private.bite_staff_can(p_property,'checkin'),false) or coalesce(private.bite_staff_can(p_property,'stay_manage'),false)) then
  raise exception 'Reception permission required' using errcode='42501';end if;
end $fn$;
revoke all on function private.bite_guest_food_manual_authorize_v1(uuid) from public,anon,authenticated;

create or replace function private.bite_guest_food_manual_stay_v1(p_property uuid,p_stay uuid)
returns public.bite_stays language plpgsql stable security definer set search_path='' as $fn$
declare s public.bite_stays;
begin
 perform private.bite_guest_food_manual_authorize_v1(p_property);
 select * into s from public.bite_stays where property_id=p_property and id=p_stay and status='in_house';
 if not found or not exists(select 1 from public.bite_rooms where property_id=p_property and id=s.room_id and active)
 or not exists(select 1 from public.bite_folios where property_id=p_property and stay_id=s.id and status='open') then
  raise exception 'Active stay required' using errcode='42501';end if;
 return s;
end $fn$;

-- Read-only scoped menu: no guest token, no bill, no stock movement.
create or replace function private.bite_guest_food_manual_menu_v1(p_property uuid,p_stay uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare s public.bite_stays;
begin
 s:=private.bite_guest_food_manual_stay_v1(p_property,p_stay);
 return jsonb_build_object('outlets',private.bite_room_food_outlets_v1(s.property_id));
end $fn$;
create or replace function public.bite_guest_food_manual_menu_v1(p_property uuid,p_stay uuid)
returns jsonb language sql stable security definer set search_path='' as $manual$select private.bite_guest_food_manual_menu_v1(p_property,p_stay)$manual$;
revoke all on function private.bite_guest_food_manual_menu_v1(uuid,uuid),public.bite_guest_food_manual_menu_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bite_guest_food_manual_menu_v1(uuid,uuid) to authenticated;

-- Resolve an ambiguous response by the original recorder and request key.
-- Closed stays remain readable to that still-authorized recorder; no reopening or mutation.
create or replace function private.bite_guest_food_manual_recover_v1(p_property uuid,p_stay uuid,p_request uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare tid uuid;
begin
 perform private.bite_guest_food_manual_authorize_v1(p_property);
 select task_id into tid from private.bite_guest_food_requests
 where property_id=p_property and stay_id=p_stay and request_key=p_request and recorded_by=auth.uid();
 if not found then return null;end if;
 return private.bite_guest_food_result_v1(tid);
end $fn$;
create or replace function public.bite_guest_food_manual_recover_v1(p_property uuid,p_stay uuid,p_request uuid)
returns jsonb language sql stable security definer set search_path='' as $manual$select private.bite_guest_food_manual_recover_v1(p_property,p_stay,p_request)$manual$;
revoke all on function private.bite_guest_food_manual_recover_v1(uuid,uuid,uuid),public.bite_guest_food_manual_recover_v1(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bite_guest_food_manual_recover_v1(uuid,uuid,uuid) to authenticated;

create or replace function private.bite_guest_food_manual_quote_v1(p_property uuid,p_stay uuid,p_restaurant uuid,p_lines jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare s public.bite_stays;
begin
 s:=private.bite_guest_food_manual_stay_v1(p_property,p_stay);
 return private.bite_room_food_quote_scoped_v1(s.property_id,p_restaurant,p_lines);
end $fn$;

create or replace function private.bite_guest_food_manual_submit_v1(p_property uuid,p_stay uuid,p_restaurant uuid,p_request uuid,p_lines jsonb,p_quote_token text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare s public.bite_stays;
begin
 s:=private.bite_guest_food_manual_stay_v1(p_property,p_stay);
 perform 1 from public.bite_properties where id=p_property for update;
 s:=private.bite_guest_food_manual_stay_v1(p_property,p_stay);
 return private.bite_guest_food_create_v1(s.property_id,s.id,s.room_id,p_restaurant,p_request,p_lines,p_quote_token,auth.uid());
end $fn$;

create or replace function public.bite_guest_food_manual_quote_v1(p_property uuid,p_stay uuid,p_restaurant uuid,p_lines jsonb)
returns jsonb language sql stable security definer set search_path='' as $manual$select private.bite_guest_food_manual_quote_v1(p_property,p_stay,p_restaurant,p_lines)$manual$;
create or replace function public.bite_guest_food_manual_submit_v1(p_property uuid,p_stay uuid,p_restaurant uuid,p_request uuid,p_lines jsonb,p_quote_token text)
returns jsonb language sql security definer set search_path='' as $manual$select private.bite_guest_food_manual_submit_v1(p_property,p_stay,p_restaurant,p_request,p_lines,p_quote_token)$manual$;
revoke all on function private.bite_guest_food_create_v1(uuid,uuid,uuid,uuid,uuid,jsonb,text,uuid),private.bite_guest_food_manual_stay_v1(uuid,uuid),private.bite_guest_food_manual_quote_v1(uuid,uuid,uuid,jsonb),private.bite_guest_food_manual_submit_v1(uuid,uuid,uuid,uuid,jsonb,text) from public,anon,authenticated;
revoke all on function public.bite_guest_food_manual_quote_v1(uuid,uuid,uuid,jsonb),public.bite_guest_food_manual_submit_v1(uuid,uuid,uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.bite_guest_food_manual_quote_v1(uuid,uuid,uuid,jsonb),public.bite_guest_food_manual_submit_v1(uuid,uuid,uuid,uuid,jsonb,text) to authenticated;


create or replace function private.bite_guest_food_status_v1(p_token text,p_task uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 if not exists(select 1 from private.bite_guest_food_requests where task_id=p_task and property_id=g.property_id and stay_id=g.stay_id) then
  raise exception 'Guest request unavailable' using errcode='42501';end if;
 return private.bite_guest_food_result_v1(p_task);
end $fn$;

-- Prevent legacy service_next from completing a guest food task without sale.
-- Existing staff-created room orders and their reversal path are unchanged.
create or replace function private.bite_guest_food_task_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare g private.bite_guest_food_requests;
begin
 select * into g from private.bite_guest_food_requests where task_id=old.id;
 if not found then return new;end if;
 if new.property_id is distinct from old.property_id or new.stay_id is distinct from old.stay_id or new.room_id is distinct from old.room_id or new.kind is distinct from old.kind then
  raise exception 'Guest food request identity is immutable';end if;
 if g.order_id is not null and new.order_id=g.order_id and new.status='cancelled' and exists(select 1 from public.orders where id=g.order_id and status='Cancelled') then return new;end if;
 if new.status is distinct from g.phase or new.assigned_to is distinct from g.assignee or new.order_id is distinct from g.order_id then
  raise exception 'Use the guest food request action; no direct completion' using errcode='42501';end if;
 return new;
end $fn$;
drop trigger if exists bite_guest_food_task_guard_v1 on public.bite_service_tasks;
create trigger bite_guest_food_task_guard_v1 before update on public.bite_service_tasks for each row execute function private.bite_guest_food_task_guard_v1();

-- Prevent orphaned food requests even if a different hotel UI attempts move or
-- checkout. Resolve/reject the request first; no silent reassignment or charge.
create or replace function private.bite_guest_food_stay_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if (new.room_id is distinct from old.room_id or new.status<>'in_house') and exists(
  select 1 from private.bite_guest_food_requests where stay_id=old.id and phase in('requested','in_progress','ready')) then
  raise exception 'Resolve outstanding guest food requests before checkout or room move' using errcode='23514';end if;
 return new;
end $fn$;
drop trigger if exists bite_guest_food_stay_guard_v1 on public.bite_stays;
create trigger bite_guest_food_stay_guard_v1 before update of room_id,status on public.bite_stays for each row execute function private.bite_guest_food_stay_guard_v1();

create or replace function private.bite_guest_food_staff_v1(p_property uuid,p_task uuid,p_action text,p_expected text,p_reason text default '')
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare g private.bite_guest_food_requests;t public.bite_service_tasks;s public.bite_stays;f public.bite_folios;role_name text;next_phase text;result jsonb;ord uuid;removed integer;actor uuid:=auth.uid();
begin
 if actor is null then raise exception 'Room service permission required' using errcode='42501';end if;
 perform 1 from public.bite_properties where id=p_property for update;
 role_name:=private.bite_property_role(p_property);
 if not found or not private.bite_can(p_property,'room_service') or not private.bite_staff_can(p_property,'room_service_work') then
  raise exception 'Room service permission required' using errcode='42501';end if;
 select * into g from private.bite_guest_food_requests where task_id=p_task and property_id=p_property for update;
 if not found then raise exception 'Guest request unavailable' using errcode='42501';end if;
 select * into strict t from public.bite_service_tasks where id=g.task_id and property_id=p_property for update;
 if not public.has_restaurant_role(g.restaurant_id,array['owner','manager','staff']) then raise exception 'Restaurant team permission required' using errcode='42501';end if;
 if g.assignee is not null and g.assignee<>actor and role_name not in('owner','manager') then raise exception 'Task belongs to another staff member' using errcode='42501';end if;
 next_phase:=case p_action when 'accept' then 'in_progress' when 'ready' then 'ready' when 'fulfill' then 'completed' when 'reject' then 'cancelled' end;
 if next_phase is null then raise exception 'Unknown room food action' using errcode='22023';end if;
 if t.status=next_phase then return private.bite_guest_food_result_v1(g.task_id);end if;
 if t.status is distinct from p_expected or g.phase is distinct from t.status or t.status in('completed','cancelled') then
  raise exception 'Request changed; reload its current status' using errcode='40001';end if;
 if not ((p_action='accept' and t.status='requested') or (p_action='ready' and t.status='in_progress') or (p_action='fulfill' and t.status='ready') or (p_action='reject' and t.status in('requested','in_progress','ready'))) then
  raise exception 'Invalid guest food transition' using errcode='22023';end if;
 if p_action='reject' and length(btrim(coalesce(p_reason,''))) not between 3 and 250 then raise exception 'Enter a rejection reason';end if;
 if p_action<>'reject' then
  select * into s from public.bite_stays where id=g.stay_id and property_id=p_property and room_id=g.room_id and status='in_house' for update;
  if not found then raise exception 'Active stay required';end if;
  select * into f from public.bite_folios where stay_id=s.id and property_id=p_property and status='open' for update;
  if not found then raise exception 'Open folio required';end if;
 end if;
 if p_action='fulfill' then
  -- Canonical engine independently checks charge permission, quote, stock,
  -- open folio and idempotency. It rolls back on any downstream error.
  result:=public.bite_owner_room_issue_v1(g.restaurant_id,p_property,g.issue_key,jsonb_build_object(
    'folio_id',f.id,'service','room-service','lines',g.lines,'quote_token',g.quote_token,
    'discount_amount','0.00','discount_reason','','note','Guest food fulfillment'));
  ord:=(result->>'order_id')::uuid;
  if ord is null or not exists(select 1 from public.bite_owner_room_pos_snapshots where order_id=ord and request_id=g.issue_key and property_id=p_property and stay_id=g.stay_id and folio_id=f.id) then
   raise exception 'Canonical fulfillment identity missing';end if;
  -- POS creates a service task in this transaction. It has not been exposed
  -- to any client. Keep the original pending task identity, not a duplicate.
  delete from public.bite_service_tasks where order_id=ord and property_id=p_property and stay_id=g.stay_id and room_id=g.room_id and id<>g.task_id and kind='room_service';
  get diagnostics removed=row_count;
  if removed<>1 then raise exception 'Canonical task link missing';end if;
 end if;
 update private.bite_guest_food_requests set phase=next_phase,assignee=coalesce(g.assignee,actor),
  order_id=ord,rejection_reason=case when p_action='reject' then btrim(p_reason) else null end where task_id=g.task_id;
 update public.bite_service_tasks set status=next_phase,assigned_to=coalesce(g.assignee,actor),order_id=ord,updated_at=clock_timestamp() where id=g.task_id;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)values(p_property,actor,'guest_food_'||p_action,g.task_id,gen_random_uuid());
 return private.bite_guest_food_result_v1(g.task_id);
end $fn$;

-- Bounded read contract for the existing Owner service queue.
create or replace function private.bite_guest_food_queue_v1(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 if auth.uid() is null or not private.bite_can(p_property,'room_service') or not private.bite_staff_can(p_property,'room_service_work') then raise exception 'Room service permission required' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(row_data order by created_at),'[]'::jsonb) from(
 select private.bite_guest_food_result_v1(g.task_id)||jsonb_build_object('room_number',r.number) row_data,g.created_at
 from private.bite_guest_food_requests g join public.bite_service_tasks t on t.id=g.task_id join public.bite_rooms r on r.id=g.room_id and r.property_id=g.property_id
 where g.property_id=p_property and t.status in('requested','in_progress','ready') and public.has_restaurant_role(g.restaurant_id,array['owner','manager','staff'])
 and (g.assignee is null or g.assignee=auth.uid() or private.bite_property_role(p_property) in('owner','manager'))
 order by g.created_at limit 100) z);
end $fn$;

create or replace function public.bite_guest_food_submit_v1(p_token text,p_restaurant uuid,p_request uuid,p_lines jsonb,p_quote_token text)
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_food_submit_v1(p_token,p_restaurant,p_request,p_lines,p_quote_token)$$;
create or replace function public.bite_guest_food_status_v1(p_token text,p_task uuid)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_guest_food_status_v1(p_token,p_task)$$;
create or replace function public.bite_guest_food_staff_v1(p_property uuid,p_task uuid,p_action text,p_expected text,p_reason text default '')
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_food_staff_v1(p_property,p_task,p_action,p_expected,p_reason)$$;
create or replace function public.bite_guest_food_queue_v1(p_property uuid)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_guest_food_queue_v1(p_property)$$;
revoke all on function private.bite_guest_food_lock_v1(text),private.bite_guest_food_result_v1(uuid),private.bite_guest_food_submit_v1(text,uuid,uuid,jsonb,text),private.bite_guest_food_status_v1(text,uuid),private.bite_guest_food_staff_v1(uuid,uuid,text,text,text),private.bite_guest_food_queue_v1(uuid),private.bite_guest_food_task_guard_v1(),private.bite_guest_food_stay_guard_v1() from public,anon,authenticated;
revoke all on function public.bite_guest_food_submit_v1(text,uuid,uuid,jsonb,text),public.bite_guest_food_status_v1(text,uuid),public.bite_guest_food_staff_v1(uuid,uuid,text,text,text),public.bite_guest_food_queue_v1(uuid) from public,anon,authenticated;
grant execute on function public.bite_guest_food_submit_v1(text,uuid,uuid,jsonb,text),public.bite_guest_food_status_v1(text,uuid) to anon,authenticated;
grant execute on function public.bite_guest_food_staff_v1(uuid,uuid,text,text,text),public.bite_guest_food_queue_v1(uuid) to authenticated;
-- The guest can recover a lost submission response from its own stay only.
create or replace function private.bite_guest_food_list_v1(p_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 return (select coalesce(jsonb_agg(row_data order by created_at desc),'[]'::jsonb) from(
 select private.bite_guest_food_result_v1(q.task_id)||jsonb_build_object('request_key',q.request_key) row_data,q.created_at
 from private.bite_guest_food_requests q where q.property_id=g.property_id and q.stay_id=g.stay_id
 order by q.created_at desc,q.task_id limit 100) z);
end $fn$;
create or replace function public.bite_guest_food_list_v1(p_token text)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_guest_food_list_v1(p_token)$$;
revoke all on function private.bite_guest_food_list_v1(text),public.bite_guest_food_list_v1(text) from public,anon,authenticated;
grant execute on function public.bite_guest_food_list_v1(text) to anon,authenticated;

-- STAGING ONLY: complimentary guest assistance uses the existing service-task
-- identity. It never calls POS, creates folio entries, payments or stock.

alter table public.bite_service_tasks drop constraint if exists bite_service_tasks_kind_check;
alter table public.bite_service_tasks add constraint bite_service_tasks_kind_check check(kind in('cleaning','room_service','guest_assistance'));
create table if not exists private.bite_guest_assistance_requests(
 task_id uuid primary key references public.bite_service_tasks(id),
 property_id uuid not null,stay_id uuid not null,room_id uuid not null,
 request_key uuid not null,service text not null check(service in('water','assistance','housekeeping','checkout')),
 phase text not null default 'requested' check(phase in('requested','in_progress','completed','cancelled')),
 assignee uuid references auth.users(id),note text not null check(length(note)<=250),resolution text,
 created_at timestamptz not null default now(),unique(stay_id,request_key),
 foreign key(property_id,stay_id) references public.bite_stays(property_id,id),
 foreign key(property_id,room_id) references public.bite_rooms(property_id,id)
);
alter table private.bite_guest_assistance_requests enable row level security;
revoke all on private.bite_guest_assistance_requests from public,anon,authenticated;

create or replace function private.bite_guest_assistance_staff_allowed_v1(p_property uuid,p_service text)
returns boolean language plpgsql stable security definer set search_path='' as $fn$
declare r text:=private.bite_property_role(p_property);
begin
 if auth.uid() is null or r is null or not private.bite_can(p_property,'hotel_rooms') then return false;end if;
 if p_service='checkout' then return r in('owner','manager','receptionist') and private.bite_can(p_property,'folios') and private.bite_staff_can(p_property,'checkout');end if;
 if p_service='housekeeping' then return r in('owner','manager','housekeeping') and private.bite_can(p_property,'housekeeping') and private.bite_staff_can(p_property,'housekeeping_work');end if;
 if p_service not in('water','assistance') then return false;end if;
 return (r in('owner','manager','receptionist') and (private.bite_staff_can(p_property,'checkin') or private.bite_staff_can(p_property,'stay_manage') or private.bite_staff_can(p_property,'guest_entry')))
  or (r='housekeeping' and private.bite_can(p_property,'housekeeping') and private.bite_staff_can(p_property,'housekeeping_work'));
end $fn$;
create or replace function private.bite_guest_assistance_result_v1(p_task uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select jsonb_build_object('id',q.task_id,'service',q.service,'status',q.phase,'note',q.note,
 'resolution',q.resolution,'posted',false,'created_at',q.created_at,
 'overdue',q.phase in('requested','in_progress') and q.created_at<now()-interval '15 minutes')
 from private.bite_guest_assistance_requests q where q.task_id=p_task
$fn$;

-- Called only by a token-authorized or staff-authorized entry point. Both
-- paths share request identity and the same property lock/canonical queue.
create or replace function private.bite_guest_assistance_create_v1(p_property uuid,p_stay uuid,p_request uuid,p_service text,p_note text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare p public.bite_properties;s public.bite_stays;old_req private.bite_guest_assistance_requests;tid uuid:=gen_random_uuid();note_value text:=btrim(coalesce(p_note,''));
begin
 if p_request is null or p_service is null or p_service not in('water','assistance','housekeeping','checkout') or length(note_value)>250 then raise exception 'Invalid guest service request' using errcode='22023';end if;
 select * into p from public.bite_properties where id=p_property for update;
 if not found or p.business_type not in('hotel','hybrid') or not 'hotel_rooms'=any(p.capabilities) then raise exception 'Guest service unavailable' using errcode='42501';end if;
 select * into s from public.bite_stays where id=p_stay and property_id=p_property and status='in_house' for update;
 if not found or not exists(select 1 from public.bite_folios where property_id=p_property and stay_id=p_stay and status='open') then raise exception 'Active stay required' using errcode='42501';end if;
 select * into old_req from private.bite_guest_assistance_requests where stay_id=p_stay and request_key=p_request;
 if found then
  if old_req.service<>p_service or old_req.note<>note_value then raise exception 'Request key reused with different details' using errcode='23505';end if;
  return private.bite_guest_assistance_result_v1(old_req.task_id);
 end if;
 if p_service='housekeeping' and (not 'housekeeping'=any(p.capabilities) or not coalesce((select show_housekeeping from public.bite_property_ui_preferences where property_id=p_property),false)) then raise exception 'Housekeeping service disabled' using errcode='42501';end if;
 if (select count(*) from private.bite_guest_assistance_requests where stay_id=p_stay and phase in('requested','in_progress'))>=10 then raise exception 'Review outstanding service requests with reception first';end if;
 insert into public.bite_service_tasks(id,property_id,kind,room_id,stay_id,status,note,created_by,owner_title)
 values(tid,p_property,'guest_assistance',s.room_id,s.id,'requested',note_value,p_actor,'Guest '||p_service||' request');
 insert into private.bite_guest_assistance_requests(task_id,property_id,stay_id,room_id,request_key,service,note)
 values(tid,p_property,p_stay,s.room_id,p_request,p_service,note_value);
 return private.bite_guest_assistance_result_v1(tid);
end $fn$;
create or replace function private.bite_guest_assistance_submit_v1(p_token text,p_request uuid,p_service text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_guest_food_lock_v1(p_token);
 return private.bite_guest_assistance_create_v1(g.property_id,g.stay_id,p_request,p_service,p_note,null);
end $fn$;
create or replace function private.bite_guest_assistance_manual_v1(p_property uuid,p_stay uuid,p_request uuid,p_service text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
begin
 perform 1 from public.bite_properties where id=p_property for update;
 if auth.uid() is null or private.bite_property_role(p_property) not in('owner','manager','receptionist') or not private.bite_can(p_property,'hotel_rooms')
 or not (private.bite_staff_can(p_property,'checkin') or private.bite_staff_can(p_property,'stay_manage') or private.bite_staff_can(p_property,'guest_entry')) then raise exception 'Reception permission required' using errcode='42501';end if;
 return private.bite_guest_assistance_create_v1(p_property,p_stay,p_request,p_service,p_note,auth.uid());
end $fn$;
create or replace function private.bite_guest_assistance_list_v1(p_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 return (select coalesce(jsonb_agg(row_data order by created_at desc),'[]'::jsonb) from(
 select private.bite_guest_assistance_result_v1(q.task_id)||jsonb_build_object('request_key',q.request_key) row_data,q.created_at
 from private.bite_guest_assistance_requests q where q.property_id=g.property_id and q.stay_id=g.stay_id order by q.created_at desc,q.task_id limit 100) z);
end $fn$;

create or replace function private.bite_guest_assistance_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare q private.bite_guest_assistance_requests;
begin
 select * into q from private.bite_guest_assistance_requests where task_id=old.id;
 if not found then return new;end if;
 if new.kind<>'guest_assistance' or new.property_id is distinct from old.property_id or new.stay_id is distinct from old.stay_id
 or new.room_id is distinct from old.room_id or new.order_id is not null or new.status is distinct from q.phase or new.assigned_to is distinct from q.assignee then
  raise exception 'Use the complimentary guest-service action' using errcode='42501';end if;
 return new;
end $fn$;
drop trigger if exists bite_guest_assistance_guard_v1 on public.bite_service_tasks;
create trigger bite_guest_assistance_guard_v1 before update on public.bite_service_tasks for each row execute function private.bite_guest_assistance_guard_v1();

create or replace function private.bite_guest_assistance_staff_v1(p_property uuid,p_task uuid,p_action text,p_expected text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare q private.bite_guest_assistance_requests;phase_next text;actor uuid:=auth.uid();r text;
begin
 perform 1 from public.bite_properties where id=p_property for update;
 select * into q from private.bite_guest_assistance_requests where property_id=p_property and task_id=p_task for update;
 if not found or not private.bite_guest_assistance_staff_allowed_v1(p_property,q.service) then raise exception 'Guest service permission required' using errcode='42501';end if;
 r:=private.bite_property_role(p_property);
 if q.assignee is not null and q.assignee<>actor and r not in('owner','manager') then raise exception 'Task belongs to another staff member' using errcode='42501';end if;
 phase_next:=case p_action when 'accept' then 'in_progress' when 'complete' then 'completed' when 'reject' then 'cancelled' end;
 if phase_next is null then raise exception 'Unknown guest service action';end if;
 if q.phase=phase_next then return private.bite_guest_assistance_result_v1(q.task_id);end if;
 if q.phase is distinct from p_expected or q.phase not in('requested','in_progress') then raise exception 'Request changed; reload current status' using errcode='40001';end if;
 if not ((p_action='accept' and q.phase='requested') or (p_action='complete' and q.phase='in_progress' and q.service<>'checkout') or p_action='reject') then
  raise exception 'Checkout request requires actual reception checkout; invalid service transition';end if;
 if p_action='reject' and length(btrim(coalesce(p_reason,''))) not between 3 and 250 then raise exception 'Enter a rejection reason';end if;
 update private.bite_guest_assistance_requests set phase=phase_next,assignee=coalesce(q.assignee,actor),
 resolution=case when p_action='reject' then btrim(p_reason) else null end where task_id=q.task_id;
 update public.bite_service_tasks set status=phase_next,assigned_to=coalesce(q.assignee,actor),updated_at=clock_timestamp() where id=q.task_id;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)values(p_property,actor,'guest_service_'||p_action,q.task_id,gen_random_uuid());
 return private.bite_guest_assistance_result_v1(q.task_id);
end $fn$;
create or replace function private.bite_guest_assistance_queue_v1(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 if auth.uid() is null or not private.bite_can(p_property,'hotel_rooms') then raise exception 'Guest service permission required' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(row_data order by created_at),'[]'::jsonb) from(
 select private.bite_guest_assistance_result_v1(q.task_id)||jsonb_build_object('room_number',r.number,'assigned_to',q.assignee,'stay_id',case when q.service='checkout' then q.stay_id else null end) row_data,q.created_at
 from private.bite_guest_assistance_requests q join public.bite_rooms r on r.id=q.room_id and r.property_id=q.property_id
 where q.property_id=p_property and q.phase in('requested','in_progress') and private.bite_guest_assistance_staff_allowed_v1(p_property,q.service)
 and (q.assignee is null or q.assignee=auth.uid() or private.bite_property_role(p_property) in('owner','manager'))
 order by q.created_at limit 100) z);
end $fn$;

-- Free requests cannot keep a room occupied or close a folio. On actual
-- checkout, resolve checkout assistance; other outstanding requests end.
-- On transfer, close requests for the old room, never silently move them.
create or replace function private.bite_guest_assistance_close_v1()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare q private.bite_guest_assistance_requests;next_phase text;
begin
 if new.room_id is not distinct from old.room_id and new.status='in_house' then return new;end if;
 for q in select * from private.bite_guest_assistance_requests where stay_id=old.id and phase in('requested','in_progress') for update loop
  next_phase:=case when new.status='checked_out' and q.service='checkout' then 'completed' else 'cancelled' end;
  update private.bite_guest_assistance_requests set phase=next_phase,resolution=case when next_phase='completed' then 'Reception completed checkout' else 'Stay or room changed' end where task_id=q.task_id;
  update public.bite_service_tasks set status=next_phase,updated_at=clock_timestamp() where id=q.task_id;
 end loop;
 return new;
end $fn$;
drop trigger if exists bite_guest_assistance_close_v1 on public.bite_stays;
create trigger bite_guest_assistance_close_v1 after update of room_id,status on public.bite_stays for each row execute function private.bite_guest_assistance_close_v1();

create or replace function public.bite_guest_assistance_submit_v1(p_token text,p_request uuid,p_service text,p_note text)
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_assistance_submit_v1(p_token,p_request,p_service,p_note)$$;
create or replace function public.bite_guest_assistance_manual_v1(p_property uuid,p_stay uuid,p_request uuid,p_service text,p_note text)
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_assistance_manual_v1(p_property,p_stay,p_request,p_service,p_note)$$;
create or replace function public.bite_guest_assistance_list_v1(p_token text)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_guest_assistance_list_v1(p_token)$$;
create or replace function public.bite_guest_assistance_staff_v1(p_property uuid,p_task uuid,p_action text,p_expected text,p_reason text)
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_assistance_staff_v1(p_property,p_task,p_action,p_expected,p_reason)$$;
create or replace function public.bite_guest_assistance_queue_v1(p_property uuid)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_guest_assistance_queue_v1(p_property)$$;
revoke all on function private.bite_guest_assistance_staff_allowed_v1(uuid,text),private.bite_guest_assistance_result_v1(uuid),private.bite_guest_assistance_create_v1(uuid,uuid,uuid,text,text,uuid),private.bite_guest_assistance_submit_v1(text,uuid,text,text),private.bite_guest_assistance_manual_v1(uuid,uuid,uuid,text,text),private.bite_guest_assistance_list_v1(text),private.bite_guest_assistance_staff_v1(uuid,uuid,text,text,text),private.bite_guest_assistance_queue_v1(uuid),private.bite_guest_assistance_guard_v1(),private.bite_guest_assistance_close_v1() from public,anon,authenticated;
revoke all on function public.bite_guest_assistance_submit_v1(text,uuid,text,text),public.bite_guest_assistance_manual_v1(uuid,uuid,uuid,text,text),public.bite_guest_assistance_list_v1(text),public.bite_guest_assistance_staff_v1(uuid,uuid,text,text,text),public.bite_guest_assistance_queue_v1(uuid) from public,anon,authenticated;
grant execute on function public.bite_guest_assistance_submit_v1(text,uuid,text,text),public.bite_guest_assistance_list_v1(text) to anon,authenticated;
grant execute on function public.bite_guest_assistance_manual_v1(uuid,uuid,uuid,text,text),public.bite_guest_assistance_staff_v1(uuid,uuid,text,text,text),public.bite_guest_assistance_queue_v1(uuid) to authenticated;
-- Explicit pre-accept assignment by an authorized manager/owner.
create or replace function private.bite_guest_assistance_assign_v1(p_property uuid,p_task uuid,p_target uuid,p_expected text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare q private.bite_guest_assistance_requests;role_name text;actor uuid:=auth.uid();
begin
 perform 1 from public.bite_properties where id=p_property for update;
 role_name:=private.bite_property_role(p_property);
 if actor is null or role_name is null or role_name not in('owner','manager') then raise exception 'Guest service assignment denied' using errcode='42501';end if;
 select * into q from private.bite_guest_assistance_requests where property_id=p_property and task_id=p_task for update;
 if not found or not private.bite_guest_assistance_staff_allowed_v1(p_property,q.service) or q.service='checkout' then raise exception 'Guest service assignment denied' using errcode='42501';end if;
 if q.phase<>'requested' or p_expected is distinct from 'requested' then raise exception 'Request changed; reload current status' using errcode='40001';end if;
 if not exists(select 1 from public.bite_property_members m
 join public.bite_properties p on p.id=m.property_id
 left join public.bite_property_staff_permissions sp on sp.property_id=m.property_id and sp.user_id=m.user_id
 where m.property_id=p_property and m.user_id=p_target and m.active and m.role='housekeeping'
 and array['hotel_rooms','housekeeping']::text[] <@ p.capabilities
 and array['hotel_rooms','housekeeping','housekeeping_work']::text[] <@ coalesce(sp.permissions,private.bite_staff_defaults(m.role))) then
  raise exception 'Selected staff cannot handle this service' using errcode='42501';end if;
 if q.assignee=p_target then return private.bite_guest_assistance_result_v1(q.task_id);end if;
 update private.bite_guest_assistance_requests set assignee=p_target where task_id=q.task_id;
 update public.bite_service_tasks set assigned_to=p_target,updated_at=clock_timestamp() where id=q.task_id;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)values(p_property,actor,'guest_service_assign',q.task_id,gen_random_uuid());
 return private.bite_guest_assistance_result_v1(q.task_id);
end $fn$;
create or replace function public.bite_guest_assistance_assign_v1(p_property uuid,p_task uuid,p_target uuid,p_expected text)
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_assistance_assign_v1(p_property,p_task,p_target,p_expected)$$;
revoke all on function private.bite_guest_assistance_assign_v1(uuid,uuid,uuid,text),public.bite_guest_assistance_assign_v1(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.bite_guest_assistance_assign_v1(uuid,uuid,uuid,text) to authenticated;
-- Bounded service inbox for authorized staff. Private data and guest token never included.
create or replace function public.bite_guest_service_inbox_v1(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare food jsonb:='[]';free jsonb:='[]';
begin
 if auth.uid() is null or not private.bite_can(p_property,'hotel_rooms') then raise exception 'Guest service permission required' using errcode='42501';end if;
 if private.bite_can(p_property,'room_service') and private.bite_staff_can(p_property,'room_service_work') then food:=private.bite_guest_food_queue_v1(p_property);end if;
 free:=private.bite_guest_assistance_queue_v1(p_property);
 return jsonb_build_object('food',food,'assistance',free);
end $fn$;
revoke all on function public.bite_guest_service_inbox_v1(uuid) from public,anon,authenticated;
grant execute on function public.bite_guest_service_inbox_v1(uuid) to authenticated;
create or replace function public.bite_owner_pro_hotel_workspace(p_property uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select private.bite_owner_pro_hotel_workspace(p_property)||
 case when private.bite_can(p_property,'hotel_rooms') then jsonb_build_object('guest_service_inbox',public.bite_guest_service_inbox_v1(p_property)) else '{}'::jsonb end
$fn$;
revoke all on function public.bite_owner_pro_hotel_workspace(uuid) from public,anon;
grant execute on function public.bite_owner_pro_hotel_workspace(uuid) to authenticated;

-- Review candidate. Generate the versioned migration via Supabase CLI in isolated QA.
-- Existing preparation record is authoritative; no changes to orders, financials or status history.
create function private.bite_adjust_preparation_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb; oid uuid; o public.orders; prep public.bite_owner_order_preparation; eta integer; revision timestamptz; started timestamptz; result jsonb;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'orders_manage','online_food_orders');
 if auth.uid() is null or not public.has_restaurant_role(p_restaurant_id,array['owner']) then
  raise exception 'Restaurant Owner required' using errcode='42501';
 end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'online.adjust_eta',p_payload);
 if prior is not null then return prior; end if;
 oid:=(p_payload->>'id')::uuid;
 select * into o from public.orders where id=oid and restaurant_id=p_restaurant_id and channel='Own Platform' and not is_demo for update;
 if not found or o.status is distinct from 'Preparing' or p_payload->>'status' is distinct from 'Preparing' then
  raise exception 'Order is no longer preparing; refresh' using errcode='40001';
 end if;
 if not exists(select 1 from public.order_financials where order_id=oid and restaurant_id=p_restaurant_id and channel='Own Platform' and payment_status='paid' and not is_demo) then
  raise exception 'Verified paid order required';
 end if;
 if jsonb_typeof(p_payload->'eta') is distinct from 'number' or coalesce(p_payload->>'eta','') !~ '^[0-9]{1,3}$' then raise exception 'Choose whole 5-120 minutes'; end if;
 eta:=(p_payload->>'eta')::integer;
 if eta not between 5 and 120 then raise exception 'Choose whole 5-120 minutes'; end if;
 revision:=(p_payload->>'expected_updated_at')::timestamptz;
 select * into prep from public.bite_owner_order_preparation where order_id=oid and restaurant_id=p_restaurant_id for update;
 if not found or prep.eta_minutes is null or revision is null or prep.updated_at is distinct from revision then
  raise exception 'Preparation changed; refresh' using errcode='40001';
 end if;
 select max(h.changed_at) into started from public.order_status_history h where h.order_id=oid and h.restaurant_id=p_restaurant_id and h.to_status='Preparing';
 if started is null or started>clock_timestamp() then raise exception 'Preparation start unavailable'; end if;
 -- Total minutes remain anchored to canonical Preparing history, not time of edit.
 update public.bite_owner_order_preparation set eta_minutes=eta,updated_by=auth.uid(),
  updated_at=greatest(clock_timestamp(),prep.updated_at+interval '1 microsecond')
 where order_id=oid and restaurant_id=p_restaurant_id returning * into prep;
 result:=jsonb_build_object('id',oid,'status','Preparing','eta_minutes',prep.eta_minutes,'updated_at',prep.updated_at,'ready_at',started+make_interval(mins=>eta));
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'online.adjust_eta',oid,result);
end $$;

create function public.bite_owner_adjust_preparation_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select private.bite_adjust_preparation_v1(p_restaurant_id,p_property_id,p_request_id,p_payload)
$$;
revoke all on function private.bite_adjust_preparation_v1(uuid,uuid,uuid,jsonb),public.bite_owner_adjust_preparation_v1(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function private.bite_adjust_preparation_v1(uuid,uuid,uuid,jsonb),public.bite_owner_adjust_preparation_v1(uuid,uuid,uuid,jsonb) to authenticated;

-- Customer sees only the derived timing for their own verified paid Preparing order.
-- No grants/policy changes to private preparation records or financials.
create function private.bite_customer_preparation_projection_v1(p_order_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('order_id',o.id,'eta_minutes',p.eta_minutes,'ready_at',h.started+make_interval(mins=>p.eta_minutes))
 from public.orders o join public.bite_owner_order_preparation p on p.order_id=o.id and p.restaurant_id=o.restaurant_id
 cross join lateral (select max(s.changed_at) as started from public.order_status_history s where s.order_id=o.id and s.restaurant_id=o.restaurant_id and s.to_status='Preparing') h
 where auth.uid() is not null and o.customer_id=auth.uid() and o.id=p_order_id and o.channel='Own Platform'
  and not o.is_demo and o.status='Preparing' and p.eta_minutes between 5 and 120 and h.started is not null and h.started<=now()
  and exists(select 1 from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and f.channel='Own Platform' and f.payment_status='paid' and not f.is_demo)
$$;
create function public.bite_customer_preparation_v1(p_order_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.bite_customer_preparation_projection_v1(p_order_id)
$$;
revoke all on function private.bite_customer_preparation_projection_v1(uuid),public.bite_customer_preparation_v1(uuid) from public,anon,authenticated;
grant execute on function private.bite_customer_preparation_projection_v1(uuid),public.bite_customer_preparation_v1(uuid) to authenticated;

-- Add capability to the unchanged existing owner contract. Older deployments do not advertise it.
create or replace function public.bite_owner_restaurant_contract_v1(p_restaurant_id uuid,p_property_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.has_restaurant_role(p_restaurant_id,array['owner','manager','staff']) or not exists(select 1 from public.bite_property_outlets o join public.bite_property_members m on m.property_id=o.property_id where o.property_id=p_property_id and o.restaurant_id=p_restaurant_id and m.user_id=auth.uid() and m.active) then raise exception 'Verified restaurant/property membership required' using errcode='42501';end if;
 return jsonb_build_object('version',1,'atomic_pos',true,'menu_channels',true,'draft_commands',true,'refund_review',true,'review_drafts',true,'order_preparation',true,'order_signals',true,'order_eta_adjustment',true);
end $$;
revoke all on function public.bite_owner_restaurant_contract_v1(uuid,uuid) from public,anon;
grant execute on function public.bite_owner_restaurant_contract_v1(uuid,uuid) to authenticated;

-- Preserve the existing confirmed live-session Owner boundary while adding the canonical read-only service inbox.
-- The original #10 public definer never becomes exposed outside this transaction.
CREATE OR REPLACE FUNCTION bite_partner_stage_private.website_pro_hotel_workspace(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 RETURN private.bite_owner_pro_hotel_workspace(p_property)||jsonb_build_object('named_checkin_receipts',true,'guest_service_inbox',public.bite_guest_service_inbox_v1(p_property));
END $s$;
CREATE OR REPLACE FUNCTION public.bite_owner_pro_hotel_workspace(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_pro_hotel_workspace(p_property) $s$;
REVOKE ALL ON FUNCTION public.bite_owner_pro_hotel_workspace(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_owner_pro_hotel_workspace(uuid) TO authenticated;
DO $lock$
DECLARE f record;t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['public.bite_owner_restaurant_requests','public.bite_owner_restaurant_events','public.restaurant_pos_drafts','public.bite_owner_order_preparation','public.bite_owner_room_pos_snapshots','private.bite_guest_food_requests','private.bite_guest_assistance_requests']::text[] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC,anon,authenticated,service_role',t);
 END LOOP;
 FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname||'.'||p.proname=ANY(ARRAY['private.bite_owner_restaurant_read_scope','private.bite_owner_restaurant_assert','private.bite_owner_restaurant_begin','private.bite_owner_restaurant_finish','public.guard_pos_draft_identity','private.bite_owner_draft_guard','public.bite_owner_order_action_v1','public.bite_owner_order_signals_v1','public.bite_owner_restaurant_contract_v1','public.bite_room_charge_targets','private.bite_owner_room_snapshot_immutable','public.bite_owner_room_issue_v1','private.bite_guest_food_lock_v1','private.bite_guest_food_result_v1','private.bite_guest_food_create_v1','private.bite_guest_food_submit_v1','private.bite_guest_food_manual_authorize_v1','private.bite_guest_food_manual_stay_v1','private.bite_guest_food_manual_menu_v1','public.bite_guest_food_manual_menu_v1','private.bite_guest_food_manual_recover_v1','public.bite_guest_food_manual_recover_v1','private.bite_guest_food_manual_quote_v1','private.bite_guest_food_manual_submit_v1','public.bite_guest_food_manual_quote_v1','public.bite_guest_food_manual_submit_v1','private.bite_guest_food_status_v1','private.bite_guest_food_task_guard_v1','private.bite_guest_food_stay_guard_v1','private.bite_guest_food_staff_v1','private.bite_guest_food_queue_v1','public.bite_guest_food_submit_v1','public.bite_guest_food_status_v1','public.bite_guest_food_staff_v1','public.bite_guest_food_queue_v1','private.bite_guest_food_list_v1','public.bite_guest_food_list_v1','private.bite_guest_assistance_staff_allowed_v1','private.bite_guest_assistance_result_v1','private.bite_guest_assistance_create_v1','private.bite_guest_assistance_submit_v1','private.bite_guest_assistance_manual_v1','private.bite_guest_assistance_list_v1','private.bite_guest_assistance_guard_v1','private.bite_guest_assistance_staff_v1','private.bite_guest_assistance_queue_v1','private.bite_guest_assistance_close_v1','public.bite_guest_assistance_submit_v1','public.bite_guest_assistance_manual_v1','public.bite_guest_assistance_list_v1','public.bite_guest_assistance_staff_v1','public.bite_guest_assistance_queue_v1','private.bite_guest_assistance_assign_v1','public.bite_guest_assistance_assign_v1','public.bite_guest_service_inbox_v1','private.bite_adjust_preparation_v1','public.bite_owner_adjust_preparation_v1','private.bite_customer_preparation_projection_v1','public.bite_customer_preparation_v1']::text[]) LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f.sig);
 END LOOP;
END $lock$;
-- Catalog and security postconditions, no synthetic workflow or transaction.
DO $post$
DECLARE t text; r text; f record; num bigint;
BEGIN
 IF EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_stays) OR EXISTS(SELECT 1 FROM public.bite_service_tasks)
 OR EXISTS(SELECT 1 FROM public.bite_refund_jobs) OR EXISTS(SELECT 1 FROM private.bite_room_guest_sessions)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets) OR EXISTS(SELECT 1 FROM bite_partner_stage_private.website_secondary_identity)
 OR (SELECT prosecdef FROM pg_proc WHERE oid='public.bite_owner_pro_hotel_workspace(uuid)'::regprocedure)
 OR strpos(pg_get_functiondef('public.bite_owner_pro_hotel_workspace(uuid)'::regprocedure),'bite_partner_stage_private.website_pro_hotel_workspace')=0
 OR strpos(pg_get_functiondef('bite_partner_stage_private.website_pro_hotel_workspace(uuid)'::regprocedure),'website_booking_scope')=0
 OR has_schema_privilege('authenticated','private','USAGE')
 OR (SELECT count(DISTINCT n.nspname||'.'||p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname||'.'||p.proname=ANY(ARRAY['private.bite_owner_restaurant_read_scope','private.bite_owner_restaurant_assert','private.bite_owner_restaurant_begin','private.bite_owner_restaurant_finish','public.guard_pos_draft_identity','private.bite_owner_draft_guard','public.bite_owner_order_action_v1','public.bite_owner_order_signals_v1','public.bite_owner_restaurant_contract_v1','public.bite_room_charge_targets','private.bite_owner_room_snapshot_immutable','public.bite_owner_room_issue_v1','private.bite_guest_food_lock_v1','private.bite_guest_food_result_v1','private.bite_guest_food_create_v1','private.bite_guest_food_submit_v1','private.bite_guest_food_manual_authorize_v1','private.bite_guest_food_manual_stay_v1','private.bite_guest_food_manual_menu_v1','public.bite_guest_food_manual_menu_v1','private.bite_guest_food_manual_recover_v1','public.bite_guest_food_manual_recover_v1','private.bite_guest_food_manual_quote_v1','private.bite_guest_food_manual_submit_v1','public.bite_guest_food_manual_quote_v1','public.bite_guest_food_manual_submit_v1','private.bite_guest_food_status_v1','private.bite_guest_food_task_guard_v1','private.bite_guest_food_stay_guard_v1','private.bite_guest_food_staff_v1','private.bite_guest_food_queue_v1','public.bite_guest_food_submit_v1','public.bite_guest_food_status_v1','public.bite_guest_food_staff_v1','public.bite_guest_food_queue_v1','private.bite_guest_food_list_v1','public.bite_guest_food_list_v1','private.bite_guest_assistance_staff_allowed_v1','private.bite_guest_assistance_result_v1','private.bite_guest_assistance_create_v1','private.bite_guest_assistance_submit_v1','private.bite_guest_assistance_manual_v1','private.bite_guest_assistance_list_v1','private.bite_guest_assistance_guard_v1','private.bite_guest_assistance_staff_v1','private.bite_guest_assistance_queue_v1','private.bite_guest_assistance_close_v1','public.bite_guest_assistance_submit_v1','public.bite_guest_assistance_manual_v1','public.bite_guest_assistance_list_v1','public.bite_guest_assistance_staff_v1','public.bite_guest_assistance_queue_v1','private.bite_guest_assistance_assign_v1','public.bite_guest_assistance_assign_v1','public.bite_guest_service_inbox_v1','private.bite_adjust_preparation_v1','public.bite_owner_adjust_preparation_v1','private.bite_customer_preparation_projection_v1','public.bite_customer_preparation_v1']::text[]))<>59
 OR (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='O' AND tgname IN('bite_owner_draft_guard','owner_room_snapshot_immutable','bite_guest_food_task_guard_v1','bite_guest_food_stay_guard_v1','bite_guest_assistance_guard_v1','bite_guest_assistance_close_v1','guard_pos_draft_identity_trigger'))<>7
 THEN RAISE EXCEPTION 'Unexpected Smart Room postcondition'; END IF;
 FOREACH t IN ARRAY ARRAY['public.bite_owner_restaurant_requests','public.bite_owner_restaurant_events','public.restaurant_pos_drafts','public.bite_owner_order_preparation','public.bite_owner_room_pos_snapshots','private.bite_guest_food_requests','private.bite_guest_assistance_requests']::text[] LOOP
  EXECUTE format('SELECT count(*) FROM %s',t) INTO num;
  IF num<>0 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass(t)) OR EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass(t) AND NOT convalidated) THEN RAISE EXCEPTION 'Unexpected contract table state'; END IF;
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Unexpected contract table access'; END IF;
  END LOOP;
 END LOOP;
 FOR f IN SELECT p.oid AS oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname||'.'||p.proname=ANY(ARRAY['private.bite_owner_restaurant_read_scope','private.bite_owner_restaurant_assert','private.bite_owner_restaurant_begin','private.bite_owner_restaurant_finish','public.guard_pos_draft_identity','private.bite_owner_draft_guard','public.bite_owner_order_action_v1','public.bite_owner_order_signals_v1','public.bite_owner_restaurant_contract_v1','public.bite_room_charge_targets','private.bite_owner_room_snapshot_immutable','public.bite_owner_room_issue_v1','private.bite_guest_food_lock_v1','private.bite_guest_food_result_v1','private.bite_guest_food_create_v1','private.bite_guest_food_submit_v1','private.bite_guest_food_manual_authorize_v1','private.bite_guest_food_manual_stay_v1','private.bite_guest_food_manual_menu_v1','public.bite_guest_food_manual_menu_v1','private.bite_guest_food_manual_recover_v1','public.bite_guest_food_manual_recover_v1','private.bite_guest_food_manual_quote_v1','private.bite_guest_food_manual_submit_v1','public.bite_guest_food_manual_quote_v1','public.bite_guest_food_manual_submit_v1','private.bite_guest_food_status_v1','private.bite_guest_food_task_guard_v1','private.bite_guest_food_stay_guard_v1','private.bite_guest_food_staff_v1','private.bite_guest_food_queue_v1','public.bite_guest_food_submit_v1','public.bite_guest_food_status_v1','public.bite_guest_food_staff_v1','public.bite_guest_food_queue_v1','private.bite_guest_food_list_v1','public.bite_guest_food_list_v1','private.bite_guest_assistance_staff_allowed_v1','private.bite_guest_assistance_result_v1','private.bite_guest_assistance_create_v1','private.bite_guest_assistance_submit_v1','private.bite_guest_assistance_manual_v1','private.bite_guest_assistance_list_v1','private.bite_guest_assistance_guard_v1','private.bite_guest_assistance_staff_v1','private.bite_guest_assistance_queue_v1','private.bite_guest_assistance_close_v1','public.bite_guest_assistance_submit_v1','public.bite_guest_assistance_manual_v1','public.bite_guest_assistance_list_v1','public.bite_guest_assistance_staff_v1','public.bite_guest_assistance_queue_v1','private.bite_guest_assistance_assign_v1','public.bite_guest_assistance_assign_v1','public.bite_guest_service_inbox_v1','private.bite_adjust_preparation_v1','public.bite_owner_adjust_preparation_v1','private.bite_customer_preparation_projection_v1','public.bite_customer_preparation_v1']::text[]) LOOP
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(r,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'Unexpected contract execute access'; END IF;
  END LOOP;
 END LOOP;
END $post$;
NOTIFY pgrst,'reload schema';
COMMIT;
