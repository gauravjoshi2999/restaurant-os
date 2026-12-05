# Owner Professional release gates

These gates implement the attached master prompt. They are not evidence that a production rollout has already happened.

## Evidence to record against the reviewed commit

| Gate | Required evidence |
| --- | --- |
| Immutable design | Approved HTML SHA-256 `52b67593964e882809486132a6d906211de18e0cb67c65385581ff017097176b`; route/action/form inventory |
| Existing app compatibility | Full Node/static and existing Customer/Owner/Admin browser CI on the proposed commit |
| Database semantics | Disposable PostgreSQL suites, including current permission/replay/concurrency, stock/payroll/payment caps, and actual room-POS-recipe rollback |
| Responsive presentation | All 10 requested widths, actual inner forms/dialogs, loading/empty/error/permission states; retained screenshots for comparison |
| Migration compatibility | Current production catalog/function signatures compared with the ordered migration set; no unreviewed drift |
| Isolated Supabase checks | Full migration apply plus actual Auth, RLS, Storage HTTP and app sessions using synthetic records; never production guest/payment fixtures |
| Recovery | Actual backup/PITR availability, recovery procedure and retention; a frontend Git revert alone does not undo database writes |
| Payments | Existing sales gate and provider configuration verified; no real-money test without separate payer authorization |
| Pilot | Explicit single-property ID, authorized Owner test account, deployment SHA and observation results |
| Expansion | Pilot accepted before broader presentation activation |

## Changes that remain outside automatic rollout

- Provider credentials, settlement activation, payout configuration, automatic payment mandates and production plan activation are not modified by this branch.
- Tax interpretation is not inferred from the prototype. Hotel room tax follows the existing configured/captured rate. Restaurant prices follow the canonical catalog and options contract.
- Prototype role impersonation, sample payment outcomes, sample support responses and browser backup/reset are excluded from production.
- Preserve any documented historical-lock or membership compatibility boundary until its corresponding migration and consumers are reviewed together. See the current compatibility review for exact status.

## Migration and pilot order

1. Freeze and review the exact GitHub commit; retain its successful CI and screenshots.
2. Apply all ordered `owner_professional` migrations to an isolated Supabase environment. Do not enable the UI between dependent migrations.
3. Exercise permitted and denied accounts through actual Auth and Storage endpoints, then compare business effects with the isolated SQL evidence.
4. Verify production drift and recovery; apply the reviewed migration set through the normal migration path.
5. Verify migrations/functions/policies and unchanged Customer/Admin/payment behavior before setting any presentation flag.
6. Enable `owner_workspace = 'professional'` only for the agreed pilot property and verify the deployed frontend SHA.
7. If presentation rollback is needed, set that property's presentation flag back to `legacy`. Retain all server records and audit history; investigate financial changes through their canonical correction/recovery workflow.

At branch preparation time, no isolated Supabase branch, production recovery evidence, remote schema apply, live pilot or deployment SHA has been confirmed. Record each result as it becomes available rather than inferring it from code or local tests.
