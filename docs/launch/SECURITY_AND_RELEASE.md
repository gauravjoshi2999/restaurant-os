# Security, release and recovery

## Boundaries

- Public key only in browser; service/payment secrets remain in trusted function environment.
- New tables enable RLS and explicitly revoke hosted default API write grants before granting the intended operations.
- Customer records use exact auth identity; Owner records use restaurant membership. Platform Admin cannot inherit operational Owner access through a legacy membership.
- Coupon management, customer status, refund decisions and metrics use guarded RPCs. Service-only activation/refund/maintenance functions revoke anon/authenticated execution.
- Provider amount/currency/reference checks, stable IDs, signed callbacks and atomic finalization remain authoritative. SDK/redirect text does not mark a payment paid.
- New control changes include restricted before/after audit records. Private upload path ownership, raster MIME restrictions and immutable UUID filenames are enforced; no broad upsert policy is granted.
- Prior security advisor warnings and disabled leaked-password protection are recorded in the earlier deep QA report. This release does not certify every historical SECURITY DEFINER function, actual backup restoration or all Auth settings.

## Website technical review for a solo founder

Effective 16 December 2026 by the founder's instruction, ChatGPT or Codex may perform BITE's internal website code review. This replaces the earlier requirement for a separate human technical reviewer for this step only. Record the reviewed commit, comparison base, scope, findings, limits and test evidence in a clearly labelled AI review comment. Reuse unchanged evidence and review affected changes if the head or base moves. Keep blocking findings open until resolved and verified.

The comment does not count as a GitHub approval, a person's signature or permission to release. Keep all applicable repository rules, protected environments, signing controls, owner authorization, distinct Owner and Admin listing decisions, private recovery, financial safeguards, live acceptance and rollback requirements. No AI may act as an independent approver where a separate person is required.

## Approval and release sequence

The owner's execution brief requires explicit approval before production deployment, destructive changes, real financial edits, charges/refunds/payouts, external messages or public legal claims. This branch is prepared for review; do not treat a passing PR as deployment approval.

After the exact release is approved:
1. Confirm a recoverable Supabase backup/snapshot and the retention/restore procedure; perform the restore drill in an approved isolated environment. No production stress test or paid development branch is implicitly authorized.
2. Review/apply only `supabase/migrations/20261109201541_bite_launch_completion.sql`. It is additive; preserve old tables/history and do not replay unrelated prototype SQL. Record the actual migration version.
3. Deploy JWT-protected `bite-live-create-session`, `bite-live-verify-checkout`, `bite-cashfree-operations`, `bite-assets`. Existing signed webhook remains signature-protected. Deploy `bite-order-maintenance` with custom-secret authentication and JWT verification disabled only for this scheduler endpoint.
4. Keep `BITE_PROVIDER_REFUNDS_ENABLED` and `BITE_MAINTENANCE_ENABLED` unset/false. Create the two restricted upload buckets through the Admin Storage API action; test own/foreign access and signed downloads using authorized test records. Do not upload real identity/bank documents for a test.
5. Complete PR QA, merge the approved commit, and verify the new main QA and Pages run use the exact resulting commit. The deployment workflow refuses a failed/unverified main commit and publishes `dist/site`, excluding SQL, tests, docs and fixture pages.
6. Complete Customer → Owner → Admin acceptance using dedicated authorized test accounts and sandbox payments. The current UI fixture transport is not that acceptance.
7. Test real Auth recovery delivery and approved merchant/provider integrations without sharing credentials in chat. A user controls credential entry and consequential financial actions.
8. Only enable a maintenance schedule after separate operational approval, secret configuration and a healthy heartbeat. Admin enabling the five-minute deadline then applies only to future paid orders. Refund review is still separate from actual provider execution.

## Scheduler setup after approval

