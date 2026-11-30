-- Current deployed guard definitions, read-only inventory 2026-11-30.
-- Pure function sources: no tenant/customer records or credentials.
CREATE OR REPLACE FUNCTION public.guard_restaurant_order_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 order_total numeric(14,2); order_channel text; order_status text;
 paid_total numeric(14,2); refund_total numeric(14,2); cancelled_total numeric(14,2);
begin
 if not public.has_restaurant_role(new.restaurant_id,array['owner','manager','staff']) then
  raise exception 'Restaurant team access required to record payment';
 end if;
 perform 1 from public.orders o where o.id=new.order_id and o.restaurant_id=new.restaurant_id for update;
 if not found then raise exception 'Order must belong to the same restaurant'; end if;
 select o.amount,o.channel,o.status into order_total,order_channel,order_status
 from public.orders o where o.id=new.order_id;
 if order_status in ('Rejected','Cancelled') then raise exception 'Cannot record a payment for a rejected or cancelled order'; end if;
 if order_channel not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then
  raise exception 'Manual payment entry is only for POS orders; online platform payments are provider managed';
 end if;
 select coalesce(sum(p.amount),0) into paid_total from public.restaurant_order_payments p where p.order_id=new.order_id;
 select coalesce(sum(r.refund_amount),0),coalesce(sum(r.cancelled_sale_amount),0)
 into refund_total,cancelled_total from public.restaurant_order_refunds r
 where r.order_id=new.order_id and r.restaurant_id=new.restaurant_id;
 if paid_total-refund_total+new.amount>order_total-cancelled_total then
  raise exception 'Payment exceeds the remaining order balance';
 end if;
 if exists(select 1 from public.restaurant_cashbook_closings c
  where c.restaurant_id=new.restaurant_id and c.close_date=new.payment_date) then
  raise exception 'This cashbook day is already closed';
 end if;
 return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_restaurant_order_refund()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 v_order_total numeric(14,2); v_channel text; v_status text;
 v_paid_total numeric(14,2); v_prior_refund numeric(14,2); v_prior_cancelled numeric(14,2);
begin
 if auth.uid() is null or not public.has_restaurant_role(new.restaurant_id,array['owner']) then
  raise exception 'Only restaurant Owner can record refunds';
 end if;
 perform 1 from public.orders o where o.id=new.order_id and o.restaurant_id=new.restaurant_id for update;
 if not found then raise exception 'Order must belong to the same restaurant'; end if;
 select o.amount,o.channel,o.status into v_order_total,v_channel,v_status
 from public.orders o where o.id=new.order_id and o.restaurant_id=new.restaurant_id;
 if v_channel not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then
  raise exception 'Refund recording is currently enabled only for POS orders';
 end if;
 if v_status not in ('Completed','Rejected','Cancelled') then
  raise exception 'Complete or cancel the order before recording a refund';
 end if;
 if new.created_by is distinct from auth.uid() then raise exception 'Refund creator must be the signed-in Owner'; end if;
 if new.refund_date is null then raise exception 'Refund date is required'; end if;
 if new.reason is null or length(btrim(new.reason))<2 then raise exception 'Refund reason is required'; end if;
 select coalesce(sum(p.amount),0) into v_paid_total
 from public.restaurant_order_payments p where p.order_id=new.order_id and p.restaurant_id=new.restaurant_id;
 select coalesce(sum(r.refund_amount),0),coalesce(sum(r.cancelled_sale_amount),0)
 into v_prior_refund,v_prior_cancelled
 from public.restaurant_order_refunds r where r.order_id=new.order_id and r.restaurant_id=new.restaurant_id;
 if new.refund_amount+v_prior_refund>v_paid_total then
  raise exception 'Refund cannot exceed the amount actually collected and not yet refunded';
 end if;
 if v_status='Completed' and new.refund_amount+v_prior_refund>new.cancelled_sale_amount+v_prior_cancelled then
  raise exception 'Returned money cannot exceed the sale amount cancelled';
 end if;
 if v_status in ('Rejected','Cancelled') and new.cancelled_sale_amount<>0 then
  raise exception 'Rejected or cancelled orders already have their sale reversed; enter only the actual refund amount';
 end if;
 if v_status='Completed' and new.cancelled_sale_amount+v_prior_cancelled>v_order_total then
  raise exception 'Cancelled sale amount cannot exceed the order total';
 end if;
 if exists(select 1 from public.restaurant_cashbook_closings c
   where c.restaurant_id=new.restaurant_id and c.close_date=new.refund_date) then
  raise exception 'This cashbook day is already closed';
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

create trigger enforce_order_status_transition before insert or update on public.orders for each row execute function public.enforce_order_status_transition();
create trigger guard_owner_order_mutable_fields before update on public.orders for each row execute function public.guard_owner_order_mutable_fields();
create trigger enforce_owner_order_status_updates before update on public.orders for each row execute function public.enforce_owner_order_status_updates();
create trigger validate_order_table_assignment before insert or update on public.orders for each row execute function public.validate_order_table_assignment();
create trigger guard_restaurant_order_payment before insert on public.restaurant_order_payments for each row execute function public.guard_restaurant_order_payment();
create trigger guard_restaurant_order_refund before insert on public.restaurant_order_refunds for each row execute function public.guard_restaurant_order_refund();
