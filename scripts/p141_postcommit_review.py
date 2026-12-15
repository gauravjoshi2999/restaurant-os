"""P141, separate post-commit containment candidate. No live connection or COMMIT.
Review this revision instead of running the previous phase B standalone.
The production controller still has to enforce a total deadline, cancellation,
independent identity inputs and recovery on the private execution host.
"""
import hashlib
import re
from p141_stop_release_delta import pinned, candidate, stop, require
from p141_hotel_cutover_review import directory, reviewed_body
from p141_route_contract import route_contract, listing_state

pinned('scripts/p141_hotel_cutover_review.py','9e374656395936d3caaf46dc91757d295bd6a10d')
# Directory is a NEW prerequisite only. Never replace pre-existing functions
# without a separate reconciliation. Normalize these new grants at creation.
directory_phase = """
DO $guard$ BEGIN
 IF EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname IN ('public','private') AND p.proname='bite_admin_property_directory_v1')
 THEN RAISE EXCEPTION 'Directory exists, reconcile separately'; END IF;
END $guard$;
""" + directory + """
REVOKE ALL ON FUNCTION public.bite_admin_property_directory_v1(text,text,integer),
 private.bite_admin_property_directory_v1(text,text,integer) FROM service_role;
"""

def attest(source):
    """Derive only from pinned Git bytes. Never trust a live body as its own baseline."""
    rows = []
    pattern = (r'CREATE (?:OR REPLACE )?FUNCTION ((?:public|private)\.\w+)\((.*?)\)\s*'
               r'RETURNS (\w+) LANGUAGE (\w+) ([^\n]*?) AS (\$f\$|\$\$)(.*?)\6;')
    for name, args, result, language, flags, _, body in re.findall(pattern,source,re.S):
        cols = [s.strip().split() for s in args.split(',') if s.strip()]
        signature = name+'('+','.join(col[1] for col in cols)+')'
        argnames = ','.join(col[0] for col in cols)
        digest = hashlib.sha256(body.encode()).hexdigest()
        definer = str('SECURITY DEFINER' in flags).lower()
        volatility = 's' if 'STABLE' in flags else 'v'
        signed = str('preparation_' in name or 'admin_property_directory' in name).lower()
        rows.append(f"('{signature}','{argnames}','{result}','{language}',{definer},'{volatility}','{digest}',{signed})")
    require(len(rows)==13, 'Expected eleven preparation and two directory functions')
    return """
SELECT pg_temp.p141_require((
 WITH wanted(sig,names,ret,lang,definer,vol,digest,signed) AS (VALUES
""" + ',\n'.join(rows) + """
 )
 SELECT count(*)=13 AND bool_and(coalesce(
   p.proowner=(current_user::regrole)::oid AND p.prokind='f'
   AND p.prorettype=to_regtype(w.ret) AND l.lanname=w.lang
   AND p.prosecdef=w.definer AND p.provolatile::text=w.vol
   AND p.proconfig=ARRAY['search_path=""']::text[]
   AND NOT p.proretset AND NOT p.proisstrict AND NOT p.proleakproof
   AND p.pronargdefaults=0 AND coalesce(array_to_string(p.proargnames,','),'')=w.names
   AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=w.digest
   AND has_function_privilege('authenticated',p.oid,'EXECUTE')=w.signed
   AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
   AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
   AND NOT EXISTS (
     SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
     WHERE a.grantee<>p.proowner AND
       (NOT w.signed OR a.grantee<>('authenticated'::regrole)::oid OR a.is_grantable))
   AND (SELECT count(*) FROM pg_proc x WHERE x.pronamespace=p.pronamespace AND x.proname=p.proname)=1
 ,false))
 FROM wanted w LEFT JOIN pg_proc p ON p.oid=to_regprocedure(w.sig)
 LEFT JOIN pg_language l ON l.oid=p.prolang
),'pre-grant routine identity or ACL');
"""

