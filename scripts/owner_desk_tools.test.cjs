'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict'),test=require('node:test');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const fixture=JSON.parse(read('scripts/fixtures/owner_pro_restaurant_data.json'));
const harnessSource=read('scripts/owner_pro_restaurant.test.cjs');
const harness=new Function('require','__dirname',harnessSource.slice(0,harnessSource.indexOf("test('actual loader"))+';return harness;')(require,__dirname);
async function boot(){
 const h=harness();await h.resource.load(h.scope);const A=h.A;A.ready=()=>true;A.allowed=()=>true;A.view='new-bill';const R=A.s.restaurant;
 await A.startPOS({channel:'takeaway'});A.view='new-bill';return{...h,R};
}
test('25 POS keyboard is unique, channel-bound and read-only until dispatched',async()=>{
 const {A,R}=await boot(),p=R.menu[0];p.name='Paneer';p.available=true;p.channels.pos=true;R.filters.posSearch='पनीर';
 assert.equal(A.posEnter('पनीर'),p.id);assert.equal(A.posEnter('rice'),undefined);p.available=false;assert.equal(A.posEnter('paneer'),undefined);
 p.available=true;p.channels.pos=false;assert.equal(A.posEnter('paneer'),undefined);assert.equal(R.draft.lines.length,0)
});
test('30/31 saved channels survive review, new dish private by default',async()=>{
 const {A,R}=await boot();const before=JSON.stringify(R.menu);A.view='menu';assert(A.routes.menu.render().includes('bite-review'));assert.equal(before,JSON.stringify(R.menu));
 A.view='menu-item';A.p={};const html=A.routes['menu-item'].render();assert(html.includes('data-dish-sample'));
 for(const ch of ['room','qr','online'])assert(!new RegExp('name="channel_'+ch+'"[^>]*checked').test(html));
});
test('22 kitchen mode has no duplicate order command',async()=>{
 const {A,R,calls}=await boot();A.view='orders';const count=calls.length;
 A.actions['r-kitchen']({});assert(A.routes.orders.render().includes('bite-kitchen'));assert.equal(calls.length,count);assert(R.kitchen);
});
test('34 QR comparison reports unavailable for invalid or truncated data',async()=>{
 const {A,R,setRPC}=await boot();A.view='qr-menu';setRPC(async name=>name==='bite_public_menu_v1'?{items:[{id:'bad',price:null}]}:undefined);
 await A.actions['r-verify-qr']({});assert(R.qrAudit?.error);
});
