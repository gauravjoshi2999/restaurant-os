'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const hotel=read('assets/owner-hospitality.js'),settings=read('assets/owner-pro-settings.js'),core=read('assets/owner-pro-core.js'),admin=read('assets/super-admin-workspace.js'),index=read('index.html'),customer=read('customer.html');
function slice(s,start,end){const i=s.indexOf(start),j=s.indexOf(end,i+start.length);assert.ok(i>=0&&j>i);return s.slice(i,j)}
test('new combined runtime syntax and exact script load order',()=>{
 for(const [name,source] of Object.entries({hotel,settings,core,admin}))new vm.Script(source,{filename:name});
 for(const [name,html] of Object.entries({index,customer})){
  for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
   if(/\bsrc\s*=/.test(m[1])||/\btype\s*=\s*["'](?:application\/json|application\/ld\+json|module)/i.test(m[1]))continue;
   if(m[2].trim())new vm.Script(m[2],{filename:name+' inline script'});
  }
 }
 const files=['owner-pro-core','public-presence','owner-pro-settings'];
 const loc=files.map(f=>index.indexOf('src="assets/'+f+'.js?'));assert.ok(loc[0]>=0&&loc[0]<loc[1]&&loc[1]<loc[2]);
 assert.ok(index.includes('super-admin-workspace.js?v=20261215-financial-detail-refresh1-stageoutlet1')&&index.includes('attendance-p134-rollout-retry1')&&index.includes('editor1-publicpresence1-property-recovery1'));
 assert.ok(customer.includes('customer-stay-booking.js?v=20261203-book-hotels1-preview1'));
});
test('new cross-feature property recovery then legacy public presence mount; old property or staff cannot retain authority',()=>{
 const props=[{id:'old',role:'owner'},{id:'new',role:'owner'}],storage=new Map([['bite_property_v1:owner','new'],['bite_new_property_request:owner',JSON.stringify({propertyId:'new'})],['bite_new_property_request:other','unrelated']]);
 const localStorage={getItem:k=>storage.get(k)||null,removeItem:k=>storage.delete(k)};
 const preferred=new Function('properties','localStorage',slice(hotel,' function preferredProperty(userId){','\n function setProperty')+'\nreturn preferredProperty')(props,localStorage);
 let active=preferred('owner'),role='owner',calls=[];
 const target={querySelector:()=>null,prepend:host=>{host.isConnected=true;}};
 const root={BitePublicPresence:{mount:(host,options)=>calls.push(options)}};
 const ctx={sb:{},getUser:()=>({id:"owner"}),getAccess:()=>({role})},document={createElement:()=>({})};
 const mount=new Function('root','ctx','document','prop','identity',slice(hotel,' function mountPublicPresence(target){','\n function renderPage')+'\nreturn mountPublicPresence')(root,ctx,document,()=>active,()=>active.id+':'+role);
 mount(target);
 assert.equal(calls.length,1);assert.equal(calls[0].propertyId,'new');assert.equal(calls[0].ownerId,'owner');assert.ok(calls[0].isCurrent());
 assert.equal(storage.has('bite_new_property_request:owner'),false);assert.equal(storage.get('bite_new_property_request:other'),'unrelated');
 active=props[0];assert.equal(calls[0].isCurrent(),false);
 role='staff';active={id:'old',role:'staff'};mount(target);assert.equal(calls.length,1);
});
test('new merged Settings cleanup invalidates both publication preview and verified subscription history/receipt',()=>{
 const S={presence:{propertyId:'old'},presencePreview:{offers:['private']},historyRequest:{},history:{receipts:[{id:'old'}]},historyScope:{propertyId:'old'},receipt:{id:'old'},errors:{},logoReader:{abort(){S.aborted=true}},coverPreview:'blob:old',members:[1],tickets:[1],requests:[1],zones:[1],audit:[1],loaded:true,membersVerified:true,auditVerified:true};
 let revoked=0;
 const root={URL:{revokeObjectURL(v){assert.equal(v,'blob:old');revoked++}}};
 const release=slice(settings,'  function releaseCoverPreview(){','\n').trim();
 // Extract actual clear method and history accessor from the merged source, no old test harness.
 const line=settings.split('\n').find(l=>l.startsWith('  return {load,readKey:settingsReadKey'));
 const clear=line.slice(line.indexOf('clear(){')+'clear(){'.length,line.lastIndexOf('}};'));
 const history=settings.split('\n').find(l=>l.includes('function currentSubscriptionHistory(){'));
 const f=new Function('S','root','A','requireOwner',release+'\n'+history+'\nlet pendingRoomImport={},pendingPosImport={},pendingUnpaidExpense={};return {clear:()=>{'+clear+'},history:currentSubscriptionHistory}')(S,root,{assertCurrent(){}},()=>{});
 assert.equal(f.history(),S.history);
 f.clear();
 for(const key of ['presence','presencePreview','historyRequest','history','historyScope','receipt','coverPreview','logoReader'])assert.equal(S[key],null,key);
 assert.ok(S.aborted);assert.equal(revoked,1);assert.equal(S.loaded,false);assert.throws(()=>f.history(),/Verified subscription history unavailable/);
});
