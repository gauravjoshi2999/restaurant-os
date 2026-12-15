-- ISOLATED website staging only; no production migration or tax configuration.
-- Original reviewed 23-source lock 2d0455f99349a527ac1d2b111e0c7cdcb7c4414e; existing guards and receipt read scope retained.
BEGIN;
DO $pre$
DECLARE t text;n bigint;
BEGIN
 FOREACH t IN ARRAY ARRAY['public.bite_properties','public.bite_property_outlets','public.bite_folio_entries','public.bite_owner_pos_issue_details','public.bite_owner_room_pos_snapshots','public.bite_owner_restaurant_requests','private.owner_operation_requests','private.bite_paid_subscription_terms','private.bite_property_trials','private.bite_paid_subscription_bill_usage','private.bite_trial_pos_bills','public.restaurant_order_payments','public.restaurant_order_refunds','public.restaurant_customer_ledger_entries','public.bite_invoice_series','public.bite_refund_jobs']::text[] LOOP
  EXECUTE format('SELECT count(*) FROM %s',t) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'Unexpected business records: %',t;END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.orders)<>4 OR (SELECT count(*) FROM public.order_financials)<>4
 OR (SELECT count(*) FROM auth.users)<>3 OR EXISTS(SELECT 1 FROM public.orders WHERE channel<>'Own Platform')
 OR to_regprocedure('private.bite_food_gst_context(uuid)') IS NOT NULL
 OR has_schema_privilege('authenticated','private','USAGE')
 THEN RAISE EXCEPTION 'Unexpected staging baseline';END IF;
END $pre$;
CREATE TEMP TABLE gst_before ON COMMIT DROP AS SELECT
 (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o) orders_digest,
 (SELECT md5(coalesce(string_agg(to_jsonb(f)::text,'|' ORDER BY f.id),'')) FROM public.order_financials f) financial_digest,
 (SELECT count(*) FROM auth.users) users;
ALTER TABLE public.bite_owner_pos_issue_details ADD COLUMN gst_snapshot jsonb;
ALTER TABLE public.bite_owner_pos_issue_details ADD CONSTRAINT bite_pos_gst_snapshot_shape CHECK
 (gst_snapshot IS NULL OR (jsonb_typeof(gst_snapshot)='object' AND gst_snapshot ?& ARRAY['gstin','rate','price_basis','taxable_amount','tax_amount','cgst','sgst','total','invoice_number','issued_at']));
