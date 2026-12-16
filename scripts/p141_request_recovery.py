"""Review-only forward correction for the committed private request handler.
No connection, transaction terminator, authorization switch, grants or data
restore. A private controller must supply the independently approved fault
digest, hold the release DDL exclusion window and bind pg_temp.p141_expected.
An interrupted transaction must be classified in a new session before action.
"""
import re
from p141_route_contract import (body, digest, migration, request, route_contract,
                                  request_args)
from p141_stop_release_delta import pinned, require, src

pinned('scripts/p141_route_contract.py','22618d6660430f8fd99f38a898f982e3e6e39e8d')
prefix='create function private.'+request+'('
require(migration.count(prefix)==1,'Ambiguous request signature')
header=migration.split(prefix)[1].split('$fn$')[0]
base=body('private',request)
anchor=" if not found or not (p.capabilities @> array['hotel_rooms','reservations','guest_register']::text[])"
guard='    or not private.bite_hotel_public_listing_enabled_v1(p.id)'
require(base.count(anchor)==1 and guard not in base and
        anchor in ''.join(src[132:138]) and guard in ''.join(src[132:138]),'Request guard changed')
correct=base.replace(anchor,anchor+'\n'+guard)
target=digest(correct)
sig='private.'+request+'('+request_args+')'
ddl=('CREATE OR REPLACE FUNCTION '+sig.split('(')[0]+'('+header+
     '$fn$'+correct+'$fn$;\n')
contract=route_contract(switched=True)
require(contract.count(target)==1,'Repair and release disagree')
gate=''.join(src[38:45]).split('$f$')[1]

# No scanning or copying of guest data. Both keys must still be enforced
# together, and the request table must still be private.
schema_ready="""
SELECT coalesce(
  c.relrowsecurity AND NOT row_security_active(c.oid)
  AND EXISTS (
    SELECT FROM pg_index i
    WHERE i.indrelid=c.oid AND i.indisunique AND i.indisvalid AND i.indisready
      AND i.indnkeyatts=2 AND i.indpred IS NULL AND i.indexprs IS NULL
      AND pg_get_indexdef(i.indexrelid,1,true)='customer_id'
      AND pg_get_indexdef(i.indexrelid,2,true)='request_id')
  AND NOT EXISTS (
    SELECT FROM (VALUES ('anon'),('authenticated')) AS roles(role_name)
    WHERE has_table_privilege(roles.role_name::name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
       OR has_any_column_privilege(roles.role_name::name,c.oid,'SELECT,INSERT,UPDATE'))
 ,false) AS request_table_protected
FROM pg_catalog.pg_class c WHERE c.oid='private.bite_customer_stay_requests'::regclass
"""
checks="""
SET LOCAL transaction_timeout='4s';
SET LOCAL lock_timeout='250ms';
SET LOCAL statement_timeout='3s';
SET LOCAL search_path=pg_catalog,pg_temp;
LOCK TABLE private.bite_hotel_release_scope_v1 IN SHARE MODE NOWAIT;
SELECT pg_temp.p141_require((
 SELECT count(*)=1 AND bool_and(s.singleton AND s.advancement_stopped
   AND s.owner_id<>s.admin_id AND (s.property_id,s.owner_id,s.admin_id)
     IS NOT DISTINCT FROM (e.property_id,e.owner_id,e.admin_id))
 FROM private.bite_hotel_release_scope_v1 s CROSS JOIN pg_temp.p141_expected e
 WHERE NOT row_security_active('private.bite_hotel_release_scope_v1'::regclass)
),'request recovery scope');
SELECT pg_temp.p141_require((
"""+schema_ready+"""
),'request table protections');
SELECT pg_temp.p141_require(EXISTS(
 SELECT FROM pg_catalog.pg_proc p
 WHERE p.oid='private.bite_hotel_public_listing_enabled_v1(uuid)'::regprocedure
   AND p.proowner=current_user::regrole::oid AND NOT p.prosecdef
   AND p.proconfig=ARRAY['search_path=""']::text[]
   AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='"""+digest(gate)+"""')
 AND EXISTS(SELECT FROM pg_trigger WHERE tgrelid='private.bite_hotel_publication_v1'::regclass
   AND tgfoid='private.bite_hotel_release_guard_v1()'::regprocedure
   AND tgtype=23 AND tgenabled='O' AND tgqual IS NULL AND NOT tgisinternal)
 ,'request publication protection');
"""

def review_request_repair(approved_fault):
    require(isinstance(approved_fault,str) and re.fullmatch('[a-f0-9]{64}',approved_fault)
            and approved_fault not in (target, digest(base)), 'Invalid fault or unapproved legacy route')
    # No raw faulty SQL accepted. Replace only the known private routine and
    # preserve the idempotency key, prior requests and the other three routes.
    return checks+contract.replace(target,approved_fault)+ddl+contract

def verify_recovered_request():
    # For a fresh session with separately supplied binding and assertion helper.
    # No automated retry on a missing/ambiguous commit acknowledgement.
    return checks+contract
