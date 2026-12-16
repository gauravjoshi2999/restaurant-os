# BITE Master Tracker — P141 addendum, 16 December 2026

Continues the [Master Tracker at 58fd4e68](https://github.com/gauravjoshi2999/restaurant-os/blob/58fd4e68caeb1770b23953af8e60668aa319dfdb/docs/BITE_MASTER_COMPLETION_TRACKER.md) on [draft #490](https://github.com/gauravjoshi2999/restaurant-os/pull/490). **Commercial release remains on hold.**

| Gate | New evidence | Outstanding |
| --- | --- | --- |
| Production activation | [Candidate changes](https://github.com/gauravjoshi2999/restaurant-os/commit/c6277d8b54600f2938d234c6df351bc214b26bfe) cover routine identity, privileges, role separation, transaction limits and client state. | Final source and migration reconciliation, operational approval, coordinated dependencies and genuine listing consent. |
| Post-commit recovery | [New isolated PostgreSQL job](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/49651946382/job/152926851809) verified retention, duplicate prevention and acceptance of the next request after pausing listing advancement. | Private operator clearance for forward recovery preserving later writes. No live recovery claimed. |
| Independent review | A separate Codex source review and follow-up examined migration, security, recovery and compatibility. Three high and two medium findings led to candidate changes. | Independent human sign-off on the final release and applicable GitHub checks. No GitHub approval inferred from AI review. |
| Hosting and verification | [New package job](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/49652531379/job/152928942232) at [39eb06ae](https://github.com/gauravjoshi2999/restaurant-os/commit/39eb06aeaef0fc75d8035ee2929b1898c6338014) verified 349 files per legacy preparation archive. [Review artifact](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/49652531379/artifacts/16931054655). | Functional release identity, accepted production fallback, authorized deployment and live verification. The public customer path served the hosting probe at readback. |

Existing service and release gates preserved. No production changes, merge, provider changes or added paid resources. Keep private evidence outside this repository.

## Release closure after [76c3f955](https://github.com/gauravjoshi2999/restaurant-os/commit/76c3f955e49b62e8fd721ed86e76c4a5dd8ac43c)

**HOLD.** [Review branch changes](https://github.com/gauravjoshi2999/restaurant-os/compare/76c3f955e49b62e8fd721ed86e76c4a5dd8ac43c...472b5abf515bbadb9136e3f3a32ed40ced921f7f) are separate from draft #490 and main. This update records only the new deltas.

- [Activation and recovery job](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/49664163601/job/152970563029) verified bounded cancellation, rejected routine and route drift, and repaired a deliberately failed search in disposable PostgreSQL 17. A request committed during the failure, its contents, the publication and its consent history survived. Only the governed search wrapper was repaired. No general restore or private recovery approval is implied.
- [Pages job](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/49664513892/job/152971818121) verified the changed Owner and Admin controls, failed refresh handling and compatibility of the new versioned client URLs across [candidate](https://github.com/gauravjoshi2999/restaurant-os/commit/67e72a458829befada37f84db5444a052d9d67b9) and [fallback](https://github.com/gauravjoshi2999/restaurant-os/commit/a13f92ed0f12d00485b5a3785b6521176ea01227). [Review artifact 16936664639](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/49664513892/artifacts/16936664639) contains 705 files per package. Neither has been deployed or accepted for rollback.
- [Concurrent role job](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/49665279889/job/152974550565) used the Pages client with isolated SQL results. A concurrent reviewer membership change blocked approval. Publication and reviewer revocation could not race past each other in either order.
- The public [Customer](https://biteos.pages.dev/restaurant-os/customer) and [Owner](https://biteos.pages.dev/restaurant-os/) routes served only the verification page. A preview cannot serve as a production rollback. Keep the current service in place.
- Required before release: independent final review and applicable release checks, private recovery and service-impact clearance, actual business consent, coordinated migration and backend activation, and authorized functional hosting with live verification and rollback acceptance. P139, P140 scope, P142 and G09 remain unchanged. No production, payment, trial or billing changes.

## 16 December 2026 — Recovery evidence carried forward from [ecefd112](https://github.com/gauravjoshi2999/restaurant-os/commit/ecefd1125f81ca9d5dd284fd887beca56bdb14c6)

- P140/F2 stays GREEN for the [accepted offline recovery scope](https://github.com/gauravjoshi2999/restaurant-os/blob/ecefd1125f81ca9d5dd284fd887beca56bdb14c6/docs/BITE_MASTER_COMPLETION_TRACKER.md#L2610). No repeat laptop restore or repeat owner acceptance is needed for that exercise. Private evidence stays outside the repository.
- [Request recovery](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/49706615662/job/153116702949) succeeded in isolated PostgreSQL 17. A second session committed a request during the correction. A fresh session verified request contents and consent history. The checks rejected a repeat repair and conflicting key reuse. This extends the earlier search repair to the request handler.
- [Pages readback](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/49706825617/job/153117392549) rejected mixed release responses in the new checks. The public host returned HOSTING_PROBE_ONLY. Application deployment and hosted rollback acceptance remain pending.
- Commercial HOLD. Record the authorized operator, exact release and current private recovery point with the reviewed correction and checks that preserve subsequent writes. Keep independent approval, activation, consent and hosted fallback gates intact. No production change, payment, refund, trial or added paid resources.

## 16 December 2026 — Draft #490 re-review

[Technical feedback](https://github.com/gauravjoshi2999/restaurant-os/pull/490#pullrequestreview-6364531522) is addressed on the review branch using [the existing listing response and review lineage](https://github.com/gauravjoshi2999/restaurant-os/compare/39eb06aeaef0fc75d8035ee2929b1898c6338014...c79d14b7adf85343d3262969f9d0d9b5bab67f8a). The release assembly now travels with the explicit hotel stop flag. The locked 23 sources and the reviewed candidate and fallback packages are unchanged.

- The offline delivery regression sent 55,853 dummy bytes exactly once through an 8 KiB pipe with a delayed reader. Health cancellation and timeout during a partial write also passed.
- Both digest-pinned Pages packages rejected incorrect bytes and MIME at each indexed browser URL, including the version query. The versioned legacy Owner and Admin controls passed stale-action and refresh-failure checks.
- [PR checks](https://github.com/gauravjoshi2999/restaurant-os/pull/490/checks) must show the paired integration job on the reviewed commit. Its disposable PostgreSQL 17 tests cover a later room edit across cancellation and commit and the Owner → Admin → same Owner sequence with real packaged handlers and fixture RPC responses. The 1.5 s test ceiling is a local regression bound only.

**Commercial HOLD.** Draft feedback is separate from independent human approval. Keep operator recovery clearance, service continuity, genuine listing consent, hosted app and rollback acceptance, G09, P139, the original P140 scope and P142 intact. No production change or deployment authority.

## 16 December 2026 — Supplementary review of Draft #490

The [220d1172 integration](https://github.com/gauravjoshi2999/restaurant-os/actions/runs/49714422200/job/153142577498) includes the c79d14b7 line. This delta retains both pinned packages and adds a reader-specific stop for conflicting approval or publication roles. Offline checks rejected early EOF, mismatched script bytes or MIME at all six browser URLs, stale ordinary and revalidated responses, and probe-only hosting. Mocked Edge checks covered browser denials and trusted automatic processing. No transaction or provider was accessed outside the isolated fixtures.

The [head checks](https://github.com/gauravjoshi2999/restaurant-os/pull/490/checks) and [commit-bound review evidence](https://github.com/gauravjoshi2999/restaurant-os/pull/490) must agree on the SHA. Require both integration and the changed-contract job. The new PostgreSQL 17 cases cover competing reservations, pending requests and room writes across cancellation and commit, early client exit, stale role decisions and separate readback after an interrupted post-commit stop.

**HOLD.** Keep P140/F2 V5 accepted offline. Record the private operator, current protected recovery point and exact release binding before production. Independent human review, actual consent, service continuity, hosting and fallback acceptance, G09, P139 and P142 remain required. No deployment or merge authorized.
