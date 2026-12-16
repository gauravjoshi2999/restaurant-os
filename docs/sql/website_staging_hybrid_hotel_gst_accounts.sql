-- Existing isolated bite-partner-staging only. Never run on production.
-- Source lock 2d0455f99349a527ac1d2b111e0c7cdcb7c4414e; scoped billing and receipt-read migrations retained.
-- No new property, identity, payment, provider action, trial or business fixture.
BEGIN;
DO $pre$
DECLARE t text;n bigint;
BEGIN
 FOREACH t IN ARRAY ARRAY['public.bite_properties','public.bite_property_outlets','public.bite_outlet_applications','public.bite_stays','public.bite_folios','public.bite_folio_entries','public.bite_invoice_series','public.bite_guests','public.bite_guest_documents','private.owner_operation_requests','private.owner_expense_allocations','private.owner_expense_payment_corrections','private.owner_staff_payment_corrections','public.restaurant_order_payments','public.restaurant_order_refunds','public.restaurant_employee_payments','public.restaurant_supplier_payments','public.restaurant_customer_ledger_entries','private.bite_property_trials','private.bite_paid_subscription_terms','private.bite_paid_subscription_bill_usage','private.bite_trial_pos_bills','public.bite_refund_jobs','storage.objects']::text[] LOOP
  EXECUTE format('SELECT count(*) FROM %s',t) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'Unexpected staged business state: %',t; END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.orders)<>4 OR (SELECT count(*) FROM public.order_financials)<>4
 OR (SELECT count(*) FROM auth.users)<>3
 OR to_regprocedure('bite_partner_stage_private.website_hotel_scope(uuid)') IS NOT NULL
 OR has_schema_privilege('authenticated','private','USAGE')
 THEN RAISE EXCEPTION 'Existing staging baseline changed'; END IF;
END $pre$;
CREATE TEMP TABLE stage_hybrid_before ON COMMIT DROP AS SELECT
 (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o) AS orders_digest,
 (SELECT md5(coalesce(string_agg(to_jsonb(fin)::text,'|' ORDER BY fin.id),'')) FROM public.order_financials fin) AS financial_digest,
 (SELECT count(*) FROM auth.users) AS users,
 pg_get_functiondef('bite_partner_stage_private.website_listing_scope(uuid)'::regprocedure) AS listing,
 pg_get_functiondef('bite_partner_stage_private.website_booking_scope(uuid)'::regprocedure) AS booking,
 pg_get_functiondef('bite_partner_stage_private.website_issue_tax_supported(uuid)'::regprocedure) AS taxable_gate;

