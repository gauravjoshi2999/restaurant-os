# Monthly review candidate — 1 December 2026

Read-only, on-demand Owner Professional Reports action for a completed business month. Uses the existing authorized owner_operations_workspace RPC with month start/end and month-end cash day. No new permissions, SQL, posting, closing locks, payment, or production mutation.

Source semantics checked against the deployed function definitions (metadata-only):
- Owner Professional uses 11:00 IST for timestamp-based hotel/standalone POS/verified online sales and retains explicit accounting dates. Legacy bite_daily_book instead uses calendar-day timestamps for some sources and excludes online order sales; do not combine its totals with Professional totals.
- Display recorded sales independently of in/out money movements by Cash, UPI, bank, card and other. Exclude noncash and deposit application. Opening entries, deposits and transfers can be in the movement totals, so do not call these amounts bank balances or profit.
- Existing property/selected outlet expense register: month bill amounts and allocations up to month end. Unpaid balances are not inferred from payouts. Not a property-wide P&L for multiple outlets.
- Active Professional daily cash snapshots only: saved days, days without Professional snapshots, variance count and month-end counted cash/variance if saved. Legacy locks are only fetched for the selected cash day by the existing RPC; do not infer other days are open or reconciled.
- Old hotel entries by departure date, POS entries by original bill date and dated POS receipts queried independently, minimal fields, exact-count bounded reads; failed/unauthorized reference read is not zero. Original snapshots are not posted and never added to recorded sales or cash movements. Room departure is not revenue recognition; unknown receipt dates remain unknown.
- Existing opening balance, bulk import, same-day room, expense/payroll posting, source deduplication, bank/UPI account mapping, provider settlement, inventory/COGS, GST, approved payroll and month-lock audit remain release gates.

Eight synthetic regression cases added. Full QA and actual owner acceptance pending. No production rollout.

## Payroll, cost and settlement follow-up

Fixed the original unknown-receipt-date ternary syntax error identified by static QA. Use existing approved selected-outlet payroll lines and payment allocations to show earned, bonus, deductions, applied advance, payment before/after end and unmatched-payment count. Missing, draft, unauthorized or invalid source never becomes zero salary expense. Approved lines may still be incomplete for an entire property. Bounded RLS-scoped reads of original stock movements use stored 3-decimal quantity and 2-decimal unit cost, integer arithmetic and aggregate rounding; missing costs are counted rather than assumed zero. Recipe-linked decrease, wastage and other stock decreases remain separate; this is not COGS. Settlement owner review counts by batch end, not bank receipt date. Tax treatment and a full, independently reconciled property P&L remain blocked. Existing opening balance candidate is clean-workspace only, not authorized for existing business historical cutover. No new database changes. Three more regression tests.
