-- REVIEW ONLY. Companion to p141_hotel_continuity_review.sql.
-- Not a migration, production execution authorization, lock plan or approval.
-- Original source lock and original continuity predicate remain immutable.
-- Use bound private expected property/owner/admin UUIDs ($1/$2/$3).
-- Never infer these from the scope row; no IDs or business records in outputs.
-- Evaluate separately under the reviewed, bounded transaction locks:
-- scope first, then property, authorization and publication/inventory rows,
-- stabilizing both presence and absence of grants until COMMIT.
-- Require exactly one TRUE from every applicable query; otherwise abort.
-- No human interaction while holding locks; no automatic replay.
--
-- A. BEFORE route change and temporary scope removal, after genuine consent.
-- Do not execute on the unprepared legacy schema.
WITH expected AS (
 SELECT $1::uuid AS property_id, $2::uuid AS owner_id, $3::uuid AS admin_id
)
SELECT coalesce(
 NOT pg_catalog.row_security_active('private.bite_hotel_cutover_scope_v1'::regclass)
 AND (SELECT count(*) FROM private.bite_hotel_cutover_scope_v1) = 1
 AND EXISTS (
   SELECT 1 FROM private.bite_hotel_cutover_scope_v1 s CROSS JOIN expected e
   WHERE s.singleton IS TRUE
     AND s.property_id=e.property_id AND s.owner_id=e.owner_id
     AND s.admin_id=e.admin_id AND e.owner_id<>e.admin_id
 )
 AND EXISTS (
   SELECT 1 FROM pg_catalog.pg_class c
   WHERE c.oid='private.bite_hotel_cutover_scope_v1'::regclass
     AND c.relrowsecurity
 )
 AND NOT EXISTS (
   SELECT 1 FROM (VALUES ('anon'::name),('authenticated'::name)) AS client(role_name)
   WHERE pg_catalog.has_table_privilege(client.role_name,
      'private.bite_hotel_cutover_scope_v1'::regclass,
      'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR pg_catalog.has_any_column_privilege(client.role_name,
      'private.bite_hotel_cutover_scope_v1'::regclass,
      'SELECT,INSERT,UPDATE,REFERENCES')
 ),false) AS exact_private_scope_ready;

-- B. BEFORE route change AND AGAIN after the atomic route/ACL switch,
-- immediately before commit; retain the role-stabilizing locks throughout.
-- This query intentionally does not reference the temporary scope table.
-- The original continuity predicate must also pass on both sides.
WITH expected AS (
 SELECT $1::uuid AS property_id, $2::uuid AS owner_id, $3::uuid AS admin_id
)
SELECT coalesce(
 e.property_id IS NOT NULL AND e.owner_id IS NOT NULL
 AND e.admin_id IS NOT NULL AND e.owner_id<>e.admin_id
 AND NOT pg_catalog.row_security_active('public.bite_property_members'::regclass)
 AND NOT pg_catalog.row_security_active('public.platform_admins'::regclass)
 AND EXISTS (
   SELECT 1 FROM public.bite_property_members m
   WHERE m.property_id=e.property_id AND m.user_id=e.owner_id
     AND m.role='owner' AND m.active
 )
 AND NOT EXISTS (
   SELECT 1 FROM public.platform_admins a WHERE a.user_id=e.owner_id
 )
 AND EXISTS (
   SELECT 1 FROM public.platform_admins a WHERE a.user_id=e.admin_id
 )
 AND NOT EXISTS (
   SELECT 1 FROM public.bite_property_members m
   WHERE m.property_id=e.property_id AND m.user_id=e.admin_id
     AND m.role='owner' AND m.active
 ),false) AS distinct_current_actors_ready
FROM expected e;

-- C. If stopping/rolling back preparation (rather than activating):
-- no hosting rollback alone. Separately reviewed bounded DB transaction
-- must first fence cached preparation commands at BOTH public/private
-- entrypoints, serialize with in-flight commands, prevent re-binding,
-- verify denied subsequent mutations, and preserve all canonical consent
-- history and genuine withdrawals. Do not silently erase consent, remove
-- withdrawal rights, restore an old snapshot, or change legacy routes.
-- This companion does not implement that operation. Independent acceptance
-- of the lock order, pause/withdrawal semantics, exact command fence,
-- recovery and actual hosted rollback remains required.
