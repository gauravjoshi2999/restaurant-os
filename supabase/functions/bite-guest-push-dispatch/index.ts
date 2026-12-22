// Standalone candidate. Keep gateway JWT verification ON. Independently require
// the high-entropy dispatcher secret, no public CORS and no anonymous execution.
const b64 = (value: Uint8Array) => btoa(String.fromCharCode(...value))
  .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const unb64 = (value: string) => Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")
  .padEnd(Math.ceil(value.length / 4) * 4, "=")), c => c.charCodeAt(0));
const enc = new TextEncoder();
const allowedOrigins = new Set(["https://fcm.googleapis.com", "https://updates.push.services.mozilla.com", "https://web.push.apple.com"]);
const json = (value: object, status = 200) => Response.json(value, {status,headers:{"Cache-Control":"no-store"}});
async function authorized(provided: string, expected: string) {
  if (expected.length < 32 || provided.length !== expected.length || provided.length > 512) return false;
  const a = new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(provided)));
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(expected)));
  let mismatch = 0;for(let i=0;i<a.length;i++)mismatch|=a[i]^b[i];return mismatch===0;
}
function safeEndpoint(value: string) {
  if(typeof value!=="string"||value.length>2048||!/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com)\/[A-Za-z0-9_~/+=.:%-]+$/.test(value)||value.includes(".."))return null;
  try {const url=new URL(value);return allowedOrigins.has(url.origin)&&!url.username&&!url.password&&!url.search&&!url.hash?url:null;} catch {return null;}
}
Deno.serve(async (request) => {
  if(request.method!=="POST")return json({error:"Method not allowed"},405);
  const secret=Deno.env.get("BITE_GUEST_PUSH_DISPATCH_SECRET")||"";
  if(!await authorized(request.headers.get("x-bite-dispatch-secret")||"",secret))return json({error:"Unauthorized"},401);
  const publicKey=Deno.env.get("BITE_GUEST_PUSH_VAPID_PUBLIC")||"";
  const privateKey=Deno.env.get("BITE_GUEST_PUSH_VAPID_PRIVATE_PKCS8")||"";
  const base=Deno.env.get("SUPABASE_URL")||"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
  if(!/^[A-Za-z0-9_-]{87}$/.test(publicKey)||!privateKey||!base||!service)return json({error:"Unavailable"},503);
  let signingKey:CryptoKey;
  try{signingKey=await crypto.subtle.importKey("pkcs8",unb64(privateKey),{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
    const verifyKey=await crypto.subtle.importKey("raw",unb64(publicKey),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    const proof=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},signingKey,enc.encode("bite-guest-push-key-check"));
    if(!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},verifyKey,proof,enc.encode("bite-guest-push-key-check")))throw Error();
  }catch{return json({error:"Unavailable"},503);}
  async function rpc(name:string,args:object) {
    const response=await fetch(base+"/rest/v1/rpc/"+name,{method:"POST",headers:{apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json"},body:JSON.stringify(args),redirect:"error",signal:AbortSignal.timeout(5000)});
    if(!response.ok)throw Error("Dispatcher RPC failed");return response.json();
  }
  const jwtCache=new Map<string,string>();
  async function vapid(origin:string){
    const cached=jwtCache.get(origin);if(cached)return cached;
    const unsigned=b64(enc.encode(JSON.stringify({typ:"JWT",alg:"ES256"})))+"."+b64(enc.encode(JSON.stringify({aud:origin,exp:Math.floor(Date.now()/1000)+3600,sub:"https://biteos.pages.dev"})));
    const sig=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},signingKey,enc.encode(unsigned));
    const value="vapid t="+unsigned+"."+b64(new Uint8Array(sig))+", k="+publicKey;jwtCache.set(origin,value);return value;
  }
  try{
    const rows=await rpc("bite_guest_push_claim_v1",{p_key:publicKey});
    if(!Array.isArray(rows)||rows.length>20)throw Error("Invalid batch");
    let sent=0,failed=0;
    // Bounded parallel fanout; no more than 20 provider requests per invocation.
    for(let i=0;i<rows.length;i+=5)await Promise.all(rows.slice(i,i+5).map(async (row)=>{
      let result="retry";
      try{
        const url=safeEndpoint(row.endpoint);
        if(!url)result="gone";
        else{
          const response=await fetch(url.href,{method:"POST",headers:{Authorization:await vapid(url.origin),TTL:"90",Urgency:"normal"},body:new Uint8Array(),redirect:"error",signal:AbortSignal.timeout(5000)});
          if(response.ok)result="sent";else if(response.status===404||response.status===410)result="gone";
          await response.body?.cancel().catch(()=>{});
        }
      }catch{/* lease permits at most three attempts */}
      try{await rpc("bite_guest_push_finish_v1",{p_id:row.id,p_attempt:row.attempt,p_result:result});}catch{failed++;return;}
      if(result==="sent")sent++;else failed++;
    }));
    return json({sent,failed});
  }catch{return json({error:"Dispatch unavailable"},503);}
});
