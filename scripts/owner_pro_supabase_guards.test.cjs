'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.join(__dirname, '..');
const local = { API_URL: 'http://127.0.0.1:54321', DB_URL: 'postgresql://postgres:disposable@127.0.0.1:54322/postgres', ANON_KEY: 'synthetic-anon', SERVICE_ROLE_KEY: 'synthetic-service' };
const env = { GITHUB_ACTIONS: 'true', BITE_OWNER_PRO_DISPOSABLE: '1' };

test('Only explicit disposable loopback configuration is accepted', async () => {
  const { validateLocalConfig } = await import('./owner_pro_supabase_lib.mjs');
  assert.deepEqual(validateLocalConfig(local, env), local);
  for (const patch of [
    { API_URL: 'https://production.supabase.co' }, { API_URL: 'http://localhost:54321' },
    { DB_URL: 'postgresql://postgres:disposable@production.example:54322/postgres' },
    { DB_URL: 'postgresql://postgres:disposable@127.0.0.1:5432/postgres' },
    { DB_URL: 'postgresql://postgres:disposable@127.0.0.1:54322/customer_data' },
    { DB_URL: 'postgresql://postgres:disposable@127.0.0.1:54322/postgres?host=production.example' },
    { SERVICE_ROLE_KEY: local.ANON_KEY },
  ]) assert.throws(() => validateLocalConfig({ ...local, ...patch }, env));
  assert.throws(() => validateLocalConfig(local, { ...env, GITHUB_ACTIONS: 'false' }));
  assert.throws(() => validateLocalConfig(local, { GITHUB_ACTIONS: 'true' }));
});

test('Review manifest pins exactly the full ordered migration set', async () => {
  const { migrations } = await import('./owner_pro_supabase_lib.mjs');
  const review = JSON.parse(fs.readFileSync(path.join(root, 'docs/owner-professional/migration-reference-review.json')));
  assert.equal(migrations.length, 12);
  assert.deepEqual(review.migrations.map(row => row.migration), migrations);
  for (const migration of review.migrations) {
    const sql = fs.readFileSync(path.join(root, 'supabase/migrations', migration.migration));
    assert.equal(createHash('sha256').update(sql).digest('hex'), migration.sha256);
  }
});

test('Bite QA includes native Supabase as a required job with no conditional bypass', () => {
  const qa = fs.readFileSync(path.join(root, '.github/workflows/qa.yml'), 'utf8');
  const gate = qa.match(/  owner-professional-native-supabase-qa:\n([\s\S]*?)(?=\n  \S)/)?.[1];
  assert.ok(gate);
  assert.match(gate, /uses: \.\/\.github\/workflows\/owner-professional-supabase-qa\.yml/);
  assert.doesNotMatch(gate, /continue-on-error|if:/);
});

test('Native baseline retains real application trigger dependencies and private ACLs', () => {
  const sql = fs.readFileSync(path.join(root, 'scripts/fixtures/owner_pro_supabase_baseline.sql'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'scripts/fixtures/owner_pro_supabase_baseline.manifest.json')));
  assert.equal(createHash('sha256').update(sql).digest('hex'), manifest.sha256);
  assert.match(sql, /CREATE SCHEMA IF NOT EXISTS "bite_private";/);
  const normalize = value => value.replaceAll('"', '').includes('.') ? value.replaceAll('"', '') : `public.${value.replaceAll('"', '')}`;
  const declared = new Set([...sql.matchAll(/CREATE OR REPLACE FUNCTION\s+((?:"[^"]+"|[a-z_][a-z0-9_]*)(?:\.(?:"[^"]+"|[a-z_][a-z0-9_]*))?)\s*\(/gi)].map(match => normalize(match[1])));
  const targets = [...sql.matchAll(/^CREATE TRIGGER[^\n]+EXECUTE FUNCTION\s+((?:"[^"]+"|[a-z_][a-z0-9_]*)(?:\.(?:"[^"]+"|[a-z_][a-z0-9_]*))?)\s*\(/gmi)].map(match => normalize(match[1]));
  assert.equal(targets.length, manifest.counts.triggers);
  for (const target of targets) assert.ok(declared.has(target), `Missing actual trigger body: ${target}`);
  const providerHelpers = manifest.application_function_hashes.filter(row => row.identity.startsWith('bite_private.'));
  assert.equal(providerHelpers.length, 8);
  for (const helper of providerHelpers) {
    const name = helper.identity.match(/^bite_private\.([a-z_]+)\(/)[1];
    assert.match(sql, new RegExp(`REVOKE ALL PRIVILEGES ON FUNCTION "bite_private"\\."${name}"\\([^;]+FROM PUBLIC, "anon", "authenticated", "service_role", "postgres", "pg_database_owner";`));
  }
  assert.match(sql, /GRANT USAGE ON SCHEMA "bite_private" TO "postgres";/);
  assert.doesNotMatch(sql, /GRANT EXECUTE ON FUNCTION "bite_private"\.[^;]+ TO (?:PUBLIC|"anon"|"authenticated"|"service_role")/);
});

