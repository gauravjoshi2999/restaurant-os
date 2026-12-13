'use strict';
// No real credentials or outbound requests. Test the actual handlers with fake services.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const {stripTypeScriptTypes} = require('node:module');
const {spawnSync} = require('node:child_process');
const policy = require('../supabase/functions/_shared/bite-web-origin.mjs');
const legacy = policy.LEGACY_ORIGIN, pages = 'https://bite-ci-synthetic.pages.dev';
const uuid = '10000000-0000-4000-8000-000000000001';
const unexpected = () => { throw Error('Unexpected dependency call'); };
const read = file => fs.readFileSync(file, 'utf8');
function compile(name, configured, db, provider=unexpected) {
  const env = k => k === 'BITE_VERIFIED_PAGES_ORIGIN' ? configured :
    k === 'BITE_LIVE_CHECKOUT_ENABLED' ? 'true' : 'fixture';
  if (name.startsWith('bite-paid-subscription-')) {
    const module = require('../supabase/functions/' + name + '/handler.mjs');
    return (module.createPaidCheckoutHandler || module.createPaidVerificationHandler)({env, authenticate:unexpected});
  }
  let handler;
  const raw = read('supabase/functions/' + name + '/index.ts').replace(/^import .*;\s*$/gm,'');
  vm.runInNewContext(stripTypeScriptTypes(raw,{mode:'strip'}), {
    ...policy, Deno:{env:{get:env}, serve:fn=>handler=fn}, Response, Request, AbortSignal,
    createClient:db ? ()=>db : unexpected, fetch:provider, TextEncoder, Uint8Array
  });
  return handler;
}
function request(origin, method='OPTIONS', authenticated=false) {
  const headers = {'content-type':'application/json'};
  if (origin !== undefined) headers.origin = origin;
  if (authenticated) headers.authorization = 'Bearer synthetic';
  return new Request('https://backend.invalid', {method, headers,
    body:method==='POST' ? JSON.stringify({intent_id:uuid, return_url:'https://wrong.invalid'}) : undefined});
}

for (const name of [
  'bite-live-create-session','bite-live-verify-checkout','bite-live-cancel-checkout',
  'bite-paid-subscription-checkout','bite-paid-subscription-verify','bite-owner-feedback',
  'bite-owner-push-health','bite-owner-push-test','bite-owner-push-register','create-restaurant-owner-login'
]) test(name + ' isolates approved origins across simultaneous requests', async () => {
  const on=compile(name,pages), off=compile(name,undefined);
  for (const [fn, origin] of [[off,pages],[on,'https://bite-h01-qa.pages.dev'],
    [on,'https://pr.bite-ci-synthetic.pages.dev'],[on,pages+'.invalid'],[on,'null']]) {
    for (const method of ['OPTIONS','POST']) {
      const r=await fn(request(origin,method));
      assert.equal(r.status,403);
      assert.equal(r.headers.get('access-control-allow-origin'),null);
    }
  }
  assert.ok((await on(request(undefined))).ok);
  await Promise.all([[off, legacy],[on,pages],[on,legacy]].map(async ([fn,origin])=>{
    const pre=await fn(request(origin)), post=await fn(request(origin,'POST'));
    assert.ok(pre.ok);
    assert.match(pre.headers.get('access-control-allow-methods'),/POST/);
    if(name!=='bite-owner-feedback') assert.match(pre.headers.get('access-control-allow-headers'),/authorization/i);
    assert.equal(post.status, name==='bite-owner-feedback'?400:401);
    for (const response of [pre,post]) {
      assert.equal(response.headers.get('vary'),'Origin');
      assert.equal(response.headers.get('access-control-allow-origin'),origin);
    }
  }));
});

test('build and backend accept only an exact Pages project, never the QA or preview site',()=>{
  const origins=[pages,'https://a.pages.dev','https://bite-h01-qa.pages.dev',pages+'/',pages+':443',
    'http://bite-ci-synthetic.pages.dev','https://*.pages.dev','https://a.b.pages.dev',
    'https://a@b.pages.dev',pages+'\n','https://-bad.pages.dev','https://bad-.pages.dev',
    'https://'+'a'.repeat(64)+'.pages.dev','',legacy];
  const script="import sys,json; from h01_pages_links import validate\nfor v in json.loads(sys.argv[1]):\n try: print(validate(v))\n except ValueError: print('-')";
  const py=spawnSync('python3',['-c',script,JSON.stringify(origins)],{cwd:'scripts',encoding:'utf8'});
  assert.equal(py.status,0,py.stderr);
  const expected=origins.map((s,i)=>i<2?s:'-');
  assert.deepEqual(py.stdout.trim().split('\n'),expected);
  assert.deepEqual(origins.map(s=>policy.pagesOrigin(s)||'-'),expected);
});

