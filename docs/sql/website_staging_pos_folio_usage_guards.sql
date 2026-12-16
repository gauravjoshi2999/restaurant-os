-- Existing isolated bite-partner-staging only. Never apply in production.
-- Selected canonical dependencies (not a replay of the original 23-source lock).
-- Pinned sources: baseline eaceb8968ad4854d5b942149193005cac267ff4c; trial 4ddc68f5db8b28cedb2b87ad58f3a026aea7a4a8; paid ledger 37952a6d7ec2faf35c1d06664a6462c7ab8b36f5.
-- No payment, refund, trial enrollment, term grant, customer or business fixture.
begin;
create temporary table stage_pos_before on commit drop as
select (select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.id)::text,'[]')) from public.orders o) orders_digest,
 (select md5(coalesce(jsonb_agg(to_jsonb(f) order by f.id)::text,'[]')) from public.order_financials f) financial_digest,
 (select count(*) from auth.users) auth_count;
do $pre$
begin
 if to_regclass('bite_partner_stage_private.website_owner_identity') is null
 or to_regprocedure('bite_partner_stage_private.website_operational_scope(uuid,uuid)') is null
 or exists(select 1 from public.bite_properties)
 or exists(select 1 from public.orders where channel like 'POS - %')
 or exists(select 1 from public.bite_folio_entries)
 or exists(select 1 from private.bite_paid_subscription_terms)
 or exists(select 1 from private.bite_paid_subscription_receipts)
 or exists(select 1 from public.restaurant_order_payments)
 or exists(select 1 from public.restaurant_employee_payments)
 or exists(select 1 from public.restaurant_supplier_payments)
 or exists(select 1 from public.restaurant_customer_ledger_entries)
 or exists(select 1 from private.owner_expense_allocations)
 or to_regclass('private.bite_property_trials') is not null
 or to_regclass('private.bite_paid_subscription_bill_usage') is not null
 then raise exception 'Scoped empty website staging baseline changed';end if;
 if (select count(*) from public.orders)<>4 or (select count(*) from public.order_financials)<>4 or (select count(*) from auth.users)<>3 then raise exception 'Original QA baseline changed';end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in('private','public') and p.proname in ('bite_room_pos_update_valid','bite_guard_room_posted_pos','bite_guard_v3_order_item_audit','bite_protect_priced_order_item_snapshot','link_pos_order_customer','validate_order_table_assignment','guard_owner_order_mutable_fields','enforce_owner_order_status_updates','enforce_order_status_transition','bite_paid_recharge_balance','bite_meter_paid_pos_bill','bite_meter_trial_pos_bill')) then raise exception 'Canonical guard already present; reconcile rather than replay';end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in('bite_owner_pos_issue_v1','bite_owner_room_issue_v1','create_pos_order_with_payment','record_restaurant_supplier_payment','record_restaurant_khata_receipt') and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute'))) then raise exception 'Raw issue/payment ACL changed';end if;
end $pre$;

create table private.bite_property_trials (
 property_id uuid primary key references public.bite_properties(id),
 starts_at timestamptz not null,
 ends_at timestamptz not null check (ends_at > starts_at),
 pos_bill_limit integer not null default 300 check (pos_bill_limit > 0),
 room_limit integer not null default 15 check (room_limit > 0)
);

create table private.bite_trial_pos_bills (
 order_id uuid primary key,
 property_id uuid not null references private.bite_property_trials(property_id),
 issued_at timestamptz not null
);
create index bite_trial_pos_bills_property on private.bite_trial_pos_bills(property_id);
alter table private.bite_property_trials enable row level security;
alter table private.bite_trial_pos_bills enable row level security;
revoke all on private.bite_property_trials,private.bite_trial_pos_bills from public,anon,authenticated,service_role;
create function private.bite_meter_trial_pos_bill() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 trial_property uuid;
 issued_at timestamptz:=statement_timestamp();
