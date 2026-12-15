-- REVIEW ONLY: separate phase A transaction candidate; NO production authorization.
-- DO NOT execute against production. Deliberately terminates in ROLLBACK.
-- Source lock 2d0455f99349a527ac1d2b111e0c7cdcb7c4414e remains unchanged.
-- Exact source 17 blob 5e232facd06c52b39bc0ae9d3296947963a39563 ranges 1-64 and 139-229.
-- Derived stop-fence alternative, based on original candidate blob 11c073f31fe3293e6de7d9c400d25922b0bb4e39
-- and rollback-only phase A envelope 300ef0cba8f828a4f54a7932cdc79641efe69b38.
-- Never retrofit onto a live preparation scope or run alongside the original.
-- The existing source lock and original review artifacts remain untouched.
-- Release still requires exact concurrency/withdrawal/activation checks,
-- review of the derived phase A and a private recovery decision are required.
-- No other locked source, source 17 food/route patches, scope binding,
-- actor impersonation, consent, historical backfill or provider operations.
-- The eventual approved production envelope MUST independently settle:
-- source dependency order, private recovery, lock/timeout impact, exact migration
-- history registration, effective ACL/advisor delta and operator authorization.
-- This file has no live credential or approval switch. Do not change ROLLBACK
-- to COMMIT as a workaround. No human wait while locks are held.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
SET LOCAL idle_in_transaction_session_timeout = '15s';
SET LOCAL search_path = pg_catalog, pg_temp;

DO $preflight$
BEGIN
 IF pg_catalog.to_regprocedure('private.bite_public_stay_availability(date,date,integer,integer)') IS NULL
 OR pg_catalog.to_regprocedure('private.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric)') IS NULL
 OR pg_catalog.to_regprocedure('public.guard_restaurant_approval_fields()') IS NULL
 OR pg_catalog.to_regprocedure('public.guard_restaurant_publication()') IS NULL THEN
   RAISE EXCEPTION 'Required legacy route or food guard missing';
 END IF;
 IF pg_catalog.to_regclass('private.bite_hotel_publication_v1') IS NOT NULL
 OR pg_catalog.to_regclass('private.bite_restaurant_public_consent_v1') IS NOT NULL
 OR pg_catalog.to_regclass('private.bite_public_presence_events_v1') IS NOT NULL
 OR pg_catalog.to_regclass('private.bite_hotel_cutover_scope_v1') IS NOT NULL THEN
   RAISE EXCEPTION 'Existing consent or preparation state; never replay phase A';
 END IF;
 IF pg_catalog.to_regprocedure('public.bite_property_public_presence_v1(uuid)') IS NOT NULL
 OR pg_catalog.to_regprocedure('public.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text)') IS NOT NULL
 OR pg_catalog.to_regprocedure('private.bite_guard_new_food_publication_v1()') IS NOT NULL THEN
   RAISE EXCEPTION 'Existing activation state; never replay phase A';
 END IF;
END $preflight$;

-- Metadata only: protect pre-existing application routines and user triggers.
-- No guest, payment, booking, provider or account rows are read by these snapshots.
CREATE TEMP TABLE bite_phase_a_prior_functions ON COMMIT DROP AS
 SELECT p.oid, pg_catalog.pg_get_functiondef(p.oid) AS definition,
        p.proacl::text AS acl, p.proowner, p.prosecdef, p.proconfig
 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private') AND p.prokind IN ('f','p');
CREATE TEMP TABLE bite_phase_a_prior_triggers ON COMMIT DROP AS
 SELECT t.oid, pg_catalog.pg_get_triggerdef(t.oid) AS definition, t.tgenabled
 FROM pg_catalog.pg_trigger t
 JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
 JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','private') AND NOT t.tgisinternal;

