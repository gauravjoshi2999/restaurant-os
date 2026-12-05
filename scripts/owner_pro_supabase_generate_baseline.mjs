#!/usr/bin/env node
/** Rebuild the source-only fixture from a read-only catalog snapshot.
 * Usage: node scripts/owner_pro_supabase_generate_baseline.mjs /absolute/catalog.json
 * The snapshot is deliberately not a data backup. No row payload is accepted.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = process.argv[2];
if (!input) throw new Error('An explicit source catalog JSON path is required.');
const c = JSON.parse(fs.readFileSync(input, 'utf8'));
const qi = x => '"' + String(x).replaceAll('"', '""') + '"';
const qs = x => "'" + String(x).replaceAll("'", "''") + "'";
const qn = o => `${qi(o.schema)}.${qi(o.name)}`;
const qt = o => `${qi(o.schema)}.${qi(o.table)}`;
const role = x => x === 'PUBLIC' ? 'PUBLIC' : qi(x);
const hash = (s, alg='sha256') => crypto.createHash(alg).update(s).digest('hex');
const requireThat = (ok, message) => { if (!ok) throw new Error(message); };
requireThat(c.format === 1 && c.database === 'postgres', 'Unexpected source catalog format/database');
requireThat(c.tables?.length > 100 && c.functions?.length > 250, 'Incomplete source catalog');
requireThat(c.types.length === 0 && c.event_triggers.length === 0, 'Review new application types/event triggers before regenerating');
requireThat(c.tables.every(t => t.kind === 'r' && !t.partition && t.persistence === 'p' && !t.options), 'Unsupported partition/unlogged/options change');
requireThat(c.indexes.every(i => i.valid && i.ready), 'Invalid or unfinished source index requires review');
requireThat(c.sequences.every(s => ['start','increment','min','max','cache'].every(k => typeof s[k] === 'string' && /^-?\d+$/.test(s[k]))), 'Sequence bounds must be lossless decimal strings');
const forbiddenKeys = new Set(['rows','data','users','objects','secrets','jobs']);
requireThat(!Object.keys(c).some(k => forbiddenKeys.has(k)), 'Data-bearing snapshots are not accepted');
requireThat(c.buckets.every(b => ['bite-guest-documents','bite-menu','bite-private'].includes(b.id)), 'Review unexpected bucket');
requireThat(['public','private','bite_private'].every(name => c.schemas.some(s => s.name === name)), 'Incomplete application schema capture');
requireThat([...c.tables, ...c.functions, ...c.sequences, ...c.views].every(object => object.owner === 'postgres'), 'Review application objects owned by a role other than postgres');
requireThat(c.default_grants.every(group => ['postgres','supabase_admin'].includes(group.owner)), 'Review unknown default privilege owner');
const managedDefaultPrivileges = c.default_grants.filter(group => group.owner === 'supabase_admin');
// Trigger bodies outside public/private are real dependencies, including the
// provider queue helpers. Retain their actual source and ACLs; never stub them.
const extensionSchemas = new Set(c.extensions.map(e => e.schema));
for (const trigger of c.triggers) {
  const target = trigger.definition.match(/EXECUTE (?:FUNCTION|PROCEDURE)\s+((?:"[^"]+"|[a-z_][a-z0-9_]*)(?:\.(?:"[^"]+"|[a-z_][a-z0-9_]*))?)\s*\(/i)?.[1];
  requireThat(target, `Unrecognized trigger target: ${trigger.name}`);
  const parts = target.replaceAll('"', '').split('.');
  const [schema, name] = parts.length === 1 ? ['public', parts[0]] : parts;
  requireThat(c.functions.some(f => f.schema === schema && f.name === name && f.arguments === '') || extensionSchemas.has(schema), `Missing captured trigger function: ${schema}.${name}()`);
}
const sourceSchemaCapturedAt = c.source_schema_captured_at || Object.fromEntries(c.schemas.map(s => [s.name, c.captured_at]));

const lines = [
  '-- BITE Owner Professional: complete source-only pre-rollout fixture.',
  `-- Source snapshot: ${c.captured_at}; PostgreSQL ${c.server_version}.`,
  ...Object.entries(sourceSchemaCapturedAt).filter(([,captured]) => captured !== c.captured_at).map(([schema,captured]) => `-- Supplemental source-only schema capture: ${schema} at ${captured}.`),
  '-- APPLY ONLY to an empty disposable native Supabase test stack.',
  '-- Contains no business/Auth rows, Storage object bytes, Vault values or cron jobs.',
  '-- This file is not a production backup or a production migration.',
  'BEGIN;',
  `DO $fixture_guard$ BEGIN
  IF current_setting('bite.disposable_test', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'BITE source fixture requires explicit disposable-test session marker';
  END IF;
  IF current_setting('bite.managed_defaults_verified', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Compare native managed default ACLs before installing the application fixture';
  END IF;
  IF current_database() <> 'postgres' OR current_setting('server_version_num')::int / 10000 <> 17 THEN
    RAISE EXCEPTION 'BITE source fixture requires the native Supabase PostgreSQL 17 test database';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname IN ('public','private','bite_private') AND t.relkind IN ('r','p') AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=t.oid AND d.deptype='e')) THEN
    RAISE EXCEPTION 'BITE source fixture refuses a nonempty application schema';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('auth.jwt()') IS NULL OR to_regprocedure('storage.foldername(text)') IS NULL THEN
    RAISE EXCEPTION 'Native Supabase Auth and Storage must exist; mocks are not accepted';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users) OR EXISTS (SELECT 1 FROM storage.objects) THEN
    RAISE EXCEPTION 'BITE source fixture refuses populated native Auth or Storage';
  END IF;
END $fixture_guard$;`,
  'SET LOCAL check_function_bodies = off;',
  'SET LOCAL search_path = public, extensions, pg_catalog;',
  ...c.schemas.filter(s => s.name !== 'public').map(s => `CREATE SCHEMA IF NOT EXISTS ${qi(s.name)};`),
  'CREATE SCHEMA IF NOT EXISTS extensions;',
  'CREATE SCHEMA IF NOT EXISTS vault;',
];
// Extension binaries are supplied by the native Supabase image. No jobs/secrets copied.
for (const e of c.extensions) {
  if (e.name === 'plpgsql') continue;
  lines.push(`CREATE EXTENSION IF NOT EXISTS ${qi(e.name)} WITH SCHEMA ${qi(e.schema)};`);
}
lines.push(`DO $empty_provider_state$ BEGIN
  IF EXISTS (SELECT 1 FROM vault.secrets) OR EXISTS (SELECT 1 FROM cron.job) THEN
    RAISE EXCEPTION 'Disposable source fixture requires empty Vault and cron configuration';
  END IF;
END $empty_provider_state$;`);

// Empty relation row types precede functions. Defaults follow functions.
for (const t of c.tables) {
  const columns = t.columns.map(a => {
    let s = `  ${qi(a.name)} ${a.type}`;
    if (a.collation) s += ` COLLATE ${a.collation}`;
    if (a.identity) {
      const seq = c.sequences.find(x => x.owned_by_schema === t.schema && x.owned_by_table === t.name && x.owned_by_column === a.name);
      requireThat(seq, `Missing identity sequence: ${t.name}.${a.name}`);
      s += ` GENERATED ${a.identity === 'a' ? 'ALWAYS' : 'BY DEFAULT'} AS IDENTITY (SEQUENCE NAME ${qn(seq)} START WITH ${seq.start} INCREMENT BY ${seq.increment} MINVALUE ${seq.min} MAXVALUE ${seq.max} CACHE ${seq.cache}${seq.cycle ? ' CYCLE' : ' NO CYCLE'})`;
    } else if (a.generated) {
      requireThat(a.generated === 's', 'Only stored generated columns are supported');
      s += ` GENERATED ALWAYS AS (${a.expression}) STORED`;
    }
    if (a.not_null) s += ' NOT NULL';
    return s;
  });
  lines.push(`CREATE TABLE ${qn(t)} (\n${columns.join(',\n')}\n);`);
  lines.push(`ALTER TABLE ${qn(t)} OWNER TO ${qi(t.owner)};`);
}
for (const s of c.sequences.filter(x => x.dependency !== 'i')) {
  lines.push(`CREATE SEQUENCE ${qn(s)} AS ${s.type} START WITH ${s.start} INCREMENT BY ${s.increment} MINVALUE ${s.min} MAXVALUE ${s.max} CACHE ${s.cache}${s.cycle ? ' CYCLE' : ' NO CYCLE'};`);
  if (s.owned_by_table) lines.push(`ALTER SEQUENCE ${qn(s)} OWNED BY ${qi(s.owned_by_schema)}.${qi(s.owned_by_table)}.${qi(s.owned_by_column)};`);
}
for (const f of c.functions) {
  lines.push(f.definition.trimEnd().replace(/;?$/, ';'));
  lines.push(`ALTER ${f.kind === 'p' ? 'PROCEDURE' : 'FUNCTION'} ${qn(f)}(${f.arguments}) OWNER TO ${qi(f.owner)};`);
}
for (const t of c.tables) for (const a of t.columns) {
  if (a.expression !== null && !a.generated && !a.identity) lines.push(`ALTER TABLE ${qn(t)} ALTER COLUMN ${qi(a.name)} SET DEFAULT ${a.expression};`);
}
for (const k of c.constraints.filter(k => k.kind !== 'f')) lines.push(`ALTER TABLE ${qt(k)} ADD CONSTRAINT ${qi(k.name)} ${k.definition};`);
// A foreign key may reference a standalone UNIQUE index. It is NOT constraint-owned.
for (const i of c.indexes.filter(i => !i.constraint_owned)) lines.push(i.definition + ';');
for (const k of c.constraints.filter(k => k.kind === 'f')) lines.push(`ALTER TABLE ${qt(k)} ADD CONSTRAINT ${qi(k.name)} ${k.definition};`);

const pending = new Map(c.views.map(v => [`${v.schema}.${v.name}`, v]));
while (pending.size) {
  const next = [...pending.entries()].find(([,v]) => !v.dependencies.some(d => pending.has(d)));
  requireThat(next, 'Cyclic/unresolved view dependencies');
  const [id,v] = next;
  lines.push(`CREATE VIEW ${qn(v)}${v.options?.length ? ` WITH (${v.options.join(', ')})` : ''} AS\n${v.definition.trimEnd().replace(/;?$/, ';')}`);
  lines.push(`ALTER VIEW ${qn(v)} OWNER TO ${qi(v.owner)};`);
  pending.delete(id);
}
for (const t of c.triggers) {
  lines.push(t.definition + ';');
  if (t.enabled !== 'O') lines.push(`ALTER TABLE ${qt(t)} ${t.enabled === 'D' ? 'DISABLE' : t.enabled === 'A' ? 'ENABLE ALWAYS' : 'ENABLE REPLICA'} TRIGGER ${qi(t.name)};`);
}
for (const p of c.policies) {
  const commands = {'*':'ALL', r:'SELECT', a:'INSERT', w:'UPDATE', d:'DELETE'};
  requireThat(commands[p.command], `Unknown policy command ${p.command}`);
  lines.push(`CREATE POLICY ${qi(p.name)} ON ${qt(p)} AS ${p.permissive ? 'PERMISSIVE' : 'RESTRICTIVE'} FOR ${commands[p.command]} TO ${p.roles.map(role).join(', ')}${p.using ? ` USING (${p.using})` : ''}${p.check ? ` WITH CHECK (${p.check})` : ''};`);
}
for (const t of c.tables) {
  lines.push(`ALTER TABLE ${qn(t)} ${t.rls ? 'ENABLE' : 'DISABLE'} ROW LEVEL SECURITY;`);
  lines.push(`ALTER TABLE ${qn(t)} ${t.force_rls ? 'FORCE' : 'NO FORCE'} ROW LEVEL SECURITY;`);
}
for (const s of c.schemas) lines.push(`ALTER SCHEMA ${qi(s.name)} OWNER TO ${qi(s.owner)};`);
const grantees = ['PUBLIC','anon','authenticated','service_role','postgres','pg_database_owner'];
for (const o of c.object_grants) {
  const type = o.kind.toUpperCase();
  const target = o.kind === 'schema' ? qi(o.name) : qn(o) + (o.arguments !== undefined ? `(${o.arguments})` : '');
  lines.push(`REVOKE ALL PRIVILEGES ON ${type} ${target} FROM ${grantees.map(role).join(', ')};`);
  for (const g of o.grants) lines.push(`GRANT ${g.privilege} ON ${type} ${target} TO ${role(g.grantee)}${g.grantable ? ' WITH GRANT OPTION' : ''};`);
}
for (const g of c.column_grants) lines.push(`GRANT ${g.privilege} (${qi(g.column)}) ON TABLE ${qt(g)} TO ${role(g.grantee)}${g.grantable ? ' WITH GRANT OPTION' : ''};`);
// Every captured application object and every reviewed migration is owned/run
// by postgres. Native supabase_admin defaults are compared, never rewritten.
for (const d of c.default_grants.filter(group => group.owner === 'postgres')) {
  const objects = {r:'TABLES',S:'SEQUENCES',f:'FUNCTIONS',T:'TYPES',n:'SCHEMAS'}[d.kind];
  requireThat(objects, `Unsupported default ACL kind ${d.kind}`);
  const prefix = `ALTER DEFAULT PRIVILEGES FOR ROLE ${qi(d.owner)}${d.schema ? ` IN SCHEMA ${qi(d.schema)}` : ''}`;
  lines.push(`${prefix} REVOKE ALL ON ${objects} FROM ${grantees.map(role).join(', ')};`);
  for (const g of d.grants || []) lines.push(`${prefix} GRANT ${g.privilege} ON ${objects} TO ${role(g.grantee)}${g.grantable ? ' WITH GRANT OPTION' : ''};`);
}
for (const b of c.buckets) {
  lines.push(`INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES (${qs(b.id)}, ${qs(b.name)}, ${b.public}, ${b.file_size_limit ?? 'NULL'}, ${b.allowed_mime_types ? `ARRAY[${b.allowed_mime_types.map(qs).join(',')}]::text[]` : 'NULL'});`);
}
lines.push('COMMIT;', '');
const sql = lines.join('\n');
const out = path.join(root, 'scripts/fixtures/owner_pro_supabase_baseline.sql');
fs.writeFileSync(out, sql);

const counts = Object.fromEntries(Object.entries(c).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length]));
counts.standalone_indexes = c.indexes.filter(i=>!i.constraint_owned).length;
const normalize = value => {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v])=>k === 'definition' ? ['definition_md5',hash(v,'md5')] : [k,normalize(v)]));
  return value;
};
const normalized = normalize(c);
delete normalized.captured_at;
delete normalized.source_schema_captured_at;
const manifest = {
  format:1, artifact:'source-only disposable native Supabase baseline',
  source_project:'wedbgpybbgsszcmffoha', captured_at:c.captured_at,
  source_schema_captured_at:sourceSchemaCapturedAt,
  application_object_owner:'postgres',
  managed_default_privileges:managedDefaultPrivileges,
  sha256:hash(sql), sql_bytes:Buffer.byteLength(sql), counts,
  migration_versions:c.migration_versions, extensions:c.extensions,
  native_helpers:c.native_helpers,
  exclusions:['business rows','Auth rows','Storage objects and bytes','Vault secret values','cron jobs','sequence current positions','provider credentials'],
  catalog_digest:hash(JSON.stringify(normalized)),
  application_function_hashes:c.functions.map(f=>({identity:f.identity,sha256:hash(f.definition),md5:hash(f.definition,'md5')}))
};
fs.writeFileSync(out.replace('.sql','.manifest.json'), JSON.stringify(manifest,null,2)+'\n');

// A read-only production check with names of changed catalog sections, no row data.
const sourceQuery = fs.readFileSync(path.join(root,'scripts/owner_pro_supabase_catalog_query.sql'),'utf8').trim().replace(/;$/, '');
const expected = JSON.stringify(normalized);
const definitionSections = ['functions','constraints','indexes','views','triggers'];
const replacement = definitionSections.map(k => `${qs(k)}, (SELECT jsonb_agg((e - 'definition') || jsonb_build_object('definition_md5',md5(e->>'definition')) ORDER BY ord) FROM jsonb_array_elements(c.catalog->${qs(k)}) WITH ORDINALITY a(e,ord))`).join(',\n');
const preflight = `-- Read-only production drift check. Generated from the source catalog, no data.\nWITH live_catalog AS (\n${sourceQuery}\n), expected AS (SELECT ${qs(expected)}::jsonb AS catalog), actual AS (\n SELECT (c.catalog - 'captured_at') || jsonb_build_object(\n${replacement}\n ) AS catalog, c.catalog->>'captured_at' AS checked_at FROM live_catalog c\n)\nSELECT jsonb_build_object(\n 'checked_at',a.checked_at, 'source_captured_at',${qs(c.captured_at)},\n 'drift_sections',(SELECT coalesce(jsonb_agg(k ORDER BY k),'[]'::jsonb) FROM jsonb_object_keys(e.catalog) k WHERE a.catalog->k IS DISTINCT FROM e.catalog->k),\n 'current_migration_count',jsonb_array_length(a.catalog->'migration_versions'),\n 'current_function_count',jsonb_array_length(a.catalog->'functions'),\n 'expected_fixture_sha256',${qs(manifest.sha256)}\n) AS preflight FROM actual a CROSS JOIN expected e;\n`;
fs.writeFileSync(path.join(root,'scripts/owner_pro_supabase_preflight.sql'),preflight);
console.log(JSON.stringify({sql:out,sha256:manifest.sha256,bytes:manifest.sql_bytes,counts},null,2));
