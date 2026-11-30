# Owner Professional continuation — 30 November 2026

This checkpoint records published QA work and observed release prerequisites. It does not record a production release or a successful complete native Supabase integration run. The PR description carries the latest commit and run results after this checkpoint.

## Publication and verified source state

The user explicitly authorized the prepared QA scripts, schema/permission inventories and tracker update to the existing public [PR #363](https://github.com/gauravjoshi2999/restaurant-os/pull/363) in the current continuation. That resolved the earlier automatic approval rejection. Publication completed at `b3c29e543fa903be4bc57a4c7250f94e5a7c8e84`; the branch reference and complete tree were verified. No new app or repository was created.

- Production main remains `85c2161aa4976ab49e6282cc8f80f6188f294718`.
- PR #363 remains open and draft. Its subsequent published dependency correction is `e91bc4b1eaeeb5353ff548135fa9377cbc9a4e83`; this checkpoint adds the managed-default comparison correction described below.
- GitHub and Supabase connectors are authenticated. No new user login was required.
- All twelve Owner Professional production migrations remain unapplied. No pilot flag, provider configuration or real-money transaction has been changed.

## Recovered QA and actual run outcomes

Seventeen previously unpushed QA files were recovered and reviewed. They add a disposable native Supabase Auth/PostgREST/Storage/Edge integration gate, schema-only baseline, migration checksum guards, real synthetic HTTP checks and deployed-asset verification. The fixture contains no copied customer/business rows, Auth accounts, Storage objects or secret values.

The workflow keeps production providers unreachable, creates synthetic users through Auth, tests actual object bytes and permission revocation, and checks guest-document retirement ordering. It runs on a disposable GitHub Actions host; this executor has no Docker runtime.

| Check | Observed result |
| --- | --- |
| Updated full local Node regression suite | 1,413 passed; zero failed/skipped |
| Native-gate configuration guards | 5 passed, included in the Node total |
| Live-file attestation unit suite | 10 passed |
| Frontend/static and Owner structure checks | Passed |
| Public runtime build | Passed; QA/source fixtures excluded |
| Existing PostgreSQL suites at `e91bc4b` | All 20 jobs passed |
| Existing static/browser suite at `f9c3ff8` | Passed; current-head evidence remains required |
| Actual Supabase service startup and egress-denial proof | Passed in native runs |
| Full native migration/HTTP integration | Not yet accepted; fixture corrections require a successful new run |

The first published workflow was rejected before execution because `runner.temp` was used in job-level environment configuration. Commit `f9c3ff8436dc7a36a67b54fba872abcaeb4ef381` moved the disposable directory setup into a supported runner step.

[Run 46381890400](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/46381890400) then passed all 21 existing jobs and failed only the new native job: the original baseline omitted `bite_private` functions referenced by application triggers. The fixture now includes their actual bodies and original permissions, and generation rejects missing trigger dependencies.

[Run 46383157391](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/46383157391) resolved that omission and exposed an attempt to rewrite managed `supabase_admin` default privileges. All captured application objects and the reviewed migration executor are `postgres`. This checkpoint replays only application-owned defaults and compares the native managed defaults exactly before installation, after installation and after all migrations. A mismatch stops the job; no role membership or managed privilege is changed. See [the native integration gate](SUPABASE_INTEGRATION_GATE.md).

Subsequent native runs passed the baseline and all twelve migrations, preserving native Auth/Storage functions and managed default privileges. After correcting a reserved SQL alias in the test, [run 46384658298](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/46384658298) also passed actual login, onboarding, permissions, preferences, logo bytes, private receipts, support screenshots and menu/channel checks. It then exposed a real POS compatibility issue: a missing delivery type inherited the online `delivery` default. The current restaurant migration explicitly writes the canonical non-delivery `pickup` type for its two permitted POS services. The real PostgreSQL regression suite passed 22/22 checks, including takeaway/dine-in completion and unchanged courier delivery refusal. [The compatibility review](MIGRATION_COMPATIBILITY_REVIEW.md#native-pos-delivery-default-correction) records the corrected migration checksum and evidence; complete current-head native HTTP acceptance remains required.

## Production catalog comparison

The complete application catalog comparison passed at **30 November 2026, 14:11 IST**: all **21 sections** matched, with **three schemas, 117 tables and 277 application functions**, and no additional or changed sections. The public/private catalog was captured at 13:09 IST and the missing `bite_private` dependencies at 14:01 IST; the later full comparison checked the combined source against the live database. [The metadata-only evidence](production-catalog-check-20261130.json) records hashes, counts and comparison provenance.

Coverage includes tables, constraints, indexes, functions, views, policies, triggers, ACLs, native helpers, buckets and migration versions. The application event-trigger inventory excludes native system-schema event triggers; those are a separate recovery review. The comparison returned no business records and is neither an authenticated workflow test nor a backup. It must be rerun immediately before production migration.

The earlier large preflight attempt produced no result. A compact equivalent comparison exposed a reserved SQL identifier; the generator and generated preflight now use `live_catalog` instead of unquoted `current_catalog`.

## Remaining release work

1. Pass the complete native integration job and existing regression/browser jobs on the exact current revision.
2. Resolve production recovery readiness and recheck schema drift immediately before migration.
3. Apply and verify the complete ordered migration set, then deploy and verify the frontend revision.
4. Record the explicit Owner Professional pilot property and authorized Owner session, then perform the authenticated pilot before broader rollout.

The previous untracked `owner_pro_recovery.mjs` is a source-only compensation candidate, not a customer-data exporter. It remains excluded because review found incomplete activation refusal, constraint/column/ACL restoration and concurrent-upload coverage. An isolated same-project snapshot/restore draft is being reviewed separately; it has not executed against production and does not replace a verified backup or restore procedure. No new recovery table or production data copy exists from this continuation.

Publication authorization is resolved. Production recovery and pilot acceptance remain substantive release prerequisites in [RELEASE_GATES.md](RELEASE_GATES.md), not additional permission requests for the already authorized QA publication.
