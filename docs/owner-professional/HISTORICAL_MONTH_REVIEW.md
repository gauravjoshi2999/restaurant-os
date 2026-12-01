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
