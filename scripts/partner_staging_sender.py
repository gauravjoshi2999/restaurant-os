"""One owner-authorized BITE staging sender, never a production or device send.

Run with python3 -I in the owner's trusted Google Cloud Shell. No CLI arguments
performs a read-only Google and public destination preflight. --authorize-staging
also needs a short-lived project-scoped Supabase token granting ONLY Edge
function secrets, read and write. Paste once into the hidden prompt, then revoke
that setup token. No Supabase CLI or other package installation is needed.
The sender key is generated in memory, expires within seven days, and is never
printed or placed in a file. Changing an existing secret or rotating credentials
is deliberately outside this tool. Run only once, without parallel editors.
"""
import base64
import datetime as dt
import getpass
import hashlib
import http.client
import json
import os
import re
import resource
import subprocess
import sys
import time
import urllib.parse
import warnings

PROJECT_HASH = 'eacd0ee8dd23f9543c5e51e326ec34f37525d94cff46bdf2b873ebbbcf4e46fa'
NUMBER_HASH = '21045ba9dbef3b5e573f20addc41988fe688b3ada4ad40d59ec22734ab6fad44'
BACKEND_HASH = '591fe9e0ad698d54c5deb8fd78b8fe92dca5b2fca784f14821d844007a9e3516'
MANIFEST = '0b2d8187c54428d64926c8cab3e3111329730cc714a742ef134ace3ac02cf1a4'
SITE = 'bite-partner-staging.pages.dev'
SECRET = 'FIREBASE_SERVICE_ACCOUNT_JSON'
ACCOUNT = 'bite-staging-fcm'
ROLE = 'biteStagingSendOnly'
PERM = 'cloudmessaging.messages.create'
IAM = 'iam.googleapis.com'
CRM = 'cloudresourcemanager.googleapis.com'
SB = 'api.supabase.com'
OAUTH = 'oauth2.googleapis.com'
FCM = 'fcm.googleapis.com'
USAGE = 'serviceusage.googleapis.com'
TTL_DAYS = 7


class Stop(Exception):
    """Only fixed messages and HTTP status codes may leave this process."""


def require(ok, reason):
    if not ok:
        raise Stop(reason)


def sha(data):
    return hashlib.sha256(data if isinstance(data, bytes) else data.encode()).hexdigest()


def encode(data):
    return json.dumps(data, separators=(',', ':')).encode()


def run(*cmd, data=None):
    p = subprocess.run(cmd, input=data, capture_output=True, timeout=75)
    require(p.returncode == 0, 'CHECK_' + cmd[0].upper() + '_LOGIN_OR_COMMAND')
    return p.stdout