-- BEGIN exact source 17 private-only lines 1-64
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
-- END exact source 17 lines 1-64
-- BEGIN exact source 17 private-only lines 139-229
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
-- END exact source 17 lines 139-229
-- BEGIN derived preparation candidate with one-way stop
-- Scope-specific ACL changes only. The locked source 17 text is unchanged.
-- Never rely on schema USAGE alone for the two public invoker wrappers.
-- REVIEW CANDIDATE ONLY; NOT a production migration or deployment authorization.
-- Run only within a separately approved atomic phase, after source 17's exact
-- private-only ranges 1-64 and 139-229, from immutable lock 2d0455f99349a527ac1d2b111e0c7cdcb7c4414e.
-- Do not expose source 17's normal public command, alter either customer route,
-- enable food publication guards, invoke a provider, or fabricate consent.
-- No scope row is inserted here. The separately approved private transaction
-- must bind the actual property and distinct eligible Owner/Admin UUIDs from
-- independently verified evidence. No identities in Git or browser storage.
-- Activation must lock the scope row THEN property/role/publication rows,
-- validate the separate continuity predicate, and remove these temporary
-- entrypoints and scope atomically with the final publication routes.

CREATE TABLE private.bite_hotel_cutover_scope_v1 (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 property_id uuid NOT NULL REFERENCES public.bite_properties(id),
 owner_id uuid NOT NULL,
 admin_id uuid NOT NULL,
 advancement_stopped boolean NOT NULL DEFAULT false,
 CHECK (owner_id <> admin_id)
);
ALTER TABLE private.bite_hotel_cutover_scope_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.bite_hotel_cutover_scope_v1 FROM PUBLIC, anon, authenticated, service_role;

-- Install the stop mechanism BEFORE exposing any preparation command.
-- Only a separately approved private operator transaction can set the flag.
-- Once bound, identity cannot be reassigned; a stop cannot be reset. No
-- deletion or truncation can silently remove a bound scope or its stop.
CREATE FUNCTION private.bite_hotel_cutover_scope_stop_guard_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
BEGIN
 IF TG_OP <> 'UPDATE' THEN
  RAISE EXCEPTION 'Preparation scope cannot be removed or truncated' USING errcode='55000';
 END IF;
 IF NEW.singleton IS DISTINCT FROM OLD.singleton
    OR NEW.property_id IS DISTINCT FROM OLD.property_id
    OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
    OR NEW.admin_id IS DISTINCT FROM OLD.admin_id
    OR (OLD.advancement_stopped AND NEW.advancement_stopped IS DISTINCT FROM true) THEN
  RAISE EXCEPTION 'Preparation scope or stop cannot be reset' USING errcode='55000';
 END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION private.bite_hotel_cutover_scope_stop_guard_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER bite_cutover_scope_no_rebind
 BEFORE UPDATE OR DELETE ON private.bite_hotel_cutover_scope_v1
 FOR EACH ROW EXECUTE FUNCTION private.bite_hotel_cutover_scope_stop_guard_v1();
CREATE TRIGGER bite_cutover_scope_no_truncate
 BEFORE TRUNCATE ON private.bite_hotel_cutover_scope_v1
 FOR EACH STATEMENT EXECUTE FUNCTION private.bite_hotel_cutover_scope_stop_guard_v1();