-- Internal hotel operations only. Public listing, Customer prearrival and
-- guest-session issuance retain the original Hotel-only restrictions.
CREATE FUNCTION bite_partner_stage_private.website_hotel_scope(p_property uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE typ text;rid uuid;n integer;
BEGIN
 PERFORM bite_partner_stage_private.website_owner_context();
 IF p_property IS NULL OR coalesce(public.is_platform_admin(),false)
 OR private.bite_property_role(p_property) IS DISTINCT FROM 'owner' THEN
  RAISE EXCEPTION 'Confirmed property Owner required' USING errcode='42501'; END IF;
 SELECT p.business_type INTO typ FROM public.bite_properties p
 JOIN public.bite_businesses b ON b.id=p.business_id AND b.owner_id=auth.uid()
 JOIN public.bite_property_members m ON m.property_id=p.id AND m.user_id=auth.uid() AND m.active AND m.role='owner'
 WHERE p.id=p_property;
 IF typ='hotel' THEN
  PERFORM bite_partner_stage_private.website_booking_scope(p_property);
  RETURN NULL;
 ELSIF typ='hybrid' THEN
  SELECT count(*) INTO n FROM public.bite_property_outlets WHERE property_id=p_property;
  IF n<>1 THEN RAISE EXCEPTION 'One separately approved linked outlet required' USING errcode='42501'; END IF;
  SELECT restaurant_id INTO rid FROM public.bite_property_outlets WHERE property_id=p_property;
  PERFORM bite_partner_stage_private.website_operational_scope(p_property,rid);
  RETURN rid;
 END IF;
 RAISE EXCEPTION 'Scoped hotel or approved hybrid property required' USING errcode='42501';
END $fn$;
CREATE FUNCTION bite_partner_stage_private.website_hotel_write_scope(p_property uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE rid uuid;after_rid uuid;
BEGIN
 rid:=bite_partner_stage_private.website_hotel_scope(p_property);
 PERFORM 1 FROM public.bite_properties WHERE id=p_property FOR UPDATE;
 IF rid IS NOT NULL THEN PERFORM 1 FROM public.restaurants WHERE id=rid FOR UPDATE; END IF;
 after_rid:=bite_partner_stage_private.website_hotel_scope(p_property);
 IF rid IS DISTINCT FROM after_rid THEN RAISE EXCEPTION 'Property/outlet changed' USING errcode='40001'; END IF;
END $fn$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_hotel_scope(uuid),bite_partner_stage_private.website_hotel_write_scope(uuid) FROM PUBLIC,anon,authenticated,service_role;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_pro_hotel_command(uuid,text,jsonb,uuid)'::regprocedure);
 a:=$old$website_booking_scope(p_property)$old$; b:=$new$website_hotel_write_scope(p_property)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_pro_hotel_command'; END IF;
 src:=replace(src,a,b);
 a:=$old$ OR coalesce((p_payload->'advance'->>'amount')::numeric,0)<>0
  OR coalesce((p_payload->'security'->>'amount')::numeric,0)<>0 THEN
   RAISE EXCEPTION 'No advance/security/provider collection in this staged booking path' USING errcode='42501';
  END IF;$old$; b:=$new$ OR coalesce((p_payload->'security'->>'amount')::numeric,0)<>0 THEN
   RAISE EXCEPTION 'Security and provider collection remain gated' USING errcode='42501';
  END IF;
  IF coalesce(p_payload->'advance'->>'amount','0') !~ '^[0-9]+(\.[0-9]{1,2})?$' THEN
   RAISE EXCEPTION 'Record exact actual booking receipt amount' USING errcode='22023'; END IF;
  IF coalesce((p_payload->'advance'->>'amount')::numeric,0)>0 AND (
   coalesce(p_payload->'advance'->>'method','') NOT IN ('Cash','UPI','Card','Bank Transfer')
   OR (p_payload->'advance'->>'method'<>'Cash' AND
    (p_payload->'advance'->'verified' IS DISTINCT FROM 'true'::jsonb
     OR length(btrim(coalesce(p_payload->'advance'->>'reference',''))) NOT BETWEEN 3 AND 100
     OR NOT coalesce(private.bite_staff_can(p_property,'payment_verify'),false))))
  THEN RAISE EXCEPTION 'Only actual cash or explicitly verified internal non-cash receipt may be recorded' USING errcode='42501'; END IF;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_pro_hotel_command'; END IF;
 src:=replace(src,a,b);
 a:=$old$  -- Checkout can record an actual internal cash receipt in this isolated
  -- hotel ledger. No online/card, security return/application, credit or provider.
  IF coalesce((p_payload->>'upi')::numeric,0)<>0 OR coalesce((p_payload->>'card')::numeric,0)<>0
  OR coalesce((p_payload->>'apply_deposit')::boolean,false) OR coalesce((p_payload->>'deposit_returned')::boolean,false)
  OR coalesce((p_payload->>'allow_credit')::boolean,false) THEN
   RAISE EXCEPTION 'Only isolated cash or already settled checkout; provider/deposit/credit gated' USING errcode='42501';
  END IF;$old$; b:=$new$  -- Manual collection record only, never a Cashfree/provider action.
  IF coalesce((p_payload->>'apply_deposit')::boolean,false) OR coalesce((p_payload->>'deposit_returned')::boolean,false)
   OR coalesce((p_payload->>'allow_credit')::boolean,false) THEN
   RAISE EXCEPTION 'Provider, deposit and credit checkout remain gated' USING errcode='42501';
  END IF;
  IF coalesce(p_payload->>'cash','0') !~ '^[0-9]+(\.[0-9]{1,2})?$'
   OR coalesce(p_payload->>'upi','0') !~ '^[0-9]+(\.[0-9]{1,2})?$'
   OR coalesce(p_payload->>'card','0') !~ '^[0-9]+(\.[0-9]{1,2})?$'
  THEN RAISE EXCEPTION 'Exact actual checkout amounts required' USING errcode='22023'; END IF;
  IF coalesce((p_payload->>'upi')::numeric,0)+coalesce((p_payload->>'card')::numeric,0)>0 AND
   (p_payload->'verified' IS DISTINCT FROM 'true'::jsonb
    OR length(btrim(coalesce(p_payload->>'reference',''))) NOT BETWEEN 3 AND 100
    OR NOT coalesce(private.bite_staff_can(p_property,'payment_verify'),false))
  THEN RAISE EXCEPTION 'Verify actual non-cash receipt before checkout' USING errcode='42501'; END IF;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_pro_hotel_command'; END IF;
 src:=replace(src,a,b);
 a:=$old$IF p_request IS NULL OR p_action IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR p_action NOT IN$old$; b:=$new$IF p_request IS NULL OR p_action IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>131072 OR p_action NOT IN$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_pro_hotel_command'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_pro_hotel_quote(uuid,jsonb)'::regprocedure);
 a:=$old$website_booking_scope(p_property)$old$; b:=$new$website_hotel_scope(p_property)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_pro_hotel_quote'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_pro_hotel_workspace(uuid)'::regprocedure);
 a:=$old$website_booking_scope(p_property)$old$; b:=$new$website_hotel_scope(p_property)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_pro_hotel_workspace'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_reservation_command(uuid,text,jsonb,uuid)'::regprocedure);
 a:=$old$website_booking_scope(p_property)$old$; b:=$new$website_hotel_write_scope(p_property)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_reservation_command'; END IF;
 src:=replace(src,a,b);
 a:=$old$p_action NOT IN ('room_save','guest_save','reserve','cancel','config')$old$; b:=$new$p_action NOT IN ('room_save','guest_save','reserve','cancel','config','billing_settings','folio_tax')$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_reservation_command'; END IF;
 src:=replace(src,a,b);
 a:=$old$p.business_type='hotel' AND p_payload->>'business_type'='hotel'$old$; b:=$new$p.business_type IN ('hotel','hybrid') AND p_payload->>'business_type'=p.business_type$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_reservation_command'; END IF;
 src:=replace(src,a,b);
 a:=$old$ IF p_action='config' THEN$old$; b:=$new$ IF octet_length(p_payload::text)>131072 THEN RAISE EXCEPTION 'Hotel details too large' USING errcode='22023'; END IF;
 IF p_action='billing_settings' THEN
  -- Existing canonical settings/series only; no auto-registration or rate choice.
  IF jsonb_typeof(p_payload->'tax_profile') IS DISTINCT FROM 'object'
   OR p_payload->'tax_profile'->'reviewed' IS DISTINCT FROM 'true'::jsonb
   OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_payload) k WHERE k NOT IN ('tax_profile','prefix','next_number','primary_account'))
   OR EXISTS(SELECT 1 FROM public.bite_folios f WHERE f.property_id=p_property AND f.status='open')
   OR (nullif(btrim(coalesce(p_payload->'tax_profile'->>'gstin','')),'') IS NOT NULL
       AND (coalesce(p_payload->'tax_profile'->>'gstin','') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
       OR coalesce(p_payload->'tax_profile'->>'food_rate','') NOT IN ('5','18')))
   THEN RAISE EXCEPTION 'Explicit reviewed tax configuration required; finish open folios before changing tax settings' USING errcode='42501'; END IF;
 ELSIF p_action='folio_tax' THEN
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_payload) k WHERE k NOT IN ('folio_id','mode'))
   OR coalesce(p_payload->>'mode','') NOT IN ('gst','plain')
   OR NOT EXISTS(SELECT 1 FROM public.bite_folios WHERE id=nullif(p_payload->>'folio_id','')::uuid AND property_id=p_property AND status='open' AND invoice_number IS NULL AND invoice_snapshot IS NULL)
  THEN RAISE EXCEPTION 'Only a current unissued scoped folio can be reviewed' USING errcode='42501'; END IF;
 ELSIF p_action='config' THEN$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_reservation_command'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_reservation_quote(uuid,jsonb)'::regprocedure);
 a:=$old$website_booking_scope(p_property)$old$; b:=$new$website_hotel_scope(p_property)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_reservation_quote'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_document_command(uuid,uuid,uuid,text,jsonb)'::regprocedure);
 a:=$old$website_booking_scope(p_property)$old$; b:=$new$website_hotel_write_scope(p_property)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_document_command'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_document_list(uuid,uuid)'::regprocedure);
 a:=$old$website_booking_scope(p_property)$old$; b:=$new$website_hotel_scope(p_property)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_document_list'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_document_read(uuid,uuid,uuid)'::regprocedure);
 a:=$old$website_booking_scope(p_property)$old$; b:=$new$website_hotel_scope(p_property)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_document_read'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_document_storage_access(text,boolean)'::regprocedure);
 a:=$old$website_booking_scope(prop)$old$; b:=$new$website_hotel_scope(prop)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_document_storage_access'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_assistance_manual(uuid,uuid,uuid,text,text)'::regprocedure);
 a:=$old$website_booking_scope(p_property)$old$; b:=$new$website_hotel_write_scope(p_property)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_assistance_manual'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_assistance_queue(uuid)'::regprocedure);
 a:=$old$website_booking_scope(p_property)$old$; b:=$new$website_hotel_scope(p_property)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_assistance_queue'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_assistance_staff(uuid,uuid,text,text,text)'::regprocedure);
 a:=$old$website_booking_scope(p_property)$old$; b:=$new$website_hotel_write_scope(p_property)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_assistance_staff'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_operational_scope(uuid,uuid)'::regprocedure);
 a:=$old$PERFORM bite_partner_stage_private.website_booking_scope(p_property);$old$; b:=$new$PERFORM bite_partner_stage_private.website_hotel_scope(p_property);$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_operational_scope'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_operational_write_scope(uuid,uuid)'::regprocedure);
 a:=$old$ PERFORM bite_partner_stage_private.website_operational_scope(p_property,p_restaurant);
 PERFORM 1 FROM public.bite_properties$old$; b:=$new$ IF p_restaurant IS NULL THEN
  PERFORM bite_partner_stage_private.website_hotel_write_scope(p_property);
  RETURN;
 END IF;
 PERFORM bite_partner_stage_private.website_operational_scope(p_property,p_restaurant);
 PERFORM 1 FROM public.bite_properties$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_operational_write_scope'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_operational_owner_operations_command(uuid,uuid,text,jsonb,uuid)'::regprocedure);
 a:=$old$'expense_payment','supplier_payment','customer_receipt','staff_advance','salary_payment') THEN
  RAISE EXCEPTION$old$; b:=$new$'expense_payment','supplier_payment','customer_receipt','staff_advance','salary_payment','manual_cashbook_edit','manual_cashbook_delete','expense_payment_correct','staff_payment_correct','paid_payroll_adjustment') THEN
  RAISE EXCEPTION$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_operational_owner_operations_command'; END IF;
 src:=replace(src,a,b);
 a:=$old$p_action NOT IN ('expense_save','expense_delete','expense_payment','report_preset','cash_close','cash_reopen','legacy_cash_reopen')$old$; b:=$new$p_action NOT IN ('expense_save','expense_delete','expense_payment','expense_payment_correct','manual_cashbook_edit','manual_cashbook_delete','report_preset','cash_close','cash_reopen','legacy_cash_reopen')$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_operational_owner_operations_command'; END IF;
 src:=replace(src,a,b);
 a:=$old$ RETURN private.owner_operations_command(p_property,p_restaurant,p_action,p_payload,p_request);$old$; b:=$new$ IF p_action IN ('manual_cashbook_edit','manual_cashbook_delete','expense_payment_correct','staff_payment_correct','paid_payroll_adjustment') THEN
  IF p_payload->>'reviewed' IS DISTINCT FROM 'on' THEN RAISE EXCEPTION 'Explicit reviewed correction required' USING errcode='42501'; END IF;
  IF p_restaurant IS NULL AND p_action IN ('manual_cashbook_edit','manual_cashbook_delete') AND p_payload->>'source' IS DISTINCT FROM 'hotel' THEN
   RAISE EXCEPTION 'Select the approved outlet for restaurant corrections' USING errcode='42501'; END IF;
 END IF;
 RETURN private.owner_operations_command(p_property,p_restaurant,p_action,p_payload,p_request);$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: website_operational_owner_operations_command'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('private.bite_apply_bill_tax(uuid,uuid,text)'::regprocedure);
 a:=$old$  if line.tax_rate is distinct from rate or line.tax_amount<>round(line.amount*rate/100,2)then$old$; b:=$new$  -- A room-posted restaurant sale has already been issued at a fixed net/tax
  -- basis. Never silently reprice it when reviewing the hotel's folio.
  if line.source_order_id is not null then
   if not exists(select 1 from public.orders o join public.order_financials f on f.order_id=o.id and f.restaurant_id=o.restaurant_id
     join public.bite_property_outlets po on po.restaurant_id=o.restaurant_id and po.property_id=p_property
     where o.id=line.source_order_id and not o.is_demo and not f.is_demo
      and f.tax_amount=line.tax_amount and f.customer_payable_amount=line.amount+line.tax_amount)
    or line.tax_amount<>round(line.amount*rate/100,2)
   then raise exception 'Posted food tax snapshot differs; resolve source reconciliation before invoice review' using errcode='23514'; end if;
   continue;
  end if;
  if line.tax_rate is distinct from rate or line.tax_amount<>round(line.amount*rate/100,2)then$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: bite_apply_bill_tax'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
