-- CLOSED HOSTED QA STAGING ONLY. Do not apply to production or recovery.
-- Canonical guards from baseline eaceb8968ad4854d5b942149193005cac267ff4c; reviewed lock 2d0455f99349a527ac1d2b111e0c7cdcb7c4414e.
-- Delta 19 1bee0a4246781b63cf53be949d8503d98da86967; delta 20 fc36a3e7f78faeaee954c0b3fe951151c4350b43. Preserve their exact inner statements.
-- Their service EXECUTE is deliberately revoked in this same transaction.
-- No existing QA order/menu/membership trigger changes, provider calls, new accounts,
-- or persistent business-data seeds. Only mapped owner setup and workspace open.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='90s';
SET LOCAL search_path=pg_catalog,public;
SET LOCAL check_function_bodies=true;
DO $guard$
DECLARE target text; n bigint; f text;
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.website_owner_context()') IS NULL
 OR to_regclass('bite_partner_stage_private.website_owner_identity') IS NULL
 OR (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR (SELECT count(*) FROM auth.users)<>1
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.bite_property_members)
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR NOT has_function_privilege('authenticated','public.bite_owner_context()','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_create_property(text,text,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_hotel_workspace(uuid)','EXECUTE')
 OR to_regprocedure('bite_partner_stage_private.website_create_property(text,text,uuid)') IS NOT NULL
 OR to_regprocedure('bite_partner_stage_private.website_hotel_workspace(uuid)') IS NOT NULL
 OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND NOT t.tgisinternal)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid='public.orders'::regclass AND t.tgname='record_order_status_history_trigger' AND NOT t.tgisinternal)
 OR EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bite_live_checkout_intents' AND column_name LIKE 'provider_reconcil%')
 THEN RAISE EXCEPTION 'Not the expected closed website staging predecessor'; END IF;
 FOREACH target IN ARRAY ARRAY['bite_folio_entries','bite_property_expenses','bite_live_checkout_intents','restaurant_cashbook_closings','restaurant_cashbook_manual_entries','restaurant_customer_ledger_entries','restaurant_employee_payments','restaurant_employees','restaurant_purchases','restaurant_suppliers']::text[] LOOP
  IF to_regclass('public.'||target) IS NULL THEN RAISE EXCEPTION 'Missing guard target'; END IF;
  EXECUTE format('SELECT count(*) FROM public.%I',target) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'New guard target no longer empty'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.bite_refund_jobs) THEN RAISE EXCEPTION 'Refund jobs not empty'; END IF;
 FOREACH f IN ARRAY ARRAY['private.bite_guard_combined_hotel_day()','private.bite_guard_combined_restaurant_day()','private.bite_guard_outlet_module()','private.bite_guard_restaurant_staff()','public.guard_cashbook_manual_entry()','public.set_cashbook_manual_updated_at()','public.guard_customer_ledger_entry()','public.guard_employee_payment()','public.guard_employee_record_tenant()','public.set_employee_record_updated_at()','public.guard_restaurant_supplier_identity()','public.set_restaurant_supplier_updated_at()','public.guard_cashbook_source_date()','public.guard_restaurant_purchase_links()','public.bite_guard_supplier_paid_purchase()','public.calculate_cashbook_closing()','public.bite_claim_live_checkout_v1(uuid,uuid,timestamptz,text)','public.bite_record_live_checkout_unpaid_v1(uuid,uuid,timestamptz,text,text,numeric,text,text,text[])','public.bite_record_live_checkout_paid_conflict_v1(uuid,uuid,text,numeric,text)','public.bite_record_verified_refund_observation(uuid,text,text,numeric,text)']::text[] LOOP
  IF to_regprocedure(f) IS NOT NULL THEN RAISE EXCEPTION 'Existing routine collision: %',f; END IF;
 END LOOP;
END $guard$;
CREATE OR REPLACE FUNCTION private.bite_guard_combined_hotel_day()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p uuid;d1 date;d2 date;begin
 if coalesce(current_setting('bite.owner_data_reset',true),'')=coalesce(to_jsonb(new)->>'property_id',to_jsonb(old)->>'property_id') and private.bite_property_role(coalesce(to_jsonb(new)->>'property_id',to_jsonb(old)->>'property_id')::uuid)='owner' then if TG_OP='DELETE' then return old;else return new;end if;end if;
 p:=case when TG_OP='DELETE' then old.property_id else new.property_id end;
 perform 1 from public.bite_properties where id=p for update;
 if TG_OP<>'INSERT' then d1:=case when TG_TABLE_NAME='bite_property_expenses' then (to_jsonb(old)->>'expense_date')::date else ((to_jsonb(old)->>'created_at')::timestamptz at time zone 'Asia/Kolkata')::date end;end if;
 if TG_OP<>'DELETE' then d2:=case when TG_TABLE_NAME='bite_property_expenses' then (to_jsonb(new)->>'expense_date')::date else ((to_jsonb(new)->>'created_at')::timestamptz at time zone 'Asia/Kolkata')::date end;end if;
 if exists(select 1 from public.bite_property_shift_closings where property_id=p and locked and shift_date in (d1,d2)) then raise exception 'Combined property day is locked. Use a reviewed later-day correction';end if;
 if TG_OP='DELETE' then return old;end if;return new;end $function$;

