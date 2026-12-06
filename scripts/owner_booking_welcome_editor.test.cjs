'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-hospitality.js'),'utf8');
function slice(a,b){const start=source.indexOf(a),end=source.indexOf(b,start);assert(start>=0&&end>start);return source.slice(start,end);}
const actual=slice(' function bookingWelcome(workspace',' function bookingMapStorageKey')+slice(' function showBookingWelcome(',' // Only open copies');
function fixture({blocked=false}={}){
 const q={property_id:'p'},data={groups:[],guests:[{...q,id:'g',full_name:'Example Guest',phone:'9876543210',country:'India',id_last4:'9999'}],rooms:[{...q,id:'r',number:'101'}],stays:[{...q,id:'s',guest_id:'g',room_id:'r',status:'reserved',arrival:'2026-12-10',departure:'2026-12-12'}]};
 const property={id:'p',role:'owner',name:'Example Hotel',address:'Example City, India'},state={active:true,scope:'u:p',allowed:true,ready:true};
 const nodes=new Map(),opened=[],copied=[];let selected=0;
 const get=k=>{if(!nodes.has(k))nodes.set(k,{value:'',checked:false,disabled:false,textContent:'',events:{},addEventListener(n,fn){this.events[n]=fn;},select(){selected++;}});return nodes.get(k);};
 const box={isConnected:true,querySelector:get};let editorBox=box;
 const ctx={URL,Intl,Date,data,workspaceReady:true,prop:()=>property,identity:()=>state.scope,has:()=>state.allowed,$:id=>id==='bhActionEditor'?editorBox:id==='reservations'?{classList:{contains:()=>state.active}}:null,editor(){},esc:String,btn:()=>'',notice:()=>'',root:{open(...args){if(blocked)throw Error('Popup denied');opened.push(args);return null;}},navigator:{clipboard:{async writeText(text){copied.push(text);}}}};
 vm.createContext(ctx);vm.runInContext(actual+'\nthis.build=bookingWelcome;this.show=showBookingWelcome;',ctx);
 const draft=ctx.build(data,property,'s');get('[data-welcome-map]').value=draft.map;ctx.show(draft,'s');
 const click=async key=>get('[data-welcome-'+key+']').events.click();
 const consent=value=>{const check=get('[data-welcome-confirm]');check.checked=value;check.events.change();};
 return {ctx,data,property,state,get,opened,copied,click,consent,get selected(){return selected;},replaceEditor(){editorBox={};},message:()=>get('.bh-message').textContent};
}
test('P029 actual editor selects the manual-copy fallback when WhatsApp launch throws',async()=>{
 const f=fixture({blocked:true});f.consent(true);await f.click('send');assert.equal(f.selected,1);assert.match(f.message(),/copy the message manually/i);assert.match(f.message(),/no delivery is confirmed/i);
});
test('P029 changed guest phone in current workspace invalidates old consent and blocks external sharing',async()=>{
 const f=fixture();f.consent(true);f.data.guests[0].phone='9876543211';await f.click('send');assert.equal(f.opened.length,0);assert.equal(f.get('[data-welcome-confirm]').checked,false);assert.equal(f.get('[data-welcome-send]').disabled,true);assert.match(f.message(),/reopen the reservation/i);
});
test('P029 cancelled reservation cannot be copied from a previously opened welcome editor',async()=>{
 const f=fixture();f.consent(true);f.data.stays[0].status='cancelled';await f.click('copy');assert.equal(f.copied.length,0);assert.equal(f.get('[data-welcome-text]').value,'');assert.equal(f.get('[data-welcome-copy]').disabled,true);
});
test('P029 leaving reservations blocks an old connected editor from sharing a guest message',async()=>{
 const f=fixture();f.consent(true);f.state.active=false;await f.click('send');assert.equal(f.opened.length,0);assert.equal(f.get('[data-welcome-send]').disabled,true);
});
test('P029 superseded editor cannot share an older booking even while it is connected',async()=>{
 const f=fixture();f.consent(true);f.replaceEditor();await f.click('copy');assert.equal(f.copied.length,0);
});
test('P029 unavailable workspace invalidates consent rather than offering stale guest details',async()=>{
 const f=fixture();f.consent(true);f.ctx.workspaceReady=false;f.consent(true);assert.equal(f.get('[data-welcome-copy]').disabled,true);assert.equal(f.get('[data-welcome-send]').disabled,true);assert.equal(f.get('[data-welcome-text]').value,'');
});
test('P029 changing the map revokes consent; checked current booking requests WhatsApp but never claims delivery',async()=>{
 const f=fixture();f.consent(true);const field=f.get('[data-welcome-map]');field.value='https://maps.app.goo.gl/example';field.events.input();await f.click('send');assert.equal(f.opened.length,0);assert.equal(f.get('[data-welcome-send]').disabled,true);f.consent(true);await f.click('send');assert.equal(f.opened.length,1);const [url,target,features]=f.opened[0],u=new URL(url);assert.equal(u.origin,'https://wa.me');assert.equal(u.pathname,'/919876543210');assert.match(u.searchParams.get('text'),/Hotel location: https:\/\/maps.app.goo.gl\/example/);assert.doesNotMatch(u.searchParams.get('text'),/9999/);assert.equal(target,'_blank');assert.equal(features,'noopener,noreferrer');assert.match(f.message(),/requested/i);assert.doesNotMatch(f.message(),/delivered|message sent/i);
});
