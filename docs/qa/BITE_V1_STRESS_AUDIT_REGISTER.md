# BITE V1 stress-audit acceptance register — 3 December 2026

Source: user-provided `BITE_V1_Owner_Stress_Audit(1).xlsx`, SHA-256 `6cfe4d2d75cd26b64d8a25dafce705ba2d7316f1d10f65563c1b7fb7315a72a8`. All five sheets read. Workbook contains 125 local checks (99 PASS, 23 MISMATCH, 3 REVIEW), 142 production gates (109 P0, 33 P1, source NOT RUN), and 232 prototype responsive checks. Exact cell values, observed outcomes and original source links are retained in the updated BITE Workflow & Launch skill's `references/stress-audit-cases.json`. This repository crosswalk preserves all IDs/criteria with concise descriptions, without duplicating the master tracker.

**Do not treat prototype results as production defects or acceptance.** BLOCKED / NOT RUN here means the scenario has not obtained its required end-to-end evidence; most are independently executable and must be queued, not dismissed as externally blocked. Only explicitly named provider/device/operator dependencies require external access. Each scenario retains its separate acceptance condition; multiple IDs can share one canonical implementation and evidence. Update to PASS, FAIL, FIXED AND RETESTED or NOT APPLICABLE (with verified reason) only for the relevant tested environment, exact SHA, role and actual outcome. Source prototype outcomes stay immutable. Record environment, expected/actual, root cause, code/DB objects, CI, live SHA and acceptance proof; do not silently remove duplicates or lower gates.

## 4 December 2026 — latest scenario-specific checkpoint (supplements the unchanged 142 acceptance rows)

- **P102:** #433 [47368054462](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47368054462) final 22/22; [native 145163149464](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47368054462/job/145163149464) real isolated Auth/PostgREST reception entry-only permission, concurrent one request, recovery, denial and revoke PASS; physical operator still open.
- **P111/P125:** #437 [145170099815](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47370026490/job/145170099815) native date basis and [145170099961](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47370026490/job/145170099961) exact historical amount basis PASS. Static action-count failure fixed in 28fb960; [47370798530](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47370798530) 21/22 at observation; actual CSV test result on latest head, imported-source/statement and operator reconciliation pending.
- **P120/P121/P123:** #454 [145172196524](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47370617562/job/145172196524) actual isolated PostgreSQL paid preview, audited review/eligible canonical replacement, unchanged payments/cash, stale proof, exact replay, excess rejection and updated cap PASS; two-session overlap/leave basis PASS. UI implemented; registry-count failure corrected in c4f5683; [47370807621](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47370807621) 21/22 at observation. Closed-period/overpaid review-only; final native operator/UI acceptance and financial report reconciliation remain open.
- **P139/P140/P142:** actual provider evidence, encrypted production database/Auth/private byte recovery and seven actual operator business days remain open. No activation; all 142 acceptance criteria/statuses retained.

## Production acceptance (P001–P142)

