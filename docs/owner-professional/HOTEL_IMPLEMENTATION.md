# Owner Professional — hotel implementation

## Scope and reference

The hotel presentation registers inside the authenticated production Owner lifecycle through `BiteOwnerProfessional.register('hotel', factory)`. It uses the approved reference's inner layouts, responsive CSS, 18 routes, room board views, tabs, filters, three-step check-in, detail pages and review dialogs. It does not mount legacy forms behind the new presentation.

The immutable reference SHA-256 is `52b67593964e882809486132a6d906211de18e0cb67c65385581ff017097176b`. The pre-code inventory is in `inventory/`. Current registration and per-reference disposition are in `hotel-coverage.json`: 18 routes, 94 production actions and 28 production forms; every one of the 120 hotel reference route/action/form rows is mapped. Four demo actions (sample guest, sample ID and two clock controls) are intentionally absent.

This document describes local implementation and acceptance evidence. It does not assert that the migration is deployed, that production data passed these tests, or that all browser review is complete.

## Production files

- `assets/owner-pro-hotel.js`: scoped presentation, real workspace normalization, authenticated loaders, protected ID retrieval and explicit command adapters.
- `assets/owner-pro-hotel.css`: approved responsive styles plus scoped production fields.
- `supabase/migrations/20261130021956_owner_professional_hotel_workflows.sql`: additive hotel workflow contracts, current-permission checks, serialization, audit and allocation metadata.
- `scripts/owner_pro_hotel.test.cjs`: reference-route and canonical-data UI acceptance.
- `scripts/owner_pro_hotel_documents_invoice.test.cjs`: actual protected copy and invoice-helper integration with synthetic scope, Storage, Edge and DOM boundaries.
- `scripts/owner_pro_hotel_pg_test.cjs`: dedicated disposable PostgreSQL acceptance; intentionally outside the `*.test.cjs` unit-test glob.
- `scripts/fixtures/owner_pro_hotel_data.json`: seven synthetic rooms in actual workspace RPC shape for managed browser QA. This file is outside deployed assets.

## Route coverage

| Routes | Data and confirmed actions |
| --- | --- |
| `hotel`, `room-detail` | Real room board in grid/list/timeline views; search, dates, floor and status; room save, note, readiness, DND and audited archive. Immediate occupancy differs from planned future turnover. |
| `checkin`, `family-checkin` | Required front/back identity copies; repeat guest selection; real local file preparation and protected upload; room allocation; editable agreed rent; verified quote review; advance/security separated; atomic final booking/check-in. |
| `reservations`, `reservation-detail` | Future booking, quote-backed changes, arrival conversion, advance before rent posting, cancellation/no-show with retained fee/refund settlement and preserved original record. |
| `hotel-stay`, `hotel-group` | Current guest/stay details; reasoned amendment or room move; prior used-night segments retained; chosen group rooms can check out while others remain in house. |
| `guest-register`, `guest-profile`, `guest-id` | Current property guest records, current profile edits, separately audited stay-register correction, notes, filtered register CSV, authenticated private ID viewer, all retained copies, protected downloads, optional masked/supporting uploads, pending-upload recovery and Owner-only removal review. Object URLs are revoked on close/scope change. Prior stay registration snapshots remain unchanged by profile edits. |
| `guest-bills`, `hotel-folio` | Canonical charges, linked room POS, pending/confirmed receipts, void and correction history, payer allocations, security hold/apply/return, original-receipt refunds, Guest Khata recovery, export. |
| `checkout`, `hotel-invoice` | Server policy review, selected-room settlement, exact split tender and bank verification, authorized credit, security settlement and immutable invoice. Issued whole-folio bills use the existing actual PDF builder and print helper. Multiple rooms retain separate numbered PDFs. Explicit native sharing passes those PDFs to the user's chosen app; WhatsApp handoff contains only the reviewed summary and requires manual PDF attachment. Proforma/payer statements remain explicitly labeled statements. No public bill or document URL is invented. |
| `housekeeping`, `room-service` | Real task assignments and transitions, DND handling, required cleaning checklist and supervisor readiness; room food calls the restaurant module's server-priced POS flow. Housekeeping OFF removes Cleaning from the board. |
| `hotel-history` | Real historical stays and issued invoices plus the existing immutable old-register records. Owner/manager can review, filter, export and transcribe a completed old room record with the original receipt date. This does not create a live stay, folio, occupancy, receipt or tax invoice. |

