# Registration → Admin → Customer public presence: 24 acceptance cases

The attached Deep Research report remains the source. No production scenario is certified by scoped fixtures. Existing 142 production gates remain unchanged. All 24 report cases are retained.

| ID | Required end-to-end behavior | Current scoped evidence / outstanding |
|---|---|---|
| PP01 | New restaurant registration appears in Universal Admin; hidden while draft | Directory native 26/26 projection; actual registration/auth/browser E2E pending |
| PP02 | Missing outlet shows Outlet link required, no disappearance | Directory and presence projection tested; actual mapping/claim pending |
| PP03 | Approved but unpublished excluded from public feed | Existing food approval preserved; presence native fixture; actual storefront E2E pending |
| PP04 | Published food visible subject to filters; exact customer preview | Canonical is_restaurant_public retained; direct existing customer link; full storefront/filters E2E pending |
| PP05 | Paused restaurant absent from public feed/direct ordering | Native atomic unpublish and republish denial; direct-order/checkout E2E pending |
| PP06 | Hotel-only registration appears in Admin; not automatically public | Native projection/draft gate; actual first setup E2E pending |
| PP07 | Hotel draft excluded from search | Native before/after actual search function PASS |
| PP08 | Published hotel/date/guest search correct room/rate | Native actual search/capacity/rate PASS |
| PP09 | Published hotel without inventory no false offer | Existing free-room function retained; explicit date/no inventory and concurrency acceptance pending |
| PP10 | Customer request exactly once and owner queue | Native actual request body replay PASS; owner queue/device pending |
| PP11 | Confirmation race no duplicate/overlapping reservation | Existing canonical confirm body preserved; exact concurrent native and E2E pending |
| PP12 | Withdrawal once and matching owner status | Existing withdrawal body preserved; actual E2E pending |
| PP13 | Hybrid food published / hotel hidden | Native PASS with hotel pause and food still published |
| PP14 | Hybrid hotel published / food hidden | Native PASS with separate hotel publication |
| PP15 | Both channels published independently | Native PASS; end-to-end browser/order/stay acceptance pending |
| PP16 | Owner preview matches public projection; unpublished preview labeled | Actual restaurant direct page link; hotel date-based and unpublished preview pending |
| PP17 | Cross-tenant access denied | Native scoped owner/staff denial PASS; full device/native auth acceptance pending |
| PP18 | Anonymous public RPC whitelisted only | Existing hotel search projection retained; anonymous private status and command denied; complete public payload/privacy review pending |
| PP19 | Checkout revokes private Guest Mode independently | Existing Smart Room gates unchanged; do not repeat verified scoped cases; integrated acceptance pending |
| PP20 | Same registration retry no duplicate property | Preserve #464 tested recovery candidate; actual combined acceptance pending |
| PP21 | Potential duplicate existing business claim/review, no silent merge | Pending verified claim workflow; no synthetic merge |
| PP22 | Admin/owner action audit actor/time/reason | Native event count PASS; actual support audit exposure/review pending |
| PP23 | No first publication without real owner consent | Native hotel and first-food-publication guard PASS; legacy consent reconciliation and all write paths pending |
| PP24 | Subscription state separate; preserve history/expiry safe | No price/entitlement changes; actual approved channel policy and integrated acceptance pending |

Release decisions: legacy already-published food rows are not retroactively assigned consent. Existing configured hotel offers require actual owner consent and Admin review before activation; no real records were modified. Full production compatibility, migration/advisor review, exact integrated CI, P140 recovery, provider/device/operator acceptance required. No paid resources.

## 8 December — additional evidence

PP02/PP21: read-only production aggregate found 2 missing outlet links, zero missing active owners, zero duplicate links; one name-only candidate, zero unlinked candidates with shared verified owner. Added admin-only mapping review; no claim or link mutation. PP09/PP16/PP18: 30 new isolated checks include date-specific shared projection, private preview access, published target equality, whitelist, blocked/occupied/adjacent room dates. PP10/PP12: actual customer history/withdrawal and owner queue bodies exercised with fixture authorization dependencies; pending request remains after publication pause, repeated withdrawal shows same state. PP11 full canonical confirmation and concurrent reservation acceptance remain pending. Do not infer actual device or live acceptance.


