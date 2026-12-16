// Run on the isolated weekly review stack after the nine reviewed SQL dependencies.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { root, loadLocalConfig, connect, evidence } from './owner_pro_supabase_lib.mjs';

assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED, '1');
assert.equal(process.env.BITE_OWNER_PRO_DISPOSABLE, '1');
const config = await loadLocalConfig(process.argv[2]);
const db = await connect(config);
const mode = process.argv[3];
const names = ['bite_outlet_claim_status_v1', 'bite_request_outlet_claim_v1'];
const catalogQuery = `
  select n.nspname as schema, p.proname as name,
         pg_get_function_identity_arguments(p.oid) as args,
         pg_get_functiondef(p.oid) as definition, p.proacl::text as acl,
         p.prosecdef as definer, p.proconfig as config,
         has_function_privilege('anon', p.oid, 'execute') as anon_exec,
         has_function_privilege('authenticated', p.oid, 'execute') as user_exec
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prokind = 'f'
  order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)`;
const countsQuery = `
  select (select count(*)::text from public.owner_support_tickets) as tickets,
         (select count(*)::text from public.bite_property_outlets) as links,
         (select count(*)::text from public.bite_properties) as properties`;
const isClaim = row => names.includes(row.name);

async function pinnedSource(path, expectedBlobSha) {
  const bytes = await readFile(root + path);
  const hash = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  assert.equal(hash, expectedBlobSha, 'Unexpected source revision for ' + path);
  return bytes.toString('utf8');
}

try {
  if (mode === 'baseline') {
    const eta = await pinnedSource('supabase/migrations/20261210080231_smart_order_eta.sql', 'ceb9283e2952912532fd2e0a1a73cf9e84a13462');
    await db.query('BEGIN');
    await db.query(eta);
    await db.query('COMMIT');
    console.log('Pinned ETA applied to the isolated baseline');
  } else {
    assert.equal(mode, 'review');
    const claim = await pinnedSource('docs/sql/owner_outlet_claim_candidate.sql', '712a1d7df49a933ad65e1fa93783206af7259b1f');
    const before = (await db.query(catalogQuery)).rows;
    const counts = (await db.query(countsQuery)).rows;
    assert.equal(before.filter(isClaim).length, 0);
    await db.query('BEGIN');
    await db.query(claim);
    const staged = (await db.query(catalogQuery)).rows;
    const added = staged.filter(isClaim);
    assert.deepEqual(staged.filter(row => !isClaim(row)), before);
    assert.deepEqual(added.map(row => row.schema + '.' + row.name).sort(),
      ['public', 'private'].flatMap(schema => names.map(name => schema + '.' + name)).sort());
    for (const row of added) {
      assert.equal(row.definer, row.schema === 'private');
      assert.equal(row.anon_exec, false);
      assert.equal(row.user_exec, true);
      assert.ok(row.config?.some(value => value === 'search_path=""' || value === 'search_path='));
    }
    assert.deepEqual((await db.query(countsQuery)).rows, counts);
    await db.query('ROLLBACK');
    assert.deepEqual((await db.query(catalogQuery)).rows, before);
    assert.deepEqual((await db.query(countsQuery)).rows, counts);
    await db.query('BEGIN');
    await db.query(claim);
    await db.query('COMMIT');
    assert.deepEqual((await db.query(catalogQuery)).rows, staged);
    assert.deepEqual((await db.query(countsQuery)).rows, counts);
    await evidence('weekly-claim-order-delta', {
      routineCountAdded: added.length, existingRoutineCatalogPreserved: true,
      claimRollbackRestoredBaseline: true, ticketPropertyAndMappingCountsPreserved: true
    });
    console.log('WEEKLY_CLAIM_ORDER_SQL_DELTA_PASS');
  }
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await db.end();
}