begin
 if new.channel is null or new.channel not in ('POS - Counter','POS - Takeaway','POS - Dine-in')
    or coalesce(new.is_demo,false) then return new; end if;

 select trial.property_id into trial_property
 from public.bite_property_outlets outlet
 join private.bite_property_trials trial on trial.property_id=outlet.property_id
 where outlet.restaurant_id=new.restaurant_id
   and issued_at>=trial.starts_at and issued_at<trial.ends_at;
 if not found then return new; end if;

 -- Guest room food can use the POS writer. Use the authorized property scope
 -- as well as its generated order code. A plain counter bill counts as POS.
 if new.order_code like 'POS-ROOM-%'
    and current_setting('bite.staff_room_charge_scope',true)=trial_property::text then
  return new;
 end if;

 insert into private.bite_trial_pos_bills(order_id,property_id,issued_at)
 values(new.id,trial_property,issued_at)
 on conflict (order_id) do nothing;
 return new;
end;
$$;
revoke all on function private.bite_meter_trial_pos_bill() from public,anon,authenticated,service_role;
create trigger bite_meter_trial_pos_bill
 after insert on public.orders
 for each row execute function private.bite_meter_trial_pos_bill();
create table private.bite_paid_subscription_bill_usage (
 order_id uuid primary key,
 property_id uuid not null references public.bite_properties(id),
 term_id uuid not null references private.bite_paid_subscription_terms(receipt_id),
 bucket text not null check(bucket in ('included','recharge','unlimited'))
);
create index bite_paid_subscription_usage_term
 on private.bite_paid_subscription_bill_usage(term_id,bucket);
create index bite_paid_subscription_usage_recharge
 on private.bite_paid_subscription_bill_usage(property_id) where bucket='recharge';
alter table private.bite_paid_subscription_bill_usage enable row level security;
revoke all on private.bite_paid_subscription_bill_usage from public,anon,authenticated,service_role;
create function private.bite_paid_recharge_balance(p_property uuid) returns bigint
language sql stable set search_path='' as $$
 select coalesce((
  select sum((a.offer_snapshot->>'extra_pos_bills')::integer)
  from private.bite_paid_subscription_receipts r
  join private.bite_paid_subscription_attempts a on a.id=r.attempt_id
  where a.property_id=p_property
 ),0)-(select count(*) from private.bite_paid_subscription_bill_usage u
   where u.property_id=p_property and u.bucket='recharge');
$$;
revoke all on function private.bite_paid_recharge_balance(uuid) from public,anon,authenticated,service_role;

create function private.bite_meter_paid_pos_bill() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 property uuid;
 current_term record;
 allocation text;
 allowance integer;
begin
 if coalesce(new.is_demo,false) or coalesce(new.channel,'') not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then
  return new;
 end if;
 select o.property_id into property from public.bite_property_outlets o
 where o.restaurant_id=new.restaurant_id;
 if not found then return new; end if;

 if new.order_code like 'POS-ROOM-%'
    and current_setting('bite.staff_room_charge_scope',true)=property::text then
  return new;
 end if;

 -- Trial and legacy operations have their own existing paths.
 if not exists(select 1 from private.bite_paid_subscription_terms t where t.property_id=property) then return new; end if;
 perform 1 from public.bite_properties where id=property for update;
 select * into current_term from private.bite_paid_active_offer(property,statement_timestamp());
 if not found or exists(select 1 from private.bite_paid_subscription_bill_usage where order_id=new.id) then
  return new;
 end if;
 allowance:=(current_term.offer->>'pos_bill_limit')::integer;
 if allowance is null then allocation:='unlimited';
 elsif (select count(*) from private.bite_paid_subscription_bill_usage u
        where u.term_id=current_term.term_id and u.bucket='included')<allowance then
  allocation:='included';
 elsif private.bite_paid_recharge_balance(property)>0 then allocation:='recharge';
 else
  raise exception 'POS bill limit reached. Recharge to issue another counter bill.' using errcode='P0001';
 end if;
 insert into private.bite_paid_subscription_bill_usage(order_id,property_id,term_id,bucket)
 values(new.id,property,current_term.term_id,allocation);
 return new;
end;
$$;
revoke all on function private.bite_meter_paid_pos_bill() from public,anon,authenticated,service_role;
create trigger bite_meter_paid_pos_bill after insert on public.orders
 for each row execute function private.bite_meter_paid_pos_bill();