## 8 December — actual native Auth/PostgREST checkpoint (Draft #481)
- [48118375680](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/48118375680) four scoped groups PASS before anonymous schema permission defect; [48118982565](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/48118982565) five additional grouped PASS, no prior assertions rerun. PP01/PP06: actual native Auth account creation and canonical registration of all three property types, Admin directory and user-metadata denial. PP02/PP21: Admin-only mapping review without auto-link. PP07/PP08/PP16/PP18: actual native anonymous global and targeted hotel offers, draft/approval hidden, private owner preview and exact five-field public projection, no new private schema grant. PP17/PP22: actual cross-tenant/staff JWT/RLS denial and in-flight revoked Admin denial with distinct blocking PIDs and unchanged revision/event count. PP05/PP23: restaurant first publish with consent passed within incomplete group, but owner pause failed due to existing second trigger; [aa0d06b2](https://github.com/gauravjoshi2999/restaurant-os/commit/aa0d06b2c1786dff76599b3351a959324eb896e3) is the narrow source correction; restaurant-only native CI 48119783687 pending. Full storefront/booking concurrency, real consent/identity, physical/operator acceptance, integrated V1/production compatibility and release gates still required. All 24 case rows and 142 production criteria retained; no production PASS promoted.


## 8 December — final scoped native publication closure
- [CI 48119783687](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/48119783687) at aa0d06b2 completed SUCCESS, [actual job 147666907031](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/48119783687/job/147666907031), artifact 16194062497. Exact marker V1_PUBLICATION_NATIVE_RESTAURANT_1_PASS; nine historical native groups skipped. PP05/PP23: first publication requires consent; canonical Owner pause atomically withdraws consent and unpublishes; stale revision/unauthorized direct writes/cross-tenant staff denied, no republish without new consent and available menu. PP22: consent revision and audit event counts unchanged on denied actions; exactly one new event per successful transition in this test. Native scope CLOSED (ten historical groups across three runs; prior 287 checks retained). Full public feed/direct checkout E2E, PP11 canonical concurrent confirmation, real claims/consent, integrated release, production and operator acceptance remain open. No promotion of the 24 cases to full acceptance; all criteria retained. No production activation or Main merge.

- PP11: separate real native Auth/PostgREST concurrency and customer stay dialog integration test authored on closure base e238f84e; no old checks rerun. Pending actual terminal CI; no PP11 PASS yet. Full storefront/direct checkout and combined V1 compatibility remain open.

- PP11 SCOPED CLOSED / TESTED: [CI 48120888425](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/48120888425) exact a328d559 terminal SUCCESS with actual blocking PIDs and V1_PP11_CUSTOMER_NATIVE_4_PASS. Two authenticated customer requests compete for one room; exactly one stay/guest/reserve command, second pending, same-request retry returns same stay ID, other tenant denied. PP10/PP12: real browser customer dialog backed by native REST, winner correct total, loser withdrawal, no false availability; full customer website shell/restaurant storefront/direct checkout/physical operator and integrated production acceptance still open. No historical publication assertions re-executed. No promotion of full 24-case acceptance.


## 8 December — combined V1 Customer food scoped closure
- [CI 48124591202](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/48124591202), exact 008c0e03, [job 147684063806](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/48124591202/job/147684063806), artifact 16198680440: terminal SUCCESS with V1_COMBINED_FOOD_REMAINING_3_PASS. Real full customer browser shell uses pinned SDK and same-origin test transport forwarding native REST/Auth; synthetic readiness only, no provider payment. PP03/PP04/PP05/PP17 related public restaurant lifecycle evidence: visible consented outlet/list/menu scope, approved-but-unpublished outlet hidden, one native authenticated pickup intent and pending owner confirmation, other outlet denied, approved state without payment/activation, paused outlet absent from public/direct storefront and stale new checkout denied. Prior pending intent preserved. This describes tested boundaries only, not full acceptance of each referenced scenario. Native Publication and PP11 remain closed; seven combined scoped results (3 Owner + 1 SQL + 3 Customer) retained without rerunning old checks. Full operator/device/actual claims and consent, real provider-backed paid checkout/refund/payout, reviewed compatible production migration and release gates remain open. All 24 acceptance rows retained; no production PASS or live activation.

### 9 December — Owner Claim source closure and combined integration

- PP01/PP02/PP06/PP20/PP21: 28/28 isolated PostgreSQL actual registration/support routine assertions and 6/6 new scoped frontend checks terminal PASS (claim evidence 83943446, CI 48160018731), previous 96/11 and booking 7/7 preserved. Source claim delta transferred to combined base dc97ba38. New native Auth/REST integrated claim acceptance pending. Genuine ownership review and authorized mapping remain blocked; no automatic membership/link/publication. Existing PP11 and Customer food scoped closures remain closed. All 24 cases retained; no full production acceptance inferred.
