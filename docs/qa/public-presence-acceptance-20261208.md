# Registration → Admin → Customer public presence: 24 acceptance cases

The attached Deep Research report remains the source. No production scenario is certified by scoped fixtures. Existing 142 production gates remain unchanged. All 24 report cases are retained.

| ID | Required end-to-end behavior | Current scoped evidence / outstanding |
|---|---|---|
| PP01 | New restaurant registration appears in Universal Admin; hidden while draft | Directory native 26/26 and actual registration routine in 28/28 new isolated suite PASS; full Auth/browser/operator E2E pending |
| PP02 | Missing outlet shows Outlet link required, no disappearance | Canonical private owner support claim intake and status tested; genuine ownership mapping remains blocked |
| PP03 | Approved but unpublished excluded from public feed | Existing food approval preserved; presence native fixture; actual storefront E2E pending |
| PP04 | Published food visible subject to filters; exact customer preview | Canonical is_restaurant_public retained; direct existing customer link; full storefront/filters E2E pending |
| PP05 | Paused restaurant absent from public feed/direct ordering | Native atomic unpublish and republish denial; direct-order/checkout E2E pending |
| PP06 | Hotel-only registration appears in Admin; not automatically public | Actual hotel registration and directory/draft projection PASS in 28 new isolated checks; first Auth/browser setup pending |
| PP07 | Hotel draft excluded from search | Native before/after actual search function PASS |
| PP08 | Published hotel/date/guest search correct room/rate | Native actual search/capacity/rate PASS |
| PP09 | Published hotel without inventory no false offer | Native occupied/blocked/adjacent-date checks and exact canonical race PASS; production/operator acceptance pending |
| PP10 | Customer request exactly once and owner queue | Native actual request replay/owner queue and concurrent confirmation PASS; physical device/live acceptance pending |
| PP11 | Confirmation race no duplicate/overlapping reservation | Dedicated exact staged native two-session PP11 7/7 PASS; physical/operator and production acceptance pending |
| PP12 | Withdrawal once and matching owner status | Native customer/owner matching withdrawal and retry PASS; live/device E2E pending |
| PP13 | Hybrid food published / hotel hidden | Native PASS with hotel pause and food still published |
| PP14 | Hybrid hotel published / food hidden | Native PASS with separate hotel publication |
| PP15 | Both channels published independently | Native PASS; end-to-end browser/order/stay acceptance pending |
| PP16 | Owner preview matches public projection; unpublished preview labeled | Native shared projection/private hotel preview and targeted customer Chromium PASS; full live storefront/preview acceptance pending |
| PP17 | Cross-tenant access denied | Native scoped owner/staff denial PASS; full device/native auth acceptance pending |
| PP18 | Anonymous public RPC whitelisted only | Native public five-field whitelist, anonymous private preview/command denial and scoped wrong-property Chromium PASS; complete live public API/privacy audit pending |
| PP19 | Checkout revokes private Guest Mode independently | Existing Smart Room gates unchanged; do not repeat verified scoped cases; integrated acceptance pending |
| PP20 | Same registration retry no duplicate property | Exact #464 22/22 retained, source hunks integrated; actual registration routine same-key retry and exactly three audit/membership records PASS; combined browser/auth acceptance pending |
| PP21 | Potential duplicate existing business claim/review, no silent merge | Admin read-only mapping review and scoped Owner claim intake PASS; production ownership evidence missing (2 unlinked properties, no shared-owner match). Identity review and authorized linking remain blocked; no silent merge |
| PP22 | Admin/owner action audit actor/time/reason | Native event count PASS; actual support audit exposure/review pending |
| PP23 | No first publication without real owner consent | Native hotel and first-food-publication guard PASS; legacy consent reconciliation and all write paths pending |
| PP24 | Subscription state separate; preserve history/expiry safe | No price/entitlement changes; actual approved channel policy and integrated acceptance pending |

Release decisions: legacy already-published food rows are not retroactively assigned consent. Existing configured hotel offers require actual owner consent and Admin review before activation; no real records were modified. Full production compatibility, migration/advisor review, exact integrated CI, P140 recovery, provider/device/operator acceptance required. No paid resources.

## 8 December — additional evidence

PP02/PP21: read-only production aggregate found 2 missing outlet links, zero missing active owners, zero duplicate links; one name-only candidate, zero unlinked candidates with shared verified owner. Added admin-only mapping review; no claim or link mutation. PP09/PP16/PP18: 30 new isolated checks include date-specific shared projection, private preview access, published target equality, whitelist, blocked/occupied/adjacent room dates. PP10/PP12: actual customer history/withdrawal and owner queue bodies exercised with fixture authorization dependencies; pending request remains after publication pause, repeated withdrawal shows same state. PP11 full canonical confirmation and concurrent reservation acceptance remain pending. Do not infer actual device or live acceptance.

## 9 December evidence

CI 48017968415 terminal 22/22; 1631/1631 Node and targeted hotel link Chromium PASS. PP02/PP21 actual link blocked: no shared-owner unlinked candidate even without name matching. PP11 dedicated two-session canonical test staged, not yet executed. All other production acceptance states unchanged.

### Terminal PP11 scoped evidence (9 December 2026)

- [Dedicated CI 48158304811](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/48158304811), exact a4b104ede8283b59e4d17926d3a1227104fdde0c, completed SUCCESS 1/1 job; [native log 147803623988](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/48158304811/job/147803623988) 7/7 assertions on PostgreSQL 17.12. Three real transaction races: distinct requests on last room, same request replay, manual professional booking vs public confirmation. Verified observed second-session blocking, one stay/folio, no new fabricated ledger entry, losing request pending, same ID on replay. Exact candidate publication and preview SQL loaded with canonical hotel schema/commands; restaurant approval fixture dependency synthetic. Earlier suites not executed. Scoped PP11 native evidence complete; no full real operator/production acceptance inferred.
- Original 24 report criteria preserved. Still open: actual verified owner claim intake/identity and outlet linking (no matching authorized owner records); registration+Auth/first setup with #464; real customer food storefront/ordering and public/owner/admin integrated acceptance; private Guest Mode integration and physical devices; actual legacy consent reconciliation; approved channel/subscription entitlement policy and audit review; P140 and remaining release gates. Do not reopen successful native cases; do not deploy outside the release gates.

### Owner Claim / registration evidence

PP01/PP06/PP20: 28 new native isolated assertions include actual create-property routine, same-key retry, three business types in directory and no automatic listing; #464 source integrated on separate QA branch. Browser/Auth/operator acceptance remains open. PP02/PP21: property-only canonical support review request with no mapping or publication; owner/admin read, duplicate suppression and audit tested. Genuine ownership evidence and authorized mapping remain blocked. PP17/PP22/PP23: new claim authorization/audit and no consent mutation tested; do not infer full production acceptance. PP11 remains closed for scoped native verification. All 24 rows retained.

- Terminal claim/registration scope: 28/28 new isolated PostgreSQL assertions (actual registration and support RPC bodies, reduced tables), 6/6 new Node checks and changed-controller syntax PASS [CI 48160018731](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/48160018731). PP01/PP02/PP06/PP20/PP21 related evidence only; none promoted to full production acceptance. Preserve PP11 prior scoped closures. Combined Customer food scoped 3/3 already recorded separately; no repeat.
