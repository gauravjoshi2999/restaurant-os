// Read-only investigation of stale checkout intents. No ledger writes, order
// activation, Cashfree POST, refund, settlement or bank-credit inference here.
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const cents = v => {
  if (!((typeof v === 'number' && Number.isFinite(v)) ||
      (typeof v === 'string' && /^\d+(\.\d{1,2})?$/.test(v)))) return null;
  const n = Number(v), c = Math.round(n * 100);
  return n > 0 && Number.isSafeInteger(c) && Math.abs(n - c / 100) < 1e-9 ? c : null;
};
const orderStatuses = ['ACTIVE', 'PAID', 'EXPIRED', 'TERMINATED', 'TERMINATION_REQUESTED'];
const paymentStatuses = ['SUCCESS', 'NOT_ATTEMPTED', 'FAILED', 'USER_DROPPED', 'VOID', 'CANCELLED', 'PENDING'];
const fields = 'id,customer_id,restaurant_id,amount,currency,status,provider_order_id,activated_order_id,created_at';

export async function observePendingCheckouts({db, providerFetch, appId, secret, offset = 0, now = Date.now(), expiredOnly = false}) {
  if (!Number.isInteger(offset) || offset < 0 || offset > 10000) throw Error('Invalid observation offset');
  if (!appId || !secret) throw Error('Provider unavailable');
  if (expiredOnly === true) return inspectExpired({db, providerFetch, appId, secret, offset, now});
  // Recent active checkouts stay outside this diagnostic. Oldest-first paging
  // is stable while this observer leaves every source record unchanged.
  const {data, error} = await db.from('bite_live_checkout_intents').select(fields)
    .eq('status', 'awaiting_payment').lt('created_at', new Date(now - 30 * 60000).toISOString())
    .order('created_at', {ascending:true}).order('id', {ascending:true}).range(offset, offset + 5);
  if (error || !Array.isArray(data) || data.length > 6) throw Error('Checkout observation unavailable');
  const stats = {
    status:'checkout_observation', offset, examined:data.length,
    reference_missing:0, invalid_intent:0, changed_during_check:0, checkout_recheck_unavailable:0,
    provider_not_found:0, provider_unavailable:0, provider_mismatch:0,
    order_statuses:Object.fromEntries(orderStatuses.map(s => [s, 0])),
    payment_lookup_unavailable:0, payment_response_mismatch:0,
    payment_attempts:0, orders_with_no_payment_attempts:0,
    payment_statuses:Object.fromEntries(paymentStatuses.map(s => [s, 0])),
    paid_without_matching_success:0, success_without_paid_order:0, multiple_successes:0,
    no_action_taken:true, order_activated:false, charge_sent:false, refund_sent:false,
    bank_credit_independently_verified:false, observed_at:new Date(now).toISOString()
  };
  const get = async path => {
    try {
      const r = await providerFetch('https://api.cashfree.com/pg' + path, {
        method:'GET', redirect:'error', signal:AbortSignal.timeout(8000),
        headers:{'x-api-version':'2023-08-01', 'x-client-id':appId, 'x-client-secret':secret}
      });
      return {status:r.status, ok:r.ok, data:r.ok ? await r.json() : null};
    } catch { return {status:0, ok:false, data:null}; }
  };
  async function inspect(intent) {
    if (!uuid(intent?.id) || !uuid(intent?.customer_id) || !uuid(intent?.restaurant_id) ||
        intent.status !== 'awaiting_payment' || intent.activated_order_id !== null ||
        intent.currency !== 'INR' || cents(intent.amount) === null ||
        !Number.isFinite(Date.parse(intent.created_at)) ||
        Date.parse(intent.created_at) >= now - 30 * 60000) {
      stats.invalid_intent++; return;
    }
    const canonicalId = 'bite_live_' + intent.id.replaceAll('-', '');
    if (intent.provider_order_id !== null && intent.provider_order_id !== '' &&
        intent.provider_order_id !== canonicalId) { stats.invalid_intent++; return; }
    if (!intent.provider_order_id) stats.reference_missing++;
    // A missing stored reference is not proof that a timed-out create failed.
    // Probe only the deterministic reference already used by checkout verify.
    const order = await get('/orders/' + encodeURIComponent(canonicalId));
    if (order.status === 404) { stats.provider_not_found++; return; }
    if (!order.ok) { stats.provider_unavailable++; return; }
    const cf = order.data;
    if (!cf || cf.order_id !== canonicalId || cf.order_currency !== 'INR' ||
        cents(cf.order_amount) !== cents(intent.amount) ||
        cf.customer_details?.customer_id !== intent.customer_id ||
        !orderStatuses.includes(cf.order_status)) { stats.provider_mismatch++; return; }
    const payments = await get('/orders/' + encodeURIComponent(canonicalId) + '/payments');
    // Do not attach a completed observation to a changed customer/restaurant,
    // amount, provider reference or order state after an in-flight request.
    const fresh = await db.from('bite_live_checkout_intents').select(fields).eq('id', intent.id).maybeSingle();
    const current = fresh.data;
    if (fresh.error) { stats.checkout_recheck_unavailable++; return; }
    if (!current || ['id','customer_id','restaurant_id','currency','status',
        'provider_order_id','activated_order_id','created_at'].some(k => current[k] !== intent[k]) ||
        cents(current.amount) !== cents(intent.amount)) { stats.changed_during_check++; return; }
    stats.order_statuses[cf.order_status]++;
    if (!payments.ok) { stats.payment_lookup_unavailable++; return; }
    const rows = payments.data;
    const ids = new Set();
    if (!Array.isArray(rows) || rows.length > 100 || rows.some(p => {
      const id = String(p?.cf_payment_id ?? '');
      if (!/^[0-9]{1,40}$/.test(id) ||
          (typeof p.cf_payment_id === 'number' && !Number.isSafeInteger(p.cf_payment_id)) ||
          ids.has(id) || p.order_id !== canonicalId ||
          p.payment_currency !== 'INR' || cents(p.payment_amount) !== cents(intent.amount) ||
          !paymentStatuses.includes(p.payment_status)) return true;
      ids.add(id); return false;
    })) { stats.payment_response_mismatch++; return; }
    stats.payment_attempts += rows.length;
    if (!rows.length) stats.orders_with_no_payment_attempts++;
    for (const p of rows) stats.payment_statuses[p.payment_status]++;
    const successes = rows.filter(p => p.payment_status === 'SUCCESS').length;
    if (cf.order_status === 'PAID' && successes !== 1) stats.paid_without_matching_success++;
    if (cf.order_status !== 'PAID' && successes > 0) stats.success_without_paid_order++;
    if (successes > 1) stats.multiple_successes++;
  }
  // Six intents, at most twelve GETs, two intents concurrently. Bounded even
  // during provider timeouts; one failing lookup cannot become a paid label.
  for (let i = 0; i < data.length; i += 2) {
    await Promise.all(data.slice(i, i + 2).map(async intent => {
      try { await inspect(intent); } catch { stats.provider_unavailable++; }
    }));
  }
  // Aggregate-only output: no IDs, amounts, contact/bank data, payment session
  // IDs, provider payloads or credentials escape this signed service branch.
  return stats;
}

