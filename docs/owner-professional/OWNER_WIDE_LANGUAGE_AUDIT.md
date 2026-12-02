# Cross-module Owner language audit

Exact first arguments to common UI helpers and literal label/title/subtitle assignments, after existing dictionary keys and aliases. This is a source coverage heuristic, not browser completeness certification.

- assets/owner-pro-hotel.js: 238/242 reviewed static candidates
- assets/owner-pro-restaurant.js: 153/157 reviewed static candidates
- assets/owner-pro-operations.js: 108/108 reviewed static candidates
- assets/owner-pro-settings.js: 68/71 reviewed static candidates
- assets/owner-pro-core.js: 11/11 reviewed static candidates

576 distinct additions. Existing mappings retained. Dynamic fragments not mapped:

- assets/owner-pro-hotel.js: बिल से अधिक जमा
- assets/owner-pro-hotel.js: यह बुकिंग
- assets/owner-pro-hotel.js: कमरा
- assets/owner-pro-hotel.js: रसीद ·
- assets/owner-pro-restaurant.js: वर्तमान role को
- assets/owner-pro-restaurant.js: अभी जारी नहीं ·
- assets/owner-pro-restaurant.js: कमरा
- assets/owner-pro-restaurant.js: पहले से प्रकाशित उत्तर:
- assets/owner-pro-settings.js: कुछ profile बदलाव server पर सेव हो चुके हैं। Refresh करके बाकी बदलाव जाँचें।
- assets/owner-pro-settings.js: Saved stays, unpaid balances और active orders की server पर जाँच होगी। Type:
- assets/owner-pro-settings.js: Ticket सेव हो गया है; screenshot अभी नहीं जुड़ा। उसी file के साथ retry करें या ticket खोलें।

Remaining: dynamic/template labels, second helper arguments, legacy fallback screens, authenticated mobile acceptance, network performance. No changes to data, payments, permissions or backend commands.

Follow-up: explicitly composed the 11 dynamic fragments in the audited list using the active UI language, retaining room IDs, booking states, reply content and backend error text. Some other dynamic strings, unreviewed static template content and legacy screens still require runtime audit. This does not certify complete language parity.

## Integrated release validation

The settings scoped-read candidate is integrated without replacing the reviewed language strings or the current main opening-balance candidate. CI now visits all registered Owner routes at 390 px in English mode, verifies navigation/ready/no-overflow/no-load-error, and records residual Devanagari presentation candidates in browser-evidence.json and english-owner-audit.json. Candidate text requires review; bilingual controls and synthetic business content must not be blindly rewritten. Synthetic elapsed time and RPC counts are diagnostic only, not real-device Core Web Vitals.
