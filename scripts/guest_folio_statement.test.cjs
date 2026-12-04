'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/customer-guest-stay.js'),'utf8');
const link='a'.repeat(64),url='https://example.invalid/customer.html';
const valid={property:{name:'Fixture hotel'},number:'TEST',status:'open',totals:{charges:100.25,paid:120.50,balance:-20.25,deposit_held:0,pending:0},entries:[{kind:'charge',description:'Room',amount:'100.00',tax:'0.25'}],refunds:[]};
function setup(read,initialUrl=url){
 const nodes=new Map(),events={},client={rpc:read};
 function element(){
  return {innerHTML:'',textContent:'',open:false,classList:{remove(){}},dataset:{},
   replaceChildren(){this.innerHTML='';},append(){},setAttribute(){},addEventListener(){},querySelector(){return {};},
   showModal(){this.open=true;},close(){this.open=false;}};
 }
 const doc={visibilityState:'visible',addEventListener:(key,fn)=>events[key]=fn,body:element(),createElement:element,getElementById(id){
  if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);
 }};
 doc.body.append=node=>nodes.set(node.id,node);
 const root={location:new URL(initialUrl),addEventListener:(key,fn)=>events[key]=fn};
 vm.runInNewContext(source,{window:root,document:doc,URL,URLSearchParams,setInterval:()=>1,clearInterval(){},history:{state:null,replaceState(state,title,next){root.location=new URL(next,root.location);}}});
 root.BiteGuestStay.init(client);
 return {root,events,doc,open:()=>root.BiteGuestStay.open(link),get:id=>doc.getElementById(id)};
}
const settled=()=>new Promise(resolve=>setImmediate(resolve));
test('guest statement preserves explicit zero and credit while rejecting missing amounts, tax or lists',async()=>{
 let data=structuredClone(valid);
 const view=setup(async()=>({data}));view.open();await settled();
 assert.match(view.get('biteGuestStayContent').innerHTML,/₹-20.25/);
 assert.match(view.get('biteGuestStayContent').innerHTML,/₹100.25/);
 assert.match(view.get('biteGuestStayContent').innerHTML,/₹0/);
 for(const change of [v=>delete v.totals.balance,v=>v.totals.paid=null,v=>v.entries[0].amount='',v=>delete v.entries[0].tax,v=>v.refunds=null,v=>v.refunds=[{amount:'NaN'}]]){
  data=structuredClone(valid);change(data);view.open();await settled();
  assert.match(view.get('biteGuestStayStatus').textContent,/incomplete/);
  assert.equal(view.get('biteGuestStayContent').innerHTML,'');
 }
});
test('leaving a private bill link clears the statement and ignores a late read',async()=>{
 let finish;
 const view=setup(()=>new Promise(resolve=>finish=resolve));view.open();
 view.events.hashchange({oldURL:url+'#stay='+link,newURL:url});
 finish({data:valid});await settled();
 assert.equal(view.get('biteGuestStayDialog').open,false);
 assert.equal(view.get('biteGuestStayContent').innerHTML,'');
 assert.equal(view.get('biteGuestStayLink').value,'');
});

test('returning to a backgrounded guest bill clears stale private data and rechecks authorization',async()=>{
 let reads=0,revoked=false;
 const view=setup(async()=>{reads++;return revoked?{error:{code:'42501'}}:{data:valid};});
 view.open();await settled();assert.match(view.get('biteGuestStayContent').innerHTML,/Fixture hotel/);
 view.doc.visibilityState='hidden';view.events.visibilitychange();
 assert.equal(view.get('biteGuestStayContent').innerHTML,'');
 revoked=true;view.doc.visibilityState='visible';view.events.visibilitychange();await settled();
 assert.equal(reads,2);assert.match(view.get('biteGuestStayStatus').textContent,/revoked/);
 assert.equal(view.get('biteGuestStayContent').innerHTML,'');
});
test('a late private statement response cannot render while the tab is hidden',async()=>{
 let release;const view=setup(()=>new Promise(resolve=>release=resolve));
 view.open();view.doc.visibilityState='hidden';view.events.visibilitychange();
 release({data:valid});await settled();
 assert.equal(view.get('biteGuestStayContent').innerHTML,'');
 assert.match(view.get('biteGuestStayStatus').textContent,/hidden/);
});

test('the guest link opens the scoped bill using a printable URL without the credential',async()=>{
 const requests=[];
 const page=setup(async(name,args)=>{requests.push([name,args.p_token]);return {data:valid};},url+'?lang=en#stay='+link);
 await settled();
 assert.deepEqual(requests,[['bite_guest_folio',link]]);
 assert.equal(page.root.location.href,url+'?lang=en#guest-bill');
 assert.match(page.get('biteGuestStayContent').innerHTML,/100.25/);
 page.root.location=new URL(url+'?lang=en#account');
 page.events.hashchange({oldURL:url+'?lang=en#guest-bill'});
 assert.equal(page.get('biteGuestStayDialog').open,false);
 assert.equal(page.get('biteGuestStayContent').innerHTML,'');
 assert.equal(page.root.location.hash,'#account');
 const reload=setup(()=>assert.fail('A printable URL does not authorize a new bill read'),url+'#guest-bill');
 assert.equal(reload.get('biteGuestStayDialog').open,true);
 assert.equal(reload.get('biteGuestStayForm').hidden,false);
});
