"""Read-only identity checks for the two governed stay routes.
Derive every target from reviewed Git objects. Never copy the live function
body into a repair or roll a request handler back to unguarded behavior.
"""
from hashlib import sha256
from p141_stop_release_delta import pinned, require, src
from p141_hotel_cutover_review import projection

migration = pinned('supabase/migrations/20261202153000_customer_stay_requests.sql',
                   '2c6e9ae223def33534cb734fac9f8a5879bb8668')
search = 'bite_public_stay_availability'
request = 'bite_customer_stay_request'
search_args = 'date,date,integer,integer'
request_args = 'uuid,uuid,text,date,date,integer,integer,text,text,numeric'

def body(schema, name):
    part = migration.split('create function '+schema+'.'+name+'(')
    require(len(part)==2, 'Route definition count')
    return part[1].split('$fn$')[1]

def digest(value):
    return sha256(value.encode('utf-8')).hexdigest()

def projection_ddl():
    start = 'CREATE OR REPLACE FUNCTION private.'+search+'('
    require(projection.count(start)==1, 'Projection identity')
    return start+projection.split(start)[1].split('END $f$;')[0]+'END $f$;'

def route_contract(switched=False, *, faulty_search=None):
    search_body = body('private',search)
    request_body = body('private',request)
    if switched:
        search_body = projection_ddl().split('$f$')[1] if faulty_search is None else faulty_search
        anchor = " if not found or not (p.capabilities @> array['hotel_rooms','reservations','guest_register']::text[])"
        require(request_body.count(anchor)==1,'Request patch boundary')
        request_body = request_body.replace(anchor,anchor+'\n    or not private.bite_hotel_public_listing_enabled_v1(p.id)')
    # Standard SQL RETURN is a parse tree, not prosrc. Check its exact
    # deparsed call and dependency on the corresponding private function.
    rows = []
    for schema in ('private','public'):
        private = schema == 'private'
        for name, types, ret, vol, text in [
                (search,search_args,'jsonb','s',search_body),
                (request,request_args,'uuid','v',request_body)]:
            signature = schema+'.'+name+'('+types+')'
            sql_return = not private and name==search
            code = (text if private else body(schema, name) if not sql_return else '')
            rows.append(f"('{signature}','{ret}','{vol}',{str(private).lower()},'{digest(code)}',{str(sql_return).lower()})")
    return """
SELECT pg_temp.p141_require((
 WITH spec(sig,ret,vol,definer,hash,standard) AS (VALUES
""" + ',\n'.join(rows) + """
 )
 SELECT count(*)=4 AND bool_and(coalesce(
    p.prokind='f' AND p.proowner=current_user::regrole::oid
    AND p.proconfig=ARRAY['search_path=""']::text[]
    AND p.prosecdef=s.definer AND p.provolatile::text=s.vol
    AND p.prorettype=to_regtype(s.ret) AND NOT p.proretset
    AND NOT p.proisstrict AND NOT p.proleakproof AND p.pronargdefaults=0
    AND l.lanname=CASE WHEN s.definer THEN 'plpgsql' ELSE 'sql' END
    AND has_function_privilege('authenticated',p.oid,'EXECUTE')
    AND has_function_privilege('anon',p.oid,'EXECUTE')=(p.proname='bite_public_stay_availability')
    AND has_function_privilege('service_role',p.oid,'EXECUTE')=(NOT s.definer)
    AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=s.hash
    AND (p.prosqlbody IS NOT NULL)=s.standard
    AND (NOT s.standard OR (
      regexp_replace(substring(pg_get_functiondef(p.oid) from 'RETURN .*'),'[[:space:]]','','g')
       ='RETURNprivate.bite_public_stay_availability(p_arrival,p_departure,p_adults,p_children)'
      AND EXISTS (SELECT FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid
         AND d.refclassid='pg_proc'::regclass
         AND d.refobjid='private.bite_public_stay_availability(date,date,integer,integer)'::regprocedure)))
    AND (SELECT count(*)=1 FROM pg_proc x WHERE x.pronamespace=p.pronamespace AND x.proname=p.proname)
 ,false)) FROM spec s LEFT JOIN pg_proc p ON p.oid=to_regprocedure(s.sig)
 LEFT JOIN pg_language l ON l.oid=p.prolang
),'stay route contract');
"""

