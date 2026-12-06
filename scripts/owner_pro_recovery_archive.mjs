// Synthetic native QA only. Never use this temporary key for operator backups.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export function recoverSyntheticArchive(dir, entries) {
  assert.ok(Array.isArray(entries) && entries.length >= 2);
  const keys = new Set();
  const manifest = entries.map(({bucket, path, bytes}) => {
    assert.ok(typeof bucket === 'string' && bucket && typeof path === 'string' && path && Buffer.isBuffer(bytes) && bytes.length);
    const key = JSON.stringify([bucket, path]);
    assert.ok(!keys.has(key), 'Duplicate object identity'); keys.add(key);
    return {bucket, path, size: bytes.length, sha256: digest(bytes), base64: bytes.toString('base64')};
  });
  const payload = Buffer.from(JSON.stringify(manifest));
  const home = join(dir, 'gnupg'); mkdirSync(home, {mode: 0o700});
  const gpg = (args, input) => execFileSync('gpg', ['--homedir', home, '--batch', '--no-tty', ...args], {input, stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000});
  try {
    gpg(['--pinentry-mode','loopback','--passphrase','','--quick-generate-key','BITE Synthetic Storage QA','rsa2048','encr','0']);
    const fingerprint = gpg(['--with-colons','--fingerprint','--list-keys']).toString().split('\n').find(line=>line.startsWith('fpr:')).split(':')[9];
    assert.match(fingerprint, /^[A-F0-9]{40}$/);
    const archive = join(dir,'objects.gpg'), copy = join(dir,'copy.gpg'), truncated = join(dir,'truncated.gpg');
    gpg(['--trust-model','always','--recipient',fingerprint,'--output',archive,'--encrypt'], payload);
    chmodSync(archive, 0o600); copyFileSync(archive,copy); chmodSync(copy,0o600);
    const original = readFileSync(archive), copied = readFileSync(copy);
    assert.equal(digest(original),digest(copied)); assert.notDeepEqual(original,payload);
    assert.ok(copied.length > 64);
    writeFileSync(truncated,copied.subarray(0,-64),{mode:0o600,flag:'wx'});
    assert.throws(()=>gpg(['--decrypt',truncated]), 'Truncated archive must fail');
    const recovered = gpg(['--decrypt',copy]); assert.deepEqual(recovered,payload);
    return JSON.parse(recovered.toString()).map(({bucket,path,size,sha256,base64})=>{
      const bytes=Buffer.from(base64,'base64'); assert.equal(bytes.length,size); assert.equal(digest(bytes),sha256);
      return {bucket,path,bytes};
    });
  } finally {
    execFileSync('gpgconf',['--homedir',home,'--kill','gpg-agent'],{stdio:'ignore',timeout:5000});
  }
}
