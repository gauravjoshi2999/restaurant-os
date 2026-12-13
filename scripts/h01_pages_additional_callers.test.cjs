'use strict';
// Run the actual request handlers at the origin boundary. No network, orders or keys.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {stripTypeScriptTypes} = require('node:module');
const vm = require('node:vm');
const policy = require('../supabase/functions/_shared/bite-web-origin.mjs');
const pages = 'https://bite-ci-synthetic.pages.dev';
const legacy = policy.LEGACY_ORIGIN;
const calls = ['bite-assets','bite-auto-refund','bite-cashfree-operations'];
const request = (origin, action) => new Request('https://offline.invalid', {
  method:action ? 'POST' : 'OPTIONS',
  headers:{...(origin === undefined ? {} : {origin}),
           ...(action ? {authorization:'Bearer local', 'content-type':'application/json'} : {})},
  body:action ? JSON.stringify({action}) : undefined
});

function load(slug, configured, before = false) {
  const source = readFileSync((before ? 'prior/' : '')+'supabase/functions/'+slug+'/index.ts','utf8')
    .replace(/^import .+;$/gm,'').replace(/^export function /gm,'function ');
  const settings = new Map([['BITE_VERIFIED_PAGES_ORIGIN',configured],
    ['SUPABASE_URL','https://offline.invalid'],['SUPABASE_ANON_KEY','local'],['SUPABASE_SERVICE_ROLE_KEY','local']]);
  let handler, unexpected=0;
  const denied = () => {unexpected++; throw Error('Unexpected service call');};
  const client = {
    auth:{getUser: async()=>({data:{user:{id:'offline'}}})},
    rpc:async name=>name==='is_platform_admin'?{data:true}:denied(),
    from:denied
  };
  vm.runInNewContext(stripTypeScriptTypes(source,{mode:'strip'}), {
    ...policy, Response, Request, fetch:denied, createClient:()=>client,
    Deno:{env:{get:key=>settings.get(key)},serve:fn=>handler=fn}
  });
  return async (origin, action)=>{
    const result=await handler(request(origin,action));
    assert.equal(unexpected,0,'Boundary should not reach a provider or data table');
    return result;
  };
}

test('additional Pages callers return the configured origin only and cannot dispatch privileged actions', async()=>{
  for (const slug of calls) {
    if (process.env.BITE_PRIOR_REVIEW==='1') {
      const previous=await load(slug,pages,true)(pages);
      assert.equal(previous.headers.get('access-control-allow-origin'),legacy);
      assert.notEqual(previous.headers.get('access-control-allow-origin'),pages);
    }
    const handler=load(slug,pages);
    const off=load(slug,undefined);
    assert.equal((await off(pages)).status,403);
    await Promise.all([legacy,pages,undefined,'https://preview.bite-ci-synthetic.pages.dev','null']
      .map(async origin=>{
        const r=await handler(origin);
        if (origin===legacy || origin===pages || origin===undefined) {
          assert.equal(r.status,204);
          assert.equal(r.headers.get('access-control-allow-origin'),origin||legacy);
          assert.equal(r.headers.get('vary'),'Origin');
          assert.match(r.headers.get('access-control-allow-methods'),/POST/);
          assert.match(r.headers.get('access-control-allow-headers'),/authorization/);
        } else {
          assert.equal(r.status,403);
          assert.equal(r.headers.get('access-control-allow-origin'),null);
        }
      }));
    const result=await handler(pages,'invalid_action');
    assert.equal(result.status,400);
    assert.equal(result.headers.get('access-control-allow-origin'),pages);
    if (slug==='bite-cashfree-operations') {
      assert.equal((await handler(pages,'execute_refund')).status,403);
      assert.equal((await handler(pages,'check_refund')).status,403);
    }
    if (slug==='bite-auto-refund') assert.equal((await handler(pages,'drain')).status,403);
    console.log('PAGES_ORIGIN_BOUNDARY',slug,'prior='+ (process.env.BITE_PRIOR_REVIEW==='1') +' privileged_calls=0');
  }
});
