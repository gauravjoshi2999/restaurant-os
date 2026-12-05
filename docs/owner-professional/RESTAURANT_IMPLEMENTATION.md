# Restaurant / POS production integration

## Presentation and scope

`assets/owner-pro-restaurant.js` registers the restaurant module inside the existing authenticated Owner application. Its CSS is in `assets/owner-pro-restaurant.css` and is isolated by the shared ShadowRoot. The fifteen approved routes retain the reference layouts, controls, responsive grids, dialog structure and mobile bill review flow. No runtime sample seed, browser business ledger, role simulation, fixed delivery code, fake paid order or bank-transfer simulation remains.

Reference HTML SHA256: `52b67593964e882809486132a6d906211de18e0cb67c65385581ff017097176b`. The route/action/form inventory is in `restaurant-coverage.json`; all 54 reference action IDs and 21 form IDs remain registered. Additional actions expose existing pre-payment confirmations, separate customer cancellation/complaint requests, real delivery handoff links and an explicit public-review publication step. There are now 63 registered action IDs and 22 form IDs; the reference IDs remain unchanged.

All reads use the authenticated property/outlet scope and reject superseded scope responses. Detail requests include their exact order ID even outside the current date filter. Receipt and refund reads also include current-period records whose original order is older, so a late receipt is not omitted. Stable ordering and bounded pagination avoid presenting silently truncated reports. An excessive date range produces an explicit error.

The QA-only production-shaped fixture is `scripts/fixtures/owner_pro_restaurant_data.json`. It includes read-RPC responses and mutation mock contracts for the shared browser harness. It is never imported by the production module. Room target identifiers match the hotel fixture's active rooms 102 and 103.

## Canonical writes and financial invariants

The additive contract is `20261130021937_owner_professional_restaurant.sql`.

| Workflow | Canonical integration and invariant |
| --- | --- |
| Quote / item configuration | Menu IDs, variants, arbitrary option-group minimum/maximum choices, notes and quantities are validated and priced on the server. Final issue requires the reviewed quote token. |
| Cash, UPI, card, split, credit | One original `orders` row, immutable priced `order_items`, canonical financial snapshot and separate actual receipt rows in one transaction. Exact two-decimal amounts are checked before rounding; excess payment and customerless debt are rejected. No extra browser or manual Khata debit is created. |
| POS status | Owner-confirmed counter bills follow existing legal status transitions. Staff-created bills retain canonical `Received` status; status authority is not bypassed. |
| Held bills | Existing cloud draft rows gain versioned held/issued/void/merged states. Split conserves quantities and every discount paise. Move and merge lock actual tables and explicit destination versions. Closed draft history cannot be overwritten or deleted. |
| Room charge | `bite_owner_room_issue_v1` server-prices options, then calls the original `bite_property_command(...,'room_pos',...)`. That command alone creates the original sale, one hotel food entry and applicable room-service task. An immutable option snapshot preserves menu source identity. No POS receipt or duplicate folio charge is created. |
| Ingredient use | The guarded `private.owner_consume_recipe_order(order_id,actor_id)` hook runs in the issuing transaction after actual source lines/snapshot exist. Replay cannot consume twice. The operations module defines shortage, disabled-module and permission behavior. No client stock write or automatic refund restocking is added. |
| Refund | A real request is separate from Owner approval. Approval records money already returned, method/date/reference, bounded refundable amount and canonical cancelled-sale amount. Existing closed-day, room-source and refund guards remain authoritative. It never sends money. |
| Menu / add-ons | Atomic menu/category/serving/group/link edits and independent channel flags use actual canonical tables. Revisions reject stale editors. Existing dietary types and unrelated required option groups are preserved. Historical receipts are not repriced. |
| Photos | A real local file is checked and previewed, then separately uploaded/published after rights confirmation. Photo failure does not falsely undo a saved menu edit. Scoped revision checks and explicit uncertain-result handling prevent a false publish success. |
| Online order | Existing customer confirmation and verified-provider pipeline remain the only sources of actual online orders. Owner accept/ETA, ready, cancellation and handover use guarded transitions and expected status. Delivery completion still requires the real customer OTP workflow. |
| Reviews | Draft save is private. Public publication is a separate explicit confirmation through the existing response RPC. Saving a draft does not publish or send a message. |

Every new additive business command uses a stable request identity with actor/property/outlet/payload matching. Existing decision RPCs retain their original row-lock and current-state guards. A changed payload cannot reuse an old identity. Requests, results and events are persisted on the server. New property-bearing read policies require both active property membership and the matching outlet association, even if a legacy restaurant Owner permission helper independently returns true. Revoked membership also blocks request replay.

The complete quote remains tax-neutral beyond existing menu prices. No reference percentage is applied as invented restaurant GST; hotel incidental tax settings are not repurposed. Unknown source prices remain unknown rather than silently becoming zero.

## Reports and operational visibility

Timestamped sale and provider events use the canonical 11 AM Asia/Kolkata business-day boundary. Receipt displays retain their actual calendar date. Explicit `payment_date` and `refund_date` fields remain the entered dates.

POS sale and actual collections are separate. A canonical cancelled-sale amount is a dated adjustment; its money refund is a separate outflow. Room food is a POS sale with a hotel balance transfer, not a second sale or a POS collection. Customer debt shown on an original receipt is distinguished from the current aggregate customer account.

Online food sales use `commissionable_food_value`, or the known `food_subtotal - restaurant_discount` basis. Customer provider collections use `customer_payable_amount`, which may include delivery/tax and both discount sponsors. The report explicitly does not label these collections as restaurant settlement. Provider refunds remain separate; their food component is not guessed without an allocation source. An unknown food-sale basis suppresses a supposedly complete total and shows an explanation.