| ID | Batch | Priority | Scenario | Acceptance criterion | Current acceptance | Evidence/blocker |
| --- | --- | --- | --- | --- | --- | --- |
| P001 | 22 | P1 | First hotel-only setup | Only hotel/shared modules; no restaurant sales or sample figures. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; Exact integrated #456 static 144799243028, CI 47260732566 synthetic browser hotel-only primary actions rooms/register/Daily Book and fresh onboarding no invented rooms PASS; full real property and accounting baseline acceptance open. |
| P002 | 22 | P1 | First restaurant-only setup | Only restaurant/shared modules; no room setup forced. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; Exact integrated #456 static 144799243028, CI 47260732566 synthetic browser restaurant-only POS/Daily Book and no hotel check-in at four mobile widths; new restaurant application without creating hotel rooms PASS; operator acceptance open. |
| P003 | 22 | P1 | Hotel + restaurant setup | Four Home actions open canonical hotel, POS and Daily Book flows. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; Exact integrated #456 static 144799243028, CI 47260732566 synthetic hybrid working shortcuts, hotel capability, POS permission and Orders available PASS at 360/390/1440; complete real four-action operator acceptance open. |
| P004 | 19 | P0 | Owner plus reception only | Granular entry actions; no profit or salary without permission. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P005 | 19 | P0 | Permission changes during session | Revoked action denied at API and private Storage. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; Exact integrated #456 native 144799243209, CI 47260732566 actual isolated manager revoke removes linked outlet grants; same JWT denied next read/write, no stock mutation; private guest same-JWT receptionist revoke PASS; physical open tab pending. |
| P006 | 01 | P1 | Sample to real property | No dummy records, opening balances or sample revenue. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; Exact integrated #456 static 144799243028, CI 47260732566 new hotel onboarding creates no invented rooms PASS; financial opening balance and full real migration acceptance pending. |
| P007 | 19 | P0 | Identical room codes in two properties | Search and records remain tenant-scoped. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; New isolated native regression for two same room numbers, real Auth owners, direct number/known-ID RLS, workspace scope and forged quote; written, CI pending, no production test data. |
| P008 | 15 | P0 | Import old property data | Preview dates, balances, source IDs; prevent duplicate active records. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P009 | 02 | P1 | Interrupted forgot-password/Google login | Safe resume, correct role, retain cart/non-sensitive draft. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P010 | 21 | P1 | Subscription/verification pending | Explicit setup status; local operations follow entitlements. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P011 | 04 | P0 | Phone group booking: three rooms, two nights | Available dates, exact agreed total and source-once allocation. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P012 | 04 | P0 | Two receptionists reserve last room | One commits; conflict and alternatives for second. | BLOCKED / NOT RUN | PR #431 isolated 77-check hotel suite: two distinct receptionists, one future reservation and folio; full device/operator acceptance pending. |
| P013 | 04 | P0 | Noon arrival after 11 AM checkout | Nonoverlapping interval and readiness validated. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P014 | 04 | P0 | Room empty now but reserved tomorrow | Reject overlapping interval. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P015 | 04 | P1 | Maintenance block after quote | Recheck under transaction lock. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P016 | 06 | P0 | Same-day check-in/out | Explicit valid timed interval; reject end <= start. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P017 | 07 | P0 | Extend booking from two to three nights | Requote extra night, retain payments, reject overlap. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P018 | 04 | P0 | Cancel one room from group | Selected cancellation, approved refund/retention, preserve others. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P019 | 06 | P0 | Partial group arrival | Only selected rooms; apply shared advance once. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P020 | 04 | P0 | No-show after advance | Configured policy, reason, audited refund/retention. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P021 | 05 | P0 | Retry booking after advance | One booking and receipt per request key. | BLOCKED / NOT RUN | Main 47029076754 hotel suite: same request replay and group advance preservation passed; lost-response real operator journey pending. |
| P022 | 04 | P1 | Indivisible group package | Deterministic exact paise allocation. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P023 | 04 | P0 | Adults/children exceed capacity | Per-room validation and alternatives. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P024 | 07 | P0 | Move conflicts with future reservation | Lock remaining interval; preserve folio and move history. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P025 | 07 | P0 | Extend into next reservation | Reject conflict, safe available-room alternative. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P026 | 07 | P0 | Early/late checkout | Review authorized rent/terms; no silent charges or date changes. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P027 | 20 | P1 | Public customer hotel enquiry | Not confirmation; recheck availability before acceptance. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P028 | 04 | P0 | Manual OTA entry | Actual source/reference; no fabricated synchronization. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P029 | 05 | P0 | Welcome fails/opt-out | Manual fallback, truthful delivery, no private data in open link. | BLOCKED / NOT RUN | Approved messaging sender/consent/delivery; manual fallback separate. |
| P030 | 04 | P1 | Returning guest same phone | Permitted profile match, confirm identity, no blind overwrite. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P031 | 06 | P0 | Front ID succeeds, back fails | Retain front privately, retry back, no partial stay. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; Exact integrated #456 static 144799243028, CI 47260732566 synthetic PDF/front+back required and front retake retains back; native 144799243209 reserved-to-check-in missing back rejected, existing reservation retained, actual private photo pair required PASS; physical interrupted-upload case pending. |
| P032 | 06 | P0 | Android camera denied | File-picker/manual fallback, validation and retry. | BLOCKED / NOT RUN | Physical Android camera unavailable. |
| P033 | 06 | P0 | Wrong person opens pre-check-in | Secure booking-specific authorization; no other guest data. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P034 | 06 | P1 | Pre-check-in replay | Single linked submission or versioned correction. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P035 | 06 | P0 | Existing guest ID update | Private copy, audit, required history. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P036 | 06 | P1 | Foreign/OCI guest | Specialized required registration before occupancy. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P037 | 06 | P0 | Check-in response lost after commit | Same stay/receipt/register serial. | BLOCKED / NOT RUN | Main 47029076754 hotel suite: same request replay passed; authenticated lost-response check-in/register acceptance pending. |
| P038 | 06 | P0 | Two staff check in same booking | One arrival; stale staff reload. | BLOCKED / NOT RUN | Main 47029076754 hotel suite: concurrent check-in produces one stay/folio winner; separate staff/device acceptance pending. |
| P039 | 06 | P0 | Advance already paid | Apply original collection once. | BLOCKED / NOT RUN | Main 47029076754 hotel suite: group transaction preserves one existing advance; full operator/ledger acceptance pending. |
| P040 | 07 | P0 | Guest room transfer | Preserve charges and source; move occupancy. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P041 | 08 | P0 | Checkout with pending room order | Resolve/cancel first or controlled policy. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P042 | 08 | P0 | Cash and UPI checkout | Exact tender sum and account attribution. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P043 | 08 | P0 | Authorized guest due | Receivable/due date, not fake receipt. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P044 | 08 | P0 | Deposit part applied, part returned | Separate liability, applied amount and actual return method. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P045 | 07 | P0 | Checkout retry after timeout | Same invoice, one checkout event and cleaning task. | BLOCKED / NOT RUN | PR #431 isolated suite: new-key checkout replay rejected with unchanged invoice snapshot, ledger entry count and event. Full housekeeping/device acceptance pending. |
| P046 | 07 | P0 | Maintenance-blocked checkout room | Do not mark ready. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P047 | 07 | P1 | Housekeeping disabled | No cleaning task; ready only if otherwise unblocked. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P048 | 08 | P0 | Old invoice reprint after rate change | Stable invoice number and original tax/items; no sale. | BLOCKED / NOT RUN | Main 47029076754 hotel suite: credit recovery preserves original invoice; 10 production snapshots match invoice numbers; complete reprint acceptance pending. |
| P049 | 08 | P0 | Guest PDF/WhatsApp bill | No ID photo/full ID/private guest token. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P050 | 15 | P0 | Historical stay import | Original service/receipt dates, source identity, no live occupancy. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P051 | 12 | P0 | Rapidly add ten identical POS items | Correct quantity and total, no duplicate add. | BLOCKED / NOT RUN | #434 reproduced invalid quantity mutation; fixed static suite verifies rapid increments to ten with one line/exact total; operator speed/device acceptance pending. |
| P052 | 12 | P1 | Two variants of dish | Separate lines; verified snapshot. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P053 | 12 | P1 | Unavailable item in stale draft | Revalidate at issue; remove/substitute or authorized override. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P054 | 12 | P1 | Price changes while draft open | Explicit reviewed quote/reprice; preserve authorized original. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P055 | 12 | P0 | Accidental cart clear | Confirm/restore draft; no sale. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P056 | 12 | P1 | Draft during network loss | Retain scoped non-sensitive draft; no unverified final paid bill. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P057 | 12 | P0 | Issue double tap | One source request, bill number and stock movement. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P058 | 12 | P0 | Dine-in/takeaway | Same engine, correct service and collection. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; Exact integrated #456 native 144799243209, CI 47260732566 actual isolated takeaway and dine-in POS preserve service details and complete without courier handoff or OTP PASS; operator/tender acceptance open. |
| P059 | 12 | P0 | POS room charge after checkout | Reject stale stay; retain draft for reassignment. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P060 | 12 | P0 | Room food charge 220 | One restaurant sale/linked receivable; no cash or double revenue. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P061 | 12 | P1 | Khata collection after credit sale | Reduce receivable; collection not sale. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P062 | 12 | P0 | Split cash/card/UPI | Valid methods, paise total and accounts. | BLOCKED / NOT RUN | #434 before-fix negative tender failure corrected; 1557 static tests pass; actual split tender account reconciliation and operator acceptance pending. |
| P063 | 12 | P0 | Cashier discount beyond permission | Owner approval/reason; server rejects unauthorized. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P064 | 12 | P0 | Void issued bill | Preserve original, audited financial/stock reversal. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P065 | 12 | P0 | Printer jam/share failure | Retry same receipt, no bill/quota duplication. | BLOCKED / NOT RUN | Physical printer/share acceptance unavailable. |
| P066 | 13 | P1 | Menu channel flags | POS/room-only tea; online/QR eligibility configured. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; Exact integrated #456 native 144799243209, CI 47260732566 actual isolated menu/variant creation/replay, private POS/room channel separation and denied staff writes PASS; real public menu/QR operator acceptance open. |
| P067 | 13 | P0 | Table QR customer scan | Property read-only menu; no login or marketplace order forced. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P068 | 13 | P1 | Nonveg dish on pure veg listing | Correct classification and enforce filters. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P069 | 15 | P0 | Historical bill without reference | Flag missing source; prevent silent duplicate. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P070 | 12 | P1 | GST toggled after old sale | Keep original snapshot; new rules only for new bills. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P071 | 02 | P0 | UPI debited and customer closes app | Provider/webhook recovery of canonical order; no new payment. | BLOCKED / NOT RUN | #429 exact-head 22/22 CI incl signed webhook and durable claims; actual provider-backed recovery pending. |
| P072 | 02 | P0 | Delayed Cashfree authorization | Pending, never fulfill from screenshot/redirect alone. | BLOCKED / NOT RUN | #429 22/22 isolated/mocked CI; real delayed provider authorization and reconciliation pending. |
| P073 | 02 | P0 | Duplicate verified webhook | One payment event/order/receipt. | BLOCKED / NOT RUN | #429 22/22 CI includes duplicate signed webhook and recovery; actual provider replay acceptance pending. |
| P074 | 02 | P0 | Wrong amount/foreign reference | Reject mismatch with canonical quote and outlet scope. | BLOCKED / NOT RUN | #429 22/22 CI includes canonical mismatch/foreign scope; provider acceptance pending. |
| P075 | 02 | P0 | Old checkout lock | Safe cancel/expire; cart kept, original reconciled before retry. | BLOCKED / NOT RUN | #429 durable claim and terminal evidence, distinct-connection claim race passed; production migration/provider-backed old intent reconciliation pending. |
| P076 | 02 | P0 | Confirmed order while Owner locked | Durable queue, notification and reopen recovery. | BLOCKED / NOT RUN | #428 exact-head and main QA passed, Pages deployment 47019081812 verified; locked Android + authorized paid-order acceptance pending. |
| P077 | 03 | P1 | Owner accepts during network loss | Retry one transition. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P078 | 03 | P0 | Two staff accept same order | Single valid transition and preparation. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P079 | 03 | P0 | Reject after verified payment | Authorized refund; provider-confirmed status to customer. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P080 | 03 | P0 | Wrong handover OTP | Block, rate-limit and support fallback. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P081 | 03 | P0 | Cancel after handover | Authorized correction/refund; no silent reversal. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P082 | 02 | P0 | Notification opened after session expiry | Authenticate and open scoped record, retain queue recovery. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P083 | 02 | P0 | Customer changes address after quote | Revalidate serviceability, charges, minimum, stock and price. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P084 | 02 | P0 | Restaurant closes mid-order | Paid order remains visible; block new orders as configured. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P085 | 02 | P0 | Duplicate notifications | Deduplicate alert; keep operational order visible. | BLOCKED / NOT RUN | #428 exact-head and main QA passed, Pages live verified; notification dedup/full device acceptance pending. |
| P086 | 03 | P0 | Bank settlement differs from gateway | Separate clearing, fees, refund, payout and bank evidence. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. |
| P087 | 09 | P0 | Permanent room QR without active stay | Require stay-specific authorization; no private access/order. | BLOCKED / NOT RUN | #433 54/54 isolated suite: room identity cannot substitute for active scoped token; physical QR and production acceptance pending. |
| P088 | 09 | P0 | Expired session after checkout | Invalidate service access; authorized receipt route only. | BLOCKED / NOT RUN | #432 receipt privacy live; #433 active-stay token revocation isolated 54/54; production service UI/device pending. |
| P089 | 09 | P0 | Guest moves rooms | Revoke old room access, rebind stay, preserve folio. | BLOCKED / NOT RUN | #433 54/54 isolated transfer/revocation and return tests; operator move pending. |
| P090 | 09 | P0 | Manually altered room ID | Deny other room/property; no names or charges leaked. | BLOCKED / NOT RUN | #433 54/54 token scope/foreign property denial; production API acceptance pending. |
| P091 | 09 | P1 | Hotel own restaurant | Only authorized property menu; no competitors. | BLOCKED / NOT RUN | #433 own approved public outlet menu and variants canonical quote tested; private own-outlet authorization pending. |
| P092 | 09 | P1 | Hotel-only property | Food off by default; only enabled services. | BLOCKED / NOT RUN | #433 hotel-only food denied; free assistance allowed and disabled housekeeping denied; operator acceptance pending. |
| P093 | 10 | P0 | Guest orders two tea | Server price/channel, durable pending order; no final charge. | BLOCKED / NOT RUN | #433 54/54 isolated guest request pending with no posting; guest UI committed; mobile/operator acceptance pending. |
| P094 | 10 | P0 | Slow network double order | Same key once; distinct intentional reorder allowed. | BLOCKED / NOT RUN | #433 same-key replay/changed payload and distinct reorder tests passed; network/device acceptance pending. |
| P095 | 10 | P0 | Kitchen rejects item | No final charge; guest status and pending reference resolved. | BLOCKED / NOT RUN | #433 kitchen rejection no charge or stock tests passed; guest status/operator acceptance pending. |
| P096 | 10 | P0 | Fulfillment replay | One final folio charge and stock event. | BLOCKED / NOT RUN | #433 one canonical fulfillment/order/folio/recipe and no receipt, exact replay passed; actual final ledger acceptance pending. |
| P097 | 10 | P0 | Checkout races with guest order | Atomic valid order or stay closed; no orphan. | BLOCKED / NOT RUN | #433 separate-connection race both lock orders verified; no orphan and one invoice; production operator acceptance pending. |
| P098 | 11 | P0 | Free drinking water | Task only; no sale/payment. | BLOCKED / NOT RUN | #433 no financial posting for free service, scoped UI committed; device acceptance pending. |
| P099 | 11 | P0 | Room boy accepts on two devices | Single assignment/state history; no unauthorized data. | BLOCKED / NOT RUN | #433 actual separate-connection competing staff and same-actor claim pass; assignment scope verified; physical two-device acceptance pending. |
| P100 | 11 | P1 | Overdue task | Manager escalation and guest progress despite lost push. | BLOCKED / NOT RUN | #433 overdue marker/queue recovery staged; proposed 15 min threshold; manager/push device acceptance pending. |
| P101 | 11 | P0 | Guest requests checkout | Reception reviews pending charges; no auto occupancy change. | BLOCKED / NOT RUN | #433 checkout request does not change occupancy and actual closure resolves task in isolated tests; reception acceptance pending. |
| P102 | 11 | P0 | No guest smartphone/internet | Reception manual route uses same canonical queue. | BLOCKED / NOT RUN | #433 manual reception free-service canonical queue tested; manual food intake and offline operator acceptance pending. #433 exact 394ffda [47364172934](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47364172934) 22/22; exact 7a1c3cb [47365405238](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47365405238) 22/22 PASS; [room integration 145153743880](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47365405238/job/145153743880) 75/75 and [static 145153743480](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47365405238/job/145153743480) six new reception cart/recovery tests PASS, 1620/1620 Node. Browser Web Locks support, actual reception operator/device, compatible production activation and recovery remain open; no full acceptance. #433 new [7d0def2](https://github.com/gauravjoshi2999/restaurant-os/commit/7d0def2356169bd7be47bed3d83fe0b6791ba4e2), [47368054462/job/145163149464](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47368054462/job/145163149464) native disposable Supabase Auth/PostgREST PASS: entry-only reception JWT, same-key simultaneous submit one task, original-recorder recovery, foreign/anonymous/role denial, rejection without sale/folio charge, permission revoked same JWT denial. Full CI 21/22 at observation. No physical operator or production acceptance. |
| P103 | 14 | P0 | Business day crosses midnight | Configured 11 AM boundary; preserve timestamps. | BLOCKED / NOT RUN | Main operations job 144026498197 isolated 11AM cutoff and historical POS date conflict checks pass; actual day reconciliation pending. |
| P104 | 14 | P0 | Cash 5000 and UPI 7720 | Only cash in drawer, separate UPI account. | BLOCKED / NOT RUN | Main cashbook job 144026498449 verifies cash-only source totals and method separation; exact requested split/account operator reconciliation pending. |
| P105 | 14 | P0 | Advance before rent earned | Collection/liability separate, applied once. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; #435 exact-main native Auth/Storage QA 144035939496: two-room reservation writes one advance after replay; cancellation preserves retained fee/returned amount. Full liability/application and signed-in reconciliation remain pending. #437 native 144178791461 PASS isolated reservation advance classification; actual reconciliation pending. #437 exact 9c67220a native 144207940674 PASS isolated advance classification; operator reconciliation remains. |
| P106 | 14 | P0 | Transfer cash to bank | Transfer, not revenue/expense. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. #437 native 144178791461 PASS isolated opening/transfer classification; real bank reconciliation pending. #437 exact native 144207940674 PASS opening/transfer separated; real statement pairing pending. |
| P107 | 17 | P0 | Partial supplier payment | Purchase, receipt, actual payment, payable distinct. | BLOCKED / NOT RUN | Main operations job 144026498197 partial receiving, supplier cap/replay pass; actual invoice/receipt/payable reconciliation pending. |
| P108 | 14 | P0 | Unpaid expense | Payable/accrual, no cash outflow before payment. | BLOCKED / NOT RUN | Main operations job 144026498197 payable expense separated from actual receipt/cash, historical unpaid posting candidate tested; production operator acceptance pending.; #435 exact-main Operations 144035939398: bill/receipt/cash separation, canonical historical unpaid expense and pause passed; actual operator reconciliation pending. |
| P109 | 14 | P0 | Negative API amount | Reject or authorized reversal. | BLOCKED / NOT RUN | #435 rejects invalid cash counts and stale source before RPC; 1558 unit tests and targeted UI checks pass; full CI rerun and API/account correction acceptance pending. |
| P110 | 16 | P1 | Historical month closed then edit | Controlled reopen/correction and audit. | BLOCKED / NOT RUN | Daily closing immutability/reopen and legacy version guards tested; #435 original reviewed proof bound; full month controlled correction/acceptance pending. #437 native 144178791461 PASS completed-month snapshot replay and reopen; no final month lock. #437 exact 22/22 CI and native 144207940674 PASS replay/reopen; missing closing UX candidate tested; actual month closure not certified. |
| P111 | 15 | P0 | Receipt date differs from service date | Correct reporting basis; unknown dates flagged. | BLOCKED / NOT RUN | Historical job 144026498017 receipt-vs-service dates and unknown dates tested; production report/operator acceptance pending.; #435 exact-main Historical 144035939543: original bill and receipt dates, unknown legacy date and future-date/tenant guards passed; actual reports and operator acceptance pending. #437 native 144178791461 PASS original dates and unknown scope. #437 exact native 144207940674 PASS original date scopes and unknown preservation; source receipt evidence pending. #437 new staged [0f4141c](https://github.com/gauravjoshi2999/restaurant-os/commit/0f4141c056bae7d29aad0a223693322fd90bbc27) exact historical bill/dated/undated receipt paise sums by separate date basis, validated UI, isolated/native regressions written. New head CI not yet returned; no new PASS claim, no historical posting. #437 [c80a0c8](https://github.com/gauravjoshi2999/restaurant-os/commit/c80a0c8df08eeece24b701757b9103c13c8802ea) staged validated accounting review snapshot export retaining exact selected period and separate historical date bases. New UI tests written; CI absent at observation. Historical posting and reconciliation not certified. |
| P112 | 15 | P0 | Import same old bill twice | Stable source and preview prevent duplicates. | BLOCKED / NOT RUN | Historical job 144026498017 duplicate reference/replay/atomic rollback tests pass on candidates; live bulk RPC absent, production import gate pending.; #435 exact-main Historical 144035939543: atomic room/POS candidate, duplicate reference, changed/partial replay and rollback passed; production bulk activation not established. |
| P113 | 16 | P0 | Physical cash variance 100 | Variance and reason, no fabricated balancing entry. | BLOCKED / NOT RUN | Main cashbook closing/variance reason guards passed; #435 strict count and original source review tested; full actual physical discrepancy acceptance pending. |
| P114 | 14 | P1 | Food sale linked to hotel folio | One combined sale; collection separately. | BLOCKED / NOT RUN | #433 one linked room charge with one canonical order; existing production ledger excludes room-linked standalone sale; actual combined bill/receipt reconciliation pending. |
| P115 | 17 | P0 | Stock receive after purchase | One linked receipt per actual quantity; partial receive. | BLOCKED / NOT RUN | Main operations job 144026498197 partial receiving/stale guard/replay passed; actual goods-receipt operator acceptance pending. |
| P116 | 17 | P0 | Recipe stock insufficient | Explicit control; no hidden negative/duplicate consumption. | BLOCKED / NOT RUN | Main operations job 144026498197 recipe shortage rollback/replay and inventory OFF behavior pass; actual stock acceptance pending.; #435 exact-main Operations 144035939398: physical-count stale review, wastage, recipe shortage/replay, cashier/room hooks and rollback/OFF skip passed; physical inventory acceptance pending. |
| P117 | 17 | P0 | Order cancelled after cooking | Wastage/return as appropriate; no blind restock. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; #439 isolated Operations 144070623934 PASS cooked consumption retained after persisted cancellation, retry denied; actual cancellation RPC and return/waste workflow remain separate. |
| P118 | 17 | P0 | Supplier payment exceeds due | Reject or explicit separate advance. | BLOCKED / NOT RUN | Main operations job 144026498197 supplier cap/replay pass; operator statement reconciliation pending. |
| P119 | 18 | P0 | Staff advance replay | Idempotent payout, salary deduction once. | BLOCKED / NOT RUN | Main operations job 144026498197 staff advance correction/canonical caps/replay passed; actual payroll reconciliation pending. |
| P120 | 18 | P0 | Attendance edit after approved payroll | Authorized audited correction/recalculation. | BLOCKED / NOT RUN | Main operations job 144026498197 attendance correction and payroll recall/reapprove/payment cap passed; actual operator acceptance pending.; #435 exact-main Operations 144035939398: attendance conflict/correction and payroll recall/reapprove/payment cap passed; operator approval/settlement acceptance pending. #454 prior [47274368516/job/144844426254](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47274368516/job/144844426254) actual separate-session payroll vs attendance and immutable original recorder/audit actor PASS, 22/22 CI. New staged [39eb87e](https://github.com/gauravjoshi2999/restaurant-os/commit/39eb87e809c4aee1bae243315b42c416247d8faa) protects approved leave basis, new concurrency and canonical approval/cancel regressions written, exact new CI not yet returned. Paid correction/recalculation remains blocked; no production mutation. #454 [c59236a](https://github.com/gauravjoshi2999/restaurant-os/commit/c59236a3ff86cf6cacc74e67cc45e47a12403128) staged owner-only read-only paid salary recalculation preflight against canonical approved closing and recorded payments, fixed already-applied advances, source version, increased due/excess separate, no money/approval mutation. New operations tests written, CI absent at observation. Final paid correction posting and Owner UI NOT RUN/not complete. |
| P121 | 18 | P0 | Partial salary and bonus | Accrual vs payment; authorized deductions. | BLOCKED / NOT RUN | Main operations job 144026498197 approved salary/advance correction and payout cap passed; full partial salary+bonus evidence pending. #454 [c59236a](https://github.com/gauravjoshi2999/restaurant-os/commit/c59236a3ff86cf6cacc74e67cc45e47a12403128) staged review of revised gross, bonus and deductions vs recorded partial payments; no refund, payment or ledger posting. Exact CI not returned; tests NOT RUN at observation. |
| P122 | 18 | P0 | Staff departure with salary due | Deactivate access; preserve payroll and settle. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; #438 exact-head Operations 144067328343 PASS inactive employment preserves approved salary/attendance and remaining approved due can settle; 22/22 CI, merged af6110410; final-month unapproved payroll and login/actual operator acceptance pending. |
| P123 | 18 | P0 | Overlapping approved leave | Date conflict and no duplicate deduction. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; #438 exact-head Operations 144067328343 PASS second overlapping leave approval/new request denied; 22/22 CI merged af6110410, actual operator acceptance pending. #454 prior [47274368516/job/144844426254](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47274368516/job/144844426254) actual two-session overlap conflict PASS. New staged [39eb87e](https://github.com/gauravjoshi2999/restaurant-os/commit/39eb87e809c4aee1bae243315b42c416247d8faa) serializes effective leave against approved payroll; new tests NOT RUN at observation. |
| P124 | 16 | P0 | Incomplete profit costs | Show incomplete data; no actual-profit claim. | BLOCKED / NOT RUN | Existing P&L working draft warns incomplete evidence; source/cost and statement verification pending. #437 native 144178791461 PASS isolated accounting source classification. #437 exact native 144207940674 PASS incomplete financial evidence does not claim profit/bank; actual costs pending. |
| P125 | 16 | P0 | Previous month report filter | Original dates reconcile; export matches filter. | BLOCKED / NOT RUN | Existing historical date guards and report CSV paths tested; exact month report/source/CSV reconciliation pending. #437 native 144178791461 PASS original date scopes; production import pending. #437 exact native 144207940674 PASS independent historical date scopes; real export/reconciliation pending. #437 staged [0f4141c](https://github.com/gauravjoshi2999/restaurant-os/commit/0f4141c056bae7d29aad0a223693322fd90bbc27) period-selected historical reference amounts kept separate from canonical reports; new tests NOT RUN at observation. Actual export/financial reconciliation and operator acceptance remain open. #437 [c80a0c8](https://github.com/gauravjoshi2999/restaurant-os/commit/c80a0c8df08eeece24b701757b9103c13c8802ea) staged read-only CSV of validated same-period review with distinct reference bases, blank unknown, partial coverage and date exceptions; stale property/period/dialog guard. Exact CI absent; tests NOT RUN. No final certified reporting. |
| P126 | 19 | P0 | Property switch mid-report | Clear old scoped data; no cache leak. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; #456 prior exact CI 47259270215 static job 144794399721 PASS actual isolated Chromium delayed report, zero stale exports, old host retired, late BITE_STALE_SCOPE; production two-property operator reload still pending.; Exact integrated #456 static 144799243028, CI 47260732566 PASS delayed report rejected BITE_STALE_SCOPE, zero stale exports, old host retired; #456 merged e8498018; exact Main and live/actual property switch pending. |
| P127 | 19 | P1 | Reception changes finance by URL | Server denial, not just hidden menu. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; Production read-only catalog confirms bite_save_staff_access enforces current property owner; actual receptionist direct API denial test remains. #446 exact-main native QA 144178209654: actual receptionist direct finance/settings and self-elevation denial, no mutation; production operator acceptance pending. #446 Main native 144178209654 PASS direct server denial; Pages 47086545391 verified. |
| P128 | 19 | P0 | Anon private guest photo | Storage denies; authorized scoped short-lived access. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; #435 exact-main native Auth/Storage 144035939496: private guest upload, unchanged no-store Edge byte download, direct/public/signed URL denial passed in isolated environment; production signed-in/physical ID acceptance pending. |
| P129 | 19 | P0 | Owner A queries Owner B | No cross-tenant reads/writes with known IDs. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; #435 exact-main Cashbook 144035939537 and native Auth/Storage 144035939496: cross-tenant RLS and foreign-owner denial pass; complete known-ID endpoint matrix and real operator acceptance pending. |
| P130 | 19 | P0 | Manager revoked while tab open | Next protected action denied; refresh permissions. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; #435 exact-main native Auth/Storage 144035939496: same-JWT receptionist revocation enforced by actual test Edge/Auth/RLS; manager revocation and physical open-tab acceptance pending.; #439 isolated Operations 144070623934 PASS same authenticated manager session denied next read/write after separate connection revocation; no new stock row. Live revocation RPC source removes linked non-owner outlet grants; full Owner UI/physical open-tab acceptance pending. #446 exact-main native QA 144178209654: actual Owner revocation removes outlet grants and same real manager JWT denies next read/write, no stock mutation; physical open-tab acceptance pending. #446 Main native 144178209654 PASS same-JWT revocation; physical open tab pending. |
| P131 | 19 | P0 | Support admin views guest IDs | Necessary audited scope only. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; #456 4389077e native CI 47260240439 job 144797621636 PASS actual isolated support/dual-role Admin denial, wrong-scope denial, Owner/Reception audited request and no positive audit for denied calls. Read-only live catalog confirmed private buckets and explicit Admin membership exclusion. New screenshot review guard and integrated CI/actual operator acceptance pending.; Exact integrated #456 native 144799243209, CI 47260732566 PASS dual role/wrong-scope denial, authorized audit only; static 144799243028 screenshot privacy review regression PASS; #456 merged; production operator acceptance pending. |
| P132 | 22 | P1 | Android 320 px keyboard | Required field and submit visible/scrollable. | BLOCKED / NOT RUN | Physical Android keyboard acceptance unavailable. |
| P133 | 22 | P1 | Hindi/English selection | Actual controls, errors and dates consistent and persistent. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; #456 prior exact CI 47259270215 static job 144794399721: 71 English routes, zero failures, one candidate stored user-entered bill names. Shared locale date fix and both-language reload regression added; exact integrated CI pending, remaining labels/errors/devices not fully accepted.; Exact integrated #456 static 144799243028, CI 47260732566 PASS date locale, property preference isolation, actual Settings English/Hindi saves survive reload; 71 English routes zero failures (one stored-name review); device, other labels/errors remain open. |
| P134 | 22 | P1 | Poor-network cold login | Measured first usable time; honest progress, no old flash. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently.; #456 prior exact CI 47259270215 static job 144794399721: new watchdog generation and stale sign-out regression PASS; five-width stalled-session and early boot dependency recovery PASS. Integrated CI and actual cold-login first usable timing on device pending.; Exact integrated #456 static 144799243028, CI 47260732566 PASS watchdog and sign-out delayed access/cloud baseline regressions; physical measured first usable cold-login remains open. |
| P135 | 12 | P0 | API timeout generating bill | Safe retry, same receipt. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. #450 native 144225372248 PASS concurrent actual REST POS one sale/two tenders. #451 candidate scoped read-only original receipt recovery; prior static frontend PASS, full integrated CI and operator acceptance pending. |
| P136 | 03 | P1 | Android notifications denied | Settings guidance and durable queue; no sound guarantee. | BLOCKED / NOT RUN | Physical Android notification permission test unavailable.; Existing Android settings/manual fallback and server NOT_VERIFIED guards maintained; new bilingual explicit Orders recovery guidance and no-send regression added; exact CI and actual Android notification permission test pending. |
| P137 | 21 | P0 | Subscription receipt reprint | No extra usage/payment. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. Candidate native paid receipt history replay and usage invariance test added; exact CI and actual print pending. #449 native 144189386608 PASS repeated history/POS retry without duplicate receipt or usage; physical reprint pending. #449 exact Main 22/22 CI and live Pages 47094567959 verified; isolated repeated receipt history/POS retry PASS; physical reprint pending.; Exact integrated #456 native 144799243209, CI 47260732566 PASS repeated verified receipt history and POS retry preserve one receipt and usage event; denied other/staff; actual print pending. |
| P138 | 21 | P0 | Subscription expired with occupied guest | Safe existing checkout, invoice/export; policy for new actions. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. Candidate native expired paid term occupied checkout and invoice continuity test added; exact CI, export and approved new-action policy pending. #449 native 144189386608 PASS existing occupied stay checkout and old invoice after expiry; new-action policy/export pending. #449 exact Main 22/22 and live Pages verified; isolated expired term checkout/invoice continuity PASS; export/new-action policy pending.; Exact integrated #456 native 144799243209, CI 47260732566 PASS expired paid term existing occupied guest checkout, invoice, receipt/usage continuity; authorized export and new-action policy not certified. |
| P139 | 23 | P0 | Provider sandbox payment/refund | Signature, pending, success, failure and settlement evidence. | BLOCKED / NOT RUN | Authorized provider sandbox/refund/settlement evidence unavailable. #429 former exact-head CI successful; new main-integrated head 4980c326 CI 47085522923 queued. Live DB aggregate only; no actual provider-backed reconciliation. #429 exact b5ca5fce static 144210529047 four new mocked guard subtests PASS and cashbook 144210529391 isolated durable claim/race PASS; full CI last 21/22. No actual provider acceptance. #429 exact 867dbd1 [47365749962](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47365749962) 21/22 PASS at observation, [static 145154946048](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47365749962/job/145154946048) 1685/1685 Node tests, three new malformed/duplicate/distinct payment entity proof mocks PASS. Full static browser job still in progress. No actual provider-backed acceptance. #429 final exact 867dbd1 [47365749962](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47365749962) 22/22 PASS, prior Node/mock evidence confirmed. Actual Cashfree sandbox/refund/settlement and historical unresolved provider reconciliation remain BLOCKED; no production activation. |
| P140 | 23 | P0 | Isolated backup restore | DB/private documents recoverable, balance reconciliation and recovery time. | BLOCKED / NOT RUN | Production and private-document restore evidence unavailable. #446 exact-main isolated PostgreSQL 17 job 144178209860 actual dump/restore and selected fingerprint/RLS/ACL/authorized workspace parity PASS. Candidate adds synthetic money aggregate parity, foreign-owner denial and elapsed timing; new evidence pending. Native Auth/Storage bytes and actual production recovery remain blocked. #447 isolated 144182439466 PASS synthetic PostgreSQL restored financial digests and foreign denial (1s); #448 native 144184032064 PASS synthetic private object restore, digest and same-JWT denial (161ms). Production full backup/Auth/Storage recovery remains open. #447 merged with 22/22 CI; isolated financial restore PASS (1s). #448 prior native job 144184032064 PASS single synthetic private object recovery (161ms), hash and revoked-session denial. Production metadata counts match; actual hosted backup/bytes/Auth restore and operator reconciliation remain NOT RUN. #448 native 144189954096 PASS synthetic private object recovery 137ms; production recovery remains NOT RUN. #449 exact Main live Pages verified, #437 exact native 144207940674 PASS synthetic private object recovery 135ms; actual hosted backup/bytes/Auth restore and actual RTO remain NOT RUN.; Exact integrated #456 native 144799243209, CI 47260732566 PASS actual isolated synthetic private object loss/restore digest, unchanged metadata, same-JWT denial; real encrypted production DB/Auth/Storage backup and isolated restore remain BLOCKED. |
| P141 | 22 | P1 | Rollback with cached old UI | Compatible APIs/flags; no data regression. | BLOCKED / NOT RUN | Scenario-specific end-to-end evidence not yet recorded; execute independently. Original exact freshness blob 83763d30 local VM 2/4 PASS (two reproduced rollback/dismiss defects); fixed c0d88f81 / regression abb106e9 local 4/4 PASS; candidate adds four critical asset byte checks and mixed-rollback regression; integrated CI and physical/backend rollback acceptance pending. #450 exact CI 22/22 and merged b1e10a31; local Python 11/11 PASS; new Main Pages and actual physical/backend rollback pending.; #455 integrated CI 47258624584 22/22 PASS, static 144792210346 seven timeout/rollback tests PASS; squash merged c2b93047c2008fbe65276be14853ccf5cd67c986. Main CI 47260449893 and actual Pages pending. Physical cached WebView/rollback acceptance open.; Actual #455 Main 47260449893 22/22 and Pages 47261611116 2/2 PASS, live exact c2b93047; integrated #456 seven rollback cases PASS; physical cached APK/API rollback acceptance open. |
| P142 | 24 | P0 | Seven real business-day closings | Operator verifies records, receipts, actual cash and exceptions. | BLOCKED / NOT RUN | Seven actual operator closing sign-offs unavailable. Actual November project closing aggregate zero; seven real business-day operator signoffs not provided. No inferred balances. |

