"""Update the onboarding notice on the verified #512 Cloudflare archive only."""
from pathlib import Path
import base64, hashlib, json, re, sys
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1] / 'website' / 'owner-entry'
BASE = 'cd4ffcbb36e6a689233e02d955991d3afe9a7651dd3d0e9ff4345a21da978bad'
CHANGES = {
    "index.html": [
        "Restaurant access requires approval. Paid sign-ups on hold.",
        "Eligible hotel trials include internal POS for a linked restaurant. Paid sign-ups on hold."
    ],
    "restaurant-pos/index.html": [
        "New restaurant access requires approval. Practise billing without creating an account or payment.",
        "Internal POS requires a linked outlet, billing permission and a remaining trial or plan allowance. Restaurant-only accounts need an active plan. Public listings require separate approval. Practise billing without an account or payment."
    ],
    "pricing/index.html": [
        "Restaurant access requires review",
        "Restaurant-only POS needs an active plan"
    ]
}


def replace_once(data, old, new):
    if data.count(old) != 1:
        raise ValueError('Onboarding source or integrity mismatch')
    return data.replace(old, new)


def sri(data):
    return b'sha384-' + base64.b64encode(hashlib.sha384(data).digest())


def build(source, revision, target):
    if not re.fullmatch('[0-9a-f]{40}', revision) or hashlib.sha256(Path(source).read_bytes()).hexdigest() != BASE:
        raise ValueError('Expected a full revision and verified #512 package')
    if Path(source).resolve() == Path(target).resolve():
        raise ValueError('Preserve rollback archive')
    with ZipFile(source) as z:
        data = {p: z.read(p) for p in z.namelist()}
    for page, (old, new) in CHANGES.items():
        data[page] = replace_once(data[page], old.encode(), new.encode())
    old = data['owner-entry/start.js']
    # Use only the existing public browser configuration, never a secret.
    config = re.findall(rb"createClient\('(https://[a-z0-9]+\.supabase\.co)','(sb_publishable_[A-Za-z0-9_-]+)'", old)
    if len(config) != 1:
        raise ValueError('Unexpected public client configuration')
    script = replace_once((ROOT / 'start.js').read_bytes(), b'%%URL%%', config[0][0])
    script = replace_once(script, b'%%KEY%%', config[0][1])
    if b'%%' in script:
        raise ValueError('Unresolved onboarding configuration')
    data['owner-entry/start.js'] = script
    data['start.html'] = replace_once(data['start.html'], sri(old), sri(script))
    version = json.loads(data['owner-entry/version.json'])
    version['onboarding'] = revision
    data['owner-entry/version.json'] = json.dumps(version, sort_keys=True).encode()
    with ZipFile(target, 'w', ZIP_DEFLATED) as z:
        for name, body in data.items():
            z.writestr(name, body)
    with ZipFile(source) as a, ZipFile(target) as b:
        changed = {p for p in a.namelist() if a.read(p) != b.read(p)}
        expected = set(CHANGES) | {'owner-entry/version.json', 'owner-entry/start.js', 'start.html'}
        if a.namelist() != b.namelist() or changed != expected or b.testzip() is not None:
            raise ValueError('Unexpected archive drift')
    print(revision, sorted(changed), hashlib.sha256(Path(target).read_bytes()).hexdigest())


if __name__ == '__main__':
    build(*sys.argv[1:])