-- Existing raw writer/receipt/settlement holds remain closed.
DO $post$
DECLARE t text;n bigint;sig text;r text;
BEGIN
 IF (SELECT orders_digest FROM pg_temp.stage_hybrid_before) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o)
 OR (SELECT financial_digest FROM pg_temp.stage_hybrid_before) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(fin)::text,'|' ORDER BY fin.id),'')) FROM public.order_financials fin)
 OR (SELECT users FROM pg_temp.stage_hybrid_before)<>(SELECT count(*) FROM auth.users)
 OR (SELECT listing FROM pg_temp.stage_hybrid_before) IS DISTINCT FROM pg_get_functiondef('bite_partner_stage_private.website_listing_scope(uuid)'::regprocedure)
 OR (SELECT booking FROM pg_temp.stage_hybrid_before) IS DISTINCT FROM pg_get_functiondef('bite_partner_stage_private.website_booking_scope(uuid)'::regprocedure)
 OR (SELECT taxable_gate FROM pg_temp.stage_hybrid_before) IS DISTINCT FROM pg_get_functiondef('bite_partner_stage_private.website_issue_tax_supported(uuid)'::regprocedure)
 OR has_schema_privilege('authenticated','private','USAGE')
 THEN RAISE EXCEPTION 'Preservation assertion failed'; END IF;
 FOREACH t IN ARRAY ARRAY['public.bite_properties','public.bite_property_outlets','public.bite_outlet_applications','public.bite_stays','public.bite_folios','public.bite_folio_entries','public.bite_invoice_series','public.bite_guests','public.bite_guest_documents','private.owner_operation_requests','private.owner_expense_allocations','private.owner_expense_payment_corrections','private.owner_staff_payment_corrections','public.restaurant_order_payments','public.restaurant_order_refunds','public.restaurant_employee_payments','public.restaurant_supplier_payments','public.restaurant_customer_ledger_entries','private.bite_property_trials','private.bite_paid_subscription_terms','private.bite_paid_subscription_bill_usage','private.bite_trial_pos_bills','public.bite_refund_jobs','storage.objects']::text[] LOOP
  EXECUTE format('SELECT count(*) FROM %s',t) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'Unexpected business rows in %',t; END IF;
 END LOOP;
 FOREACH sig IN ARRAY ARRAY['bite_partner_stage_private.website_hotel_scope(uuid)','bite_partner_stage_private.website_hotel_write_scope(uuid)','private.bite_apply_bill_tax(uuid,uuid,text)','private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)','private.owner_operations_command(uuid,uuid,text,jsonb,uuid)','private.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)','private.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)','public.record_order_payment_reconciliation(uuid,numeric,numeric)','public.create_weekly_settlement_draft(uuid,date,date)']::text[] LOOP
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(r,sig,'EXECUTE') THEN RAISE EXCEPTION 'Unexpected raw API exposure: %',sig; END IF;
  END LOOP;
 END LOOP;
 IF has_function_privilege('anon','public.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)','EXECUTE')
 OR has_function_privilege('anon','public.owner_operations_command(uuid,uuid,text,jsonb,uuid)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.owner_operations_command(uuid,uuid,text,jsonb,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Scoped API grants changed'; END IF;
END $post$;
SET LOCAL ROLE authenticated;
DO $deny$
BEGIN
 BEGIN
  PERFORM public.bite_owner_pro_hotel_workspace(gen_random_uuid());
  RAISE EXCEPTION 'Unverified hotel caller allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.bite_property_command(gen_random_uuid(),'billing_settings','{}'::jsonb,gen_random_uuid());
  RAISE EXCEPTION 'Unverified GST settings caller allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.owner_operations_command(gen_random_uuid(),NULL,'manual_cashbook_edit','{}'::jsonb,gen_random_uuid());
  RAISE EXCEPTION 'Unverified correction caller allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $deny$;
RESET ROLE;
NOTIFY pgrst,'reload schema';
COMMIT;