`bite_owner_order_signals_v1` exposes only `{order_id,payment_confirmed}` to scoped order staff. It mirrors the actual paid-only accept guard, and does not grant access to commission, provider fees or settlement rows. Full financial SELECT remains subject to its existing reporting policy.

The deployed canonical order-status guards still restrict transitions to the assigned restaurant Owner. This integration preserves that boundary: staff with order-read permission can see the operational queue, while Owner actions require Owner authority. Granting staff status-transition authority would require a deliberate additional policy change; it is not inferred from the preview's role model.

The module's `notices()` is a pure projection of permitted loaded paid incoming orders and Pending customer cancellation/complaint requests. It supplies stable links to the exact order or request and creates no notification, push event or external message.

## Retained customer cancellation and complaint workflow

The existing `restaurant_customer_order_requests` flow is independent of the pre-payment confirmation queue and provider refund review. The professional Orders page now has its own pending/history/type filters and refresh control, while Order detail shows its exact requests and previously recorded responses. Requests are read with the current restaurant scope; the loader also retrieves exact source order IDs outside the selected date range, including older completed orders with complaints. The UI escapes customer text and never treats a missing source order as permission to approve a cancellation.

Pending cancellation requests can be approved or rejected only by the actual restaurant Owner. Pending complaints can be resolved or rejected by the actual restaurant Owner or Manager. These checks run again at form submission against current membership and scope. Approval is offered only while the known order is Accepted, Preparing or Ready; the server repeats its authoritative status check under lock. Responses are trimmed and must contain 3–500 characters.

The only decision write is the existing `respond_customer_order_request(p_request_id,p_decision,p_response)` from `supabase/20261108071820_bite_owner_only_cancellation_decisions.sql`. The module waits for a literal confirmed `true`, then reloads canonical records. It does not directly update the request/order tables, mark a provider refund successful, or close the dialog after an unconfirmed/error response. Existing native cancellation alerts continue to use the existing dispatcher; the new view provides the missing review surface.

The six focused runtime tests cover older source/tenant reads, exact response parameters, Owner-only cancellation including rejection, Manager complaint resolution, invalid decisions/reply lengths, changed order status, already-handled requests, revoked role/scope, and failure without an optimistic success state. The QA-only fixture includes one explicitly synthetic pending cancellation so the panel is reviewable without production data.

## Public QR and weekly schedule

Public QR remains menu-only. The Owner preview links to the existing permanent public menu and printable QR card. `menu-qr.html` uses `bite_public_menu_v1(...,'qr')`; only a genuinely missing RPC falls back during migration rollout. Other errors are surfaced. Public direct menu/option reads and trusted online quotes also enforce online channel eligibility, so hiding a room-only item is not merely a frontend filter.

`20261130024641_owner_professional_weekday_hours.sql` adds `restaurants.owner_open_weekdays`, a validated ISO weekday array: Monday 1 through Sunday 7, default all days. An empty array means closed every day. The after-midnight segment of overnight service belongs to the weekday on which that interval opened.

The migration verifies exact source anchors before extending the existing live checkout, scheduled-delivery validation and server-only priced candidate. If an expected function has changed shape, the migration fails rather than leaving an unenforced setting. Existing payment/finalization code is untouched. The public storefront exposes the weekday array; discovery, future slots, closing-soon notices and live cart refresh use the same semantics without changing the Customer layout. The settings module owns the explicit closed-all confirmation.

## Verification and remaining rollout boundary

The focused Node command passes **66/66 tests**, including fifteen restaurant runtime tests, five weekday tests, and existing public hours, scheduled-delivery, restaurant-context, QR, customer cancellation/refund presentation and native cancellation-alert regressions:

```sh
node --test scripts/owner_pro_restaurant.test.cjs scripts/owner_pro_weekday_hours.test.cjs scripts/customer_restaurant_hours_live.test.cjs scripts/customer_scheduled_delivery.test.cjs scripts/customer_restaurant_experience.test.cjs scripts/menu_qr_view_only.test.cjs scripts/customer_refund_cancellation_alerts.test.cjs scripts/owner_cancellation_fcm.test.cjs
```

`scripts/owner_pro_restaurant_pg_test.cjs` passes **21 grouped acceptance checks on isolated PostgreSQL 17.11**. It covers exact split/partial tender, replay and concurrency, stale prices, actual status guards, held split/move/merge/void, menu/table revision branches, anonymous channel restrictions, bounded refund approval, paid-order signals without finance exposure, private drafts, revoked property membership, real cashbook-close serialization/rollback, and weekly boundary checks through the original checkout functions.

The standalone PG runner uses the `*_pg_test.cjs` suffix so the ordinary Node test glob does not execute a database suite unintentionally. Run it only against an explicitly provisioned disposable database. The local isolated wrapper starts the database and runner within the same process network environment; CI supplies its own PostgreSQL service.

Fixture boundaries are explicit: the restaurant suite uses synthetic support tables plus actual deployed POS/payment/refund/status guards and exact repository checkout-hour function bodies. Its minimal financial-snapshot helper is a fixture, and its recipe probe tests transaction rollback rather than ingredient calculations. The separate `scripts/owner_pro_room_integration_pg_test.cjs` uses the actual hospitality chain, live canonical POS/snapshot functions and actual operations recipe implementation; its **9 groups passed** for room issue, source/folio/task uniqueness, no receipt/Khata duplication, immutable options, replay, wrong property, closed stay and recipe-failure rollback. The operations suite independently covers stock calculation and its staff marker guards.

No production database migration, payment, refund, public review publication or photo upload was executed during implementation. The shared browser/visual audit and whole-repository regression are coordinated by the root implementation owner. Feature flags are checked against the installed database contract; new commands do not masquerade as available before their migration exists.
