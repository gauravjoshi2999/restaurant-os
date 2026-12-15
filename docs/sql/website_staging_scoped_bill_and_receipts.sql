-- Existing isolated bite-partner-staging only. Original 23-source lock unchanged.
-- Depends on applied website_staging_pos_folio_usage_guards 20261215171530,
-- exact source blob a48df2d5d4dd63c5ec485101580cbccac86b9331; no guard replay.
-- No provider action, trial enrollment, paid term, business fixture or production release.
BEGIN;
DO $pre$
DECLARE t text;n bigint;
BEGIN
 FOREACH t IN ARRAY ARRAY['public.bite_properties','public.bite_property_outlets','public.bite_outlet_applications','public.platform_admins','bite_partner_stage_private.website_secondary_identity','private.bite_property_trials','private.bite_trial_pos_bills','private.bite_paid_subscription_bill_usage','private.bite_paid_subscription_attempts','private.bite_paid_subscription_receipts','private.bite_paid_subscription_terms','public.bite_folio_entries','public.restaurant_order_payments','public.restaurant_order_refunds','public.restaurant_supplier_payments','public.restaurant_employee_payments','public.restaurant_customer_ledger_entries','private.owner_expense_allocations','private.owner_operation_requests','public.bite_owner_restaurant_requests','public.bite_owner_pos_issue_details','public.bite_owner_room_pos_snapshots','public.bite_refund_jobs','storage.objects']::text[] LOOP
  EXECUTE format('SELECT count(*) FROM %s',t) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'Staged business state changed: %',t; END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.orders)<>4 OR (SELECT count(*) FROM public.order_financials)<>4
 OR (SELECT count(*) FROM auth.users)<>3 OR EXISTS(SELECT 1 FROM public.orders WHERE channel<>'Own Platform')
 OR has_schema_privilege('authenticated','private','USAGE')
 OR to_regprocedure('private.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)') IS NOT NULL
 OR to_regprocedure('private.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)') IS NOT NULL
 OR has_function_privilege('authenticated','public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)','EXECUTE')
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgname='website_pos_status_guard' AND tgenabled='O')
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgname='bite_meter_paid_pos_bill' AND tgenabled='O')
 OR strpos(pg_get_functiondef('public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)'::regprocedure),'private.bite_hotel_account_command(p_property_id,''room_pos''')=0
 THEN RAISE EXCEPTION 'POS dependency or scope changed'; END IF;
END $pre$;
CREATE TEMP TABLE stage_bill_before ON COMMIT DROP AS SELECT
 (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o) AS order_digest,
 (SELECT md5(coalesce(string_agg(to_jsonb(financial_row)::text,'|' ORDER BY financial_row.id),'')) FROM public.order_financials financial_row) AS financial_digest,
 (SELECT count(*) FROM auth.users) AS users;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)'::regprocedure);
 a:=$old$perform public.create_order_financial_snapshot(ord);$old$; b:=$new$perform public.create_order_financial_snapshot(ord,discount);$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('public.guard_restaurant_order_payment()'::regprocedure);
 a:=$old$select o.amount,o.channel,o.status into order_total,order_channel,order_status$old$; b:=$new$select greatest(o.amount-o.waived_off_amount,0),o.channel,o.status into order_total,order_channel,order_status$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: public.guard_restaurant_order_payment()'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('private.bite_meter_trial_pos_bill()'::regprocedure);
 a:=$old$ if not found then return new; end if;$old$; b:=$new$ if not found then return new; end if;
 if exists(select 1 from private.bite_paid_active_offer(trial_property,issued_at)) then return new; end if;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.bite_meter_trial_pos_bill()'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('private.create_order_with_items_and_table(uuid,text,text,text,text,jsonb,uuid)'::regprocedure);
 a:=$old$v_total numeric(14,2):=0;$old$; b:=$new$v_total numeric(14,2):=0; v_room_discount numeric:=0;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.create_order_with_items_and_table(uuid,text,text,text,text,jsonb,uuid)'; END IF;
 src:=replace(src,a,b);
 a:=$old$perform public.create_order_financial_snapshot(v_order_id);$old$; b:=$new$-- Discount comes only from the current canonical room issue journal.
 if p_order_code like 'POS-ROOM-%' then
  select coalesce((r.payload->>'discount_amount')::numeric,0) into v_room_discount
  from public.bite_owner_restaurant_requests r
  where r.restaurant_id=p_restaurant_id and r.request_id::text=substr(p_order_code,10)
   and r.actor_id=auth.uid() and r.kind='room.issue' and r.transaction_id=txid_current() and r.result is null
   and r.property_id::text=current_setting('bite.staff_room_charge_scope',true)
   and exists(select 1 from public.bite_property_outlets o where o.property_id=r.property_id and o.restaurant_id=p_restaurant_id);
  if not found then v_room_discount:=0; end if;
  if v_room_discount<0 or v_room_discount>=v_total or v_room_discount<>round(v_room_discount,2) then raise exception 'Invalid room quote discount'; end if;
 end if;
 perform public.create_order_financial_snapshot(v_order_id,v_room_discount);$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: private.create_order_with_items_and_table(uuid,text,text,text,text,jsonb,uuid)'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
