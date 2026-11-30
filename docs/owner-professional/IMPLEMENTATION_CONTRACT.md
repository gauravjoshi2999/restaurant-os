# BITE Owner Professional — implementation contract

## Authority and baseline

This work executes the attached **BITE Owner — Exact Reference Implementation Master Prompt** against the existing application. It does not authorize replacement of production data, Customer or Super Admin applications, existing payment controls, or provider configuration.

- Baseline: `85c2161aa4976ab49e6282cc8f80f6188f294718` on `main`.
- Repository: `gauravjoshi2999/restaurant-os`.
- Supabase project: `wedbgpybbgsszcmffoha`.
- Immutable reference: `bite-owner-interactive-preview.html`, 557,858 bytes.
- Reference SHA-256: `52b67593964e882809486132a6d906211de18e0cb67c65385581ff017097176b`.
- Reference inventory: 77 routes, 247 action keys, 91 form handlers. The inventory is a coverage requirement, not a claim that those functions are implemented.

## Pre-implementation findings

The existing application already has authenticated property/outlet context, hotel workspace and command RPCs, POS creation, room posting, Khata, Cashbook, purchases and stock, payroll, support, and gated paid-subscription workflows. The new presentation must use those actual contracts with current server permissions.

| Area | Reference behavior | Existing contract / gap | Classification and implementation decision |
| --- | --- | --- | --- |
| Owner shell | Exact header, property selector, four-card home, More page, mode-aware navigation | `activateSession`, `loadAccessContext`, `BiteHospitality`, `showPage` | A/B: replace the Owner presentation within its existing lifecycle; retain other applications |
| Property identity | Name/address/contact/logo/vegetarian declaration | `bite_property_command` configuration; restaurant identity approval requests; no property logo/declaration contract | B/C: preserve approval boundaries; show field-level unavailable states until supported |
| Business modules | Hotel/restaurant/hybrid and module controls | Server-owned capabilities; hotel-only explicitly excludes restaurant POS | B/C: save only server-valid configurations; no frontend capability escalation |
| Operating hours | Open/close, weekdays, online pause, PIN delivery areas | Existing hours, temporary closure, delivery/pickup, scheduling, owner-funded free-delivery offer, and PIN-validated zone RPCs; weekdays added by this implementation | B/C: preserve the actual PIN serviceability contract and wrap canonical zone RPCs with scoped replay/CAS protection; add weekday-aware customer checks |
| Hotel settings | Check-in/out, business-day boundary, day-use | Existing check-in/out and hotel policy; same-day rejected by current availability contract | B/C: current supported settings only until audited day-use semantics exist |
| Billing | Tax rules, prefix, print size/footer | Property tax profile exists; invoice generation and historical snapshot are server-owned | B/C: do not retroactively change invoice snapshots or claim unsupported numbering |
| Staff access | Separate entry and finance permissions | `bite_save_staff_access`; property role and restaurant membership are separate | B: use actual named-user permission assignments; remove role simulation |
| Notifications | Real event links and read state | Existing order/subscription notices; no complete persistent per-user inbox | B/C: derive verified notices; distinguish device display preferences from server delivery |
| Subscriptions | Catalog, usage, checkout, status, receipt | Catalog/trial RPCs; production checkout and verify Edge Functions with `sales_available` gate | B: preserve gate; no success selectors, simulated activation, or real-money test |
| Business change requests | Submission and timeline | `restaurant_change_requests` with separate platform approval | B: Owner submits; cannot approve own request |
| Support | Ticket, timeline, reply, attachment, resolution | Owner ticket insert/history exists; staff-only status/response; attachments and Owner replies absent | B/C/D: create/read actual ticket; no fake support response or Owner self-approval |
| Audit | Recorded actor/time/action | `bite_property_audit` and domain append-only histories | B: load scoped server history; never manufacture audit entries in browser |
| Integrations | Setup cards and steps | Some provider integrations exist; reference cards are demonstrations | A/D: accurate status/help only; no fabricated connection |
| Data tools | Demo backup/reset/import | Browser sample-state machinery | D: remove production restore/reset mutations; scoped authorized exports remain possible |
| Guides/comparison | Navigation and explanatory views | Static reference material | A: preserve useful help with production wording and clear capability limits |

