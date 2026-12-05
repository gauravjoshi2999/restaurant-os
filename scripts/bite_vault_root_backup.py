#!/usr/bin/env python3
"""Operator-only, GET-only Supabase Vault root-key capture. No plaintext file."""
import getpass
import json
import os
from pathlib import Path
import re
import ssl
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import warnings

API = 'https://api.supabase.com/v1/projects/'
KEY_UID = 'BITE Local Backup V2'
FILENAME = 'BITE-vault-root-V1.json.gpg'


class BackupError(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise BackupError('HTTP redirect refused')


def project_ref(value):
    if not re.fullmatch(r'[a-z]{20}', value):
        raise BackupError('Invalid project reference')
    return value


def fetch_root(ref, token):
    ref = project_ref(ref)
    if not token or any(c.isspace() for c in token):
        raise BackupError('Invalid access token format')
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}), NoRedirect(),
        urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    request = urllib.request.Request(API + ref + '/pgsodium',
        headers={'Authorization': 'Bearer ' + token, 'Accept': 'application/json'},
        method='GET')
    try:
        with opener.open(request, timeout=30) as response:
            raw = response.read(4097)
            if response.status != 200 or len(raw) > 4096:
                raise BackupError('Unexpected API response')
            payload = json.loads(raw)
    except urllib.error.HTTPError as exc:
        raise BackupError('Management API refused request (HTTP %d)' % exc.code) from None
    except (urllib.error.URLError, ValueError, UnicodeError, OSError):
        raise BackupError('Management API read failed') from None
    return validate_payload(payload)


def validate_payload(payload):
    if not isinstance(payload, dict) or set(payload) != {'root_key'}:
        raise BackupError('Unexpected root key response format')
    key = payload['root_key']
    if not isinstance(key, str) or not re.fullmatch(r'[0-9a-fA-F]{64}', key):
        raise BackupError('Root key validation failed')
    return key.lower()


def gpg_run(args, *, input_data=None):
    return subprocess.run(['gpg', *args], input=input_data, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, check=True, timeout=180).stdout


def backup_recipient(reference):
    # Require exactly one local V2 secret key, then address encryption by full
    # primary fingerprint rather than a loose name or a short key identifier.
    out = gpg_run(['--batch', '--with-colons', '--fingerprint', '--list-secret-keys', '=' + KEY_UID])
    fingerprints = []
    encryption_ids = set()
    pending = False
    for line in out.decode('utf-8').splitlines():
        f = line.split(':')
        if f[0] in ('sec', 'ssb'):
            pending = f[0] == 'sec'
            if len(f) > 11 and 'e' in f[11] and re.fullmatch(r'[0-9A-F]{16}', f[4]):
                encryption_ids.add(f[4])
        elif f[0] == 'fpr' and pending:
            if len(f) <= 9 or not re.fullmatch(r'(?:[0-9A-F]{40}|[0-9A-F]{64})', f[9]):
                raise BackupError('Invalid GPG fingerprint')
            fingerprints.append(f[9]); pending = False
    if len(fingerprints) != 1:
        raise BackupError('Expected exactly one existing BITE V2 secret key')
    # Cross-check the recipient of the already verified database archive.
    if not Path(reference).is_file() or not Path(reference).stat().st_size:
        raise BackupError('Existing verified encrypted archive required')
    packet = gpg_run(['--batch', '--list-only', '--list-packets', str(reference)])
    ids = set(re.findall(rb':pubkey enc packet:[^\n]*keyid ([0-9A-Fa-f]{16})', packet))
    if not ids or {x.decode('ascii').upper() for x in ids} - encryption_ids:
        raise BackupError('Existing archive recipient does not match the V2 key')
    return fingerprints[0]


