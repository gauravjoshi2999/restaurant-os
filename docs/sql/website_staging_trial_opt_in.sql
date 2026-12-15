-- Isolated website staging only. Canonical approved trial source 4ddc68f5db8b28cedb2b87ad58f3a026aea7a4a8.
-- No automatic enrollment, provider action, account/role grant, property or business fixture.
-- Preserve original 23-source lock 2d0455f99349a527ac1d2b111e0c7cdcb7c4414e.
BEGIN;
DO $pre$
BEGIN
 IF (SELECT count(*) FROM auth.users)<>3 OR (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR EXISTS(SELECT 1 FROM bite_partner_stage_private.website_secondary_identity)
 OR EXISTS(SELECT 1 FROM public.platform_admins) OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets) OR EXISTS(SELECT 1 FROM private.bite_property_trials)
 OR EXISTS(SELECT 1 FROM private.bite_paid_subscription_terms) OR EXISTS(SELECT 1 FROM private.bite_paid_subscription_attempts)
 OR EXISTS(SELECT 1 FROM public.bite_property_audit)
 OR (SELECT count(*) FROM public.orders)<>4 OR (SELECT count(*) FROM public.order_financials)<>4
 OR to_regprocedure('public.bite_website_start_trial_v1(uuid,text,uuid)') IS NOT NULL
 OR has_schema_privilege('authenticated','private','USAGE')
 THEN RAISE EXCEPTION 'Existing isolated authorization baseline changed';END IF;
