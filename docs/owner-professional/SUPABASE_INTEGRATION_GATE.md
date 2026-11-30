# Owner Professional native Supabase release gate

The `owner-professional-native-supabase-qa` job is an unconditional job in **Bite QA**. It calls the reusable `owner-professional-supabase-qa.yml` workflow from the same source revision. The existing Pages deployment already requires a successful Bite QA push run for the exact current `main` commit; therefore this native integration job is part of that deployment gate. A successful PR rendering report alone does not satisfy it.

## Environment and safety boundary

The workflow uses Supabase CLI **2.121.0**, PostgreSQL 17 and the actual local Auth, PostgREST, Storage and Edge Runtime services on a disposable GitHub-hosted runner. CLI `init`, `start`, `status`, `functions serve` and `stop` options were checked against that pinned binary. The only Node database dependency is `pg` **8.23.1**, installed with the committed lockfile.

The runner creates a fresh, empty project under its temporary directory. Only the unchanged `supabase/functions/guest-document-copy/index.ts` is copied into that project. Its dependency graph is warmed before application code or test identities are installed. The local function validates real Auth sessions itself, as its production source specifies.

Before loading the application baseline, the workflow adds a Docker firewall rule that permits local stack traffic and rejects external container traffic. A real rejected TCP connection and firewall counter increment are required. IPv6 on that network must be disabled. Source functions therefore cannot contact a production payment, notification or other external service. No provider credentials, Vault values, cron jobs or existing user/business data are copied.

Both Node entry points reject non-CI execution, a missing disposable marker, any API origin other than `http://127.0.0.1:54321`, and any database connection other than the exact loopback Supabase port/database/user. Query-string connection overrides are rejected. The SQL baseline independently requires a disposable session marker and an empty application schema/native Auth/Storage dataset.

## Baseline and migrations

`scripts/fixtures/owner_pro_supabase_baseline.sql` reconstructs the complete source-only live application catalog, including the actual signup profile trigger and current policies, functions, grants and constraints. Its manifest records the source timestamp, hash and inventories. It is a test fixture, **not a production backup or production migration**.

The catalog includes `public`, `private` and `bite_private`. The latter contains eight real notification/refund queue helpers used directly or transitively by the captured triggers. Their bodies, schema permissions and function permissions are retained unchanged; they are not stubbed or removed. All eight remain executable only by their captured owner. Vault secret values and scheduled jobs remain absent, and container egress must be blocked before loading any of this source. The manifest records per-schema capture times when an earlier source snapshot is supplemented by a later metadata-only read.

The first native run at `f9c3ff8436dc7a36a67b54fba872abcaeb4ef381` ([run 46381890400](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/46381890400)) started actual services and verified blocked egress, then correctly failed because the original catalog omitted the `bite_private` trigger dependencies. The generator now rejects a missing application schema or uncaptured trigger body before writing a baseline. This correction requires a new successful native run; the failed run is not integration acceptance.

The following run at `e91bc4b1eaeeb5353ff548135fa9377cbc9a4e83` ([run 46383157391](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/46383157391)) resolved those dependencies and exposed a second fixture issue: ordinary `postgres` cannot rewrite managed `supabase_admin` default privileges. All captured application tables, functions, sequences and views are owned by `postgres`, and the reviewed migrations execute as that same role. The generator now replays only that application's `postgres` defaults and rejects any unexpected object or default-privilege owner. Captured `supabase_admin` defaults remain in the source manifest and full production drift comparison. Bootstrap compares native managed defaults by owner, schema, object kind, grantee, privilege and grant option before installation, after installation and after all migrations. Order differences are normalized; privileges are not discarded or weakened. A mismatch stops the gate. No role membership, superuser privilege or managed default is changed.

The bootstrap checks the baseline SHA-256 and each of the twelve reviewed migration checksums against `migration-reference-review.json`. It applies only that exact ordered set. It does not run `supabase db push` against the repository's incomplete historical baseline. Native `auth` and `storage` function definitions must remain identical before and after application schema installation. Existing mocked PostgreSQL fixtures are not used by this job.

## Actual service checks

The HTTP smoke suite exercises synthetic records through real sessions and stores a concise evidence report:

| Area | Required observed behavior |
| --- | --- |
| Auth | Five users created through Auth Admin HTTP, then ordinary password sign-in and `/user` verification; the real application signup trigger creates their profile rows. |
| Onboarding | Owner property creation and restaurant application, actual Owner menu write, denied Owner approval, authorized Super Admin approval, automatic approved-outlet attachment and canonical staff assignment. |
| RLS | Other-property reads and writes are rejected or return no rows; current membership revocation overrides a still-present restaurant Owner role. |
| Preferences | Persisted settings, exact request replay, changed-payload rejection, stale revision rejection and denied direct writes to the server-owned presentation flag. |
| Branding | Actual PNG upload and public download; an unrelated Owner cannot upload into that property's path. |
| Expense evidence | Actual private PNG bytes, canonical expense attachment and denied cross-property/public retrieval. |
| Support | Actual private upload, confirmed metadata and replay; Owner/Admin downloads succeed while unrelated Owner, cashier and public reads fail. |
| Menu | Actual item/variant creation; room/POS-only tea is excluded from the public QR menu. |
| POS | Two concurrent REST retries create exactly one sale and two exact split-tender receipts; foreign-property quotes are rejected. |
| Guest copies | Actual Storage upload metadata, once-only completion and byte-for-byte download through the unchanged private-copy Edge function with `no-store`. |
| Guest permissions | Direct, public and signed object URLs fail; unauthorized roles fail at the Edge function; revoking a receptionist denies the very same JWT immediately. |
| Guest deletion | Metadata retirement fails while the object exists; actual Storage deletion then permits idempotent retirement and removes Edge access. |

Direct SQL in the smoke process is limited to inspection and explicitly synthetic fixture administration, including one platform-admin assignment and a simulated property membership revocation. It never replaces `auth.uid()`, inserts users directly into `auth.users`, fabricates `storage.objects`, or forges a user JWT.

## Evidence and limits

The workflow uploads only JSON reports under `artifacts/owner-professional-supabase/`, retained for fourteen days. Local service credentials and logs are not uploaded. The stack and its volumes are discarded after the job.

This suite establishes the listed real Auth/RLS/Storage/Edge contracts on an isolated schema compatible with the reviewed migrations. The existing PostgreSQL suites retain broader accounting, concurrent transaction and correction coverage. Existing browser CI retains rendering and interaction evidence. Production backup availability, schema drift, provider/device behavior, deployed-asset hashes and the authenticated single-property pilot remain separate rollout observations.

Creation of this workflow is not evidence that it has passed. Record the actual GitHub Actions run and exact commit after execution.