Domain-level route/action mappings accompany this document. A = presentation/local UI only; B = existing trusted backend; C = missing or materially different backend contract; D = preview-only behavior that must not mutate production.

## Shared presentation boundary

The new interface mounts inside the existing authenticated Owner session in a ShadowRoot. This isolates the exact approved CSS from old Owner and Super Admin styles. It does not create another authentication stack or another business datastore. Production opt-in is a presentation-only pilot flag, never an authorization boundary.

Modules register through `BiteOwnerProfessional.register(name, factory)`. Each factory receives `A`, the reference-compatible UI helpers and production boundary. It returns `{load(scope), clear()}`. No module is instantiated before an authenticated Owner property exists.

- `A.ctx`: existing `sb`, `getAccess`, `getUser`, `getState`, `switchProperty`, `logout` callbacks.
- `A.scope()`: `{userId, propertyId, restaurantId, role, key, version}`.
- `A.current(scope)` / `A.assertCurrent(scope)`: reject data from a superseded user/property/outlet generation.
- `A.rpc(name, args)`: preserve explicit server parameters, throw errors, reject stale responses, return data.
- `A.command(action, payload)`: use existing property command boundary with its stable retry identity.
- `A.reload(moduleName)`: reload actual data and redraw. A failed reload does not turn a confirmed mutation into an unconfirmed mutation.
- `A.mutate(key, operation, options)`: duplicate-submit lock, pending/error state, scope check, success only after backend confirmation. Options include `reload`, `success`, and `close`.
- `A.can('perm:name')` / `A.can('cap:name')`: actual property permissions/capabilities. Legacy reference aliases map conservatively; they do not grant restaurant memberships.
- `A.dom`: ShadowRoot-scoped queries/events; element creation uses the real document.
- Exact reference helpers: `route`, `on`, `form`, `go`, `back`, `refresh`, `e`, `money`, `moneyPaise`, `field`, `btn`, `nav`, `panel`, `metric`, `badge`, `tabs`, `empty`, `note`, `modal`, `confirm`, `toast`, `csv`, `download`, `print`, `copy`.
- `A.s`: empty initial domain collections, populated only from verified backend reads. It is a view model, not a browser ledger.

## Sequence and release gates

1. Complete reference and deployed-schema inventories and traceability matrix before presentation edits.
2. Implement exact shared shell/primitives and domain presentations with existing scoped APIs.
3. Add versioned, additive backend changes for unambiguous missing contracts; review server permissions and replay/concurrency semantics.
4. Run isolated database tests and existing regression suites. Current production database is not a test environment.
5. Compare rendered reference/implementation at widths 320, 360, 390, 430, 768, 820, 1024, 1280, 1440, and 1600, including inner forms and adverse states.
6. Publish a reviewable branch/PR with explicit unresolved gaps, exact CI evidence, migration readiness, and rollout status.
7. Enable only an approved pilot when server changes and recovery readiness are verified. Do not infer a live deployment from a local file, commit, or successful build.

## Material risks identified before coding

- Preview split tender differs from current single-method payment contract.
- Preview split folios differ from current percentage payer statements; those are not interchangeable.
- Current purchase-item insert posts its entire quantity to stock; partial receiving needs a separate atomic receiving model that preserves existing history.
- Same-day stay rules are rejected by existing date-range contracts and require a deliberate server model.
- Property staff permissions do not grant arbitrary restaurant finance/payroll/supplier access.
- A live read-only RLS review found broad restaurant-member finance SELECT policies; frontend hiding cannot repair them.
- No separate staging database, backup/PITR readiness, or payment-sales readiness has been verified. Those claims must remain unverified until supported by evidence.
- Provider credentials, financial approval, guest documents, and production records must never be placed in public QA fixtures or committed inventory snapshots.

## Completion standard

Routes and controls remain individually tracked as implemented, guarded-unavailable, or pending, with tests and actual backend sources. Visual similarity alone is not completion. A disabled unsupported operation remains an explicit gap and is never counted as delivered functionality.