CREATE OR REPLACE FUNCTION private.bite_room_pos_update_valid(p_old jsonb, p_new jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(p_old->>'channel' like 'POS - %',false) and exists(
  select 1 from public.bite_folio_entries e join public.bite_folios f on f.id=e.folio_id and f.property_id=e.property_id
  where e.source_order_id=(p_old->>'id')::uuid and e.kind='charge' and e.status='confirmed' and f.status='open'
  and private.bite_can(e.property_id,'charge_to_room') and private.bite_property_role(e.property_id) in ('owner','manager')
  and public.has_restaurant_role((p_old->>'restaurant_id')::uuid,array['owner','manager'])
  and not exists(select 1 from public.restaurant_order_payments where order_id=e.source_order_id)
  and not exists(select 1 from public.restaurant_order_refunds where order_id=e.source_order_id)
  and (
   ((p_old-'waived_off_amount')=(p_new-'waived_off_amount')
    and (p_old->>'created_by')::uuid=(select auth.uid()) and (p_old->>'waived_off_amount')::numeric=0
    and (p_new->>'waived_off_amount')::numeric>0
    and (p_new->>'waived_off_amount')::numeric=(p_old->>'amount')::numeric-e.amount and e.tax_amount=0)
   or ((p_old-'status')=(p_new-'status') and p_new->>'status'='Cancelled' and p_old->>'status'<>'Cancelled'
    and exists(select 1 from public.bite_folio_entries rev where rev.reversal_of=e.id and rev.kind='reversal' and rev.status='confirmed' and rev.amount=e.amount and rev.tax_amount=e.tax_amount))
  )
 )
$function$;

CREATE OR REPLACE FUNCTION private.bite_guard_room_posted_pos()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$declare target uuid; begin
 if TG_TABLE_NAME='orders' then target:=old.id; elsif TG_OP='DELETE' then target:=old.order_id; else target:=new.order_id; end if;
 -- Serializes against a concurrent folio transfer, even on legacy REST writes.
 perform 1 from public.orders where id=target for update;
 if exists(select 1 from public.bite_folio_entries e where e.source_order_id=target) then
  if TG_TABLE_NAME='orders' then
   if private.bite_room_pos_update_valid(to_jsonb(old),to_jsonb(new)) then return new;end if;
   if new.status='Cancelled' and new.amount=old.amount and new.waived_off_amount=old.waived_off_amount and exists(
    select 1 from public.bite_folio_entries e join public.bite_folio_entries r on r.reversal_of=e.id
    where e.source_order_id=target and r.kind='reversal' and r.amount=e.amount and r.tax_amount=e.tax_amount) then return new; end if;
  end if;
  raise exception 'POS sale charged to room. Collect or correct through its hotel folio.';
 end if;
 if TG_OP='DELETE' then return old; end if;return new;
end $function$;

CREATE OR REPLACE FUNCTION public.bite_guard_v3_order_item_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='DELETE' then
   if old.cart_line_key_snapshot is not null
      or old.option_choices_snapshot<>'[]'::jsonb
      or old.variant_line_key is not null then
      raise exception 'V3 priced order snapshots cannot be deleted; use refunds or status changes'
         using errcode='23514';
   end if;
   return old;
 end if;
 if (old.cart_line_key_snapshot is not null
       or old.variant_line_key is not null
       or old.option_choices_snapshot<>'[]'::jsonb
       or new.cart_line_key_snapshot is not null
       or new.variant_line_key is not null)
   and (new.selected_options_snapshot is distinct from old.selected_options_snapshot
     or new.base_unit_price is distinct from old.base_unit_price
     or new.option_unit_total is distinct from old.option_unit_total
     or new.variant_line_key is distinct from old.variant_line_key
     or new.cooking_request is distinct from old.cooking_request)
 then
   raise exception 'V3 priced order snapshot fields cannot change after creation'
     using errcode='23514';
 end if;
 return new;
end
$function$;

CREATE OR REPLACE FUNCTION public.bite_protect_priced_order_item_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='UPDATE' and (
   old.option_choices_snapshot <> '[]'::jsonb
   or new.option_choices_snapshot <> '[]'::jsonb
   or old.cart_line_key_snapshot is not null
   or new.cart_line_key_snapshot is not null
 ) and (
   new.menu_item_id is distinct from old.menu_item_id
   or new.item_name is distinct from old.item_name
   or new.quantity is distinct from old.quantity
   or new.unit_price is distinct from old.unit_price
   or new.option_choices_snapshot is distinct from old.option_choices_snapshot
   or new.base_unit_price_snapshot is distinct from old.base_unit_price_snapshot
   or new.option_unit_total_snapshot is distinct from old.option_unit_total_snapshot
   or new.cart_line_key_snapshot is distinct from old.cart_line_key_snapshot
   or new.cooking_request_snapshot is distinct from old.cooking_request_snapshot
 ) then
   raise exception 'Priced V3 order item snapshots cannot be changed after creation' using errcode='23514';
 end if;
 return new;
end
$function$;

CREATE OR REPLACE FUNCTION public.link_pos_order_customer()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare customer_restaurant uuid;
begin
 if tg_op='UPDATE' then
  if new.restaurant_customer_id is distinct from old.restaurant_customer_id then
   raise exception 'POS customer link cannot be changed after order creation';
  end if;
  return new;
 end if;
 if new.restaurant_customer_id is not null then
  select c.restaurant_id into customer_restaurant from public.restaurant_customers c
   where c.id=new.restaurant_customer_id and c.status='Active';
  if customer_restaurant is null or customer_restaurant<>new.restaurant_id then
   raise exception 'POS customer must belong to the same restaurant and be active';
  end if;
 elsif new.channel in ('POS - Counter','POS - Takeaway','POS - Dine-in') and nullif(new.customer_phone,'') is not null then
  select c.id into new.restaurant_customer_id from public.restaurant_customers c
   where c.restaurant_id=new.restaurant_id and c.phone_normalized=public.normalize_indian_phone(new.customer_phone) and c.status='Active'
   limit 1;
 end if;
 return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.validate_order_table_assignment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_active boolean;
begin
  if new.table_id is null then
    return new;
  end if;
  if new.channel <> 'POS - Dine-in' then
    raise exception 'A table can only be assigned to a POS Dine-in order';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.table_id::text, 0));
  select t.is_active into v_active
  from public.restaurant_tables t
  where t.id=new.table_id and t.restaurant_id=new.restaurant_id;
  if not found or not coalesce(v_active,false) then
    raise exception 'Selected table is not active for this restaurant';
  end if;
  if exists (
    select 1 from public.orders o
    where o.restaurant_id=new.restaurant_id
      and o.table_id=new.table_id
      and o.id is distinct from new.id
      and o.status not in ('Completed','Rejected','Cancelled')
  ) then
    raise exception 'This table is already occupied by an active order';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_owner_order_mutable_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_jwt_role text := coalesce((select auth.jwt())->>'role','');
 v_new_payload jsonb;
 v_old_payload jsonb;
 v_paid numeric(14,2);
