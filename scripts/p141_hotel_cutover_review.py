"""Assemble the remaining P141 hotel cutover for independent review.
No database connection, scope seeding, credentials, consent or commit path.
The caller must provide an independently verified typed pg_temp.p141_expected
and the bounded transaction below. Keep this separate from the original batch.
"""
from p141_stop_release_delta import pinned, guard, src, require

directory = pinned("docs/sql/universal_property_directory_candidate.sql",
                   "c27b8b7740f009a5682a727ee8afa5fd1c64811b")
projection = pinned("docs/sql/property_stay_preview_mapping_candidate.sql",
                    "5aefd2f11723003a41a574fb5780adf183f2ede1")
continuity = pinned("docs/qa/p141_hotel_continuity_review.sql",
                    "aed9176b0552fbb0c8c787951492b7847aeddd2b")
companion = pinned("docs/qa/p141-hotel-scope-precommit-review.sql",
                   "8cb77e0e272488f13f824c4a4cf79561fddce725")
binding, roles = companion.split('-- B. BEFORE')
roles = roles.split('-- C. If stopping')[0]
roles = roles[roles.index('WITH expected AS'):]
require(src[64].startswith('GRANT EXECUTE ON FUNCTION private.bite_food_owner_pause_allowed')
        and src[229].startswith('GRANT EXECUTE ON FUNCTION private.bite_property_public_presence')
        and len(src) == 236, 'Source 17 boundaries changed')
remaining = ''.join(src[64:138] + src[229:236]) + '\n' + projection

def assertion(query, name):
    body = query.strip().removesuffix(';')
    for i, column in enumerate(('property_id','owner_id','admin_id','rates'),1):
        body = body.replace('$'+str(i),'(SELECT '+column+' FROM pg_temp.p141_expected)')
    # Scalar subquery rejects multiple rows. The helper rejects false and NULL.
    return "\nSELECT pg_temp.p141_require((\n"+body+"\n),'"+name+"');\n"

