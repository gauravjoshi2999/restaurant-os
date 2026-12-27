'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

function homeFixture(){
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
  const window={BiteOwnerProfessional:{register:(_,init)=>init(A)}};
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