begin
 if v_jwt_role='service_role' or auth.uid() is null then return new; end if;
 if private.bite_room_pos_update_valid(to_jsonb(old),to_jsonb(new)) then return new;end if;
 v_new_payload:=to_jsonb(new)-array['status','status_note'];
 v_old_payload:=to_jsonb(old)-array['status','status_note'];
 if current_setting('app.customer_cancel',true)='true'
    and old.customer_id=(select auth.uid()) and old.status='Received' and new.status='Cancelled'
    and v_new_payload=v_old_payload then return new; end if;
 if current_setting('app.delivery_handoff_confirm',true)='true'
    and old.status='Handed Over' and new.status='Completed'
    and v_new_payload=v_old_payload then return new; end if;
 if not public.has_restaurant_role(old.restaurant_id,array['owner']) then
   raise exception 'Only the assigned Restaurant Owner can update order status.'
   using errcode='42501';
 end if;
 if old.channel='POS - Counter'
    and old.status='Received' and new.status=old.status
    and old.created_by=(select auth.uid())
    and now()-old.created_at <= interval '5 minutes'
    and old.waived_off_amount=0 and new.waived_off_amount>0
    and (to_jsonb(new)-array['waived_off_amount'])=(to_jsonb(old)-array['waived_off_amount']) then
    select coalesce(sum(p.amount),0) into v_paid from public.restaurant_order_payments p where p.order_id=old.id;
    if new.waived_off_amount=round(old.amount-v_paid,2) and v_paid>=0 then
      return new;
    end if;
 end if;
 if v_new_payload is distinct from v_old_payload then
  raise exception 'Restaurant Owner may update only order status and status note.' using errcode='42501';
 end if;
 if new.status is not distinct from old.status and new.status_note is distinct from old.status_note then
  raise exception 'Order status note can change only with an order status transition.' using errcode='42501';
 end if;
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.enforce_owner_order_status_updates()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare jwt_role text := coalesce((select auth.jwt())->>'role','');
begin
 if new.status is distinct from old.status
    and current_setting('app.delivery_handoff_confirm',true)='true'
    and old.status='Handed Over' and new.status='Completed' then
   return new;
 end if;
 if new.status is distinct from old.status
    and current_setting('app.customer_cancel',true)='true'
    and old.status='Received' and new.status='Cancelled'
    and old.customer_id=(select auth.uid()) then
   return new;
 end if;
 if new.status is distinct from old.status
    and current_setting('app.restaurant_cancel_request',true)='true'
    and old.status in ('Accepted','Preparing','Ready') and new.status='Cancelled' then
   return new;
 end if;
 if new.status is distinct from old.status
    and jwt_role<>'service_role'
    and not public.has_restaurant_role(new.restaurant_id,array['owner']) then
   raise exception 'Only the restaurant Owner can update order status.';
 end if;
 return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_order_status_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  allowed boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'Received' THEN
      RAISE EXCEPTION 'A new order must start with Received status.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  allowed := CASE OLD.status
    WHEN 'Received' THEN NEW.status IN ('Accepted','Rejected','Cancelled')
    WHEN 'Accepted' THEN NEW.status IN ('Preparing','Cancelled')
    WHEN 'Preparing' THEN NEW.status IN ('Ready','Cancelled')
    WHEN 'Ready' THEN NEW.status IN ('Handed Over','Cancelled')
    WHEN 'Handed Over' THEN NEW.status = 'Completed'
    ELSE false
  END;

  IF NOT allowed THEN
    RAISE EXCEPTION 'Invalid order status transition: % -> %.', OLD.status, NEW.status;
  END IF;

  IF OLD.delivery_type = 'delivery' AND NEW.status = 'Handed Over' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.restaurant_delivery_handoffs h
      WHERE h.order_id = OLD.id
        AND h.restaurant_id = OLD.restaurant_id
        AND h.is_active
        AND h.verified_at IS NULL
        AND h.expires_at > now()
    ) THEN
      RAISE EXCEPTION 'Create a valid delivery handoff link before handing over this delivery order.';
    END IF;
  END IF;

  IF OLD.delivery_type = 'delivery' AND NEW.status = 'Completed' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.restaurant_delivery_handoffs h
      WHERE h.order_id = OLD.id
        AND h.restaurant_id = OLD.restaurant_id
        AND h.verified_at IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Delivery can be completed only after customer OTP verification.';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- All newly restored canonical trigger functions remain unavailable as RPCs.
