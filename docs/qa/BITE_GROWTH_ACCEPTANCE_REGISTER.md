# BITE Growth V1.1 — acceptance register
See [Growth Master Tracker](../BITE_GROWTH_MASTER_TRACKER.md). All 20 cases NOT RUN as of 2026-12-08; source audit is not a pass. Preserve V1 stress register and P140. Test only isolated synthetic data until approved controlled pilot. Each case must record exact commit, environment, fixture, observed result, evidence URL, tester/date, defect and disposition. No real payments, marketing sends or private records in CI.

| ID | Batch | Scenario and required result | Status |
|---|---|---|---|
| G-A01 | G04 | Verified new restaurant account creates canonical property, owner membership, setup and first useful action without manual intervention; no auto-publication. | NOT RUN |
| G-A02 | G04 | Hotel and hybrid use correct existing modules and room configuration, no duplicate outlet or phantom booking; hotel public booking remains enquiry unless verified. | NOT RUN |
| G-A03 | G04 | Concurrent same request, interrupted resume and changed request payload; one intended property, no duplicate membership; suspected same-business identity held for review. CSV import preview validates price/units, duplicates, malformed data and owner confirmation; retry no duplicate. | NOT RUN |
| G-A04 | G04/G06 | Only authorized admin can approve then separately publish; pending/rejected and stale-version attempts denied; pause immediately removes eligibility. Owner cannot bypass. | NOT RUN |
| G-A05 | G04/G06 | Owner sees accurate listing state, opt-in, public link and actionable rejection reason; other tenant cannot access or edit. | NOT RUN |
| G-A06 | G06/G07 | Only explicitly approved and published eligible property data in public page, sitemap and structured data; unique useful content, canonical URLs; no thin generated pages or fake reviews. | NOT RUN |
| G-A07 | G06/G07 | Suspension/unpublish removes eligibility from live public route, sitemap and cache with safe invalidation; no guarantee of search-engine removal timing. | NOT RUN |
| G-A08 | G05/G06 | Existing physical public table QR opens canonical current menu without login, no ordering/payment, optional property-controlled branding, stable old links. Food-cost and hotel occupancy/ADR/RevPAR tools output valid results before signup; zero denominator and invalid inputs handled. | NOT RUN |
| G-A09 | G06 | Protected stay portal never displays marketing or competing properties; valid stay scope and checkout revocation preserved. | NOT RUN |
| G-A10 | G06/G11 | Anonymous, other tenant, stale/revoked session and malicious identifiers cannot access guest ID, phone, folio, private storage or nonpublic listing; no guest/customer contact lists used for growth. | NOT RUN |
| G-A11 | G08 | Valid invite maps to one eligible new property, expiry/attribution deterministic, qualified verified subscription event only; signup alone and food payments earn nothing. | NOT RUN |
| G-A12 | G08 | Concurrent duplicate payment/event delivery produces at most one reward at approved cap and versioned rules; no client-controlled amounts. | NOT RUN |
| G-A13 | G08 | Cancellation/refund/chargeback removes pending reward or posts auditable reversal; original history preserved; no unauthorized money transfer. | NOT RUN |
| G-A14 | G08 | Self-referral, duplicate business identity, expired invite and recruitment chain blocked/held; no multi-level reward; false-positive review path. | NOT RUN |
| G-A15 | G09/G11 | Invited independent contributor; signed scope/IP/privacy agreement, approved deliverable and budget, fair review/payment, optional bounded module-only bonus, no equity or admin/guest access, no duplicate payout, secure exit; all [G-A15.01–14 mandatory subcases](../BITE_G09_CONTRIBUTOR_FRAMEWORK.md#7-mandatory-g-a15-subcases-same-g09g11-batch-no-expansion-of-20-top-level-cases), legal/CA/KYC approval before cash. | NOT RUN |
| G-A16 | G02/G03 | Public landing accurate approved plan info and synthetic demo independent of production records; no real checkout/provider call; reset demo safe. | NOT RUN |
| G-A17 | G10 | Separate category consent, no scraped lists, opt-out cancels queued outreach, dedupe/frequency cap, no incentivized reviews; paid messaging disabled absent authorization. | NOT RUN |
| G-A18 | G02/G04/G10 | Hindi and English help and onboarding at 320/360/390/430px; no mixed language where translation required, low-confidence escalation, no AI silent financial changes. | NOT RUN |
| G-A19 | G11/G12 | Feature flags default OFF, zero additional paid resources, quotas/kill switch, H01 host terms eligibility, tenant authorization, full applicable V1 recovery and rollback gates before live activation; synthetic restore not proof of P140. | NOT RUN |
| G-A20 | G12 | Approved controlled pilot records real distinct activation, 7/30/90-day retention as elapsed, eligible conversion, K, interventions, costs, fraud and support; documented GO/STOP rules, no fabricated metrics or guaranteed growth. | NOT RUN |

Batch closure: only relevant affected tests, no re-running unrelated successful V1 tests; G12 commercial launch requires exact live release, backend compatibility and all mandatory acceptance/gates. Human exception desk retained. No main merge authorized by this register.