CREATE OR REPLACE FUNCTION private.bite_guard_combined_restaurant_day()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a jsonb;b jsonb;old_r uuid;new_r uuid;old_d date;new_d date;k1 bigint;k2 bigint;begin
 -- Never block activation/correction of a paid marketplace order because of a
 -- local drawer closing. Gateway operations keep their original safeguards.
 if TG_TABLE_NAME='orders' then
  if TG_OP='DELETE' then if coalesce(old.channel,'') not like 'POS - %' then return old;end if;
  elsif coalesce(new.channel,'') not like 'POS - %' then return new;end if;
 end if;
 if TG_OP<>'INSERT' then a:=to_jsonb(old);old_r:=(a->>'restaurant_id')::uuid;old_d:=case when TG_ARGV[0]='order_date' then ((a->>'order_date')::timestamptz at time zone 'Asia/Kolkata')::date else (a->>TG_ARGV[0])::date end;end if;
 if TG_OP<>'DELETE' then b:=to_jsonb(new);new_r:=(b->>'restaurant_id')::uuid;new_d:=case when TG_ARGV[0]='order_date' then ((b->>'order_date')::timestamptz at time zone 'Asia/Kolkata')::date else (b->>TG_ARGV[0])::date end;end if;
 k1:=case when old_r is not null then hashtextextended('bite.cashbook.day.v1|'||old_r::text||'|'||old_d::text,0)end;
 k2:=case when new_r is not null then hashtextextended('bite.cashbook.day.v1|'||new_r::text||'|'||new_d::text,0)end;
 if k1 is not null and k2 is not null then perform pg_advisory_xact_lock(least(k1,k2));if k1<>k2 then perform pg_advisory_xact_lock(greatest(k1,k2));end if;
 elsif k1 is not null then perform pg_advisory_xact_lock(k1);elsif k2 is not null then perform pg_advisory_xact_lock(k2);end if;
 if exists(select 1 from public.bite_property_outlets o join public.bite_property_shift_closings c on c.property_id=o.property_id where c.locked and ((o.restaurant_id=old_r and c.shift_date=old_d) or (o.restaurant_id=new_r and c.shift_date=new_d))) then raise exception 'Combined property day is locked. Use a reviewed later-day correction';end if;
 if TG_OP='DELETE' then return old;end if;return new;end $function$;

CREATE OR REPLACE FUNCTION private.bite_guard_outlet_module()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rid uuid;cap text;begin
 if TG_OP='DELETE' then rid:=old.restaurant_id;else rid:=new.restaurant_id;end if;
 perform 1 from public.bite_properties p join public.bite_property_outlets o on o.property_id=p.id where o.restaurant_id=rid for update of p;
 if TG_TABLE_NAME='orders' then
  cap:=case when new.channel like 'POS - %' then 'restaurant_pos' else 'online_food_orders' end;
  if new.channel='POS - Dine-in' and not private.bite_outlet_enabled(rid,'dine_in') then raise exception 'Dine-in disabled for this outlet' using errcode='42501';end if;
  if new.channel='POS - Takeaway' and not private.bite_outlet_enabled(rid,'takeaway') then raise exception 'Takeaway disabled for this outlet' using errcode='42501';end if;
 elsif TG_TABLE_NAME='bite_live_checkout_intents' then cap:='online_food_orders';
 else cap:='restaurant_menu';end if;
 if not private.bite_outlet_enabled(rid,cap) then raise exception 'Business module disabled for this outlet' using errcode='42501';end if;
 if TG_OP='DELETE' then return old;end if;return new;
end $function$;

CREATE OR REPLACE FUNCTION private.bite_guard_restaurant_staff()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare row_data jsonb;rid uuid;oid uuid;pid uuid;permission text;
begin
 row_data:=case when TG_OP='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 rid:=case when TG_TABLE_NAME='restaurants' then (row_data->>'id')::uuid else nullif(row_data->>'restaurant_id','')::uuid end;
 if rid is null then oid:=nullif(row_data->>'order_id','')::uuid;select restaurant_id into rid from public.orders where id=oid;end if;
 if rid is null and TG_TABLE_NAME='restaurant_purchase_items' then execute 'select restaurant_id from public.restaurant_purchases where id=$1' into rid using (row_data->>'purchase_id')::uuid;end if;
 if rid is null then if TG_OP='DELETE' then return old;else return new;end if;end if;
 if TG_OP='INSERT' and oid is not null and exists(select 1 from public.orders where id=oid and customer_id=auth.uid() and coalesce(channel,'') not like 'POS - %') then return new;end if;
 -- Ordinary customers can still place and read their own food orders.
 if TG_TABLE_NAME='orders' and TG_OP='INSERT' and nullif(row_data->>'customer_id','')::uuid=auth.uid() then if TG_OP='DELETE' then return old;else return new;end if;end if;
 select o.property_id into pid from public.bite_property_outlets o join public.bite_property_members m on m.property_id=o.property_id and m.user_id=auth.uid() where o.restaurant_id=rid limit 1;
 if pid is not null and private.bite_property_role(pid) is distinct from 'owner'
 and not exists(select 1 from public.restaurant_members where restaurant_id=rid and user_id=auth.uid() and role='owner') then
  perform 1 from public.bite_properties where id=pid for update;
  if TG_OP='DELETE' then raise exception 'Only the hotel owner can delete records' using errcode='42501';end if;
  permission:=TG_ARGV[0];
  if TG_TABLE_NAME='orders' then permission:=case when coalesce(row_data->>'channel','') like 'POS - %' then 'pos_entry' else 'orders_manage' end;end if;
  if not private.bite_restaurant_staff_can(rid,permission) and not(permission='pos_entry' and coalesce(current_setting('bite.staff_room_charge_scope',true),'')=pid::text and private.bite_staff_can(pid,'room_charge')) then raise exception 'Owner has not allowed this operation' using errcode='42501';end if;
 end if;
 if TG_OP='DELETE' then return old;else return new;end if;
end $function$;

