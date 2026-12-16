'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const lines=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-hotel.js'),'utf8').split('\n');
const find=prefix=>{const line=lines.find(x=>x.startsWith(prefix));assert.ok(line,prefix);return line;};
const source=['const moneyCents=','function amountInput(','function draftRoomRatesReady(','function draftSummary('].map(find).join('\n');
const render=new Function('A','draft','allocation','draftTotal','e','roomLabel','sumRow','m','canHotelFinance',source+'\nreturn draftSummary();');
for(const [name,rates,expected] of [['no room',[],false],['zero',[0],false],['blank',[''],false],['negative',[-1],false],['invalid decimal',['100.123'],false],['valid',[1000],true],['group invalid',[1000,0],false],['group valid',[1000,1200],true]]){
 test(name,()=>{const d={rooms:rates.map((_,i)=>i),guestName:'Guest',dayUse:true};const html=render({note:()=>'',icon:x=>x},()=>d,id=>({rate:rates[id]}),()=>0,String,String,()=>'',String,()=>false);assert.equal(html.includes('<li class="ok">checkकमरा और rent'),expected);});
}