END $pre$;
CREATE TEMP TABLE trial_before ON COMMIT DROP AS SELECT
 (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o) orders_digest,
 (SELECT md5(coalesce(string_agg(to_jsonb(f)::text,'|' ORDER BY f.id),'')) FROM public.order_financials f) financial_digest,
 (SELECT count(*) FROM auth.users) users;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_trial_usage(uuid)'::regprocedure);
 a:=$old$'purchase_enabled',false,'existing_checkout_entitlement_independent',true$old$; b:=$new$'purchase_enabled',false,'existing_checkout_entitlement_independent',true,
 'trial_enrollment_available',coalesce(v_mapping IN ('approved','not_required') AND v_result->>'status'='not_enrolled'
 AND NOT EXISTS(SELECT 1 FROM private.bite_paid_subscription_terms t WHERE t.property_id=p_property)
 AND NOT EXISTS(SELECT 1 FROM private.bite_paid_subscription_attempts a WHERE a.property_id=p_property)
 AND (SELECT count(*) FROM public.bite_rooms r WHERE r.property_id=p_property AND r.active)<=15,false),
 'trial_offer',jsonb_build_object('version','approved_trial_v1','days',30,'pos_bill_limit',300,'room_limit',15,'amount_paise',0)$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Scope changed: website_trial_usage';END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_reservation_command(uuid,text,jsonb,uuid)'::regprocedure);
 a:=$old$ ELSIF p_action='reserve' AND (EXISTS$old$; b:=$new$ ELSIF p_action='reserve' AND NOT EXISTS(SELECT 1 FROM public.bite_property_commands c
   WHERE c.property_id=p_property AND c.request_id=p_request AND c.created_by=auth.uid())
 AND bite_partner_stage_private.website_issue_entitlement(p_property,true) IS NULL THEN
  RAISE EXCEPTION 'Start an eligible reviewed trial or active plan before a new reservation' USING errcode='42501';
 ELSIF p_action='reserve' AND (EXISTS$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Scope changed: website_reservation_command';END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;
DO $patch$
DECLARE src text;a text;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_pro_hotel_command(uuid,text,jsonb,uuid)'::regprocedure);
 a:=$old$ IF p_action='book' THEN$old$; b:=$new$ IF p_action='book' THEN
  -- A new booking or walk-in needs an active entitlement. A confirmed existing
  -- reservation can still arrive after expiry; the canonical command validates
  -- guest, room, dates, quote and exact replay. Checkout stays independent.
  IF bite_partner_stage_private.website_issue_entitlement(p_property,true) IS NULL
  AND NOT EXISTS(SELECT 1 FROM public.bite_property_commands c WHERE c.property_id=p_property AND c.request_id=p_request
    AND c.created_by=auth.uid() AND c.action='owner_pro_book' AND c.payload=p_payload)
  AND NOT (coalesce(p_payload->'quote'->>'mode'='checkin',false) AND EXISTS(
    SELECT 1 FROM public.bite_stays st WHERE st.property_id=p_property
      AND st.id=nullif(p_payload->'quote'->>'stay_id','')::uuid AND st.status='reserved'
      AND st.guest_id=nullif(p_payload->>'guest_id','')::uuid)) THEN
   RAISE EXCEPTION 'Active entitlement required for a new booking; existing reservation arrival and checkout remain available' USING errcode='42501';
  END IF;$new$;
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Scope changed: website_pro_hotel_command';END IF;
 src:=replace(src,a,b);
 EXECUTE src;
END $patch$;

CREATE FUNCTION bite_partner_stage_private.website_start_trial(p_property uuid,p_offer text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE rid uuid;typ text;current_usage jsonb;prior public.bite_property_audit;started timestamptz;
BEGIN
 IF p_property IS NULL OR p_request IS NULL OR p_offer IS DISTINCT FROM 'approved_trial_v1'
 OR bite_partner_stage_private.website_role_status()->>'role' IS DISTINCT FROM 'owner'
 THEN RAISE EXCEPTION 'Confirmed Owner and explicit approved trial selection required' USING errcode='42501';END IF;
 SELECT business_type INTO typ FROM public.bite_properties WHERE id=p_property;
 IF typ='hotel' THEN
  PERFORM bite_partner_stage_private.website_hotel_write_scope(p_property);
 ELSIF typ IN ('restaurant','hybrid') THEN
  SELECT restaurant_id INTO rid FROM public.bite_property_outlets WHERE property_id=p_property;
  IF rid IS NULL OR (SELECT count(*) FROM public.bite_property_outlets WHERE property_id=p_property)<>1
  THEN RAISE EXCEPTION 'Approved linked outlet required before trial enrollment' USING errcode='42501';END IF;
  PERFORM bite_partner_stage_private.website_operational_write_scope(p_property,rid);
 ELSE RAISE EXCEPTION 'Owned property required' USING errcode='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('bite-stage-trial:'||auth.uid()::text||':'||p_request::text,0));
 SELECT * INTO prior FROM public.bite_property_audit WHERE actor_id=auth.uid() AND request_id=p_request AND action='website_trial_opt_in';
 IF FOUND AND prior.property_id IS DISTINCT FROM p_property THEN RAISE EXCEPTION 'Trial request already used for another property' USING errcode='23505';END IF;
 current_usage:=bite_partner_stage_private.website_trial_usage(p_property);
 -- Existing trial, including expired trial, can never be restarted or extended.
 -- A lost response is recovered from the existing canonical property trial.
 IF EXISTS(SELECT 1 FROM private.bite_property_trials WHERE property_id=p_property) THEN RETURN current_usage;END IF;
 IF prior.id IS NOT NULL OR current_usage->'staging_setup'->'trial_enrollment_available' IS DISTINCT FROM 'true'::jsonb
 THEN RAISE EXCEPTION 'Property not eligible for a new trial' USING errcode='42501';END IF;
 started:=statement_timestamp();
 INSERT INTO private.bite_property_trials(property_id,starts_at,ends_at,pos_bill_limit,room_limit)
 VALUES(p_property,started,started+interval '720 hours',300,15);
 INSERT INTO public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
 VALUES(p_property,auth.uid(),'website_trial_opt_in',p_property,p_request);
 RETURN bite_partner_stage_private.website_trial_usage(p_property);
END $fn$;
CREATE FUNCTION public.bite_website_start_trial_v1(p_property uuid,p_offer text,p_request uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 SELECT bite_partner_stage_private.website_start_trial(p_property,p_offer,p_request)
$fn$;
REVOKE ALL ON FUNCTION public.bite_website_start_trial_v1(uuid,text,uuid),bite_partner_stage_private.website_start_trial(uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_website_start_trial_v1(uuid,text,uuid),bite_partner_stage_private.website_start_trial(uuid,text,uuid) TO authenticated;

-- Preserve existing room edits, deactivation and existing-stay checkout. Only
-- new activation against an enrolled trial is metered. Paid terms retain their
-- canonical guard; no invented term or allowance is added.
CREATE FUNCTION private.bite_limit_stage_trial_rooms() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE tr private.bite_property_trials;
BEGIN
 IF NOT new.active THEN RETURN new;END IF;
 IF TG_OP='UPDATE' AND old.active AND old.property_id=new.property_id THEN RETURN new;END IF;
 PERFORM 1 FROM public.bite_properties WHERE id=new.property_id FOR UPDATE;
 SELECT * INTO tr FROM private.bite_property_trials WHERE property_id=new.property_id;
 IF NOT FOUND THEN RETURN new;END IF;
 IF EXISTS(SELECT 1 FROM private.bite_paid_subscription_terms WHERE property_id=new.property_id) THEN
  IF bite_partner_stage_private.website_issue_entitlement(new.property_id,true) IS DISTINCT FROM 'paid' THEN
   RAISE EXCEPTION 'Verified active paid entitlement required for additional rooms' USING errcode='42501';END IF;
  RETURN new;
 END IF;
 IF tr.starts_at>statement_timestamp() OR tr.ends_at<=statement_timestamp() THEN
  RAISE EXCEPTION 'Trial inactive; existing stays remain available, additional room activation is gated' USING errcode='42501';END IF;
 IF (SELECT count(*) FROM public.bite_rooms r WHERE r.property_id=new.property_id AND r.active)>=tr.room_limit THEN
  RAISE EXCEPTION 'Active trial room limit reached' USING errcode='42501';END IF;
 RETURN new;
END $fn$;
REVOKE ALL ON FUNCTION private.bite_limit_stage_trial_rooms() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER bite_limit_stage_trial_rooms BEFORE INSERT OR UPDATE OF active,property_id ON public.bite_rooms
 FOR EACH ROW EXECUTE FUNCTION private.bite_limit_stage_trial_rooms();

DO $post$
BEGIN
 IF (SELECT orders_digest FROM pg_temp.trial_before) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o)
 OR (SELECT financial_digest FROM pg_temp.trial_before) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(f)::text,'|' ORDER BY f.id),'')) FROM public.order_financials f)
 OR (SELECT users FROM pg_temp.trial_before)<>(SELECT count(*) FROM auth.users)
 OR EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_property_audit)
 OR EXISTS(SELECT 1 FROM private.bite_property_trials) OR EXISTS(SELECT 1 FROM private.bite_paid_subscription_terms)
 OR EXISTS(SELECT 1 FROM bite_partner_stage_private.website_secondary_identity) OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR has_schema_privilege('authenticated','private','USAGE')
 OR has_function_privilege('anon','public.bite_website_start_trial_v1(uuid,text,uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.bite_website_start_trial_v1(uuid,text,uuid)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.bite_website_start_trial_v1(uuid,text,uuid)','EXECUTE')
 OR (SELECT prosecdef FROM pg_proc WHERE oid='public.bite_website_start_trial_v1(uuid,text,uuid)'::regprocedure)
 OR has_table_privilege('authenticated','private.bite_property_trials','INSERT,UPDATE,DELETE')
 THEN RAISE EXCEPTION 'Trial enrollment or existing authorization preservation failed';END IF;
END $post$;
-- Only the new missing-session denial; no business record, new user or old PASS replay.
SET LOCAL ROLE authenticated;
DO $deny$
BEGIN
 BEGIN
  PERFORM public.bite_website_start_trial_v1(gen_random_uuid(),'approved_trial_v1',gen_random_uuid());
  RAISE EXCEPTION 'Unauthorized trial enrollment allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $deny$;
RESET ROLE;
NOTIFY pgrst,'reload schema';
COMMIT;
