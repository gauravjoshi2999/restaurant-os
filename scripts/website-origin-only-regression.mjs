/* Offline, no credentials, no network, no production writes. Node >=24. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import * as helper from '../supabase/functions/_shared/bite-web-origin.mjs';

const legacy=helper.LEGACY_ORIGIN;
const pages='https://biteos.pages.dev';
const project='https://wedbgpybbgsszcmffoha.supabase.co';
const preview='https://web492-candidate.biteos.pages.dev';
const names=['bite-assets','bite-owner-feedback','bite-owner-push-register','bite-owner-push-test'];
let checks=0, outbound=0;
const forbid=()=>{outbound++;throw Error('Unexpected external access');};
function load(name, configured) {
 const original=readFileSync(new URL('../supabase/functions/'+name+'/index.ts',import.meta.url),'utf8');
 const code=stripTypeScriptTypes(original.replace(/^import\s+.*?;\s*$/gm,''),{mode:'strip'});
 let handler;
 vm.runInNewContext(code,{...helper, Deno:{serve:fn=>{handler=fn},env:{get:key=>key==='BITE_VERIFIED_PAGES_ORIGIN'?configured:undefined}},createClient:forbid,fetch:forbid,EdgeRuntime:{waitUntil:forbid},Request,Response,Headers,URL,TextEncoder,TextDecoder,AbortSignal,crypto,console,setTimeout,clearTimeout,btoa,atob});
 assert.equal(typeof handler,'function');
 return {handler, original};
}
async function request(handler,method,origin,body) {
 const headers=new Headers();
 if(origin!==undefined)headers.set('Origin',origin);
 if(body!==undefined)headers.set('Content-Type','application/json');
 return await handler(new Request('https://local.invalid/',{method,headers,...(body===undefined?{}:{body})}));
}
function allowed(r,origin,status) {
 assert.equal(r.status,status);
 assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin);
 assert.match(r.headers.get('Vary')||'',/\bOrigin\b/i);
 checks++;
}
function denied(r) {
 assert.equal(r.status,403);
 assert.equal(r.headers.get('Access-Control-Allow-Origin'),null);
 assert.match(r.headers.get('Vary')||'',/\bOrigin\b/i);
 checks++;
}
for(const name of names){
 const feedback=name==='bite-owner-feedback';
 const preflight=['bite-assets','bite-owner-feedback'].includes(name)?204:200;
 const {handler,original}=load(name,pages);
 for(const o of [legacy,pages])allowed(await request(handler,'OPTIONS',o),o,preflight);
 allowed(await request(handler,'OPTIONS'),feedback?project:legacy,preflight);
 for(const o of [preview,'https://bite-h01-qa.pages.dev','https://biteos.pages.dev.evil.invalid','null','http://biteos.pages.dev','https://evil.invalid']){
  denied(await request(handler,'OPTIONS',o));
  denied(await request(handler,'POST',o,'{}'));
 }
 for(const config of [undefined,'https://bite-h01-qa.pages.dev','https://biteos.pages.dev/path','http://biteos.pages.dev']){
  const h=load(name,config).handler;
  denied(await request(h,'OPTIONS',pages));
  allowed(await request(h,'OPTIONS',legacy),legacy,preflight);
 }
 if(feedback){
  allowed(await request(handler,'OPTIONS',project),project,preflight);
  for(const method of ['GET','HEAD'])for(const origin of [undefined,legacy,pages,project]){
   const r=await request(handler,method,origin);
   allowed(r,origin??project,302);
   assert.equal(r.headers.get('Location'),legacy+'/restaurant-os/owner-feedback.html');checks++;
  }
  allowed(await request(handler,'POST',pages,'{'),pages,400);
 }else{
  for(const origin of [legacy,pages,undefined])allowed(await request(handler,'POST',origin,'{}'),origin??legacy,401);
  const r=await request(handler,'OPTIONS',pages);
  assert.match(r.headers.get('Access-Control-Allow-Headers'),/x-supabase-api-version/i);checks++;
 }
 if(name==='bite-owner-push-test'){
  assert.match(original,/channel_id:"bite_owner_new_orders_v2"/);
  assert.doesNotMatch(original,/channel_id:"bite_owner_new_orders_v1"/);checks++;
 }
 console.log(name+' scoped regression PASS');
}
assert.equal(outbound,0);
console.log(JSON.stringify({checks,externalCalls:outbound,scope:names}));