CREATE OR REPLACE FUNCTION public.bite_guard_supplier_paid_purchase()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare later_total numeric;
begin
 select coalesce(sum(amount),0) into later_total
 from public.restaurant_supplier_payments
 where purchase_id=old.id and restaurant_id=old.restaurant_id;
 if later_total>0 and (
    new.restaurant_id is distinct from old.restaurant_id or
    new.purchase_date is distinct from old.purchase_date or
    new.paid_amount is distinct from old.paid_amount or
    new.total_amount < old.paid_amount+later_total
 ) then
   raise exception 'This purchase has supplier payments. Change only non-financial details; record further payments separately.';
 end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION public.calculate_cashbook_closing()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_in numeric(14,2); v_out numeric(14,2);
begin
 if not public.has_restaurant_role(new.restaurant_id,array['owner']) then
  raise exception 'Only Owner can close the cashbook day';
 end if;
 select coalesce(sum(case when direction='in' then amount else 0 end),0),
        coalesce(sum(case when direction='out' then amount else 0 end),0)
 into v_in,v_out
 from public.restaurant_cashbook_entries
 where restaurant_id=new.restaurant_id and entry_date=new.close_date and payment_method='Cash';
 new.cash_in:=v_in;
 new.cash_out:=v_out;
 new.expected_cash:=new.opening_cash+v_in-v_out;
 new.difference:=new.counted_cash-new.expected_cash;
 new.closed_by:=auth.uid();
 new.closed_at:=now();
 return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_cashbook_manual_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='UPDATE' and (new.restaurant_id is distinct from old.restaurant_id or new.created_by is distinct from old.created_by) then
  raise exception 'Cashbook entry ownership fields are immutable';
 end if;
 if exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=coalesce(new.restaurant_id,old.restaurant_id) and c.close_date=coalesce(new.entry_date,old.entry_date))
  or (tg_op='UPDATE' and exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=old.restaurant_id and c.close_date=old.entry_date)) then
  raise exception 'This cashbook day is already closed';
 end if;
 return case when tg_op='DELETE' then old else new end;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_cashbook_source_date()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rid uuid; d date;
begin
 if tg_table_name='restaurant_expenses' then
  if tg_op='INSERT' then rid:=new.restaurant_id; d:=new.expense_date;
  elsif tg_op='UPDATE' then
   if exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=old.restaurant_id and c.close_date=old.expense_date)
    or exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=new.restaurant_id and c.close_date=new.expense_date) then raise exception 'This cashbook day is already closed'; end if;
   return new;
  else rid:=old.restaurant_id; d:=old.expense_date; end if;
 else
  if tg_op='INSERT' then rid:=new.restaurant_id; d:=new.purchase_date;
  elsif tg_op='UPDATE' then
   if exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=old.restaurant_id and c.close_date=old.purchase_date)
    or exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=new.restaurant_id and c.close_date=new.purchase_date) then raise exception 'This cashbook day is already closed'; end if;
   return new;
  else rid:=old.restaurant_id; d:=old.purchase_date; end if;
 end if;
 if exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=rid and c.close_date=d) then
  raise exception 'This cashbook day is already closed';
 end if;
 if tg_op='DELETE' then return old; else return new; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_customer_ledger_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare customer_restaurant uuid;
begin
 if not public.has_restaurant_role(new.restaurant_id,array['owner','manager','staff']) then
  raise exception 'Restaurant team access required';
 end if;
 select c.restaurant_id into customer_restaurant from public.restaurant_customers c where c.id=new.customer_id for update;
 if customer_restaurant is null or customer_restaurant<>new.restaurant_id then
  raise exception 'Customer must belong to the same restaurant';
 end if;
 if exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=new.restaurant_id and c.close_date=new.entry_date) then
  raise exception 'This cashbook day is already closed';
 end if;
 return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_employee_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare emp_restaurant uuid;
begin
 if not public.has_restaurant_role(new.restaurant_id,array['owner']) then raise exception 'Only Owner can record employee payments'; end if;
 select e.restaurant_id into emp_restaurant from public.restaurant_employees e where e.id=new.employee_id for update;
 if emp_restaurant is null or emp_restaurant<>new.restaurant_id then raise exception 'Employee must belong to the same restaurant'; end if;
 if exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=new.restaurant_id and c.close_date=new.payment_date) then
  raise exception 'This cashbook day is already closed';
 end if;
 return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_employee_record_tenant()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare emp_restaurant uuid;
begin
 if tg_op='UPDATE' then
  if new.restaurant_id is distinct from old.restaurant_id then raise exception 'Employee record restaurant ownership is immutable'; end if;
  if tg_table_name='restaurant_employees' then
   if new.created_by is distinct from old.created_by then raise exception 'Employee creator is immutable'; end if;
  elsif tg_table_name='restaurant_employee_attendance' then
   if new.recorded_by is distinct from old.recorded_by then raise exception 'Attendance recorder is immutable'; end if;
  elsif tg_table_name='restaurant_employee_leaves' then
   if new.created_by is distinct from old.created_by then raise exception 'Leave creator is immutable'; end if;
  end if;
 end if;
 if tg_table_name='restaurant_employees' then return new; end if;
 select e.restaurant_id into emp_restaurant from public.restaurant_employees e where e.id=new.employee_id;
 if emp_restaurant is null or emp_restaurant<>new.restaurant_id then raise exception 'Employee must belong to the same restaurant'; end if;
 if tg_table_name='restaurant_employee_leaves' then
  if tg_op='INSERT' then
   new.status:='Pending';new.approved_by:=null;new.approved_at:=null;
  elsif tg_op='UPDATE' then
   if new.status is distinct from old.status then
    if new.status in ('Approved','Rejected') then new.approved_by:=auth.uid();new.approved_at:=now();
    else new.approved_by:=null;new.approved_at:=null; end if;
   else
    new.approved_by:=old.approved_by;new.approved_at:=old.approved_at;
   end if;
  end if;
 end if;
 return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_restaurant_purchase_links()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' then
    if new.created_by is distinct from old.created_by then
      raise exception 'created_by is immutable';
    end if;
    if new.restaurant_id is distinct from old.restaurant_id then
      raise exception 'restaurant_id is immutable';
    end if;
  end if;
  if new.supplier_id is not null and not exists (
    select 1 from public.restaurant_suppliers s
    where s.id = new.supplier_id and s.restaurant_id = new.restaurant_id
  ) then
    raise exception 'Supplier must belong to the same restaurant';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_restaurant_supplier_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' and (new.created_by is distinct from old.created_by or new.restaurant_id is distinct from old.restaurant_id) then
    raise exception 'Supplier ownership fields are immutable';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_cashbook_manual_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin new.updated_at:=now(); return new; end;
