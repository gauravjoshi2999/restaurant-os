# Restaurant settings revision

`20261130031921_owner_professional_restaurant_revision.sql` makes the existing `public.restaurants.updated_at` column a server-owned revision for optimistic concurrency. The catalog captured on 30 November 2026 contained nine restaurant triggers, but none advanced this timestamp. Consequently, comparing a settings form's original timestamp could previously accept a stale edit after another successful update.

## Behavior

The additive `zz_owner_professional_restaurant_revision` trigger runs before every restaurant row update, after the existing permission, publication, commission and identity guards in PostgreSQL's trigger-name order. Its next value is the greater of the current wall-clock timestamp and the previous value plus one microsecond. It ignores any caller-supplied `updated_at`, including `NULL`, past, future and infinite values. Multiple changes in one transaction therefore receive distinct versions; a finite future legacy timestamp moves forward rather than backward.

Both the new settings forms and existing direct restaurant writers share the same revision. The new forms must send the original server timestamp unchanged in their comparison. Converting it through a JavaScript `Date` can discard microseconds. If a competing update has already committed, an update filtered by the old timestamp affects zero rows; the caller must reload and review the current values. The trigger does not turn legacy unconditional writers into compare-and-swap clients, but their successful updates invalidate an older form's revision.

The migration is transactional. It adds one invoker trigger function with an empty search path and one trigger, revokes direct function execution from public application roles, and grants no table-writing privileges. It does not backfill rows, replace existing guards, alter RLS or roles, or change publication and operational authority. Existing audit triggers observe the final server timestamp. Initial INSERT behavior and existing column defaults remain unchanged.

## Verification

`scripts/owner_pro_restaurant_revision_pg_test.cjs` passed **20 groups on disposable PostgreSQL 17.11**. It first reproduces the missing-revision defect before applying the migration. Its fixture uses the deployed restaurant and membership column/constraint shape, actual RLS policy expressions, all nine catalog-captured restaurant trigger definitions and their authorization helpers. Supporting relation shapes and `auth.uid()` are minimal synthetic test scaffolding, not a clone of the full deployment.

The regression covers:

- An unconditional legacy update advancing the server revision; fresh compare-and-swap success; stale compare-and-swap returning zero rows with no audit entry.
- Two authenticated database connections competing from the same revision. The second is verified waiting on the first row lock, then returns zero rows after the winner commits.
- Strictly increasing versions within one transaction, ignored caller timestamps, unchanged-value SQL updates and a finite future legacy timestamp advancing by one microsecond.
- Preserved Owner publication/approval, commission, name and address restrictions; linked property Manager denial; foreign Owner, staff and anonymous denial; Platform Admin operational restrictions.
- Successful permitted Platform Admin publication/commission changes, the menu prerequisite, approved-outlet attachment and audit visibility of the final revision.
- Unchanged definitions for all nine original guards, unchanged restaurant table grants and RLS, and no row or audit change from installing the migration alone.

The runner requires explicit disposable-database opt-in, accepts only a loopback PostgreSQL host, and recreates only its fixed `bite_pro_restaurant_revision_test` database. It does not read `PGDATABASE` as a destructive target. The standalone runner uses an underscore filename so the general Node unit-test glob does not start a database test accidentally.

```sh
node --check scripts/owner_pro_restaurant_revision_pg_test.cjs
BITE_ALLOW_DISPOSABLE_PG=1 node scripts/owner_pro_restaurant_revision_pg_test.cjs
```

The second command requires a dedicated local PostgreSQL server and the `pg` dependency. The project CI has a dedicated `restaurant_revision` PostgreSQL matrix entry. No deployed database was changed for this verification.
