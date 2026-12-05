'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/owner-historical-entries.js','utf8');
function setup(){
 let mode=false,user='owner-a',restaurant='restaurant-a';
 const requests=[],list={_text:'',_html:'',get textContent(){return this._text},set textContent(v){this._text=v;this._html=''},get innerHTML(){return this._html},set innerHTML(v){this._html=v;this._text=''}},date={value:'2026-10-02'};
 const toggle={getAttribute:()=>String(mode)};
 const form={isConnected:true,elements:{namedItem:n=>n==='history_date'?date:null},querySelector:s=>s==='[data-bhe-list]'?list:s==='[data-bhe-month]'?toggle:s==='[data-bhe-calendar]'?{}:null};
 const document={querySelector:()=>null,addEventListener(){},body:{}};
 const window={BiteOwner:{day:()=> '2026-11-20'},document};
 const client={from(){const filters=[];const q={};for(const m of ['select','eq','gte','lt','order'])q[m]=(...v)=>{filters.push([m,...v]);return q;};q.limit=n=>new Promise((resolve,reject)=>requests.push({resolve,reject,n,filters}));return q;}};
 vm.runInNewContext(source,{window,document,MutationObserver:class{observe(){}},console});
 const api=window.BiteOwnerHistory;
 api.init({sb:client,getAccess:()=>({restaurantId:restaurant}),getUser:()=>({id:user})});
 return {api,form,list,date,requests,setMonth:v=>mode=v,setUser:v=>user=v,setRestaurant:v=>restaurant=v};
}
const row=(id,amount=20)=>({id,record_date:'2026-10-02',customer_name:id,amount,received_amount:0,visit_type:'takeaway'});
test('H15/R08: last requested day/month wins, including late rejected response',async()=>{
 const t=setup(),a=t.api.loadRows(t.form,'pos');
 t.setMonth(true);const b=t.api.loadRows(t.form,'pos');
 assert.equal(t.requests[1].n,201);
 t.requests[1].resolve({data:[row('month-result',45)],error:null});await b;
 assert.match(t.list.innerHTML,/Month: 1 record/);
 assert.match(t.list.innerHTML,/month-result/);
 t.requests[0].reject(Error('old-request-error'));await a;
 assert.match(t.list.innerHTML,/month-result/);
 assert.doesNotMatch(t.list.innerHTML,/old-request-error/);
 t.setMonth(false);const c=t.api.loadRows(t.form,'pos');
 t.setMonth(true);const d=t.api.loadRows(t.form,'pos');
 t.requests[3].resolve({data:[row('new-month')],error:null});await d;
 t.requests[2].resolve({data:[row('stale-day')],error:null});await c;
 assert.match(t.list.innerHTML,/new-month/);
 assert.doesNotMatch(t.list.innerHTML,/stale-day/);
});
test('H15/R08: changed user or restaurant discards old results',async()=>{
 const t=setup(),a=t.api.loadRows(t.form,'pos');t.setUser('owner-b');
 t.requests[0].resolve({data:[row('private-old-user')],error:null});await a;
 assert.doesNotMatch(t.list.innerHTML,/private-old-user/);
 const b=t.api.loadRows(t.form,'pos');t.setRestaurant('restaurant-b');
 t.requests[1].reject(Error('private-old-error'));await b;
 assert.doesNotMatch(t.list.innerHTML,/private-old-error/);
});
test('H15/R08: truncated, malformed or duplicate results never claim complete financial totals',async()=>{
 const t=setup(),s=t.api.historyListSummary;
 assert.equal(s([row('a',0),row('b','12.50')]).total,12.5);
 assert.equal(s([]).total,0);
 for(const bad of [null,undefined,'',' ',true,'NaN',Infinity,-1,1.001])assert.throws(()=>s([{...row('a'),amount:bad}]),/unavailable/);
 assert.throws(()=>s([row('a'),row('a')]),/unavailable/);
 assert.throws(()=>s([{...row('a'),received_amount:21}]),/unavailable/);
 const a=t.api.loadRows(t.form,'pos');
 t.requests[0].resolve({data:Array.from({length:201},(_,i)=>row('r'+i)),error:null});await a;
 assert.match(t.list.innerHTML,/More than 200 records/);
 assert.match(t.list.innerHTML,/No partial total shown/);
 assert.doesNotMatch(t.list.innerHTML,/record\(s\)/);
});

