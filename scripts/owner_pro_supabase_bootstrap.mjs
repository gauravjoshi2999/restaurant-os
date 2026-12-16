// Installs reviewed source into native Auth/Storage, never the mocked PG fixtures.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { root, migrations, sha256, loadLocalConfig, connect, evidence, verifyManagedDefaultPrivileges } from './owner_pro_supabase_lib.mjs';

const config = await loadLocalConfig(process.argv[2]);
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED, '1', 'Block and verify container egress before loading application code');
const reviewed = JSON.parse(await readFile(`${root}docs/owner-professional/migration-reference-review.json`, 'utf8'));
assert.deepEqual(reviewed.migrations.map(item => item.migration), migrations, 'Only the reviewed ordered migration set is permitted');
const source = await Promise.all(migrations.map(async (name, index) => {
  const sql = await readFile(`${root}supabase/migrations/${name}`, 'utf8');
  assert.equal(sha256(sql), reviewed.migrations[index].sha256, `Reviewed migration changed: ${name}`);
  return { name, sql, sha256: sha256(sql) };
}));
// Pin candidate source independently of the unchanged reviewed production migration manifest.
const correctionReview = JSON.parse(await readFile(`${root}docs/owner-professional/native-correction-candidates.json`, 'utf8'));
const exactCandidates = [
  'owner_expense_delete_candidate.sql',
  'owner_historical_reference_correction_candidate.sql',
  'owner_manual_cashbook_correction_candidate.sql',
  'owner_expense_payment_correction_candidate.sql',
  'owner_prearrival_atomic_review_candidate.sql',
];
assert.deepEqual(correctionReview.orderedCandidates.map(x => x.file), exactCandidates);
const correctionSources = await Promise.all(correctionReview.orderedCandidates.map(async ({file, gitBlob}) => {
  const bytes = await readFile(`${root}supabase/${file}`);
  const digest = createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
  assert.equal(digest, gitBlob, 'Reviewed correction candidate changed: '+file);
  return {name:file, sql:bytes.toString('utf8'), sha256:sha256(bytes)};
}));
// Accounting candidates remain outside production migrations. Verify exact Git
// blobs before running them on this disposable, egress-blocked native stack.
const accountingSources = await Promise.all([
  ['owner_accounting_review_candidate.sql','1422f7a3990e0dbd49cdf684ceb74b2b144186de'],
  ['owner_month_cash_integrity_candidate.sql','5250739e6311a78ef83e1f374ed7497a75da1262'],
].map(async ([name, gitBlob]) => {
  const bytes=await readFile(`${root}supabase/${name}`);
  const digest=createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
  assert.equal(digest,gitBlob,'Reviewed accounting candidate changed: '+name);
  return {name,sql:bytes.toString('utf8'),sha256:sha256(bytes)};
}));
// Install the separately reviewed online reservation and identity additions.
const bookingSources = await Promise.all([
  ['20261202153000_customer_stay_requests.sql','6087692201bd2c0facbc873e688fe4daf35b354dfe9fe81a36f3c73516b8b87d'],
  ['20261202160000_customer_prearrival_identity.sql','5fe617851145b5e8f90b5591fbded580443394e87486508cf3241990092c2807'],
].map(async ([name, checksum]) => {
  const sql = await readFile(`${root}supabase/migrations/${name}`, 'utf8');
  assert.equal(sha256(sql), checksum, 'Reviewed booking migration changed: '+name);
  return {name, sql, sha256: checksum};
}));
// Smart Room is a reviewed candidate, not a production migration. Native
// QA must exercise the identical bytes used by the disposable PG room suite.
const smartRoomSources=await Promise.all([
 ['smart_room_active_stay_candidate.sql','d10f96cc0869f5a81eeb180aa734933ef9ca85ab'],
 ['smart_room_guest_food_candidate.sql','b5362a7280de08149baafb6d47971a07fcbff770'],
 ['smart_room_guest_assistance_candidate.sql','9bd0281a0667f7bf4b9cde026c6eae2719a44fd8'],
].map(async ([name,gitBlob])=>{
 const bytes=await readFile(`${root}docs/sql/${name}`);
 const digest=createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
 assert.equal(digest,gitBlob,'Reviewed Smart Room candidate changed: '+name);
 return {name,sql:bytes.toString('utf8'),sha256:sha256(bytes)};
}));
// HR must be installed with its existing staff-payment dependency, only on
// this disposable native stack. Do not loosen either reviewed blob pin.
const hrSources=await Promise.all([
 ['owner_staff_payment_correction_candidate.sql','33aa31930474e21b40096305e046ed326be2a835'],
 ['owner_hr_integrity_candidate.sql','56806e8bc3b99b2208dafdc27754c99006f768a3'],
].map(async ([name,gitBlob])=>{
 const bytes=await readFile(`${root}supabase/${name}`);
 const digest=createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
 assert.equal(digest,gitBlob,'Reviewed HR candidate changed: '+name);
 return {name,sql:bytes.toString('utf8'),sha256:sha256(bytes)};
}));
const baseline = await readFile(`${root}scripts/fixtures/owner_pro_supabase_baseline.sql`, 'utf8');
const manifest = JSON.parse(await readFile(`${root}scripts/fixtures/owner_pro_supabase_baseline.manifest.json`, 'utf8'));
assert.equal(sha256(baseline), manifest.sha256, 'Source baseline checksum mismatch');
const db = await connect(config);
const native = async () => (await db.query(`select n.nspname schema, p.proname name, pg_get_function_identity_arguments(p.oid) args, md5(pg_get_functiondef(p.oid)) hash from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in('auth','storage') and p.prokind='f' order by n.nspname,p.proname,args`)).rows;
try {
  const before = await native();
  assert.ok(before.some(row => row.schema === 'auth' && row.name === 'uid'));
  assert.ok(before.some(row => row.schema === 'storage' && row.name === 'foldername'));
  const initial = (await db.query("select (select count(*) from auth.users)::int users,(select count(*) from storage.objects)::int objects,(select count(*) from information_schema.tables where table_schema in('public','private') and table_type='BASE TABLE')::int app_tables")).rows[0];
  assert.deepEqual(initial, { users: 0, objects: 0, app_tables: 0 });
  assert.equal(manifest.application_object_owner, 'postgres');
  const managedDefaultsBefore = await verifyManagedDefaultPrivileges(db, manifest.managed_default_privileges);
  await db.query("select set_config('bite.managed_defaults_verified','on',false)");
  await db.query(baseline);
  assert.deepEqual(await verifyManagedDefaultPrivileges(db, manifest.managed_default_privileges), managedDefaultsBefore, 'Native managed default ACLs changed during application installation');
  assert.deepEqual(await native(), before, 'Baseline must preserve the actual native Auth/Storage function implementations');
  const pristine = (await db.query("select (select count(*) from auth.users)::int users,(select count(*) from storage.objects)::int objects,(select count(*) from vault.secrets)::int secrets")).rows[0];
  assert.deepEqual(pristine, { users: 0, objects: 0, secrets: 0 }, 'No production identities, objects or provider credentials belong in this gate');
  for (const migration of [...source,...bookingSources]) {
    await db.query(migration.sql);
    console.log(`Applied reviewed migration: ${migration.name}`);
  }
  for (const candidate of correctionSources) {
    await db.query(candidate.sql);
    console.log('Applied correction candidate ONLY to disposable native stack: '+candidate.name);
  }
  for(const candidate of accountingSources){
    await db.query(candidate.sql);
    console.log('Applied accounting candidate ONLY to disposable native stack: '+candidate.name);
  }
  for(const candidate of smartRoomSources){
    await db.query(candidate.sql);
    console.log('Applied Smart Room candidate ONLY to disposable native stack: '+candidate.name);
  }
  for(const candidate of hrSources){
    await db.query(candidate.sql);
    console.log('Applied HR candidate ONLY to disposable native stack: '+candidate.name);
  }
  await db.query(await readFile(root+'docs/sql/hotel_checkin_receivers_candidate.sql','utf8'));
  await db.query("notify pgrst, 'reload schema'");
  assert.deepEqual(await native(), before, 'Migrations must not replace native Auth/Storage helpers');
  assert.deepEqual(await verifyManagedDefaultPrivileges(db, manifest.managed_default_privileges), managedDefaultsBefore, 'Native managed default ACLs changed during reviewed migrations');
  await evidence('bootstrap', { status: 'passed', source: 'schema-only live catalog; synthetic records only', nativeAuthStoragePreserved: true, nativeManagedDefaultPrivilegesPreserved: true, applicationObjectOwner: 'postgres', baselineSha256: sha256(baseline), migrations: [...source,...bookingSources].map(({name,sha256}) => ({name,sha256})), correctionCandidates:correctionSources.map(({name,sha256})=>({name,sha256})), smartRoomCandidates:smartRoomSources.map(({name,sha256})=>({name,sha256})), accountingCandidates:accountingSources.map(({name,sha256})=>({name,sha256})), hrCandidates:hrSources.map(({name,sha256})=>({name,sha256})), disposableCandidateApplication:true });
} finally {
  await db.end();
}
