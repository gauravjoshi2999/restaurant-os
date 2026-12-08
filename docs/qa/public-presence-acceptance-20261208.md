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

## 9 December evidence

CI 48017968415 terminal 22/22; 1631/1631 Node and targeted hotel link Chromium PASS. PP02/PP21 actual link blocked: no shared-owner unlinked candidate even without name matching. PP11 dedicated two-session canonical test staged, not yet executed. All other production acceptance states unchanged.