# Keep the immutable identity and one-way stop after retiring the preparation
# functions. The new guard protects future transitions, never customer reads,
# booking requests, existing consent, withdrawal, or admin suspension.
retain = """
ALTER TABLE private.bite_hotel_cutover_scope_v1 RENAME TO bite_hotel_release_scope_v1;
ALTER FUNCTION private.bite_hotel_cutover_scope_stop_guard_v1()
 RENAME TO bite_hotel_release_scope_stop_guard_v1;
CREATE FUNCTION private.bite_hotel_release_guard_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE stopped boolean; caller uuid:=auth.uid();
BEGIN
 IF NEW.state NOT IN ('pending_review','approved_unpublished','published') THEN RETURN NEW; END IF;
 IF current_setting('transaction_isolation') <> 'read committed' OR caller IS NULL THEN
   RAISE EXCEPTION 'Fresh authorized transaction required' USING ERRCODE='42501';
 END IF;
 SELECT s.advancement_stopped INTO stopped FROM private.bite_hotel_release_scope_v1 s
 WHERE s.singleton FOR SHARE NOWAIT;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'Listing scope unavailable' USING ERRCODE='55000';
 END IF;
 IF stopped AND EXISTS(SELECT FROM private.bite_hotel_release_scope_v1 s
                       WHERE s.singleton AND s.property_id=NEW.property_id) THEN
   RAISE EXCEPTION 'Hotel publication paused for review' USING ERRCODE='55000';
 END IF;
 LOCK TABLE public.bite_property_members,public.platform_admins IN SHARE MODE NOWAIT;
 IF NEW.consent_by IS NULL OR NEW.consent_at IS NULL
    OR NOT EXISTS(SELECT FROM public.bite_property_members m WHERE m.property_id=NEW.property_id
                  AND m.user_id=NEW.consent_by AND m.role='owner' AND m.active)
    OR EXISTS(SELECT FROM public.platform_admins a WHERE a.user_id=NEW.consent_by)
    OR (NEW.state IN ('pending_review','published') AND caller IS DISTINCT FROM NEW.consent_by)
 THEN RAISE EXCEPTION 'Current consenting Owner required' USING ERRCODE='42501'; END IF;
 IF NEW.state IN ('approved_unpublished','published') AND (
    NEW.reviewed_by IS NULL OR NEW.reviewed_at IS NULL OR NEW.reviewed_by=NEW.consent_by
    OR (NEW.state='approved_unpublished' AND caller IS DISTINCT FROM NEW.reviewed_by)
    OR NOT EXISTS(SELECT FROM public.platform_admins a WHERE a.user_id=NEW.reviewed_by)
    OR EXISTS(SELECT FROM public.bite_property_members m WHERE m.property_id=NEW.property_id
              AND m.user_id=NEW.reviewed_by AND m.role='owner' AND m.active)
 ) THEN RAISE EXCEPTION 'Current independent Admin required' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.bite_hotel_release_guard_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER bite_hotel_release_guard_v1
 BEFORE INSERT OR UPDATE ON private.bite_hotel_publication_v1
 FOR EACH ROW EXECUTE FUNCTION private.bite_hotel_release_guard_v1();
SELECT pg_temp.p141_require(EXISTS(
 SELECT FROM pg_trigger WHERE tgrelid='private.bite_hotel_publication_v1'::regclass
 AND tgfoid='private.bite_hotel_release_guard_v1()'::regprocedure
 AND tgtype=23 AND tgenabled='O' AND NOT tgisinternal)
 AND EXISTS (SELECT FROM private.bite_hotel_release_scope_v1 s JOIN pg_temp.p141_expected e
 ON (s.property_id,s.owner_id,s.admin_id)=(e.property_id,e.owner_id,e.admin_id)
 WHERE s.singleton AND NOT s.advancement_stopped),'retained protection');
"""

def replace_one(text,old,new):
    require(text.count(old)==1,'Reviewed boundary changed')
    return text.replace(old,new)

def release_body():
    sql=reviewed_body()
    sql=replace_one(sql,"SET LOCAL lock_timeout='500ms';",
                    "SET LOCAL transaction_timeout='4s';\nSET LOCAL lock_timeout='250ms';")
    # Re-attest installed code before enabling any listing grant. Hold only
    # for bounded DDL. No prompts or application traffic within this session.
    needle='GRANT EXECUTE ON FUNCTION private.bite_food_owner_pause_allowed_v1'
    sql=replace_one(sql,needle,attest(directory+'\n'+candidate)+route_contract()+needle)
    sql=replace_one(sql,"DROP TABLE private.bite_hotel_cutover_scope_v1 RESTRICT;\n"
                        "DROP FUNCTION private.bite_hotel_cutover_scope_stop_guard_v1() RESTRICT;",retain+listing_state()+route_contract(switched=True))
    return sql

def review_transaction():
    return 'BEGIN;\n'+release_body()+'\nROLLBACK;\n'

# Post-commit private operation, parameterized like the pre-commit version.
# Only stops new listing advancement for this property. No general rollback.
# Match saved private release binding, confirm exactly one TRUE, reconcile in
# a fresh session, and never retry automatically. Never send inputs to logs.
postcommit_stop = stop.replace('private.bite_hotel_cutover_scope_v1','private.bite_hotel_release_scope_v1')