## Prototype workflow investigation targets (L001–L125)

Prototype result is retained; production remains unverified. Source criteria and recommendation are summarized for triage. Review current server guards and existing tests before changes, and link related P rows and original V1 gates.

| ID | Batch | Original prototype result | Investigation/criterion | Current production acceptance |
| --- | --- | --- | --- | --- |
| L001 | 04 | MISMATCH | Future overlapping reservation: room 103 duplicated, records 3→4; locked interval validation. | BLOCKED / NOT RUN |
| L002 | 04 | PASS | Reversed date rejected; server date validation. | BLOCKED / NOT RUN |
| L003 | 04 | PASS | Zero-duration date-only rejected; explicit timed day-use. | BLOCKED / NOT RUN |
| L004 | 08 | PASS | Overpayment rejected; locked balance or approved deposit/credit. | BLOCKED / NOT RUN |
| L005 | 08 | PASS | Negative receipt rejected; audited reversal. | BLOCKED / NOT RUN |
| L006 | 05 | MISMATCH | Payment replay added 200 instead of 100; persistent request and receipt uniqueness. | BLOCKED / NOT RUN |
| L007 | 07 | PASS | Occupied destination rejected. | BLOCKED / NOT RUN |
| L008 | 07 | PASS | Room move preserves rent/food/paid/deposit and canonical stay; revoke/rebind access. | BLOCKED / NOT RUN |
| L009 | 07 | MISMATCH | Move overlapped future room 103 booking; validate remaining stay interval under lock. | BLOCKED / NOT RUN |
| L010 | 04 | PASS | Group conflict rejects entire group. | BLOCKED / NOT RUN |
| L011 | 08 | MISMATCH | Negative extra at handler boundary: 0→-50; validate positive amount, audited reversal. | BLOCKED / NOT RUN |
| L012 | 07 | PASS | Housekeeping off: no cleanup task, ready when otherwise eligible. | BLOCKED / NOT RUN |
| L013 | 07 | PASS | Housekeeping on: one source-linked task. | BLOCKED / NOT RUN |
| L014 | 07 | MISMATCH | Repeat checkout created two invoices; atomic stable finalization and idempotent retry. | BLOCKED / NOT RUN |
| L015 | 17 | PASS | Stock outward cannot create negative stock without controlled policy. | BLOCKED / NOT RUN |
| L016 | 17 | PASS | Purchase payment cannot exceed total. | BLOCKED / NOT RUN |
| L017 | 17 | REVIEW | REVIEW: purchase increased records but stock unchanged; explicit receiving and linked source-once receipt. | BLOCKED / NOT RUN |
| L018 | 16 | PASS | Cash variance requires reason, no balancing fake. | BLOCKED / NOT RUN |
| L019 | 14 | PASS | Unpaid expense is payable, not cash. | BLOCKED / NOT RUN |
| L020 | 14 | MISMATCH | Negative expense -5 accepted at handler boundary; validate amount and correction workflow. | BLOCKED / NOT RUN |
| L021 | 19 | PASS | Hotel-only POS route guard. | BLOCKED / NOT RUN |
| L022 | 19 | PASS | Restaurant-only Hotel route guard. | BLOCKED / NOT RUN |
| L023 | 19 | PASS | Disabled inventory route hidden, history retained. | BLOCKED / NOT RUN |
| L024 | 22 | PASS | Nested Back restores list/filter/scroll. | BLOCKED / NOT RUN |
| L025 | 22 | PASS | Four agreed Home shortcuts. | BLOCKED / NOT RUN |
| L026 | 22 | PASS | Room action uses selected scoped ID. | BLOCKED / NOT RUN |
| L027 | 04 | PASS | Non-ready room 101 move denied. | BLOCKED / NOT RUN |
| L028 | 04 | PASS | Non-ready room 102 move denied. | BLOCKED / NOT RUN |
| L029 | 04 | PASS | Non-ready room 104 move denied. | BLOCKED / NOT RUN |
| L030 | 04 | PASS | Non-ready room 201 move denied. | BLOCKED / NOT RUN |
| L031 | 04 | PASS | Non-ready room 203 move denied. | BLOCKED / NOT RUN |
| L032 | 04 | PASS | Dec 1→Nov 30 interval invalid. | BLOCKED / NOT RUN |
| L033 | 04 | PASS | Dec 1→Dec 1 date-only invalid. | BLOCKED / NOT RUN |
| L034 | 04 | PASS | Dec 10→Dec 9 invalid. | BLOCKED / NOT RUN |
| L035 | 08 | PASS | Room 101 payment zero rejected. | BLOCKED / NOT RUN |
| L036 | 08 | PASS | Room 101 payment -1 rejected. | BLOCKED / NOT RUN |
| L037 | 08 | PASS | Room 101 excessive payment rejected. | BLOCKED / NOT RUN |
| L038 | 08 | PASS | Room 102 payment zero rejected. | BLOCKED / NOT RUN |
| L039 | 08 | PASS | Room 102 payment -1 rejected. | BLOCKED / NOT RUN |
| L040 | 08 | PASS | Room 102 excessive payment rejected. | BLOCKED / NOT RUN |
| L041 | 08 | PASS | Room 101 partial 100 receipt reduces due once. | BLOCKED / NOT RUN |
| L042 | 08 | PASS | Room 102 partial 100 receipt reduces due once. | BLOCKED / NOT RUN |
| L043 | 07 | PASS | Occupied room cannot set ready. | BLOCKED / NOT RUN |
| L044 | 07 | PASS | Occupied room cannot set cleaning. | BLOCKED / NOT RUN |
| L045 | 07 | PASS | Occupied room cannot set blocked via status bypass. | BLOCKED / NOT RUN |
| L046 | 07 | PASS | Vacant room ready. | BLOCKED / NOT RUN |
| L047 | 07 | PASS | Vacant room cleaning. | BLOCKED / NOT RUN |
| L048 | 07 | PASS | Vacant room blocked. | BLOCKED / NOT RUN |
| L049 | 07 | PASS | Stay extension Nov 28 boundary; re-quote and prevent overlap. | BLOCKED / NOT RUN |
| L050 | 07 | PASS | Stay extension Nov 30 boundary; re-quote and prevent overlap. | BLOCKED / NOT RUN |
| L051 | 07 | PASS | Stay extension Dec 2 boundary; re-quote and prevent overlap. | BLOCKED / NOT RUN |
| L052 | 10 | PASS | Room service refused for inactive room 103. | BLOCKED / NOT RUN |
| L053 | 10 | PASS | Room service refused for inactive room 104. | BLOCKED / NOT RUN |
| L054 | 10 | PASS | Room service refused for inactive room 201. | BLOCKED / NOT RUN |
| L055 | 10 | PASS | Room service refused for inactive room 203. | BLOCKED / NOT RUN |
| L056 | 10 | MISMATCH | Pending tea qty 1 increased food folio 620→660; pending not final charge. | BLOCKED / NOT RUN |
| L057 | 10 | MISMATCH | Pending tea qty 2 increased food folio 620→700; pending not final charge. | BLOCKED / NOT RUN |
| L058 | 10 | MISMATCH | Pending tea qty 5 increased food folio 620→820; pending not final charge. | BLOCKED / NOT RUN |
| L059 | 10 | MISMATCH | Room food qty 0 created order; reject invalid integral quantities. | BLOCKED / NOT RUN |
| L060 | 10 | MISMATCH | Room food qty -1 reduced folio and created order; reject. | BLOCKED / NOT RUN |
| L061 | 10 | MISMATCH | Room food qty 21 bypassed configured bound; enforce server bounds. | BLOCKED / NOT RUN |
| L062 | 10 | MISMATCH | Same chai request replay created two service records; unique key, intentional reorder distinct. | BLOCKED / NOT RUN |
| L063 | 10 | MISMATCH | Same sandwich request replay created two service records; unique key. | BLOCKED / NOT RUN |
| L064 | 04 | PASS | Exact duplicate room code rejected. | BLOCKED / NOT RUN |
| L065 | 04 | MISMATCH | Room code with spaces duplicated room 101; normalize before uniqueness. | BLOCKED / NOT RUN |
| L066 | 12 | PASS | Unavailable dish cannot add; server eligibility. | BLOCKED / NOT RUN |
| L067 | 12 | PASS | Add same item once; one line. | BLOCKED / NOT RUN |
| L068 | 12 | PASS | Add same item twice; one line. | BLOCKED / NOT RUN |
| L069 | 12 | PASS | Add same item five times; one line. | BLOCKED / NOT RUN |
| L070 | 12 | PASS | Minus final qty removes zero line. | BLOCKED / NOT RUN |
| L071 | 12 | PASS | Minus absent item ignored. | BLOCKED / NOT RUN |
| L072 | 12 | PASS | Empty POS bill rejected. | BLOCKED / NOT RUN |
| L073 | 12 | PASS | Cash issue once; clear draft. | BLOCKED / NOT RUN |
| L074 | 12 | PASS | UPI issue once; clear draft; distinguish provider verification. | BLOCKED / NOT RUN |
| L075 | 12 | PASS | POS inactive room 103 rejected, draft retained. | BLOCKED / NOT RUN |
| L076 | 12 | PASS | POS inactive room 104 rejected, draft retained. | BLOCKED / NOT RUN |
| L077 | 12 | PASS | POS inactive room 201 rejected, draft retained. | BLOCKED / NOT RUN |
| L078 | 12 | PASS | POS inactive room 203 rejected, draft retained. | BLOCKED / NOT RUN |
| L079 | 12 | PASS | POS active room 101: linked receivable, no cash/double sale. | BLOCKED / NOT RUN |
| L080 | 12 | PASS | POS active room 102: linked receivable, no cash/double sale. | BLOCKED / NOT RUN |
| L081 | 12 | PASS | Unknown customer credit rejected. | BLOCKED / NOT RUN |
| L082 | 12 | PASS | One sale/receivable, subsequent collection not sale. | BLOCKED / NOT RUN |
| L083 | 12 | PASS | Repeat after clear locally blocked; server replay required. | BLOCKED / NOT RUN |
| L084 | 12 | PASS | Draft retained on navigation; scoped recovery. | BLOCKED / NOT RUN |
| L085 | 12 | MISMATCH | Unknown POS tender accepted; server allowlist and no false payment. | BLOCKED / NOT RUN |
| L086 | 12 | REVIEW | REVIEW: unavailable dish issued from stale cart; revalidate or authorized override. | BLOCKED / NOT RUN |
| L087 | 12 | REVIEW | REVIEW: old price 240 vs new 290; explicit quote review and approved snapshot. | BLOCKED / NOT RUN |
| L088 | 03 | PASS | Preparing sample rendered; verify allowed server transition. | BLOCKED / NOT RUN |
| L089 | 03 | PASS | Ready sample rendered; verify allowed transition. | BLOCKED / NOT RUN |
| L090 | 03 | PASS | Completed sample rendered; verify OTP and transition. | BLOCKED / NOT RUN |
| L091 | 03 | MISMATCH | Order skipped new→completed; enforce canonical transitions. | BLOCKED / NOT RUN |
| L092 | 03 | MISMATCH | Handover without OTP completed; verify OTP server-side, rate limit. | BLOCKED / NOT RUN |
| L093 | 03 | PASS | Cancel not refund; provider truth separate. | BLOCKED / NOT RUN |
| L094 | 14 | PASS | Customer collection 1; atomic due reduction. | BLOCKED / NOT RUN |
| L095 | 14 | PASS | Customer collection 5; atomic due reduction. | BLOCKED / NOT RUN |
| L096 | 14 | PASS | Customer excessive collection rejected. | BLOCKED / NOT RUN |
| L097 | 14 | MISMATCH | Negative collection increased balance; audited reversal. | BLOCKED / NOT RUN |
| L098 | 17 | PASS | Supplier payment 1; valid due reduction. | BLOCKED / NOT RUN |
| L099 | 17 | PASS | Supplier excessive payment rejected. | BLOCKED / NOT RUN |
| L100 | 17 | MISMATCH | Negative supplier payment increased due; validate, separate advances. | BLOCKED / NOT RUN |
| L101 | 17 | PASS | Stock outward 1; source-once ledger. | BLOCKED / NOT RUN |
| L102 | 17 | PASS | Stock outward 5; source-once ledger. | BLOCKED / NOT RUN |
| L103 | 17 | PASS | Stock excessive outward rejected. | BLOCKED / NOT RUN |
| L104 | 17 | PASS | Stock inward 1; linked purchase receipt. | BLOCKED / NOT RUN |
| L105 | 17 | PASS | Stock inward 5; linked purchase receipt. | BLOCKED / NOT RUN |
| L106 | 18 | PASS | Attendance Present; key by employee/date/shift. | BLOCKED / NOT RUN |
| L107 | 18 | PASS | Attendance Absent. | BLOCKED / NOT RUN |
| L108 | 18 | PASS | Attendance Half-day. | BLOCKED / NOT RUN |
| L109 | 18 | PASS | Attendance Leave. | BLOCKED / NOT RUN |
| L110 | 18 | PASS | Attendance Holiday. | BLOCKED / NOT RUN |
| L111 | 18 | PASS | Advance 100; audited payout. | BLOCKED / NOT RUN |
| L112 | 18 | PASS | Advance 500; audited payout. | BLOCKED / NOT RUN |
| L113 | 18 | MISMATCH | Negative staff advance reduced advance; audited payout/deduction. | BLOCKED / NOT RUN |
| L114 | 18 | PASS | Leave one day; policy and overlap. | BLOCKED / NOT RUN |
| L115 | 18 | PASS | Leave seven days; policy and overlap. | BLOCKED / NOT RUN |
| L116 | 18 | MISMATCH | Zero-day leave accepted; validate dates/policy/overlap. | BLOCKED / NOT RUN |
| L117 | 18 | MISMATCH | 31-day leave accepted despite prototype expected bound; confirm actual policy and enforce. | BLOCKED / NOT RUN |
| L118 | 19 | PASS | Housekeeping off hides operations, preserves history. | BLOCKED / NOT RUN |
| L119 | 19 | PASS | Inventory off hides operations, preserves history. | BLOCKED / NOT RUN |
| L120 | 19 | PASS | Room service off hides operations, preserves history. | BLOCKED / NOT RUN |
| L121 | 22 | PASS | English setting persists; all labels/errors checked. | BLOCKED / NOT RUN |
| L122 | 22 | PASS | Hindi setting persists; all labels/errors checked. | BLOCKED / NOT RUN |
| L123 | 02 | PASS | Read notification clears badge, retains order/task. | BLOCKED / NOT RUN |
| L124 | 16 | PASS | Reversed report range rejected. | BLOCKED / NOT RUN |
| L125 | 16 | PASS | Valid report range; reconcile source/export. | BLOCKED / NOT RUN |

