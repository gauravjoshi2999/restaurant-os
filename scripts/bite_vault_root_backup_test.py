"""Offline synthetic tests; never contact the Management API or use real keys."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import bite_vault_root_backup as backup

REF = 'abcdefghijklmnopqrst'
TOKEN = 'synthetic-token'
ROOT = 'ab' * 32
PASSWORD = 'synthetic-passphrase'


class VaultBackupTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.root = Path(cls.temp.name)
        cls.home = cls.root / 'gnupg'
        cls.home.mkdir(mode=0o700)
        cls.original_home = os.environ.get('GNUPGHOME')
        os.environ['GNUPGHOME'] = str(cls.home)
        args = ['--batch', '--pinentry-mode', 'loopback', '--passphrase', PASSWORD]
        backup.gpg_run(args + ['--quick-generate-key', backup.KEY_UID, 'ed25519', 'sign', '0'])
        listing = backup.gpg_run(['--batch', '--with-colons', '--fingerprint', '--list-secret-keys']).decode()
        cls.fingerprint = next(row.split(':')[9] for row in listing.splitlines() if row.startswith('fpr:'))
        backup.gpg_run(args + ['--quick-add-key', cls.fingerprint, 'cv25519', 'encr', '0'])
        cls.archive = cls.root / 'synthetic.gpg'
        backup.gpg_run(['--batch', '--trust-model', 'always', '--recipient', cls.fingerprint,
                        '--output', str(cls.archive), '--encrypt'], input_data=b'synthetic archive')

    @classmethod
    def tearDownClass(cls):
        subprocess.run(['gpgconf', '--kill', 'all'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if cls.original_home is None:
            os.environ.pop('GNUPGHOME', None)
        else:
            os.environ['GNUPGHOME'] = cls.original_home
        cls.temp.cleanup()

    def test_get_endpoint_and_response_validation(self):
        with patch.object(backup.urllib.request, 'build_opener') as builder:
            response = builder.return_value.open.return_value.__enter__.return_value
            response.status = 200
            response.read.return_value = json.dumps({'root_key': ROOT}).encode()
            self.assertEqual(backup.fetch_root(REF, TOKEN), ROOT)
            request = builder.return_value.open.call_args.args[0]
            self.assertEqual(request.get_method(), 'GET')
            self.assertEqual(request.full_url, backup.API + REF + '/pgsodium')
            self.assertEqual(request.get_header('Authorization'), 'Bearer ' + TOKEN)
            response.read.return_value = b'{"root_key":"bad"}'
            with self.assertRaises(backup.BackupError):
                backup.fetch_root(REF, TOKEN)
            response.read.return_value = b'x' * 4097
            with self.assertRaises(backup.BackupError):
                backup.fetch_root(REF, TOKEN)
        with self.assertRaises(backup.BackupError):
            backup.NoRedirect().redirect_request(None, None, 302, '', {}, 'https://other.invalid')

    def test_exact_recipient_and_real_round_trip_no_overwrite(self):
        recipient = backup.backup_recipient(self.archive)
        self.assertEqual(recipient, self.fingerprint)
        with tempfile.TemporaryDirectory(dir=self.root) as folder:
            final = backup.capture(REF, TOKEN, folder, recipient, PASSWORD,
                                   fetch=lambda *_: ROOT)
            ciphertext = final.read_bytes()
            self.assertNotIn(ROOT.encode(), ciphertext)
            self.assertEqual(final.stat().st_mode & 0o777, 0o600)
            self.assertEqual(list(Path(folder).iterdir()), [final])
            with self.assertRaises(backup.BackupError):
                backup.capture(REF, TOKEN, folder, recipient, PASSWORD,
                               fetch=lambda *_: self.fail('Must not fetch again'))
            self.assertEqual(final.read_bytes(), ciphertext)

    def test_missing_or_wrong_archive_fails(self):
        with self.assertRaises(backup.BackupError):
            backup.backup_recipient(self.root / 'missing.gpg')
        with patch.object(backup, 'gpg_run', side_effect=[
            ('sec:u:2048:1:1234567890ABCDEF:::::::e:\nfpr:::::::::' + self.fingerprint + ':\n').encode(),
            b':pubkey enc packet: version 3, algo 1, keyid FFFFFFFFFFFFFFFF\n']):
            with self.assertRaises(backup.BackupError):
                backup.backup_recipient(self.archive)

    def test_bad_fetch_and_bad_round_trip_leave_no_artifact(self):
        with tempfile.TemporaryDirectory(dir=self.root) as folder:
            with self.assertRaises(backup.BackupError):
                backup.capture(REF, TOKEN, folder, self.fingerprint, PASSWORD, fetch=lambda *_: 'bad')
            self.assertEqual(list(Path(folder).iterdir()), [])
            def mismatch(args, **kwargs):
                if '--encrypt' in args:
                    return backup.gpg_run(args, **kwargs)
                return b'wrong data'
            with self.assertRaises(backup.BackupError):
                backup.capture(REF, TOKEN, folder, self.fingerprint, PASSWORD,
                               fetch=lambda *_: ROOT, gpg=mismatch)
            self.assertEqual(list(Path(folder).iterdir()), [])

    def test_reject_insecure_directory_and_invalid_ref(self):
        with tempfile.TemporaryDirectory(dir=self.root) as folder:
            Path(folder).chmod(0o755)
            with self.assertRaises(backup.BackupError):
                backup.capture(REF, TOKEN, folder, self.fingerprint, PASSWORD,
                               fetch=lambda *_: self.fail('Must not fetch'))
        with self.assertRaises(backup.BackupError):
            backup.fetch_root('../not-a-project', TOKEN)


if __name__ == '__main__':
    unittest.main(verbosity=2)
