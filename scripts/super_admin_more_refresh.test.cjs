'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const raw=fs.readFileSync(process.env.BITE_TEST_SOURCE||path.join(__dirname,'../assets/super-admin-workspace.js'),'utf8');
const start=raw.indexOf(' async function open(id){');
const end=raw.indexOf(' async function sourceCount(',start);
assert(start>=0,'Super Admin open handler missing');
const method=raw.slice(start,end<0?raw.length:end);
function fixture({opened=true,authenticated=true,route='overview'}={}){
 const menu={open:opened},calls=[];
 const ctx={authorized:()=>authenticated,allowed:()=>['overview','orders','customers'],ctx:{getAccess:()=>({role:'super_admin'})},refreshTimer:null,clearTimeout(){},mount(){},current:route,selectNav(){},$:id=>{assert.equal(id,'saMore');return menu;},offset:5,filter:'all',search:'',restaurantFilter:'',detail:null,document:{querySelectorAll:()=>[]},custom:new Set(['overview','orders']),serial:0,home:async()=>calls.push('overview'),listing:async()=>calls.push('orders'),valid:()=>true,failed:(_id,error)=>{throw error;}};
 vm.createContext(ctx);vm.runInContext(method,ctx);
 return{menu,calls,ctx,open:id=>ctx.open(id)};
}
test('Super Admin same-route refresh preserves an opened More menu',async()=>{const t=fixture();await t.open('overview');assert.equal(t.menu.open,true);assert.deepEqual(t.calls,['overview']);});
test('Super Admin refresh preserves an intentionally closed More menu',async()=>{const t=fixture({opened:false});await t.open('overview');assert.equal(t.menu.open,false);assert.deepEqual(t.calls,['overview']);});
test('Super Admin actual route change closes More and clears list state',async()=>{const t=fixture();await t.open('orders');assert.equal(t.menu.open,false);assert.equal(t.ctx.current,'orders');assert.equal(t.ctx.offset,0);assert.deepEqual(t.calls,['orders']);});
test('Super Admin same-route refresh of legacy page does not close the current More menu',async()=>{const t=fixture({route:'customers'});await t.open('customers');assert.equal(t.menu.open,true);assert.equal(t.calls.length,0);});
test('Super Admin unauthorized or unsupported route cannot open records or change More',async()=>{for(const opts of [{authenticated:false},{}]){const t=fixture(opts);await t.open(opts.authenticated===false?'overview':'private');assert.equal(t.menu.open,true);assert.equal(t.calls.length,0);}});