test('H15/R08: cached historical rows are cleared when owner login or property scope disappears',async()=>{
 const t=setup(),first=t.api.loadRows(t.form,'pos');
 t.requests[0].resolve({data:[row('private-cached-owner',55)],error:null});await first;
 assert.match(t.list.innerHTML,/private-cached-owner/);
 t.setUser(null);
 await t.api.loadRows(t.form,'pos');
 assert.equal(t.list.innerHTML,'','logout must clear previously rendered historical rows');
 assert.equal(t.requests.length,1,'no request is made without an authenticated owner');
 t.setUser('owner-a');
 const second=t.api.loadRows(t.form,'pos');
 t.requests[1].resolve({data:[row('private-cached-property',65)],error:null});await second;
 assert.match(t.list.innerHTML,/private-cached-property/);
 t.setRestaurant(null);
 await t.api.loadRows(t.form,'pos');
 assert.equal(t.list.innerHTML,'','missing tenant scope must clear previously rendered historical rows');
 assert.equal(t.requests.length,2,'no query is made without an active property scope');
});


test('H15 completed historical stay never accepts future checkout or invalid date',()=>{
 const valid=setup().api.validCompletedStay;
 assert.equal(valid('2026-10-01','2026-10-02','2026-11-20'),true);
 assert.equal(valid('2026-11-19','2026-11-20','2026-11-20'),true);
 for(const [arrival,departure] of [['2026-11-19','2026-11-21'],['2026-11-20','2026-11-21'],['2026-10-02','2026-10-02'],['2026-02-30','2026-03-02'],['1999-12-31','2000-01-01']])assert.equal(valid(arrival,departure,'2026-11-20'),false,arrival+' '+departure);
});


test('H15 original guest receipt date is independent of bill date and requires actual method',()=>{
 const h=setup().api.historicalReceipt;
 assert.equal(h(3000,'2026-10-05','Cash','2026-11-20').received_date,'2026-10-05');
 assert.equal(h(3000,'2026-11-20','UPI','2026-11-20').payment_method,'UPI');
 assert.equal(h(0,'','', '2026-11-20').received_date,null);
 for(const [date,method] of [['','Cash'],['2026-11-21','Cash'],['2026-02-30','Cash'],['2026-10-05','']])assert.throws(()=>h(3000,date,method,'2026-11-20'));
});

test('H15 completed historical same-day requires exact increasing original times',()=>{
 const valid=setup().api.validCompletedStay,day='2026-10-02',now='2026-11-20';
 assert.equal(valid(day,day,now,'08:30','11:00'),true);
 assert.equal(valid(day,day,now,'11:00','11:00'),false);
 assert.equal(valid(day,day,now,'12:00','11:00'),false);
 assert.equal(valid(day,day,now,'','11:00'),false);
 assert.equal(valid(day,day,now,'24:00','23:59'),false);
 assert.equal(valid(day,day,now,'8:00','11:00'),false);
 assert.equal(valid(now,now,now,'08:30','11:00'),false);
 assert.equal(valid(day,'2026-10-03',now),true);
});

test('same-day entry paths check server capability before writing and keep original dates unchanged',()=>{
 const legacy=source.slice(source.indexOf('async function save(form,kind)'),source.indexOf("const pendingKey='bite_historical_request:"));
 const hotel=fs.readFileSync('assets/owner-pro-hotel.js','utf8');const action=hotel.slice(hotel.indexOf("formHotel('h-history-save'"),hotel.indexOf("actionHotel('h-history-export'"));
 assert.match(legacy,/if\(date===departure\)/);assert.match(legacy,/bite_historical_same_day_ready/);assert.match(legacy,/ready\.property_id!==id/);assert.match(legacy,/Keep the original dates unchanged/);
 assert.match(action,/bite_historical_same_day_ready/);assert.match(action,/professional_ready!==true/);assert.match(action,/A\.assertCurrent\(scope\)/);assert.match(action,/A\._modalSequence!==sequence/);assert.ok(action.indexOf('bite_historical_same_day_ready')<action.indexOf('confirmHotel('));
});
