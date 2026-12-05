# Canonical delivery PIN-zone commands

The additive migration `20261130031435_owner_professional_delivery_zone_commands.sql` adapts the existing `save_restaurant_delivery_zone` and `delete_restaurant_delivery_zone` operations for the new Owner settings forms. It preserves the existing PIN-zone tables, validation, unique PIN assignment and public serviceability function. It does not add another delivery model or change checkout/payment functions.

## API and identity

```text
bite_owner_delivery_zone_command(
  p_property uuid,
  p_restaurant uuid,
  p_action text,              -- save | delete
  p_zone uuid,                -- null only for create
  p_expected timestamptz,     -- raw updated_at for edit/delete; null for create
  p_payload jsonb,
  p_request uuid
)
```

Save payload:

```json
{
  "name": "Zone name",
  "postal_codes": ["313001", "313002"],
  "delivery_fee_paise": 2005,
  "minimum_order_paise": 10075,
  "is_active": true
}
```

Delete payload is `{}`. The result is `{id, updated_at, deleted:false}` for save and `{id, deleted:true}` for delete. Pass the original server timestamp string unchanged; converting it through a JavaScript Date can discard microseconds and cause a legitimate version rejection.

A durable immutable row in `public.bite_owner_delivery_zone_requests` binds the request UUID to property, restaurant, actor, action, zone identity, expected timestamp, full original payload and confirmed result. Identical retries return the original result, including after a successful delete. Any changed identity is rejected. The table can be read only by its original actor while they still have current Owner authority in both scopes and the outlet remains mapped. Clients cannot insert, update or delete receipts.

## Authorization, concurrency and validation

The function requires an active property Owner with `manage_modules` authority and actual Owner membership for the mapped restaurant. It checks this before and after the property/restaurant locks. Shared locks on the mapping and membership rows protect against direct concurrent assignment revocation. Platform Admin is not treated as Owner authority.

The canonical function validates the 1–50 six-digit PINs, duplicates within a zone and overlaps with other zones. The adapter adds strict payload types and non-negative whole paise within the existing numeric column range, then converts exactly to rupees. Existing edited/deleted zones require an exact raw `updated_at` match under row lock.

An additive timestamp trigger guarantees a strictly advancing version on zone updates, including original canonical save calls made in the same transaction. A stale new form therefore also rejects changes made by the old save RPC. Canonical PIN deletes/inserts and the immutable request receipt commit in one transaction; receipt failure rolls back the zone operation.

## Verification

`scripts/owner_pro_delivery_pg_test.cjs` passed **48 checks on isolated PostgreSQL 17.11** using the actual hospitality authorization chain, the actual canonical zone schema/save/delete/serviceability functions and the new migration.

Coverage includes exact paise and public PIN serviceability; invalid types, ranges and PIN lists; same-request replay; changed actor/scope/action/zone/version/payload; property/outlet/Manager/Admin/anonymous denial; revoked scope and receipt RLS; immutable receipt writes; forced receipt failure rollback; stale updates/deletes; canonical legacy-save version compatibility; retained receipts after delete; simultaneous same-request create; competing edits; competing PIN assignments; and permission revocation while a command waits.

The runner uses only a disposable synthetic database. It requires explicit disposable-database opt-in or the shared local wrapper. No deployed database was changed.
