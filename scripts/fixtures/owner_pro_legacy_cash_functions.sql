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
-- Synthetic test prerequisite: exact read-only inventoried function definitions; no production records.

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


CREATE OR REPLACE FUNCTION public.close_restaurant_cashbook_day(p_restaurant_id uuid, p_close_date date, p_opening_cash numeric, p_counted_cash numeric, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_in numeric(14,2); v_out numeric(14,2); v_expected numeric(14,2); v_id uuid;
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner']) then raise exception 'Only Owner can close the cashbook day'; end if;
 if p_opening_cash<0 or p_counted_cash<0 then raise exception 'Cash amounts cannot be negative'; end if;
 select coalesce(sum(case when direction='in' then amount else 0 end),0),
        coalesce(sum(case when direction='out' then amount else 0 end),0)
 into v_in,v_out
 from public.restaurant_cashbook_entries
 where restaurant_id=p_restaurant_id and entry_date=p_close_date and payment_method='Cash';
 v_expected:=p_opening_cash+v_in-v_out;
 insert into public.restaurant_cashbook_closings(
  restaurant_id,close_date,opening_cash,cash_in,cash_out,expected_cash,counted_cash,difference,notes,closed_by
 ) values(
  p_restaurant_id,p_close_date,p_opening_cash,v_in,v_out,v_expected,p_counted_cash,
  p_counted_cash-v_expected,nullif(p_notes,''),auth.uid()
 ) returning id into v_id;
 return v_id;
end;
$function$;


CREATE OR REPLACE FUNCTION public.void_unpaid_pos_order(p_order_id uuid, p_reason text DEFAULT 'Voided by restaurant owner'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_order public.orders%rowtype;
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found or v_order.channel <> 'POS - Counter' or v_order.is_demo
    or v_order.status<>'Received' or v_order.waived_off_amount<>0 then
   raise exception 'Only unpaid, open POS counter bills can be voided';
 end if;
 if not public.has_restaurant_role(v_order.restaurant_id,array['owner']) then
   raise exception 'Owner access required' using errcode='42501';
 end if;
 if exists(select 1 from public.restaurant_order_payments where order_id=p_order_id)
    or exists(select 1 from public.restaurant_order_refunds where order_id=p_order_id)
    or exists(select 1 from public.restaurant_cashbook_closings where restaurant_id=v_order.restaurant_id and close_date=timezone('Asia/Kolkata',v_order.order_date)::date) then
   raise exception 'Paid, refunded or closed-day bills cannot be voided';
 end if;
 update public.orders set status='Cancelled',
    status_note=left(coalesce(nullif(btrim(p_reason),''),'Voided by owner'),250)
 where id=p_order_id and restaurant_id=v_order.restaurant_id;
 return p_order_id;
end; $function$;


CREATE OR REPLACE FUNCTION public.replace_unpaid_pos_order(p_original_order_id uuid, p_restaurant_id uuid, p_order_code text, p_customer_name text, p_customer_phone text, p_items jsonb, p_paid_amount numeric, p_payment_method text, p_payment_date date, p_reference text, p_balance_action text, p_writeoff_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_order public.orders%rowtype;
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner']) then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 select * into v_order from public.orders
 where id=p_original_order_id and restaurant_id=p_restaurant_id for update;
 if not found or v_order.channel<>'POS - Counter' or v_order.is_demo
    or v_order.status<>'Received' or v_order.waived_off_amount<>0 then
  raise exception 'Only unpaid, open POS counter bills can be corrected';
 end if;
 if exists(select 1 from public.restaurant_order_payments where order_id=p_original_order_id)
    or exists(select 1 from public.restaurant_order_refunds where order_id=p_original_order_id)
    or exists(select 1 from public.restaurant_cashbook_closings where restaurant_id=p_restaurant_id and close_date=timezone('Asia/Kolkata',v_order.order_date)::date) then
  raise exception 'Paid, refunded or closed-day bills cannot be edited; use the refund/correction workflow';
 end if;
 update public.orders set status='Cancelled',status_note='Replaced by corrected POS bill'
 where id=p_original_order_id and restaurant_id=p_restaurant_id;
 return public.create_pos_order_with_balance_action(
   p_restaurant_id,p_order_code,p_customer_name,p_customer_phone,p_items,
   p_paid_amount,p_payment_method,p_payment_date,p_reference,p_balance_action,p_writeoff_reason
 );
end; $function$;


create trigger guard_cashbook_manual_entry before insert or update or delete on public.restaurant_cashbook_manual_entries for each row execute function public.guard_cashbook_manual_entry();

create trigger guard_cashbook_source_date before insert or update or delete on public.restaurant_expenses for each row execute function public.guard_cashbook_source_date();

create trigger guard_cashbook_source_date before insert or update or delete on public.restaurant_purchases for each row execute function public.guard_cashbook_source_date();

create trigger calculate_cashbook_closing before insert on public.restaurant_cashbook_closings for each row execute function public.calculate_cashbook_closing();
create trigger legacy_fixture_employee_payment before insert on public.restaurant_employee_payments for each row execute function public.guard_employee_payment();
