// Ephemeral loopback-only check. The CI runner supplies exactly the pinned checkout files.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
assert.equal(process.env.P141_ISOLATED, '1');
assert.ok(Object.values(networkInterfaces()).flat().every(x => x.internal), 'network must be disabled');
const origin = 'http://127.0.0.1:3456';
const localFetch = globalThis.fetch;
globalThis.fetch = (url, opts) => {
  assert.equal(new URL(url?.url ?? url).origin, origin);
  return localFetch(url, {...opts, redirect:'error', signal:AbortSignal.timeout(5500)});
};
globalThis.self = globalThis;
const { createClient } = createRequire(import.meta.url)('./supabase.cjs');
const { claimDurableCheckout: claim, reconcileDurableUnpaid: reconcile,
  reconcileDurablePaid: paid } = await import('./live-checkout-durable.mjs');
const secret = randomBytes(48).toString('hex');
const rest = spawn('/contract/postgrest', [], {
  stdio: ['ignore','inherit','inherit'],
  env: {
    PGRST_DB_URI: 'postgresql:///bite_p141_ci?host=/var/run/postgresql&user=p141_gateway',
    PGRST_SERVER_HOST: '127.0.0.1', PGRST_SERVER_PORT: '3456',
    PGRST_DB_SCHEMAS: 'public', PGRST_DB_ANON_ROLE:'anon', PGRST_JWT_SECRET:secret,
    PGRST_LOG_LEVEL:'warn', PGRST_DB_POOL:'6', GHCRTS:'-N2'
  }
});
// Local-only signing material exists for this process and its disposable gateway.
function client(role) {
  const encode = v => Buffer.from(JSON.stringify(v)).toString('base64url');
  const content = encode({alg:'HS256',typ:'JWT'})+'.'+encode({role,exp:Math.floor(Date.now()/1000)+180});
  const token = content+'.'+createHmac('sha256',secret).update(content).digest('base64url');
  return createClient(origin,token,{
    auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false},
    global:{fetch:(url,opts) => {
      // Supabase normally supplies a /rest/v1 gateway prefix.
      const u = new URL(url);
      assert.equal(u.origin,origin);
      assert.ok(u.pathname.startsWith('/rest/v1/'));
      u.pathname = u.pathname.slice('/rest/v1'.length);
      return fetch(u,opts);
    }}
  });
}
const db = client('service_role');
const table = 'bite_live_checkout_intents';
const uid = n => '10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const read = async n => {
  const {data,error} = await db.from(table).select('*').eq('id',uid(n)).single();
  assert.equal(error,null,JSON.stringify(error));
  return data;
};
const ref = i => 'bite_live_'+i.id.replaceAll('-','');
const order = (i,status='EXPIRED') => ({order_status:status, order_id:ref(i),order_currency:'INR',order_amount:'137.29'});
const states = ['FAILED','USER_DROPPED'];
const pending = {status:'payment_check_required'};
const blocked = i => ({status:'previous_payment_unresolved',intent_id:i.id});
const ended = {status:'expired',verified_unpaid:true};
async function observe(i,mode='complete') {
  const responses = [];
  const result = await reconcile({db,intent:i,order:order(i),headers:{},providerFetch:async url=>{
    const path = 'https://api.cashfree.com/pg/orders/'+ref(i);
    responses.push(url);
    if(url===path+'/payments'){
      if(mode==='unavailable')return {ok:false,status:404};
      return Response.json(states.map((payment_status,j)=>({cf_payment_id:String(j+1),payment_status,
        order_id:ref(i),payment_currency:'INR',order_amount:'137.29'})));
    }
    return Response.json(order(i, mode==='changed'?'ACTIVE':'TERMINATED'));
  }});
  const base = 'https://api.cashfree.com/pg/orders/'+ref(i);
  assert.deepEqual(responses,mode==='unavailable'?[base+'/payments']:[base+'/payments',base]);
  return result;
}
try {
  for (let retry=0; retry<60; retry++) {
    if(rest.exitCode!==null)throw Error('PostgREST stopped at startup');
    const response = await fetch(origin+'/').catch(()=>null);
    if(response?.ok)break;
    if(retry===59)throw Error('PostgREST schema cache did not become ready');
    await delay(250);
  }
  const [a,b,c,d,e,f] = await Promise.all([1,2,3,4,5,6].map(read));
  const old = {p_customer:a.customer_id,p_intent:a.id,p_expected_attempt:null,p_expected_reference:null};
  const evidence = {p_customer:a.customer_id,p_intent:a.id,p_amount:137.29,p_currency:'INR',p_provider_reference:ref(a)};
  for (const role of ['anon','authenticated']) {
    const user = client(role);
    for (const [name,args] of [
      ['bite_claim_live_checkout_v1',old],
      ['bite_record_live_checkout_unpaid_v1',{...old,...evidence,p_order_state:'EXPIRED',p_payment_states:states}],
      ['bite_record_live_checkout_paid_conflict_v1',evidence]
    ]) {
      const res = await user.rpc(name,args);
      assert.ok([401,403,404].includes(res.status) && ['42501','PGRST202'].includes(res.error?.code),JSON.stringify(res.error));
      assert.equal(res.data,null);
    }
  }
  assert.deepEqual(await read(1),a);
  console.log('PASS three service-only SQL routines, six denied HTTP calls and unchanged intent');
  const winner = await claim(db,a);
  assert.equal(winner.status,'claimed');
  const current = await read(1);
  assert.equal(current.provider_attempted_at,winner.claimed_at);
  assert.deepEqual(await claim(db,a),pending);
  assert.deepEqual(await claim(db,b),blocked(a));
  assert.deepEqual(await observe(current,'unavailable'),pending);
  assert.deepEqual(await observe(current,'changed'),pending);
  assert.deepEqual(await read(1),current);
  assert.deepEqual(await claim(db,b),blocked(a));
  console.log('PASS retry, 404 and changed final state preserve exact original hold');
  assert.deepEqual(await observe({...a,provider_attempted_at:winner.claimed_at}),ended);
  const expired = await read(1);
  assert.equal(expired.provider_order_id,ref(a));
  assert.equal(expired.provider_reconciled_reference,ref(a));
  assert.equal(expired.provider_reconciliation_state,'unpaid');
  assert.deepEqual(expired.provider_reconciled_payment_states,states);
  assert.equal(expired.provider_reconciled_attempt_at,winner.claimed_at);
  assert.equal((await claim(db,b)).status,'claimed');
  assert.deepEqual(await observe(await read(2)),ended);
  assert.deepEqual(await paid({db,intent:expired,order:order(a,'PAID')}),pending);
  const conflict = await read(1);
  assert.equal(conflict.provider_reconciliation_state,'paid_conflict');
  assert.equal(conflict.activated_order_id,null);
  assert.deepEqual(await observe(expired),pending);
  assert.deepEqual(await read(1),conflict);
  assert.deepEqual(await claim(db,c),blocked(a));
  console.log('PASS SQL accepts complete terminal evidence only, late PAID restores hold with no activation');
  const race = await Promise.all([claim(db,d),claim(db,e)]);
  assert.deepEqual(race.map(x=>x.status).sort(),['claimed','previous_payment_unresolved']);
  const first = race[0].status==='claimed'?d:e;
  assert.deepEqual(race.find(x=>x.status!=='claimed'),blocked(first));
  const raced = await Promise.all([read(4),read(5)]);
  assert.deepEqual(raced.filter(i=>i.provider_attempted_at).map(i=>i.id),[first.id]);
  assert.deepEqual(await claim(db,{...f,customer_id:a.customer_id}),pending);
  assert.deepEqual(await read(6),f);
  console.log('PASS two concurrent HTTP claims, one winner, unrelated customer independent, cross-customer write refused');
  const precise = await claim(db,f);
  assert.equal(precise.status,'claimed');
  assert.match(precise.claimed_at,/\.123457[+Z]/);
  const fresh = await read(6);
  assert.equal(fresh.provider_attempted_at,precise.claimed_at);
  assert.deepEqual(await observe(f),pending);
  assert.deepEqual(await read(6),fresh);
  assert.deepEqual(await observe(fresh),ended);
  assert.equal((await read(6)).provider_reconciled_attempt_at,precise.claimed_at);
  console.log('PASS microseconds survive JSON round trip, stale evidence rejected, exact evidence accepted');
} finally {
  rest.kill('SIGTERM');
}
