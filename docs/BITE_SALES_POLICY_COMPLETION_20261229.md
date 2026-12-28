# Website policy completion candidate — 29 December 2026

The conflict-prone earlier #502 covers the previous single-page entry design. Its proposed policy content is adapted to the current multi-page sales generator, not merged wholesale. Existing sales pages, pricing, support contact, registration and app logic are preserved. New routes /terms/, /refunds/, /subscription/ and /support/ use existing integrity-pinned styles, no script or form, canonical URLs, sitemap and production-only indexing. All sales footers link them. No invented provider refund deadline or new SLA is asserted; no new paid sign-ups enabled. This is proposed policy copy pending the founder's final review and the applicable requirements before publication.

Build only from the exact current approved Pages archive (not the historical #506 archive):
`python scripts/build_sales_policy_overlay.py CURRENT.zip EXACT_SHA256 APPROVED_ENTRY_SHA OUTPUT.zip`

This rejects path/redirect collisions and unrecognized footers, requires an existing application archive and explicit reviewed input SHA, preserves all previous app bytes and immutable assets, and changes only the 12 marketing HTML pages, four new pages, one immutable scoped policy stylesheet, sitemap, headers, and marketing entry version. Preserve the application deployment marker; it identifies the untouched runtime. The current verified deployed archive and rollback must be confirmed before using the overlay. Validate final ZIP with the existing owner asset guard and verify static links/styles and production-only indexing in protected preview. Do not upload or enable payment without the applicable release gate.

Local targeted static checker and seven new packaging tests passed on the source-generated synthetic fixture. Browser candidate must pass exact-head CI; local Chromium launcher was unavailable, so no local mobile visual claim. No production or financial operations were performed.

Initial CI caught horizontal overflow at 320px on Refunds. A separate content-addressed stylesheet now wraps long account/support text and constrains policy headings without altering shared styles. Repeat the unchanged responsive assertion on the corrected exact head.