def listing_state():
    # Preserve the original access checks and all fields. Only scoped Owner
    # and Admin readers receive a Boolean. No new public RPC or actor IDs.
    block=''.join(src[138:]).split('CREATE FUNCTION private.bite_property_listing_command_v1(')[0]
    key="'published_eligible',private.bite_hotel_public_listing_enabled_v1(p.id)"
    require(block.count(key)==1 and block.count('CREATE FUNCTION')==1,'Listing read boundary')
    # Report the effective stop for this reader, without disclosing identities.
    # The locked write guard is still authoritative if permissions change later.
    flag="""'advancement_stopped',coalesce((
     SELECT (s.advancement_stopped AND s.property_id=p.id)
       OR CASE
         WHEN is_admin AND h.state='pending_review' THEN
           h.consent_by IS NULL OR h.consent_by=auth.uid()
           OR EXISTS(SELECT FROM public.bite_property_members m WHERE m.property_id=p.id
                     AND m.user_id=auth.uid() AND m.role='owner' AND m.active)
           OR NOT EXISTS(SELECT FROM public.bite_property_members m WHERE m.property_id=p.id
                         AND m.user_id=h.consent_by AND m.role='owner' AND m.active)
           OR EXISTS(SELECT FROM public.platform_admins a WHERE a.user_id=h.consent_by)
         WHEN owner AND h.state='approved_unpublished' THEN
           h.consent_by IS DISTINCT FROM auth.uid() OR h.reviewed_by IS NULL
           OR h.reviewed_by=auth.uid()
           OR NOT EXISTS(SELECT FROM public.platform_admins a WHERE a.user_id=h.reviewed_by)
           OR EXISTS(SELECT FROM public.bite_property_members m WHERE m.property_id=p.id
                     AND m.user_id=h.reviewed_by AND m.role='owner' AND m.active)
         ELSE false
       END
     FROM private.bite_hotel_release_scope_v1 s WHERE s.singleton
   ),true),"""
    return block.replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION').replace(key,flag+key)

def review_search_repair(faulty_search):
    """Only a caller-approved fault on the governed search wrapper.
    Caller supplies pg_temp.p141_expected and a separate DDL exclusion window.
    Transaction body only. No customer DML, ACL resets or changes to consent.
    """
    require(faulty_search and faulty_search != projection_ddl().split('$f$')[1], 'Unknown repair input')
    project_body = projection.split('$f$')[1]
    return """
SET LOCAL transaction_timeout='4s';
SET LOCAL lock_timeout='250ms';
SET LOCAL statement_timeout='3s';
SET LOCAL search_path=pg_catalog,pg_temp;
LOCK TABLE private.bite_hotel_release_scope_v1 IN SHARE MODE NOWAIT;
SELECT pg_temp.p141_require((
 SELECT count(*)=1 AND bool_and(s.singleton AND s.advancement_stopped
    AND s.property_id=e.property_id AND s.admin_id=e.admin_id
    AND s.owner_id=e.owner_id AND s.owner_id<>s.admin_id)
 FROM private.bite_hotel_release_scope_v1 s CROSS JOIN pg_temp.p141_expected e
 WHERE NOT row_security_active('private.bite_hotel_release_scope_v1'::regclass)
),'private recovery scope');
SELECT pg_temp.p141_require(EXISTS (
 SELECT FROM pg_catalog.pg_proc
 WHERE oid='private.bite_stay_offer_projection_v1(uuid,date,date,integer,integer,boolean)'::regprocedure
 AND proowner=current_user::regrole::oid AND NOT prosecdef
 AND proconfig=ARRAY['search_path=""']::text[]
 AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='"""+digest(project_body)+"""'
),'projection dependency');
""" + route_contract(True,faulty_search=faulty_search) + projection_ddl() + route_contract(True)