CREATE UNIQUE INDEX bite_pos_gst_invoice_unique ON public.bite_owner_pos_issue_details(property_id,(gst_snapshot->>'invoice_number')) WHERE gst_snapshot IS NOT NULL;
-- The existing invoice series and request journal are the only numbering and issuance sources.
CREATE FUNCTION private.bite_food_gst_context(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $fn$
 SELECT jsonb_build_object('gstin',p.tax_profile->>'gstin','rate',(p.tax_profile->>'food_rate')::numeric,
  'price_basis','exclusive','supply_mode','intra_state','seller_name',p.name,'seller_address',p.address,
  'place_of_supply',left(p.tax_profile->>'gstin',2))
 FROM public.bite_properties p WHERE p.id=p_property
 AND p.tax_profile->'reviewed'='true'::jsonb
 AND coalesce(p.tax_profile->>'gstin','') ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
 AND p.tax_profile->>'food_rate' IN ('5','18')
 AND p.tax_profile->>'food_price_basis'='exclusive' AND p.tax_profile->>'food_supply_mode'='intra_state'
 AND length(btrim(coalesce(p.name,'')))>0 AND length(btrim(coalesce(p.address,'')))>=3
$fn$;
CREATE FUNCTION private.bite_food_gst_review(p_context jsonb,p_gross numeric,p_discount numeric,p_review jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $fn$
DECLARE rate numeric;net numeric;tax numeric;cgst numeric;expected jsonb;
BEGIN
 IF p_gross IS NULL OR p_discount IS NULL OR p_gross<=0 OR p_discount<0 OR p_discount>=p_gross
 OR p_gross<>round(p_gross,2) OR p_discount<>round(p_discount,2) THEN RAISE EXCEPTION 'Exact positive food total required' USING errcode='22023';END IF;
 IF p_context IS NULL THEN
  IF p_review IS NOT NULL AND p_review<>'null'::jsonb THEN RAISE EXCEPTION 'Food GST configuration changed; review again' USING errcode='40001';END IF;
  RETURN NULL;
 END IF;
 rate:=(p_context->>'rate')::numeric;
 IF rate IS NULL OR rate NOT IN (5,18) OR p_context->>'price_basis' IS DISTINCT FROM 'exclusive'
 OR p_context->>'supply_mode' IS DISTINCT FROM 'intra_state' THEN RAISE EXCEPTION 'Unsupported food GST context' USING errcode='22023';END IF;
 net:=p_gross-p_discount;tax:=round(net*rate/100,2);cgst:=round(tax/2,2);
 expected:=jsonb_build_object('rate',rate,'taxable_amount',net,'tax_amount',tax,'cgst',cgst,'sgst',tax-cgst,'total',net+tax);
 IF p_review IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Review the exact current GST and total again' USING errcode='40001';END IF;
 RETURN expected;
END $fn$;
REVOKE ALL ON FUNCTION private.bite_food_gst_context(uuid),private.bite_food_gst_review(jsonb,numeric,numeric,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION bite_partner_stage_private.website_issue_tax_supported(p_property uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT coalesce((SELECT (nullif(btrim(coalesce(p.tax_profile->>'gstin','')),'') IS NULL
 AND coalesce(nullif(p.tax_profile->>'food_rate','')::numeric,0)=0)
 OR private.bite_food_gst_context(p.id) IS NOT NULL FROM public.bite_properties p WHERE p.id=p_property),false)
$fn$;
-- No UPDATE/DELETE grants for the receipt detail table; additionally forbid any
-- mutation of issued GST snapshots, independent of a caller's table privileges.
CREATE FUNCTION private.bite_pos_gst_snapshot_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $fn$
BEGIN
 IF old.gst_snapshot IS NOT NULL OR (TG_OP='UPDATE' AND new.gst_snapshot IS NOT NULL) THEN
  RAISE EXCEPTION 'Issued GST receipt snapshot is immutable' USING errcode='23514';END IF;
 IF TG_OP='DELETE' THEN RETURN old;END IF;RETURN new;
END $fn$;
REVOKE ALL ON FUNCTION private.bite_pos_gst_snapshot_immutable() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER bite_pos_gst_snapshot_immutable BEFORE UPDATE OR DELETE ON public.bite_owner_pos_issue_details
 FOR EACH ROW EXECUTE FUNCTION private.bite_pos_gst_snapshot_immutable();
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('private.bite_owner_pos_quote_v1(uuid,uuid,jsonb,text)'::regprocedure);
 a:=$old$ return q||jsonb_build_object('quote_token',md5(q::text));$old$; b:=$new$ q:=q||case when private.bite_food_gst_context(p_property_id) is null then '{}'::jsonb else jsonb_build_object('gst',private.bite_food_gst_context(p_property_id)) end;
 return q||jsonb_build_object('quote_token',md5(q::text));$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_pos_quote_v1'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('private.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)'::regprocedure);
 a:=$old$stock jsonb;notes text;final_status$old$; b:=$new$stock jsonb;notes text;gst_review jsonb;gst_snapshot jsonb;gst_amount numeric:=0;final_status$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_pos_issue_v1'; END IF;
 src:=replace(src,a,b);
 a:=$old$ q:=private.bite_owner_menu_quote(p_restaurant_id,p_payload->'lines','pos');$old$; b:=$new$ q:=private.bite_owner_menu_quote(p_restaurant_id,p_payload->'lines','pos');
 q:=q||case when private.bite_food_gst_context(p_property_id) is null then '{}'::jsonb else jsonb_build_object('gst',private.bite_food_gst_context(p_property_id)) end;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_pos_issue_v1'; END IF;
 src:=replace(src,a,b);
 a:=$old$ total:=gross-discount;$old$; b:=$new$ gst_review:=private.bite_food_gst_review(q->'gst',gross,discount,p_payload->'gst_review');
 gst_amount:=coalesce((gst_review->>'tax_amount')::numeric,0);
 total:=gross-discount+gst_amount;
 if q ? 'gst' then
  if not exists(select 1 from public.bite_invoice_series s join public.bite_properties p on p.id=s.property_id
    where p.id=p_property_id and s.financial_year=private.bite_financial_year(now(),p.timezone)
    and s.prefix ~ '^[A-Z0-9]{1,3}$' and s.next_number>s.last_number and s.next_number<=999999)
   then raise exception 'Review current GST invoice series before issuing' using errcode='42501';end if;
  gst_snapshot:=(q->'gst')||gst_review||jsonb_build_object('invoice_number',private.bite_next_invoice_number(p_property_id),'issued_at',now(),'document_kind','counter_food_bill');
 end if;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_pos_issue_v1'; END IF;
 src:=replace(src,a,b);
 a:=$old$perform public.create_order_financial_snapshot(ord,discount);$old$; b:=$new$perform public.create_order_financial_snapshot(ord,discount,0,gst_amount,0,0);$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_pos_issue_v1'; END IF;
 src:=replace(src,a,b);
 a:=$old$customer_id,quote_token)
 values(ord$old$; b:=$new$customer_id,quote_token,gst_snapshot)
 values(ord$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_pos_issue_v1'; END IF;
 src:=replace(src,a,b);
 a:=$old$gross,discount,due,cid,md5(q::text));$old$; b:=$new$gross,discount,due,cid,md5(q::text),gst_snapshot);$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_pos_issue_v1'; END IF;
 src:=replace(src,a,b);
 a:=$old$'due',due,'status',final_status,'stock',stock)$old$; b:=$new$'due',due,'status',final_status,'stock',stock,'tax_amount',gst_amount,'gst_snapshot',gst_snapshot)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_pos_issue_v1'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('private.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)'::regprocedure);
 a:=$old$draftid uuid;stock jsonb;$old$; b:=$new$draftid uuid;stock jsonb;gst_review jsonb;gst_amount numeric:=0;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_room_issue_v1'; END IF;
 src:=replace(src,a,b);
 a:=$old$ q:=private.bite_owner_menu_quote(p_restaurant_id,p_payload->'lines',case when p_payload->>'service'='room-service' then 'room' else 'pos' end);$old$; b:=$new$ q:=private.bite_owner_menu_quote(p_restaurant_id,p_payload->'lines',case when p_payload->>'service'='room-service' then 'room' else 'pos' end);
 q:=q||case when private.bite_food_gst_context(p_property_id) is null then '{}'::jsonb else jsonb_build_object('gst',private.bite_food_gst_context(p_property_id)) end;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_room_issue_v1'; END IF;
 src:=replace(src,a,b);
 a:=$old$ select jsonb_agg(jsonb_build_object('name',$old$; b:=$new$ gst_review:=private.bite_food_gst_review(q->'gst',(q->>'food_subtotal')::numeric,discount,p_payload->'gst_review');
 gst_amount:=coalesce((gst_review->>'tax_amount')::numeric,0);
 select jsonb_agg(jsonb_build_object('name',$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_room_issue_v1'; END IF;
 src:=replace(src,a,b);
 a:=$old$::uuid,q,discount,p_payload->>'discount_reason');$old$; b:=$new$::uuid,q||case when q ? 'gst' then jsonb_build_object('gst_amounts',gst_review) else '{}'::jsonb end,discount,p_payload->>'discount_reason');$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_room_issue_v1'; END IF;
 src:=replace(src,a,b);
 a:=$old$'total',(q->>'food_subtotal')::numeric-discount,'folio_id'$old$; b:=$new$'total',(q->>'food_subtotal')::numeric-discount+gst_amount,'tax_amount',gst_amount,'folio_id'$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_owner_room_issue_v1'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('private.create_order_with_items_and_table(uuid,text,text,text,text,jsonb,uuid)'::regprocedure);
 a:=$old$v_room_discount numeric:=0;$old$; b:=$new$v_room_discount numeric:=0; v_room_tax numeric:=0; v_room_property uuid; v_room_payload jsonb;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.create_order_with_items_and_table'; END IF;
 src:=replace(src,a,b);
 a:=$old$select coalesce((r.payload->>'discount_amount')::numeric,0) into v_room_discount$old$; b:=$new$select coalesce((r.payload->>'discount_amount')::numeric,0),r.property_id,r.payload into v_room_discount,v_room_property,v_room_payload$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.create_order_with_items_and_table'; END IF;
 src:=replace(src,a,b);
 a:=$old$if not found then v_room_discount:=0; end if;$old$; b:=$new$if not found then v_room_discount:=0; v_room_property:=null; end if;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.create_order_with_items_and_table'; END IF;
 src:=replace(src,a,b);
 a:=$old$ perform public.create_order_financial_snapshot(v_order_id,v_room_discount);$old$; b:=$new$ if v_room_property is not null then
  v_room_tax:=coalesce((private.bite_food_gst_review(private.bite_food_gst_context(v_room_property),v_total,v_room_discount,v_room_payload->'gst_review')->>'tax_amount')::numeric,0);
 end if;
 perform public.create_order_financial_snapshot(v_order_id,v_room_discount,0,v_room_tax,0,0);$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.create_order_with_items_and_table'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('public.guard_restaurant_order_payment()'::regprocedure);
 a:=$old$greatest(o.amount-o.waived_off_amount,0),o.channel,o.status$old$; b:=$new$greatest(o.amount-o.waived_off_amount+coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0),0),o.channel,o.status$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: public.guard_restaurant_order_payment'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('private.owner_ops_ledger(uuid,date,date)'::regprocedure);
 a:=$old$else greatest(o.amount-o.waived_off_amount-coalesce((select sum(r.cancelled_sale_amount)$old$; b:=$new$else greatest(o.amount-o.waived_off_amount+case when o.channel like 'POS - %' then coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0) else 0 end-coalesce((select sum(r.cancelled_sale_amount)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.owner_ops_ledger'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('private.owner_accounting_review(uuid,uuid,date,date)'::regprocedure);
 a:=$old$  union all select 'standalone_pos_tax_missing',null::numeric from sales where source='pos'$old$; b:=$new$  union all select 'standalone_pos_tax_recorded',f.tax_amount from sales s
   join public.order_financials f on f.order_id::text=s.ref and f.restaurant_id in(select restaurant_id from outlets) and not f.is_demo
   join public.bite_owner_pos_issue_details d on d.order_id=f.order_id and d.property_id=p_property and d.restaurant_id=f.restaurant_id
   where s.source='pos' and d.gst_snapshot is not null and (d.gst_snapshot->>'tax_amount')::numeric=f.tax_amount
  union all select 'standalone_pos_tax_missing',null::numeric from sales s where source='pos'
   and not exists(select 1 from public.order_financials f join public.bite_owner_pos_issue_details d on d.order_id=f.order_id and d.restaurant_id=f.restaurant_id
     where f.order_id::text=s.ref and d.property_id=p_property and not f.is_demo and d.gst_snapshot is not null
     and (d.gst_snapshot->>'tax_amount')::numeric=f.tax_amount)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.owner_accounting_review'; END IF;
 src:=replace(src,a,b);
 a:=$old$'hotel_invoice_gst','standalone_pos_tax_missing','online_recorded_tax'$old$; b:=$new$'hotel_invoice_gst','standalone_pos_tax_recorded','standalone_pos_tax_missing','online_recorded_tax'$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.owner_accounting_review'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_operational_pos_issue(uuid,uuid,uuid,jsonb)'::regprocedure);
 a:=$old$AND o.amount-o.waived_off_amount=(result->>'total')::numeric$old$; b:=$new$AND o.amount-o.waived_off_amount+f.tax_amount=(result->>'total')::numeric
   AND f.tax_amount=coalesce((result->>'tax_amount')::numeric,0)
   AND (f.tax_amount=0 OR (d.gst_snapshot is not null AND (d.gst_snapshot->>'tax_amount')::numeric=f.tax_amount AND (d.gst_snapshot->>'total')::numeric=f.customer_payable_amount))$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: bite_partner_stage_private.website_operational_pos_issue'; END IF;
 src:=replace(src,a,b);
 a:=$old$Taxable POS issuance remains gated$old$; b:=$new$Review supported food GST configuration before issuing$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: bite_partner_stage_private.website_operational_pos_issue'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_operational_room_issue(uuid,uuid,uuid,jsonb)'::regprocedure);
 a:=$old$AND e.tax_amount=0 AND e.amount=(result->>'total')::numeric
  AND o.amount-o.waived_off_amount=e.amount AND f.customer_payable_amount=e.amount AND f.restaurant_discount=o.waived_off_amount)$old$; b:=$new$AND e.tax_amount=f.tax_amount AND e.tax_amount=coalesce((result->>'tax_amount')::numeric,0)
  AND e.amount+e.tax_amount=(result->>'total')::numeric
  AND o.amount-o.waived_off_amount=e.amount AND f.customer_payable_amount=e.amount+e.tax_amount AND f.restaurant_discount=o.waived_off_amount
  AND (e.tax_amount=0 OR ((s.quote->'gst_amounts'->>'tax_amount')::numeric=e.tax_amount AND (s.quote->'gst_amounts'->>'total')::numeric=f.customer_payable_amount)))$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: bite_partner_stage_private.website_operational_room_issue'; END IF;
 src:=replace(src,a,b);
 a:=$old$Taxable room issuance remains gated$old$; b:=$new$Review supported room-food GST configuration before issuing$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: bite_partner_stage_private.website_operational_room_issue'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_operational_restaurant_contract(uuid,uuid)'::regprocedure);
 a:=$old$'taxable_pos',false,'pos_receipt_read',true$old$; b:=$new$'taxable_pos',bite_partner_stage_private.website_issue_tax_supported(p_property_id) AND private.bite_food_gst_context(p_property_id) IS NOT NULL,
 'pos_receipt_read',true,'food_gst_review_required',true,
 'gst_configuration',(select jsonb_build_object('business_type',p.business_type,'tax_profile',p.tax_profile,'prefix',s.prefix,'next_number',s.next_number,'last_number',s.last_number)
   from public.bite_properties p left join public.bite_invoice_series s on s.property_id=p.id and s.financial_year=private.bite_financial_year(now(),p.timezone)
   where p.id=p_property_id and p.business_type='restaurant' and private.bite_can(p.id,'manage_modules'))$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: bite_partner_stage_private.website_operational_restaurant_contract'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_reservation_command(uuid,text,jsonb,uuid)'::regprocedure);
 a:=$old$BEGIN
 PERFORM bite_partner_stage_private.website_hotel_write_scope(p_property);$old$; b:=$new$DECLARE rid uuid;