$function$;

CREATE OR REPLACE FUNCTION public.set_employee_record_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ begin new.updated_at:=now();return new;end;$function$;

CREATE OR REPLACE FUNCTION public.set_restaurant_supplier_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin new.updated_at := now(); return new; end; $function$;
REVOKE ALL ON FUNCTION private.bite_guard_combined_hotel_day(),
 private.bite_guard_combined_restaurant_day(),
 private.bite_guard_outlet_module(),
 private.bite_guard_restaurant_staff(),
 public.guard_cashbook_manual_entry(),
 public.set_cashbook_manual_updated_at(),
 public.guard_customer_ledger_entry(),
 public.guard_employee_payment(),
 public.guard_employee_record_tenant(),
 public.set_employee_record_updated_at(),
 public.guard_restaurant_supplier_identity(),
 public.set_restaurant_supplier_updated_at(),
 public.guard_cashbook_source_date(),
 public.guard_restaurant_purchase_links(),
 public.bite_guard_supplier_paid_purchase(),
 public.calculate_cashbook_closing() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER bite_hotel_closed_day BEFORE INSERT OR DELETE OR UPDATE ON bite_folio_entries FOR EACH ROW EXECUTE FUNCTION private.bite_guard_combined_hotel_day();
CREATE TRIGGER bite_checkout_module_guard BEFORE INSERT ON bite_live_checkout_intents FOR EACH ROW EXECUTE FUNCTION private.bite_guard_outlet_module();
CREATE TRIGGER bite_hotel_closed_day BEFORE INSERT OR DELETE OR UPDATE ON bite_property_expenses FOR EACH ROW EXECUTE FUNCTION private.bite_guard_combined_hotel_day();
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_cashbook_closings FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('close_day');
CREATE TRIGGER restaurant_cashbook_closing_calculate BEFORE INSERT ON restaurant_cashbook_closings FOR EACH ROW EXECUTE FUNCTION calculate_cashbook_closing();
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_cashbook_manual_entries FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('daybook_entry');
CREATE TRIGGER restaurant_cashbook_manual_guard BEFORE INSERT OR DELETE OR UPDATE ON restaurant_cashbook_manual_entries FOR EACH ROW EXECUTE FUNCTION guard_cashbook_manual_entry();
CREATE TRIGGER restaurant_cashbook_manual_updated_at BEFORE UPDATE ON restaurant_cashbook_manual_entries FOR EACH ROW EXECUTE FUNCTION set_cashbook_manual_updated_at();
CREATE TRIGGER zz_bite_combined_day_guard BEFORE INSERT OR DELETE OR UPDATE ON restaurant_cashbook_manual_entries FOR EACH ROW EXECUTE FUNCTION private.bite_guard_combined_restaurant_day('entry_date');
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_customer_ledger_entries FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('payment_entry');
CREATE TRIGGER restaurant_customer_ledger_guard BEFORE INSERT ON restaurant_customer_ledger_entries FOR EACH ROW EXECUTE FUNCTION guard_customer_ledger_entry();
CREATE TRIGGER zz_bite_combined_day_guard BEFORE INSERT OR DELETE OR UPDATE ON restaurant_customer_ledger_entries FOR EACH ROW EXECUTE FUNCTION private.bite_guard_combined_restaurant_day('entry_date');
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_employee_payments FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('salary_manage');
CREATE TRIGGER restaurant_employee_payments_guard BEFORE INSERT ON restaurant_employee_payments FOR EACH ROW EXECUTE FUNCTION guard_employee_payment();
CREATE TRIGGER zz_bite_combined_day_guard BEFORE INSERT OR DELETE OR UPDATE ON restaurant_employee_payments FOR EACH ROW EXECUTE FUNCTION private.bite_guard_combined_restaurant_day('payment_date');
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_employees FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('staff_entry');
CREATE TRIGGER restaurant_employees_identity_guard BEFORE UPDATE ON restaurant_employees FOR EACH ROW EXECUTE FUNCTION guard_employee_record_tenant();
CREATE TRIGGER restaurant_employees_updated_at BEFORE UPDATE ON restaurant_employees FOR EACH ROW EXECUTE FUNCTION set_employee_record_updated_at();
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON restaurant_purchases FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('stock_entry');
CREATE TRIGGER restaurant_purchases_cashbook_lock BEFORE INSERT OR DELETE OR UPDATE ON restaurant_purchases FOR EACH ROW EXECUTE FUNCTION guard_cashbook_source_date();
CREATE TRIGGER restaurant_purchases_guard_links BEFORE INSERT OR UPDATE ON restaurant_purchases FOR EACH ROW EXECUTE FUNCTION guard_restaurant_purchase_links();
CREATE TRIGGER restaurant_purchases_updated_at BEFORE UPDATE ON restaurant_purchases FOR EACH ROW EXECUTE FUNCTION set_restaurant_supplier_updated_at();
CREATE TRIGGER restaurant_supplier_paid_purchase_guard BEFORE UPDATE ON restaurant_purchases FOR EACH ROW EXECUTE FUNCTION bite_guard_supplier_paid_purchase();
CREATE TRIGGER zz_bite_combined_day_guard BEFORE INSERT OR DELETE OR UPDATE ON restaurant_purchases FOR EACH ROW EXECUTE FUNCTION private.bite_guard_combined_restaurant_day('purchase_date');
CREATE TRIGGER restaurant_suppliers_guard_identity BEFORE UPDATE ON restaurant_suppliers FOR EACH ROW EXECUTE FUNCTION guard_restaurant_supplier_identity();
CREATE TRIGGER restaurant_suppliers_updated_at BEFORE UPDATE ON restaurant_suppliers FOR EACH ROW EXECUTE FUNCTION set_restaurant_supplier_updated_at();
-- STAGING CANDIDATE. Not a deployed migration.
-- Apply only after verified backup/restore and coordinated Edge/provider rollout.
-- One unresolved external payment attempt per authenticated customer; drafts remain allowed.
-- Keep provider evidence on the canonical intent. No new billing or ledger.
alter table public.bite_live_checkout_intents
 add column if not exists provider_reconciliation_state text,
 add column if not exists provider_reconciled_at timestamptz,
 add column if not exists provider_reconciled_attempt_at timestamptz,
 add column if not exists provider_reconciled_reference text,
 add column if not exists provider_reconciled_order_state text,
 add column if not exists provider_reconciled_payment_states text[];