Use the documented [Supabase schedule-functions workflow](https://supabase.com/docs/guides/functions/schedule-functions) with Cron/pg_net and Vault, or an approved trusted HTTPS scheduler. Run once per minute. Keep the maintenance URL and random bearer secret in trusted configuration/Vault; never commit the token or put it in the public client. Call only `POST /functions/v1/bite-order-maintenance` with the dedicated secret. Confirm `last_maintenance_at` before enabling deadlines. The worker bounds provider lookups, never treats a timeout/404/PAID response as expired, and never issues a refund or payout.

## Rollback

- Frontend/Edge rollback: restore the previous verified runtime source and functions; retain the new additive schema/data. Disable maintenance and new checkout entrypoints if a critical defect appears.
- Do not drop coupon, refund, audit or provider-evidence tables after use. Do not undo a provider-confirmed refund by reversing a database migration. Financial/provider reconciliation is a separate approved incident process.
- Record the failing commit, affected provider/order reference, actual impact and corrective commit. No secrets/OTP/private contact data in public incidents or logs.
- The full code tree and deployment commit must agree. Manual redeployment accepts only an approved full SHA with successful main QA.

## Authentication setup

The browser SDK is pinned to the registry version checked for this release. Existing email/password and recovery-session flows remain. Supabase documents its built-in sender as development-oriented and restricted; production recovery needs a verified sender/custom SMTP and allowed redirect URLs. Do not disable confirmation or change a user's password as a workaround. Configure credentials in the provider dashboard, test one delivered reset in a user-controlled account, expired links and session recovery, then record the result.

References: [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [password recovery](https://supabase.com/docs/guides/auth/passwords), [Storage access control](https://supabase.com/docs/guides/storage/security/access-control), [private/public buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals).

## P139 sandbox-only acceptance — 3 December 2026

Observed hosted sandbox Edge inventory: smoke-test v8, check-status v7, draft-checkout v9, verify-draft v8, test-webhook v8. Read-only catalog: sandbox draft statuses pending/Awaiting Payment (1), sandbox_paid/Received (1), sandbox_paid/Completed (1); historical DB state, not a new provider test. Existing create_bite_sandbox_order_draft RPC denies anon and grants authenticated. Do not invoke legacy cashfree-test-create-order for acceptance: its source reads real orders/customer contact details; its provider is sandbox but that is not a synthetic data boundary.

- Use a dedicated approved test Customer account, a separate browser profile and an approved synthetic pickup restaurant/item. Open https://gauravjoshi2999.github.io/restaurant-os/customer.html?sandbox_checkout=1 ; confirm Test mode before any submission. Do not submit against real orders or enter real delivery details. Never use real card/UPI credentials. Do not clear a pending live checkout as a test shortcut.
- First cancel the sandbox SDK or exercise a provider test failure, then verify the original draft remains unconfirmed. Use the same draft to check pending status. With a provider-supported test instrument, complete a successful sandbox payment. Confirm exact provider sandbox order ID/amount/currency, trusted verification and exactly one sandbox draft; verify the isolated Owner queue and no live order/financial entry or stock mutation. Check replay and foreign test-user denial. Keep evidence privately, never tokens, payment sessions or customer identifiers in the public repo.
- For payment/refund callback and settlement acceptance use authorized Cashfree Test dashboard/provider test tooling separately; do not use the live bite-cashfree-operations endpoint for a sandbox refund. No actual merchant-bank settlement is certified by sandbox alone. Record each expected/observed outcome, environment, release and operator. If credentials or test access fail, stop and record the specific blocker.
- The previously unversioned-at-canonical-path deployed draft-checkout v9 source is now retained as a reviewed candidate in this branch, with strict draft UUID, provider reference/currency/amount/session checks, bounded provider wait and conditional pending persistence with error/row verification. If state persistence fails or concurrent verification has already made the draft paid, withhold session and retain the same deterministic provider reference; no regression to unpaid or pending. No production Edge deployment or actual provider call performed by this change. Mock regression tests are not P139 provider acceptance; exact CI and authenticated sandbox acceptance required.

References: https://www.cashfree.com/devstudio/preview/pg/web/checkout and the existing release/owner inputs above.


### Sandbox verification integrity follow-up (3 December 2026)

Source review found the verifier's previous `Math.abs(Number(...)-Number(...)) > tolerance` comparison could fail open for NaN. Separate payment and queue updates also left a zero-row race/partial-write path that could return verified without durable confirmation. Candidate now validates positive exact paise amounts (rejects malformed, non-finite, fractional-paise, wrong ID/currency), bounds provider GET, performs conditional atomic paid + Received update for fresh/stranded drafts, preserves later queue state, and returns verified only on matching updated/read-back canonical sandbox draft. No provider request or deployed function change. Existing sandbox-only regression expanded with malformed amounts, failed writes, zero-row races, already processed states and foreign-user denial; exact candidate CI required, P139 external provider acceptance still blocked.

### P139 strict amount and sandbox draft state follow-up
The candidate durable order matcher and sandbox session issuer previously accepted some coercible non-money JSON values and fractional paise. The sandbox pending update also did not bind the observed payable amount and Awaiting Payment fulfillment state. Tightened positive exact-paise validation; session response must correspond to the unchanged customer, original payable amount and awaiting-payment state. Added isolated regressions for malformed amounts, non-awaiting draft, amount/fulfillment races and invalid proof. No provider API version change, new provider call, production deployment, refund, payment or schema update. Exact CI and authorized provider acceptance still required; this does not certify the other legacy provider paths.

### P139 operator-observed sandbox refund reconciliation
Operator successfully paid INR 119 in the mobile sandbox, provider test dashboard showed matching payment and refund initiation, and operator reports Refunded. Production read-only observed sandbox_paid/Received with zero live financial entries. Candidate extends only sandbox draft state and retains history scope; verifier fetches exact sandbox order, refund list and (when refunds exist) unique successful payment using GET only, validates currency/IDs/paise, rejects duplicate and excessive totals, CAS-updates canonical draft without creating a refund or real ledger entry, and never automatically revives held or refunded fulfillment. Customer history automatically checks three recent non-final drafts on load/Refresh; every order can be individually checked; sandbox logo retains query. Stale evidence requires review. Existing owner preview/action paid-only filters keep held/refunded drafts out of actionable queue; fulfillment history preserved. Candidate SQL is not applied automatically; review isolated SQL/Node CI, backup/restore, deployed verifier compatibility and actual provider readback before coordinated release. No live migration, credentials, refund initiation, callback or actual settlement proof. Official provider SDK documents GET /orders/{order_id}/refunds and refund fields: https://github.com/cashfree/cashfree-pg/blob/main/docs/Refunds.md .

## P139 — terminal attempt identity validation (staged)
The durable reconciliation helper now requires each nonempty GET /payments entity to contain a unique positive Cashfree payment ID, matching order ID, INR currency, exact canonical order amount and a known unpaid state. Missing, duplicate, malformed or contradictory entities fail closed; an explicitly returned empty array still requires matching terminal order and the second fresh provider order read. Do not compare payment_amount with order_amount (discounts/fees can differ). Reference: Cashfree SDK Get Payments for an Order example https://github.com/cashfree/cashfree-pg/blob/main/docs/Payments.md and Dev Studio https://www.cashfree.com/devstudio/preview/pg/web/checkout. Current staged Edge uses 2023-08-01; actual sandbox schema/terminal-state compatibility and historical unresolved cases must be verified before release. Mock tests only, no provider request/production flag changes. Do not treat stricter fail-closed parsing as provider approval.