## Responsive prototype matrix (232 checks)

Each route/width pair is a separate original check; the values are viewport/document-scroll width in px. All 232 source checks passed basic rendering only. Batch 22 tracks actual current routes, inner forms, keyboard, locale, navigation, load/error/permission states and physical acceptance. Retired preview routes may be NOT APPLICABLE only with current source evidence; do not recreate them.

| Route | 320 | 360 | 390 | 430 | Prototype | Current production acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| hotel | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| room-detail | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| checkin | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| family-checkin | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| reservations | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| guest-register | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| guest-bills | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| checkout | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| housekeeping | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| room-service | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| hotel-invoice | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| orders | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| order-detail | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| pos | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| new-bill | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| pos-history | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| pos-historical | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| menu | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| menu-item | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| addons | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| tables | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| qr-menu | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| reviews | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| daily-book | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| expenses | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| khata | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| customer-ledger | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| cashbook | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| settlements | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| suppliers | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| purchases | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| inventory | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| stock-ledger | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| staff | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| staff-profile | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| attendance | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| leave | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| payroll | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| reports | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| home | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| more | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| settings | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| property-profile | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| business-modules | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| operating-hours | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| hotel-settings | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| billing-settings | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| access-settings | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| notification-settings | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| account-settings | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| change-requests | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| support | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| notifications | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| subscription | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| layout-guide | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| empty-state | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| loading-state | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |
| offline-state | 320/320 | 360/360 | 390/390 | 430/430 | PASS x4 | BLOCKED / NOT RUN |

