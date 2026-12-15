-- Review only, in the same transaction as the switch, BEFORE route changes.
-- Additional stop check for the derived P141 candidate only. This does not
-- establish consent, approve recovery or replace either original precommit file.
-- Bind independently verified property, Owner and Admin UUIDs in private.
-- First hold a bounded SHARE ROW EXCLUSIVE lock NOWAIT on this one private
-- scope table. Do not wait behind a command or a stop. Retain through cleanup.
-- Abort the transaction on any error or anything other than exactly one TRUE.
-- Never commit or wait for a person between this check and final verification.
WITH binding AS MATERIALIZED (
  SELECT s.singleton, s.property_id, s.owner_id, s.admin_id, s.advancement_stopped
  FROM private.bite_hotel_cutover_scope_v1 s
  FOR UPDATE NOWAIT
), scope AS (
  SELECT 'private.bite_hotel_cutover_scope_v1'::regclass AS rel,
         'private.bite_hotel_cutover_scope_stop_guard_v1()'::regprocedure AS guard
)
SELECT coalesce(
  current_setting('session_replication_role') = 'origin'
  AND EXISTS (
    SELECT FROM pg_catalog.pg_locks l
    WHERE l.pid = pg_catalog.pg_backend_pid() AND l.relation = sc.rel
      AND l.locktype = 'relation' AND l.granted
      AND l.mode IN ('ShareRowExclusiveLock','ExclusiveLock','AccessExclusiveLock')
  )
  AND NOT pg_catalog.row_security_active(sc.rel)
  AND EXISTS (SELECT FROM pg_catalog.pg_class c WHERE c.oid=sc.rel AND c.relrowsecurity)
  AND (SELECT count(*) FROM binding) = 1
  AND EXISTS (
    SELECT FROM binding b WHERE b.singleton IS TRUE
      AND b.property_id=$1::uuid AND b.owner_id=$2::uuid AND b.admin_id=$3::uuid
      AND b.owner_id<>b.admin_id AND b.advancement_stopped IS FALSE
  )
  AND (SELECT count(*)=2 AND bool_and(
        t.tgfoid=sc.guard AND t.tgenabled='O' AND t.tgqual IS NULL
        AND t.tgnargs=0 AND t.tgattr=''::int2vector
        AND ((t.tgname='bite_cutover_scope_no_rebind' AND t.tgtype=27)
          OR (t.tgname='bite_cutover_scope_no_truncate' AND t.tgtype=34)))
       FROM pg_catalog.pg_trigger t WHERE t.tgrelid=sc.rel AND NOT t.tgisinternal)
  AND NOT EXISTS (
    SELECT FROM (VALUES ('anon'::name),('authenticated'::name),('service_role'::name)) AS r(role_name)
    WHERE pg_catalog.has_table_privilege(r.role_name,sc.rel,
            'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
       OR pg_catalog.has_any_column_privilege(r.role_name,sc.rel,'SELECT,INSERT,UPDATE,REFERENCES')
       OR pg_catalog.has_function_privilege(r.role_name,sc.guard,'EXECUTE')
       OR (r.role_name IN ('anon','service_role') AND EXISTS (
         SELECT FROM unnest(ARRAY[
           'private.bite_hotel_cutover_preparation_read_v1(uuid)'::regprocedure,
           'private.bite_hotel_cutover_preparation_command_v1(uuid,text,integer)'::regprocedure,
           'public.bite_hotel_cutover_preparation_read_v1(uuid)'::regprocedure,
           'public.bite_hotel_cutover_preparation_command_v1(uuid,text,integer)'::regprocedure
         ]) AS p(fn) WHERE pg_catalog.has_function_privilege(r.role_name,p.fn,'EXECUTE')
       ))
  ), false) AS preparation_unstopped
FROM scope sc;
