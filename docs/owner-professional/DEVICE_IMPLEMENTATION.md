# Retained Partner notification controls

## Scope and integration

`assets/owner-pro-device.js` registers the `devices` resource with the existing Owner Professional core. It adds no route and makes no RPC, native permission request or push request during registration, `load()`, or panel rendering. The shared notification-settings page appends `A.devices.panel()` using the approved panel, metric, button and modal primitives.

| Control | Handler | Existing integration |
| --- | --- | --- |
| Phone notification settings | `device-settings` | `Capacitor.Plugins.BiteOwnerPush.openNotificationSettings()` when available; manual Android guidance otherwise |
| Read-only push health | `device-health` | Authenticated `bite-owner-push-health`, body containing only the captured `restaurant_id` |
| Review lock-screen test | `device-test-open` | Local explicit confirmation; no send occurs when opening the dialog |
| Schedule confirmed test | `device-test-send` | Optional scoped existing registration refresh, then authenticated `bite-owner-push-test` for the captured outlet |

The optional context adapter is `ctx.syncOwnerPushTokenForScope(scope): Promise<boolean>`. It is called only after the Owner confirms a test and a native Partner push bridge is detected. The root integration adapts the existing token-sync lifecycle; this module never reads or retains the native FCM token. The original `syncOwnerPushToken(force=false)` now captures user, restaurant and property before its awaits and verifies them after session retrieval, native enablement and registration response. The adapter also applies the core's complete permission/membership signature check.

## Authorization and asynchronous behavior

Every action requires current property settings access. Server health and tests additionally require the actual restaurant Owner membership for the current outlet; a property role alone cannot grant that membership. The existing Edge Functions repeat their authoritative Owner check. Browser/older-APK guidance remains available without pretending that Android permissions are granted.

Each asynchronous boundary checks the captured scope and module generation before and after awaiting. A changed user, property, outlet or permission cannot send the later test request, display a stale diagnostic, or overwrite current token state. A health request already in flight is deduplicated. A test send requires a one-use intent created by its explicit confirmation dialog; closing or replacing that dialog clears the intent. Clear/navigation hooks cancel countdown timers. Late results do not reopen a closed or replaced dialog.

The health parser accepts only bounded aggregate counts from the existing endpoint. It discards response extras rather than displaying raw backend messages, tokens, device IDs or order data. The UI preserves the endpoint's `delivered_to_phone: NOT_VERIFIED` boundary: FCM submission is not evidence that Android displayed a notification.

## Lock-screen test semantics

The existing test endpoint schedules a test for registered Partner devices, with an approximately eight-second delay so the Owner can lock the phone. The UI displays **scheduled** only after the expected confirmed response. It does not claim Firebase submission or phone delivery from that response. The test creates no customer order, payment or refund.

A confirmed test starts a 60-second local cooldown. Server `429/test_cooldown` uses its bounded 1–60-second retry interval. No-device, expired/denied Owner session and definite service-unavailable responses have separate actionable states. An unknown transport or malformed response remains **unconfirmed**, with a conservative 60-second retry delay, because the request may have reached the server. The server's existing device-level rate limit remains authoritative after app reload or property remount.

The module updates only its own panel and countdown nodes. It does not rerender the full settings form every second or erase unrelated unsaved preference edits.

## Verification

```sh
node --check assets/owner-pro-device.js
node --test scripts/owner_pro_device.test.cjs scripts/owner_fcm_push.test.cjs scripts/owner_push_health.test.cjs
```

**34 tests passed:** 14 new module runtime cases, 12 existing/extended FCM cases, and eight existing health cases. The new cases cover no automatic network/native activity, browser fallback, native open scope changes, exact outlet-only Edge payloads, aggregate whitelisting, invalid diagnostic rejection, duplicate reads, permission/membership denial, explicit test intent, cooldown behavior, registration races, definite/unconfirmed errors, and stale error-body parsing.

Two tests extract and execute the actual current `syncOwnerPushToken` function from `index.html`. They verify that user/outlet/property/Owner-role changes during `getSession()` or `native.enable()` prevent registration, and that a stale registration response never saves token state. The actual function's captured restaurant ID is asserted; the previous regex assertion was updated to the stronger captured-user check.

All test responses and native bridges are synthetic. No real test push, device registration, Edge invocation or credential access was executed during implementation. Root coordinates final browser review and script inclusion; this module changes no Edge Function, Android permission policy or production delivery configuration.
