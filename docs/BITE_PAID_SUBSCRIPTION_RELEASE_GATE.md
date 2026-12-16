# BITE paid subscription production release gate

## Current production evidence (29 November 2026)

- Paid ledger migration: recorded by Supabase as 20261129173758; repository source is supabase/migrations/20261129163630_paid_subscription_ledger.sql.
- Attempt lookup: 20261129175453, source docs/sql/paid_subscription_attempt_lookup_staging.sql.
- Checkout and frozen billing contact: 20261129175639, source docs/sql/paid_subscription_checkout_staging.sql.
- Status and recovery: 20261129175642, source docs/sql/paid_subscription_status_staging.sql.
- Production Edge functions bite-paid-subscription-checkout and bite-paid-subscription-verify are deployed, JWT verification enabled.
- All six offer sale flags are false. No paid attempts or receipts existed at the last read-only audit.
- The private subscription tables intentionally deny direct client access; service-only RPCs mediate access.
- Do not replay the SQL listed above against the linked production project. Reconcile migration filenames/history with a dedicated tested migration repair before using db push; never blindly replay a staging proposal.

## Release sequence (fail closed)

1. Exact-head Bite QA and isolated Supabase QA must pass for the Owner checkout and reconciliation changes. No bypass of failed browser tests.
2. Rehearse the reconciliation SQL and worker against disposable data: verify signature rejection, stale signature rejection, queue bounds, backoff and terminal receipt handling. Confirm no network calls in SQL tests.
3. Apply reviewed reconciliation migration, deploy its Edge function and verify scheduler authentication. The function requires a fresh, signed server dispatch; it must not expose secrets, create provider orders or issue charges. Configure a narrowly scoped scheduled dispatch only after a successful signed dry run.
4. Check dedicated subscription gateway configuration through the signed worker response (boolean presence only). A configured key pair does not establish that the merchant account, settlement destination, domain whitelist or live gateway permissions are correct. Verify those in the Cashfree merchant dashboard. Never put secrets in GitHub, browser storage, chat, or SQL logs.
5. Rehearse a real Owner browser checkout on a controlled property. Ensure the displayed final amount matches the order and verify success, failure, interrupted checkout, pending payment, repeat verification, receipts and paid entitlements. Do not make test charges without the paying user's explicit checkout action.
6. Confirm trial-to-paid transition, renewal/expiry and room/POS allowance behavior, as well as recovery of missing/unresolved provider orders and ownership changes. An unknown provider response must not close a payable order or grant entitlements. Document manual review and support escalation.
7. Only after acceptance, enable the dedicated environment sales switch and approved catalog offers for the controlled launch. Verify real settlement and reconciliation; expand to general availability only when pilot acceptance succeeds.

## Rollback

Pause new paid offer sales and disable the dedicated sales switch; leave verified receipts, active plans, customer food-order payments and recovery/reconciliation intact. Never delete receipt or attempt rows to unblock checkout. Reconcile existing provider payments first.

## Current blocker

The connected tools cannot directly configure Cashfree live Edge secrets or confirm merchant dashboard status. The signed readiness probe requires tested reconciliation deployment. The production payment flow is not yet commercially live.

## Website First — production Pages compatibility candidate

The subscription checkout and verification APIs must retain the existing Owner JWT,
property pilot allowlist, server quote, provider verification and receipt rules.
Use the same verified Pages-origin configuration as the existing Owner APIs, never a
wildcard and never request JSON to select an allowed origin. Keep the legacy host
and authenticated non-browser path unchanged. An exact Pages host can read subscription
status and verify an existing attempt without enabling new purchases.
The new `BITE_SUBSCRIPTION_PAGES_SALES_ENABLED` flag is absent/false by default and
must be true **in addition to** the original live sales switch and dedicated gateway
credentials before a Pages checkout may be prepared. This is a host-specific rollout
hold, not an authentication boundary and not a substitute for the property allowlist.
Do not enable it based on a successful mock test or an already-indexed website.

Before setting that flag: verify provider merchant configuration/allowed domain,
valid pilot billing contact and explicit Owner acceptance of a real payment via
normal Cashfree checkout. Obtain the release gates above for the exact reviewed
candidate, preserve the existing hotel operations and discard no financial history.
Rollback: disable the new host flag, preserve verification/reconciliation and the
legacy host. No change to customer food checkout gates or existing offer prices.