def call(host, path, token=None, body=None, *, method=None, allow_missing=False, raw=False):
    require(host in (SITE, IAM, CRM, SB, OAUTH, FCM, USAGE), 'DESTINATION')
    headers = {'Accept-Encoding': 'identity', 'Cache-Control': 'no-store'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if body is not None:
        if isinstance(body, bytes):
            headers['Content-Type'] = 'application/x-www-form-urlencoded'
        else:
            headers['Content-Type'] = 'application/json'
            body = encode(body)
    con = http.client.HTTPSConnection(host, timeout=25)
    try:
        con.request(method or ('POST' if body is not None else 'GET'), path, body, headers)
        res = con.getresponse()
        blob = res.read(4_000_001)
        require(len(blob) <= 4_000_000 and not res.getheader('Location'), 'RESPONSE_OR_REDIRECT')
        if allow_missing and res.status == 404:
            return None
        require(res.status in (200, 201, 204), host + '_HTTP_' + str(res.status))
        return blob if raw else json.loads(blob or b'{}')
    finally:
        con.close()


def backend():
    data = call(SITE, '/restaurant-os/bite-staging-release.json', raw=True)
    require(sha(data) == MANIFEST, 'STAGING_MANIFEST_CHANGED')
    m = json.loads(data)
    origin = m['backend_origin']
    require(m['synthetic_only'] is True and m['production_access'] is False and
            m['release_authorized'] is False and m['web_origin'] == 'https://' + SITE and
            sha(origin) == BACKEND_HASH, 'WRONG_BACKEND')
    return re.fullmatch(r'https://([a-z]{20})\.supabase\.co', origin)[1]


def project(rows):
    matches = [r for r in rows if sha(r['projectId']) == PROJECT_HASH and
               sha(str(r['projectNumber'])) == NUMBER_HASH and r['lifecycleState'] == 'ACTIVE']
    require(len(matches) == 1, 'SELECT_THE_FIREBASE_STAGING_OWNER_IN_CLOUD_SHELL')
    return matches[0]['projectId'], str(matches[0]['projectNumber'])


def policy(pid, auth, owner):
    p = call(CRM, '/v1/projects/' + pid + ':getIamPolicy', auth,
             {'options': {'requestedPolicyVersion': 3}})
    require(p.get('etag') and any(b['role'] == 'roles/owner' and
            'condition' not in b and 'user:' + owner in b['members']
            for b in p['bindings']), 'ACTIVE_ACCOUNT_IS_NOT_DIRECT_OWNER')
    return p


def check_bindings(p, member, role):
    matching = [b for b in p['bindings'] if b['role'] == role or member in b['members']]
    require(not matching or matching == [{'role': role, 'members': [member]}],
            'EXISTING_IAM_SCOPE_CONFLICT')
    return bool(matching)


def check_role(role):
    require(not role.get('deleted') and role['stage'] == 'GA' and
            role['includedPermissions'] == [PERM], 'WRONG_ROLE_PERMISSIONS')


def inventory(ref, pat):
    rows = call(SB, '/v1/projects/' + ref + '/secrets', pat)
    digests = {r['name']: r['value'] for r in rows}
    require(len(rows) == len(digests) and
            digests.get('BITE_VERIFIED_PAGES_ORIGIN') == sha('https://' + SITE),
            'WRONG_SECRET_INVENTORY')
    return digests


def no_overwrite(ref, pat):
    require(SECRET not in inventory(ref, pat), 'EXISTING_SENDER_DO_NOT_REPLACE')


def generate():
    data = run('openssl', 'req', '-x509', '-sha256', '-nodes', '-newkey', 'rsa:2048',
               '-days', str(TTL_DAYS), '-subj', '/CN=BITE-Staging-FCM',
               '-keyout', '/dev/stdout', '-out', '/dev/stdout')
    cert = re.search(b'-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----', data, re.S)[0] + b'\n'
    private = re.search(b'-----BEGIN PRIVATE KEY-----.*?-----END PRIVATE KEY-----', data, re.S)[0] + b'\n'
    require(run('openssl', 'pkey', '-pubout', data=private) ==
            run('openssl', 'x509', '-pubkey', '-noout', data=cert), 'CERT_MISMATCH')
    return private, cert


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=')


def assertion(key, email):
    now = int(time.time())
    signed = b64(encode({'alg': 'RS256', 'typ': 'JWT'})) + b'.' + b64(encode({
        'iss': email, 'scope': 'https://www.googleapis.com/auth/firebase.messaging',
        'aud': 'https://' + OAUTH + '/token', 'iat': now, 'exp': now + 600}))
    # Carry only a file descriptor to OpenSSL. No secret in argv or regular files.
    fd = os.memfd_create('staging-rsa', os.MFD_CLOEXEC)
    try:
        os.write(fd, key)
        os.lseek(fd, 0, 0)
        sig = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', '/proc/self/fd/' + str(fd)],
                             input=signed, pass_fds=(fd,), capture_output=True, timeout=15)
        require(sig.returncode == 0, 'SIGNATURE_FAILED')
        return (signed + b'.' + b64(sig.stdout)).decode()
    finally:
        os.close(fd)


def validate(pid, email, key):
    form = urllib.parse.urlencode({'grant_type': 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                                    'assertion': assertion(key, email)}).encode()
    # New project IAM bindings and public certificates may need time to propagate.
    for delay in (0, 5, 15, 30, 45):
        time.sleep(delay)
        try:
            access = call(OAUTH, '/token', body=form)['access_token']
            require(bool(access), 'EMPTY_OAUTH_RESPONSE')
            call(FCM, '/v1/projects/' + pid + '/messages:send', access,
                 {'validate_only': True, 'message': {'topic': 'bite-staging-validation-only',
                                                    'data': {'probe': 'validation-only'}}})
            return
        except Stop as exc:
            if str(exc) not in (OAUTH + '_HTTP_400', FCM + '_HTTP_403') or delay == 45:
                raise


