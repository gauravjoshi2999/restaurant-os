-- Existing closed Partner staging ONLY; never production.
-- Pin the already-confirmed sole QA outlet owner; no new account or role grant.
-- Narrowly activate read-only canonical Owner context. All mutations remain locked.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog,public;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.owner_scope(uuid)') IS NULL
 OR to_regprocedure('private.bite_owner_context()') IS NULL
 OR to_regprocedure('public.bite_owner_context()') IS NULL
 OR to_regprocedure('public.bite_front_desk_command(uuid,text,jsonb,uuid)') IS NULL
 OR to_regclass('bite_partner_stage_private.website_owner_identity') IS NOT NULL
 OR to_regprocedure('bite_partner_stage_private.website_owner_context()') IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR (SELECT count(*) FROM auth.users)<>1
 OR (SELECT count(*) FROM public.restaurant_members m JOIN auth.users u ON u.id=m.user_id
     WHERE m.role='owner' AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL
       AND NOT coalesce(u.is_anonymous,true) AND coalesce(u.banned_until,'-infinity'::timestamptz)<=now())<>1
 OR NOT has_schema_privilege('authenticated','bite_partner_stage_private','USAGE')
 OR has_schema_privilege('authenticated','private','USAGE')
 OR has_function_privilege('authenticated','public.bite_owner_context()','EXECUTE')
 THEN RAISE EXCEPTION 'Not the expected closed staging owner scope'; END IF;
END $guard$;
CREATE TABLE bite_partner_stage_private.website_owner_identity(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 user_id uuid NOT NULL,
 restaurant_id uuid NOT NULL
);
ALTER TABLE bite_partner_stage_private.website_owner_identity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE bite_partner_stage_private.website_owner_identity FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO bite_partner_stage_private.website_owner_identity(user_id,restaurant_id)
 SELECT m.user_id,m.restaurant_id FROM public.restaurant_members m JOIN auth.users u ON u.id=m.user_id
 WHERE m.role='owner' AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL
 AND NOT coalesce(u.is_anonymous,true) AND coalesce(u.banned_until,'-infinity'::timestamptz)<=now();
CREATE FUNCTION bite_partner_stage_private.website_owner_context()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 AS $function$
 BEGIN
  IF auth.uid() IS NULL OR coalesce(auth.jwt()->>'role','')<>'authenticated'
  OR NOT EXISTS(
   SELECT 1 FROM bite_partner_stage_private.website_owner_identity i
   JOIN auth.users u ON u.id=i.user_id
   JOIN auth.sessions s ON s.user_id=u.id AND s.id::text=coalesce(auth.jwt()->>'session_id','')
   JOIN public.restaurant_members m ON m.restaurant_id=i.restaurant_id AND m.user_id=i.user_id AND m.role='owner'
   WHERE i.singleton AND u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL
    AND NOT coalesce(u.is_anonymous,true) AND coalesce(u.banned_until,'-infinity'::timestamptz)<=now()
    AND (s.not_after IS NULL OR s.not_after>now())
    AND bite_partner_stage_private.owner_scope(i.restaurant_id)
  ) THEN RAISE EXCEPTION 'Authorized staging owner session required' USING errcode='42501'; END IF;
  RETURN private.bite_owner_context();
 END
 $function$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_owner_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_owner_context() TO authenticated;
CREATE OR REPLACE FUNCTION public.bite_owner_context()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY INVOKER
 SET search_path TO ''
 AS $function$ SELECT bite_partner_stage_private.website_owner_context() $function$;
REVOKE ALL ON FUNCTION public.bite_owner_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_owner_context() TO authenticated;
DO $post$
DECLARE r name;
BEGIN
 IF (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='bite_partner_stage_private.website_owner_identity'::regclass)
 OR NOT has_function_privilege('authenticated','public.bite_owner_context()','EXECUTE')
 OR NOT has_function_privilege('authenticated','bite_partner_stage_private.website_owner_context()','EXECUTE')
 OR has_schema_privilege('authenticated','private','USAGE')
 OR has_function_privilege('authenticated','private.bite_owner_context()','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_create_property(text,text,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_hotel_workspace(uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_reservation_quote(uuid,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_front_desk_command(uuid,text,jsonb,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Unexpected scope or activation'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role']::name[] LOOP
  IF has_table_privilege(r,'bite_partner_stage_private.website_owner_identity','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
   OR has_any_column_privilege(r,'bite_partner_stage_private.website_owner_identity','SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Identity ACL invalid'; END IF;
  IF r<>'authenticated' AND (has_function_privilege(r,'public.bite_owner_context()','EXECUTE') OR has_function_privilege(r,'bite_partner_stage_private.website_owner_context()','EXECUTE')) THEN RAISE EXCEPTION 'Unauthorized function ACL'; END IF;
 END LOOP;
 BEGIN PERFORM bite_partner_stage_private.website_owner_context(); RAISE EXCEPTION 'Missing session unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $post$;
COMMIT;