-- Do not backfill unpaid from historical expiry, age, 404, or client claims.
create or replace function public.bite_claim_live_checkout_v1(
 p_customer uuid,p_intent uuid,p_expected_attempt timestamptz,p_expected_reference text
) returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare i public.bite_live_checkout_intents%rowtype;
 other_id uuid; claimed timestamptz;
begin
 if p_customer is null or p_intent is null then
  raise exception 'Scoped payment claim required' using errcode='22023';
 end if;
 -- Serialize the existing customer checkout namespace, not all restaurants.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bite-checkout-user:'||p_customer::text,0));
 select * into i from public.bite_live_checkout_intents where id=p_intent and customer_id=p_customer for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 if i.status<>'awaiting_payment' or i.provider_attempted_at is distinct from p_expected_attempt
    or i.provider_order_id is distinct from p_expected_reference then
  return jsonb_build_object('status','payment_check_required');
 end if;
 select x.id into other_id from public.bite_live_checkout_intents x
 where x.customer_id=p_customer and x.id<>p_intent and (
  x.status='payment_verified'
  or (x.status='activated' and x.activated_order_id is null)
  or ((x.provider_attempted_at is not null or x.provider_order_id is not null)
      and not (x.status='activated' and x.activated_order_id is not null)
      and not (x.status='expired' and x.provider_reconciliation_state is not distinct from 'unpaid'
           and x.provider_reconciled_at is not null
           and x.provider_reconciled_attempt_at is not distinct from x.provider_attempted_at
           and x.provider_reconciled_reference is not distinct from x.provider_order_id))
 ) order by x.created_at,x.id limit 1;
 if found then return jsonb_build_object('status','previous_payment_unresolved','intent_id',other_id);end if;
 -- A checkout prepared before a different payment was activated may be a retry
 -- with a new client key. Require review/new intent, not silent second charge.
 select x.id into other_id from public.bite_live_checkout_intents x
 where x.customer_id=p_customer and x.id<>p_intent
   and x.status='activated' and x.activated_order_id is not null
   and x.updated_at>=i.created_at
 order by x.updated_at desc,x.id limit 1;
 if found then return jsonb_build_object('status','previous_order_review','intent_id',other_id);end if;
 claimed:=greatest(clock_timestamp(),coalesce(i.provider_attempted_at+'1 microsecond'::interval,'-infinity'::timestamptz));
 update public.bite_live_checkout_intents set provider_attempted_at=claimed,updated_at=clock_timestamp(),
  provider_reconciliation_state=null,provider_reconciled_at=null,provider_reconciled_attempt_at=null,
  provider_reconciled_reference=null,provider_reconciled_order_state=null,provider_reconciled_payment_states=null
 where id=p_intent and customer_id=p_customer;
 return jsonb_build_object('status','claimed','claimed_at',claimed);
end $fn$;

