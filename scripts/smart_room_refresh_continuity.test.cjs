'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/customer-smart-room.js'),'utf8');
const extract=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>=0&&b>a);return source.slice(a,b);};
const refreshSource=extract('async function refresh(','async function mutate(');
const openSource=extract('function open(token)','function init(');
const TOKEN='a'.repeat(64),OUT='10000000-0000-4000-8000-000000000001',OTHER='10000000-0000-4000-8000-000000000002',ITEM='10000000-0000-4000-8000-000000000003',CHOICE='10000000-0000-4000-8000-000000000004',KEY='10000000-0000-4000-8000-000000000005';
const item=(price=20,choices=[{id:CHOICE,price_delta:5}])=>({id:ITEM,price,option_groups:[{choices}]});
const outlet=(id=OUT,menu=[item()])=>({id,menu});
const view=(outlets=[outlet()],food_enabled=true)=>({property:{name:'Synthetic hotel'},room_number:'109',outlets,food_enabled,bill:{balance:900}});
const line=()=>({menu_item_id:ITEM,quantity:2,option_choice_ids:[CHOICE],note:'Less sugar'});
const quote=()=>({quote_token:'b'.repeat(32),food_subtotal:50});
function pollFixture(){
 const state={token:TOKEN,busy:false,lines:[],attempt:null},dialog={open:true},document={visibilityState:'visible',body:{dataset:{}},getElementById:()=>null};let callback,reads=0;
 const ctx={state,dialog,document,tokenPattern:/^[a-f0-9]{64}$/,timer:null,clearInterval(){},setInterval(fn,ms){assert.equal(ms,30000);callback=fn;return 1;},refresh:async()=>{reads++;}};
 vm.createContext(ctx);vm.runInContext(openSource,ctx);ctx.open(TOKEN);
 return {state,dialog,document,tick:()=>callback(),get reads(){return reads;}};
}
function fixture(next=view()){
 const state={token:TOKEN,sequence:0,view:view(),requests:[],assistance:[],outlet:OUT,lines:[line()],quote:quote(),attempt:null,storageKey:'synthetic',recoveryBlocked:false,busy:false,mutation:null};
 const status={textContent:''},document={visibilityState:'visible'},content={innerHTML:'Private bill',querySelector:()=>null,querySelectorAll:()=>[]};
 let writes=0,renders=0;const calls=[],replies={view:next,food:[],assistance:[]};
 const ctx={state,status,document,content,recoveryWarning:'blocked',safeError:()=> 'unavailable',current:(seq,token)=>seq===state.sequence&&token===state.token&&document.visibilityState==='visible',restoreAttempt:async()=>{},persist(){writes++;return true;},render(){renders++;state.outlet=state.view.outlets.find(x=>x.id===state.outlet)?.id||state.view.outlets[0]?.id||null;},clearView(){content.innerHTML='';state.view=null;state.requests=[];state.assistance=[];state.quote=null;},async rpc(name){calls.push(name);const value=({'bite_room_guest_view_v1':replies.view,'bite_guest_food_list_v1':replies.food,'bite_guest_assistance_list_v1':replies.assistance})[name];if(value instanceof Error)throw value;assert.notEqual(value,undefined);return value;}};
 vm.createContext(ctx);vm.runInContext(refreshSource,ctx);
 return {state,status,content,replies,ctx,calls,get writes(){return writes;},get renders(){return renders;}};
}
test('P088 authorization polling continues with an unsubmitted cart',()=>{const f=pollFixture();f.state.lines=[line()];f.tick();assert.equal(f.reads,2);});
test('P094 authorization and durable status polling continues with an unresolved attempt',()=>{const f=pollFixture();f.state.attempt={kind:'food',key:KEY};f.tick();assert.equal(f.reads,2);});
test('P088 poll skips a busy, hidden or closed guest view',()=>{const f=pollFixture();f.state.busy=true;f.tick();f.state.busy=false;f.document.visibilityState='hidden';f.tick();f.document.visibilityState='visible';f.dialog.open=false;f.tick();assert.equal(f.reads,1);});
test('P093 unchanged authorized menu retains the cart and quote without any write',async()=>{const f=fixture();await f.ctx.refresh();assert.equal(f.state.lines.length,1);assert.equal(f.state.quote.food_subtotal,50);assert.equal(f.writes,0);assert.equal(f.calls.length,3);});
test('P091/P093 no cart silently transfers to a different authorized outlet',async()=>{const f=fixture(view([outlet(OTHER)]));await f.ctx.refresh();assert.equal(f.state.lines.length,0);assert.equal(f.state.quote,null);assert.match(f.status.textContent,/Cart cleared/);assert.equal(f.writes,0);});
test('P093 removed menu item or option cannot retain a sendable stale quote',async()=>{for(const next of [view([outlet(OUT,[])]),view([outlet(OUT,[item(20,[])])]),view([],false)]){const f=fixture(next);await f.ctx.refresh();assert.equal(f.state.lines.length,0);assert.equal(f.state.quote,null);assert.match(f.status.textContent,/Cart cleared/);assert.equal(f.writes,0);}});
test('P093 changed menu price or option price requires a new quote but retains valid selections',async()=>{for(const next of [view([outlet(OUT,[item(25)])]),view([outlet(OUT,[item(20,[{id:CHOICE,price_delta:10}])])])]){const f=fixture(next);await f.ctx.refresh();assert.equal(f.state.lines.length,1);assert.equal(f.state.quote,null);assert.match(f.status.textContent,/review the current price/);assert.equal(f.writes,0);}});
test('P094 an unresolved food attempt remains immutable even when the current outlet changes',async()=>{const f=fixture(view([outlet(OTHER)]));f.state.attempt={kind:'food',key:KEY,restaurant:OUT,lines:[line()],quoteToken:'b'.repeat(32)};const before=JSON.stringify(f.state.attempt);await f.ctx.refresh();assert.equal(JSON.stringify(f.state.attempt),before);assert.equal(f.writes,0);assert.equal(f.calls.length,3);});
test('P094 polling recovers a matching durable food request without resubmission',async()=>{const f=fixture();f.state.attempt={kind:'food',key:KEY};f.replies.food=[{request_key:KEY,status:'requested'}];await f.ctx.refresh();assert.equal(f.state.attempt,null);assert.equal(f.state.lines.length,0);assert.equal(f.writes,1);assert.equal(f.calls.length,3);});
test('P088 denied read hides the guest view while retaining existing retry evidence',async()=>{const f=fixture();f.state.attempt={kind:'food',key:KEY};f.replies.view=Object.assign(Error('expired'),{code:'42501'});await f.ctx.refresh();assert.equal(f.state.view,null);assert.equal(f.state.attempt.key,KEY);assert.match(f.status.textContent,/expired or revoked/);assert.equal(f.writes,0);});
test('P094 an earlier polling response cannot rebuild controls after a newer mutation starts',async()=>{const f=fixture();const pending=f.ctx.refresh();f.state.busy=true;f.state.mutation={};const before=f.state.view;await pending;assert.equal(f.renders,0);assert.equal(f.state.view,before);assert.equal(f.state.busy,true);});