revoke all on function private.bite_room_pos_update_valid(jsonb,jsonb),
 private.bite_guard_room_posted_pos(),
 public.bite_guard_v3_order_item_audit(),
 public.bite_protect_priced_order_item_snapshot(),
 public.link_pos_order_customer(),
 public.validate_order_table_assignment(),
 public.guard_owner_order_mutable_fields(),
 public.enforce_owner_order_status_updates(),
 public.enforce_order_status_transition() from public,anon,authenticated,service_role;

-- Protect only POS status and identity on orders; the original online QA
-- notification and order-history paths are retained unchanged.
alter table public.orders add constraint website_pos_pickup_only check(channel not like 'POS - %' or delivery_type='pickup');
create trigger website_pos_start_guard before insert on public.orders for each row when(new.channel like 'POS - %') execute function public.enforce_order_status_transition();
create trigger website_pos_status_guard before update of status on public.orders for each row when(old.channel like 'POS - %') execute function public.enforce_order_status_transition();
create trigger website_pos_owner_status_guard before update of status on public.orders for each row when(old.channel like 'POS - %') execute function public.enforce_owner_order_status_updates();
create trigger website_pos_mutable_guard before update on public.orders for each row when(old.channel like 'POS - %') execute function public.guard_owner_order_mutable_fields();
create trigger website_pos_module_guard before insert on public.orders for each row when(new.channel like 'POS - %') execute function private.bite_guard_outlet_module();
create trigger website_pos_room_order_guard before update of amount,waived_off_amount,status on public.orders for each row when(old.channel like 'POS - %') execute function private.bite_guard_room_posted_pos();
create trigger website_pos_customer_insert before insert on public.orders for each row when(new.channel like 'POS - %') execute function public.link_pos_order_customer();
create trigger website_pos_customer_update before update on public.orders for each row when(old.channel like 'POS - %') execute function public.link_pos_order_customer();
create trigger website_pos_table_insert before insert on public.orders for each row when(new.channel like 'POS - %') execute function public.validate_order_table_assignment();
create trigger website_pos_table_update before update of table_id,restaurant_id,channel on public.orders for each row when(old.channel like 'POS - %') execute function public.validate_order_table_assignment();
create trigger website_pos_staff_insert before insert on public.orders for each row when(new.channel like 'POS - %') execute function private.bite_guard_restaurant_staff('pos_entry');
create trigger website_pos_staff_update before update on public.orders for each row when(old.channel like 'POS - %') execute function private.bite_guard_restaurant_staff('pos_entry');
create trigger website_pos_staff_delete before delete on public.orders for each row when(old.channel like 'POS - %') execute function private.bite_guard_restaurant_staff('pos_entry');
create trigger website_pos_combined_day before insert or update or delete on public.orders for each row execute function private.bite_guard_combined_restaurant_day('order_date');
create trigger website_pos_audit_insert after insert on public.orders for each row when(new.channel like 'POS - %') execute function public.bite_audit_control_change();
create trigger website_pos_audit_update after update on public.orders for each row when(old.channel like 'POS - %') execute function public.bite_audit_control_change();
create trigger bite_guard_v3_order_item_audit_trg before delete or update on public.order_items for each row execute function public.bite_guard_v3_order_item_audit();
create trigger bite_protect_priced_order_item_snapshot_trg before update on public.order_items for each row execute function public.bite_protect_priced_order_item_snapshot();
create trigger bite_room_posted_item_guard before insert or delete or update on public.order_items for each row execute function private.bite_guard_room_posted_pos();
create trigger bite_room_posted_payment_guard before insert or delete or update on public.restaurant_order_payments for each row execute function private.bite_guard_room_posted_pos();
create trigger bite_staff_operation before insert or delete or update on public.order_items for each row execute function private.bite_guard_restaurant_staff('pos_entry');
create trigger bite_staff_operation before insert or delete or update on public.restaurant_order_payments for each row execute function private.bite_guard_restaurant_staff('payment_entry');
create trigger zz_bite_combined_day_guard before insert or delete or update on public.restaurant_order_payments for each row execute function private.bite_guard_combined_restaurant_day('payment_date');
create trigger bite_property_operation_audit after insert or delete or update on public.restaurant_order_payments for each row execute function public.bite_audit_control_change();
create trigger bite_property_operation_audit after insert or delete or update on public.restaurant_employee_payments for each row execute function public.bite_audit_control_change();
create trigger bite_property_operation_audit after insert or delete or update on public.restaurant_customer_ledger_entries for each row execute function public.bite_audit_control_change();
create trigger bite_property_operation_audit after insert or delete or update on public.restaurant_cashbook_closings for each row execute function public.bite_audit_control_change();
create trigger zz_bite_combined_day_guard before insert or delete or update on public.restaurant_supplier_payments for each row execute function private.bite_guard_combined_restaurant_day('payment_date');
create trigger bite_staff_operation before insert or delete or update on public.restaurant_supplier_payments for each row execute function private.bite_guard_restaurant_staff('payment_entry');

