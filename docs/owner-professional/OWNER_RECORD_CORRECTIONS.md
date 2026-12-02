# Owner-wide record correction — 2 December 2026
User requested full Owner edit/delete control, tested using demo data. Preserve original accounting evidence; no real business record may be fabricated, silently erased or automatically refunded. Official CBIC electronic-account rules require a log of edits/deletions: https://cbic-gst.gov.in/accnt-record-rules.html.

## Implemented candidate in this PR
- Existing Expenses detail offers Delete only if an authorized current Owner workspace explicitly returns the eligible bill ID.
- Canonical operation command checks owner and exact outlet, current revision, explicit confirmation/reason, existing business-day locks, no allocation, receipt, supplier link or historical import reference. The original before snapshot, actor and reason remain in existing audit and request tables. The request is idempotent. No cash or bank movement or provider action.
- Existing production functions are patched only at exact reviewed anchors, retaining other actions. Backend is gated: missing capability means hidden control. Synthetic disposable Operations database and UI tests added; full CI and release verification required.
- This is intentionally a candidate outside migrations. No production SQL executed and no real data changed.

## Existing paths and remaining coverage (source review, not production acceptance)
| Module | Existing correction path | Remaining |
|---|---|---|
| Hotel reservations / in-house | h-cancel, mistaken check-in cancellation, early checkout | Verify dates/room/guest edits and settled folio correction; no blanket hard delete |
| Guests / rooms | h-stay-guest-save and h-room-delete archive | Tenant/role tests and audit acceptance |
| POS drafts | r-void-held, draft edit | Completed paid sale refund/void/credit-note and stock reversal audit |
| Online orders | r-order-cancel and separate provider refund evidence | Preserve external settlement records |
| Expenses | expense_save, expense_payment, new narrow expense_delete candidate | Paid/partial, supplier-linked and imported bills require canonical reversal or correction |
| Purchases / stock | purchase_cancel, stock_count, stock_waste | Received/paid purchases need returns and compensating stock movements |
| Staff / payroll | staff status, leave cancellation, payroll recall | Attendance corrections, posted salary/advance reversal, approved payroll evidence |
| Historical room/POS snapshots | Existing reference-only records; duplicate guards | Audited amend/void preserving source identity and all reconciliation readers |
| Cashbook / closing | cash_close, cash_reopen, legacy reopen | Manual entry correction and actual cross-module monthly lock |
| Menu / customer / supplier | existing edit controls | Archive/delete eligibility and dependent record tests |

No full-platform 100% claim. Demo data testing means isolated fixtures, not adding or deleting real records in production. Latest verified recovery archive and authenticated Owner pilot acceptance still gate deployment. No paid plan needed for synthetic QA.
