# Private database backup helper (2 December 2026)

**Source-only helper.** No production credentials, database rows, backup files or encryption keys belong in GitHub, including public Actions artifacts. Do not run this from CI. Do not reset the production database password merely to run this helper.

Supabase Free does not include managed automatic backups. Official guidance:
- https://supabase.com/docs/guides/platform/backups
- https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore

Use a trusted Linux/WSL terminal with compatible PostgreSQL client tools (server currently PostgreSQL 17), GnuPG, and a private output directory outside Git. In the Supabase Connect dialog obtain the direct/session connection information and trusted CA certificate. Configure PGHOST, PGPORT, PGUSER, PGDATABASE, PGSSLMODE=verify-full and the trusted CA using libpq configuration; store the database password in a private, permission-0600 .pgpass/PGPASSFILE. Never paste passwords or private keys into chat or commit them. Independently verify your OpenPGP recipient fingerprint and ensure its private key is available locally for the integrity check. Keep the private key offline and separate from the backup.

The helper accepts one explicit TCP DNS hostname (or IPv4 address), one optional numeric port, and a plain database name. Unset `PGSERVICE` and `PGHOSTADDR` first; do not place a connection URI or keyword connection string in `PGDATABASE`. Unix sockets and endpoint lists are deliberately rejected. PostgreSQL service settings can override environment defaults, and GSS encryption can take precedence over TLS; the helper forces `PGGSSENCMODE=disable` and continues to require `PGSSLMODE=verify-full` with a trusted CA. These restrictions are for the private capture helper only, not changes to the database or other applications.

Run:

```bash
bash scripts/bite-private-backup.sh /path/to/private-backups VERIFIED_FULL_GPG_FINGERPRINT
```

The helper streams a custom-format PostgreSQL logical dump directly into encryption, never writes the plaintext dump to disk, rejects unsuccessful dump/decryption/decode, and writes a checksum. This is an alternative logical export using PostgreSQL client tools, not a managed Supabase backup or a complete project clone. Managed schemas or privileges may make a generic full dump unavailable or incompatible. If it fails, use the official Supabase CLI roles/schema/data backup workflow in a secure environment instead of suppressing errors. Storage objects, roles/passwords outside the dump, managed configuration, Auth configuration, encryption root keys and Edge Functions require independent recovery planning.

**Restore acceptance:** a readable archive is not a verified restore. Do not restore over the live project. Use an explicitly designated isolated compatible target, verify object/row counts, native dependencies, constraints, indexes, RLS, actual Auth/Storage and owner/payment flows; preserve any changes since capture. Follow the official restore instructions for the chosen dump format and target. Record only nonsensitive evidence and checksum in the release tracker. Keep release gates closed until recovery and authenticated pilot acceptance are confirmed.

The helper was checked with Bash syntax and synthetic pg_dump/pg_restore stand-ins plus real local GnuPG: successful encryption/decryption and SHA-256, failure cleanup, and mandatory TLS configuration. No actual PostgreSQL dump or restore has been executed by this change.

## Operator-only recovery evidence: independent encrypted copy (P140)

This is a separate acceptance check, not a new backup, and does not require a database login, cloud resource or decryption. On the phone, locally calculate SHA-256 for each **existing encrypted archive** in the same capture set (database and private Storage). Use the original phone files as the independent baseline, not a copied checksum file. Check the capture identifier/timestamp locally to ensure the laptop copies correspond to those same files.

Termux, for each archive (paste its actual full local path when prompted):

```bash
read -r -p 'Existing encrypted archive path: ' archive
if [ -f "$archive" ] && [ -s "$archive" ]; then
  sha256sum -- "$archive" | cut -d ' ' -f 1
else
  echo 'MISSING OR EMPTY - NOT VERIFIED'
fi
```

Windows PowerShell (including Windows 8.1 with the built-in PowerShell 4.0 Get-FileHash cmdlet), repeat independently for the two corresponding encrypted laptop files:

```powershell
$file = Read-Host 'Existing encrypted laptop archive path'
$expected = (Read-Host 'SHA256 of corresponding original phone archive').Trim()
try {
  if ($expected -notmatch '^[0-9a-fA-F]{64}$') { throw 'Invalid SHA256' }
  $item = Get-Item -LiteralPath $file -ErrorAction Stop
  if ($item.PSIsContainer -or $item.Length -le 0) { throw 'Missing or empty archive' }
  $actual = (Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash
  if ($actual -ieq $expected) { 'COPY CHECKSUM PASS' }
  else { 'COPY CHECKSUM FAIL - do not use this copy' }
} catch { 'COPY CHECKSUM NOT VERIFIED' }
```

Keep both files unchanged. A mismatch means retain the original and investigate/re-copy; never delete the only backup. Record separately for database and Storage the capture date/time, comparison result, and verification time; share only those nonsensitive results, not paths, archives, credentials, hashes of private plaintext, screenshots containing secrets, or guest records. If the phone source is unavailable, mark this independent comparison NOT RUN. This command checks ciphertext identity only: it does not prove successful decryption, actual scheduled execution, full-stack restore, financial reconciliation or RTO. Separately verify the actual private helper v5 scheduled-entry receipt locally (new capture, checksum result, timestamp and exit status); a manual rehearsal or existing-set result is not proof of a fresh scheduled backup.
