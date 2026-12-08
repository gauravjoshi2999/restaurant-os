-- REVIEW CANDIDATE ONLY, after universal_property_directory_candidate.sql.
-- No production activation, no automatic consent/backfill, no financial changes.
-- Legacy already-published food outlets retain visibility until reviewed; newly public
-- transitions require actual owner consent. Existing hotel rates are NOT consent.
CREATE TABLE private.bite_hotel_publication_v1(
 property_id uuid PRIMARY KEY REFERENCES public.bite_properties(id),
 state text NOT NULL CHECK(state IN ('pending_review','approved_unpublished','published','paused','changes_requested')),
 revision integer NOT NULL CHECK(revision>0),
 consent_by uuid, consent_at timestamptz, reviewed_by uuid, reviewed_at timestamptz,
 review_note text, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.bite_restaurant_public_consent_v1(
 restaurant_id uuid PRIMARY KEY REFERENCES public.restaurants(id) ON DELETE CASCADE,
 property_id uuid NOT NULL REFERENCES public.bite_properties(id),
 owner_id uuid NOT NULL, consent boolean NOT NULL,
 revision integer NOT NULL CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.bite_public_presence_events_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), property_id uuid NOT NULL,
 restaurant_id uuid, channel text NOT NULL CHECK(channel IN ('hotel','restaurant')),
 actor_id uuid NOT NULL, action text NOT NULL, revision integer NOT NULL,
 previous_state text NOT NULL, next_state text NOT NULL, note text,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.bite_hotel_publication_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.bite_restaurant_public_consent_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.bite_public_presence_events_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.bite_hotel_publication_v1,private.bite_restaurant_public_consent_v1,private.bite_public_presence_events_v1 FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.bite_hotel_listing_ready_v1(p_property uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT EXISTS(SELECT 1 FROM public.bite_properties p
  WHERE p.id=p_property AND p.business_type IN ('hotel','hybrid')
   AND p.capabilities @> ARRAY['hotel_rooms','reservations','guest_register']::text[]
   AND length(btrim(coalesce(p.name,'')))>=2 AND length(btrim(coalesce(p.address,'')))>=3
   AND EXISTS(SELECT 1 FROM private.bite_public_room_types rt JOIN public.bite_rooms r
     ON r.property_id=rt.property_id AND r.room_type=rt.room_type
     WHERE rt.property_id=p.id AND rt.nightly_rate>0 AND r.active AND r.housekeeping<>'blocked'))
$f$;
CREATE FUNCTION private.bite_hotel_public_listing_enabled_v1(p_property uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT private.bite_hotel_listing_ready_v1(p_property) AND EXISTS(
  SELECT 1 FROM private.bite_hotel_publication_v1 h
  JOIN public.bite_property_members m ON m.property_id=h.property_id AND m.user_id=h.consent_by AND m.active AND m.role='owner'
  WHERE h.property_id=p_property AND h.state='published' AND h.consent_at IS NOT NULL AND h.reviewed_by IS NOT NULL AND h.reviewed_at IS NOT NULL)
$f$;
CREATE FUNCTION private.bite_food_consent_valid_v1(p_restaurant uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT EXISTS(SELECT 1 FROM private.bite_restaurant_public_consent_v1 c
  JOIN public.bite_property_outlets o ON o.property_id=c.property_id AND o.restaurant_id=c.restaurant_id
  JOIN public.bite_properties p ON p.id=c.property_id AND p.business_type IN ('restaurant','hybrid')
  JOIN public.bite_property_members m ON m.property_id=c.property_id AND m.user_id=c.owner_id AND m.role='owner' AND m.active
  JOIN public.restaurant_members rm ON rm.restaurant_id=c.restaurant_id AND rm.user_id=c.owner_id AND rm.role='owner'
  WHERE c.restaurant_id=p_restaurant AND c.consent)
$f$;
CREATE FUNCTION private.bite_food_owner_pause_allowed_v1(p_restaurant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $f$
 SELECT auth.uid() IS NOT NULL AND NOT coalesce(public.is_platform_admin(),false) AND EXISTS(
  SELECT 1 FROM private.bite_restaurant_public_consent_v1 c
  JOIN public.bite_property_outlets o ON o.property_id=c.property_id AND o.restaurant_id=c.restaurant_id
  JOIN public.bite_property_members m ON m.property_id=c.property_id AND m.user_id=auth.uid() AND m.role='owner' AND m.active
  JOIN public.restaurant_members rm ON rm.restaurant_id=c.restaurant_id AND rm.user_id=auth.uid() AND rm.role='owner'
  WHERE c.restaurant_id=p_restaurant AND c.owner_id=auth.uid() AND NOT c.consent)
$f$;
REVOKE ALL ON FUNCTION private.bite_hotel_listing_ready_v1(uuid),private.bite_hotel_public_listing_enabled_v1(uuid),private.bite_food_consent_valid_v1(uuid),private.bite_food_owner_pause_allowed_v1(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_food_owner_pause_allowed_v1(uuid) TO authenticated;
-- Preserve the existing approval guard, allowing only a narrowly authorized owner
-- unpublish (not approval, review or publication) after consent has been revoked.
DO $patch$
DECLARE original text; anchor text:=$a$  if not public.is_platform_admin() then
    if new.onboarding_status$a$; replacement text:=$b$  if not public.is_platform_admin() then
    if old.is_published IS TRUE AND new.is_published IS FALSE
       AND new.onboarding_status IS NOT DISTINCT FROM old.onboarding_status
       AND new.onboarding_reviewed_at IS NOT DISTINCT FROM old.onboarding_reviewed_at
       AND new.onboarding_reviewed_by IS NOT DISTINCT FROM old.onboarding_reviewed_by
       AND new.onboarding_rejection_reason IS NOT DISTINCT FROM old.onboarding_rejection_reason
       AND new.status IS NOT DISTINCT FROM old.status
       AND private.bite_food_owner_pause_allowed_v1(old.id) THEN
      RETURN NEW;
    END IF;
    if new.onboarding_status$b$;
BEGIN
 SELECT pg_get_functiondef('public.guard_restaurant_approval_fields()'::regprocedure) INTO original;
 IF (length(original)-length(replace(original,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Restaurant approval guard compatibility changed'; END IF;
 EXECUTE replace(original,anchor,replacement);
END $patch$;
-- The legacy publication trigger is independent of the approval-fields trigger.
-- Preserve its Active/menu requirements and Admin-only publication; permit only
-- an authorized true-to-false transition after the canonical consent withdrawal.
DO $publication_patch$
DECLARE original text;
 anchor text:=$a$     and not public.is_platform_admin() then
    raise exception 'Only the Platform Super Admin can publish or unpublish a restaurant.';$a$;
 replacement text:=$b$     and not public.is_platform_admin()
     and not (old.is_published IS TRUE AND new.is_published IS FALSE
       AND new.onboarding_status IS NOT DISTINCT FROM old.onboarding_status
       AND new.onboarding_reviewed_at IS NOT DISTINCT FROM old.onboarding_reviewed_at
       AND new.onboarding_reviewed_by IS NOT DISTINCT FROM old.onboarding_reviewed_by
       AND new.onboarding_rejection_reason IS NOT DISTINCT FROM old.onboarding_rejection_reason
       AND new.status IS NOT DISTINCT FROM old.status
       AND private.bite_food_owner_pause_allowed_v1(old.id)) then
    raise exception 'Only the Platform Super Admin can publish or unpublish a restaurant.';$b$;
BEGIN
 SELECT pg_get_functiondef('public.guard_restaurant_publication()'::regprocedure) INTO original;
 IF (length(original)-length(replace(original,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Restaurant publication guard compatibility changed'; END IF;
 EXECUTE replace(original,anchor,replacement);
END $publication_patch$;
CREATE FUNCTION private.bite_guard_new_food_publication_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 IF NEW.is_published IS TRUE AND NEW.status='Active' AND NEW.onboarding_status='approved' THEN
  IF TG_OP='UPDATE' THEN
   IF OLD.is_published IS TRUE AND OLD.status='Active' AND OLD.onboarding_status='approved' THEN RETURN NEW; END IF;
  END IF;
  IF NOT private.bite_food_consent_valid_v1(NEW.id) THEN
   RAISE EXCEPTION 'Verified outlet owner consent is required before publication' USING errcode='42501';
  END IF;
 END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION private.bite_guard_new_food_publication_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER bite_guard_new_food_publication_v1 BEFORE INSERT OR UPDATE OF is_published,status,onboarding_status ON public.restaurants
 FOR EACH ROW EXECUTE FUNCTION private.bite_guard_new_food_publication_v1();
-- Both public discovery and the direct request endpoint must apply the same gate.
-- Patch exact existing bodies, retaining original quote/availability and replay logic.
DO $patch$
DECLARE original text; anchor text; replacement text;
BEGIN
 SELECT pg_get_functiondef('private.bite_public_stay_availability(date,date,integer,integer)'::regprocedure) INTO original;
 anchor:=$a$   where p.capabilities @> array['hotel_rooms','reservations','guest_register']::text[]$a$;
 replacement:=anchor||E'\n   and private.bite_hotel_public_listing_enabled_v1(p.id)';
 IF (length(original)-length(replace(original,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Public hotel search compatibility changed'; END IF;
 EXECUTE replace(original,anchor,replacement);
 SELECT pg_get_functiondef('private.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric)'::regprocedure) INTO original;
 anchor:=$a$ if not found or not (p.capabilities @> array['hotel_rooms','reservations','guest_register']::text[])$a$;
 replacement:=anchor||E'\n    or not private.bite_hotel_public_listing_enabled_v1(p.id)';
 IF (length(original)-length(replace(original,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Public hotel request compatibility changed'; END IF;
 EXECUTE replace(original,anchor,replacement);
END $patch$;
CREATE FUNCTION private.bite_property_public_presence_v1(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
DECLARE p public.bite_properties; h private.bite_hotel_publication_v1; is_admin boolean; owner boolean;
BEGIN
 is_admin:=coalesce(public.is_platform_admin(),false);
 owner:=coalesce(private.bite_property_role(p_property)='owner',false);
 IF auth.uid() IS NULL OR NOT (is_admin OR owner) THEN RAISE EXCEPTION 'Property listing access denied' USING errcode='42501'; END IF;
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=p_property;
 SELECT * INTO h FROM private.bite_hotel_publication_v1 WHERE property_id=p_property;
 RETURN jsonb_build_object('version',1,'property_id',p.id,'name',p.name,'business_type',p.business_type,
  'admin',is_admin,'hotel',jsonb_build_object('applicable',p.business_type IN ('hotel','hybrid'),
   'state',coalesce(h.state,'draft'),'revision',coalesce(h.revision,0),'ready',private.bite_hotel_listing_ready_v1(p.id),
   'published_eligible',private.bite_hotel_public_listing_enabled_v1(p.id),'note',h.review_note,
   'configured_room_types',(SELECT count(*) FROM private.bite_public_room_types WHERE property_id=p.id)),
  'restaurants',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'approval',r.onboarding_status,
   'published',public.is_restaurant_public(r.id),'consent',private.bite_food_consent_valid_v1(r.id),
   'revision',coalesce(c.revision,0),'reason',r.onboarding_rejection_reason,
   'can_manage',owner AND EXISTS(SELECT 1 FROM public.restaurant_members m WHERE m.restaurant_id=r.id AND m.user_id=auth.uid() AND m.role='owner'))
   ORDER BY r.name,r.id)
   FROM public.bite_property_outlets o JOIN public.restaurants r ON r.id=o.restaurant_id
   LEFT JOIN private.bite_restaurant_public_consent_v1 c ON c.restaurant_id=r.id
   WHERE o.property_id=p.id),'[]'::jsonb),'checked_at',now());
END $f$;
CREATE FUNCTION private.bite_property_listing_command_v1(p_property uuid,p_channel text,p_outlet uuid,p_action text,p_expected integer,p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE actor uuid:=auth.uid(); p public.bite_properties; h private.bite_hotel_publication_v1;
 c private.bite_restaurant_public_consent_v1; r public.restaurants; is_admin boolean; owner boolean;
 rev integer; before_state text; next_state text; note text:=btrim(coalesce(p_note,''));
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Listing access denied' USING errcode='42501'; END IF;
 is_admin:=coalesce(public.is_platform_admin(),false);
 owner:=coalesce(private.bite_property_role(p_property)='owner',false);
 IF NOT (is_admin OR owner) THEN RAISE EXCEPTION 'Listing access denied' USING errcode='42501'; END IF;
 IF p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647 OR length(note)>1000 OR p_action IS NULL THEN RAISE EXCEPTION 'Invalid listing request' USING errcode='22023'; END IF;
 -- Same lock as public hotel request and canonical reservation commands.
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=p_property FOR UPDATE;
 -- Recheck entry role after waiting on the property lock. Hold the
 -- authoritative grant until commit; do not elevate or fall back after role changes.
 IF is_admin THEN
  PERFORM 1 FROM public.platform_admins WHERE user_id=actor FOR SHARE;
  IF NOT FOUND OR NOT coalesce(public.is_platform_admin(),false) THEN RAISE EXCEPTION 'Listing access denied' USING errcode='42501'; END IF;
 ELSIF coalesce(public.is_platform_admin(),false) THEN
  RAISE EXCEPTION 'Listing access denied' USING errcode='42501';
 END IF;
 owner:=coalesce(private.bite_property_role(p_property)='owner',false);
 IF NOT (is_admin OR owner) THEN RAISE EXCEPTION 'Listing access denied' USING errcode='42501'; END IF;
 IF p_channel='hotel' THEN
  IF p_outlet IS NOT NULL OR p.business_type NOT IN ('hotel','hybrid') THEN RAISE EXCEPTION 'Hotel channel unavailable' USING errcode='22023'; END IF;
  SELECT * INTO h FROM private.bite_hotel_publication_v1 WHERE property_id=p.id;
  rev:=coalesce(h.revision,0);before_state:=coalesce(h.state,'draft');
  IF p_expected<>rev THEN RAISE EXCEPTION 'Listing changed. Refresh first.' USING errcode='40001'; END IF;
  IF p_action='submit' AND owner AND before_state<>'published' THEN
   IF NOT private.bite_hotel_listing_ready_v1(p.id) THEN RAISE EXCEPTION 'Complete hotel profile and at least one active public room type' USING errcode='22023'; END IF;
   next_state:='pending_review';h.consent_by:=actor;h.consent_at:=now();h.reviewed_by:=NULL;h.reviewed_at:=NULL;h.review_note:=NULL;
  ELSIF p_action='approve' AND is_admin AND before_state='pending_review' THEN
   IF NOT private.bite_hotel_listing_ready_v1(p.id) OR NOT EXISTS(SELECT 1 FROM public.bite_property_members m WHERE m.property_id=p.id AND m.user_id=h.consent_by AND m.role='owner' AND m.active) THEN RAISE EXCEPTION 'Current owner consent and hotel readiness required' USING errcode='22023'; END IF;
   next_state:='approved_unpublished';h.reviewed_by:=actor;h.reviewed_at:=now();h.review_note:=NULL;
  ELSIF p_action='publish' AND owner AND before_state='approved_unpublished' THEN
   IF h.consent_by IS DISTINCT FROM actor OR h.reviewed_by IS NULL OR NOT private.bite_hotel_listing_ready_v1(p.id) THEN RAISE EXCEPTION 'Current consent, approval and readiness required' USING errcode='22023'; END IF;
   next_state:='published';
  ELSIF p_action='pause' AND owner AND before_state IN ('published','approved_unpublished','pending_review') THEN
   next_state:='paused';h.consent_by:=NULL;h.consent_at:=NULL;h.reviewed_by:=NULL;h.reviewed_at:=NULL;h.review_note:=NULL;
  ELSIF p_action='request_changes' AND is_admin AND before_state IN ('pending_review','approved_unpublished','published') AND length(note)>=5 THEN
   next_state:='changes_requested';h.reviewed_by:=actor;h.reviewed_at:=now();h.review_note:=note;h.consent_by:=NULL;h.consent_at:=NULL;
  ELSE RAISE EXCEPTION 'Listing action not allowed for this role or state' USING errcode='42501';
  END IF;
  INSERT INTO private.bite_hotel_publication_v1(property_id,state,revision,consent_by,consent_at,reviewed_by,reviewed_at,review_note,updated_at)
   VALUES(p.id,next_state,rev+1,h.consent_by,h.consent_at,h.reviewed_by,h.reviewed_at,h.review_note,now())
   ON CONFLICT(property_id) DO UPDATE SET state=excluded.state,revision=excluded.revision,consent_by=excluded.consent_by,
    consent_at=excluded.consent_at,reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at,review_note=excluded.review_note,updated_at=excluded.updated_at;
 ELSIF p_channel='restaurant' THEN
  IF NOT owner OR p.business_type NOT IN ('restaurant','hybrid') OR p_outlet IS NULL OR p_action NOT IN ('consent','pause') THEN RAISE EXCEPTION 'Outlet owner action required' USING errcode='42501'; END IF;
  SELECT * INTO r FROM public.restaurants WHERE id=p_outlet FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.bite_property_outlets o JOIN public.restaurant_members rm ON rm.restaurant_id=o.restaurant_id
   WHERE o.property_id=p.id AND o.restaurant_id=p_outlet AND rm.user_id=actor AND rm.role='owner') THEN RAISE EXCEPTION 'Verified outlet owner required' USING errcode='42501'; END IF;
  SELECT * INTO c FROM private.bite_restaurant_public_consent_v1 WHERE restaurant_id=p_outlet;
  rev:=coalesce(c.revision,0);
  IF p_expected<>rev THEN RAISE EXCEPTION 'Listing changed. Refresh first.' USING errcode='40001'; END IF;
  before_state:=CASE WHEN c.consent IS TRUE THEN 'consented' WHEN c.consent IS FALSE THEN 'withdrawn' ELSE 'not_recorded' END;
  next_state:=CASE WHEN p_action='consent' THEN 'consented' ELSE 'withdrawn' END;
  INSERT INTO private.bite_restaurant_public_consent_v1(restaurant_id,property_id,owner_id,consent,revision,updated_at)
   VALUES(p_outlet,p.id,actor,p_action='consent',rev+1,now())
   ON CONFLICT(restaurant_id) DO UPDATE SET property_id=excluded.property_id,owner_id=excluded.owner_id,consent=excluded.consent,revision=excluded.revision,updated_at=excluded.updated_at;
  IF p_action='pause' AND r.is_published THEN UPDATE public.restaurants SET is_published=false,updated_at=now() WHERE id=p_outlet; END IF;
 ELSE RAISE EXCEPTION 'Invalid channel' USING errcode='22023';
 END IF;
 INSERT INTO private.bite_public_presence_events_v1(property_id,restaurant_id,channel,actor_id,action,revision,previous_state,next_state,note)
 VALUES(p.id,p_outlet,p_channel,actor,p_action,rev+1,before_state,next_state,nullif(note,''));
 RETURN jsonb_build_object('state',next_state,'revision',rev+1,'property_id',p.id,'channel',p_channel);
END $f$;
REVOKE ALL ON FUNCTION private.bite_property_public_presence_v1(uuid),private.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bite_property_public_presence_v1(uuid),private.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text) TO authenticated;
CREATE FUNCTION public.bite_property_public_presence_v1(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_property_public_presence_v1(p_property) $f$;
CREATE FUNCTION public.bite_property_listing_command_v1(p_property uuid,p_channel text,p_outlet uuid,p_action text,p_expected integer,p_note text)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path='' AS $f$ SELECT private.bite_property_listing_command_v1(p_property,p_channel,p_outlet,p_action,p_expected,p_note) $f$;
REVOKE ALL ON FUNCTION public.bite_property_public_presence_v1(uuid),public.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_property_public_presence_v1(uuid),public.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text) TO authenticated;