test('owner feedback follows the configured host and rolls back on unset',async()=>{
  for(const [env,target] of [[pages,pages+'/restaurant-os/owner-feedback'],[undefined,legacy+'/restaurant-os/owner-feedback.html']]){
    const r=await compile('bite-owner-feedback',env)(request(undefined,'GET'));
    assert.equal(r.headers.get('location'),target);
  }
});

async function session(origin, replay=false, echo='match') {
  let payload, calls=0;
  const intent={id:uuid, customer_id:'user', status:'awaiting_payment', amount:100, currency:'INR',
    priced_items:[{quantity:1,unit_price:100}], food_subtotal:100, delivery_fee:0, discount_amount:0,
    customer_snapshot:{phone:'9999999999'}, created_at:new Date().toISOString()};
  const db={auth:{getUser:async()=>({data:{user:{id:'user'}}})},from:table=>{
    const q={select:()=>q,is:()=>q,eq:()=>q,update:()=>q,
      maybeSingle:async()=>({data:table==='bite_live_checkout_intents'?intent:null})};
    return q;
  }};
  const provider=async(url,opts)=>{
    calls++;
    if(opts.method==='POST') {
      payload=JSON.parse(opts.body);
      if (replay) return Response.json({},{status:409});
    }
    return Response.json({order_id:payload.order_id,order_currency:'INR',order_amount:100,
      order_status:'ACTIVE',payment_session_id:'fixture',created_at:new Date().toISOString(),
      order_expiry_time:payload.order_expiry_time,order_meta:echo==='match'?payload.order_meta:
        echo==='missing'?{}:{return_url:legacy+'/restaurant-os/customer.html?live_checkout_return='+uuid}});
  };
  const response=await compile('bite-live-create-session',pages,db,provider)(request(origin,'POST',true));
  assert.equal(calls,replay?2:1);
  return {url:payload.order_meta.return_url, status:response.status, body:await response.json()};
}

test('payment callback stays on the requesting approved site, ignoring client redirect fields',async()=>{
  for(const host of [legacy,pages]) {
    const s=await session(host);
    assert.equal(s.status,200);
    assert.equal(s.url,host+'/restaurant-os/customer'+(host===legacy?'.html':'')+'?live_checkout_return='+uuid);
  }
});
test('no SDK session for a missing or cross-site echo on direct and conflict replays',async()=>{
  for (const replay of [false,true]) for(const echo of ['missing','other']) {
    const s=await session(pages,replay,echo);
    assert.equal(s.status,409);
    assert.equal(s.body.status,'payment_check_required');
    assert.equal(s.body.payment_session_id,undefined);
  }
});
test('stamped site generates direct, delivery, login and discovery links on the new host',()=>{
  const output=read('dist/site/index.html'), base=pages+'/restaurant-os/';
  assert.ok(output.includes('Website: '+base));
  assert.ok(output.includes(base+'delivery?token='));
  assert.ok(read('dist/site/robots.txt').includes(base+'sitemap.xml'));
  assert.ok(read('dist/site/sitemap.xml').includes(base+'customer</loc>'));
  assert.ok(read('dist/site/customer.html').includes('rel="canonical" href="'+base+'customer"'));
  assert.ok(read('dist/site/assets/owner-hotel-accounts.js').includes(base+'index.html'));
  const links=require('../dist/site/assets/bite-direct-order.js');
  assert.equal(links.directRestaurantUrl(uuid),base+'customer?direct=1&restaurant='+uuid);
  assert.ok(read('assets/bite-direct-order.js').includes(legacy));
});
test('real customer return script removes callback ID and asks only for verification',async()=>{
  const {url}=await session(pages,true);
  const source=read('dist/site/customer.html').split('<script id="bite-live-checkout-return-handler">')[1].split('</script>')[0];
  const calls=[];
  vm.runInNewContext(source,{URL,location:{href:url+'&keep=1#summary'},history:{replaceState:(_,__,v)=>calls.push(v)},
    window:{},pendingLiveCheckout:null,sb:{auth:{getSession:async()=>({data:{session:{}}})},
      functions:{invoke:async(name,{body})=>{calls.push(name,body.intent_id);return {data:{status:'activated'}};}}}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,['/restaurant-os/customer?keep=1#summary','bite-live-verify-checkout',uuid]);
});
