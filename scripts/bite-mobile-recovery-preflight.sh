#!/usr/bin/env bash
# Offline, read-only preflight. Never connects to or restores a database.
set -euo pipefail
umask 077
fail() { printf 'PREFLIGHT BLOCKED: %s\n' "$1" >&2; exit 1; }
[[ $# == 4 ]] || fail 'Usage: script encrypted-db independent-db-copy private-work-dir estimated-restore-bytes'
archive=$1; copy=$2; work=$3; estimate=$4
for cmd in stat sha256sum df awk pg_restore postgres gpg; do command -v "$cmd" >/dev/null || fail "Missing tool: $cmd"; done
[[ "$archive" == *.dump.gpg && -f "$archive" && ! -L "$archive" && -s "$archive" ]] || fail 'Expected nonempty encrypted database archive'
[[ -f "$copy" && ! -L "$copy" && ! "$archive" -ef "$copy" ]] || fail 'Independent regular copy required'
[[ -f "$archive.sha256" && ! -L "$archive.sha256" ]] || fail 'Missing checksum receipt'
read -r expected filename < "$archive.sha256" || fail 'Invalid checksum receipt'
[[ "$expected" =~ ^[a-fA-F0-9]{64}$ && "$filename" == "$(basename -- "$archive")" ]] || fail 'Invalid checksum receipt'
for f in "$archive" "$copy"; do
  digest=$(sha256sum < "$f"); [[ ${digest%% *} == "${expected,,}" ]] || fail 'Ciphertext checksum mismatch'
done
printf 'CIPHERTEXT PARITY PASS (copy location independence not proven)\n'
[[ -d "$work" && ! -L "$work" && -O "$work" ]] || fail 'Private owned work directory required'
mode=$(stat -c %a -- "$work"); [[ "$mode" =~ ^[0-7]{3,4}$ ]] && (( (8#$mode & 077) == 0 )) || fail 'Work directory must exclude group/other access'
if command -v git >/dev/null && git -C "$work" rev-parse --is-inside-work-tree >/dev/null 2>&1; then fail 'Work directory inside Git'; fi
[[ "$estimate" =~ ^[1-9][0-9]{0,13}$ ]] || fail 'Supply positive estimated expanded database and Storage bytes'
free=$(df -Pk -- "$work" | awk 'END {print $4}'); [[ "$free" =~ ^[0-9]{1,14}$ ]] || fail 'Cannot determine available bytes'
# Conservative heuristic: double estimated restored footprint plus 2 GiB reserve.
required=$((estimate * 2 + 2147483648)); available=$((free * 1024))
printf 'AVAILABLE_BYTES=%s REQUIRED_ESTIMATE_BYTES=%s\n' "$available" "$required"
(( available >= required )) || fail 'Insufficient estimated capacity'
for cmd in postgres pg_restore; do
  version=$($cmd --version); [[ "$version" =~ [[:space:]]17\. ]] || fail 'PostgreSQL 17 tools required for production compatibility'
done
# Decode all entries to /dev/null, never persist plaintext or print archive metadata.
gpg --batch --decrypt -- "$archive" 2>/dev/null | pg_restore --file=/dev/null 2>/dev/null || fail 'Private archive decoding failed'
printf 'DATABASE PREFLIGHT PASS; FULL RECOVERY GATE REMAINS CLOSED\n'
printf 'Still required: independently verified copy custody, scheduled receipt, compatible Auth/Storage/extensions/config, isolated restore, reconciliation and RTO.\n'