def publish_verified(candidate, final):
    # Android Python may not provide os.link. Exclusively create the final
    # private file without overwriting any existing file, then verify bytes.
    ciphertext = candidate.read_bytes()
    if not ciphertext:
        raise BackupError('Encrypted output missing')
    fd = os.open(final, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, 'wb') as out:
            if out.write(ciphertext) != len(ciphertext):
                raise BackupError('Incomplete encrypted write')
            out.flush()
            os.fsync(out.fileno())
        if final.read_bytes() != ciphertext:
            raise BackupError('Encrypted copy mismatch')
    except BaseException:
        final.unlink(missing_ok=True)
        raise


def capture(ref, token, directory, recipient, passphrase, fetch=fetch_root, gpg=gpg_run):
    ref = project_ref(ref)
    directory = Path(directory)
    if not directory.is_dir() or directory.is_symlink() or directory.stat().st_mode & 0o077:
        raise BackupError('Backup directory must be private (0700)')
    final = directory / FILENAME
    if os.path.lexists(final):
        raise BackupError('Existing Vault backup preserved; refusing overwrite')
    root = fetch(ref, token)
    root = validate_payload({'root_key': root})
    # Store provenance with the root key, but only inside the encrypted payload.
    clear = json.dumps({'project_ref': ref, 'root_key': root}, separators=(',', ':')).encode('ascii')
    with tempfile.TemporaryDirectory(prefix='.vault-capture-', dir=directory) as temp:
        candidate = Path(temp) / FILENAME
        gpg(['--batch', '--yes', '--trust-model', 'always', '--recipient', recipient,
             '--output', str(candidate), '--encrypt'], input_data=clear)
        if not candidate.is_file() or candidate.stat().st_size == 0:
            raise BackupError('Encrypted output missing')
        # Verify complete decrypted payload in memory only, with the existing key.
        # Passphrase is supplied over stdin, not in argv or shell history.
        restored = gpg(['--batch', '--pinentry-mode', 'loopback', '--passphrase-fd', '0',
                        '--output', '-', '--decrypt', str(candidate)],
                       input_data=(passphrase + '\n').encode('utf-8'))
        if restored != clear:
            raise BackupError('Encrypted round-trip mismatch')
        candidate.chmod(0o600)
        publish_verified(candidate, final)
    return final


def main():
    os.umask(0o077)
    try:
        if len(sys.argv) != 2 or not sys.stdin.isatty():
            raise BackupError('Run in a private interactive terminal: script PROJECT_REF')
        ref = project_ref(sys.argv[1])
        directory = Path.home() / 'bite-backup-private'
        # Preflight before prompting for a sensitive token.
        if not directory.is_dir() or directory.is_symlink() or directory.stat().st_mode & 0o077:
            raise BackupError('Existing private backup directory required (0700)')
        if os.path.lexists(directory / FILENAME):
            raise BackupError('Existing Vault backup preserved; refusing overwrite')
        recipient = backup_recipient(Path.home() / 'storage/downloads/BITE-production-V2.dump.gpg')
        os.environ['GPG_TTY'] = os.ttyname(sys.stdin.fileno())
        if input('Confirm this is the source production project (type YES): ') != 'YES':
            raise BackupError('Cancelled')
        with warnings.catch_warnings():
            warnings.simplefilter('error', getpass.GetPassWarning)
            token = getpass.getpass('Temporary project-scoped Management API token: ')
            passphrase = getpass.getpass('Existing V2 GPG encryption-key password: ')
        capture(ref, token, directory, recipient, passphrase)
        print('VAULT ROOT KEY ENCRYPTED BACKUP PASS')
        print('Encrypted file: ~/bite-backup-private/' + FILENAME)
        print('Revoke the temporary token. Independent off-device retrieval still required.')
    except (BackupError, OSError, subprocess.SubprocessError, ValueError, getpass.GetPassWarning, EOFError, KeyboardInterrupt):
        # Do not display tracebacks, HTTP bodies, subprocess output, or credentials.
        print('VAULT ROOT KEY BACKUP NOT VERIFIED; existing archives unchanged.', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
