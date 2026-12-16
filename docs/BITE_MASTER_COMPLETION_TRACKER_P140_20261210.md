# BITE Master Tracker — P140 addendum, 10 December 2026

Continues `8bf67434`. Prior verified Cashfree, Google and Firebase results retain their recorded scope. No repeat tests.

| Gate | Result |
| --- | --- |
| Hosted Runtime | BLOCKED. On 11 December the owner’s mobile Cloud Billing project page showed no linked billing account. The separate trial signup reached payment-method verification. Activation and usable credit on the Google trial are unconfirmed. The owner identified a different laptop. Its current Windows configuration falls below the supported Docker Desktop requirements. On 11 December the owner authorized pausing the synthetic-only demo lab. Supabase reported the lab INACTIVE and the production project ACTIVE_HEALTHY. A separate recovery project was provisioned on the Free plan in Mumbai at a quoted $0/month and verified ACTIVE_HEALTHY. The empty target had zero public application relations or routines, Auth users, Storage buckets or objects, and Edge Functions. Anonymous and signed-in application roles were denied USAGE and CREATE on the public schema, then all four effective privilege checks were verified. Scheduler and HTTP extensions checked were uninstalled. Registration and email sign-in were disabled in the recovery dashboard. Anonymous sign-in was already disabled. The owner completed the counts-only plan on the trusted handset for the 6 December archive. The separate hosted staging test passed with synthetic rows. This initial state does not establish containment during restore. Private archive restore, post-restore service readiness and reconciliation are still pending. |
| Full RTO | NOT MEASURED. Working objective set under delegated authority: 2 hours (7,200 seconds), from initiating recovery through final required service readiness and reconciliation. |
| Privacy Acceptance | Former Windows recovery laptop: ACCEPTED by the owner after completing the privacy check. Record the separate restore target’s cleanup or retention when the hosted rehearsal takes place. |

**P140/F2 remains YELLOW.** Commercial release remains NO-GO. H01, G09, Zero Additional Cost and the V1 Scope Freeze remain in force.

## Mobile configuration comparison

The original offline comparison passed 12 synthetic checks with simulated decryption. On 10 December the owner then ran it on the trusted handset against digests entered from the selected production project. Both Cashfree fields matched (2/2). Close this deployed credential-pair comparison and retain the prior, separate live authentication result without rerunning it.

**Firebase deployed configuration comparison — PASS (owner handset, 10 December 2026, 23:39 IST).** The initial byte and compact-JSON comparisons returned INCONCLUSIVE_ENCODING_OR_VALUE. The subsequent offline Firebase-only check returned MATCH_SAME_FIELDS. One serialization with the same parsed service-account fields as the encrypted backup matched the SHA-256 digest the owner supplied for the deployed secret. This resolves the earlier inconclusive comparison. The exact formatting variant was not reported. Retain the existing active-key and archived authentication results, Google configuration and fresh-login acceptance, and Cashfree 2/2 and live authentication results.

This check covered configuration parity only. Hosted reprovision, end-to-end message delivery and the full recovery time were outside this run. No prior PASS was rerun in processing this evidence. Only the outcome is recorded here.

## 11 December — private restore preparation

On the trusted handset the owner selected the 6 December daily archive and completed the offline catalog planner. The screenshot shows 3,342 entries, including 6 extensions (2 classified as cron/network/HTTP), 2 scheduler or queue table-data entries, 156 application table-data entries, 37 Auth or Storage table-data entries, 207 triggers, 435 routines, 696 access-control entries, and 0 foreign-object entries in the planner’s categories. These are catalog entries, not live jobs, guest documents, or executed records. This closes handset catalog planning for this backup.

On the separate Mumbai project, an operator loaded two synthetic rows into a disposable staging table and reconciled their count and sum. Anonymous, authenticated and service roles each failed both a read and a write. The test checked the table for enabled triggers and publication membership, and checked the target for the scheduler and outbound extensions in scope. A follow-up query confirmed the disposable table was gone, the staging schema contained no relations, and the three roles had no schema access. The target had no deployed Edge Functions. This verifies the scoped test only. Archived executable definitions, scheduled work, permissions and queues were not replayed. The owner subsequently authorized a temporary private restore of the 6 December backup to the separate Mumbai recovery project and cleanup of the target copies after verification. A controlled import from the trusted handset, service verification, reconciliation, the full recovery clock and verified cleanup remain required.

## 11 December — first authorized hosted finance transfer

The first handset transfer is limited to archive order identifiers, outlet identifiers and amounts, plus specified cash-closing fields. The handset selects those fields locally and sends them directly to the recovery target over HTTPS. The receiver checks stored numeric values against the handset digest and checks closing arithmetic. A successful transaction removes the temporary rows and retains a private receipt. A retry of the same verified input is idempotent.

The isolated database accepted a new synthetic fixture and rejected an incorrect digest and an inconsistent closing. Post-test checks found zero residual business rows, no completed real receipt, no application-role access to the intake RPC, and no direct service-role access to the staging schema. The protected recovery-only function is active and its deployed source was verified. The real handset transfer and end-to-end service restore are pending. A transfer duration alone cannot satisfy the two-hour Full RTO. Prior provider results retain their scope. No production writes or provider operations.

## 11 December — handset finance retry

The trusted phone reached the Mumbai receiver at 16:46 IST. The readiness call succeeded. The load returned HTTP 409 after the database reached order-row cleanup, which follows the digest and cash-closing checks. The Data API database guard rejected the unfiltered DELETE (SQLSTATE 21000). The transaction rolled back. Both staging tables were empty and there was no completed handset receipt.

The deployed database function now removes only rows matching the submitted record type, record ID and outlet ID. It checks both affected row counts before committing a receipt. A database regression with synthetic data exercised the load path and an identical retry, including a shared ID across different record types. The two calls produced the same receipt, the test receipt was rolled back, the original phone contact was preserved, and zero staging rows remained. A real handset receipt through the fixed API path is still pending. The existing mobile file remains valid. Full RTO is unmeasured and P140/F2 remains YELLOW.