// A separate signed mode for *locally* expired attempts only. No order ID,
// customer or URL from the caller. Never invoke checkout maintenance or an
// accounting RPC. This evidence is not authorization to clear a checkout hold.
async function inspectExpired({db, providerFetch, appId, secret, offset, now}) {
  const select = fields + ',provider_attempted_at,provider_reconciliation_state,updated_at';
  const cutoff = now - 30 * 60000;
  const {data, error} = await db.from('bite_live_checkout_intents').select(select)
    .eq('status', 'expired').not('provider_order_id', 'is', null)
    .is('activated_order_id', null).is('provider_reconciliation_state', null)
    .lt('created_at', new Date(cutoff).toISOString())
    .order('created_at', {ascending:true}).order('id', {ascending:true})
    .range(offset, offset + 3);
  if (error || !Array.isArray(data) || data.length > 4 ||
      new Set(data.map(i => i.id)).size !== data.length) throw Error('Observation unavailable');

  async function get(path) {
    const r = await providerFetch('https://api.cashfree.com/pg/orders/' + path, {
      method:'GET', redirect:'error', signal:AbortSignal.timeout(8000),
      headers:{'x-api-version':'2023-08-01','x-client-id':appId,'x-client-secret':secret}
    });
    if (r.status !== 200 || !r.ok || r.headers?.has('link') || r.headers?.has('x-next-page'))
      throw Error('Incomplete provider response');
    return r.json();
  }
  async function check(i) {
    if (!uuid(i.id) || !uuid(i.customer_id) || !uuid(i.restaurant_id) ||
        i.status !== 'expired' || i.currency !== 'INR' || !cents(i.amount) ||
        i.activated_order_id !== null || i.provider_reconciliation_state !== null ||
        !(Date.parse(i.created_at) < cutoff) || !Number.isFinite(Date.parse(i.updated_at)) ||
        i.provider_order_id !== 'bite_live_' + i.id.replaceAll('-', '')) return {review:'source'};
    const ref = i.provider_order_id;
    const exact = o => o?.order_id === ref && o.customer_details?.customer_id === i.customer_id &&
      o.order_currency === 'INR' && cents(o.order_amount) === cents(i.amount);
    const first = await get(ref);
    if (!exact(first)) return {review:'order_mismatch'};
    if (!['EXPIRED','TERMINATED'].includes(first.order_status)) return {review:'nonterminal_or_paid'};
    const rows = await get(ref + '/payments');
    if (!Array.isArray(rows) || rows.length >= 100) return {review:'incomplete_payments'};
    const seen = new Set(), counts = {FAILED:0,USER_DROPPED:0,NOT_ATTEMPTED:0};
    for (const p of rows) {
      const raw = p?.cf_payment_id;
      const id = Number.isSafeInteger(raw) ? String(raw) : raw;
      if (typeof id !== 'string' || !/^[1-9]\d{0,39}$/.test(id) || seen.has(id) ||
          p.order_id !== ref || p.payment_currency !== 'INR' ||
          (p.order_currency !== undefined && p.order_currency !== 'INR') ||
          cents(p.order_amount) !== cents(i.amount) || cents(p.payment_amount) !== cents(i.amount) ||
          (p.is_captured !== undefined && p.is_captured !== false) ||
          typeof p.payment_status !== 'string' || !Object.hasOwn(counts,p.payment_status))
        return {review:'payment_conflict'};
      seen.add(id);
      counts[p.payment_status]++;
    }
    const last = await get(ref);
    if (!exact(last) || last.order_status !== first.order_status ||
        last.cf_order_id !== first.cf_order_id) return {review:'order_changed'};
    const fresh = await db.from('bite_live_checkout_intents').select(select).eq('id',i.id).maybeSingle();
    if (fresh.error || !fresh.data || select.split(',').some(k=>i[k] !== fresh.data[k]))
      return {review:'source_changed'};
    return {terminal:first.order_status, attempts:counts};
  }

  // Results are ordinal only. Bind the entire ordered page to a digest so
  // the operator can reject stale/reordered pages without exposing raw IDs.
  const page = data.map(i=>[i.provider_order_id,i.currency,cents(i.amount)].join('|')).join('\n');
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(page));
  const results = [];
  for (let n=0; n<data.length; n+=2) {
    results.push(...await Promise.all(data.slice(n,n+2).map(async i=>{
      try { return await check(i); } catch { return {review:'lookup_unavailable'}; }
    })));
  }
  return {status:'expired_checkout_observation', offset, examined:data.length,
    page_sha256:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join(''),
    results, no_action_taken:true, bank_credit_independently_verified:false,
    observed_at:new Date(now).toISOString()};
}
