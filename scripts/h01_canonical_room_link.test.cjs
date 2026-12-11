'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const api=require('../assets/room-qr-entry.js');
const oldSource=fs.readFileSync(process.argv[2] || process.env.H01_BASE_FILE,'utf8');
const ctx={module:{exports:{}},URL,URLSearchParams};
vm.runInNewContext(oldSource,ctx);
const old=ctx.module.exports;
const room='10000000-0000-4000-8000-000000000001',token='a'.repeat(64);
const origin='https://example.pages.dev', root=origin+'/restaurant-os/', base=root+'room-guest#room-entry='+room;
test('reproduce canonical Pages URL rejection on exact old source; corrected accepts both canonical route names',()=>{
 for(const name of ['room-guest','customer']){
  const link=root+name+'#room='+token;
  assert.equal(old.privateToken(link,base),null);
  assert.equal(api.privateToken(link,base),token);
 }
});
test('canonical URLs at root and nested path accept old .html and new extensionless aliases without changing fragment',()=>{
 for(const prefix of [origin+'/',root]){
  for(const page of ['room-guest','room-guest.html','customer','customer.html']){
   for(const caller of ['room-guest','room-guest.html']){
    assert.equal(api.privateToken(prefix+page+'#room='+token,prefix+caller),token);
   }
  }
 }
});
test('migration adds no cross-origin, sibling-path, query, credential, or trailing slash access',()=>{
 for(const url of [
 'https://other.pages.dev/restaurant-os/room-guest#room='+token,
 'http://example.pages.dev/restaurant-os/room-guest#room='+token,
 'https://user:pass@example.pages.dev/restaurant-os/room-guest#room='+token,
 origin+'/room-guest#room='+token,
 root+'other/room-guest#room='+token,
 root+'room-guest/?x=1#room='+token,
 root+'room-guest?x=1#room='+token,
 root+'room-guest/#room='+token,
 root+'room-guest-extra#room='+token
 ])assert.equal(api.privateToken(url,base),null,url.split('#')[0]);
});
test('canonical path still rejects printed room identities, duplicated or malformed private fragments',()=>{
 for(const hash of ['room-entry='+room,'room='+token+'&room='+token,'room='+token+'&x=1','room='+token.toUpperCase(),'room=short','', 'room='+token+'&room-entry='+room]){
  assert.equal(api.privateToken(root+'room-guest#'+hash,base),null);
 }
});
test('legacy printed QR payload and stay verification implementation unchanged',()=>{
 for(const host of ['https://gauravjoshi2999.github.io/restaurant-os/','https://example.pages.dev/restaurant-os/']){
  assert.equal(api.roomUrl(host+'room-qr-card.html',room),old.roomUrl(host+'room-qr-card.html',room));
  assert.equal(api.roomUrl(host+'room-qr-card.html',room),host+'room-guest.html#room-entry='+room);
 }
 for(const name of ['roomUrl','parseRoute','verifyEntry'])assert.equal(String(api[name]),String(old[name]));
 assert.equal(api.privateToken(token,base),old.privateToken(token,base));
});