def reviewed_body():
    # Keep legacy traffic on its existing routes if these locks are not
    # immediately available. No human wait, broad table writes or retries.
    start = """
SET LOCAL lock_timeout='500ms';
SET LOCAL statement_timeout='5s';
SET LOCAL idle_in_transaction_session_timeout='5s';
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE FUNCTION pg_temp.p141_require(v boolean, reason text)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $assert$
BEGIN
 IF v IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'P141 blocked: %', reason USING ERRCODE='P1410';
 END IF;
END $assert$;
SELECT pg_temp.p141_require((SELECT count(*)=1 FROM pg_temp.p141_expected),'binding count');
LOCK TABLE private.bite_hotel_cutover_scope_v1 IN ACCESS EXCLUSIVE MODE NOWAIT;
"""
    # A single authorized hotel is insufficient if another property would
    # disappear when the shared search and direct request rules change.
    stabilize = """
LOCK TABLE public.bite_properties, public.bite_property_members, public.platform_admins,
 private.bite_hotel_publication_v1, private.bite_public_presence_events_v1,
 private.bite_public_room_types, public.bite_rooms IN SHARE MODE NOWAIT;
LOCK TABLE public.restaurants IN SHARE ROW EXCLUSIVE MODE NOWAIT;
SELECT pg_temp.p141_require(NOT EXISTS (
 SELECT FROM public.bite_properties p
 JOIN private.bite_public_room_types t ON t.property_id=p.id
 WHERE p.id<>(SELECT property_id FROM pg_temp.p141_expected)
   AND p.capabilities @> ARRAY['hotel_rooms','reservations','guest_register']::text[]
   AND NOT private.bite_hotel_public_listing_enabled_v1(p.id)
),'other legacy hotel');
SELECT pg_temp.p141_require(
 to_regprocedure('public.bite_admin_property_directory_v1(text,text,integer)') IS NOT NULL
 AND to_regprocedure('private.bite_admin_property_directory_v1(text,text,integer)') IS NOT NULL,
 'directory prerequisite');
"""
    # No CASCADE. Additional dependencies abort the transaction. Only the
    # temporary binding is retired; canonical consent and events remain.
    retire = """
DROP FUNCTION public.bite_hotel_cutover_preparation_command_v1(uuid,text,integer) RESTRICT;
DROP FUNCTION public.bite_hotel_cutover_preparation_read_v1(uuid) RESTRICT;
DROP FUNCTION private.bite_hotel_cutover_preparation_command_v1(uuid,text,integer) RESTRICT;
DROP FUNCTION private.bite_hotel_cutover_preparation_read_v1(uuid) RESTRICT;
DROP TABLE private.bite_hotel_cutover_scope_v1 RESTRICT;
DROP FUNCTION private.bite_hotel_cutover_scope_stop_guard_v1() RESTRICT;
-- Remove automatic service-role EXECUTE on new public functions only.
REVOKE EXECUTE ON FUNCTION public.bite_property_public_presence_v1(uuid),
 public.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text),
 public.bite_owner_stay_preview_v1(uuid,date,date,integer,integer),
 public.bite_admin_outlet_mapping_review_v1(uuid),
 public.bite_public_target_stay_offers_v1(uuid,date,date,integer,integer)
 FROM service_role;
SELECT pg_temp.p141_require(NOT EXISTS (
 SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private') AND p.proname IN
 ('bite_hotel_cutover_preparation_read_v1','bite_hotel_cutover_preparation_command_v1',
  'bite_hotel_cutover_scope_stop_guard_v1'))
 AND to_regclass('private.bite_hotel_cutover_scope_v1') IS NULL,'retire temporary entrypoints');
SELECT pg_temp.p141_require((
 SELECT count(*)=10 AND bool_and(
   has_function_privilege('authenticated',p.oid,'EXECUTE')
   AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
   AND has_function_privilege('anon',p.oid,'EXECUTE')=(p.proname='bite_public_target_stay_offers_v1')
   AND p.prosecdef=(n.nspname='private'))
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private') AND p.proname IN (
  'bite_property_public_presence_v1','bite_property_listing_command_v1',
  'bite_owner_stay_preview_v1','bite_admin_outlet_mapping_review_v1','bite_public_target_stay_offers_v1')
),'new ACLs');
SELECT pg_temp.p141_require((
 SELECT count(*)=4 AND bool_and(
   has_function_privilege('authenticated',p.oid,'EXECUTE')
   AND has_function_privilege('anon',p.oid,'EXECUTE')=(p.proname='bite_public_stay_availability')
   AND has_function_privilege('service_role',p.oid,'EXECUTE')=(n.nspname='public')
   AND p.prosecdef=(n.nspname='private'))
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private')
 AND p.proname IN ('bite_public_stay_availability','bite_customer_stay_request')
),'legacy route ACLs');
SELECT pg_temp.p141_require(
 position('private.bite_hotel_public_listing_enabled_v1(p.id)' IN pg_get_functiondef(
  'private.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric)'::regprocedure))>0
 AND position('private.bite_stay_offer_projection_v1' IN pg_get_functiondef(
  'private.bite_public_stay_availability(date,date,integer,integer)'::regprocedure))>0
 AND position('private.bite_hotel_public_listing_enabled_v1(p.id)' IN pg_get_functiondef(
  'private.bite_stay_offer_projection_v1(uuid,date,date,integer,integer,boolean)'::regprocedure))>0
 AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.restaurants'::regclass
 AND tgfoid='private.bite_guard_new_food_publication_v1()'::regprocedure AND tgenabled='O'),
 'shared route and food guards');
"""
    return (start + assertion(guard, 'stopped or unsafe scope') + stabilize
            + assertion(binding, 'binding') + assertion(roles, 'roles')
            + assertion(continuity, 'before switch') + '\n' + remaining + '\n'
            + assertion(guard, 'late stop') + retire
            + assertion(roles, 'final roles') + assertion(continuity, 'after switch'))

def review_transaction():
    return 'BEGIN;\n' + reviewed_body() + '\nROLLBACK;\n'