def provision(pid, owner, auth, ref, pat):
    require(sha(pid) == PROJECT_HASH and re.fullmatch('[a-z]{20}', ref)
            and sha('https://' + ref + '.supabase.co') == BACKEND_HASH, 'WRONG_DESTINATION')
    role = 'projects/' + pid + '/roles/' + ROLE
    email = ACCOUNT + '@' + pid + '.iam.gserviceaccount.com'
    member = 'serviceAccount:' + email
    base = '/v1/projects/' + pid
    sa = base + '/serviceAccounts/' + email
    no_overwrite(ref, pat)
    p = policy(pid, auth, owner)
    bound = check_bindings(p, member, role)
    previous = call(IAM, sa, auth, allow_missing=True)
    existing_role = call(IAM, '/v1/' + role, auth, allow_missing=True)
    if existing_role is not None:
        check_role(existing_role)
    if previous is not None:
        require(previous.get('displayName') == 'BITE Staging FCM sender' and
                previous['email'] == email and not previous.get('disabled'), 'UNEXPECTED_ACCOUNT')
        require(not call(IAM, sa + '/keys?keyTypes=USER_MANAGED', auth).get('keys'),
                'EXISTING_USER_KEY_REVIEW_REQUIRED')
    else:
        require(not bound, 'STALE_BINDING')
    key, cert = generate()
    if existing_role is None:
        check_role(call(IAM, base + '/roles', auth, {'roleId': ROLE, 'role': {
            'title': 'BITE staging send only', 'stage': 'GA', 'includedPermissions': [PERM]}}))
    if previous is None:
        created = call(IAM, base + '/serviceAccounts', auth, {
            'accountId': ACCOUNT, 'serviceAccount': {'displayName': 'BITE Staging FCM sender'}})
        require(created['email'] == email and created['projectId'] == pid, 'ACCOUNT_MISMATCH')
        time.sleep(8)
    if not bound:
        p['bindings'].append({'role': role, 'members': [member]})
        call(CRM, base + ':setIamPolicy', auth, {'policy': p, 'updateMask': 'bindings,etag'})
    require(check_bindings(policy(pid, auth, owner), member, role), 'MISSING_BINDING')
    check_role(call(IAM, '/v1/' + role, auth))
    no_overwrite(ref, pat)
    require(not call(IAM, sa + '/keys?keyTypes=USER_MANAGED', auth).get('keys'), 'KEY_CONFLICT')
    uploaded = call(IAM, sa + '/keys:upload', auth,
                    {'publicKeyData': base64.b64encode(cert).decode()})
    kid = uploaded['name'].rsplit('/', 1)[-1]
    require(re.fullmatch('[0-9a-f]{40}', kid), 'CHECK_UPLOADED_CERTIFICATE')
    attempted = False
    try:
        end = dt.datetime.fromisoformat(uploaded['validBeforeTime'].replace('Z', '+00:00'))
        require(0 < end.timestamp() - time.time() <= TTL_DAYS * 86400 + 60, 'CERT_LIFETIME')
        validate(pid, email, key)
        print('BITE_STAGING_FCM_VALIDATE_ONLY_OK (no delivery)')
        value = encode({'type': 'service_account', 'project_id': pid, 'private_key_id': kid,
                        'private_key': key.decode(), 'client_email': email}).decode()
        no_overwrite(ref, pat)
        require(check_bindings(policy(pid, auth, owner), member, role), 'LOST_BINDING')
        check_role(call(IAM, '/v1/' + role, auth))
        attempted = True
        call(SB, '/v1/projects/' + ref + '/secrets', pat, [{'name': SECRET, 'value': value}])
        require(inventory(ref, pat).get(SECRET) == sha(value), 'SECRET_DIGEST_CHECK_REQUIRED')
        print('BITE_STAGING_SENDER_DIGEST_MATCH', 'expires', end.isoformat())
        print('No phone push sent.')
    except BaseException:
        if attempted:
            print('SECRET_WRITE_UNCERTAIN. Do not retry. Review the staging secret and certificate.')
        else:
            # Only the new public key, never a previously registered credential.
            call(IAM, sa + '/keys/' + kid + ':disable', auth, {})
            print('UNUSED_NEW_CERTIFICATE_DISABLED')
        raise


def main():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    require(sys.argv[1:] in ([], ['--authorize-staging']), 'BAD_ARGUMENTS')
    ref = backend()
    users = json.loads(run('gcloud', 'auth', 'list', '--filter=status:ACTIVE', '--format=json'))
    require(len(users) == 1, 'ONE_SIGNED_IN_GOOGLE_ACCOUNT_REQUIRED')
    owner = users[0]['account']
    pid, number = project(json.loads(run('gcloud', 'projects', 'list', '--format=json')))
    auth = run('gcloud', 'auth', 'print-access-token', owner).decode().strip()
    policy(pid, auth, owner)
    status = call(USAGE, '/v1/projects/' + number + '/services/' + FCM, auth)
    require(status['state'] == 'ENABLED', 'FCM_NOT_ENABLED')
    print('BITE_STAGING_OWNER_AND_FCM_ENABLED')
    if not sys.argv[1:]:
        return
    require(sys.stdin.isatty() and sys.stderr.isatty(), 'INTERACTIVE_TERMINAL_REQUIRED')
    warnings.simplefilter('error', getpass.GetPassWarning)
    print('Only use a temporary staging-only Edge function secrets Read and write token.')
    pat = getpass.getpass('Scoped Supabase setup token (hidden): ').strip()
    require(len(pat) >= 20 and not re.search(r'\s', pat), 'SCOPED_TOKEN_REQUIRED')
    try:
        provision(pid, owner, auth, ref, pat)
    finally:
        print('Revoke the temporary Supabase token. Never share credentials or keys.')


if __name__ == '__main__':
    try:
        main()
    except Stop as exc:
        sys.exit('STOP ' + str(exc))
    except (Exception, KeyboardInterrupt):
        sys.exit('STOP setup incomplete. Check only staging metadata before any retry.')
