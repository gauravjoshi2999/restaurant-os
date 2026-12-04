# Smart Room active-stay candidate — 3 December 2026

P087–P092 and P093 pricing subcase. This is staged, not deployed. Reuses existing stay/room/property/folio, linked outlet and canonical menu quote. Separate hashed service token rotates on issue and revokes on transfer/checkout; staff explicit revoke; anonymous scope derives from token, not caller IDs. Current conservative food eligibility is approved public own outlets only; nonpublic own outlets need verified canonical pricing authorization before enabling. Lifetime is at most 72 hours and expected checkout; staff reissues on extension/rotation. No PIN flow introduced. Existing receipt link remains separate.

Room food quote validates quantity, options, channel, own outlet and canonical server price; no financial postings. Existing room issue fixture already proves one POS order, one food charge and one recipe consumption. Next: durable guest pending request in existing service queue, staff acknowledgement and exactly-once fulfillment via that engine; checkout race, rejection, manual equivalent, role-scoped guest services, approved UI and operator acceptance. Do not enable ordering or falsely claim full P093–P102 acceptance.

Isolated combined PostgreSQL CI loads candidate and tests invalid/anonymous issuance, cross-property scope, token rotation/revocation/expiry, room move and checkout, food-disabled hotel, menu and quote validation, private ACL. Actual backend deployment requires recovery review and migration gates.

## Pending guest food and staff queue continuation

Candidate `docs/sql/smart_room_guest_food_candidate.sql` uses the existing service task as the pending request, a private scoped request metadata row, and canonical room POS on explicit fulfillment. Legacy task updates cannot bypass the posting gate; stay transfer/checkout must resolve pending requests. Rejection posts nothing. The existing Owner Room Service route separates pending guest quotes from complimentary/posted rows; it loads the scoped queue only when the existing workspace has a pending marker and never uses legacy completion for those rows. Fulfillment requires the existing room-charge authorization. Guest browser submit/link issuance, manual reception entry, free service requests and full role/device acceptance still need integration; do not activate the SQL candidate before these and migration/recovery gates. Initial isolated 25 authorization/room POS checks passed in 47035001007/job/144008871751. New combined tests queued; do not label new flow accepted.

## Verified 36-check food backend checkpoint

Exact isolated evidence: https://github.com/gauravjoshi2999/restaurant-os/actions/runs/47035746432/job/144011369669 . Later guest browser and complimentary task SQL are staged, not certified; CI failures in request-list dollar delimiter and option-group alias were corrected. Complete free-task UI, manual food workflow, assignment/concurrency, provider-independent backend migration/recovery and actual operator acceptance before any activation.

## Integration with the released main branch

Integrated the Smart Room candidate with main `af6110410e26f8deb5c1405771facdb35db3911f`. Kept the current main's POS input and accounting fixes and the Smart Room guest-service inbox. The main acceptance register already records the newer 54-case isolated evidence for P087–P102. No production migration or feature activation is part of this integration. The candidate uses the existing outlet, service tasks and folio posting. Physical alert delivery, verified private recovery, property configuration and operator acceptance remain open.

## Guest request retry storage integrity
The staged portal previously swallowed failed/invalid sessionStorage recovery and treated the missing in-memory request as permission to create another key. The candidate now distinguishes genuinely absent state from a malformed or unreadable pending record; blocked recovery prevents new quote, food and service mutations and does not overwrite the unknown request. Existing well-formed food and complimentary retry keys are retained; identifier and note validation is stricter. Added isolated pure-state regression tests, no production activation. Device reload, storage denial, cross-device recovery and actual operator acceptance are still required; exact-head CI pending.


## P102 — staged manual food intake

Existing guest assistance already has a manual reception path; food did not. Added authenticated scoped manual quote/submit using the same pending service task, source-once request key, original menu price checks, property lock and fulfillment path as guest requests. Manual intake preserves its recording actor and audit event; it does not issue/rotate a guest token or post money. Added isolated P102 anonymous/foreign/wrong-stay/stale quote/replay/fulfillment assertions. Candidate only: exact integrated CI, operator menu/cart UI, separate-connection manual checkout race, role review, private-outlet eligibility and recovery must still be verified. No production migration/activation or whole scenario PASS.

First exact code head 2620fb198ee15e8b8ce0b5873a0336da733a049f: room integration job 144975472768 on CI 47313771775 failed compiling active-stay candidate (`mismatched parentheses`); quote regex and wrapper dollar delimiters were accidentally interpreted as replacement tokens. Rebuilt from original tested source using literal callback substitution, verified one wrapper block, original quantity regex and explicit dollar tags; expanded no-active-link and separate-connection manual-intake-first/checkout guard assertions. Corrected exact CI still required. No production operation.


## P102 — Reception cart review and reverse lock-order coverage

Existing reception UI and native Auth test retained. Added direct quantity correction within the cart (bounded 1–20, explicit Remove), invalidation of the previously reviewed quote on changes and canonical option names in final review. Expanded disposable PostgreSQL assertions to run concurrent exact manual submit with one audit/task and checkout-first against a separate synthetic stay, while retaining the existing guest and manual-first races. These are candidate changes, not certified until exact CI. No new billing path, production activation or physical device acceptance.
