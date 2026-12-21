'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),vm=require('node:vm');
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../website/owner-entry/service-entry.js'),'utf8');
function entry(suffix){
 const location=new URL('/restaurant-os/customer'+suffix,'https://example.invalid');
 let next;location.replace=value=>{next=value};
 vm.runInNewContext(source,{URLSearchParams,URL,location,document:{documentElement:{classList:{add(){}}}}});
 return next;
}
const id='00000000-0000-4000-8000-000000000001',token='a'.repeat(64);
test('retire public discovery and stay search, including mixed private routes',()=>{
 for(const suffix of ['','?bite_app=customer','?restaurant='+id,'?direct=1','#food','#stays','#stay=invalid','#room='+token+'&stay='+token,'?v=old'])assert.equal(entry(suffix),'/');
});
test('issued Smart Room links stay on origin and discard unrelated queries',()=>{
 for(const fragment of ['#room='+token,'#room-entry='+id])assert.equal(entry('?ignored=yes'+fragment),'https://example.invalid/restaurant-os/room-guest.html'+fragment);
});
test('issued guest folios, scoped restaurant links and outstanding provider returns remain functional',()=>{
 for(const suffix of ['#guest-bill','#stay='+token,'?direct=1&restaurant='+id,'?cashfree_return=1&order_id=old','?live_checkout_return=old','?code=old','#error=access_denied','#access_token=a&refresh_token=b'])assert.equal(entry(suffix),undefined);
});
