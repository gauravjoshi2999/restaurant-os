'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const origins=require('../supabase/functions/_shared/bite-web-origin.mjs');
const durable=require('../supabase/functions/_shared/live-checkout-durable.mjs');
const legacy=require('../supabase/functions/_shared/legacy-cashfree-guard.mjs');
const canonical='https://biteos.pages.dev';
const paths=['bite-live-create-session','bite-live-verify-checkout','bite-live-cancel-checkout','cashfree-verify-order'];
function fixture(path,guard){
 let handle,clients=0,network=0;
 const env={BITE_VERIFIED_PAGES_ORIGIN:canonical,BITE_DURABLE_CHECKOUT_GUARD_ENABLED:guard,BITE_LIVE_CHECKOUT_ENABLED:'true',SUPABASE_URL:'https://fixture.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',CASHFREE_APP_ID:'fixture',CASHFREE_SECRET_KEY:'fixture'};
 const ctx={...origins,...durable,...legacy,Response,Request,AbortSignal,Date,JSON,Math,Number,String,Object,console,Deno:{env:{get:k=>env[k]},serve:fn=>handle=fn},createClient:()=>{clients++;return {auth:{getUser:async()=>({data:{user:null},error:{message:'fixture invalid'}})}}},fetch:async()=>{network++;throw Error('No provider calls allowed')}};
 vm.createContext(ctx);vm.runInContext(stripTypeScriptTypes(fs.readFileSync('supabase/functions/'+path+'/index.ts','utf8').replace(/^import .*;\s*$/gm,''),{mode:'strip'}),ctx);
 return {send:(origin,method='POST',authenticated=true)=>{const headers={'content-type':'application/json',...(origin?{origin}:{}),...(authenticated?{authorization:'Bearer fixture'}:{})};return handle(new Request('https://fixture.invalid',{method,headers,...(method==='POST'?{body:JSON.stringify({action:'readiness'})}:{})}));},counts:()=>({clients,network})};
}
for(const path of paths){
 test(path+' configured Pages origin remains payment-disabled until durable guard is enabled',async()=>{
  const x=fixture(path,undefined);const r=await x.send(canonical);
  assert.equal(r.status,503);assert.equal((await r.json()).status,'payment_check_required');assert.deepEqual(x.counts(),{clients:0,network:0});
 });
 test(path+' exact origin and authentication remain enforced with the guard enabled',async()=>{
  const x=fixture(path,'true');assert.equal((await x.send('https://other.pages.dev')).status,403);assert.equal((await x.send(canonical,'OPTIONS')).status,204);assert.equal((await x.send(canonical,'POST',false)).status,401);assert.deepEqual(x.counts(),{clients:0,network:0});
 });
 test(path+' legacy origin keeps its existing authenticated path during website hold',async()=>{
  const x=fixture(path,undefined);assert.equal((await x.send(origins.LEGACY_ORIGIN)).status,401);assert.deepEqual(x.counts(),{clients:1,network:0});
 });
}
