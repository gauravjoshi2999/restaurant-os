# BITE Owner Professional

This branch implements the user-approved Owner reference **inside the existing authenticated BITE application**. The immutable reference and the pre-implementation traceability inventories are retained under `qa/reference/` and `docs/owner-professional/inventory/`. Those directories are excluded from the public build.

See `REVIEW_STATUS.md` for local evidence and the user's explicit public-payload publication authorization. Production release remains subject to `RELEASE_GATES.md`.

## What changes

The new Owner workspace uses the approved header, four-card home, navigation, typography, colors, responsive layouts, detail pages, forms and dialogs. It mounts in a ShadowRoot under `#mainApp`, preserving the existing login, property selection, outlet memberships and other applications.

Hotel, restaurant/POS, accounts, stock, staff, settings, support and subscriptions use scoped server reads and mutations. The browser does not hold a business ledger, decide that a provider payment succeeded, create sample business records, or grant itself a role.

### Runtime modules

| Module | Responsibilities |
| --- | --- |
| `owner-pro-core.js` | Authenticated lifecycle, permission checks, stale-scope rejection, request identity, duplicate-submit guard, route/data caching, dialogs, printing and safe CSV output |
| `owner-pro-shell.js` / `owner-pro-settings.js` | Exact shell and settings presentation; property configuration, real staff access, notifications, private support, approved identity requests, catalog, verified paid status and history |
| `owner-pro-hotel.js` | Room board, check-in, family stays, reservation/day-use, guest records and private documents, folios, allocations, payments, checkout, historical records and housekeeping |
| `owner-pro-restaurant.js` | Menu/options/channels, priced POS, split/partial tender, held bills, tables, room posting, online operations, refunds, review drafts, QR and reports |
| `owner-pro-device.js` | Existing native phone-notification settings, aggregate health and explicit test review with scoped continuations |
| `owner-pro-operations.js` | Daily Book, expenses, Khata, supplier/purchase/receiving, inventory/recipes/wastage, staff/attendance/leave/payroll, settlements and cash closing |

The retained reference contains **77 routes, 247 action keys and 91 form handlers**. Actual production adapters add controls where the real backend requires additional review, identity or permission distinctions. Detailed coverage lives in the domain reports; the reference count alone is not a completion claim.

## Important behavior

- Request metadata contains only a scoped UUID and payload fingerprint. Unknown transport results retain the same retry identity. Confirmed database results are distinct from a later failed refresh.
- Session, property, outlet and permission changes invalidate pending callbacks. This check occurs before sending requests and before opening a provider checkout, as well as after responses.
- Amounts in the presentation use integer paise. Existing hotel/database contracts that expect numeric rupees receive an explicit conversion. Restaurant tax is not inferred from hotel incidental tax.
- Timestamped accounting uses the 11 AM Asia/Kolkata boundary. Explicit date-only payments, refunds and manual entries preserve their chosen accounting date; guest dates and attendance remain calendar dates.
- A room-service sale retains one source POS order and one folio charge. It does not create a second cash collection or customer-credit row. Recipe consumption participates in that same transaction.
- Purchase creation and goods receiving are separate. Only received quantities increase stock. Payment, payroll approval and cash outflow remain separate facts.
- Private guest documents and support screenshots use protected storage. Property logos use their own public branding bucket. Private documents are never copied into the branding bucket.
- Paid subscriptions continue to use the existing production Edge Functions and `sales_available` checks. A browser completion callback cannot activate a plan. No real payment was used for QA.

## Presentation rollout

Production defaults to the existing presentation. The new presentation requires the server-owned `bite_property_ui_preferences.owner_workspace = 'professional'` for the selected property. Authenticated clients cannot enable that flag directly. A query parameter enables synthetic local QA only on loopback hosts.

Enabling the presentation is **not** an authorization grant. Every database command still enforces current property/outlet membership, capability, role and permission. All required migrations must be applied and verified before enabling any pilot.

No production schema, pilot flag, provider setting, paid plan or live business record was changed while preparing this branch.

## Verification and evidence

- Existing Node regression suite plus focused new core/domain/support tests.
- Disposable PostgreSQL 17 semantic and concurrency suites for hotel, restaurant, operations, settings/support, and the combined real room-POS-recipe path.
- Managed-browser review of all 77 routes at 320, 360, 390, 430, 768, 820, 1024, 1280, 1440 and 1600 pixels. The initial recorded run produced 770 route renders with no page render errors or content overflow.
- GitHub CI runs the browser suite against the exact checked-out commit and uploads screenshots plus `browser-evidence.json`. It separately runs each disposable PostgreSQL suite.
- `MIGRATION_COMPATIBILITY_REVIEW.md` records database compatibility findings and remaining release gates. The domain implementation documents distinguish delivered behavior from preserved authority boundaries and unresolved limitations.

Synthetic browser fixtures test rendering and UI wiring. They do not prove live authentication, Storage HTTP behavior, provider processing, or production deployment. PostgreSQL suites test actual critical functions and triggers with synthetic identities. A successful local build or a GitHub commit is not a production rollout.

## Local review

```sh
python scripts/check_frontend.py
python scripts/check_owner_structure.py
node --test scripts/*.test.cjs
python scripts/build_static_site.py
python scripts/build_owner_pro_browser_qa.py /workspace/sites/bite-owner-professional-qa
sites-preview start /workspace/sites/bite-owner-professional-qa
```

Use the URL returned by the managed preview for local CUA inspection. Browser fixtures never connect to the production database and block writes. The standalone PostgreSQL runners require explicit disposable opt-in and reset only validated `bite_pro_…` test databases. Do not point them at production.

## Release gate

Before a production pilot: resolve remaining compatibility findings; pass exact-commit CI; run the full migration set and authenticated end-to-end checks in an isolated Supabase environment; verify the production backup/restore capability; and record the specific pilot property plus the deployed frontend SHA. Keep rollout scoped to that pilot until its real workflows have been accepted.
