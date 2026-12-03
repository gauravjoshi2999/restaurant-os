# V1 workbook evidence, 3 December 2026

The [stress audit register](BITE_V1_STRESS_AUDIT_REGISTER.md) retains the original production criteria. Evidence below applies to the tested environment. The 142 production acceptance rows have separate operator, provider, device or live-business evidence requirements.

| Area | Source and executed result |
| --- | --- |
| Inventory, employee and money boundaries | [#439](https://github.com/gauravjoshi2999/restaurant-os/pull/439), 24 named workbook rows on disposable PostgreSQL. Customer cancellation approved by the Owner after cooking kept stock and the recipe movement correct. No provider refund ran. |
| Hotel | [#441](https://github.com/gauravjoshi2999/restaurant-os/pull/441), 21 named workbook rows covering room status, receipts, duplicate numbers and dates. This batch adds L007–L009, L013, L027–L031 with genuine stays and operational commands. Equal-rate moves retained folio amounts, invalid targets were refused, housekeeping checkout created one cleaning task on retry. |
| Cash closing and POS credit | L018 refused a count discrepancy without an explanation. L082 issued a fully unpaid POS bill, retried it, and found one canonical sale with the exact receivable and zero payments. |
| Order status display | L088–L090 rendered preparing, ready and completed on the Owner order-detail component using controlled data. |
| POS price review | [#442](https://github.com/gauravjoshi2999/restaurant-os/pull/442). Two former failures reproduced before the fix. Menu-price changes require review of previous and current prices. A rejected quote clears the earlier issue authorization. |
| Guest statement privacy | [#440](https://github.com/gauravjoshi2999/restaurant-os/pull/440). A real Chromium PDF made from restored synthetic folio data kept the financial totals and excluded the private link from its URL footer. Reprinting left the ledger unchanged. |
| Owner mobile navigation | [#443](https://github.com/gauravjoshi2999/restaurant-os/pull/443). Chromium reproduced the restaurant-only Hotel route and disabled room-service menu defects. After the corrections, the two cases plus 11 other selected workbook UI cases passed. |
| Viewport matrix | 54 of 58 original routes are still standalone screens. Chromium mounted each at 320, 360, 390 and 430 CSS pixels. All 216 current route/width pairs fit. The other 16 map to retired demonstrator routes. Physical keyboard, camera, printer and locked-screen delivery remain separate. |
| Smart Room and Cashfree | [#433](https://github.com/gauravjoshi2999/restaurant-os/pull/433) and [#429](https://github.com/gauravjoshi2999/restaurant-os/pull/429) hold isolated evidence. The guest and reporting SQL candidates have no production activation in this checkpoint. |
| Recovery and launch | The synthetic restore includes database data, policies, constraints and financial checks. Private production database and document recovery, authorized provider reconciliation, and seven real operator closings remain open. |
