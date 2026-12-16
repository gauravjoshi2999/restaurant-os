-- P141 private precommit condition for the first hotel transition. REVIEW ONLY.
-- No migrations, sessions, role grants, provider requests or publication commands.
-- Source lock 2d0455f99349a527ac1d2b111e0c7cdcb7c4414e remains immutable.
-- This cannot authorize a deployment. It does not run against the legacy schema.
--
-- Current combined installation starts with empty consent tables. Do not use
-- it to switch a live hotel. A separately approved preparation must first
-- support authenticated Owner submission, independent Admin approval and the
-- same Owner's publication with the current customer paths still serving.
-- Source 16 provides the Admin directory. Source 17 lines 123-138 and the
-- dependent search changes in 18 must switch together only after consent.
-- Preserve immediate withdrawal, all existing food guards and operator access.
-- A split needs its own review, history, recovery and compatibility evidence.
-- Do not replay the original batch over prepared objects or edit the lock.
--
-- Use bound parameters from independent private evidence, never public files.
-- $1 = approved property UUID, $2 = consenting Owner UUID, $3 = Admin UUID.
-- $4 = privately reviewed array of [room_type, nightly_rate] pairs sorted by
-- room_type with C collation. Bind numeric rates. Do not derive expected
-- values from the rows being checked. No guest, booking or payment data.
-- The controlled transaction must first stabilize the affected inventory,
-- membership, admin and publication rows against concurrent changes and
-- recheck the old caller contracts. A concurrent change, insufficient visibility,
-- missing dependency, timeout, error, or any result except a single TRUE must
-- abort the switch. No waiting for a human while holding production locks.
-- Repeat the check before commit after both governed routes are in place.
-- This scope covers the initial 0 -> 1 -> 2 -> 3 sequence only. Any later
-- history requires new review. Never reset existing revisions or overwrite
-- consent. Preserve customer writes and the compatible backend on recovery.

WITH expected AS (
  SELECT $1::uuid AS property_id, $2::uuid AS owner_id,
         $3::uuid AS admin_id, $4::jsonb AS rates
), inventory AS (
  SELECT p.id,
         jsonb_agg(jsonb_build_array(t.room_type, t.nightly_rate)
                   ORDER BY t.room_type::text COLLATE "C") AS rates,
         count(*) AS rate_count, count(DISTINCT t.room_type) AS types,
         bool_and(t.nightly_rate IS NOT NULL AND t.nightly_rate > 0 AND EXISTS (
           SELECT 1 FROM public.bite_rooms r
           WHERE r.property_id = p.id AND r.room_type = t.room_type
             AND r.active AND r.housekeeping <> 'blocked'
         )) AS complete
  FROM public.bite_properties p
  JOIN private.bite_public_room_types t ON t.property_id = p.id
  WHERE p.capabilities @> ARRAY['hotel_rooms','reservations','guest_register']::text[]
  GROUP BY p.id
), events AS (
  SELECT v.* FROM private.bite_public_presence_events_v1 v
  JOIN expected e USING (property_id)
  WHERE v.channel = 'hotel'
), protected_relations AS (
  SELECT unnest(ARRAY[
    'public.bite_properties'::regclass, 'private.bite_public_room_types'::regclass,
    'public.bite_rooms'::regclass, 'public.bite_property_members'::regclass,
    'public.platform_admins'::regclass, 'private.bite_hotel_publication_v1'::regclass,
    'private.bite_public_presence_events_v1'::regclass
  ]) AS rel
)
SELECT
  NOT EXISTS (SELECT 1 FROM protected_relations WHERE pg_catalog.row_security_active(rel))
  AND NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    CROSS JOIN (VALUES ('anon'::name), ('authenticated'::name)) AS client(role_name)
    WHERE c.oid IN ('private.bite_hotel_publication_v1'::regclass,
                    'private.bite_public_presence_events_v1'::regclass)
      AND (NOT c.relrowsecurity
           OR pg_catalog.has_table_privilege(client.role_name, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
           OR pg_catalog.has_any_column_privilege(client.role_name, c.oid, 'INSERT,UPDATE'))
  )
  AND (SELECT count(*) FROM inventory) = 1
  AND (SELECT count(*) FROM events) = 3
  AND EXISTS (
    SELECT 1 FROM expected e
    JOIN inventory i ON i.id = e.property_id
    JOIN private.bite_hotel_publication_v1 h ON h.property_id = e.property_id
    JOIN events s ON s.revision = 1 AND s.action = 'submit'
    JOIN events a ON a.revision = 2 AND a.action = 'approve'
    JOIN events p ON p.revision = 3 AND p.action = 'publish'
    WHERE e.owner_id <> e.admin_id
      AND i.complete AND i.types = i.rate_count AND i.types = 3 AND i.rates = e.rates
      AND h.state = 'published' AND h.revision = 3
      AND h.consent_by = e.owner_id AND h.reviewed_by = e.admin_id
      AND s.actor_id = e.owner_id AND a.actor_id = e.admin_id AND p.actor_id = e.owner_id
      AND s.restaurant_id IS NULL AND a.restaurant_id IS NULL AND p.restaurant_id IS NULL
      AND s.previous_state = 'draft' AND s.next_state = 'pending_review'
      AND a.previous_state = s.next_state AND a.next_state = 'approved_unpublished'
      AND p.previous_state = a.next_state AND p.next_state = h.state
      AND s.created_at = h.consent_at AND a.created_at = h.reviewed_at
      AND p.created_at = h.updated_at
      AND s.created_at < a.created_at AND a.created_at < p.created_at
      AND EXISTS (SELECT 1 FROM public.bite_property_members m
                  WHERE m.property_id = e.property_id AND m.user_id = e.owner_id
                    AND m.role = 'owner' AND m.active)
      AND NOT EXISTS (SELECT 1 FROM public.platform_admins x WHERE x.user_id = e.owner_id)
      AND EXISTS (SELECT 1 FROM public.platform_admins x WHERE x.user_id = e.admin_id)
      AND private.bite_hotel_public_listing_enabled_v1(e.property_id) IS TRUE
  ) AS initial_hotel_continuity_ready;