BEGIN
 IF p_action='billing_settings' AND EXISTS(SELECT 1 FROM public.bite_properties WHERE id=p_property AND business_type='restaurant') THEN
  SELECT restaurant_id INTO rid FROM public.bite_property_outlets WHERE property_id=p_property;
  IF rid IS NULL OR (SELECT count(*) FROM public.bite_property_outlets WHERE property_id=p_property)<>1 THEN
   RAISE EXCEPTION 'Approved single restaurant outlet required' USING errcode='42501'; END IF;
  PERFORM bite_partner_stage_private.website_operational_write_scope(p_property,rid);
 ELSE PERFORM bite_partner_stage_private.website_hotel_write_scope(p_property); END IF;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: bite_partner_stage_private.website_reservation_command'; END IF;
 src:=replace(src,a,b);
 a:=$old$OR coalesce(p_payload->'tax_profile'->>'food_rate','') NOT IN ('5','18')))$old$; b:=$new$OR coalesce(p_payload->'tax_profile'->>'food_rate','') NOT IN ('5','18')
       OR coalesce(p_payload->'tax_profile'->>'food_price_basis','') NOT IN ('exclusive','not_enabled')
       OR (p_payload->'tax_profile'->>'food_price_basis'='exclusive' AND p_payload->'tax_profile'->>'food_supply_mode' IS DISTINCT FROM 'intra_state')))$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: bite_partner_stage_private.website_reservation_command'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $view$
