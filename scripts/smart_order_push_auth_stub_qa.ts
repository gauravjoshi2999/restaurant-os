// Exact current Edge handler bodies, native local Auth/PostgREST and a stubbed
// Google transport. No real Firebase credentials, tokens, orders or payments.
import assert from "node:assert/strict";
assert.equal(Deno.env.get("GITHUB_ACTIONS"),"true");
assert.equal(Deno.env.get("BITE_OWNER_PRO_DISPOSABLE"),"1");
assert.equal(Deno.env.get("BITE_OWNER_PRO_EGRESS_BLOCKED"),"1");
const cfg=JSON.parse(await Deno.readTextFile(Deno.args[0]));
assert.equal(cfg.API_URL,"http://127.0.0.1:54321");
assert.equal(new URL(cfg.DB_URL).hostname,"127.0.0.1");
assert.equal(new URL(cfg.DB_URL).port,"54322");
assert.ok(cfg.ANON_KEY&&cfg.SERVICE_ROLE_KEY&&cfg.ANON_KEY!==cfg.SERVICE_ROLE_KEY);
const project="synthetic-bite-fcm-qa",origin="https://gauravjoshi2999.github.io";
const oauth=[],messages=[],otherEgress=[],background=[];
const originalFetch=globalThis.fetch.bind(globalThis);
function decode64url(s){return Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));}
const ephemeral=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
const der=new Uint8Array(await crypto.subtle.exportKey("pkcs8",ephemeral.privateKey));
const pem="-----BEGIN PRIVATE KEY-----\n"+btoa(String.fromCharCode(...der))+"\n-----END PRIVATE KEY-----";
const fakeAccount={project_id:project,client_email:"synthetic@example.invalid",private_key:pem};
for(const [k,v] of Object.entries({SUPABASE_URL:cfg.API_URL,SUPABASE_ANON_KEY:cfg.ANON_KEY,SUPABASE_SERVICE_ROLE_KEY:cfg.SERVICE_ROLE_KEY,FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify(fakeAccount)}))Deno.env.set(k,v);
globalThis.fetch=async(input,init)=>{
 const req=new Request(input,init),u=new URL(req.url);
 if(u.origin===cfg.API_URL)return originalFetch(req,{redirect:"error"});
 if(u.href==="https://oauth2.googleapis.com/token"){
  const form=new URLSearchParams(await req.text()),jwt=form.get("assertion")||"",parts=jwt.split(".");
  assert.equal(req.method,"POST");assert.equal(parts.length,3);
  assert.equal(form.get("grant_type"),"urn:ietf:params:oauth:grant-type:jwt-bearer");
  assert.equal(await crypto.subtle.verify("RSASSA-PKCS1-v1_5",ephemeral.publicKey,decode64url(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1])),true);
  const claims=JSON.parse(new TextDecoder().decode(decode64url(parts[1])));
  assert.equal(claims.iss,fakeAccount.client_email);assert.equal(claims.aud,u.href);assert.equal(claims.scope,"https://www.googleapis.com/auth/firebase.messaging");
  oauth.push(true);
  return Response.json({access_token:"synthetic-fcm-access-not-a-provider-token"});
 }
 if(u.href==="https://fcm.googleapis.com/v1/projects/"+project+"/messages:send"){
  assert.equal(req.method,"POST");assert.equal(req.headers.get("authorization"),"Bearer synthetic-fcm-access-not-a-provider-token");
  messages.push(await req.json());return Response.json({name:"synthetic-provider-stub"});
 }
 otherEgress.push(u.origin);throw Error("Unexpected external fetch denied");
};
globalThis.EdgeRuntime={waitUntil(p){background.push(p);}};
const {createClient}=await import("npm:@supabase/supabase-js@2.95.0");
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(cfg.API_URL,cfg.SERVICE_ROLE_KEY,opts);
function ok(result,label){assert.equal(result.error,null,label+" "+(result.error?.code||""));return result.data;}
async function account(){
 const email="smart-push-"+crypto.randomUUID()+"@example.invalid",password=crypto.randomUUID()+"Aa9!";
 const u=ok(await admin.auth.admin.createUser({email,password,email_confirm:true}),"native account").user;
 const client=createClient(cfg.API_URL,cfg.ANON_KEY,opts);
 const session=ok(await client.auth.signInWithPassword({email,password}),"native password auth").session;
 assert.equal(session.user.id,u.id);return {id:u.id,token:session.access_token,client};
}
const owner=await account(),other=await account(),staff=await account(),outsider=await account();
const rid=crypto.randomUUID(),rid2=crypto.randomUUID();
ok(await admin.from("restaurants").insert([{id:rid,name:"Synthetic push A",city:"QA",created_by:owner.id},{id:rid2,name:"Synthetic push B",city:"QA",created_by:other.id}]),"synthetic restaurants");
// Native restaurant_creator_membership trigger already creates each owner.
// Do not reinsert/update the protected owner assignment through a service-role
// upsert. Only add the synthetic staff row and verify the canonical mapping.
ok(await admin.from("restaurant_members").insert({restaurant_id:rid,user_id:staff.id,role:"staff"}),"synthetic staff assignment");
const mappings=ok(await admin.from("restaurant_members").select("restaurant_id,user_id,role"),"creator membership trigger");
assert.equal(mappings.length,3);
assert.ok(mappings.some(x=>x.restaurant_id===rid&&x.user_id===owner.id&&x.role==="owner"));
assert.ok(mappings.some(x=>x.restaurant_id===rid2&&x.user_id===other.id&&x.role==="owner"));
assert.ok(mappings.some(x=>x.restaurant_id===rid&&x.user_id===staff.id&&x.role==="staff"));
const counts=async()=>{const out={};for(const t of ["orders","order_financials","bite_owner_push_events"]){const r=await admin.from(t).select("id",{count:"exact",head:true});if(r.error){const q=await admin.from(t).select("order_id",{count:"exact",head:true});assert.equal(q.error,null,t);out[t]=q.count;}else out[t]=r.count;}return out;};
const before=await counts();
const realServe=Deno.serve;
let captured;
async function handler(path){
 captured=null;
 // Preserve the actual handler code; intercept only Deno.serve's listener setup.
 Object.defineProperty(Deno,"serve",{configurable:true,writable:true,value:(fn)=>{assert.equal(typeof fn,"function");captured=fn;return {};}});
 try{await import(new URL(path,import.meta.url).href);assert.equal(typeof captured,"function");return captured;}
 finally{Object.defineProperty(Deno,"serve",{configurable:true,writable:true,value:realServe});}
}
const register=await handler("../supabase/functions/bite-owner-push-register/index.ts");
const test=await handler("../supabase/functions/bite-owner-push-test/index.ts");
async function request(fn,actor,body,want,{requestOrigin=origin,method="POST"}={}){
 const h={"content-type":"application/json","origin":requestOrigin};
 if(actor)h.authorization="Bearer "+actor.token;
 const res=await fn(new Request("http://127.0.0.1/edge",{method,headers:h,...(method==="POST"?{body:JSON.stringify(body)}:{})}));
 const data=await res.json();assert.equal(res.status,want,"Unexpected response status "+res.status+" expected "+want+" / "+(data.code||data.error||""));
 return data;
}
const a="synthetic-a-"+crypto.randomUUID()+"-not-an-fcm-token",b="synthetic-b-"+crypto.randomUUID()+"-not-an-fcm-token";
const reg={restaurant_id:rid,fcm_token:a,supports_order_actions:true};
await request(register,null,reg,401);
await request(register,{token:"invalid-session"},reg,401);
await request(register,owner,reg,403,{requestOrigin:"https://example.invalid"});
await request(register,staff,reg,403);await request(register,outsider,reg,403);await request(register,other,reg,403);
console.log("PASS native Auth denies anonymous, invalid session, foreign origin and wrong owner registration");
assert.equal((await request(register,owner,reg,200)).registered,true);
await request(register,owner,reg,200);
await request(register,other,{restaurant_id:rid2,fcm_token:b},200);
const devices=ok(await admin.from("bite_owner_push_devices").select("restaurant_id,user_id,enabled,supports_order_actions"),"private device inspection");
assert.equal(devices.length,2);assert.ok(devices.some(x=>x.user_id===owner.id&&x.restaurant_id===rid&&x.supports_order_actions&&x.enabled));
assert.ok(devices.some(x=>x.user_id===other.id&&x.restaurant_id===rid2&&x.enabled));
const direct=await owner.client.from("bite_owner_push_devices").select("fcm_token");
assert.ok(direct.error||direct.data?.length===0,"No direct token visibility allowed");
console.log("PASS exact owner registration replay and private device table isolation");
await request(test,null,{restaurant_id:rid},401);await request(test,other,{restaurant_id:rid},403);await request(test,staff,{restaurant_id:rid},403);
assert.equal(oauth.length,0);assert.equal(messages.length,0);
console.log("PASS unauthorized test requests cannot reach even the stub provider");
const sent=await request(test,owner,{restaurant_id:rid},200);
assert.deepEqual(sent,{scheduled:true,delay_seconds:8,device_count:1});
const cool=await request(test,owner,{restaurant_id:rid},429);
assert.equal(cool.code,"test_cooldown");assert.ok(cool.retry_after_seconds>=1&&cool.retry_after_seconds<=60);
await Promise.all(background);
assert.equal(messages.length,1);
const m=messages[0].message;
assert.equal(m.token,a);assert.equal(m.data.restaurant_id,rid);assert.equal(m.data.event_type,"bite_push_test");
assert.equal(m.android.notification.channel_id,"bite_owner_new_orders_v1");
assert.equal(m.android.notification.tag,"bite-test");
assert.equal(m.data.order_id,undefined);assert.equal(m.notification.title,"Bite test notification");
console.log("PASS owner-scoped test, cooldown, real ephemeral OAuth signature and corrected Android channel in stub payload");
await request(register,owner,{...reg,action:"unregister"},200);
const remaining=ok(await admin.from("bite_owner_push_devices").select("restaurant_id,user_id"),"remaining devices");
assert.deepEqual(remaining,[{restaurant_id:rid2,user_id:other.id}]);
const absent=await request(test,owner,{restaurant_id:rid},409);assert.equal(absent.code,"no_device");
assert.equal(messages.length,1);
assert.deepEqual(await counts(),before);
assert.deepEqual(otherEgress,[]);
console.log("PASS unregister leaves other tenant untouched and no orders, payments or outbox changes");
console.log("SMART_PUSH_AUTH_STUB_5_PASS");
