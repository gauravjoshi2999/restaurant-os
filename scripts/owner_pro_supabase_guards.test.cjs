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
