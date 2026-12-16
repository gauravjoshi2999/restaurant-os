'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),vm=require('node:vm');
const input=require('node:path').join(__dirname,'../assets/owner-pro-restaurant.js');
const full=fs.readFileSync(input,'utf8');
const section=full.match(/\/\/ BEGIN BITE ORDER CLOCK\n([\s\S]*?)\/\/ END BITE ORDER CLOCK/);
assert.ok(section,'exact embedded clock source must exist');
const start=Date.parse('2026-12-10T07:00:00Z');
function setup(){
 let id=0;const tasks=new Map(),scope={key:'one'},nodes=[];
 const R={loaded:true,scopeKey:'one',orders:[]};
 const A={view:'orders',scope:()=>scope,current:()=>true,can:()=>true};
 const root={setTimeout(fn){tasks.set(++id,fn);return id},clearTimeout(i){tasks.delete(i)}};
 const run=()=>{const next=tasks.entries().next().value;if(next){tasks.delete(next[0]);next[1]();}};
 const ctx={root,A,R,document:{querySelectorAll:()=>nodes},T:(_h,e)=>e,e:s=>String(s).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')};
 vm.createContext(ctx);vm.runInContext(section[1]+'\nthis.clock={orderClockSource,orderClockState,orderClockText,orderClockMarkup,ensureOrderClock,stopOrderClock};',ctx);
 return {...ctx,clock:ctx.clock,tasks,nodes,run};
}
const paid={id:'one',paid:true,originalStatus:'Preparing',eta:20,preparationStartedAt:start,receivedAt:start-60000};
test('uses latest exact Preparing history event, not Accepted or client time',()=>{const {clock:c}=setup();const p=c.orderClockSource({order_date:'2026-12-10T06:59:00Z'},[{to_status:'Preparing',changed_at:'2026-12-10T07:00:00Z'},{to_status:'Accepted',changed_at:'2026-12-10T07:01:00Z'},{to_status:'Preparing',changed_at:'invalid'}]);assert.equal(p.preparationStartedAt,start);assert.equal(p.receivedAt,start-60000);});
test('countdown uses persisted start and ETA, survives refresh and goes overdue',()=>{const {clock:c}=setup();assert.equal(c.orderClockText(paid,start+60000),'Estimated remaining 19:00');assert.equal(c.orderClockText({...paid},start+1200000),'Estimated remaining 0:00');assert.equal(c.orderClockText(paid,start+1261000),'Estimated overdue 1:01');});
test('incoming age is not an invented acceptance expiry',()=>{const {clock:c}=setup();assert.equal(c.orderClockText({...paid,originalStatus:'Received'},start+1000),'Received ago 1:01');assert.equal(c.orderClockText({...paid,originalStatus:'Accepted'},start+2000),'Received ago 1:02');});
test('missing ETA/start, malformed time, future server timestamp stay unknown',()=>{const {clock:c}=setup();for(const p of [{...paid,eta:null},{...paid,eta:4},{...paid,eta:20.5},{...paid,preparationStartedAt:null},{...paid,preparationStartedAt:start+1000}])assert.equal(c.orderClockText(p,start),'Timing unavailable');assert.equal(c.orderClockSource({order_date:'2026-12-10T07:00:00'},[]).preparationStartedAt,null);});
test('unpaid, ready, cancelled, completed do not display a pending clock',()=>{const {clock:c}=setup();assert.equal(c.orderClockText({...paid,paid:false},start),'');for(const originalStatus of ['Ready','Rejected','Cancelled','Handed Over','Completed'])assert.equal(c.orderClockText({...paid,originalStatus},start),'');});
test('one timer, updates current DOM only, stops on navigation or permission loss',()=>{const f=setup(),c=f.clock;f.R.orders=[{...paid,preparationStartedAt:Date.now()-60000}];f.nodes.push({dataset:{rOrderClock:'one'},textContent:''});c.ensureOrderClock();c.ensureOrderClock();assert.equal(f.tasks.size,1);f.run();assert.match(f.nodes[0].textContent,/Estimated remaining/);assert.equal(f.tasks.size,1);f.A.view='home';f.run();assert.equal(f.tasks.size,0);f.A.view='orders';c.ensureOrderClock();f.A.can=()=>false;f.run();assert.equal(f.tasks.size,0);});
test('scope change, missing DOM and explicit clear stop timer; changed order status clears label',()=>{const f=setup(),c=f.clock;f.R.orders=[{...paid,originalStatus:'Ready'}];f.nodes.push({dataset:{rOrderClock:'one'},textContent:'old'});c.ensureOrderClock();f.run();assert.equal(f.nodes[0].textContent,'');f.R.scopeKey='two';f.run();assert.equal(f.tasks.size,0);f.R.scopeKey='one';c.ensureOrderClock();c.stopOrderClock();assert.equal(f.tasks.size,0);f.nodes.length=0;c.ensureOrderClock();f.run();assert.equal(f.tasks.size,0);});
