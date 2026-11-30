# Owner Professional migration compatibility review

This is a review of the ordered `20261130…owner_professional…` migration set against the captured read-only live schema inventory and the isolated PostgreSQL regression evidence. It is not approval to apply them to production.

## Confirmed compatibility

- Referenced public/private object names resolve to the captured live baseline or objects created by this ordered migration set. The two forward references are deliberately guarded: restaurant recipe consumption calls `private.owner_consume_recipe_order` only when installed; hotel writes optionally call `private.owner_ops_assert_open_day`. The operations migration supplies both. Roll out the complete set before enabling the professional workspace.
- Replaced deployed functions retain their identities: `bite_quote_menu_options_v2(uuid,jsonb)`, the purchase-stock and purchase-edit triggers, `owner_close_employee_salary_month` with its existing arguments/default note, the salary-payment trigger, `private.bite_guard_restaurant_staff()`, and `private.append_owner_support_event()`. The support attachment migration intentionally supersedes the earlier support-thread function while retaining its API and Admin history.
- The weekday-hours migration checks exact anchors in existing deployed checkout/scheduling/storefront definitions before changing them. It preserves their other code and ACLs and fails the transaction if an expected contract is absent. The hotel migration now has an explicit transaction wrapper.
- New operations business rows are in the private schema with direct authenticated writes revoked. Public command functions check the actual property/outlet, role, capability and entry permission. Replay identity checks actor, scope, action and full payload. Permission-sensitive writes recheck after the property lock.
- Restaurant property-bearing request/event/issue/refund/room-snapshot reads now additionally require active membership in the stored property and its matching outlet; restaurant membership alone is insufficient for those new tables. The restaurant agent added a regression for retained restaurant Owner plus revoked property membership.
- The additive legacy cash migration preserves both old closing snapshots, records a reviewed release, updates the inventoried legacy lock consumers to effective lock state and requires versioned replacement closings. Its 47-check suite passes for both deployed legacy functions and the repository serialization variant.
- The delivery-zone adapter delegates to existing canonical PIN-zone save/delete functions, retains both property/outlet Owner checks and locks, and adds exact replay plus expected-version checks. Its new CI suite is recorded separately by the root integration task.
- Hotel/restaurant/operations integration has been run with the real hospitality chain and deployed `room_pos` functions: one room order, one folio charge and one recipe movement; replay is singular; a forced recipe failure rolls the entire transaction back. See `scripts/owner_pro_room_integration_pg_test.cjs`.

## Direct financial reads

RPC projection alone was insufficient. The operations migration adds `owner_ops_finance_boundary` as a restrictive authenticated SELECT policy on `order_financials`, `restaurant_settlements`, `restaurant_supplier_payments`, and `restaurant_suppliers`. The first three require reporting access; the supplier directory requires inventory access. Existing permissive membership policies must also pass.

The isolated operations suite now checks direct SELECT, not only RPC output: a configured property cashier sees no rows in all four tables; an inventory-only manager sees the supplier directory but no financial/settlement/payment rows. Platform Admin access is retained. Existing independent restaurant memberships with no property membership, and restaurant Owner authority, retain the legacy semantics of `private.bite_restaurant_staff_can`. This is a deliberate compatibility boundary, not universal removal of legacy finance access. Customer public-menu and service-only paid-payment contracts are unchanged.

Reporting-denied online order operators must use the restaurant module's minimal operational payment signal instead of raw `order_financials`; the final restaurant change is reviewed/tested in its own suite. Operational order amount is already available from the canonical order row. Commission, provider fee and settlement fields remain denied.

## Accounting behavior

Timestamped hotel/online/POS events use the 11:00 Asia/Kolkata business-day boundary. Date-only payments, refunds, expenses, attendance and selected manual accounting entries retain their explicit dates. The core supplies `A.businessDay` for financial defaults and `A.today` for calendar dates; operations uses business day for cash/report defaults and calendar day for attendance.

Online food sales use the immutable `order_financials.commissionable_food_value`, excluding delivery, tax and tips. Provider customer collections/refunds are separate from restaurant cash. Existing POS net sales retain the canonical original-order attribution of cancelled sale amounts, while actual refund outflow uses its accounting date. Reports therefore are not a new accrual, statutory or tax ledger.

## Exact production-readiness limits

1. **Production drift and recovery remain unverified.** Before application, compare current catalog/function definitions and migration history with the captured inventory, confirm backup/PITR and recovery procedure, and run the final integrated CI. No remote migration, pilot flag, provider configuration, or paid plan activation has been performed here.
2. **Isolated fixtures are meaningful but not a complete production clone.** They use sanitized schema and actual critical functions/triggers with synthetic actors/records. They do not prove every unrelated production trigger, Storage HTTP service behavior, provider response, large-data performance, or all legacy consumers.
3. **Volume limits are explicit.** Operations accounting/customer projections reject oversized 25,000-record reads rather than silently truncating totals. Support/subscription listings retain counts for their bounded projections. Larger historical paging requires a separate production-volume check.

The rollout should remain on the legacy presentation until the final CI and these release conditions are satisfied. Test records are synthetic and must not be copied into production.