-- Only an authenticated server which fetched the provider order AND the entire
-- payments list may call this function. These are normalized observations,
-- never browser-provided evidence. PAID/unknown/404 cannot release this guard.
create or replace function public.bite_record_live_checkout_unpaid_v1(
 p_customer uuid,p_intent uuid,p_expected_attempt timestamptz,p_expected_reference text,
 p_provider_reference text,p_amount numeric,p_currency text,p_order_state text,p_payment_states text[]
) returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare i public.bite_live_checkout_intents%rowtype; canonical text;
begin
 if p_customer is null or p_intent is null then raise exception 'Scoped reconciliation required' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bite-checkout-user:'||p_customer::text,0));
 select * into i from public.bite_live_checkout_intents where id=p_intent and customer_id=p_customer for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 canonical:='bite_live_'||replace(i.id::text,'-','');
 if i.status='activated' and i.activated_order_id is not null then
  return jsonb_build_object('status','activated','order_id',i.activated_order_id);
 end if;
 if i.status not in('awaiting_payment','expired')
    or (i.provider_attempted_at is null and i.provider_order_id is null)
    or i.provider_attempted_at is distinct from p_expected_attempt
    or i.provider_order_id is distinct from p_expected_reference
    or (i.provider_order_id is not null and i.provider_order_id<>canonical)
    or p_provider_reference is distinct from canonical
    or p_amount is distinct from i.amount or p_currency is distinct from 'INR' or i.currency<>'INR'
    or p_order_state is null or p_order_state not in('EXPIRED','TERMINATED')
    or p_payment_states is null or array_position(p_payment_states,null) is not null
    or not (p_payment_states <@ array['FAILED','USER_DROPPED','NOT_ATTEMPTED']::text[]) then
  return jsonb_build_object('status','payment_check_required');
 end if;
 if i.provider_reconciliation_state='paid_conflict' then
  return jsonb_build_object('status','payment_check_required');
 end if;
 update public.bite_live_checkout_intents set status='expired',provider_order_id=canonical,
  provider_reconciliation_state='unpaid',provider_reconciled_at=clock_timestamp(),
  provider_reconciled_attempt_at=i.provider_attempted_at,provider_reconciled_reference=canonical,
  provider_reconciled_order_state=p_order_state,provider_reconciled_payment_states=p_payment_states,
  updated_at=clock_timestamp()
 where id=i.id and customer_id=p_customer;
 return jsonb_build_object('status','expired','verified_unpaid',true);
end $fn$;

-- A late authenticated PAID observation against an expired intent invalidates
-- unpaid evidence without inventing an order or refund. Support must reconcile.
create or replace function public.bite_record_live_checkout_paid_conflict_v1(
 p_customer uuid,p_intent uuid,p_provider_reference text,p_amount numeric,p_currency text
) returns boolean language plpgsql security invoker set search_path='' as $fn$
declare i public.bite_live_checkout_intents%rowtype;
begin
 if p_customer is null or p_intent is null then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bite-checkout-user:'||p_customer::text,0));
 select * into i from public.bite_live_checkout_intents where id=p_intent and customer_id=p_customer for update;
 if not found or i.status<>'expired' or (i.provider_attempted_at is null and i.provider_order_id is null)
    or p_provider_reference is distinct from ('bite_live_'||replace(i.id::text,'-',''))
    or (i.provider_order_id is not null and i.provider_order_id<>p_provider_reference)
    or p_amount is distinct from i.amount or p_currency is distinct from 'INR' or i.currency<>'INR' then return false;end if;
 update public.bite_live_checkout_intents set provider_reconciliation_state='paid_conflict',
  provider_reconciled_at=clock_timestamp(),provider_reconciled_attempt_at=i.provider_attempted_at,
  provider_reconciled_reference=p_provider_reference,provider_reconciled_order_state='PAID',
  provider_reconciled_payment_states=null,updated_at=clock_timestamp()
 where id=i.id and customer_id=p_customer;
 return true;
end $fn$;
revoke all on function public.bite_claim_live_checkout_v1(uuid,uuid,timestamptz,text) from public,anon,authenticated;
revoke all on function public.bite_record_live_checkout_unpaid_v1(uuid,uuid,timestamptz,text,text,numeric,text,text,text[]) from public,anon,authenticated;
revoke all on function public.bite_record_live_checkout_paid_conflict_v1(uuid,uuid,text,numeric,text) from public,anon,authenticated;
grant execute on function public.bite_claim_live_checkout_v1(uuid,uuid,timestamptz,text) to service_role;
grant execute on function public.bite_record_live_checkout_unpaid_v1(uuid,uuid,timestamptz,text,text,numeric,text,text,text[]) to service_role;
grant execute on function public.bite_record_live_checkout_paid_conflict_v1(uuid,uuid,text,numeric,text) to service_role;

-- Cashfree provider-observed refund status, no refund initiation.
-- Trusted callers MUST fetch the original PAID order and exact refund from
-- Cashfree first. This service-only RPC records external financial facts;
-- local approval is not a prerequisite for observing an already-refunded sum.
-- It never marks bank credit / restaurant vendor settlement.
create or replace function public.bite_record_verified_refund_observation(
 p_job_id uuid,p_provider_refund_id text,p_status text,p_amount numeric,p_currency text)
