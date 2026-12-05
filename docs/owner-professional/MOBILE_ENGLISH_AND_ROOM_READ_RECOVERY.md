# Owner mobile follow-up — 1 December 2026

User reported a mixed-language startup screen after choosing English and continued loading on Rooms. Existing code used an unconditional Hindi splash and a whole hotel-workspace read without the existing Restaurant read deadline.

This candidate adds a presentation-only device language hint for the pre-auth splash (authenticated property language remains authoritative), exact operational label translations, a 12-second read-only Hotel workspace deadline with late-result exclusion and retry, and response-local room/event/order lookups. No changes to authentication gates, tenant permissions, payment or booking commands, financial data or production schema. No user screenshots or guest information are included.

This is not a claim that all Owner labels are translated or that the full hotel RPC is fast. The first read still needs the authorized complete server response. Remaining: inspect real request waterfall and database workload, consider reviewed narrow read projections without changing financial or room state, audit all static/dynamic labels, exact-head CI, Pages release and signed-in Android acceptance. Do not certify actual mobile speed from guest-browser QA.
