'use strict';
// P100: exact production queue method, synthetic canonical read/scope boundaries.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-core.js'),'utf8');
const start=source.indexOf('      async refreshOpenOrderQueue(){'),end=source.indexOf('      async preloadRoute(id){',start);
assert(start>=0&&end>start,'production queue method required');
const method=source.slice(start,end);
function fixture(view='hotel',opts={}){
 let ready=opts.ready??false,enabled=opts.enabled??false,current='property-a',allowed=true,reads=0,paints=0,fail=opts.fail??false;
 const root={navigator:{onLine:true}},realDocument={visibilityState:'visible'},resource={load:async()=>{},queueEnabled:()=>enabled};
 const resources=new Map([['hotel',resource],['restaurant',{load:async()=>{}}]]),module=view==='orders'?'restaurant':'hotel';
 const app={view,p:{},_navigationSequence:1,_errors:{[module]:'Initial read failed'},_pageError:'Initial read failed',loading:{},scope:()=>({key:current}),current:s=>s.key===current,allowed:()=>allowed,ready:()=>ready,refresh:()=>{paints++;},async loadModule(name,force,request,options){reads++;assert.equal(name,module);assert.equal(force,true);assert.equal(request.view,view);assert.equal(options.initialRenderDone,true);if(fail){ready=false;this._errors[name]='Initial read failed';throw Error('Initial read failed');}ready=true;enabled=opts.recoveredEnabled??true;delete this._errors[name];}};
 app.refreshOpenOrderQueue=new Function('resources','root','realDocument','let queuedOrderRead;return ({'+method+'}).refreshOpenOrderQueue;')(resources,root,realDocument);
 if(opts.ready){app._errors={};app._pageError='';}
 return {app,root,realDocument,resource,resources,disable:()=>{allowed=false;},switchProperty:()=>{current='property-b';},setFail:v=>{fail=v;},counts:()=>({reads,paints})};
}
for(const view of ['hotel','housekeeping','room-service'])test('P100 '+view+' initial failure recovers even before capability envelope is known',async()=>{const f=fixture(view);await f.app.refreshOpenOrderQueue();assert.equal(f.counts().reads,1);assert.equal(f.app.ready('hotel'),true);assert.equal(f.app._pageError,'');assert.equal(f.counts().paints,1);});
test('P100 recovered hotel without Smart Room stops polling once verified',async()=>{const f=fixture('hotel',{recoveredEnabled:false});await f.app.refreshOpenOrderQueue();await f.app.refreshOpenOrderQueue();assert.equal(f.counts().reads,1);assert.equal(f.app._pageError,'');});
test('P100 existing restaurant initial read warning clears after canonical refresh',async()=>{const f=fixture('orders');await f.app.refreshOpenOrderQueue();assert.equal(f.counts().reads,1);assert.equal(f.app._pageError,'');});
test('P100 failed retry leaves read error visible and allows next reconnect',async()=>{const f=fixture('hotel',{fail:true});await f.app.refreshOpenOrderQueue();assert.equal(f.counts().reads,1);assert.equal(f.app._errors.hotel,'Initial read failed');assert.equal(f.app._pageError,'Initial read failed');f.setFail(false);await f.app.refreshOpenOrderQueue();assert.equal(f.counts().reads,2);assert.equal(f.app._pageError,'');});
test('P100 successful refresh preserves unrelated confirmed-write warning',async()=>{const f=fixture('orders');f.app._pageError='Write confirmed; review saved record';await f.app.refreshOpenOrderQueue();assert.equal(f.app._pageError,'Write confirmed; review saved record');});
test('P100 unknown queue cannot bypass revoked route permission',async()=>{const f=fixture();f.disable();await f.app.refreshOpenOrderQueue();assert.equal(f.counts().reads,0);});
test('P100 unknown queue avoids reads while offline, hidden or editing a modal',async()=>{const f=fixture();f.root.navigator.onLine=false;await f.app.refreshOpenOrderQueue();f.root.navigator.onLine=true;f.realDocument.visibilityState='hidden';await f.app.refreshOpenOrderQueue();f.realDocument.visibilityState='visible';f.app.modalOptions={};await f.app.refreshOpenOrderQueue();assert.equal(f.counts().reads,0);});
test('P100 stale scope response cannot clear warning or repaint current property',async()=>{const f=fixture('orders');f.app.loadModule=async()=>{f.switchProperty();delete f.app._errors.restaurant;};await f.app.refreshOpenOrderQueue();assert.equal(f.app._pageError,'Initial read failed');assert.equal(f.counts().paints,0);});