test('Managed default ACL comparison rejects a mismatch and never mutates native permissions', async () => {
  const { verifyManagedDefaultPrivileges, normalizeManagedDefaultPrivileges } = await import('./owner_pro_supabase_lib.mjs');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'scripts/fixtures/owner_pro_supabase_baseline.manifest.json')));
  const expected = manifest.managed_default_privileges;
  assert.equal(manifest.application_object_owner, 'postgres');
  assert.equal(expected.length, 3);
  const native = structuredClone(expected).reverse();
  for (const group of native) group.grants.reverse();
  const original = JSON.stringify(native);
  const statements = [];
  const readOnlyDb = { query: async sql => { statements.push(sql); assert.match(sql, /^select /i); return { rows: native }; } };
  const before = await verifyManagedDefaultPrivileges(readOnlyDb, expected);
  const after = await verifyManagedDefaultPrivileges(readOnlyDb, expected);
  assert.deepEqual(after, before);
  assert.equal(JSON.stringify(native), original);
  assert.equal(statements.length, 2);
  const changed = structuredClone(native);
  changed[0].grants[0].grantable = !changed[0].grants[0].grantable;
  await assert.rejects(verifyManagedDefaultPrivileges({ query: async () => ({ rows: changed }) }, expected), /Native managed default ACLs differ/);
  await assert.rejects(verifyManagedDefaultPrivileges({ query: async () => ({ rows: native.slice(1) }) }, expected), /Native managed default ACLs differ/);
  assert.throws(() => normalizeManagedDefaultPrivileges([{ ...expected[0], owner: 'unexpected_admin' }]), /known native managed owner/);
  const sql = fs.readFileSync(path.join(root, 'scripts/fixtures/owner_pro_supabase_baseline.sql'), 'utf8');
  assert.match(sql, /bite\.managed_defaults_verified/);
  assert.match(sql, /ALTER DEFAULT PRIVILEGES FOR ROLE "postgres"/);
  assert.doesNotMatch(sql, /ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin"/);
});

test('Native correction candidates are explicitly pinned and not production migrations', () => {
 const {orderedCandidates}=JSON.parse(fs.readFileSync(path.join(root,'docs/owner-professional/native-correction-candidates.json')));
 assert.deepEqual(orderedCandidates.map(x=>x.file),['owner_expense_delete_candidate.sql','owner_historical_reference_correction_candidate.sql','owner_manual_cashbook_correction_candidate.sql','owner_expense_payment_correction_candidate.sql','owner_prearrival_atomic_review_candidate.sql']);
 for(const {file,gitBlob} of orderedCandidates){
  const bytes=fs.readFileSync(path.join(root,'supabase',file));
  assert.equal(createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex'),gitBlob);
  assert.equal(fs.existsSync(path.join(root,'supabase/migrations',file)),false);
 }
 const bootstrap=fs.readFileSync(path.join(root,'scripts/owner_pro_supabase_bootstrap.mjs'),'utf8');
 assert.match(bootstrap,/BITE_OWNER_PRO_EGRESS_BLOCKED/);
 assert.match(bootstrap,/Applied correction candidate ONLY to disposable native stack/);
});
