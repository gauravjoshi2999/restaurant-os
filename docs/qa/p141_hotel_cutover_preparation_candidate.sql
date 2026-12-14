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
 CHECK (owner_id <> admin_id)
);
ALTER TABLE private.bite_hotel_cutover_scope_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.bite_hotel_cutover_scope_v1 FROM PUBLIC, anon, authenticated;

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
  'public_route_changed',false,
  'public_visibility_verified',false,
  'legacy_withdrawal_requires_separate_action',true);
END $f$;
REVOKE ALL ON FUNCTION private.bite_hotel_cutover_preparation_read_v1(uuid) FROM PUBLIC,anon,authenticated;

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
REVOKE ALL ON FUNCTION private.bite_hotel_cutover_preparation_command_v1(uuid,text,integer) FROM PUBLIC,anon,authenticated;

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
 public.bite_hotel_cutover_preparation_command_v1(uuid,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bite_hotel_cutover_preparation_read_v1(uuid),
 public.bite_hotel_cutover_preparation_command_v1(uuid,text,integer) TO authenticated;

-- No customer route or food publication change. No automatic scope binding.
-- Activation must validate genuine private event evidence, drop these four
-- functions and scope atomically, and activate the exact remaining routes.
