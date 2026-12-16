// Execute the actual access checks with no provider, DB or outbound transport.
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {stripTypeScriptTypes}=require('node:module');
const vm=require('node:vm');
const policy=require('../supabase/functions/_shared/bite-web-origin.mjs');
const pages='https://bite-ci-synthetic.pages.dev';

function boundary(slug,role) {
  const source=readFileSync('supabase/functions/'+slug+'/index.ts','utf8').replace(/^import .+;$/gm,'').replace(/^export function /gm,'function ');
  const env={SUPABASE_URL:'https://offline.invalid',SUPABASE_ANON_KEY:'anon',
    SUPABASE_SERVICE_ROLE_KEY:'service',BITE_VERIFIED_PAGES_ORIGIN:pages,
    BITE_MAINTENANCE_ENABLED:'true',BITE_MAINTENANCE_SECRET:'server-only',
    BITE_PROVIDER_REFUNDS_ENABLED:'true'};
  let handler,unexpected=0;
  const denied=()=>{unexpected++;throw Error('Unexpected privileged call');};
  const createClient=(_,key)=>key==='anon'?{
    auth:{getUser:async()=>({data:{user:role==='expired'?null:{id:'fixture'}}})},
    rpc:async name=>name==='is_platform_admin'?{data:role==='admin',error:role==='unknown'}:denied(),
    from:denied
  }:denied();
  vm.runInNewContext(stripTypeScriptTypes(source,{mode:'strip'}),{
    ...policy,Response,Request,fetch:denied,createClient,
    Deno:{env:{get:key=>env[key]},serve:fn=>handler=fn}
  });
  return async(origin,action,expected)=>{
    const response=await handler(new Request('https://offline.invalid',{
      method:'POST',headers:{...(origin?{origin}:{}),authorization:'Bearer user',
        'content-type':'application/json'},
      body:JSON.stringify({action,confirm:'EXECUTE APPROVED REFUND'})
    }));
    assert.equal(response.status,expected);
    assert.equal(unexpected,0);
  };
}

test('manual refund and maintenance require independent authority even with rollout enabled',async()=>{
  const maintenance=boundary('bite-order-maintenance','admin');
  for (const role of ['expired','customer','unknown','admin']) {
    const operations=boundary('bite-cashfree-operations',role);
    for (const origin of [pages,policy.LEGACY_ORIGIN,undefined]) {
      await maintenance(origin,'run',401);
      if(role==='admin' && origin!==pages) continue; // Existing trusted admin path.
      for(const action of ['execute_refund','check_refund']){
        await operations(origin,action,role==='expired'?401:403);
      }
    }
  }
});