## Canonical backend boundary

The read API is `bite_owner_pro_hotel_workspace`. It inherits the existing hotel workspace permissions and adds scoped payer allocations, refund links, audit events and checkout policy quotes. Finance-only users receive only the room/guest labels required to understand authorized folios; phone/address/private registration and document references are not added to that projection.

Quotes use `bite_owner_pro_hotel_quote`. Mutations use `bite_owner_pro_hotel_command` with stable request IDs and exact-payload replay checks, or the existing `BiteHospitality.command` contracts where already complete. Registration corrections use `bite_front_desk_command`. Protected ID uploads/list/read retain the existing guest document lifecycle and authenticated Edge copy API.

The additional command actions are `book`, `stay_amend`, `room_move`, `room_note`, `room_archive`, `guest_note`, `guest_edit`, `historical_room`, `charge_add`, `charge_edit`, `charge_void`, `payer_split`, `payer_reset`, `payment`, `refund`, `deposit`, `checkout`, `cancel`, `task_save`, `task_complete` and `service_next`.

Financial values remain numeric rupees in the existing backend. The presentation converts verified values to integer paise for exact input/display handling. No new sale, receipt, security or guest balance ledger is stored in the browser. New payer/refund link tables are allocation/audit metadata over canonical folio entries. Original room charges are retained; corrections append reversals/replacements. Already issued invoices are read from immutable snapshots; an open folio is explicitly a Proforma.

The configured production room tax is preserved. New same-day bookings use the configured reviewed `room_rate`; subsequent amendments, moves and advances retain the stay's captured `room_tax_rate`. The implementation does not substitute the reference preview's tax assumptions.

## Permissions, concurrency and recovery

- The module uses the core's authenticated property/outlet scope and checks current named permissions at action/form entry. Finance controls are removed for users without actual `folios` access. Stale callbacks are rejected.
- Server functions check current membership and action permissions before returning an idempotent replay. Revoking access therefore also revokes access to old request results.
- The property row lock serializes overlapping hotel writes. Check-in and room moves reject a room with an actual active occupant even if the planned departure date has passed. Planned later reservations remain quotable.
- The final command rechecks quote hash, stay version, capacity, identity references, room availability, actual amounts, receipt state and settlement conditions. Failure rolls back the command.
- Online receipts remain pending until a permitted person records actual verification/reference. Pending receipts block checkout. No browser success message substitutes for backend confirmation.
- Family check-in requires the existing minimum identity rule, distinct required front/back copies, room-specific allocations and an atomic group command.
- Private ID blobs remain memory-only. Viewer navigation, replacement, scope clear and destruction revoke object URLs. CSV/invoice outputs omit ID images and internal payment-account notes.
- Timestamped business-day preflight uses 11:00 Asia/Kolkata and integrates with the new operations closing helper when installed. Existing legacy closing guards remain in force; historical closings are not rewritten.

## Cross-module contracts

`A.hotelRooms()` exposes current in-house room, stay and folio UUID targets. `A.hotelFolio({roomId,stayId,folioId})` resolves a scoped exact folio. Room food uses `A.startPOS({roomId,stayId,folioId,channel:'room-service'})` and the restaurant module's canonical issue command. The hotel UI does not append a second food sale or receipt.

Hotel Guest Khata is `guest-bills` with `{filter:'credit'}` and uses canonical hotel credit receipt recovery. It is not copied into the restaurant customer ledger. Confirmed hotel changes invalidate hotel, restaurant, operations and shell data.

## Retained copies and immutable PDF handoff

