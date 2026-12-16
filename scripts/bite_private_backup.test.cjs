'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');

// Real bash, GnuPG, hard links and SHA-256; fake database commands only.
// Never inherit credentials, connect to a database, or use the operator keyring.
const helper = path.join(__dirname, 'bite-private-backup.sh');
const stamp = '20261205T120000Z';
const name = 'BITE-db-' + stamp + '.dump.gpg';
const fixture = 'synthetic archive, no database records\n';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bite-backup-qa-'));
const home = path.join(root, 'home');
const keyring = path.join(home, 'gnupg');
const bin = path.join(root, 'bin');
for (const dir of [home, keyring, bin]) fs.mkdirSync(dir, { mode: 0o700 });
const env = { PATH: bin + ':' + process.env.PATH, HOME: home, GNUPGHOME: keyring,
  LC_ALL: 'C', PGHOST: 'unused.invalid', PGUSER: 'synthetic', PGDATABASE: 'synthetic', PGSSLMODE: 'verify-full' };
function stub(name, lines) {
  fs.writeFileSync(path.join(bin, name), '#!/usr/bin/env bash\nset -eu\n' + lines.join('\n') + '\n', { mode: 0o700 });
}
stub('date', ['printf "%s\\n" 20261205T120000Z']);
stub('pg_dump', ['printf "%s\\n" "synthetic archive, no database records"', '[[ $MODE != dump-fail ]]']);
stub('pg_restore', ['data=$(cat)', '[[ $MODE != decode-fail && $data == "synthetic archive, no database records" ]]']);
stub('sha256sum', ['case "$MODE" in checksum-fail) exit 9;; checksum-invalid) printf "invalid digest\\n"; exit 0;; esac', 'exec /usr/bin/sha256sum "$@"']);
stub('ln', ['dest=${!#}', 'case "$dest" in', '  *.sha256) [[ $MODE != checksum-collision ]] || printf unrelated > "$dest";;', '  *.dump.gpg) [[ $MODE != archive-link-fail ]] || exit 8; [[ $MODE != archive-collision ]] || printf unrelated > "$dest";;', 'esac', 'exec /usr/bin/ln "$@"']);
let fingerprint;
test.before(() => {
  execFileSync('gpg', ['--batch', '--pinentry-mode', 'loopback', '--passphrase', '', '--quick-generate-key', 'BITE Synthetic QA', 'rsa2048', 'encr', '0'], { env, stdio: 'pipe', timeout: 30000 });
  const listing = execFileSync('gpg', ['--batch', '--with-colons', '--fingerprint', '--list-keys'], { env, encoding: 'utf8' });
  fingerprint = listing.split('\n').find(line => line.startsWith('fpr:')).split(':')[9];
});
test.after(() => {
  spawnSync('gpgconf', ['--kill', 'gpg-agent'], { env, timeout: 5000 });
  fs.rmSync(root, { recursive: true, force: true });
});
function capture(mode, prepare = () => {}, overrides = {}) {
  const out = fs.mkdtempSync(path.join(root, 'out-'));
  prepare(out);
  const result = spawnSync('bash', [helper, out, fingerprint], { env: { ...env, MODE: mode, ...overrides }, encoding: 'utf8', timeout: 20000 });
  assert.ifError(result.error);
  return { out, result, files: fs.readdirSync(out).sort() };
}
function failed(c, files = []) {
  assert.notEqual(c.result.status, 0, c.result.stdout);
  assert.doesNotMatch(c.result.stdout, /Verified encrypted archive:/);
  assert.deepEqual(c.files, files.sort());
}
test('P140 backup publication produces a matching ciphertext checksum and decrypts synthetic bytes', () => {
  const c = capture('ok');
  assert.equal(c.result.status, 0, c.result.stderr);
  assert.deepEqual(c.files, [name, name + '.sha256']);
  const archive = path.join(c.out, name);
  const encrypted = fs.readFileSync(archive);
  assert.notEqual(encrypted.toString('utf8'), fixture);
  assert.equal(fs.readFileSync(archive + '.sha256', 'utf8'), createHash('sha256').update(encrypted).digest('hex') + '  ' + name + '\n');
  assert.equal(execFileSync('gpg', ['--batch', '--decrypt', archive], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), fixture);
  for (const file of c.files) assert.equal(fs.statSync(path.join(c.out, file)).mode & 0o077, 0);
});
for (const mode of ['dump-fail', 'decode-fail', 'checksum-fail', 'checksum-invalid', 'archive-link-fail']) {
  test('P140 ' + mode + ' leaves no completed or partial backup', () => failed(capture(mode)));
}
test('P140 concurrent checksum collision preserves existing checksum, publishes no archive', () => {
  const c = capture('checksum-collision');
  failed(c, [name + '.sha256']);
  assert.equal(fs.readFileSync(path.join(c.out, name + '.sha256'), 'utf8'), 'unrelated');
});
test('P140 concurrent archive collision preserves existing archive, removes only staged checksum', () => {
  const c = capture('archive-collision');
  failed(c, [name]);
  assert.equal(fs.readFileSync(path.join(c.out, name), 'utf8'), 'unrelated');
});
test('P140 an existing capture cannot be overwritten', () => {
  const c = capture('ok', out => fs.writeFileSync(path.join(out, name), 'existing'));
  failed(c, [name]);
  assert.equal(fs.readFileSync(path.join(c.out, name), 'utf8'), 'existing');
});
test('P140 rejects connection without verified TLS and password environment', () => {
  failed(capture('ok', undefined, { PGSSLMODE: 'require' }));
  failed(capture('ok', undefined, { PGPASSWORD: 'synthetic-not-a-secret' }));
});

for (const mode of [0o755, 0o770]) {
  test('P140 rejects shared output directory mode ' + mode.toString(8) + ' without chmod or publication', () => {
    const c = capture('ok', out => fs.chmodSync(out, mode));
    failed(c);
    assert.match(c.result.stderr, /private.*permissions/i);
    assert.equal(fs.statSync(c.out).mode & 0o777, mode);
  });
}
