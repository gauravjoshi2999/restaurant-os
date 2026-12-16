'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
// Execute the actual upload helper, using synthetic bytes, real SHA-256,
// and mocked scope/storage. No database, credentials or network calls.
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-operations.js'),'utf8');
const start=source.indexOf('  async function uploadReceipt(file){'),end=source.indexOf('\n  async function execute(',start);
assert(start>=0&&end>start,'receipt helper source boundary');
const method=source.slice(start,end),bytes=new TextEncoder().encode('synthetic receipt');
function setup(changeAt='',kind='property',providerError=null){
 let state={propertyId:'property-a',userId:'actor-a',key:'scope-a',version:1};
 const uploads=[];
 let bucketCalls=0;
 const change=()=>{if(kind==='property')state={...state,propertyId:'property-b',key:'scope-b'};else if(kind==='permission')state={...state,key:'revoked-permission'};else state={...state,version:2};};
 const A={scope:()=>({...state}),assertCurrent(s){if(s.key!==state.key||s.version!==state.version)throw Error('stale scope');},ctx:{sb:{storage:{from(name){bucketCalls++;assert.equal(name,'bite-owner-receipts');return {async upload(p,file,opts){uploads.push({p,file,opts});if(changeAt==='upload')change();return {error:providerError};}};}}}}};
 const crypto={subtle:{async digest(...args){const result=await webcrypto.subtle.digest(...args);if(changeAt==='digest')change();return result;}}};
 const upload=vm.runInNewContext('('+method.trim()+')',{A,crypto,Uint8Array});
 const file={size:bytes.length,type:'application/pdf',name:'synthetic.pdf',async arrayBuffer(){if(changeAt==='read')change();return bytes.buffer;}};
 return {upload,file,uploads,buckets:()=>bucketCalls};
}
test('P005/P126 current receipt upload preserves scoped hash and no overwrite',async()=>{
 const h=setup(),r=await h.upload(h.file),hash=createHash('sha256').update(bytes).digest('hex');
 assert.equal(r.path,'property-a/actor-a/'+hash+'.pdf');assert.equal(r.name,'synthetic.pdf');assert.equal(h.buckets(),1);assert.equal(h.uploads.length,1);assert.equal(h.uploads[0].opts.upsert,false);
});
for(const [when,kind] of [['read','property'],['digest','permission'],['digest','generation']])test('P005/P126 scope '+kind+' change during '+when+' prevents private receipt upload',async()=>{
 const h=setup(when,kind);await assert.rejects(()=>h.upload(h.file),/stale scope/);assert.equal(h.buckets(),0);assert.equal(h.uploads.length,0);
});
test('P005/P126 stale scope after provider response cannot attach receipt',async()=>{const h=setup('upload');await assert.rejects(()=>h.upload(h.file),/stale scope/);assert.equal(h.uploads.length,1);});
test('P005/P126 no file and invalid receipt do not reach storage',async()=>{const h=setup();assert.equal(await h.upload(null),null);await assert.rejects(()=>h.upload({...h.file,type:'text/html'}));await assert.rejects(()=>h.upload({...h.file,size:2097153}));assert.equal(h.buckets(),0);});
test('P005/P126 existing same-hash receipt can be reused',async()=>{const h=setup('','property',Error('Object already exists'));assert.equal((await h.upload(h.file)).name,'synthetic.pdf');assert.equal(h.uploads.length,1);});
test('P005/P126 provider failure is not reported as saved receipt',async()=>{const err=Error('Synthetic provider failure'),h=setup('','property',err);await assert.rejects(()=>h.upload(h.file),/Synthetic provider failure/);});
