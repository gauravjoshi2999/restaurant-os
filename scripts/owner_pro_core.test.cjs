'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto').webcrypto;
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-core.js'),'utf8');
function setup(configure){
 const nodes=new Map(),storage=new Map(),events=[];
 const node=()=>({innerHTML:'',open:false,isConnected:true,dataset:{},classList:{add(){},remove(){},toggle(){}},addEventListener(){},setAttribute(){},querySelector(){return null;},querySelectorAll(){return [];},append(){},prepend(){},focus(){},showModal(){this.open=true;},close(){this.open=false;},replaceChildren(){}});
 const shadow={getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);},addEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 const access={role:'owner',isPlatformAdmin:false,restaurantId:'restaurant-a',memberships:[{restaurant_id:'restaurant-a',role:'owner'}],property:{id:'property-a',name:'Fixture',business_type:'hybrid',role:'owner',can_configure:true,capabilities:['guest_register','folios','reporting','restaurant_pos','restaurant_menu','online_food_orders','staff_management'],permissions:[],tax_profile:{incidental_rate:18}}};
 const user={id:'user-a',user_metadata:{}};
 const ctx={getAccess:()=>access,getUser:()=>user,sb:{rpc:async()=>({data:{ok:true},error:null})}};
 const context={module:{exports:{}},document:{currentScript:{src:'https://example.invalid/assets/owner-pro-core.js'},createElement:node,body:node(),getElementById:()=>node()},crypto,structuredClone,TextEncoder,Uint8Array,URL,URLSearchParams,Blob,Date,Intl,Map,Set,Promise,JSON,Number,Object,String,Array,Error,setTimeout,clearTimeout,navigator:{onLine:true},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},location:{hostname:'example.invalid',hash:'',search:''},history:{pushState(){},replaceState(){}},scrollTo(){},addEventListener(){},dispatchEvent:e=>events.push(e),CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}}};
 context.window=context;vm.runInNewContext(source,context);context.BiteOwnerProfessional.init(ctx);configure?.(context);
 const app=context.module.exports.makeApp(shadow);app.render=()=>{};app.fail=error=>{app.lastError=error;return false;};app.route('home',{module:'shell'},()=>'<div>Home</div>');app.route('next',{module:'shell'},()=>'<div>Next</div>');
 return {app,access,user,context,ctx,storage,events,exports:context.module.exports};
}
test('exact paise parsing rejects ambiguous precision and unsafe integers',()=>{
 const {minorUnits}=setup().exports;
 for(const [input,result]of [['0',0],['1.01',101],['100.5',10050],['-0.01',-1],['999999.99',99999999]])assert.equal(minorUnits(input),result);
 for(const bad of ['','1.001','1e2','1,000','NaN','900719925474099.91'])assert.throws(()=>minorUnits(bad));
});
test('property role, capability and outlet membership are independent',()=>{
 const {app,access,user}=setup();assert.equal(app.can('pos'),true);access.memberships=[];assert.equal(app.can('pos'),false);access.memberships=[{restaurant_id:'restaurant-a',role:'staff'}];access.property.role='receptionist';access.property.permissions=['guest_entry'];assert.equal(app.can('guestEntry'),true);assert.equal(app.can('finance'),false);assert.equal(app.can('perm:folios'),false);assert.equal(app.can('settings'),false);access.property.permissions.push('folios');assert.equal(app.can('perm:folios'),true);assert.equal(app.can('finance'),false);access.isPlatformAdmin=true;assert.equal(app.can(),false);access.isPlatformAdmin=false;user.id=null;assert.equal(app.can('guestEntry'),false);
});
test('hotel incidental tax cannot initialize restaurant food tax',()=>{
 const {app}=setup();assert.equal(app.s.settings.foodTax,null);
});
test('timestamp accounting buckets change at exactly 11AM IST',()=>{
 const {businessDay}=setup().exports;assert.equal(businessDay('2026-11-30T05:29:59Z'),'2026-11-29');assert.equal(businessDay('2026-11-30T05:30:00Z'),'2026-11-30');assert.equal(businessDay('2026-12-01T00:30:00Z'),'2026-11-30');assert.throws(()=>businessDay('not-a-date'));
});
test('module cache distinguishes page context and individual record IDs',async()=>{
 const calls=[];const {app}=setup(context=>context.BiteOwnerProfessional.register('records',()=>({load:async(scope,request)=>calls.push(request)})));
 app.view='record';app.p={id:'one'};await app.loadModule('records');await app.loadModule('records');assert.equal(calls.length,1);
 app.p={id:'two'};assert.equal(app.ready('records'),false);await app.loadModule('records');assert.equal(calls.length,2);assert.equal(calls[1].params.id,'two');
 app.p={};app.view='report';await app.loadModule('records');app.view='list';await app.loadModule('records');assert.equal(calls.length,4);assert.equal(calls[3].view,'list');
});
test('changing permissions or account invalidates the captured request scope',()=>{
 const {app,access,user}=setup(),scope=app.scope();assert.equal(app.current(scope),true);access.property.permissions.push('expense_entry');assert.equal(app.current(scope),false);assert.throws(()=>app.assertCurrent(scope),{code:'BITE_STALE_SCOPE'});const second=app.scope();user.id='user-b';assert.equal(app.current(second),false);
});
test('scope change during request fingerprinting prevents sending the mutation',async()=>{
 const {app,context,access,storage}=setup();let release,sent=0;const pending=new Promise(resolve=>release=resolve);
 context.crypto={randomUUID:()=>crypto.randomUUID(),subtle:{digest:async()=>{await pending;return new Uint8Array(32).buffer;}}};
 const request=app.idempotent('sale',{amount:100},async()=>{sent++;});access.property.id='property-b';release();
 await assert.rejects(request,{code:'BITE_STALE_SCOPE'});assert.equal(sent,0);assert.equal(storage.size,0);
});
test('destroyed or different mounted workspace cannot dispatch a new RPC',async()=>{
 const {app,access,ctx}=setup();let sent=0;ctx.sb.rpc=async()=>{sent++;return {data:{ok:true}};};
 app._mountedKey=app.scope().key;access.property.id='property-b';await assert.rejects(app.rpc('anything',{}),{code:'BITE_STALE_SCOPE'});assert.equal(sent,0);
 app._mountedKey=app.scope().key;app._destroyed=true;await assert.rejects(app.rpc('anything',{}),{code:'BITE_STALE_SCOPE'});assert.equal(sent,0);
});
test('lost transport response reuses request ID; changed payload cannot create a second write',async()=>{
 const {app,storage}=setup();const ids=[];
 await assert.rejects(app.idempotent('cash',{amount:12501,note:'Fixture'},async id=>{ids.push(id);throw Error('Transport interrupted');}),/Transport/);
 assert.equal(storage.size,1);
 await assert.rejects(app.idempotent('cash',{amount:12502,note:'Fixture'},async()=>assert.fail('Changed payload sent')),/पहली request/);
 const result=await app.idempotent('cash',{note:'Fixture',amount:12501},async id=>{ids.push(id);return {confirmed:true};});
 assert.equal(ids[0],ids[1]);assert.equal(result.confirmed,true);assert.equal(storage.size,0);
});
test('definite database rejection clears retry metadata while unknown failure preserves it',async()=>{
 const {app,storage}=setup();await assert.rejects(app.idempotent('stock',{quantity:1},async()=>{throw Object.assign(Error('Denied'),{code:'42501'});}));assert.equal(storage.size,0);await assert.rejects(app.idempotent('stock',{quantity:1},async()=>{throw Error('Lost response');}));assert.equal(storage.size,1);assert.equal(await app.recoverRequest('stock',async()=>false),false);assert.equal(storage.size,1);assert.equal(await app.recoverRequest('stock',async()=>true),true);assert.equal(storage.size,0);
});
test('duplicate submit is blocked until the first request is confirmed',async()=>{
 const {app,events}=setup();let release,calls=0;const waiting=new Promise(resolve=>release=resolve);const first=app.mutate('sale',async()=>{calls++;await waiting;return {id:'server-record'};});const duplicate=await app.mutate('sale',async()=>{calls++;});assert.equal(duplicate,false);assert.equal(calls,1);release();assert.equal((await first).id,'server-record');assert.equal(app.busy,false);assert.equal(events.length,1);
});
test('stale property response never shows saved success in the new property',async()=>{
 const {app,access,events}=setup();let release;const pending=app.mutate('cash',()=>new Promise(resolve=>release=resolve));access.property.id='property-b';release({id:'old-property-record'});assert.equal(await pending,false);assert.equal(events.length,0);assert.equal(app.lastError,undefined);
});
test('offline mutation sends nothing and server-confirmed refresh failure is not a failed write',async()=>{
 const {app,context}=setup();context.navigator.onLine=false;let sends=0;assert.equal(await app.mutate('sale',async()=>{sends++;}),false);assert.equal(sends,0);context.navigator.onLine=true;app.reload=async()=>{throw Error('Read failed');};const result=await app.mutate('sale',async()=>({id:'saved'}),{reload:'shell'});assert.equal(result.id,'saved');assert.match(app._pageError,/server पर सेव/);
});
test('unknown money remains unknown, and CSV neutralizes spreadsheet formulas',()=>{
 const {app}=setup();assert.equal(app.money(null),'—');assert.equal(app.moneyPaise(undefined),'—');assert.equal(app.moneyPaise(0),'₹0');assert.match(app.csv([['=HYPERLINK("x")','@SUM(1)',-125]]),/"'=HYPERLINK/);assert.match(app.csv([[-125]]),/"-125"/);
});


test('shared workspace navigation reuses reads but respects scope, expiry and invalidation',async()=>{
 const calls=[];const {app,access}=setup(context=>context.BiteOwnerProfessional.register('shared',A=>{
  A.route('fixture-rooms',{},()=>'<div>Rooms</div>');A.route('fixture-bookings',{},()=>'<div>Bookings</div>');A.route('fixture-guests',{},()=>'<div>Guests</div>');
  return {readKey:()=>['workspace'],readTtlMs:30000,load:async(scope,request)=>calls.push({key:scope.key,view:request.view})};
 }));
 assert.equal(app.routes['fixture-rooms'].module,'shared');
 await app.go('fixture-rooms');await app.go('fixture-bookings');await app.go('fixture-guests');assert.equal(calls.length,1,'three screens share one read');assert.equal(app.ready('shared'),true);
 app.invalidate('shared');await app.go('fixture-rooms');assert.equal(calls.length,2,'mutation invalidation reloads');await app.reload('shared');assert.equal(calls.length,3,'explicit refresh reloads');
 access.property.permissions.push('expense_entry');assert.equal(app.ready('shared'),false);await app.go('fixture-guests');assert.equal(calls.length,4,'permissions changed, no cached reuse');
});
test('shared read keys preserve different ranges and record scopes',async()=>{
 const calls=[];const {app}=setup(context=>context.BiteOwnerProfessional.register('shared',()=>({readKey:request=>[request.params.from,request.params.id],load:async(scope,request)=>calls.push(request)})));
 app.p={from:'2026-11-01',id:'one'};await app.loadModule('shared');app.view='other';await app.loadModule('shared');assert.equal(calls.length,1);
 app.p={from:'2026-12-01',id:'one'};assert.equal(app.ready('shared'),false);await app.loadModule('shared');assert.equal(calls.length,2);
 app.p={from:'2026-12-01',id:'two'};await app.loadModule('shared');assert.equal(calls.length,3);
});
test('an in-flight read started before invalidation cannot swallow a required refresh',async()=>{
 let release,calls=0;const pending=new Promise(resolve=>release=resolve);
 const {app}=setup(context=>context.BiteOwnerProfessional.register('shared',()=>({readKey:()=>['same'],load:async()=>{calls++;if(calls===1)await pending;}})));
 const first=app.loadModule('shared');app.invalidate('shared');const second=app.loadModule('shared');assert.equal(calls,1);release();await Promise.all([first,second]);assert.equal(calls,2);await app.loadModule('shared');assert.equal(calls,2);
});
test('expired shared data refreshes instead of reusing a stale read',async()=>{
 let reads=0;const {app}=setup(context=>context.BiteOwnerProfessional.register('shared',()=>({readKey:()=>['same'],readTtlMs:0,load:async()=>{reads++;}})));
 await app.loadModule('shared');await app.loadModule('shared');assert.equal(reads,2);
});

test('a failed forced refresh cannot turn into a cache hit on retry',async()=>{
 let reads=0;const {app}=setup(context=>context.BiteOwnerProfessional.register('shared',()=>({readKey:()=>['same'],load:async()=>{reads++;if(reads===2)throw Error('Temporary read failure');}})));
 await app.loadModule('shared');await assert.rejects(app.loadModule('shared',true),/Temporary read failure/);await app.loadModule('shared');assert.equal(reads,3);assert.equal(app._errors.shared,undefined);
});


test('partial editor prefetch leaves Home selected and joins the foreground request without reading twice',async()=>{
 let release,reads=[];const pending=new Promise(resolve=>release=resolve);
 const {app}=setup(context=>context.BiteOwnerProfessional.register('restaurant',A=>{
  A.route('new-bill',{permission:'pos'},()=>'<div>Editor</div>');
  A.route('pos-history',{permission:'pos'},()=>'<div>History</div>');
  return {readKey:r=>[r.view==='new-bill'?'editor':'full'],readCovers:(a,b)=>a[0]==='full'&&b[0]==='editor',readTtlMs:r=>r.view==='new-bill'?30000:10000,load:async(scope,request)=>{reads.push(request.view);if(reads.length===1)await pending;}};
 }));
 const pre=app.preloadRoute('new-bill');assert.equal(app.view,'home');assert.equal(reads.length,1);
 const foreground=app.go('new-bill');await new Promise(resolve=>setImmediate(resolve));assert.equal(app.view,'new-bill');assert.equal(reads.length,1);
 release();await Promise.all([pre,foreground]);assert.equal(app.ready('restaurant'),true);
 await app.go('pos-history');assert.deepEqual(reads,['new-bill','pos-history'],'editor cannot satisfy full history');
 await app.go('new-bill');assert.equal(reads.length,2,'fresh full projection covers editor');
 app.invalidate('restaurant');await app.go('new-bill');assert.equal(reads.length,3,'writes still invalidate editor');
});
test('idle prefetch respects permission, offline state, dialogs and changed property',async()=>{
 let reads=0,release;
 const {app,context,access}=setup(c=>c.BiteOwnerProfessional.register('restaurant',A=>{
  A.route('new-bill',{permission:'pos'},()=>'<div>Editor</div>');
  return {load:async()=>{reads++;await new Promise(resolve=>release=resolve);}};
 }));
 context.navigator.onLine=false;assert.equal(await app.preloadRoute('new-bill'),false);
 context.navigator.onLine=true;access.memberships=[];assert.equal(await app.preloadRoute('new-bill'),false);
 access.memberships=[{restaurant_id:'restaurant-a',role:'owner'}];
 app.modalOptions={};assert.equal(await app.preloadRoute('new-bill'),false);app.modalOptions=null;
 const request=app.preloadRoute('new-bill');assert.equal(reads,1);access.property.id='property-b';release();
 assert.equal(await request,false);
});


test('independent editor and online cache slots survive switching; full route always requires its own complete snapshot',async()=>{
 const calls=[];
 const {app,access}=setup(context=>context.BiteOwnerProfessional.register('restaurant',A=>{
  for(const id of ['new-bill','orders','pos-history'])A.route(id,{},()=>id);
  const part=r=>r.view==='new-bill'?'editor':r.view==='orders'?'online':'full';
  return {readPartition:part,readKey:r=>[part(r)],readCovers:(a,b)=>a[0]==='full'&&b[0]!=='full',load:async(scope,request)=>calls.push(request.view)};
 }));
 await app.go('new-bill');await app.go('orders');await app.go('new-bill');await app.go('orders');
 assert.deepEqual(calls,['new-bill','orders']);assert.equal(app.ready('restaurant'),true);
 await app.go('pos-history');assert.deepEqual(calls,['new-bill','orders','pos-history']);
 await app.go('new-bill');await app.go('orders');assert.equal(calls.length,3,'complete snapshot covers both narrow routes');
 app.invalidate('restaurant');await app.go('orders');await app.go('new-bill');assert.equal(calls.length,5);
 await app.go('orders');assert.equal(calls.length,5,'partial refresh keeps the other partial slot');
 access.property.permissions.push('expense_entry');await app.go('orders');assert.equal(calls.length,6,'permissions are part of every cache key');
});
test('failed background editor read does not replace a verified online page with its error',async()=>{
 let release;const {app}=setup(context=>context.BiteOwnerProfessional.register('restaurant',A=>{
  A.route('new-bill',{},()=>'<div>Editor</div>');A.route('orders',{},()=>'<div>Orders</div>');
  return {readPartition:r=>r.view,readKey:r=>[r.view],load:async(scope,r)=>{if(r.view==='new-bill'){await new Promise(resolve=>release=resolve);throw Error('Editor temporarily unavailable');}}};
 }));
 await app.go('orders');await app.go('home');const pref=app.preloadRoute('new-bill');
 const online=app.go('orders');await new Promise(resolve=>setImmediate(resolve));release();
 await Promise.all([pref,online]);assert.equal(app.view,'orders');assert.equal(app.ready('restaurant'),true);assert.equal(app._errors.restaurant,undefined);
});


test('cold route shows one initial paint, then the confirmed records',async()=>{
 let release;const {app}=setup(c=>c.BiteOwnerProfessional.register('shared',A=>{
  A.route('fixture-rooms',{},()=>'<div>Rooms</div>');
  return {readKey:()=>['rooms'],load:()=>new Promise(resolve=>release=resolve)};
 }));
 const paints=[];app.render=()=>paints.push(app.ready('shared'));
 const opening=app.go('fixture-rooms');await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(paints,[false]);release();await opening;assert.deepEqual(paints,[false,true]);
 paints.length=0;await app.go('fixture-rooms');assert.deepEqual(paints,[true]);
});
test('failed explicit retry repaints the visible error and a successful retry clears it',async()=>{
 let fail=true;const {app}=setup(c=>c.BiteOwnerProfessional.register('shared',A=>{
  A.route('fixture-rooms',{},()=>'<div>Rooms</div>');
  return {readKey:()=>['rooms'],load:async()=>{if(fail)throw Error('Connection unavailable');}};
 }));
 const paints=[];app.render=()=>paints.push(app._errors.shared||'');
 await app.go('fixture-rooms');assert.equal(paints.at(-1),'Connection unavailable');
 paints.length=0;await assert.rejects(app.reload(),/Connection unavailable/);
 assert.equal(paints.at(-1),'Connection unavailable');assert.equal(paints.length,2);
 fail=false;await app.reload();assert.equal(paints.at(-1),'');assert.equal(app.ready('shared'),true);
});

test('open professional queue recovers durable orders without a push and preserves an open form',async()=>{
 const durable=[],reads=[];
 const {app,access,context}=setup(ctx=>ctx.BiteOwnerProfessional.register('restaurant',A=>{
  A.route('orders',{permission:'orders'},()=>durable.join(','));
  return {load:async scope=>{reads.push(scope.restaurantId);A.queue=[...durable];}};
 }));
 await app.go('orders');
 durable.push('synthetic-paid');
 await app.refreshOpenOrderQueue();
 assert.deepEqual(app.queue,['synthetic-paid']);
 const count=reads.length;
 for(const field of ['busy','modalOptions']){
  app[field]=true;await app.refreshOpenOrderQueue();app[field]=false;
 }
 context.document.visibilityState='hidden';await app.refreshOpenOrderQueue();
 context.document.visibilityState='visible';context.navigator.onLine=false;await app.refreshOpenOrderQueue();
 context.navigator.onLine=true;
 assert.equal(reads.length,count);
 await app.go('next');await app.refreshOpenOrderQueue();assert.equal(reads.length,count);
 await app.go('orders');const before=reads.length;access.memberships=[];
 await app.refreshOpenOrderQueue();assert.equal(reads.length,before);
});


test('events during an in-flight order snapshot coalesce into one trailing read',async()=>{
 const durable=[],reads=[];let release;
 const {app}=setup(ctx=>ctx.BiteOwnerProfessional.register('restaurant',A=>{
  A.route('orders',{permission:'orders'},()=>durable.join(','));
  return {load:async()=>{const snapshot=[...durable];reads.push(snapshot);
   if(reads.length===2)await new Promise(resolve=>{release=resolve;});
   A.queue=snapshot;
  }};
 }));
 await app.go('orders');
 const first=app.refreshOpenOrderQueue();
 durable.push('new-paid-order');
 const next=app.refreshOpenOrderQueue(),duplicate=app.refreshOpenOrderQueue();
 assert.equal(reads.length,2);
 release();await Promise.all([first,next,duplicate]);
 assert.equal(reads.length,3);assert.deepEqual(app.queue,['new-paid-order']);
});
test('queued follow-up cannot read the old workspace after navigation',async()=>{
 let release,reads=0;
 const {app}=setup(ctx=>ctx.BiteOwnerProfessional.register('restaurant',A=>{
  A.route('orders',{permission:'orders'},()=> '');
  return {load:async()=>{if(++reads===2)await new Promise(resolve=>{release=resolve;});}};
 }));
 await app.go('orders');const first=app.refreshOpenOrderQueue();
 const queued=app.refreshOpenOrderQueue();await app.go('next');
 release();await Promise.all([first,queued]);assert.equal(reads,2);
});
test('queued follow-up cannot read after outlet permission is revoked',async()=>{
 let release,reads=0;
 const {app,access}=setup(ctx=>ctx.BiteOwnerProfessional.register('restaurant',A=>{
  A.route('orders',{permission:'orders'},()=> '');
  return {load:async()=>{if(++reads===2)await new Promise(resolve=>{release=resolve;});}};
 }));
 await app.go('orders');const first=app.refreshOpenOrderQueue();
 const queued=app.refreshOpenOrderQueue();access.memberships=[];
 release();await Promise.all([first,queued]);assert.equal(reads,2);
});

test('enabled Smart Room queue coalesces in-flight notifications and ignores revoked scope',async()=>{
 let release,reads=0,enabled=true;
 const {app,access}=setup(ctx=>ctx.BiteOwnerProfessional.register('hotel',A=>{A.route('room-service',{},()=> '');return {queueEnabled:()=>enabled,load:async()=>{if(++reads===2)await new Promise(resolve=>release=resolve);}};}));
 await app.go('room-service');const first=app.refreshOpenOrderQueue();const next=app.refreshOpenOrderQueue(),again=app.refreshOpenOrderQueue();assert.equal(reads,2);release();await Promise.all([first,next,again]);assert.equal(reads,3);
 enabled=false;await app.refreshOpenOrderQueue();assert.equal(reads,3);
 enabled=true;app._mountedKey=app.scope().key;access.property.id='other-property';await app.refreshOpenOrderQueue();assert.equal(reads,3);
});

test('L022 hotel route checks the property capability as well as staff permission',()=>{
 const {app,access}=setup();
 app.route('hotel',{section:'hotel',module:'hotel',permission:'perm:hotel_rooms'},()=>'<p>Rooms</p>');
 const property=access.property;
 property.capabilities=property.capabilities.filter(cap=>cap!=='hotel_rooms');
 assert.equal(app.allowed('hotel'),false);
 property.capabilities.push('hotel_rooms');
 assert.equal(app.allowed('hotel'),true);
 property.role='receptionist';
 property.permissions=[];
 assert.equal(app.allowed('hotel'),false);
 property.permissions=['hotel_rooms'];
 assert.equal(app.allowed('hotel'),true);
});

test('P135 confirmed recovery cannot clear a replacement local request',async()=>{
 const {app,storage}=setup();await assert.rejects(app.idempotent('sale',{amount:100},async()=>{throw Error('Lost response');}));
 assert.equal(app.hasPendingRequest('sale'),true);const key=[...storage.keys()][0],replacement=JSON.stringify({id:'replacement-request',fingerprint:'new-fingerprint'});
 assert.equal(await app.recoverRequest('sale',async()=>{storage.set(key,replacement);return true;}),false);
 assert.equal(storage.get(key),replacement);assert.equal(app.hasPendingRequest('sale'),true);
 assert.equal(await app.recoverRequest('sale',async id=>id==='replacement-request'),true);
 assert.equal(storage.size,0);assert.equal(app.hasPendingRequest('sale'),false);
});

test('P133 date presentation follows saved user/property language without changing the date key',()=>{
 const hindi=setup(),english=setup(context=>context.localStorage.setItem('bite_owner_ui_language:user-a:property-a','en'));
 const other=setup(context=>context.localStorage.setItem('bite_owner_ui_language:user-a:other-property','en'));
 assert.equal(hindi.app.s.uiLanguage,'hi');assert.equal(english.app.s.uiLanguage,'en');assert.equal(other.app.s.uiLanguage,'hi');
 const value='2026-11-30';assert.match(hindi.app.date(value),/[\u0900-\u097f]/);assert.doesNotMatch(english.app.date(value),/[\u0900-\u097f]/);
 assert.match(hindi.app.date(value),/30/);assert.match(english.app.date(value),/30/);assert.match(hindi.app.date(value),/2026/);assert.match(english.app.date(value),/2026/);
 assert.equal(english.app.date(''),'—');assert.equal(hindi.app.date('invalid-date'),'invalid-date');
 const before=hindi.app.businessDay;hindi.app.s.uiLanguage='en';assert.equal(hindi.app.date(value),english.app.date(value));assert.equal(hindi.app.businessDay,before);
});


test('P135 delayed mutation settlement cannot erase a replacement pending POS request',async()=>{
 for(const rejected of [false,true]){
  const {app,storage}=setup(),action='restaurant.bite_owner_pos_issue_v1';
  let settle,started,oldId;
  const ready=new Promise(resolve=>started=resolve),gate=new Promise(resolve=>settle=resolve);
  const pending=app.idempotent(action,{amount:100},async id=>{oldId=id;started();await gate;if(rejected)throw Object.assign(Error('Definitive rejection'),{code:'42501'});return {id:'synthetic-original-receipt'};});
  await ready;assert.equal(storage.size,1);const key=[...storage.keys()][0];
  const original=JSON.parse(storage.get(key));assert.equal(original.id,oldId);
  const replacement=JSON.stringify({id:'replacement-pending-request',fingerprint:'different-payload'});
  storage.set(key,replacement);
  settle();
  if(rejected)await assert.rejects(pending,/Definitive rejection/);else assert.equal((await pending).id,'synthetic-original-receipt');
  assert.equal(storage.get(key),replacement);
  assert.equal(app.hasPendingRequest(action),true);
  assert.equal(await app.recoverRequest(action,async id=>id==='replacement-pending-request'),true);
  assert.equal(storage.size,0);
 }
});


test('P135 damaged retry journal fails closed without sending or replacing the original entry',async()=>{
 const payload={amount:100},action='sale';
 const fingerprint=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)))).toString('hex');
 for(const raw of ['', 'null', 'false', '{', JSON.stringify({fingerprint}),JSON.stringify({id:17,fingerprint}),JSON.stringify({id:' ',fingerprint})]){
  const {app,storage,context}=setup();context.localStorage.getItem=k=>storage.has(k)?storage.get(k):null;
  const key='bite_pro_request:user-a:property-a:restaurant-a:'+action;storage.set(key,raw);let sent=0;
  await assert.rejects(app.idempotent(action,payload,async()=>{sent++;return {id:'unexpected'};}));
  assert.equal(sent,0);assert.equal(storage.get(key),raw);assert.equal(app.hasPendingRequest(action),true);
 }
});


