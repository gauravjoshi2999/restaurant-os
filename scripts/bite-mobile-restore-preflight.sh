#!/usr/bin/env bash
# Local operator-only inventory of an encrypted PostgreSQL custom dump.
# No database connection, network request, restore, or plaintext archive file.
set -euo pipefail
umask 077
[[ $# == 1 && -f "$1" && -s "$1" ]] || { echo 'Usage: bite-mobile-restore-preflight.sh EXISTING_ENCRYPTED_DUMP'; exit 1; }
for cmd in gpg pg_restore awk cat mktemp; do
  command -v "$cmd" >/dev/null || { echo "MISSING TOOL: $cmd"; exit 1; }
done
if command -v postgres >/dev/null; then postgres --version; else echo 'LOCAL POSTGRES SERVER: NOT AVAILABLE'; fi
pg_restore --version
sharedir=''
if command -v pg_config >/dev/null; then sharedir=$(pg_config --sharedir) || sharedir=''; fi
for ext in pg_cron pg_net supabase_vault; do
  if [[ -n "$sharedir" && -f "$sharedir/extension/$ext.control" ]]; then
    echo "LOCAL EXTENSION CONTROL $ext: PRESENT (not verified usable)"
  else
    echo "LOCAL EXTENSION CONTROL $ext: NOT FOUND"
  fi
done
if [[ -t 0 ]]; then export GPG_TTY=$(tty); fi
tmp=$(mktemp -d "${TMPDIR:-$HOME}/bite-preflight.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
# pg_restore --list may stop after the TOC. Drain remaining decrypted bytes
# without persisting them so GPG can finish integrity verification. Only
# fixed schema labels and aggregate counts may reach the operator report.
if gpg --pinentry-mode loopback --output - --decrypt "$1" | (
  rc=0
  pg_restore --list | awk '
    BEGIN { split("public private auth storage cron vault net", schemas, " "); }
    /^[0-9]+;[[:space:]]/ {
      entries++;
      if ($4 == "TABLE" && $5 == "DATA") {
        data[$6]++;
        if (($6 == "auth" && ($7 == "users" || $7 == "identities")) ||
            ($6 == "storage" && ($7 == "buckets" || $7 == "objects")) ||
            ($6 == "cron" && $7 == "job") || ($6 == "vault" && $7 == "secrets"))
          critical[$6 "." $7] = 1;
      } else if ($4 == "TABLE" && $5 != "ATTACH") { tables[$5]++; }
    }
    END {
      if (!entries) exit 2;
      printf "ARCHIVE TOC ENTRIES: %d\n", entries;
      for (i=1; i<=7; i++) {
        s=schemas[i]; printf "%s: TABLE DEFINITIONS %d; TABLE DATA ENTRIES %d\n", s, tables[s]+0, data[s]+0;
      }
      split("auth.users auth.identities storage.buckets storage.objects cron.job vault.secrets", keys, " ");
      for (i=1; i<=6; i++) printf "%s DATA: %s\n", keys[i], (critical[keys[i]] ? "LISTED" : "NOT LISTED");
    }' > "$tmp/report" || rc=$?
  cat >/dev/null || exit 1
  exit "$rc"
); then
  cat "$tmp/report"
  echo 'ARCHIVE INVENTORY COMPLETE - REVIEW ONLY; RESTORE NOT RUN'
else
  echo 'ARCHIVE INVENTORY NOT VERIFIED' >&2
  exit 1
fi