-- Fix the previously inherited delivery default in the locked legacy POS
-- writer, not the online order schema/default.
CREATE OR REPLACE FUNCTION private.create_order_with_items_and_table(p_restaurant_id uuid, p_order_code text, p_channel text, p_customer_name text, p_customer_phone text, p_items jsonb, p_table_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_order_id uuid; v_item jsonb; v_name text;
 v_quantity numeric(10,2); v_unit_price numeric(12,2);
 v_total numeric(14,2):=0;
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner','manager','staff']) then
  raise exception 'Owner, Manager or Staff access required';
 end if;
 if p_channel not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then
  raise exception 'Invalid POS order type';
 end if;
 if p_table_id is not null and p_channel <> 'POS - Dine-in' then
  raise exception 'Table assignment is only valid for Dine-in';
 end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then
  raise exception 'Add at least one order item';
 end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
  v_name:=nullif(btrim(v_item->>'name'),'');
  v_quantity:=(v_item->>'quantity')::numeric;
  v_unit_price:=(v_item->>'unit_price')::numeric;
  if v_name is null then raise exception 'Every item needs a name'; end if;
  if v_quantity is null or v_quantity<=0 then raise exception 'Item quantity must be greater than zero'; end if;
  if v_unit_price is null or v_unit_price<0 then raise exception 'Item price cannot be negative'; end if;
  v_total:=v_total+round(v_quantity*v_unit_price,2);
 end loop;
 insert into public.orders(
  restaurant_id,order_code,channel,delivery_type,amount,status,customer_name,customer_phone,created_by,table_id
 ) values (
  p_restaurant_id,p_order_code,p_channel,'pickup',v_total,'Received',
  nullif(btrim(p_customer_name),''),nullif(btrim(p_customer_phone),''),auth.uid(),p_table_id
 ) returning id into v_order_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
  insert into public.order_items(order_id,item_name,quantity,unit_price)
  values(v_order_id,btrim(v_item->>'name'),(v_item->>'quantity')::numeric,(v_item->>'unit_price')::numeric);
 end loop;
 perform public.create_order_financial_snapshot(v_order_id);
 return v_order_id;
end;
$function$;

-- Read target identities from the same active stay/folio/property. The
-- room_id missing from the original projection is required by room snapshots.
create or replace function private.bite_room_charge_targets(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 if auth.uid() is null or not coalesce(private.bite_can(p_property,'charge_to_room'),false) then
  raise exception 'Room charge access denied' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('folio_id',f.id,'stay_id',s.id,'room_id',r.id,'room',r.number,'guest',g.full_name) order by r.number,s.id)
 from public.bite_stays s join public.bite_folios f on f.stay_id=s.id and f.property_id=s.property_id
 join public.bite_rooms r on r.id=s.room_id and r.property_id=s.property_id
 join public.bite_guests g on g.id=s.guest_id and g.property_id=s.property_id
 where s.property_id=p_property and s.status='in_house' and f.status='open'),'[]'::jsonb);
