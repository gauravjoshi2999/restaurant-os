'use strict';
// Loopback only: synthetic public source, no Supabase or external network.
const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {createEngine,digest,projection}=require('../growth/server/seo-engine.cjs');
const id='11111111-1111-4111-8111-111111111111';
const sample={property_id:id,type:'hotel',name:'Fictional Inn',description:'A fictional sample of owner-reviewed public business information and contact details.',area:'Sample area',business_phone:'+919876543210',outlet_id:null};
const config={hostingApproved:true,recoveryApproved:true,v1ReleaseApproved:true,g06Accepted:true,indexingApproved:true,origin:'https://example.invalid',basePath:'/',reviewed:[{id,digest:digest(projection(sample,id))}]};
const site='/growth/property.html?property='+id;
const sitemap='/growth/sitemap.xml';
test('real loopback HTTP: headers, canonical, sitemap, withdrawal and backend failure',async t=>{
 let state=sample;const e=createEngine(config,async()=>{if(state==='offline')throw Error('offline');return state;});
 const s=http.createServer(async(req,res)=>{const r=await e.handle(req.url,req.method);res.writeHead(r.status,r.headers);res.end(r.body);});
 await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve);});
 t.after(()=>new Promise(resolve=>s.close(resolve)));
 const base='http://127.0.0.1:'+s.address().port;
 const r=await fetch(base+site);assert.equal(r.status,200);assert.equal(r.headers.get('x-robots-tag'),'index, follow');assert.match(r.headers.get('cache-control'),/no-store/);assert.match(await r.text(),/https:\/\/example.invalid\/growth\/property.html\?property=/);
 const m=await fetch(base+sitemap);assert.equal(m.status,200);assert.match(m.headers.get('content-type'),/application\/xml/);assert.match(await m.text(),new RegExp(id));
 const h=await fetch(base+site,{method:'HEAD'});assert.equal(h.status,200);assert.equal(await h.text(),'');
 state=null;const gone=await fetch(base+site);assert.equal(gone.status,404);assert.equal(gone.headers.get('x-robots-tag'),'noindex, nofollow');assert.doesNotMatch(await gone.text(),/Fictional Inn/);assert.doesNotMatch(await (await fetch(base+sitemap)).text(),new RegExp(id));
 state='offline';const bad=await fetch(base+sitemap);assert.equal(bad.status,503);assert.equal(bad.headers.get('x-robots-tag'),'noindex, nofollow');assert.doesNotMatch(await bad.text(),/<loc>/);
});
