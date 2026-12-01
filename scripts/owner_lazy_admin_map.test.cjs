'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const start=html.indexOf('function loadRestaurantMapAssets(){'),end=html.indexOf("document.getElementById('restaurantPickMap').addEventListener",start);
assert(start>=0&&end>start);
function harness(){
 const appended=[],form={elements:{id:{value:'test-restaurant'},latitude:{value:''},longitude:{value:''}}},box={style:{}},hint={textContent:''},access={isPlatformAdmin:true};
 let mapCalls=0;const fakeMap={setView(){return this;},on(){return this;},invalidateSize(){}};
 const window={};const L={map(){mapCalls++;return fakeMap;},tileLayer(){return {addTo(){}};}};
 const document={getElementById(id){return {'restaurantForm':form,'restaurantLocationMap':box,'restaurantLocationHint':hint}[id];},createElement(tag){return {tag,attrs:{},setAttribute(k,v){this.attrs[k]=v;},remove(){this.removed=true;}};},head:{append(node){appended.push(node);}}};
 const ctx={window,document,access,currentUser:{id:'test-admin'},setTimeout,clearTimeout,setRestaurantPin(){},console};
 vm.createContext(ctx);vm.runInContext('let restaurantMapAssetsPromise=null,restaurantLocationMap=null;'+html.slice(start,end),ctx);
 return {ctx,form,access,appended,hint,getMapCalls:()=>mapCalls,completeScript(){window.L=L;appended.at(-1).onload();}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('Owner startup does not request the Admin-only Leaflet CSS or script',()=>{
 assert.doesNotMatch(html,/<(?:script|link)\b[^>]*(?:src|href)=["'][^"']*leaflet@/i);
 const h=harness();assert.equal(h.appended.length,0);
});
test('Map assets are pinned, integrity-checked and coalesced; Owner access cannot request them',async()=>{
 const h=harness();h.access.isPlatformAdmin=false;
 assert.equal(await h.ctx.openRestaurantLocationMap(),false);assert.equal(h.appended.length,0);
 h.access.isPlatformAdmin=true;
 const a=h.ctx.loadRestaurantMapAssets(),b=h.ctx.loadRestaurantMapAssets();assert.equal(a,b);
 assert.equal(h.appended.length,1);assert.equal(h.appended[0].attrs.href,'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css');
 assert.equal(h.appended[0].attrs.integrity,'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=');
 h.appended[0].onload();await tick();assert.equal(h.appended.length,2);
 assert.equal(h.appended[1].attrs.src,'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js');
 assert.equal(h.appended[1].attrs.integrity,'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=');
 h.completeScript();await a;assert.equal(await h.ctx.openRestaurantLocationMap(),true);assert.equal(h.getMapCalls(),1);
 assert.equal(h.appended.length,2);assert.equal(await h.ctx.openRestaurantLocationMap(),true);assert.equal(h.getMapCalls(),1);
});
test('Map CDN failure can retry without duplicate retained nodes; changed form rejects stale initialization',async()=>{
 const h=harness();let first=h.ctx.openRestaurantLocationMap();h.appended[0].onerror();assert.equal(await first,false);
 assert.equal(h.appended[0].removed,true);assert.match(h.hint.textContent,/dobara/);
 const second=h.ctx.openRestaurantLocationMap();h.appended[1].onload();await tick();
 h.form.elements.id.value='another-form';h.completeScript();assert.equal(await second,false);assert.equal(h.getMapCalls(),0);
 assert.equal(await h.ctx.openRestaurantLocationMap(),true);assert.equal(h.getMapCalls(),1);assert.equal(h.appended.length,3);
});