## Initial implementation evidence

- PR [#428](https://github.com/gauravjoshi2999/restaurant-os/pull/428) recovered in-flight queue refresh events with scoped coalesced reads; [exact-head 22/22 CI](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47014614262); merged as `17a748652463f022af208489451b0a74c2e46aae`. Main QA/deploy is a separate gate. Supports P076/P085 but does not certify locked-phone notification or actual paid orders.
- PR [#429](https://github.com/gauravjoshi2999/restaurant-os/pull/429): exact original Edge handler blob `61b212b2e5682a92f1e10294b1da625a6b15b575`, reproduced 5 failures/8 in isolated Node VM with mocked DB/provider. Corrected handler blob `d823c43feba2265b826ad900b8dc7f13976e1c32`, test blob `94a3c87e62da1fd3978f8b5de17edad44d82f82a`, 8/8 pass. This is a targeted FIXED AND RETESTED mock subcase, not complete P071/P072/P075. Branch CI and real provider/Edge rollout gates remain; no live provider or data change.
- Existing live source catalog confirms the current hotel quote has locked property command revalidation and timed reservation overlap checks; room-save code trims room numbers. These are source evidence for L001/L009/L065, not production acceptance; use existing native QA before any redundant fix.
- Payment/booking/invoice correctness, Smart Room authorization and source-once posting, historical ledger, staff privacy, POS, subscription and restore remain mandatory. Actual operator pilot, devices, provider authorization and recovery must be proven before GO.

## Original evidence sources

Workbook records repository tracker, PR #423, Pages run 47013403148, Cloudbeds room moves and split folio, Petpooja offline POS, Duve guest app and pre-check-in, Cashfree late authorization and webhook verification, Android Doze, FCM receiving, OWASP object authorization, Supabase RLS and backup/recovery. Treat these as reference patterns, not BITE capabilities. The exact original links and full workbook cells are included in the updated skill register.
