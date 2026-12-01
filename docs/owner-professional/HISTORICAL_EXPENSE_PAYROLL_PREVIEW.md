# Historical accounting — expense and staff-payment CSV preview

Extends the existing Owner Professional Settings > Data tools local-only migration preview; no new screen, financial table, RPC, or production writes.

- Expenses: original cost date, Hotel/Restaurant/Shared department, category, source reference, total and single actual payment snapshot. Paid amount zero must be explicit; actual payment date and account are required when paid. Prepayments and multiple installments require separate source reconciliation. Totals are file amounts, not certified P&L or balances.
- Staff: original employee and payment references, actual payment date, explicit first-of-month salary period for salary/bonus, payment method/account. Advance may have unallocated month; separate advance from salary/bonus paid. Deductions/adjustments and accrued salary expense require approved payroll closing evidence.
- Duplicate references within each CSV are rejected case-insensitively. Existing expense/payment duplicates, employee and account mapping, split payments, prior ledger records, source completeness and period lock are not verified. Preview cannot authorize import.
- Existing room/POS matching is unchanged. Only synthetic fixtures are committed; owner data remains local and is not transmitted.
- Remaining release gates: exact-head CI and real Owner UX; safe cutover and backup/restore; canonical server-side idempotent posting, RLS/tenant permissions, independent expense and payroll reconciliation, provider settlement, and monthly closing. No production deployment is claimed.

## Legacy comparison follow-up

Existing read-only property Daily Book, property expense, outlet expense/payment and manual cashbook tables have tenant-scoped RLS and authenticated SELECT. Use current property plus owner-approved restaurant scope, reporting/expense permission, and staff permission for payroll. Bounded, exact-count, minimal-field reads check date/amount coincidences (original expense date and payment date separately). No raw CSV reference, employee identity or account note sent. Demo outlet expenses excluded; salary accrual and cash inflows do not count as staff payouts. A possible match is not a confirmed duplicate; no auto-skip/posting. Private Owner Professional expense bills/allocations have no authenticated SELECT and remain out of scope pending a narrow authorized read path. No full reconciliation or closing claim. Three additional synthetic tests; exact-head CI and authenticated acceptance required.
