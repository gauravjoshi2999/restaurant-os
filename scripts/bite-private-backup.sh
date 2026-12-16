#!/usr/bin/env bash
# Private, encrypted PostgreSQL logical dump. No production restore is performed.
set -euo pipefail
umask 077
fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
[[ $# -eq 2 ]] || fail 'Usage: bite-private-backup.sh PRIVATE_OUTPUT_DIRECTORY VERIFIED_GPG_FINGERPRINT'
for cmd in pg_dump pg_restore gpg sha256sum mktemp stat; do command -v "$cmd" >/dev/null || fail "$cmd is required"; done
[[ -n ${PGHOST:-} && -n ${PGUSER:-} && -n ${PGDATABASE:-} ]] || fail 'Configure PGHOST, PGUSER and PGDATABASE in your private terminal.'
[[ ${PGSSLMODE:-} == verify-full ]] || fail 'Set PGSSLMODE=verify-full and configure the trusted server certificate.'
[[ -z ${PGPASSWORD:-} ]] || fail 'Use a private .pgpass/PGPASSFILE rather than PGPASSWORD.'
# libpq service settings precede environment defaults. Restrict this helper to
# one explicit TCP endpoint and a plain database name; do not accept another
# connection specification that could replace certificate verification.
[[ -z ${PGSERVICE:-} ]] || fail 'Unset PGSERVICE; configure the explicit connection variables.'
[[ "$PGHOST" =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ && -z ${PGHOSTADDR:-} ]] || fail 'Use one TCP DNS hostname or IPv4 address in PGHOST, without PGHOSTADDR.'
[[ "$PGDATABASE" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]*$ ]] || fail 'Use a plain PGDATABASE name, not a connection string or URI.'
[[ -z ${PGPORT:-} || "$PGPORT" =~ ^[0-9]+$ ]] || fail 'Use one numeric PGPORT.'
# libpq can otherwise prefer GSS encryption instead of verified TLS.
export PGGSSENCMODE=disable
[[ -d "$1" && ! -L "$1" ]] || fail 'Create a private output directory outside your Git repository.'
out=$(cd -- "$1" && pwd -P)
[[ -O "$out" ]] || fail 'Private output directory must be owned by the current user.'
mode=$(stat -c '%a' -- "$out") || fail 'Cannot verify private output directory permissions.'
[[ "$mode" =~ ^[0-7]{3,4}$ ]] && (( (8#$mode & 077) == 0 )) || fail 'Private output directory permissions must exclude group and other access (chmod 700).'
if command -v git >/dev/null && git -C "$out" rev-parse --is-inside-work-tree >/dev/null 2>&1; then fail 'Output must be outside any Git working tree.'; fi
fingerprint=$(printf '%s' "$2" | tr '[:lower:]' '[:upper:]')
[[ "$fingerprint" =~ ^([A-F0-9]{40}|[A-F0-9]{64})$ ]] || fail 'Provide the full, independently verified OpenPGP fingerprint.'
gpg --batch --with-colons --fingerprint --list-keys "$fingerprint" | awk -F: -v f="$fingerprint" '$1=="fpr" && $10==f {ok=1} END {exit !ok}' || fail 'Verified recipient is not present in the local keyring.'
stamp=$(date -u +%Y%m%dT%H%M%SZ)
target="$out/BITE-db-$stamp.dump.gpg"
[[ ! -e "$target" && ! -e "$target.sha256" ]] || fail 'Archive already exists; choose a new capture.'
tmp=$(mktemp -d "$out/.bite-backup.XXXXXXXX")
cleanup() {
  # Remove only our own staged checksum if our archive was not published.
  if [[ "$target.sha256" -ef "$tmp/checksum" && ! "$target" -ef "$tmp/archive.gpg" ]]; then
    rm -f -- "$target.sha256" || true
  fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
printf 'Capturing a single PostgreSQL snapshot; no plaintext file is written.\n' >&2
# Use a full custom-format pg_dump. Do not ignore any dump failure or exclude
# schemas automatically. Supabase-managed objects may require a compatible target.
pg_dump --no-password --format=custom --lock-wait-timeout=10s | \
  gpg --batch --yes --trust-model always --recipient "$fingerprint" --encrypt --output "$tmp/archive.gpg"
[[ -s "$tmp/archive.gpg" ]] || fail 'Empty encrypted archive.'
# Verify decryption and every archive entry can be decoded to SQL, without
# persisting unencrypted data. Requires the private key locally; not a restore.
gpg --decrypt "$tmp/archive.gpg" | pg_restore --file=/dev/null
# Stage and validate the checksum before publishing any final archive.
checksum=$(cd -- "$tmp"; sha256sum -- archive.gpg)
digest=${checksum%% *}
[[ "$digest" =~ ^[a-fA-F0-9]{64}$ ]] || fail 'Invalid encrypted archive checksum.'
printf '%s  %s\n' "$digest" "$(basename -- "$target")" > "$tmp/checksum"
# Publish the checksum first, and the archive last. Never overwrite another capture.
ln -T -- "$tmp/checksum" "$target.sha256"
ln -T -- "$tmp/archive.gpg" "$target"
printf 'Verified encrypted archive: %s\n' "$target"
printf 'Still required: restore into a separately approved isolated Supabase-compatible database; verify row counts, constraints, RLS, application flows, and separately back up Storage objects/configuration.\n'
