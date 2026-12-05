# Private database backup helper (2 December 2026)

**Source-only helper.** No production credentials, database rows, backup files or encryption keys belong in GitHub, including public Actions artifacts. Do not run this from CI. Do not reset the production database password merely to run this helper.

Supabase Free does not include managed automatic backups. Official guidance:
- https://supabase.com/docs/guides/platform/backups
- https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore

Use a trusted Linux/WSL terminal with compatible PostgreSQL client tools (server currently PostgreSQL 17), GnuPG, and a private output directory outside Git. In the Supabase Connect dialog obtain the direct/session connection information and trusted CA certificate. Configure PGHOST, PGPORT, PGUSER, PGDATABASE, PGSSLMODE=verify-full and the trusted CA using libpq configuration; store the database password in a private, permission-0600 .pgpass/PGPASSFILE. Never paste passwords or private keys into chat or commit them. Independently verify your OpenPGP recipient fingerprint and ensure its private key is available locally for the integrity check. Keep the private key offline and separate from the backup.

Run:

```bash
bash scripts/bite-private-backup.sh /path/to/private-backups VERIFIED_FULL_GPG_FINGERPRINT
```

The helper streams a custom-format PostgreSQL logical dump directly into encryption, never writes the plaintext dump to disk, rejects unsuccessful dump/decryption/decode, and writes a checksum. This is an alternative logical export using PostgreSQL client tools, not a managed Supabase backup or a complete project clone. Managed schemas or privileges may make a generic full dump unavailable or incompatible. If it fails, use the official Supabase CLI roles/schema/data backup workflow in a secure environment instead of suppressing errors. Storage objects, roles/passwords outside the dump, managed configuration, Auth configuration, encryption root keys and Edge Functions require independent recovery planning.

**Restore acceptance:** a readable archive is not a verified restore. Do not restore over the live project. Use an explicitly designated isolated compatible target, verify object/row counts, native dependencies, constraints, indexes, RLS, actual Auth/Storage and owner/payment flows; preserve any changes since capture. Follow the official restore instructions for the chosen dump format and target. Record only nonsensitive evidence and checksum in the release tracker. Keep release gates closed until recovery and authenticated pilot acceptance are confirmed.

The helper was checked with Bash syntax and synthetic pg_dump/pg_restore stand-ins plus real local GnuPG: successful encryption/decryption and SHA-256, failure cleanup, and mandatory TLS configuration. No actual PostgreSQL dump or restore has been executed by this change.
