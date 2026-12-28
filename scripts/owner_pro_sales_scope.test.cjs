'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

function homeFixture(browser={}){
  const routes={},noop=()=>'',s={mode:'hybrid',uiLanguage:'en',settings:{},inbox:[]};
  const A={
    s,routes,e:String,dom:{},today:'2026-12-27',date:String,scope:()=>({key:'example'}),
    on:noop,form:noop,nav:noop,icon:noop,btn:noop,field:noop,badge:noop,note:String,panel:noop,
    allowed:()=>true,can:()=>true,route:(id,meta,render)=>{routes[id]={...meta,render};},
    moneyPaise:n=>'INR '+(n/100).toFixed(2)
  };
  for(const id of ['hotel','checkin','guest-bills'])routes[id]={section:'hotel',title:id};
  routes['daily-book']={section:'accounts',title:'Daily Book'};
  routes['new-bill']={section:'restaurant',title:'New POS Bill'};
  const window={...browser,BiteOwnerProfessional:{register:(_,init)=>init(A)}};
  for(const file of ['owner-pro-settings.js','owner-pro-shell.js']){
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets',file),'utf8'),{window},{filename:file});
  }
  return A;
}
test('Home sales stays in the selected business mode, preserving source positions and visible scale',()=>{
  const A=homeFixture();
  const render=()=>A.routes.home.render();
  assert.doesNotMatch(render(),/desk-bars|INR /);
  // Keep distinct values, including an excluded source larger than the displayed ones.
  A.deskLedger=()=>({totals:[110000,55000,32000]});
  function chart(mode){
    A.s.mode=mode;
    return render().split('class="desk-bars">')[1].split('</section>')[0];
  }
  const hotel=chart('hotel');
  assert.match(hotel,/Hotel.*INR 1100.00/);
  assert.doesNotMatch(hotel,/POS|Online|INR 550|INR 320/);
  const restaurant=chart('restaurant');
  assert.match(restaurant,/POS.*width:100%.*INR 550.00.*Online.*INR 320.00/);
  assert.doesNotMatch(restaurant,/Hotel|INR 1100/);
  assert.match(chart('hybrid'),/Hotel.*INR 1100.00.*POS.*INR 550.00.*Online.*INR 320.00/);
  A.s.uiLanguage='hi';
  A.deskLedger=()=>({totals:[0,0,0]});
  assert.match(chart('hotel'),/होटल.*width:0%.*INR 0.00/);
  assert.doesNotMatch(chart('hotel'),/POS|ऑनलाइन/);
  assert.match(chart('restaurant'),/POS.*ऑनलाइन/);
  A.can=key=>key!=='finance';
  A.deskLedger=()=>{throw Error('should not request finance')};
  assert.doesNotMatch(render(),/desk-bars|INR /);
});

function deferred(){
  let resolve;
  const promise=new Promise(done=>{resolve=done;});
  return {promise,resolve};
}
function overview(saveData=false){
  const timers=[],navigator={connection:{saveData},onLine:true};
  const A=homeFixture({navigator,setTimeout:fn=>timers.push(fn)});
  const ready=new Set(),calls=[],paint=[];
  // The settings factory has already registered handlers. Drive automatic reads via afterOverview.
  Object.assign(A,{view:'home',_navigationSequence:1,current:()=>true,ready:()=>true,
    reviewReady:id=>ready.has(id),preloadRoute:async id=>{calls.push(id);ready.add(id);return true;},
    refresh:()=>{paint.push([...ready]);A.afterOverview();}});
  return {A,timers,navigator,ready,calls,paint};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('Home paints rooms before a slow daily book, including on Data Saver',async()=>{
  const {A,timers,ready,calls,paint}=overview(true);
  A.routes.orders={section:'restaurant'};
  const ledger=deferred();
  const read=A.preloadRoute;
  A.preloadRoute=id=>id==='daily-book'?ledger.promise.then(()=>read(id)):read(id);
  A.afterOverview();A.afterOverview();
  assert.equal(timers.length,1);timers.shift()();await settle();
  assert.deepEqual(paint,[['hotel']]);
  ledger.resolve();await settle();
  assert.deepEqual(calls,['hotel','daily-book']);
  assert.equal(timers.length,0);
});
test('Home recovers from offline and skips finance when not permitted',async()=>{
  const {A,timers,navigator,calls}=overview();
  A.can=id=>id!=='finance';navigator.onLine=false;A.afterOverview();
  assert.equal(timers.length,0);
  navigator.onLine=true;A.resumeOverview();timers.shift()();await settle();
  assert.deepEqual(calls,['hotel']);
});
test('A late Home result cannot repaint another property or block a new visit',async()=>{
  const {A,timers,paint}=overview();
  const pending=deferred(),read=A.preloadRoute;
  A.preloadRoute=()=>pending.promise;
  A.afterOverview();timers.shift()();
  A._navigationSequence++;A.preloadRoute=read;A.afterOverview();timers.shift()();await settle();
  assert.ok(paint.length);paint.length=0;A.current=()=>false;
  pending.resolve();await settle();assert.equal(paint.length,0);
});
test('Late housekeeping and legacy summary events queue one trailing Home read',async()=>{
  const {A,timers,calls,ready}=overview();
  const first=deferred(),read=A.preloadRoute;
  A.preloadRoute=async id=>{calls.push('old:'+id);await first.promise;return true;};
  A.afterOverview();timers.shift()();
  A.resumeOverview();A.resumeOverview();
  assert.equal(timers.length,0);
  first.resolve();await settle();
  assert.equal(timers.length,1);
  ready.add('daily-book');A.preloadRoute=read;
  timers.shift()();await settle();
  assert.deepEqual(calls,['old:hotel','old:daily-book','hotel']);
  assert.equal(timers.length,0);
});