end $fn$;
create function bite_partner_stage_private.website_operational_room_targets(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare rid uuid;
begin
 perform bite_partner_stage_private.website_owner_context();
 select o.restaurant_id into rid from public.bite_property_outlets o join public.bite_properties p on p.id=o.property_id where o.property_id=p_property and p.business_type='hybrid';
 if rid is null then raise exception 'Approved linked hybrid outlet required' using errcode='42501';end if;
 perform bite_partner_stage_private.website_operational_scope(p_property,rid);
 return private.bite_room_charge_targets(p_property);
end $fn$;
create or replace function public.bite_room_charge_targets(p_property uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select bite_partner_stage_private.website_operational_room_targets(p_property)
$fn$;
revoke all on function public.bite_room_charge_targets(uuid),bite_partner_stage_private.website_operational_room_targets(uuid) from public,anon,authenticated,service_role;
grant execute on function public.bite_room_charge_targets(uuid),bite_partner_stage_private.website_operational_room_targets(uuid) to authenticated;
revoke all on function private.bite_room_charge_targets(uuid),private.create_order_with_items_and_table(uuid,text,text,text,text,jsonb,uuid) from public,anon,authenticated,service_role;

-- Route the locked canonical room writer through the actual hotel accounting
-- command rather than the reservation-only public staging entrypoint. Keep the
-- whole original idempotent quote, room charge, snapshot and recipe transaction.
CREATE OR REPLACE FUNCTION public.bite_owner_room_issue_v1(p_restaurant_id uuid, p_property_id uuid, p_request_id uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare prior jsonb;q jsonb;target jsonb;items jsonb;result jsonb;ord uuid;discount numeric;draftrow public.restaurant_pos_drafts;draftid uuid;stock jsonb;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'room_charge','charge_to_room');
 if p_payload->>'service' is null or p_payload->>'service' not in('room-service','dine-in','takeaway') then raise exception 'Choose a valid food service';end if;
 if not private.bite_outlet_enabled(p_restaurant_id,case p_payload->>'service' when 'room-service' then 'room_service' when 'dine-in' then 'dine_in' else 'takeaway' end) then raise exception 'Food service is disabled' using errcode='42501';end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'room.issue',p_payload);if prior is not null then return prior;end if;
 select x into target from jsonb_array_elements(private.bite_room_charge_targets(p_property_id)) x where x->>'folio_id'=p_payload->>'folio_id';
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
 result:=private.bite_hotel_account_command(p_property_id,'room_pos',jsonb_build_object('folio_id',p_payload->>'folio_id','restaurant_id',p_restaurant_id,'items',items,'channel','POS - Counter','fulfilment',case when p_payload->>'service'='room-service' then 'room_service' else 'served' end,'service_note',left(coalesce(p_payload->>'note',''),250),'discount',discount,'discount_reason',coalesce(p_payload->>'discount_reason','')),p_request_id);
 ord:=(result->>'order_id')::uuid;if ord is null then raise exception 'Canonical room order identity missing';end if;
 insert into public.bite_owner_room_pos_snapshots(order_id,restaurant_id,property_id,request_id,folio_id,room_id,stay_id,quote,discount_amount,discount_reason)
 values(ord,p_restaurant_id,p_property_id,p_request_id,(p_payload->>'folio_id')::uuid,nullif(target->>'room_id','')::uuid,nullif(target->>'stay_id','')::uuid,q,discount,p_payload->>'discount_reason');
 if to_regprocedure('private.owner_consume_recipe_order(uuid,uuid)') is not null then execute 'select private.owner_consume_recipe_order($1,$2)' into stock using ord,auth.uid();else stock:=jsonb_build_object('status','not_configured');end if;
 if draftid is not null then update public.restaurant_pos_drafts set owner_status='issued',owner_issued_order_id=ord where id=draftid;end if;
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'room.issue',ord,result||jsonb_build_object('stock',stock,'order_id',ord,'quote_token',md5(q::text),'total',(q->>'food_subtotal')::numeric-discount,'folio_id',p_payload->>'folio_id'));
end $function$;
revoke all on function public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

