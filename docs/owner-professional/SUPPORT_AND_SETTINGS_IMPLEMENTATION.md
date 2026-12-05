# Owner preferences and support extension

The four root migrations and the additive support-attachment migration were compiled and exercised on disposable PostgreSQL 17.11 using synthetic records. No production records, provider operations, or remote schema changes were used.

## Confirmed contracts

| Surface | Persisted source and behavior |
| --- | --- |
| Preferences | `bite_save_owner_professional_preferences` uses a property lock, post-lock Owner recheck, exact request replay, expected revision, and append-only preference events. Legacy housekeeping column upserts remain permitted. The workspace rollout flag is not user-writable through this RPC or old column grants. |
| Hotel-only profile | `city` and `contactEmail` persist in property preferences when no restaurant outlet exists. Both are string-only and trimmed; city permits up to 120 characters, email up to 254 with basic non-whitespace email syntax or an empty value. They do not change business identity approval or finance permissions. |
| Branding | Owner uploads an immutable image path `<property UUID>/<object UUID>.<jpg/png/webp>` to `bite-property-logos`; preference save requires the uploaded object. Logo images are intentionally public branding. No guest document or support screenshot uses this bucket. |
| Subscription history | `bite_owner_subscription_history` projects verified paid receipts and scheduled terms. Pending checkout attempts are not receipts. The RPC does not activate a plan, write a receipt, or expose a provider payment identifier. Counts identify the 200-record projection limits. |
| Owner support | `bite_create_owner_support_ticket` creates an authenticated property-scoped ticket and supports a null restaurant for hotel-only properties. If a restaurant is supplied, both its mapping and Owner membership are checked. Existing restaurant-only tickets remain supported. |
| Support thread | `bite_owner_support_command` supports `reply`, `resolve`, and `reopen`, validates nonnull action, uses the ticket timestamp to reject stale actions, and records actual Owner messages/events. Existing Admin status and response history remains intact. |
| Private screenshots | `bite-support-screenshots` is private, permits JPEG/PNG/WebP up to 2 MiB, and uses `<ticket UUID>/<request UUID>.<extension>`. `bite_attach_owner_support_screenshot` verifies the uploaded object's owner, size, MIME, scope, and request identity before recording append-only metadata in `owner_support_attachments`. Owner and platform Admin may read; cashier, other tenants and anonymous users may not. |

The Admin adapter in `assets/owner-support-tickets.js` reads the real Owner messages and attachment metadata, labels hotel-only tickets by property, and opens a screenshot with a 120-second signed URL. A missing additive schema is shown as an explicit upgrade warning while preserving legacy event history. Cross-ticket or otherwise unverifiable results fail closed.

## Owner UI contract

- Create: `bite_create_owner_support_ticket(p_property, p_restaurant, p_category, p_subject, p_message, p_request)`; the request UUID is the ticket UUID.
- Update: `bite_owner_support_command(p_ticket, p_action, p_message, p_expected, p_request)`.
- Attach after upload: `bite_attach_owner_support_screenshot(p_ticket, p_object_path, p_filename, p_mime_type, p_size, p_request)`.
- Read attachment metadata: `owner_support_attachments`, filtered to the exact ticket. Request a fresh signed URL only when opening the image.
- Attachment confirmation updates the ticket timestamp; reload before another timestamp-checked message or status update.
- New ticket listings use current `owner_id` and current property, plus the linked restaurant to include legacy restaurant-only tickets. RLS remains authoritative.

## Review corrections and tests

The preference migration now waits on the property row and rechecks permission after that wait. Logo validation now uses a canonical UUID shape and confirms Storage object existence. Support commands explicitly reject a null action, including on replay. These changes fix tested authorization/validation paths without modifying payment or guest-document contracts.

`scripts/owner_pro_settings_pg_test.cjs` covers Owner/cross-tenant/cashier access, preference replay/mismatch/stale revision, legacy housekeeping upsert, pilot-field denial, logo scope, Owner support lifecycle, Admin regression, service-only subscription writes, verified receipt projection, hotel-only tickets, private screenshots, and the permission-revocation race. `docs/owner-professional/settings-test-evidence.json` records the result. The three existing support unit suites now pass 16 tests, including exact thread scope and missing-schema behavior.

Both standalone test runners require an explicit disposable opt-in, validate a `bite_pro_` database name, quote the name, and never reset arbitrary `PGDATABASE`. Tests do not establish the production backup/PITR state, running Storage HTTP byte validation, provider availability, or completed deployment.

`scripts/owner_pro_settings_ui.test.cjs` runs the actual settings adapter with synthetic scoped responses. Its original four tests cover hotel profile reload and a read-only plan catalog, hotel-only support create/repeated submit, screenshot-plus-reply timestamp refresh, and a concurrent ticket closure after the screenshot is saved. The catalog test asserts that no checkout or provider SDK creation occurs when sales are unavailable.

## Existing restaurant controls retained

The final existing-app pass restored the actual `restaurant_delivery_zone_pincodes` contract and canonical zone RPCs. The new screen loads all zone PINs, validates 1–50 distinct six-digit values, sends integer paise to the scoped replay/CAS wrapper, and distinguishes editing/pausing from confirmed deletion. Existing order snapshots remain historical records. The initial inventory assumption that zones were only named areas was corrected in the implementation contract.

Operating settings preserve the separate overall temporary closure and delivery-only pause, pickup availability, optional IST reopen time, owner-funded free-delivery threshold, preparation time and quick ±15-minute adjustment, and scheduled delivery notice/horizon. All direct restaurant updates use the current outlet and `updated_at` compare-and-swap. Scheduled delivery still requires delivery and valid opening/closing hours. The weekday column is connected to both Owner controls and customer availability.

Public profile controls preserve contact person, description and cuisine tags. Cover photos reuse the existing 16:9 WebP compressor and scoped `bite-menu` object path, show the optimized image for explicit publishing confirmation, and use stable request metadata for retries. Guest identity documents remain on their separate private storage path. Profile/cover RPC and storage continuations recheck captured scope after asynchronous work. The existing native push registration helper now captures user, property and outlet before awaiting session/device operations.

The settings VM suite now has 11 passing scenarios, including exact money conversion, live PIN payloads, pickup/closure independence, stale/revoked Owner rejection and cover confirmation/scope switching. Native push diagnostics and confirmation tests are documented separately in the device module evidence.

PIN-read errors preserve a complete projection and display retry; an unavailable restaurant read is never presented as an absent outlet. Clearing all weekdays requires explicit closed-all confirmation. A separate server revision migration makes restaurant compare-and-swap authoritative across legacy writers; see RESTAURANT_REVISION.md.