returns text language plpgsql security definer set search_path='' as $$
declare j public.bite_refund_jobs%rowtype;
        o public.orders%rowtype;
        i public.bite_live_checkout_intents%rowtype;
        f public.order_financials%rowtype;
        v_refunded numeric;
        v_next_status text;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'') <> 'service_role'
    and coalesce(auth.jwt()->>'role','') <> 'service_role' then
   raise exception 'Service role required';
 end if;
 if p_status is null or p_provider_refund_id is null
    or p_status not in ('SUCCESS','PENDING','PENDING_APPROVAL','CANCELLED','ONHOLD','FAILED','REJECTED','NOT_INITIATED')
    or p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity')
    or p_amount<=0 or p_currency is distinct from 'INR' then
   raise exception 'Untrusted provider evidence';
 end if;
 select * into j from public.bite_refund_jobs where id=p_job_id for update;
 if not found or j.provider_refund_id is distinct from p_provider_refund_id
    or j.amount is distinct from p_amount then
   raise exception 'Provider refund job mismatch';
 end if;
 if j.status='succeeded' then
   -- Duplicate and out-of-order events never reverse a recorded SUCCESS.
   if j.provider_status='SUCCESS' then return 'succeeded'; end if;
   raise exception 'Inconsistent previously recorded refund';
 end if;
 -- A provider-verified *empty order refund list* can be recorded without
 -- converting an internal approval to a cash transfer or overriding an
 -- already observed real Cashfree refund lifecycle.
 if p_status='NOT_INITIATED' and j.provider_status is not null
    and j.provider_status<>'NOT_INITIATED' then return 'provider_status_unchanged'; end if;
 select * into o from public.orders where id=j.order_id;
 select * into i from public.bite_live_checkout_intents where activated_order_id=j.order_id;
 select * into f from public.order_financials where order_id=j.order_id for update;
 if o.id is null or i.id is null or f.id is null
    or o.channel<>'Own Platform' or coalesce(o.is_demo,false)
    or o.id is distinct from j.order_id
    or o.restaurant_id is distinct from j.restaurant_id
    or o.customer_id is distinct from j.customer_id
    or i.activated_order_id is distinct from o.id
    or i.restaurant_id is distinct from j.restaurant_id
    or i.customer_id is distinct from j.customer_id
    or i.status<>'activated' or i.currency<>'INR'
    or i.provider_order_id is distinct from 'bite_live_'||replace(i.id::text,'-','')
    or o.amount is distinct from i.amount
    or f.restaurant_id is distinct from j.restaurant_id
    or f.currency<>'INR' or f.customer_payable_amount is distinct from i.amount
    or f.payment_status not in ('paid','partially_refunded','refunded')
    or p_amount>i.amount then
   raise exception 'Original paid order and refund scope mismatch';
 end if;
 if p_status='NOT_INITIATED' and coalesce(f.refund_amount_actual,0)<>0 then
   raise exception 'Previously recorded refund requires reconciliation';
 end if;
 v_next_status:=j.status;
 if p_status='SUCCESS' then
   if coalesce(f.refund_amount_actual,0)<>0 then
     -- A different earlier refund or an ambiguous already-posted amount
     -- requires human reconciliation, never automatic double counting.
     raise exception 'Earlier refund total requires reconciliation';
   end if;
   v_refunded:=f.refund_amount_actual+j.amount;
   if v_refunded>f.customer_payable_amount then
     raise exception 'Refund exceeds original collection';
   end if;
   update public.order_financials
   set refund_amount_actual=v_refunded,
       payment_status=case when v_refunded=f.customer_payable_amount
                           then 'refunded' else 'partially_refunded' end
   where id=f.id;
   v_next_status:='succeeded';
 elsif p_status in ('FAILED','CANCELLED','REJECTED') then
   -- Provider-declined attempts do not create an authorization for new money.
   v_next_status:=case when j.status in ('processing','submitted')
                      then 'failed' else j.status end;
 elsif p_status<>'NOT_INITIATED' and j.status in ('processing','submitted') then
   v_next_status:='submitted';
 end if;
 update public.bite_refund_jobs
 set status=v_next_status,
     provider_status=p_status,
     provider_checked_at=clock_timestamp(),
     updated_at=clock_timestamp(),
     last_error=null
 where id=j.id;
 return v_next_status;
end $$;
revoke all on function public.bite_record_verified_refund_observation(uuid,text,text,numeric,text)
 from public,anon,authenticated;
grant execute on function public.bite_record_verified_refund_observation(uuid,text,text,numeric,text)
 to service_role;

REVOKE ALL ON FUNCTION public.bite_claim_live_checkout_v1(uuid,uuid,timestamptz,text),
 public.bite_record_live_checkout_unpaid_v1(uuid,uuid,timestamptz,text,text,numeric,text,text,text[]),
 public.bite_record_live_checkout_paid_conflict_v1(uuid,uuid,text,numeric,text),
 public.bite_record_verified_refund_observation(uuid,text,text,numeric,text) FROM PUBLIC,anon,authenticated,service_role;