-- No raw writer, entitlement enrollment, general room command or new
-- internal-money action is opened here. Capability remains atomic_pos=false.
do $post$
declare b stage_pos_before;
begin
 select * into b from stage_pos_before;
 if b.orders_digest is distinct from (select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.id)::text,'[]')) from public.orders o)
 or b.financial_digest is distinct from (select md5(coalesce(jsonb_agg(to_jsonb(f) order by f.id)::text,'[]')) from public.order_financials f)
 or b.auth_count<>(select count(*) from auth.users)
 or exists(select 1 from private.bite_property_trials)
 or exists(select 1 from private.bite_trial_pos_bills)
 or exists(select 1 from private.bite_paid_subscription_bill_usage)
 or exists(select 1 from public.bite_folio_entries)
 or exists(select 1 from public.restaurant_order_payments)
 or exists(select 1 from public.restaurant_employee_payments)
 or exists(select 1 from public.restaurant_supplier_payments)
 or exists(select 1 from public.restaurant_customer_ledger_entries)
 or exists(select 1 from private.owner_expense_allocations)
 then raise exception 'Unexpected business data mutation';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname in('bite_property_trials','bite_trial_pos_bills','bite_paid_subscription_bill_usage') and (not c.relrowsecurity or has_table_privilege('anon',c.oid,'select,insert,update,delete') or has_table_privilege('authenticated',c.oid,'select,insert,update,delete') or has_table_privilege('service_role',c.oid,'select,insert,update,delete'))) then raise exception 'Unexpected usage ledger ACL';end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in('bite_owner_pos_issue_v1','bite_owner_room_issue_v1','create_pos_order_with_payment','record_restaurant_supplier_payment','record_restaurant_khata_receipt') and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute'))) then raise exception 'Raw issue/payment ACL changed';end if;
 if has_function_privilege('anon','public.bite_room_charge_targets(uuid)','execute') or has_function_privilege('service_role','public.bite_room_charge_targets(uuid)','execute') or not has_function_privilege('authenticated','public.bite_room_charge_targets(uuid)','execute') or (select prosecdef from pg_proc where oid='public.bite_room_charge_targets(uuid)'::regprocedure) then raise exception 'Room target ACL mismatch';end if;
end $post$;
commit;
