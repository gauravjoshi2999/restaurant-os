'use strict';
// Isolated G07 host-neutral server candidate. No listener, deployment or production call.
const {createHash}=require('node:crypto');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const FLAGS=['hostingApproved','recoveryApproved','v1ReleaseApproved','g06Accepted','indexingApproved'];
const DISABLED=Object.freeze({});
const TYPES=['hotel','restaurant','hybrid'];
const text=(v,n)=>typeof v==='string'&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v);
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const json=v=>JSON.stringify(v).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
function projection(r,id){
 if(!r||!UUID.test(id)||r.property_id!==id||!TYPES.includes(r.type)||!text(r.name,120)||!r.name.trim()||!text(r.description,500)||!text(r.area,120)||typeof r.business_phone!=='string'||!(/^(?:\+?[0-9]{10,15})?$/.test(r.business_phone))||(r.type==='hotel'?r.outlet_id!==null:typeof r.outlet_id!=='string'||!UUID.test(r.outlet_id)))return null;
 return {property_id:id,type:r.type,name:r.name,description:r.description,area:r.area,business_phone:r.business_phone,outlet_id:r.outlet_id};
}
function digest(p){return createHash('sha256').update(JSON.stringify(p)).digest('hex');}
// Minimum quality filter, NOT proof of original/accurate content: human review of exact digest also required.
function useful(p){return p.description.trim().length>=60&&p.area.trim().length>=3&&!!(p.business_phone||p.outlet_id);}
function config(raw=DISABLED){
 if(!FLAGS.every(k=>raw[k]===true))return null;
 let u;try{u=new URL(raw.origin);}catch{return null;}
 if(u.protocol!=='https:'||u.origin!==raw.origin||u.username||u.password||u.port||u.hostname==='github.io'||u.hostname.endsWith('.github.io')||!/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\/$|^\/$/.test(raw.basePath||''))return null;
 if(!Array.isArray(raw.reviewed)||raw.reviewed.length>25)return null;
 const approved=new Map();for(const r of raw.reviewed){if(!r||typeof r.id!=='string'||!UUID.test(r.id)||typeof r.digest!=='string'||!/^[a-f0-9]{64}$/.test(r.digest)||approved.has(r.id))return null;approved.set(r.id,r.digest);}
 return {origin:u.origin,base:raw.basePath,approved};
}
function headers(index=false,type='text/html; charset=utf-8'){
 return {'Content-Type':type,'Cache-Control':'no-store, max-age=0','X-Robots-Tag':index?'index, follow':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
}
function reply(status,body,index=false,type){return {status,headers:headers(index,type),body};}
function unavailable(status){return reply(status,'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Business website unavailable | BITE</title><h1>Business website unavailable</h1><p>Check the link or try again later.</p></html>');}
function canonical(c,id){return c.origin+c.base+'growth/property.html?property='+id;}
function indexable(c,p){return useful(p)&&c.approved.get(p.property_id)===digest(p);}
function render(c,p,index){
 const url=canonical(c,p.property_id),name=esc(p.name),desc=esc(p.description),area=esc(p.area),phone=esc(p.business_phone),title=name+' | BITE';
 // WebPage only: G06 has no complete verified PostalAddress; no LocalBusiness rich-result claim.
 const metadata=index?'<script type="application/ld+json">'+json({'@context':'https://schema.org','@type':'WebPage',name:p.name,description:p.description,url})+'</script>':'';
 const links=p.outlet_id?'<section><h2>Restaurant</h2><p>See the current public menu and ordering conditions.</p><a href="'+esc(c.base+'menu-qr.html?restaurant='+p.outlet_id)+'">View menu</a> <a href="'+esc(c.base+'customer.html?direct=1&restaurant='+p.outlet_id)+'">Open customer website</a></section>':'';
 const stay=p.type!=='restaurant'?'<section><h2>Stay enquiry</h2><p>Contact the property to confirm rates and availability. This is not a booking confirmation.</p></section>':'';
 const contact=p.business_phone?'<p><a href="tel:'+phone+'">'+phone+'</a></p>':'';
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="'+(index?'index,follow':'noindex,nofollow')+'"><meta name="referrer" content="no-referrer"><title>'+title+'</title><meta name="description" content="'+desc+'"><link rel="canonical" href="'+esc(url)+'">'+metadata+'<style>body{font:16px/1.6 system-ui,sans-serif;color:#17283a;margin:auto;padding:16px;max-width:760px;overflow-wrap:anywhere}header{color:#b84215;font-weight:800}section{border-top:1px solid #ddd;margin-top:16px;padding-top:12px}a{color:#9a3412;display:inline-block;padding:6px}h1{line-height:1.2}</style></head><body><header>BITE · Eat. Repeat.</header><main><h1>'+name+'</h1><p>'+desc+'</p><p>'+area+'</p>'+contact+stay+links+'</main><footer><p>Public business information only.</p></footer></body></html>';
}
const xml=urls=>'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(u=>'<url><loc>'+esc(u)+'</loc></url>').join('')+'</urlset>\n';
function createEngine(raw=DISABLED,readSite){
 const c=config(raw);const ready=!!c&&typeof readSite==='function';
 async function get(id){const r=await readSite(id);if(r===null)return null;const p=projection(r,id);if(!p)throw Error('invalid public response');return p;}
 async function handle(target,method='GET'){
  const finish=r=>method==='HEAD'?{...r,body:''}:r;
  if(!['GET','HEAD'].includes(method))return {...unavailable(405),headers:{...headers(),Allow:'GET, HEAD'}};
  if(!ready)return finish(unavailable(503));
  if(typeof target!=='string'||target.length>512||!target.startsWith('/')||target.startsWith('//'))return finish(unavailable(404));
  if(target===c.base+'growth/sitemap.xml'){
   try{const urls=[];for(const id of [...c.approved.keys()].sort()){const p=await get(id);if(p&&indexable(c,p))urls.push(canonical(c,id));}return finish(reply(200,xml(urls),false,'application/xml; charset=utf-8'));}catch{return finish(unavailable(503));}
  }
  // Only the stable G06 property route is accepted. No private/alias/UTM-generated pages.
  const prefix=c.base+'growth/property.html?property=';
  if(!target.startsWith(prefix))return finish(unavailable(404));
  const id=target.slice(prefix.length);if(!UUID.test(id))return finish(unavailable(404));
  try{const p=await get(id);if(!p)return finish(unavailable(404));const index=indexable(c,p);return finish(reply(200,render(c,p,index),index));}catch{return finish(unavailable(503));}
 }
 return Object.freeze({handle,ready,robots:()=>ready?'User-agent: *\nSitemap: '+c.origin+c.base+'growth/sitemap.xml\n':null});
}
// A host must inject only its existing public publishable key; no service credentials.
function publicReader({key,fetcher=globalThis.fetch}={}){
 if(typeof key!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)||typeof fetcher!=='function')throw Error('publishable key required');
 return async id=>{if(!UUID.test(id))throw Error('invalid property');const r=await fetcher('https://wedbgpybbgsszcmffoha.supabase.co/rest/v1/rpc/bite_growth_site_public_v1',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_property:id}),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('public read unavailable');return r.json();};
}
module.exports={createEngine,publicReader,projection,digest,useful};