The professional retained-copy dialog reuses `bite_guest_document_list`, `bite_guest_document_command` (`begin`, `finish`, `forget`), the private `bite-guest-documents` bucket and `BiteGuestDocuments.readCopy`, which invokes the authenticated `guest-document-copy` Edge function. It does not create public or signed document URLs. The existing helper prepares JPEG/PNG/PDF files and validates size, MIME and file headers. Upload uses `upsert:false`; the final `finish` command verifies the actual saved object before success is shown. Safe retry metadata contains a stable document request UUID and content fingerprint, never file bytes or guest details. A pending upload can be confirmed from the list, or retried with the identical file and request. Confirmed pending-copy recovery clears that request metadata. Removing a copy requires current property Owner role, a concrete review, Storage deletion and then the existing audited `forget` command. A partial delete is disclosed as incomplete instead of claimed as successful. This supporting-copy flow does not silently replace registration front/back references.

Final PDF export passes the original settled folio `invoice_snapshot` directly to `BiteHotelAccounts.invoicePDF`; current property tax, current balance, later Khata receipts and edited guest details cannot replace issue-time values. The PDF helper builds a real paginated `application/pdf` file locally. Single invoice printing uses the existing snapshot print helper; a multi-room print uses the existing booking statement helper with each original snapshot. Native sharing requires a reviewed guest number and permission, uses the existing strict `BiteHotelBilling.shareNumber` normalizer, and passes PDF files plus the issue-time summary to the device share sheet. Cancelled or unsupported sharing is reported honestly. The WhatsApp button is an explicit text handoff; it does not claim delivery or automatic PDF attachment. These additions require no database migration or production data changes.

## Acceptance evidence

The UI suite passes with verified empty and populated synthetic canonical data across all 18 routes. It verifies exact room-target UUIDs, no browser financial mutation/demo seed handlers, reservation advance before charge posting, permission revocation, safe non-finance cancellation display and scope cleanup. The historical-register review is also exercised, including its original amounts/date fields; notices are a pure projection of current permitted arrivals/departures and disappear on scope clear.

The focused document/invoice suite passes nine integration groups: authenticated copy download and URL cleanup; masking validation and a lost upload response; stable request reuse and pending recovery; Owner removal and stale role denial; stale scope suppression; real PDF byte structure and exact immutable snapshot HTML; separate multi-room invoices/proforma exclusion; reviewed native share/cancellation/fallback; and explicit WhatsApp handoff with revoked-permission denial. It loads the real existing document, billing and PDF helpers. Its Storage/Edge responses, guest records, canvas and DOM parser are synthetic unit boundaries; no message, file upload or production mutation is performed by the suite.

The isolated PostgreSQL 17.11 suite passes **46 semantic checks** over the actual existing hospitality migration chain plus the additive hotel migration. Checks include same-day check-in; exact replay and changed-payload rejection; occupied/overlapping room rejection; planned later turnover; separate rent/receipt/security; pending online receipts; payer split conservation; wrong-owner rejection; entry-only reception without finance; finance-only PII exclusion; revoked-permission replay rejection; cancellation/refund conservation; payer release audit; immutable guest registration snapshots; configured 7% tax and captured-rate preservation; day-use advance ceiling; append-only rent correction and room move; used-night and departure-day move conservation; family allocation and selected-room credit checkout; idempotent credit recovery with immutable invoice; 11AM closing lock; cleaning checklist/supervisor gate; two real concurrent writers producing one check-in winner; and historical-record receipt dates, overlap rejection, completed-only dates, permission isolation and no live-ledger side effects.

The PG runner refuses operation without explicit disposable runtime opt-in, permits loopback only, and recreates only the fixed validated `bite_pro_hotel_test` database. It does not use `PGDATABASE` to choose a destructive target. The standalone runner belongs in a dedicated PostgreSQL CI job.

The separate `scripts/owner_pro_room_integration_pg_test.cjs` suite passes **9 integration groups** on the actual `room_issue → room_pos` path, captured deployed POS engine and financial snapshot functions, and the real operations recipe hook. It verifies one canonical order/food charge/options snapshot/service task, no restaurant receipt or Khata duplication, exact one-time ingredient consumption, replay, wrong property, closed stay, immutable items/snapshots and complete rollback on recipe failure. Its additional checked-in fixture is `scripts/fixtures/owner_pro_room_live_functions.sql`. The runner recreates only the fixed loopback `bite_pro_room_integration_test` database with explicit disposable opt-in. Prerequisite table shapes and policies are sanitized source metadata; no production customer rows are loaded. Managed desktop/mobile browser review is owned by the root integration task.