BEGIN
 IF md5(pg_get_viewdef('public.restaurant_customer_ledger'::regclass,true)) IS DISTINCT FROM md5($original$ SELECT l.id AS entry_id,
    l.restaurant_id,
    l.customer_id,
    c.full_name,
    c.phone,
    l.entry_date,
    l.entry_type,
    l.amount,
    l.payment_method,
    l.reference,
    l.description,
    l.created_at,
    'manual'::text AS source_type,
    l.id AS source_id
   FROM (restaurant_customer_ledger_entries l
     JOIN restaurant_customers c ON (((c.id = l.customer_id) AND (c.restaurant_id = l.restaurant_id))))
UNION ALL
 SELECT o.id AS entry_id,
    o.restaurant_id,
    o.restaurant_customer_id AS customer_id,
    c.full_name,
    c.phone,
    (timezone('Asia/Kolkata'::text, o.order_date))::date AS entry_date,
    'debit'::text AS entry_type,
    (GREATEST(((o.amount - COALESCE(rt.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)), (0)::numeric))::numeric(14,2) AS amount,
    NULL::text AS payment_method,
    o.order_code AS reference,
    ('POS sale · '::text || replace(o.channel, 'POS - '::text, ''::text)) AS description,
    o.created_at,
    'pos_order'::text AS source_type,
    o.id AS source_id
   FROM ((orders o
     JOIN restaurant_customers c ON (((c.id = o.restaurant_customer_id) AND (c.restaurant_id = o.restaurant_id))))
     LEFT JOIN ( SELECT restaurant_order_refunds.order_id,
            restaurant_order_refunds.restaurant_id,
            (sum(restaurant_order_refunds.cancelled_sale_amount))::numeric(14,2) AS cancelled_sale_amount
           FROM restaurant_order_refunds
          GROUP BY restaurant_order_refunds.order_id, restaurant_order_refunds.restaurant_id) rt ON (((rt.order_id = o.id) AND (rt.restaurant_id = o.restaurant_id))))
  WHERE ((o.channel = ANY (ARRAY['POS - Counter'::text, 'POS - Takeaway'::text, 'POS - Dine-in'::text])) AND (o.status <> ALL (ARRAY['Rejected'::text, 'Cancelled'::text])) AND (((o.amount - COALESCE(rt.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)) > (0)::numeric))
UNION ALL
 SELECT p.id AS entry_id,
    p.restaurant_id,
    o.restaurant_customer_id AS customer_id,
    c.full_name,
    c.phone,
    p.payment_date AS entry_date,
    'credit'::text AS entry_type,
    p.amount,
    p.payment_method,
    p.reference,
    ('POS payment · '::text || o.order_code) AS description,
    p.created_at,
    'pos_payment'::text AS source_type,
    p.id AS source_id
   FROM ((restaurant_order_payments p
     JOIN orders o ON (((o.id = p.order_id) AND (o.restaurant_id = p.restaurant_id))))
     JOIN restaurant_customers c ON (((c.id = o.restaurant_customer_id) AND (c.restaurant_id = o.restaurant_id))))
  WHERE (o.channel = ANY (ARRAY['POS - Counter'::text, 'POS - Takeaway'::text, 'POS - Dine-in'::text]))
UNION ALL
 SELECT r.id AS entry_id,
    r.restaurant_id,
    o.restaurant_customer_id AS customer_id,
    c.full_name,
    c.phone,
    r.refund_date AS entry_date,
    'debit'::text AS entry_type,
    r.refund_amount AS amount,
    r.payment_method,
    r.reference,
    ((('POS refund · '::text || o.order_code) || ' · '::text) || r.reason) AS description,
    r.created_at,
    'pos_refund'::text AS source_type,
    r.id AS source_id
   FROM ((restaurant_order_refunds r
     JOIN orders o ON (((o.id = r.order_id) AND (o.restaurant_id = r.restaurant_id))))
     JOIN restaurant_customers c ON (((c.id = o.restaurant_customer_id) AND (c.restaurant_id = o.restaurant_id))))
  WHERE (r.refund_amount > (0)::numeric);$original$) THEN RAISE EXCEPTION 'View changed: restaurant_customer_ledger';END IF;
END $view$;
CREATE OR REPLACE VIEW public.restaurant_customer_ledger WITH (security_invoker=true) AS  SELECT l.id AS entry_id,
    l.restaurant_id,
    l.customer_id,
    c.full_name,
    c.phone,
    l.entry_date,
    l.entry_type,
    l.amount,
    l.payment_method,
    l.reference,
    l.description,
    l.created_at,
    'manual'::text AS source_type,
    l.id AS source_id
   FROM (restaurant_customer_ledger_entries l
     JOIN restaurant_customers c ON (((c.id = l.customer_id) AND (c.restaurant_id = l.restaurant_id))))
UNION ALL
 SELECT o.id AS entry_id,
    o.restaurant_id,
    o.restaurant_customer_id AS customer_id,
    c.full_name,
    c.phone,
    (timezone('Asia/Kolkata'::text, o.order_date))::date AS entry_date,
    'debit'::text AS entry_type,
    (GREATEST((((o.amount + coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0)) - COALESCE(rt.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)), (0)::numeric))::numeric(14,2) AS amount,
    NULL::text AS payment_method,
    o.order_code AS reference,
    ('POS sale · '::text || replace(o.channel, 'POS - '::text, ''::text)) AS description,
    o.created_at,
    'pos_order'::text AS source_type,
    o.id AS source_id
   FROM ((orders o
     JOIN restaurant_customers c ON (((c.id = o.restaurant_customer_id) AND (c.restaurant_id = o.restaurant_id))))
     LEFT JOIN ( SELECT restaurant_order_refunds.order_id,
            restaurant_order_refunds.restaurant_id,
            (sum(restaurant_order_refunds.cancelled_sale_amount))::numeric(14,2) AS cancelled_sale_amount
           FROM restaurant_order_refunds
          GROUP BY restaurant_order_refunds.order_id, restaurant_order_refunds.restaurant_id) rt ON (((rt.order_id = o.id) AND (rt.restaurant_id = o.restaurant_id))))
  WHERE ((o.channel = ANY (ARRAY['POS - Counter'::text, 'POS - Takeaway'::text, 'POS - Dine-in'::text])) AND (o.status <> ALL (ARRAY['Rejected'::text, 'Cancelled'::text])) AND ((((o.amount + coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0)) - COALESCE(rt.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)) > (0)::numeric))
UNION ALL
 SELECT p.id AS entry_id,
    p.restaurant_id,
    o.restaurant_customer_id AS customer_id,
    c.full_name,
    c.phone,
    p.payment_date AS entry_date,
    'credit'::text AS entry_type,
    p.amount,
    p.payment_method,
    p.reference,
    ('POS payment · '::text || o.order_code) AS description,
    p.created_at,
    'pos_payment'::text AS source_type,
    p.id AS source_id
   FROM ((restaurant_order_payments p
     JOIN orders o ON (((o.id = p.order_id) AND (o.restaurant_id = p.restaurant_id))))
     JOIN restaurant_customers c ON (((c.id = o.restaurant_customer_id) AND (c.restaurant_id = o.restaurant_id))))
  WHERE (o.channel = ANY (ARRAY['POS - Counter'::text, 'POS - Takeaway'::text, 'POS - Dine-in'::text]))
UNION ALL
 SELECT r.id AS entry_id,
    r.restaurant_id,
    o.restaurant_customer_id AS customer_id,
    c.full_name,
    c.phone,
    r.refund_date AS entry_date,
    'debit'::text AS entry_type,
    r.refund_amount AS amount,
    r.payment_method,
    r.reference,
    ((('POS refund · '::text || o.order_code) || ' · '::text) || r.reason) AS description,
    r.created_at,
    'pos_refund'::text AS source_type,
    r.id AS source_id
   FROM ((restaurant_order_refunds r
     JOIN orders o ON (((o.id = r.order_id) AND (o.restaurant_id = r.restaurant_id))))
     JOIN restaurant_customers c ON (((c.id = o.restaurant_customer_id) AND (c.restaurant_id = o.restaurant_id))))
  WHERE (r.refund_amount > (0)::numeric);
DO $view$
BEGIN
 IF md5(pg_get_viewdef('public.restaurant_order_payment_summaries'::regclass,true)) IS DISTINCT FROM md5($original$ WITH payments AS (
         SELECT p_1.order_id,
            p_1.restaurant_id,
            (COALESCE(sum(p_1.amount), (0)::numeric))::numeric(14,2) AS paid_total
           FROM restaurant_order_payments p_1
          GROUP BY p_1.order_id, p_1.restaurant_id
        ), refunds AS (
         SELECT r_1.order_id,
            r_1.restaurant_id,
            (COALESCE(sum(r_1.refund_amount), (0)::numeric))::numeric(14,2) AS refunded_amount,
            (COALESCE(sum(r_1.cancelled_sale_amount), (0)::numeric))::numeric(14,2) AS cancelled_sale_amount
           FROM restaurant_order_refunds r_1
          GROUP BY r_1.order_id, r_1.restaurant_id
        )
 SELECT o.id AS order_id,
    o.restaurant_id,
    o.amount AS order_total,
    (GREATEST((COALESCE(p.paid_total, (0)::numeric) - COALESCE(r.refunded_amount, (0)::numeric)), (0)::numeric))::numeric(14,2) AS paid_amount,
        CASE
            WHEN (o.status = ANY (ARRAY['Rejected'::text, 'Cancelled'::text])) THEN (0)::numeric(14,2)
            ELSE (GREATEST((((o.amount - COALESCE(r.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)) - (COALESCE(p.paid_total, (0)::numeric) - COALESCE(r.refunded_amount, (0)::numeric))), (0)::numeric))::numeric(14,2)
        END AS balance_amount,
        CASE
            WHEN (o.status = ANY (ARRAY['Rejected'::text, 'Cancelled'::text])) THEN 'cancelled'::text
            WHEN ((COALESCE(r.cancelled_sale_amount, (0)::numeric) >= o.amount) AND (COALESCE(r.refunded_amount, (0)::numeric) >= COALESCE(p.paid_total, (0)::numeric)) AND (COALESCE(p.paid_total, (0)::numeric) > (0)::numeric)) THEN 'refunded'::text
            WHEN (COALESCE(r.cancelled_sale_amount, (0)::numeric) >= o.amount) THEN 'cancelled'::text
            WHEN (COALESCE(r.refunded_amount, (0)::numeric) > (0)::numeric) THEN 'partially_refunded'::text
            WHEN ((COALESCE(o.waived_off_amount, (0)::numeric) > (0)::numeric) AND ((COALESCE(p.paid_total, (0)::numeric) - COALESCE(r.refunded_amount, (0)::numeric)) >= GREATEST(((o.amount - COALESCE(r.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)), (0)::numeric))) THEN 'waived_off'::text
            WHEN ((COALESCE(p.paid_total, (0)::numeric) >= GREATEST(((o.amount - COALESCE(r.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)), (0)::numeric)) AND (GREATEST(((o.amount - COALESCE(r.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)), (0)::numeric) > (0)::numeric)) THEN 'paid'::text
            WHEN (COALESCE(p.paid_total, (0)::numeric) > (0)::numeric) THEN 'partial'::text
            ELSE 'unpaid'::text
        END AS payment_status,
    (GREATEST(((o.amount - COALESCE(r.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)), (0)::numeric))::numeric(14,2) AS net_order_total,
    (COALESCE(r.refunded_amount, (0)::numeric))::numeric(14,2) AS refunded_amount,
    (COALESCE(r.cancelled_sale_amount, (0)::numeric))::numeric(14,2) AS cancelled_sale_amount
   FROM ((orders o
     LEFT JOIN payments p ON (((p.order_id = o.id) AND (p.restaurant_id = o.restaurant_id))))
     LEFT JOIN refunds r ON (((r.order_id = o.id) AND (r.restaurant_id = o.restaurant_id))));$original$) THEN RAISE EXCEPTION 'View changed: restaurant_order_payment_summaries';END IF;
END $view$;
CREATE OR REPLACE VIEW public.restaurant_order_payment_summaries WITH (security_invoker=true) AS  WITH payments AS (
         SELECT p_1.order_id,
            p_1.restaurant_id,
            (COALESCE(sum(p_1.amount), (0)::numeric))::numeric(14,2) AS paid_total
           FROM restaurant_order_payments p_1
          GROUP BY p_1.order_id, p_1.restaurant_id
        ), refunds AS (
         SELECT r_1.order_id,
            r_1.restaurant_id,
            (COALESCE(sum(r_1.refund_amount), (0)::numeric))::numeric(14,2) AS refunded_amount,
            (COALESCE(sum(r_1.cancelled_sale_amount), (0)::numeric))::numeric(14,2) AS cancelled_sale_amount
           FROM restaurant_order_refunds r_1
          GROUP BY r_1.order_id, r_1.restaurant_id
        )
 SELECT o.id AS order_id,
    o.restaurant_id,
    (o.amount + coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0))::numeric(14,2) AS order_total,
    (GREATEST((COALESCE(p.paid_total, (0)::numeric) - COALESCE(r.refunded_amount, (0)::numeric)), (0)::numeric))::numeric(14,2) AS paid_amount,
        CASE
            WHEN (o.status = ANY (ARRAY['Rejected'::text, 'Cancelled'::text])) THEN (0)::numeric(14,2)
            ELSE (GREATEST(((((o.amount + coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0)) - COALESCE(r.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)) - (COALESCE(p.paid_total, (0)::numeric) - COALESCE(r.refunded_amount, (0)::numeric))), (0)::numeric))::numeric(14,2)
        END AS balance_amount,
        CASE
            WHEN (o.status = ANY (ARRAY['Rejected'::text, 'Cancelled'::text])) THEN 'cancelled'::text
            WHEN ((COALESCE(r.cancelled_sale_amount, (0)::numeric) >= (o.amount + coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0))) AND (COALESCE(r.refunded_amount, (0)::numeric) >= COALESCE(p.paid_total, (0)::numeric)) AND (COALESCE(p.paid_total, (0)::numeric) > (0)::numeric)) THEN 'refunded'::text
            WHEN (COALESCE(r.cancelled_sale_amount, (0)::numeric) >= (o.amount + coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0))) THEN 'cancelled'::text
            WHEN (COALESCE(r.refunded_amount, (0)::numeric) > (0)::numeric) THEN 'partially_refunded'::text
            WHEN ((COALESCE(o.waived_off_amount, (0)::numeric) > (0)::numeric) AND ((COALESCE(p.paid_total, (0)::numeric) - COALESCE(r.refunded_amount, (0)::numeric)) >= GREATEST((((o.amount + coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0)) - COALESCE(r.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)), (0)::numeric))) THEN 'waived_off'::text
            WHEN ((COALESCE(p.paid_total, (0)::numeric) >= GREATEST((((o.amount + coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0)) - COALESCE(r.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)), (0)::numeric)) AND (GREATEST((((o.amount + coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0)) - COALESCE(r.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)), (0)::numeric) > (0)::numeric)) THEN 'paid'::text
            WHEN (COALESCE(p.paid_total, (0)::numeric) > (0)::numeric) THEN 'partial'::text
            ELSE 'unpaid'::text
        END AS payment_status,
    (GREATEST((((o.amount + coalesce((select f.tax_amount from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.channel=o.channel),0)) - COALESCE(r.cancelled_sale_amount, (0)::numeric)) - COALESCE(o.waived_off_amount, (0)::numeric)), (0)::numeric))::numeric(14,2) AS net_order_total,
    (COALESCE(r.refunded_amount, (0)::numeric))::numeric(14,2) AS refunded_amount,
    (COALESCE(r.cancelled_sale_amount, (0)::numeric))::numeric(14,2) AS cancelled_sale_amount
   FROM ((orders o
     LEFT JOIN payments p ON (((p.order_id = o.id) AND (p.restaurant_id = o.restaurant_id))))
     LEFT JOIN refunds r ON (((r.order_id = o.id) AND (r.restaurant_id = o.restaurant_id))));
-- No business fixture or payment. Verify only new exact-decimal arithmetic and ACL.
DO $post$
DECLARE t text;n bigint;sig text;r text;
BEGIN
 IF (SELECT orders_digest FROM pg_temp.gst_before) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o)
 OR (SELECT financial_digest FROM pg_temp.gst_before) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(f)::text,'|' ORDER BY f.id),'')) FROM public.order_financials f)
 OR (SELECT users FROM pg_temp.gst_before)<>(SELECT count(*) FROM auth.users) OR has_schema_privilege('authenticated','private','USAGE')
 THEN RAISE EXCEPTION 'Prior QA state changed';END IF;
 FOREACH t IN ARRAY ARRAY['public.bite_properties','public.bite_property_outlets','public.bite_folio_entries','public.bite_owner_pos_issue_details','public.bite_owner_room_pos_snapshots','public.bite_owner_restaurant_requests','private.owner_operation_requests','private.bite_paid_subscription_terms','private.bite_property_trials','private.bite_paid_subscription_bill_usage','private.bite_trial_pos_bills','public.restaurant_order_payments','public.restaurant_order_refunds','public.restaurant_customer_ledger_entries','public.bite_invoice_series','public.bite_refund_jobs']::text[] LOOP
  EXECUTE format('SELECT count(*) FROM %s',t) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'Unexpected business records: %',t;END IF;
 END LOOP;
 FOREACH sig IN ARRAY ARRAY['private.bite_food_gst_context(uuid)','private.bite_food_gst_review(jsonb,numeric,numeric,jsonb)','private.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)','private.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)','public.record_order_payment_reconciliation(uuid,numeric,numeric)','public.create_weekly_settlement_draft(uuid,date,date)']::text[] LOOP
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(r,sig,'EXECUTE') THEN RAISE EXCEPTION 'Raw/provider API unexpectedly exposed: %',sig;END IF;
  END LOOP;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_class c WHERE c.oid IN('public.restaurant_customer_ledger'::regclass,'public.restaurant_order_payment_summaries'::regclass)
  AND NOT coalesce(c.reloptions @> ARRAY['security_invoker=true'],false))
 OR has_table_privilege('authenticated','public.restaurant_customer_ledger','SELECT')
 OR has_table_privilege('authenticated','public.bite_owner_pos_issue_details','INSERT,UPDATE,DELETE')
 OR has_function_privilege('anon','public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'Receipt or ledger boundary changed';END IF;
 -- New arithmetic only, no sale/account/order or positive operator simulation.
 IF private.bite_food_gst_review('{"rate":5,"price_basis":"exclusive","supply_mode":"intra_state"}',100.10,0.10,
   '{"rate":5,"taxable_amount":100,"tax_amount":5,"cgst":2.5,"sgst":2.5,"total":105}') IS NULL
 THEN RAISE EXCEPTION 'GST arithmetic assertion failed';END IF;
 BEGIN
  PERFORM private.bite_food_gst_review('{"rate":18,"price_basis":"exclusive","supply_mode":"intra_state"}',100,0,
   '{"rate":18,"taxable_amount":100,"tax_amount":17,"cgst":8.5,"sgst":8.5,"total":117}');
  RAISE EXCEPTION 'Incorrect GST review accepted';
 EXCEPTION WHEN serialization_failure THEN NULL;END;
END $post$;
NOTIFY pgrst,'reload schema';
COMMIT;