CREATE TRIGGER bite_room_posted_refund_guard BEFORE INSERT OR DELETE OR UPDATE ON public.restaurant_order_refunds
 FOR EACH ROW EXECUTE FUNCTION private.bite_guard_room_posted_pos();
ALTER FUNCTION public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb) SET SCHEMA private;
ALTER FUNCTION public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb),private.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- No inferred GST liability or zeroing tax on a registered property.
CREATE FUNCTION bite_partner_stage_private.website_issue_tax_supported(p_property uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT coalesce((SELECT nullif(btrim(p.tax_profile->>'gstin'),'') IS NULL
 AND coalesce(nullif(p.tax_profile->>'food_rate','')::numeric,0)=0 FROM public.bite_properties p WHERE p.id=p_property),false)
$fn$;
CREATE FUNCTION bite_partner_stage_private.website_issue_entitlement(p_property uuid,p_room boolean)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE paid record;trial record;allowance integer;
BEGIN
 IF auth.uid() IS NULL OR p_property IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO paid FROM private.bite_paid_active_offer(p_property,statement_timestamp());
 IF FOUND THEN
  IF NOT EXISTS(SELECT 1 FROM private.bite_paid_subscription_terms t
    JOIN private.bite_paid_subscription_receipts r ON r.attempt_id=t.receipt_id
    JOIN private.bite_paid_subscription_attempts a ON a.id=r.attempt_id
    WHERE t.receipt_id=paid.term_id AND t.property_id=p_property AND a.property_id=p_property
    AND a.status='paid' AND a.currency='INR' AND a.amount_paise>0 AND r.verified_at IS NOT NULL)
  OR jsonb_typeof(paid.offer) IS DISTINCT FROM 'object' OR NOT (paid.offer ? 'pos_bill_limit') THEN RETURN NULL; END IF;
  IF p_room OR paid.offer->'pos_bill_limit'='null'::jsonb THEN RETURN 'paid'; END IF;
  IF coalesce(paid.offer->>'pos_bill_limit','') !~ '^[0-9]{1,9}$' THEN RETURN NULL; END IF;
  allowance:=(paid.offer->>'pos_bill_limit')::integer;
  IF (SELECT count(*) FROM private.bite_paid_subscription_bill_usage WHERE term_id=paid.term_id AND bucket='included')<allowance
   OR private.bite_paid_recharge_balance(p_property)>0 THEN RETURN 'paid'; END IF;
  RETURN NULL;
 END IF;
 IF EXISTS(SELECT 1 FROM private.bite_paid_subscription_terms WHERE property_id=p_property) THEN RETURN NULL; END IF;
 SELECT * INTO trial FROM private.bite_property_trials WHERE property_id=p_property
 AND starts_at<=statement_timestamp() AND ends_at>statement_timestamp();
 IF FOUND AND (p_room OR (SELECT count(*) FROM private.bite_trial_pos_bills WHERE property_id=p_property)<trial.pos_bill_limit)
 THEN RETURN 'trial'; END IF;
 RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_issue_tax_supported(uuid),bite_partner_stage_private.website_issue_entitlement(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION bite_partner_stage_private.website_operational_pos_issue(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE result jsonb;ord uuid;mode text;tender jsonb;paid numeric;
BEGIN
 IF p_restaurant_id IS NULL THEN RAISE EXCEPTION 'Approved outlet required' USING errcode='42501'; END IF;
 PERFORM bite_partner_stage_private.website_operational_write_scope(p_property_id,p_restaurant_id);
 IF p_request_id IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>131072
 OR coalesce(p_payload->>'order_code','') LIKE 'POS-ROOM-%'
 OR coalesce(p_payload->>'discount_amount','0') !~ '^[0-9]+(\.[0-9]{1,2})?$'
 OR jsonb_typeof(p_payload->'tenders') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'Valid internal POS details required' USING errcode='22023'; END IF;
 FOR tender IN SELECT value FROM jsonb_array_elements(p_payload->'tenders') LOOP
  IF coalesce(tender->>'method','') NOT IN ('Cash','UPI','Card','Bank Transfer')
  OR coalesce(tender->>'amount','') !~ '^[0-9]+(\.[0-9]{1,2})?$' THEN
   RAISE EXCEPTION 'Actual internal tender required' USING errcode='22023';
  END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.bite_owner_restaurant_requests WHERE restaurant_id=p_restaurant_id AND request_id=p_request_id) THEN
  RETURN private.bite_owner_pos_issue_v1(p_restaurant_id,p_property_id,p_request_id,p_payload);
 END IF;
 IF NOT bite_partner_stage_private.website_issue_tax_supported(p_property_id) THEN RAISE EXCEPTION 'Taxable POS issuance remains gated' USING errcode='42501'; END IF;
 mode:=bite_partner_stage_private.website_issue_entitlement(p_property_id,false);
 IF mode IS NULL THEN RAISE EXCEPTION 'Existing active POS entitlement or bill allowance required' USING errcode='42501'; END IF;
 result:=private.bite_owner_pos_issue_v1(p_restaurant_id,p_property_id,p_request_id,p_payload);
 ord:=(result->>'order_id')::uuid;
 SELECT coalesce(sum(amount),0) INTO paid FROM public.restaurant_order_payments WHERE order_id=ord AND restaurant_id=p_restaurant_id;
 IF ord IS NULL OR NOT EXISTS(SELECT 1 FROM public.orders o JOIN public.order_financials f ON f.order_id=o.id AND f.restaurant_id=o.restaurant_id
   JOIN public.bite_owner_pos_issue_details d ON d.order_id=o.id AND d.restaurant_id=o.restaurant_id
   WHERE o.id=ord AND o.restaurant_id=p_restaurant_id AND o.channel IN('POS - Counter','POS - Takeaway','POS - Dine-in')
   AND o.delivery_type='pickup' AND o.status='Completed' AND NOT o.is_demo
   AND o.amount-o.waived_off_amount=(result->>'total')::numeric
   AND f.restaurant_discount=o.waived_off_amount AND f.customer_payable_amount=(result->>'total')::numeric
   AND d.property_id=p_property_id AND d.request_id=p_request_id AND d.due_at_issue=(result->>'due')::numeric)
 OR paid IS DISTINCT FROM (result->>'paid')::numeric
 OR EXISTS(SELECT 1 FROM public.bite_folio_entries WHERE source_order_id=ord)
 OR (SELECT count(*) FROM private.bite_paid_subscription_bill_usage WHERE order_id=ord AND property_id=p_property_id)<>(CASE WHEN mode='paid' THEN 1 ELSE 0 END)
 OR (SELECT count(*) FROM private.bite_trial_pos_bills WHERE order_id=ord AND property_id=p_property_id)<>(CASE WHEN mode='trial' THEN 1 ELSE 0 END)
 THEN RAISE EXCEPTION 'Bill/receipt/usage did not reconcile atomically' USING errcode='23514'; END IF;
 RETURN result;
END $fn$;
CREATE FUNCTION public.bite_owner_pos_issue_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 SELECT bite_partner_stage_private.website_operational_pos_issue(p_restaurant_id,p_property_id,p_request_id,p_payload)
$fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_room_issue(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE result jsonb;ord uuid;
BEGIN
 IF p_restaurant_id IS NULL THEN RAISE EXCEPTION 'Approved outlet required' USING errcode='42501'; END IF;
 PERFORM bite_partner_stage_private.website_operational_write_scope(p_property_id,p_restaurant_id);
 IF NOT EXISTS(SELECT 1 FROM public.bite_properties WHERE id=p_property_id AND business_type='hybrid')
 OR p_request_id IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>131072
 OR coalesce(p_payload->>'discount_amount','0') !~ '^[0-9]+(\.[0-9]{1,2})?$'
 THEN RAISE EXCEPTION 'Valid approved hybrid room charge required' USING errcode='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.bite_owner_restaurant_requests WHERE restaurant_id=p_restaurant_id AND request_id=p_request_id) THEN
  RETURN private.bite_owner_room_issue_v1(p_restaurant_id,p_property_id,p_request_id,p_payload);
 END IF;
 IF NOT bite_partner_stage_private.website_issue_tax_supported(p_property_id) THEN RAISE EXCEPTION 'Taxable room issuance remains gated' USING errcode='42501'; END IF;
 IF bite_partner_stage_private.website_issue_entitlement(p_property_id,true) IS NULL THEN RAISE EXCEPTION 'Current property entitlement required' USING errcode='42501'; END IF;
 result:=private.bite_owner_room_issue_v1(p_restaurant_id,p_property_id,p_request_id,p_payload);
 ord:=(result->>'order_id')::uuid;
 IF ord IS NULL OR NOT EXISTS(SELECT 1 FROM public.orders o
  JOIN public.order_financials f ON f.order_id=o.id AND f.restaurant_id=o.restaurant_id
  JOIN public.bite_folio_entries e ON e.source_order_id=o.id
  JOIN public.bite_owner_room_pos_snapshots s ON s.order_id=o.id AND s.folio_id=e.folio_id
  JOIN public.bite_folios fol ON fol.id=e.folio_id AND fol.property_id=e.property_id AND fol.stay_id=s.stay_id
  JOIN public.bite_stays st ON st.id=s.stay_id AND st.room_id=s.room_id AND st.property_id=s.property_id
  WHERE o.id=ord AND o.restaurant_id=p_restaurant_id AND o.delivery_type='pickup' AND NOT o.is_demo
  AND s.property_id=p_property_id AND s.restaurant_id=p_restaurant_id AND s.request_id=p_request_id
  AND e.property_id=p_property_id AND e.kind='charge' AND e.category='food' AND e.status='confirmed'
  AND fol.status='open' AND st.status='in_house' AND e.folio_id=(p_payload->>'folio_id')::uuid
  AND e.tax_amount=0 AND e.amount=(result->>'total')::numeric
  AND o.amount-o.waived_off_amount=e.amount AND f.customer_payable_amount=e.amount AND f.restaurant_discount=o.waived_off_amount)
 OR (SELECT count(*) FROM public.bite_folio_entries WHERE source_order_id=ord)<>1
 OR EXISTS(SELECT 1 FROM public.restaurant_order_payments WHERE order_id=ord)
 OR EXISTS(SELECT 1 FROM private.bite_paid_subscription_bill_usage WHERE order_id=ord)
 OR EXISTS(SELECT 1 FROM private.bite_trial_pos_bills WHERE order_id=ord)
 THEN RAISE EXCEPTION 'Room sale/folio/usage did not reconcile atomically' USING errcode='23514'; END IF;
 RETURN result;
END $fn$;
CREATE FUNCTION public.bite_owner_room_issue_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 SELECT bite_partner_stage_private.website_operational_room_issue(p_restaurant_id,p_property_id,p_request_id,p_payload)
$fn$;
REVOKE ALL ON FUNCTION public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb),public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb),
 bite_partner_stage_private.website_operational_pos_issue(uuid,uuid,uuid,jsonb),bite_partner_stage_private.website_operational_room_issue(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb),public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb),
 bite_partner_stage_private.website_operational_pos_issue(uuid,uuid,uuid,jsonb),bite_partner_stage_private.website_operational_room_issue(uuid,uuid,uuid,jsonb) TO authenticated;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_operational_owner_operations_command(uuid,uuid,text,jsonb,uuid)'::regprocedure);
 a:=$old$'payroll_prepare','payroll_line','payroll_approve','payroll_recall','customer_save') THEN$old$; b:=$new$'payroll_prepare','payroll_line','payroll_approve','payroll_recall','customer_save','expense_payment','supplier_payment','customer_receipt','staff_advance','salary_payment') THEN$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: bite_partner_stage_private.website_operational_owner_operations_command(uuid,uuid,text,jsonb,uuid)'; END IF;
 src:=replace(src,a,b);
 a:=$old$p_action NOT IN ('expense_save','expense_delete','report_preset','cash_close','cash_reopen','legacy_cash_reopen')$old$; b:=$new$p_action NOT IN ('expense_save','expense_delete','expense_payment','report_preset','cash_close','cash_reopen','legacy_cash_reopen')$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: bite_partner_stage_private.website_operational_owner_operations_command(uuid,uuid,text,jsonb,uuid)'; END IF;
 src:=replace(src,a,b);
 a:=$old$ RETURN private.owner_operations_command(p_property,p_restaurant,p_action,p_payload,p_request);$old$; b:=$new$ IF p_action IN ('expense_payment','supplier_payment','customer_receipt','staff_advance','salary_payment') THEN
  IF coalesce(p_payload->>'method','') NOT IN ('cash','upi','card','bank')
  OR coalesce(p_payload->>'day','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  OR (p_payload->>'day')::date<date '2000-01-01'
  OR (p_payload->>'day')::date>(now() at time zone 'Asia/Kolkata')::date
  OR length(btrim(coalesce(p_payload->>'reference',''))) NOT BETWEEN 3 AND 100
  OR coalesce(p_payload->>'amount','') !~ '^[0-9]+(\.[0-9]{1,2})?$'
  OR (p_payload->>'amount')::numeric<=0
  THEN RAISE EXCEPTION 'Actual internal amount, method, date and reference required' USING errcode='22023'; END IF;
  IF p_action='expense_payment' AND NOT EXISTS(SELECT 1 FROM private.owner_expense_bills x
    WHERE x.id=nullif(p_payload->>'id','')::uuid AND x.property_id=p_property AND x.restaurant_id IS NOT DISTINCT FROM p_restaurant
    AND (p_restaurant IS NOT NULL OR x.workspace='hotel'))
  THEN RAISE EXCEPTION 'Expense bill outside selected scope' USING errcode='42501'; END IF;
  IF p_action='supplier_payment' AND NOT (
    EXISTS(SELECT 1 FROM private.owner_expense_bills x WHERE x.id=nullif(p_payload->>'billId','')::uuid
      AND x.property_id=p_property AND x.restaurant_id=p_restaurant AND x.supplier_id=nullif(p_payload->>'id','')::uuid)
    OR EXISTS(SELECT 1 FROM public.restaurant_purchases x WHERE x.id=nullif(p_payload->>'billId','')::uuid
      AND x.restaurant_id=p_restaurant AND x.supplier_id=nullif(p_payload->>'id','')::uuid AND x.owner_cancelled_at IS NULL))
  THEN RAISE EXCEPTION 'Supplier bill outside selected scope' USING errcode='42501'; END IF;
 END IF;
 RETURN private.owner_operations_command(p_property,p_restaurant,p_action,p_payload,p_request);$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Source anchor changed: bite_partner_stage_private.website_operational_owner_operations_command(uuid,uuid,text,jsonb,uuid)'; END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
CREATE OR REPLACE FUNCTION bite_partner_stage_private.website_operational_restaurant_contract(p_restaurant_id uuid,p_property_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_restaurant_id IS NULL THEN RAISE EXCEPTION 'Approved outlet required' USING errcode='42501'; END IF;
 PERFORM bite_partner_stage_private.website_operational_scope(p_property_id,p_restaurant_id);
 RETURN jsonb_build_object('version',1,'atomic_pos',bite_partner_stage_private.website_issue_tax_supported(p_property_id)
 AND bite_partner_stage_private.website_issue_entitlement(p_property_id,false) IS NOT NULL,
 'menu_channels',true,'draft_commands',true,'refund_review',false,'review_drafts',false,'order_preparation',false,
 'order_signals',false,'staged_owner_only',true,'taxable_pos',false);
END $fn$;
DO $post$
DECLARE t text;n bigint;f text;r text;
BEGIN
 IF (SELECT order_digest FROM pg_temp.stage_bill_before) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o)
 OR (SELECT financial_digest FROM pg_temp.stage_bill_before) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(financial_row)::text,'|' ORDER BY financial_row.id),'')) FROM public.order_financials financial_row)
 OR (SELECT users FROM pg_temp.stage_bill_before)<>(SELECT count(*) FROM auth.users)
 OR has_schema_privilege('authenticated','private','USAGE') THEN RAISE EXCEPTION 'Prior QA state changed'; END IF;
 FOREACH t IN ARRAY ARRAY['public.bite_properties','public.bite_property_outlets','public.bite_outlet_applications','public.platform_admins','bite_partner_stage_private.website_secondary_identity','private.bite_property_trials','private.bite_trial_pos_bills','private.bite_paid_subscription_bill_usage','private.bite_paid_subscription_attempts','private.bite_paid_subscription_receipts','private.bite_paid_subscription_terms','public.bite_folio_entries','public.restaurant_order_payments','public.restaurant_order_refunds','public.restaurant_supplier_payments','public.restaurant_employee_payments','public.restaurant_customer_ledger_entries','private.owner_expense_allocations','private.owner_operation_requests','public.bite_owner_restaurant_requests','public.bite_owner_pos_issue_details','public.bite_owner_room_pos_snapshots','public.bite_refund_jobs','storage.objects']::text[] LOOP
  EXECUTE format('SELECT count(*) FROM %s',t) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'Unexpected business rows in %',t; END IF;
 END LOOP;
 FOREACH f IN ARRAY ARRAY['public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)','public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)']::text[] LOOP
  IF (SELECT prosecdef FROM pg_proc WHERE oid=f::regprocedure) OR NOT has_function_privilege('authenticated',f,'EXECUTE')
  OR has_function_privilege('anon',f,'EXECUTE') OR has_function_privilege('service_role',f,'EXECUTE') THEN RAISE EXCEPTION 'Unexpected scoped public grants'; END IF;
 END LOOP;
 FOREACH f IN ARRAY ARRAY['private.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)','private.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)','public.create_order_financial_snapshot(uuid,numeric,numeric,numeric,numeric,numeric)','public.create_pos_order_with_payment(uuid,text,text,text,text,jsonb,numeric,text,date,text,uuid)','private.create_order_with_items_and_table(uuid,text,text,text,text,jsonb,uuid)','public.record_restaurant_supplier_payment(uuid,uuid,numeric,date,text,uuid,text)','public.record_restaurant_khata_receipt(uuid,uuid,numeric,date,text,uuid,text,text,boolean)','public.bite_owner_order_action_v1(uuid,uuid,uuid,text,jsonb)','public.bite_owner_adjust_preparation_v1(uuid,uuid,uuid,jsonb)','public.record_order_payment_reconciliation(uuid,numeric,numeric)','public.create_weekly_settlement_draft(uuid,date,date)']::text[] LOOP
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(r,f,'EXECUTE') THEN RAISE EXCEPTION 'Held raw/provider API exposed: %',f; END IF;
  END LOOP;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.restaurant_order_refunds'::regclass AND tgname='bite_room_posted_refund_guard' AND tgenabled='O')
 OR strpos(pg_get_functiondef('private.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)'::regprocedure),'create_order_financial_snapshot(ord,discount)')=0
 OR strpos(pg_get_functiondef('private.create_order_with_items_and_table(uuid,text,text,text,text,jsonb,uuid)'::regprocedure),'create_order_financial_snapshot(v_order_id,v_room_discount)')=0
 THEN RAISE EXCEPTION 'Snapshot/folio protection missing'; END IF;
END $post$;
SET LOCAL ROLE authenticated;
DO $deny$
BEGIN
 BEGIN
  PERFORM public.bite_owner_pos_issue_v1(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'{}'::jsonb);
  RAISE EXCEPTION 'Unverified POS caller was allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.bite_owner_room_issue_v1(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'{}'::jsonb);
  RAISE EXCEPTION 'Unverified room caller was allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.owner_operations_command(gen_random_uuid(),NULL,'expense_payment','{}'::jsonb,gen_random_uuid());
  RAISE EXCEPTION 'Unverified recording caller was allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $deny$;
RESET ROLE;
NOTIFY pgrst,'reload schema';
COMMIT;
