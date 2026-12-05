# Owner Professional operations implementation

The operations module retains the approved 19 route IDs, 66 action IDs and 35 form IDs. Its display markup comes from the immutable reference; seeded balances, sample people, browser business persistence and browser ledger posting have been removed. Every write uses the authenticated `owner_operations_command` RPC and a request UUID. Every refreshed screen uses `owner_operations_workspace`. A failed refresh after confirmed save remains visibly distinct from an unconfirmed write.

## Canonical sources and new contracts

| Workflow | Source and invariant |
| --- | --- |
| Daily Book / reports | Final hotel invoices once; standalone POS and verified online food value once; online uses `commissionable_food_value` (food subtotal less restaurant-funded discount), excludes delivery/tax/tips, and does not turn provider payments/refunds into restaurant cash; room-linked POS excluded from separate sale. Canonical cashbook and hotel receipts provide money movement. Deposits and deposit application stay separate from revenue. Timestamped events use 11:00 Asia/Kolkata; explicit accounting dates retain the selected date. Provider payout evidence is a separate settlement source. |
| Expenses | New payable bill creates no cash. Each confirmed partial payment allocates one actual `restaurant_expenses` or `bite_property_expenses` row. Allocation blocks later edits/deletion of its money/date/source. Original paid expenses remain readable. Private receipt uploads use scoped object paths and short-lived signed URLs. |
| Purchase receiving | New deferred purchase headers do not invoke legacy full stock posting. Each receipt locks the bill/lines and compares received-to-date, then posts only accepted quantity. Old full-receipt behavior is retained. Received/paid deferred invoices and lines cannot be edited through legacy paths. |
| Supplier payment | Existing owner-only canonical payment RPC and balance cap; no additional cashbook write. Service expense allocations appear in the same supplier view. |
| Stock count / waste | Item row lock, expected quantity check, positive quantity rules, immutable movement, source/reason audit. No negative stock. |
| Recipes | Immutable per-source ingredient snapshot. One use per canonical order, room quote snapshot supported. All ingredients are checked before any use. Shortage records blocked review; inventory OFF records skipped use with no automatic catch-up. A private transaction-bound marker authorizes exact automatic stock movements for a valid POS actor without granting general stock edit rights. Forged GUCs and markers are denied. Refunds do not automatically return prepared ingredients. |
| Attendance / leave | Employee lock, stale correction check, reason history, working-attendance / approved-leave conflict checks. Cancellation retains the original leave and review history. No automatic salary deductions. |
| Payroll | Persisted draft and line review; existing canonical monthly approval and payment cap. Approval creates no cash. Before any Salary/Bonus payment, recall appends events and supersedes active approval, clears line reviews and permits reapproval. Original approvals remain stored; direct legacy reads see effective approvals only. |
| Cash closing | Source hash, explicit opening/count/variance review, immutable snapshot and shared transaction guard. Owner reopen keeps old snapshot and reason, supersedes its active lock and permits a new closing version. Legacy cashbook/property snapshots can also be released by a scoped Owner review through the additive legacy-reopen migration; a linked, versioned new close is required. The original snapshots remain unchanged. |
| Settlement | Owner observation/mismatch is a separate annotation. No provider payment/settlement status or payout amount is mutated. |

## Permissions and scope

The server checks an active property member, explicit property-to-outlet association and the actual restaurant role. Supplier payments and salary approval/payment require restaurant Owner. Stock and staff entry require their explicit property entry permissions. Reporting permission alone does not grant those writes. Restrictive SELECT policies intersect existing finance policies without broadening standalone restaurant or platform-admin access. Permission-sensitive commands serialize with the property row lock used by permission changes.

The four authoritative surfaces for review are:

- `assets/owner-pro-operations.js` and `.css`
- `supabase/migrations/20261130022055_owner_professional_operations.sql`
- `docs/owner-professional/operations-coverage.json`
- `docs/owner-professional/operations-test-evidence.json`

## Validation evidence

`node scripts/owner_pro_operations_pg_test.cjs` requires an isolated PostgreSQL connection and the `pg` module (standard PG environment variables; `BITE_QA_PG_MODULE` can select an installed module). It refuses to run without `BITE_QA_PG_MODULE` or `BITE_ALLOW_DISPOSABLE_PG=1`. It creates and resets only a validated `bite_pro_` database (`bite_pro_operations` by default), quotes the database identifier, and never uses arbitrary `PGDATABASE` as the reset target. It uses sanitized deployed-schema fixtures and actual canonical functions/critical triggers, then applies this migration. It tests concurrent partial receipt, replay/mismatch, negative/stale stock, expense and supplier payment caps, actor/tenant denial, recipe cashier delegation and forgery/rollback, attendance/leave, salary recall/reapproval/payment, settlement separation, closing/reopen/reclose, 11AM boundary and one audit per request. No production connection is used.

`node scripts/owner_pro_operations_ui_test.cjs` verifies route/action/form counts, all route renderers, 30 detail/editor dialogs, and empty/loading states using synthetic PostgreSQL output. It does not start a browser or server. `scripts/fixtures/owner_pro_operations_data.json` is explicitly synthetic and is available for the integrated visual review.

The SQL tests do not establish production migration readiness, backup recovery, HTTP Storage behavior, email/provider delivery, or real-money readiness. No remote database changes were performed. The coordinated legacy closing migration has its own two-configuration regression evidence. Production drift, recovery readiness and data-volume limits remain explicit rollout conditions.

## Legacy closing parity integration

`20261130030647_owner_professional_legacy_cash_reopen.sql` releases reviewed legacy restaurant and property locks through `legacy_cash_reopen` in the existing operation request journal. The professional cash dialog shows all affected immutable source snapshots, requires a reason and explicit review, and only offers the action when the server confirms Owner authority over every affected outlet. Reclosing passes `legacyReopenId`, `sourceHash` and `expectedClosingVersion` from the reviewed workspace. The server rejects an old review after another close/reopen cycle even when the underlying totals did not change. The original source snapshots remain stored; a new closing version is linked to their release. `scripts/owner_pro_legacy_cash_pg_test.cjs` passed 47 checks each against the inventoried deployed closing functions and the repository serialization variant, including source guards, forgery resistance, replay, concurrent races and versioned reclose. See `legacy-cash-test-evidence.json`. The operations UI test exercises both the multi-source review and exact reclose version payload.
