"""Offline tests for the new staging sender bootstrap only. No network or handset."""
import base64
import contextlib
import copy
import datetime
import io
import json
import pathlib
import subprocess
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import partner_staging_sender as s

PID = 'synthetic-stage'
REF = 'z' * 20
OWNER = 'tester@example.invalid'
ROLE = 'projects/' + PID + '/roles/' + s.ROLE
EMAIL = s.ACCOUNT + '@' + PID + '.iam.gserviceaccount.com'
BINDING = {'role': ROLE, 'members': ['serviceAccount:' + EMAIL]}
BASE = '/v1/projects/' + PID
PATH = BASE + '/serviceAccounts/' + EMAIL
KEY = 'a' * 40


class Offline(unittest.TestCase):
    def setUp(self):
        self.policy = {'version': 3, 'etag': 'conditional-write', 'bindings': [
            {'role': 'roles/owner', 'members': ['user:' + OWNER]},
            {'role': 'roles/viewer', 'members': ['user:other@example.invalid'],
             'condition': {'title': 'preserved', 'expression': 'false'}}]}
        self.before = copy.deepcopy(self.policy)
        self.secrets = {'BITE_VERIFIED_PAGES_ORIGIN': s.sha('https://' + s.SITE)}
        self.role = self.account = None
        self.keys = []
        self.writes = []
        self.validation_error = self.fault = None
        self.validated = self.disabled = False
        self.log = io.StringIO()
        m = patch.multiple(s, call=self.fake, PROJECT_HASH=s.sha(PID),
                           NUMBER_HASH=s.sha('42'), BACKEND_HASH=s.sha('https://' + REF + '.supabase.co'))
        m.start()
        self.addCleanup(m.stop)
        sleep = patch.object(s.time, 'sleep')
        sleep.start()
        self.addCleanup(sleep.stop)

    def fake(self, host, path, token=None, body=None, **kw):
        if body is not None:
            self.writes.append((host, path))
        if host == s.SB:
            self.assertEqual((token, path), ('setup-only', '/v1/projects/' + REF + '/secrets'))
            if body is not None:
                self.assertTrue(self.validated)
                self.assertEqual([a['name'] for a in body], [s.SECRET])
                self.assertNotIn(s.SECRET, self.secrets)
                value = body[0]['value']
                account = json.loads(value)
                self.assertEqual((account['project_id'], account['client_email']), (PID, EMAIL))
                self.assertTrue(account['private_key'].startswith('-----BEGIN PRIVATE KEY-----'))
                self.secrets[s.SECRET] = s.sha(value)
                if self.fault == 'lost_response':
                    raise TimeoutError
                return {}
            return [{'name': k, 'value': v} for k, v in self.secrets.items()]
        if host == s.OAUTH:
            self.assertIsNone(token)
            form = s.urllib.parse.parse_qs(body.decode())
            a, b, sig = form['assertion'][0].split('.')
            claims = json.loads(base64.urlsafe_b64decode(b + '==='))
            self.assertEqual(claims['iss'], EMAIL)
            self.assertEqual(claims['scope'], 'https://www.googleapis.com/auth/firebase.messaging')
            pub = s.run('openssl', 'x509', '-pubkey', '-noout', data=self.cert)
            with s.os.fdopen(s.os.memfd_create('verify'), 'wb') as f, \
                 s.os.fdopen(s.os.memfd_create('sig'), 'wb') as g:
                f.write(pub)
                g.write(base64.urlsafe_b64decode(sig + '==='))
                f.flush()
                g.flush()
                result = subprocess.run(['openssl', 'dgst', '-sha256', '-verify',
                                         '/proc/self/fd/' + str(f.fileno()), '-signature',
                                         '/proc/self/fd/' + str(g.fileno())], pass_fds=(f.fileno(), g.fileno()),
                                        input=(a + '.' + b).encode(), capture_output=True)
                self.assertEqual(result.returncode, 0)
            return {'access_token': 'temporary-validation'}
        if host == s.FCM:
            self.assertEqual((token, path), ('temporary-validation', BASE + '/messages:send'))
            self.assertIs(body['validate_only'], True)
            self.assertNotIn('token', body['message'])
            if self.validation_error:
                raise s.Stop(self.validation_error)
            self.validated = True
            if self.fault == 'concurrent_writer':
                self.secrets[s.SECRET] = 'external'
            return {}
        self.assertEqual(token, 'owner-only')
        if host == s.CRM:
            if path == BASE + ':getIamPolicy':
                return copy.deepcopy(self.policy)
            self.assertEqual(path, BASE + ':setIamPolicy')
            self.assertEqual(body['policy']['etag'], self.before['etag'])
            self.assertEqual(body['policy']['bindings'], self.before['bindings'] + [BINDING])
            self.policy = copy.deepcopy(body['policy'])
            return self.policy
        self.assertEqual(host, s.IAM)
        if path == '/v1/' + ROLE:
            return self.role
        if path == BASE + '/roles':
            self.role = body['role']
            self.assertEqual(self.role['includedPermissions'], ['cloudmessaging.messages.create'])
            return self.role
        if path == PATH:
            return self.account
        if path == BASE + '/serviceAccounts':
            self.account = {**body['serviceAccount'], 'projectId': PID, 'email': EMAIL}
            return self.account
        if path == PATH + '/keys?keyTypes=USER_MANAGED':
            return {'keys': self.keys}
        if path == PATH + '/keys:upload':
            self.cert = base64.b64decode(body['publicKeyData'])
            self.assertNotIn(b'PRIVATE KEY', self.cert)
            end = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(
                days=30 if self.fault == 'lifetime' else 7)
            return {'name': PATH + '/keys/' + KEY, 'validBeforeTime': end.isoformat()}
        if path == PATH + '/keys/' + KEY + ':disable':
            self.disabled = True
            return {}
        self.fail('Unexpected destination')

    def setup_sender(self, pid=PID, ref=REF, owner=OWNER):
        with contextlib.redirect_stdout(self.log):
            s.provision(pid, owner, 'owner-only', ref, 'setup-only')

    def test_success_replay_and_private_output(self):
        self.setup_sender()
        self.assertTrue(self.validated)
        self.assertIn('SENDER_DIGEST_MATCH', self.log.getvalue())
        self.assertNotRegex(self.log.getvalue(), 'PRIVATE KEY|setup-only|owner-only|temporary-validation')
        n = len(self.writes)
        with self.assertRaisesRegex(s.Stop, 'DO_NOT_REPLACE'):
            self.setup_sender()
        self.assertEqual(n, len(self.writes))

    def test_wrong_identity_or_ambiguous_registration(self):
        row = {'projectId': PID, 'projectNumber': '42', 'lifecycleState': 'ACTIVE'}
        self.assertEqual(s.project([row]), (PID, '42'))
        for rows in ([], [row, row], [dict(row, projectNumber='43')], [dict(row, lifecycleState='DELETE_REQUESTED')]):
            with self.assertRaises(s.Stop):
                s.project(rows)
        for args in ({'pid': 'other'}, {'ref': 'x' * 20}, {'owner': 'other@example.invalid'}):
            with self.assertRaises(s.Stop):
                self.setup_sender(**args)
        self.assertFalse(any(h in (s.SB, s.IAM) for h, p in self.writes))

    def test_wrong_origin(self):
        self.secrets['BITE_VERIFIED_PAGES_ORIGIN'] = 'unexpected'
        with self.assertRaisesRegex(s.Stop, 'INVENTORY'):
            self.setup_sender()
        self.assertFalse(self.writes)

    def test_broad_role_or_preexisting_grant(self):
        self.role = {'stage': 'GA', 'includedPermissions': [s.PERM, 'unrelated']}
        with self.assertRaisesRegex(s.Stop, 'ROLE_PERMISSIONS'):
            self.setup_sender()
        self.policy['bindings'].append(dict(BINDING, role='roles/editor'))
        with self.assertRaisesRegex(s.Stop, 'SCOPE_CONFLICT'):
            self.setup_sender()
        self.assertFalse(any(h == s.IAM for h, p in self.writes))

    def test_refuse_existing_keys(self):
        self.account = {'email': EMAIL, 'displayName': 'BITE Staging FCM sender'}
        self.keys = ['do-not-touch']
        with self.assertRaisesRegex(s.Stop, 'EXISTING_USER_KEY'):
            self.setup_sender()
        self.assertFalse(self.disabled)

    def test_denied_fcm(self):
        self.validation_error = s.FCM + '_HTTP_403'
        with self.assertRaisesRegex(s.Stop, 'HTTP_403'):
            self.setup_sender()
        self.assertTrue(self.disabled)
        self.assertNotIn(s.SECRET, self.secrets)

    def test_expiry_limit(self):
        self.fault = 'lifetime'
        with self.assertRaisesRegex(s.Stop, 'CERT_LIFETIME'):
            self.setup_sender()
        self.assertTrue(self.disabled)
        self.assertFalse(self.validated)

    def test_race_observed_before_write(self):
        self.fault = 'concurrent_writer'
        with self.assertRaisesRegex(s.Stop, 'DO_NOT_REPLACE'):
            self.setup_sender()
        self.assertEqual(self.secrets[s.SECRET], 'external')
        self.assertTrue(self.disabled)

    def test_ambiguous_post_does_not_repeat_or_disable(self):
        self.fault = 'lost_response'
        with self.assertRaises(TimeoutError):
            self.setup_sender()
        self.assertIn('SECRET_WRITE_UNCERTAIN', self.log.getvalue())
        self.assertEqual(sum(h == s.SB for h, p in self.writes), 1)
        self.assertFalse(self.disabled)


if __name__ == '__main__':
    unittest.main()
