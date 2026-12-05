// Shared guardrails for the disposable, native Supabase release gate.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const migrations = [
  '20261130021937_owner_professional_restaurant.sql',
  '20261130021943_owner_professional_preferences.sql',
  '20261130021956_owner_professional_hotel_workflows.sql',
  '20261130022055_owner_professional_operations.sql',
  '20261130022549_owner_professional_support_threads.sql',
  '20261130023008_owner_professional_subscription_history.sql',
  '20261130023147_owner_professional_brand_assets.sql',
  '20261130024559_owner_professional_support_attachments.sql',
  '20261130024641_owner_professional_weekday_hours.sql',
  '20261130030647_owner_professional_legacy_cash_reopen.sql',
  '20261130031435_owner_professional_delivery_zone_commands.sql',
  '20261130031921_owner_professional_restaurant_revision.sql',
];

export function validateLocalConfig(config, env = process.env) {
  assert.equal(env.GITHUB_ACTIONS, 'true', 'This gate runs only on a disposable GitHub Actions runner');
  assert.equal(env.BITE_OWNER_PRO_DISPOSABLE, '1', 'Explicit disposable-stack marker is required');
  assert.equal(config.API_URL, 'http://127.0.0.1:54321', 'Only the local Supabase API is allowed');
  const db = new URL(config.DB_URL);
  assert.equal(db.protocol, 'postgresql:');
  assert.equal(db.hostname, '127.0.0.1');
  assert.equal(db.port, '54322');
  assert.equal(db.pathname, '/postgres');
  assert.equal(db.username, 'postgres');
  assert.ok(db.password);
  assert.equal(db.search, '');
  assert.equal(db.hash, '');
  assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, 'Local CLI-generated API keys are required');
  assert.notEqual(config.ANON_KEY, config.SERVICE_ROLE_KEY);
  return config;
}

export async function loadLocalConfig(path) {
  assert.ok(path, 'Supply a local CLI status file');
  return validateLocalConfig(JSON.parse(await readFile(path, 'utf8')));
}

export async function connect(config) {
  const { Client } = createRequire(new URL('./fixtures/owner-pro-supabase/package.json', import.meta.url))('pg');
  const db = new Client({ connectionString: config.DB_URL, application_name: 'bite-owner-pro-disposable-qa' });
  await db.connect();
  const result = await db.query("select current_database() db, current_user actor, inet_server_port() port, (select count(*) from pg_extension where extname='pgcrypto') crypto");
  assert.equal(result.rows[0].db, 'postgres');
  assert.equal(result.rows[0].actor, 'postgres');
  assert.equal(Number(result.rows[0].crypto), 1);
  await db.query("set bite.disposable_test='on'");
  return db;
}

export function normalizeManagedDefaultPrivileges(groups) {
  assert.ok(Array.isArray(groups), 'Managed default ACL groups must be captured');
  const rows = groups.flatMap(group => {
    assert.equal(group.owner, 'supabase_admin', 'Only the known native managed owner is compared');
    assert.ok(['r', 'S', 'f', 'T', 'n'].includes(group.kind));
    assert.ok(group.schema === null || ['public', 'private', 'bite_private'].includes(group.schema));
    assert.ok(Array.isArray(group.grants));
    return group.grants.map(grant => {
      assert.equal(typeof grant.grantee, 'string');
      assert.equal(typeof grant.privilege, 'string');
      assert.equal(typeof grant.grantable, 'boolean');
      return { owner: group.owner, schema: group.schema, kind: group.kind, grantee: grant.grantee, privilege: grant.privilege, grantable: grant.grantable };
    });
  });
  return rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), 'en'));
}

export async function verifyManagedDefaultPrivileges(db, expectedGroups) {
  // Inspect only the source-captured application schema scopes. Native system
  // defaults remain managed by Supabase and are never replayed by this fixture.
  const actual = await db.query(`select pg_get_userbyid(d.defaclrole) as owner,n.nspname as schema,d.defaclobjtype as kind,
    coalesce((select jsonb_agg(jsonb_build_object('grantee',case when g.grantee=0 then 'PUBLIC' else pg_get_userbyid(g.grantee) end,
      'privilege',g.privilege_type,'grantable',g.is_grantable)) from aclexplode(d.defaclacl) g),'[]'::jsonb) as grants
    from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace
    where pg_get_userbyid(d.defaclrole)='supabase_admin'
      and (n.nspname in ('public','private','bite_private') or d.defaclnamespace=0)`);
  const normalized = normalizeManagedDefaultPrivileges(actual.rows);
  assert.deepEqual(normalized, normalizeManagedDefaultPrivileges(expectedGroups), 'Native managed default ACLs differ from the captured source; leave managed roles unchanged');
  return normalized;
}

export async function api(config, actor, route, { method = 'GET', body, headers = {} } = {}) {
  assert.ok(route.startsWith('/') && !route.startsWith('//'));
  const url = new URL(route, config.API_URL);
  assert.equal(url.origin, config.API_URL);
  const token = actor?.token || config.ANON_KEY;
  const binary = body instanceof Uint8Array;
  const response = await fetch(url, {
    method, redirect: 'error', signal: AbortSignal.timeout(30_000),
    headers: { apikey: config.ANON_KEY, authorization: `Bearer ${token}`, ...(body !== undefined && !binary ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  let data;
  try { data = JSON.parse(bytes.toString('utf8')); } catch { data = null; }
  return { status: response.status, ok: response.ok, headers: response.headers, bytes, data };
}

export function expectOK(result, label) {
  assert.ok(result.ok, `${label}: HTTP ${result.status} / ${result.data?.code || result.data?.error || ''} / ${result.data?.message || ''}`);
  return result.data;
}

export async function rpc(config, actor, name, body) {
  assert.match(name, /^[a-z_][a-z0-9_]+$/);
  return expectOK(await api(config, actor, `/rest/v1/rpc/${name}`, { method: 'POST', body }), name);
}

export async function deniedRpc(config, actor, name, body, codes = ['42501']) {
  const response = await api(config, actor, `/rest/v1/rpc/${name}`, { method: 'POST', body });
  assert.equal(response.ok, false, `${name} must reject this actor or request`);
  assert.ok(codes.includes(response.data?.code), `${name} returned unexpected error ${response.data?.code}`);
  return response;
}

export async function evidence(name, value) {
  await mkdir(`${root}artifacts/owner-professional-supabase`, { recursive: true });
  await writeFile(`${root}artifacts/owner-professional-supabase/${name}.json`, JSON.stringify(value, null, 2) + '\n');
}
