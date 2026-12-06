"""Focused portable publish checks; no real API calls or credentials."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import bite_vault_root_backup as backup


class MobilePublishTest(unittest.TestCase):
    def test_no_hardlink_available(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)
            src, dst = p / 'candidate', p / 'final'
            src.write_bytes(b'synthetic ciphertext')
            with patch.object(os, 'link', side_effect=AttributeError('not available'), create=True):
                backup.publish_verified(src, dst)
            self.assertEqual(dst.read_bytes(), src.read_bytes())
            self.assertEqual(dst.stat().st_mode & 0o777, 0o600)

    def test_existing_target_not_overwritten(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)
            src, dst = p / 'candidate', p / 'final'
            src.write_bytes(b'new ciphertext')
            dst.write_bytes(b'original ciphertext')
            with self.assertRaises(FileExistsError):
                backup.publish_verified(src, dst)
            self.assertEqual(dst.read_bytes(), b'original ciphertext')

    def test_write_failure_cleans_new_file_only(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)
            src, dst = p / 'candidate', p / 'final'
            src.write_bytes(b'synthetic ciphertext')
            with patch.object(os, 'fsync', side_effect=OSError('synthetic failure')):
                with self.assertRaises(OSError):
                    backup.publish_verified(src, dst)
            self.assertFalse(dst.exists())
            self.assertEqual(src.read_bytes(), b'synthetic ciphertext')

    def test_empty_candidate_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)
            src, dst = p / 'candidate', p / 'final'
            src.touch()
            with self.assertRaises(backup.BackupError):
                backup.publish_verified(src, dst)
            self.assertFalse(dst.exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)