-- A narrow read, deliberately not the ordinary public presence model.
CREATE FUNCTION private.bite_hotel_cutover_preparation_read_v1(p_property uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
DECLARE actor uuid:=auth.uid(); scope private.bite_hotel_cutover_scope_v1;
 p public.bite_properties; h private.bite_hotel_publication_v1; actor_role text;
BEGIN
 -- NULL is an explicit read-only discovery request by the single bound Admin.
 -- Owners still need their current exact property. No directory or user IDs returned.
 SELECT * INTO scope FROM private.bite_hotel_cutover_scope_v1
 WHERE (p_property IS NOT NULL AND property_id=p_property)
    OR (p_property IS NULL AND actor=admin_id);
 IF NOT FOUND OR actor IS NULL THEN
  RAISE EXCEPTION 'Preparation access denied' USING errcode='42501';
 END IF;
 IF actor=scope.owner_id AND NOT coalesce(public.is_platform_admin(),false)
    AND EXISTS(SELECT 1 FROM public.bite_property_members m WHERE m.property_id=scope.property_id AND m.user_id=actor AND m.role='owner' AND m.active) THEN
  actor_role:='owner';
 ELSIF actor=scope.admin_id AND coalesce(public.is_platform_admin(),false)
    AND NOT EXISTS(SELECT 1 FROM public.bite_property_members m WHERE m.property_id=scope.property_id AND m.user_id=actor AND m.role='owner' AND m.active) THEN
  actor_role:='admin';
 ELSE
  RAISE EXCEPTION 'Preparation access denied' USING errcode='42501';
 END IF;
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=scope.property_id;
 IF p.business_type NOT IN ('hotel','hybrid') THEN
  RAISE EXCEPTION 'Hotel preparation unavailable' USING errcode='42501';
 END IF;
 SELECT * INTO h FROM private.bite_hotel_publication_v1 WHERE property_id=scope.property_id;
 RETURN jsonb_build_object('version',1,'mode','preparation_only','property_id',p.id,
  'name',p.name,'actor_role',actor_role,'revision',coalesce(h.revision,0),
  'state',CASE coalesce(h.state,'draft')
    WHEN 'draft' THEN 'not_started'
    WHEN 'pending_review' THEN 'consent_recorded'
    WHEN 'approved_unpublished' THEN 'admin_reviewed'
    WHEN 'published' THEN 'confirmed_for_cutover'
    ELSE 'preparation_aborted' END,
  'ready',private.bite_hotel_listing_ready_v1(p.id),
  'advancement_stopped',scope.advancement_stopped,
  'public_route_changed',false,
  'public_visibility_verified',false,
  'legacy_withdrawal_requires_separate_action',true);
END $f$;
REVOKE ALL ON FUNCTION private.bite_hotel_cutover_preparation_read_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.bite_hotel_cutover_preparation_command_v1(
 p_property uuid,p_action text,p_expected integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE actor uuid:=auth.uid(); scope private.bite_hotel_cutover_scope_v1;
 h private.bite_hotel_publication_v1; p public.bite_properties;
 is_owner boolean; is_admin boolean; canonical_action text;
 current_revision integer; current_state text; result jsonb;
BEGIN
 IF actor IS NULL OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 3
    OR p_action IS NULL OR p_action NOT IN ('submit','approve','confirm','withdraw','abort') THEN
  RAISE EXCEPTION 'Invalid preparation request' USING errcode='42501';
 END IF;
 -- Scope and property locks stabilize the transition and align with activation.
 SELECT * INTO scope FROM private.bite_hotel_cutover_scope_v1
 WHERE property_id=p_property AND actor IN (owner_id,admin_id) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Preparation access denied' USING errcode='42501'; END IF;
 -- The stop operator updates this same scope row. The existing FOR UPDATE
 -- serializes with that update; a stale transaction must fail rather than
 -- advance. Legitimate withdrawal/abort retains all original authorization
 -- and revision checks, including when the stop flag is true.
 IF scope.advancement_stopped AND p_action IN ('submit','approve','confirm') THEN
  RAISE EXCEPTION 'Cutover preparation stopped; refresh status' USING errcode='55000';
 END IF;
 SELECT * INTO STRICT p FROM public.bite_properties WHERE id=p_property FOR UPDATE;
 IF p.business_type NOT IN ('hotel','hybrid') THEN
  RAISE EXCEPTION 'Hotel preparation unavailable' USING errcode='42501';
 END IF;
 -- Serialize BOTH presence and absence of grants during this rare preparation
 -- command. Row locks alone cannot protect a missing grant. Never wait for
 -- a conflicting role writer: NOWAIT aborts the transaction (55P03); refresh.
 -- Review contention/lock order independently before production use.
 LOCK TABLE public.bite_property_members, public.platform_admins IN SHARE MODE NOWAIT;
 -- Lock actual authorization rows; the existing canonical command rechecks role.
 PERFORM 1 FROM public.bite_property_members m WHERE m.property_id=p.id
   AND m.user_id=scope.owner_id AND m.role='owner' AND m.active FOR SHARE;
 is_owner:=FOUND;
 PERFORM 1 FROM public.platform_admins a WHERE a.user_id=scope.admin_id FOR SHARE;
 is_admin:=FOUND;
 IF actor=scope.owner_id THEN
  IF NOT is_owner OR coalesce(public.is_platform_admin(),false) THEN
   RAISE EXCEPTION 'Preparation Owner access denied' USING errcode='42501';
  END IF;
 ELSIF actor=scope.admin_id THEN
  IF NOT is_admin OR NOT coalesce(public.is_platform_admin(),false)
     OR EXISTS(SELECT 1 FROM public.bite_property_members m WHERE m.property_id=p.id AND m.user_id=actor AND m.role='owner' AND m.active) THEN
   RAISE EXCEPTION 'Preparation Admin access denied' USING errcode='42501';
  END IF;
 ELSE
  RAISE EXCEPTION 'Preparation access denied' USING errcode='42501';
 END IF;
 -- Withdrawal/abort remain available to the still-authorized actor even if
 -- the other party has lost access. Advancing requires BOTH distinct roles.
 IF p_action IN ('submit','approve','confirm') AND (
   NOT is_owner OR NOT is_admin
   OR EXISTS(SELECT 1 FROM public.platform_admins a WHERE a.user_id=scope.owner_id)
   OR EXISTS(SELECT 1 FROM public.bite_property_members m WHERE m.property_id=p.id
       AND m.user_id=scope.admin_id AND m.role='owner' AND m.active)
 ) THEN RAISE EXCEPTION 'Distinct current Owner and Admin required' USING errcode='42501'; END IF;
 SELECT * INTO h FROM private.bite_hotel_publication_v1 WHERE property_id=p.id FOR UPDATE;
 current_revision:=coalesce(h.revision,0);current_state:=coalesce(h.state,'draft');
 IF current_revision<>p_expected THEN
  RAISE EXCEPTION 'Preparation changed. Refresh; do not retry blindly.' USING errcode='40001';
 END IF;
 -- Only the original 0->1->2->3 sequence is allowed by the current continuity gate.
 -- Withdrawal/abort invalidates cutover; a fresh reviewed plan is then necessary.
 IF p_action='submit' AND actor=scope.owner_id AND current_revision=0 AND current_state='draft'
    AND is_admin THEN
  canonical_action:='submit';
 ELSIF p_action='approve' AND actor=scope.admin_id AND current_revision=1
    AND current_state='pending_review' AND h.consent_by=scope.owner_id AND is_owner
    AND NOT EXISTS(SELECT 1 FROM public.platform_admins a WHERE a.user_id=scope.owner_id) THEN
  canonical_action:='approve';
 ELSIF p_action='confirm' AND actor=scope.owner_id AND current_revision=2
    AND current_state='approved_unpublished' AND h.consent_by=actor
    AND h.reviewed_by=scope.admin_id AND is_admin
    AND NOT EXISTS(SELECT 1 FROM public.bite_property_members m WHERE m.property_id=p.id AND m.user_id=scope.admin_id AND m.role='owner' AND m.active) THEN
  canonical_action:='publish';
 ELSIF p_action='withdraw' AND actor=scope.owner_id AND current_revision BETWEEN 1 AND 3
    AND current_state IN ('pending_review','approved_unpublished','published') THEN
  canonical_action:='pause';
 ELSIF p_action='abort' AND actor=scope.admin_id AND current_revision BETWEEN 1 AND 3
    AND current_state IN ('pending_review','approved_unpublished','published') THEN
  canonical_action:='request_changes';
 ELSE
  RAISE EXCEPTION 'Preparation action unavailable; review current state' USING errcode='42501';
 END IF;
 -- Reuse the canonical hotel consent state/events, not a second consent ledger.
 -- Restaurant actions and arbitrary notes are impossible through this interface.
 result:=private.bite_property_listing_command_v1(p.id,'hotel',NULL,canonical_action,
  current_revision,CASE WHEN canonical_action='request_changes' THEN 'Cutover preparation aborted by authorized Admin' ELSE '' END);
 IF result->>'channel' IS DISTINCT FROM 'hotel'
    OR result->>'property_id' IS DISTINCT FROM p.id::text
    OR (result->>'revision')::integer IS DISTINCT FROM current_revision+1 THEN
  RAISE EXCEPTION 'Unexpected preparation write result';
 END IF;
 RETURN jsonb_build_object('version',1,'mode','preparation_only','property_id',p.id,
  'revision',current_revision+1,'state',CASE result->>'state'
    WHEN 'pending_review' THEN 'consent_recorded'
    WHEN 'approved_unpublished' THEN 'admin_reviewed'
    WHEN 'published' THEN 'confirmed_for_cutover'
    ELSE 'preparation_aborted' END,
  'public_route_changed',false,'public_visibility_verified',false);
END $f$;
REVOKE ALL ON FUNCTION private.bite_hotel_cutover_preparation_command_v1(uuid,text,integer) FROM PUBLIC,anon,authenticated,service_role;

-- The only callable definer functions are narrowly scoped preparation functions.
-- Keep ordinary private command/read privileges revoked until actual activation.
GRANT EXECUTE ON FUNCTION private.bite_hotel_cutover_preparation_read_v1(uuid),
 private.bite_hotel_cutover_preparation_command_v1(uuid,text,integer) TO authenticated;
CREATE FUNCTION public.bite_hotel_cutover_preparation_read_v1(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$
 SELECT private.bite_hotel_cutover_preparation_read_v1(p_property) $f$;
CREATE FUNCTION public.bite_hotel_cutover_preparation_command_v1(p_property uuid,p_action text,p_expected integer)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path='' AS $f$
 SELECT private.bite_hotel_cutover_preparation_command_v1(p_property,p_action,p_expected) $f$;
REVOKE ALL ON FUNCTION public.bite_hotel_cutover_preparation_read_v1(uuid),
 public.bite_hotel_cutover_preparation_command_v1(uuid,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_hotel_cutover_preparation_read_v1(uuid),
 public.bite_hotel_cutover_preparation_command_v1(uuid,text,integer) TO authenticated;

-- No customer route or food publication change. No automatic scope binding.
-- Activation must validate genuine private event evidence, drop these four
-- functions and scope atomically, and activate the exact remaining routes.

-- END derived preparation candidate with one-way stop

DO $postconditions$
DECLARE rel regclass; fn regprocedure;
BEGIN
 IF EXISTS (
  SELECT 1 FROM pg_temp.bite_phase_a_prior_functions old
  LEFT JOIN pg_catalog.pg_proc p ON p.oid=old.oid
  WHERE p.oid IS NULL
    OR pg_catalog.pg_get_functiondef(p.oid) IS DISTINCT FROM old.definition
    OR p.proacl::text IS DISTINCT FROM old.acl
    OR p.proowner IS DISTINCT FROM old.proowner
    OR p.prosecdef IS DISTINCT FROM old.prosecdef
    OR p.proconfig IS DISTINCT FROM old.proconfig
 ) THEN RAISE EXCEPTION 'Existing routine or ACL changed'; END IF;
 IF EXISTS (
  SELECT 1 FROM pg_temp.bite_phase_a_prior_triggers old
  LEFT JOIN pg_catalog.pg_trigger t ON t.oid=old.oid
  WHERE t.oid IS NULL
    OR pg_catalog.pg_get_triggerdef(t.oid) IS DISTINCT FROM old.definition
    OR t.tgenabled IS DISTINCT FROM old.tgenabled
 ) THEN RAISE EXCEPTION 'Existing application trigger changed'; END IF;
 IF EXISTS (
  SELECT 1 FROM pg_catalog.pg_trigger t
  JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname IN ('public','private') AND NOT t.tgisinternal
    AND NOT EXISTS (SELECT 1 FROM pg_temp.bite_phase_a_prior_triggers old WHERE old.oid=t.oid)
    AND NOT (t.tgrelid='private.bite_hotel_cutover_scope_v1'::regclass
      AND t.tgfoid='private.bite_hotel_cutover_scope_stop_guard_v1()'::regprocedure
      AND t.tgenabled='O'
      AND ((t.tgname='bite_cutover_scope_no_rebind' AND t.tgtype=27)
        OR (t.tgname='bite_cutover_scope_no_truncate' AND t.tgtype=34)))
 ) THEN RAISE EXCEPTION 'Unexpected application trigger installed'; END IF;
 IF (SELECT count(*) FROM pg_catalog.pg_trigger t
     WHERE t.tgrelid='private.bite_hotel_cutover_scope_v1'::regclass
       AND NOT t.tgisinternal AND t.tgenabled='O'
       AND t.tgfoid='private.bite_hotel_cutover_scope_stop_guard_v1()'::regprocedure
       AND ((t.tgname='bite_cutover_scope_no_rebind' AND t.tgtype=27)
         OR (t.tgname='bite_cutover_scope_no_truncate' AND t.tgtype=34)))<>2
 OR EXISTS (SELECT 1 FROM (VALUES ('anon'::name),('authenticated'::name),('service_role'::name)) AS client(role_name)
       WHERE pg_catalog.has_table_privilege(client.role_name,'private.bite_hotel_cutover_scope_v1'::regclass,
             'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          OR pg_catalog.has_any_column_privilege(client.role_name,'private.bite_hotel_cutover_scope_v1'::regclass,
             'SELECT,INSERT,UPDATE,REFERENCES')
          OR pg_catalog.has_function_privilege(client.role_name,
              'private.bite_hotel_cutover_scope_stop_guard_v1()'::regprocedure,'EXECUTE'))
 THEN RAISE EXCEPTION 'Stop guard or private scope permissions unsafe'; END IF;

 FOREACH rel IN ARRAY ARRAY[
  'private.bite_hotel_publication_v1'::regclass,
  'private.bite_restaurant_public_consent_v1'::regclass,
  'private.bite_public_presence_events_v1'::regclass,
  'private.bite_hotel_cutover_scope_v1'::regclass
 ] LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid=rel AND c.relrowsecurity)
  OR pg_catalog.row_security_active(rel)
  OR EXISTS (
   SELECT 1 FROM (VALUES ('anon'::name),('authenticated'::name)) AS client(role_name)
   WHERE pg_catalog.has_table_privilege(client.role_name,rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR pg_catalog.has_any_column_privilege(client.role_name,rel,'SELECT,INSERT,UPDATE,REFERENCES')
  ) THEN RAISE EXCEPTION 'Consent storage RLS or effective privileges unsafe'; END IF;
 END LOOP;
 IF EXISTS (SELECT 1 FROM private.bite_hotel_publication_v1)
 OR EXISTS (SELECT 1 FROM private.bite_restaurant_public_consent_v1)
 OR EXISTS (SELECT 1 FROM private.bite_public_presence_events_v1)
 OR EXISTS (SELECT 1 FROM private.bite_hotel_cutover_scope_v1) THEN
   RAISE EXCEPTION 'Unexpected consent, event or scope rows';
 END IF;

 FOREACH fn IN ARRAY ARRAY[
  'private.bite_hotel_listing_ready_v1(uuid)'::regprocedure,
  'private.bite_hotel_public_listing_enabled_v1(uuid)'::regprocedure,
  'private.bite_food_consent_valid_v1(uuid)'::regprocedure,
  'private.bite_food_owner_pause_allowed_v1(uuid)'::regprocedure,
  'private.bite_property_public_presence_v1(uuid)'::regprocedure,
  'private.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text)'::regprocedure
 ] LOOP
  IF pg_catalog.has_function_privilege('anon',fn,'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated',fn,'EXECUTE') THEN
   RAISE EXCEPTION 'Ordinary listing helpers unexpectedly callable';
  END IF;
 END LOOP;
 FOREACH fn IN ARRAY ARRAY[
  'private.bite_hotel_cutover_preparation_read_v1(uuid)'::regprocedure,
  'private.bite_hotel_cutover_preparation_command_v1(uuid,text,integer)'::regprocedure,
  'public.bite_hotel_cutover_preparation_read_v1(uuid)'::regprocedure,
  'public.bite_hotel_cutover_preparation_command_v1(uuid,text,integer)'::regprocedure
 ] LOOP
  IF pg_catalog.has_function_privilege('anon',fn,'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role',fn,'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('authenticated',fn,'EXECUTE') THEN
   RAISE EXCEPTION 'Preparation RPC permissions differ';
  END IF;
 END LOOP;
 IF EXISTS (
  SELECT 1 FROM pg_catalog.pg_proc p
  WHERE p.oid IN ('public.bite_hotel_cutover_preparation_read_v1(uuid)'::regprocedure,
                 'public.bite_hotel_cutover_preparation_command_v1(uuid,text,integer)'::regprocedure)
  AND p.prosecdef
 ) THEN RAISE EXCEPTION 'Public preparation wrapper must be invoker'; END IF;
 IF pg_catalog.to_regprocedure('public.bite_property_public_presence_v1(uuid)') IS NOT NULL
 OR pg_catalog.to_regprocedure('public.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text)') IS NOT NULL
 OR pg_catalog.to_regprocedure('private.bite_guard_new_food_publication_v1()') IS NOT NULL THEN
   RAISE EXCEPTION 'Activation leaked into preparation phase';
 END IF;
END $postconditions$;

-- No scope binding, no consent, no migration history registration.
-- This source is not a release or post-commit recovery approval.
ROLLBACK;

-- SEPARATE PRIVATE OPERATOR REVIEW CONTRACT (comments, not runnable SQL):
-- Before any authorized stop, verify the exact private expected property,
-- Owner and distinct Admin UUIDs independently. Under a bounded transaction
-- update the same scope row locked by the existing command:
-- UPDATE private.bite_hotel_cutover_scope_v1
--    SET advancement_stopped=true
--  WHERE singleton AND property_id=$1::uuid AND owner_id=$2::uuid
--    AND admin_id=$3::uuid AND NOT advancement_stopped
--  RETURNING advancement_stopped;
-- Require exactly one TRUE or independently confirm the exact row was already
-- stopped; no rebind and no clear operation. A failed update is not a stop.
-- After stop commit, reject subsequent submit/approve/confirm, retain
-- independently authorized withdraw/abort and all consent/event history.
-- A cached page may still show old buttons: server denial is the safety
-- boundary. A later compatible client must display the stop flag.
-- In the separately reviewed final activation transaction, while holding
-- the same scope lock, require exactly one independently expected scope row
-- with advancement_stopped=false in addition to ALL original continuity,
-- distinct role, recovery and ACL assertions. A stopped scope must abort
-- activation; never drop the stop guard to activate. Scope/guard cleanup
-- belongs only to the separately accepted final phase or genuine recovery.
-- No production execution instructions, authority, or private values here.
