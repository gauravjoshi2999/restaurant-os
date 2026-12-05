-- Existing deployed definitions, read-only introspection on 2026-11-30.
-- Used only inside the disposable combined room integration fixture.
-- No application data, keys or customer records are present.
CREATE OR REPLACE FUNCTION public.create_order_financial_snapshot(p_order_id uuid, p_restaurant_discount numeric DEFAULT 0, p_platform_discount numeric DEFAULT 0, p_tax_amount numeric DEFAULT 0, p_delivery_fee numeric DEFAULT 0, p_tip_amount numeric DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_order public.orders%rowtype;
 v_subtotal numeric(14,2);
 v_commission_base numeric(14,2);
 v_rate numeric(5,2);
 v_commission numeric(14,2);
 v_customer_payable numeric(14,2);
 v_id uuid;
 v_can_adjust boolean;
begin
 if auth.uid() is null then raise exception 'Login required.'; end if;
 if coalesce(p_restaurant_discount,0)<0 or coalesce(p_platform_discount,0)<0
  or coalesce(p_tax_amount,0)<0 or coalesce(p_delivery_fee,0)<0 or coalesce(p_tip_amount,0)<0 then
  raise exception 'Discounts, tax, delivery and tip cannot be negative.';
 end if;
 select * into v_order from public.orders where id=p_order_id;
 if not found then raise exception 'Order not found.'; end if;
 v_can_adjust:=public.is_platform_admin() or public.has_restaurant_role(v_order.restaurant_id,array['owner','manager']);
 if not (v_can_adjust or public.is_restaurant_member(v_order.restaurant_id)) then
  raise exception 'You do not have access to this restaurant.';
 end if;
 if not v_can_adjust and (
  coalesce(p_restaurant_discount,0)<>0 or coalesce(p_platform_discount,0)<>0
  or coalesce(p_tax_amount,0)<>0 or coalesce(p_delivery_fee,0)<>0 or coalesce(p_tip_amount,0)<>0
 ) then
  raise exception 'Staff can create only a zero-adjustment financial snapshot. Ask an owner or manager to record adjustments.';
 end if;
 if exists(select 1 from public.order_financials where order_id=p_order_id) then
  raise exception 'A financial snapshot already exists for this order. Historical snapshots cannot be overwritten.';
 end if;
 select coalesce(sum(oi.line_total),0)::numeric(14,2) into v_subtotal
 from public.order_items oi where oi.order_id=p_order_id;
 if v_subtotal<>round(v_order.amount,2) then
  raise exception 'Order total does not match its item subtotal. Resolve the order items before recording financials.';
 end if;
 if coalesce(p_restaurant_discount,0)+coalesce(p_platform_discount,0)>v_subtotal then
  raise exception 'Combined discounts cannot exceed the food subtotal.';
 end if;
 if v_order.channel='Own Platform' then
  select coalesce(r.platform_commission_rate, ps.default_commission_rate, 10.00)
    into v_rate
  from public.restaurants r
  left join public.platform_settings ps on ps.id=1
  where r.id=v_order.restaurant_id;
  if v_rate is null then v_rate:=10.00; end if;
 elsif v_order.channel in ('Zomato (demo)','Swiggy (demo)','POS - Counter','POS - Takeaway','POS - Dine-in') then
  v_rate:=0.00;
 else
  raise exception 'Unknown order channel. No financial snapshot was created.';
 end if;
 v_commission_base:=round(v_subtotal-coalesce(p_restaurant_discount,0),2);
 v_commission:=round(v_commission_base*v_rate/100,2);
 v_customer_payable:=round(
  v_subtotal-coalesce(p_restaurant_discount,0)-coalesce(p_platform_discount,0)
  +coalesce(p_tax_amount,0)+coalesce(p_delivery_fee,0)+coalesce(p_tip_amount,0),2
 );
 insert into public.order_financials(
  order_id,restaurant_id,channel,food_subtotal,restaurant_discount,platform_discount,
  commissionable_food_value,commission_rate,commission_amount,tax_amount,delivery_fee,
  tip_amount,customer_payable_amount,created_by
 ) values(
  v_order.id,v_order.restaurant_id,v_order.channel,v_subtotal,
  coalesce(p_restaurant_discount,0),coalesce(p_platform_discount,0),
  v_commission_base,v_rate,v_commission,coalesce(p_tax_amount,0),
  coalesce(p_delivery_fee,0),coalesce(p_tip_amount,0),v_customer_payable,auth.uid()
 ) returning id into v_id;
 return v_id;
end;
$function$
;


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
  restaurant_id,order_code,channel,amount,status,customer_name,customer_phone,created_by,table_id
 ) values (
  p_restaurant_id,p_order_code,p_channel,v_total,'Received',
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

CREATE OR REPLACE FUNCTION public.create_pos_order_with_payment(p_restaurant_id uuid, p_order_code text, p_channel text, p_customer_name text, p_customer_phone text, p_items jsonb, p_paid_amount numeric DEFAULT 0, p_payment_method text DEFAULT NULL::text, p_payment_date date DEFAULT CURRENT_DATE, p_reference text DEFAULT NULL::text, p_table_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_order_id uuid; v_order_total numeric(14,2);
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner','manager','staff']) then
  raise exception 'Owner, Manager or Staff access required';
 end if;
 if p_channel not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then
  raise exception 'Invalid POS order type';
 end if;
 if p_paid_amount is null or p_paid_amount<0 then raise exception 'Paid amount cannot be negative'; end if;
 if p_paid_amount>0 and p_payment_method not in ('Cash','UPI','Card','Bank Transfer','Other') then
  raise exception 'Select a valid payment method';
 end if;
 if p_paid_amount>0 and p_payment_date is null then raise exception 'Payment date is required'; end if;
 if p_table_id is not null and p_channel <> 'POS - Dine-in' then
  raise exception 'Table assignment is only valid for Dine-in';
 end if;
 v_order_id:=private.create_order_with_items_and_table(
  p_restaurant_id,p_order_code,p_channel,p_customer_name,p_customer_phone,p_items,p_table_id
 );
 select o.amount into v_order_total from public.orders o where o.id=v_order_id;
 if p_paid_amount>v_order_total then raise exception 'Paid amount cannot exceed order total'; end if;
 if p_paid_amount>0 then
  insert into public.restaurant_order_payments(
   order_id,restaurant_id,amount,payment_method,payment_date,reference,created_by
  ) values(
   v_order_id,p_restaurant_id,p_paid_amount,p_payment_method,p_payment_date,
   nullif(p_reference,''),auth.uid()
  );
 end if;
 return v_order_id;
end;
$function$;

DROP POLICY IF EXISTS "public can read published menu categories" ON public.menu_categories;
CREATE POLICY "public can read published menu categories" ON public.menu_categories AS PERMISSIVE FOR SELECT TO anon,authenticated USING (((is_active = true) AND is_restaurant_public(restaurant_id)));

DROP POLICY IF EXISTS "restaurant teams can read all menu categories" ON public.menu_categories;
CREATE POLICY "restaurant teams can read all menu categories" ON public.menu_categories AS PERMISSIVE FOR SELECT TO authenticated USING ((is_platform_admin() OR is_restaurant_member(restaurant_id)));

DROP POLICY IF EXISTS "restaurant teams manage menu categories" ON public.menu_categories;
CREATE POLICY "restaurant teams manage menu categories" ON public.menu_categories AS PERMISSIVE FOR ALL TO authenticated USING ((false OR has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((false OR has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text])));

DROP POLICY IF EXISTS "public can read available items from published menus" ON public.menu_items;
CREATE POLICY "public can read available items from published menus" ON public.menu_items AS PERMISSIVE FOR SELECT TO anon,authenticated USING (((is_available = true) AND is_restaurant_public(restaurant_id)));

DROP POLICY IF EXISTS "restaurant teams can read all menu items" ON public.menu_items;
CREATE POLICY "restaurant teams can read all menu items" ON public.menu_items AS PERMISSIVE FOR SELECT TO authenticated USING ((is_platform_admin() OR is_restaurant_member(restaurant_id)));

DROP POLICY IF EXISTS "restaurant teams manage menu items" ON public.menu_items;
CREATE POLICY "restaurant teams manage menu items" ON public.menu_items AS PERMISSIVE FOR ALL TO authenticated USING ((false OR has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((false OR has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text])));
