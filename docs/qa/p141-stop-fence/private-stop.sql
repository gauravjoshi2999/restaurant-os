-- Private recovery fragment for independent review, not an RPC or migration.
-- Only within a separately authorized, bounded operator transaction. Never
-- execute on an unprepared database. Never bind from the row under review.
-- $1 property, $2 owner, $3 distinct admin. No private values or logs here.
-- Fail closed on contention. One TRUE means only that this transaction
-- updated its exact binding. Abort on zero/false/error. For an ambiguous
-- outcome, read back that exact stopped scope privately in a new transaction
-- before any decision. Never retry blindly or clear an existing stop.
WITH locked AS MATERIALIZED (
  SELECT singleton
  FROM private.bite_hotel_cutover_scope_v1
  WHERE singleton IS TRUE AND property_id=$1::uuid AND owner_id=$2::uuid
    AND admin_id=$3::uuid AND owner_id<>admin_id AND advancement_stopped IS FALSE
    AND NOT pg_catalog.row_security_active('private.bite_hotel_cutover_scope_v1'::regclass)
  FOR UPDATE NOWAIT
), stopped AS (
  UPDATE private.bite_hotel_cutover_scope_v1 s SET advancement_stopped=true
  FROM locked l WHERE s.singleton=l.singleton AND s.property_id=$1::uuid
    AND s.owner_id=$2::uuid AND s.admin_id=$3::uuid AND s.advancement_stopped IS FALSE
  RETURNING s.advancement_stopped
)
SELECT count(*)=1 AND bool_and(advancement_stopped IS TRUE) AS stop_recorded
FROM stopped;