test('P135 confirmed POS receipt or server rejection survives local retry cleanup failure',async()=>{
 for(const method of ['getItem','removeItem']){
  for(const rejected of [false,true]){
   const {app,context,storage}=setup(),action='restaurant.bite_owner_pos_issue_v1',payload={amount:100};
   const original=context.localStorage[method],serverError=Object.assign(Error('Server denied'),{code:'42501'});
   let originalId;
   const request=app.idempotent(action,payload,async id=>{
    originalId=id;context.localStorage[method]=()=>{throw Error('Synthetic local storage cleanup denied');};
    if(rejected)throw serverError;
    return {id:'canonical-receipt'};
   });
   if(rejected)await assert.rejects(request,error=>error===serverError);
   else assert.equal((await request).id,'canonical-receipt');
   assert.equal(storage.size,1);
   assert.equal(JSON.parse([...storage.values()][0]).id,originalId);
   context.localStorage[method]=original;
   if(!rejected){
    const receipt=await app.idempotent(action,payload,async id=>{
     assert.equal(id,originalId);return {id:'canonical-receipt'};
    });
    assert.equal(receipt.id,'canonical-receipt');assert.equal(storage.size,0);
   }
  }
 }
});

test('P135 read-only recovery rejects malformed journal without consulting verifier or clearing it',async()=>{
 const action='restaurant.bite_owner_pos_issue_v1',key='bite_pro_request:user-a:property-a:restaurant-a:'+action;
 for(const raw of ['{"id":4,"fingerprint":"x"}','{"id":" ","fingerprint":"x"}','{"id":"original-id"}','{"id":"original-id","fingerprint":4}']){
  const {app,storage}=setup();storage.set(key,raw);let called=0;
  assert.equal(await app.recoverRequest(action,async()=>{called++;return true;}),false);
  assert.equal(called,0);assert.equal(storage.get(key),raw);assert.equal(app.hasPendingRequest(action),true);
 }
});

