# Audited legacy cash closing reopening

The additive migration `20261130030647_owner_professional_legacy_cash_reopen.sql` closes the legacy parity gap without deleting or rewriting either original `restaurant_cashbook_closings` or `bite_property_shift_closings` snapshot. All work and testing were local. No production database was changed.

## Reviewed operation and new versions

`owner_operations_command` accepts `legacy_cash_reopen` with `{day, legacySourceHash, reason, reviewed}`. It uses the existing exact-request journal and recovery RPC. The operation requires active property Owner/settings authority, closing/reporting permissions, and Owner membership for every affected restaurant. A property-wide shift lock includes every mapped outlet in this ownership test.

One transaction releases every reviewed legacy lock for that property/day. Immutable `private.owner_legacy_cash_reopens` and `private.owner_legacy_cash_reopen_sources` retain the actor, reason, request UUID, original source hash and complete original source snapshots. Partial audit failure rolls back the entire release. Original rows, their timestamps, amounts, locked flag and prior report history remain unchanged.

The original `locked` field is historical evidence, not the current lock projection after release. All active lock consumers now use the additive release state. The Owner workspace returns active `legacyCashLocks`, `legacyCashReview`, and saved `legacyCashReopens` separately.

A replacement close must submit the current source hash, `legacyReopenId`, and `expectedClosingVersion` from `cashSnapshots[day]`. It inserts a new `private.owner_cash_closings` row with the lineage ID and server-assigned `closing_version`. The first replacement is version 2; later reviewed reopen/reclose cycles append version 3 and onward. Stale versions and changed source records are rejected. The old close endpoints cannot pretend that returning an old row is a replacement close.

## Preserved guards and locking

The migration patches the actual legacy read consumers without changing their SECURITY INVOKER/DEFINER declarations or business authorization. This includes POS payments/refunds, manual cash sources, restaurant expenses/purchases, payroll, Khata and supplier payments, unpaid POS replacement/void, combined restaurant/hotel guards, front-desk cancellation, historical hotel accounts and the professional hotel command. Historical reports continue to read retained snapshots.

A mandatory early source trigger uses the same ordered property rows, restaurant/day advisory keys and property cash keys as close/reopen operations. It checks both old and new source dates and active replacement versions. Legacy explicit accounting dates and legacy calendar-day checks remain intact; modern timestamped financial checks retain the 11:00 Asia/Kolkata bucket. Online provider order activation retains the existing exclusion. Session reset flags cannot bypass these active checks or immutable audit/snapshot triggers.

The optional older `cashbook_guard_source_day` function is patched when installed. The mandatory new guard also supports deployed installations that predate that separate serialization patch. Local tests ran both actual inventoried closing definitions and the repository serialization variant.

## Verification

PostgreSQL 17.11 passed **47 checks in each of two foundation configurations**:

- Original locks reject actual POS receipt/refund, Khata, supplier, manual, restaurant expense, hotel expense and payroll paths.
- Active property membership, Owner role, every affected outlet, platform Admin denial, explicit review and source hash are enforced.
- Exact request retry and simultaneous retry return one event/result; changed request details fail.
- Injected second-source audit failure rolls back all release state.
- Original snapshots and report history remain unchanged; direct mutation/deletion and forged audit writes fail.
- All eight real source paths work after release and are blocked again by a new closing version.
- Old/new-date source movement, stale source hashes, stale version/lineage and reset flags are rejected.
- An in-flight source write forces close to wait and then reject its stale review, while a committed close rejects a later write.
- Version 2 → reopen → version 3 preserves the complete lineage.
- Online activation exclusion remains intact.

Run in a disposable PostgreSQL database only:

```sh
node scripts/owner_pro_legacy_cash_pg_test.cjs
BITE_LEGACY_SERIALIZED=1 node scripts/owner_pro_legacy_cash_pg_test.cjs
```

The runner requires explicit disposable-database opt-in or the shared local PostgreSQL wrapper. It uses the actual hospitality/auth migration chain, existing canonical function definitions, and checked-in synthetic metadata fixtures. It does not contact the deployed database.
