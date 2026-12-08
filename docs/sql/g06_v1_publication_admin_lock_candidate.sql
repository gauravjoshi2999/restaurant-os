-- REVIEW CANDIDATE ONLY, not a migration. Depends on exact V1 #465
-- lifecycle source 075cfc5e1fdb1ee09abf80e4d060ee34af330242.
-- Do not apply to production or independently merge #465. Review final V1
-- integration, P140, H01, Auth/RLS and release gates first.
-- Serialize the canonical hotel review with deletion of the Admin grant.
DO $review$
DECLARE original text;
 anchor text:=$a$ -- Recheck after obtaining lock; do not rely on client role or stale scope.
 owner:=coalesce(private.bite_property_role(p_property)='owner',false);$a$;
 replacement text:=$b$ -- Recheck entry role after waiting on the property lock. Hold the
 -- authoritative grant until commit; do not elevate or fall back after role changes.
 IF is_admin THEN
  PERFORM 1 FROM public.platform_admins WHERE user_id=actor FOR SHARE;
  IF NOT FOUND OR NOT coalesce(public.is_platform_admin(),false) THEN RAISE EXCEPTION 'Listing access denied' USING errcode='42501'; END IF;
 ELSIF coalesce(public.is_platform_admin(),false) THEN
  RAISE EXCEPTION 'Listing access denied' USING errcode='42501';
 END IF;
 owner:=coalesce(private.bite_property_role(p_property)='owner',false);$b$;
BEGIN
 SELECT pg_get_functiondef('private.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text)'::regprocedure) INTO original;
 IF original IS NULL OR (length(original)-length(replace(original,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'V1 publication role-lock compatibility changed; stop and review';
 END IF;
 EXECUTE replace(original,anchor,replacement);
END $review$;