-- Staging-only guarded adapters retain the public frontend's exact signatures.
-- Reuse the existing session + pinned outlet-owner check. No broad private schema grant.
CREATE FUNCTION bite_partner_stage_private.website_create_property(p_name text,p_type text,p_request uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $stage$
BEGIN
 PERFORM bite_partner_stage_private.website_owner_context();
 RETURN private.bite_create_property(p_name,p_type,p_request);
END $stage$;
CREATE FUNCTION bite_partner_stage_private.website_hotel_workspace(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $stage$
BEGIN
 PERFORM bite_partner_stage_private.website_owner_context();
 IF private.bite_property_role(p_property) IS DISTINCT FROM 'owner' THEN
  RAISE EXCEPTION 'Scoped staging property owner required' USING errcode='42501';
 END IF;
 RETURN private.bite_hotel_workspace(p_property);
END $stage$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_create_property(text,text,uuid),bite_partner_stage_private.website_hotel_workspace(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_create_property(text,text,uuid),bite_partner_stage_private.website_hotel_workspace(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.bite_create_property(p_name text,p_type text,p_request uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $stage$ SELECT bite_partner_stage_private.website_create_property(p_name,p_type,p_request) $stage$;
CREATE OR REPLACE FUNCTION public.bite_hotel_workspace(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $stage$ SELECT bite_partner_stage_private.website_hotel_workspace(p_property) $stage$;
REVOKE ALL ON FUNCTION public.bite_create_property(text,text,uuid),public.bite_hotel_workspace(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_create_property(text,text,uuid),public.bite_hotel_workspace(uuid) TO authenticated;
-- New scoped rollback-only onboarding check. Claims are set by database test role,
-- not a signed JWT or hosted browser acceptance. No test order/receipt/payment.
DO $verify$
DECLARE actor uuid; sid uuid; req uuid:=gen_random_uuid(); pid uuid; pid2 uuid; v jsonb; claims jsonb; wrong uuid:=gen_random_uuid();
BEGIN
 SELECT i.user_id,s.id INTO STRICT actor,sid
 FROM bite_partner_stage_private.website_owner_identity i
 JOIN LATERAL(SELECT a.id FROM auth.sessions a WHERE a.user_id=i.user_id AND (a.not_after IS NULL OR a.not_after>now()) ORDER BY a.created_at DESC LIMIT 1)s ON true;
 BEGIN
  claims:=jsonb_build_object('sub',actor::text,'role','authenticated','session_id',sid::text,'exp',floor(extract(epoch FROM now()+interval '5 minutes')));
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  PERFORM set_config('request.jwt.claim',claims::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user<>'authenticated' THEN RAISE EXCEPTION 'Role simulation unavailable'; END IF;
  SELECT public.bite_create_property('ROLLBACK ONLY - isolated setup verification','hotel',req) INTO pid;
  SELECT public.bite_create_property('ROLLBACK ONLY - isolated setup verification','hotel',req) INTO pid2;
  IF pid IS NULL OR pid2 IS DISTINCT FROM pid THEN RAISE EXCEPTION 'Setup idempotency failed'; END IF;
  SELECT public.bite_hotel_workspace(pid) INTO v;
  IF jsonb_typeof(v) IS DISTINCT FROM 'object' OR v->'rooms' IS DISTINCT FROM '[]'::jsonb OR v->'stays' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Empty workspace read failed'; END IF;
  BEGIN PERFORM public.bite_hotel_workspace(wrong); RAISE EXCEPTION 'Unknown property unexpectedly visible'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_set(claims,'{session_id}',to_jsonb(wrong::text))::text,true);
  PERFORM set_config('request.jwt.claim',jsonb_set(claims,'{session_id}',to_jsonb(wrong::text))::text,true);
  BEGIN PERFORM public.bite_create_property('DENY ONLY','hotel',gen_random_uuid()); RAISE EXCEPTION 'Invalid session write unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'SET LOCAL ROLE NONE';
  RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Rollback successful isolated setup verification';
 EXCEPTION WHEN SQLSTATE 'BX001' THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_property_members) OR EXISTS(SELECT 1 FROM public.bite_businesses) THEN RAISE EXCEPTION 'Verification data persisted'; END IF;
END $verify$;
DO $post$
DECLARE r name; f text; target text;
BEGIN
 IF (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND c.relname=ANY(ARRAY['bite_folio_entries','bite_property_expenses','bite_live_checkout_intents','restaurant_cashbook_closings','restaurant_cashbook_manual_entries','restaurant_customer_ledger_entries','restaurant_employee_payments','restaurant_employees','restaurant_purchases','restaurant_suppliers']::text[]) AND NOT t.tgisinternal AND t.tgenabled='O')<>26
 OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND NOT t.tgisinternal)<>27
 OR (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='bite_live_checkout_intents' AND column_name=ANY(ARRAY['provider_reconciliation_state','provider_reconciled_at','provider_reconciled_attempt_at','provider_reconciled_reference','provider_reconciled_order_state','provider_reconciled_payment_states']))<>6
 OR NOT has_function_privilege('authenticated','public.bite_create_property(text,text,uuid)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.bite_hotel_workspace(uuid)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.bite_owner_context()','EXECUTE')
 OR has_schema_privilege('authenticated','private','USAGE')
 OR has_function_privilege('authenticated','public.bite_property_command(uuid,text,jsonb,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_booking_with_deposit(uuid,text,jsonb,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_front_desk_command(uuid,text,jsonb,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_reservation_quote(uuid,jsonb)','EXECUTE')
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.bite_live_checkout_intents)
 OR EXISTS(SELECT 1 FROM public.bite_refund_jobs)
 THEN RAISE EXCEPTION 'Unexpected guard/activation state'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role']::name[] LOOP
  FOREACH f IN ARRAY ARRAY['private.bite_guard_combined_hotel_day()','private.bite_guard_combined_restaurant_day()','private.bite_guard_outlet_module()','private.bite_guard_restaurant_staff()','public.guard_cashbook_manual_entry()','public.set_cashbook_manual_updated_at()','public.guard_customer_ledger_entry()','public.guard_employee_payment()','public.guard_employee_record_tenant()','public.set_employee_record_updated_at()','public.guard_restaurant_supplier_identity()','public.set_restaurant_supplier_updated_at()','public.guard_cashbook_source_date()','public.guard_restaurant_purchase_links()','public.bite_guard_supplier_paid_purchase()','public.calculate_cashbook_closing()','public.bite_claim_live_checkout_v1(uuid,uuid,timestamptz,text)','public.bite_record_live_checkout_unpaid_v1(uuid,uuid,timestamptz,text,text,numeric,text,text,text[])','public.bite_record_live_checkout_paid_conflict_v1(uuid,uuid,text,numeric,text)','public.bite_record_verified_refund_observation(uuid,text,text,numeric,text)']::text[] LOOP
   IF has_function_privilege(r,to_regprocedure(f),'EXECUTE') THEN RAISE EXCEPTION 'Guard/provider ACL unexpectedly open'; END IF;
  END LOOP;
  FOREACH target IN ARRAY ARRAY['bite_folio_entries','bite_property_expenses','bite_live_checkout_intents','restaurant_cashbook_closings','restaurant_cashbook_manual_entries','restaurant_customer_ledger_entries','restaurant_employee_payments','restaurant_employees','restaurant_purchases','restaurant_suppliers']::text[] LOOP
   IF has_table_privilege(r,'public.'||target,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(r,'public.'||target,'SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'New table ACL unexpectedly open'; END IF;
  END LOOP;
  IF r<>'authenticated' AND (has_function_privilege(r,'public.bite_create_property(text,text,uuid)','EXECUTE') OR has_function_privilege(r,'public.bite_hotel_workspace(uuid)','EXECUTE')) THEN RAISE EXCEPTION 'Unexpected setup/workspace ACL'; END IF;
 END LOOP;
END $post$;
COMMIT;