test('P135 read-only recovery keeps unresolved journal when cleanup fails and permits later same-ID verification',async()=>{
 const action='restaurant.bite_owner_pos_issue_v1',key='bite_pro_request:user-a:property-a:restaurant-a:'+action;
 for(const method of ['getItem','removeItem']){
  const {app,storage,context}=setup(),raw=JSON.stringify({id:'original-id',fingerprint:'synthetic'}),original=context.localStorage[method];
  storage.set(key,raw);let calls=0;
  assert.equal(await app.recoverRequest(action,async id=>{
   assert.equal(id,'original-id');calls++;context.localStorage[method]=()=>{throw Error('Synthetic cleanup unavailable');};return true;
  }),false);
  assert.equal(calls,1);assert.equal(storage.get(key),raw);
  context.localStorage[method]=original;assert.equal(app.hasPendingRequest(action),true);
  assert.equal(await app.recoverRequest(action,async id=>{assert.equal(id,'original-id');return true;}),true);
  assert.equal(storage.has(key),false);
 }
});


function manualFoodFixture(){
 const x=setup();x.access.property.capabilities.push('hotel_rooms','room_service','charge_to_room');
 x.context.navigator.locks={request:async(_key,_options,fn)=>fn({name:'fixture'})};
 x.access.property.role='receptionist';x.access.property.permissions=['hotel_rooms','checkin'];
 const payload={stay:'11111111-1111-4111-8111-111111111111',restaurant:'22222222-2222-4222-8222-222222222222',lines:[{menu_item_id:'33333333-3333-4333-8333-333333333333',quantity:2,option_choice_ids:[],note:''}],quoteToken:'a'.repeat(32)};
 const result={id:'44444444-4444-4444-8444-444444444444',status:'requested',posted:false};
 return {...x,payload,result};
}
test('P102 reception lost response survives outlet switch and recovers without another submit',async()=>{
 const {app,ctx,access,storage,payload,result}=manualFoodFixture();let saved,submits=0;
 ctx.sb.rpc=async(name,args)=>{if(name.endsWith('_submit_v1')){submits++;saved=args;throw Error('Lost response');}assert.equal(name,'bite_guest_food_manual_recover_v1');assert.equal(args.p_request,saved.p_request);assert.equal(args.p_stay,saved.p_stay);return {data:result,error:null};};
 assert.equal(app.can('finance'),false);assert.equal(app.manualFoodPermission(),true);
 await assert.rejects(app.manualFoodSend(payload),/Lost response/);assert.equal(app.manualFoodPending().request,saved.p_request);
 access.restaurantId='restaurant-b';
 await assert.rejects(app.manualFoodSend({...payload,quoteToken:'b'.repeat(32)}),/unresolved/);
 assert.equal((await app.manualFoodSend()).id,result.id);assert.equal(submits,1);assert.equal(storage.size,0);
});
test('P102 absent recovery retries exact payload, and ambiguous rejection never clears prior key',async()=>{
 const {app,ctx,payload,result}=manualFoodFixture(),writes=[];let phase=0;
 ctx.sb.rpc=async(name,args)=>{if(name.endsWith('_recover_v1'))return {data:null,error:null};writes.push(args);if(phase===0)throw Error('Interrupted');if(phase===1)return {data:null,error:{code:'40001',message:'Review current food price'}};return {data:result,error:null};};
 await assert.rejects(app.manualFoodSend(payload),/Interrupted/);const key=app.manualFoodPending().request;phase=1;
 await assert.rejects(app.manualFoodSend(),e=>e.code==='40001');assert.equal(app.manualFoodPending().request,key);phase=2;
 await app.manualFoodSend();assert.equal(writes.length,3);assert.deepEqual(writes.map(x=>x.p_request),[key,key,key]);assert.deepEqual(writes.map(x=>JSON.stringify(x.p_lines)),Array(3).fill(JSON.stringify(payload.lines)));assert.equal(app.manualFoodPending(),null);
});
test('P102 malformed storage, revoked role, offline and unavailable browser lock never submit',async()=>{
 const {app,ctx,context,access,storage,payload}=manualFoodFixture();let sent=0;ctx.sb.rpc=async()=>{sent++;return {data:null,error:null};};
 context.navigator.onLine=false;await assert.rejects(app.manualFoodSend(payload),/Offline/);context.navigator.onLine=true;
 const locks=context.navigator.locks;context.navigator.locks=undefined;await assert.rejects(app.manualFoodSend(payload),/Safe retry/);context.navigator.locks=locks;
 context.navigator.locks={request:async(_k,_o,fn)=>fn(null)};await assert.rejects(app.manualFoodSend(payload),/Another tab/);context.navigator.locks=locks;
 access.property.permissions=['hotel_rooms'];await assert.rejects(app.manualFoodSend(payload),/permission/);access.property.permissions.push('checkin');
 storage.set('bite_pro_manual_room_food:'+JSON.stringify(['user-a','property-a']),'corrupt');await assert.rejects(app.manualFoodSend(payload),/cannot be verified/);assert.equal(sent,0);
});
test('P102 fresh definite rejection allows a new review, while stale scope preserves exact retry metadata',async()=>{
 const {app,ctx,access,payload,result}=manualFoodFixture();
 ctx.sb.rpc=async()=>({data:null,error:{code:'40001',message:'Review current food price'}});
 await assert.rejects(app.manualFoodSend(payload),e=>e.code==='40001');assert.equal(app.manualFoodPending(),null);
 ctx.sb.rpc=async()=>{access.property.id='property-b';return {data:result,error:null};};
 await assert.rejects(app.manualFoodSend(payload),{code:'BITE_STALE_SCOPE'});access.property.id='property-a';assert.ok(app.manualFoodPending());
});


