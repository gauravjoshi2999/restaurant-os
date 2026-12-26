# Pre check-in release controls

Use the existing reservation and check-in route. Never auto-create a stay, confirm occupancy or send WhatsApp messages from a background job. Mark sent reflects staff confirmation only. A lost link requires replacement. Review returns a submission for correction. Revoke voids the link. Group reservations retain assisted group processing at reception. Staff must verify the identity of the booked guest before applying corrections to their guest record.

## Before enabling any property

1. Use an isolated Supabase environment with the same schema and grants. Apply docs/sql/bite_precheck_v1.sql once. Check private schema grants, existing RLS and triggers. Verify docs/sql/bite_precheck_cleanup.sql against the existing pg_cron installation, including execution evidence. No paid resources. Expired temporary payloads must be scrubbed. Do not alter statutory register retention.
2. Deploy bite-precheck only to that environment with the exact preview origin. This single public function authenticates by booking token via the restricted guest RPC. Keep other function JWT settings intact. Bind the preview guest endpoint and CSP to the isolated host only. Test request throttling, document decoding, masking and storage quotas before exposure.
3. Test two unrelated properties, restricted staff, replay, cancellation, competing reception sessions, consent changes, expiry, correction, ID transfer to private guest storage, notification sound and the existing final check-in command. Use synthetic data. Do not message real guests or take payments. Check the route inventory, POS, checkout, Smart Room and billing.
4. Confirm property policy and privacy text, contact, document handling and retention. The guest form does not replace statutory registration, signatures or foreign guest reporting. Never ask for an unmasked Aadhaar. Do not enable until all gates are met.
5. Require protected merge, exact Main CI, verified database recovery point and rollback archive. Apply additive SQL and cleanup, deploy the scoped function and verified Cloudflare package. Enable only reviewed properties via private.bite_pc_enabled. Verify release integrity, consent, isolation, sharing and reception before expansion.
6. Roll back by disabling affected properties, revoking pending links, restoring the previous Cloudflare deployment and disabling the new endpoint. Keep cleanup and audit data. Do not remove existing security triggers. Confirm normal reservations, owner login and staff check-in still work.

## Local regression

Run node --test scripts/precheck_validation.test.cjs and node scripts/owner_pro_hotel.test.cjs. Run node scripts/precheck_isolated.mjs from the repository root with @electric-sql/pglite 0.6.4 in a disposable test environment. Its synthetic grants are fixtures only.
