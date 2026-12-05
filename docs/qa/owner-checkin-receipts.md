# Owner check-in and online receipts

4 December 2026 · Professional Owner · synthetic tests

| Journey | Observed result |
| --- | --- |
| Returning guest traveling by bus, train, car and bike | Vehicle field shown only for car and bike. With the reviewed database update, a blank plate saved for both. |
| Room selection and review | Continue and Back showed the new step at the top at 320, 360, 390 and 430 px. Adding a second family room retained the first. |
| Advance and refundable deposit | Editable amount fields started blank. On changing the payment method, the amount and expanded deposit were retained. |
| Named online payments | The PostgreSQL test stored advance and deposit as separate pending receipts. An advance split across two rooms retained the same receiving name on both entries and on retry. |
| Monthly report | A 390 px browser opened Reports → Monthly online payments and displayed three synthetic account names. Unit tests covered the 11 AM IST month boundary, unnamed older receipts and access changes. |

Local runs passed 1,608 Node tests and 80 PostgreSQL hotel checks. Mobile Chromium used a synthetic property. The production database update requires the existing recovery gate. Until the workspace advertises support, the frontend uses the existing vehicle-number and payment contracts. Actual operator and physical Android acceptance are outstanding.