test('P102/P135 distinct room-food and POS retry journals coexist and recover independently',async()=>{
 for(const recoverFoodFirst of [true,false]){
  const {app,ctx,access,storage,payload,result}=manualFoodFixture();
  access.property.role='owner';
  assert.equal(app.manualFoodPermission(),true);
  const action='restaurant.bite_owner_pos_issue_v1',posPayload={amount:100};
  let posId,foodId,submits=0,recovers=0;
  ctx.sb.rpc=async(name,args)=>{
   if(name==='bite_guest_food_manual_submit_v1'){submits++;foodId=args.p_request;throw Error('Lost room-food response');}
   assert.equal(name,'bite_guest_food_manual_recover_v1');assert.equal(args.p_request,foodId);recovers++;return {data:result,error:null};
  };
  await assert.rejects(app.manualFoodSend(payload),/Lost room-food response/);
  await assert.rejects(app.idempotent(action,posPayload,async id=>{posId=id;throw Error('Lost POS response');}),/Lost POS response/);
  const foodKey=[...storage.keys()].find(k=>k.startsWith('bite_pro_manual_room_food:'));
  const posKey=[...storage.keys()].find(k=>k.startsWith('bite_pro_request:'));
  assert.ok(foodKey&&posKey);assert.equal(storage.size,2);
  const foodRaw=storage.get(foodKey),posRaw=storage.get(posKey);
  assert.equal(JSON.parse(foodRaw).request,foodId);assert.equal(JSON.parse(posRaw).id,posId);
  const finishFood=async()=>assert.equal((await app.manualFoodSend()).id,result.id);
  const finishPos=async()=>assert.equal(await app.recoverRequest(action,async id=>{assert.equal(id,posId);return true;}),true);
  if(recoverFoodFirst){await finishFood();assert.equal(storage.get(posKey),posRaw);assert.equal(storage.has(foodKey),false);await finishPos();}
  else{await finishPos();assert.equal(storage.get(foodKey),foodRaw);assert.equal(storage.has(posKey),false);await finishFood();}
  assert.equal(storage.size,0);assert.equal(submits,1);assert.equal(recovers,1);
 }
});
test('P102 confirmed food result and definite rejection survive local retry cleanup failure',async()=>{
 for(const method of ['getItem','removeItem'])for(const rejected of [false,true]){
  const {app,ctx,context,storage,payload,result}=manualFoodFixture();
  const original=context.localStorage[method],serverError={code:'40001',message:'Review current food price'};
  let requestId,submits=0;
  ctx.sb.rpc=async(name,args)=>{
   if(name==='bite_guest_food_manual_recover_v1'){assert.equal(args.p_request,requestId);return {data:result,error:null};}
   assert.equal(name,'bite_guest_food_manual_submit_v1');submits++;requestId=args.p_request;
   context.localStorage[method]=()=>{throw Error('Synthetic cleanup denied');};
   return rejected?{data:null,error:serverError}:{data:result,error:null};
  };
  if(rejected)await assert.rejects(app.manualFoodSend(payload),e=>e===serverError);
  else assert.equal((await app.manualFoodSend(payload)).id,result.id);
  assert.equal(storage.size,1);assert.equal(JSON.parse([...storage.values()][0]).request,requestId);
  context.localStorage[method]=original;
  assert.equal(app.manualFoodPending().request,requestId);
  if(!rejected){assert.equal((await app.manualFoodSend()).id,result.id);assert.equal(storage.size,0);}
  assert.equal(submits,1);
 }
});
test('Home joins a matching workspace read without starting another request',async()=>{
 let release,reads=0;
 const pending=new Promise(resolve=>release=resolve);
 const {app}=setup(context=>context.BiteOwnerProfessional.register('restaurant',A=>{
  A.route('orders',{permission:'pos'},()=>'<div>Orders</div>');
  return {readKey:()=>['orders'],load:async()=>{reads++;await pending;}};
 }));
 const first=app.preloadRoute('orders'),second=app.preloadRoute('orders');
 release();assert.deepEqual(await Promise.all([first,second]),[true,true]);assert.equal(reads,1);
});
