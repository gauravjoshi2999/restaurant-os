# Owner workflow boundary evidence, 3 December 2026

These tests exercise the repository's PostgreSQL functions as a synthetic authenticated Owner. The database is disposable. Each workbook case runs in a separate transaction that is rolled back. The full Operations suite also runs the existing accounting, inventory, staffing and recovery regressions. Production acceptance remains open in the [stress register](BITE_V1_STRESS_AUDIT_REGISTER.md).

| Workbook rows | Action and checked result |
| --- | --- |
| L020 | Negative unpaid expense rejected by the server. |
| L094–L097 | ₹1 and ₹5 collections reduce the customer's balance by exactly 100 and 500 paise. A ₹1,000,000 overpayment and a negative receipt are rejected. |
| L098–L100 | ₹1 supplier payment increases the recorded amount paid by 100 paise. Overpayment and negative payment rejected. |
| L101–L105 | Owner stock counts decrease on hand by 1 and 5 or increase it by 1 and 5. A count that would remove 1,000,000 units is rejected. |
| L106–L108, L110 | Present, Absent, Half-day and Holiday are saved through the command and read back in the Owner workspace. |
| L111–L113 | ₹100 and ₹500 staff advances are recorded once per case and returned at their exact paise amounts. A negative advance is rejected. |
| L114–L117 | Inclusive 1-, 7- and 31-day leave requests remain pending with their original dates. The reversed interval that would span zero days is rejected. |

P117 additionally issues the customer's real cancellation-request command on a cooked synthetic order, obtains the Owner decision, reads back the original order and decision, and checks remaining stock and recipe movements after retry. A manager cannot approve the cancellation. This covers the canonical database path. Physical stock disposition, provider refunds and operator acceptance remain separate.

The 24 workflow checks are in `scripts/owner_pro_workflow_boundaries.cjs`. The Operations job runs them from `scripts/owner_pro_operations_pg_test.cjs`.
