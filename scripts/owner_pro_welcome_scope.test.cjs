'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../assets',name),'utf8');
function slice(source,a,b){const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i);return source.slice(i,j);}
const helpers=slice(read('owner-hospitality.js'),' function bookingWelcome(workspace',' function bookingMapStorageKey');
const actual=slice(read('owner-pro-hotel.js'),' function welcomeReview(', '\nfunction bookingText(');
function fixture(){
 const q={property_id:'p'},source={stays:[{...q,id:'s',guest_id:'g',room_id:'r',status:'reserved',arrival:'2026-12-10',departure:'2026-12-12'}],guests:[{...q,id:'g',full_name:'Example Guest',phone:'9876543210',country:'India',id_last4:'9999'}],rooms:[{...q,id:'r',number:'101'}],groups:[]};
 const property={id:'p',role:'owner',name:'Example Hotel',address:'Example City, India'},state={key:'user:p',version:1};
 const actions={},forms={},copied=[],opened=[],saved=[];let serial=0,dialog;
 const A={scope:()=>({key:state.key,version:state.version,userId:'user',propertyId:'p',role:property.role}),current:s=>s.key===state.key&&s.version===state.version,uid:()=>String(++serial),_modalSequence:0,actions,note:()=>'',copy:m=>copied.push(m),toast(){}};
 const root={BiteHospitality:null,open(...args){opened.push(args);return null;}};
 const ctx={URL,Intl,Date,source,A,root,T:(_hi,en)=>en,b:()=>'',field:()=>'',e:String,professionalReservationSource(id){if(id!=='s'||source.stays[0].status!=='reserved')throw Error('Reservation unavailable');return{property};},actionHotel:(id,_perm,fn)=>{actions[id]=fn;},formHotel:(id,_perm,fn)=>{forms[id]=fn;},modalForm(_title,_name,_html,hidden){dialog=hidden;A._modalSequence++;}};
 vm.createContext(ctx);vm.runInContext(helpers+'\nthis.h={bookingWelcome,bookingMapsUrl,bookingWelcomeText,requestBookingWhatsApp};',ctx);
 root.BiteHospitality={...ctx.h,readSavedBookingMap:()=>'',saveBookingMap(...args){saved.push(args);}};
 vm.runInContext(actual,ctx);
 const show=()=>{actions['h-booking-welcome']({id:'s'});return {...dialog};};
 const values=(hidden,more={})=>({...hidden,location:root.BiteHospitality.bookingWelcome(source,property,'s').map,consent:'on',shareAction:'whatsapp',...more});
 const submit=v=>Promise.resolve().then(()=>forms['h-booking-welcome-send'](v));
 const changeMap=(hidden,location)=>{const form={elements:{id:{value:hidden.id},welcome_review:{value:hidden.welcome_review},location:{value:location},consent:{checked:true},welcome_preview:{value:''}}};actions['h-booking-welcome-location']({}, {closest:()=>form,value:location});return form;};
 return {source,property,state,A,root,show,values,submit,changeMap,copied,opened,saved};
}
function noShare(f){assert.equal(f.copied.length,0);assert.equal(f.opened.length,0);assert.equal(f.saved.length,0);}
test('P029 changed recipient cannot inherit permission from the reviewed professional form',async()=>{
 const f=fixture(),v=f.values(f.show(),{remember_map:'on'});f.source.guests[0].phone='9876543211';await assert.rejects(f.submit(v),/reopen|changed/i);noShare(f);
});
test('P029 changed reservation dates cannot inherit prior permission for copying',async()=>{
 const f=fixture(),v=f.values(f.show(),{shareAction:'copy'});f.source.stays[0].departure='2026-12-13';await assert.rejects(f.submit(v),/reopen|changed/i);noShare(f);
});
test('P029 older review token cannot submit through a newer preview of the same booking',async()=>{
 const f=fixture(),v=f.values(f.show());f.show();await assert.rejects(f.submit(v),/reopen|changed/i);noShare(f);
});
test('P029 closed modal and changed account generation invalidate prior permission',async()=>{
 const f=fixture(),v=f.values(f.show());f.A._modalSequence++;await assert.rejects(f.submit(v),/reopen|changed/i);const next=f.values(f.show());f.state.version++;await assert.rejects(f.submit(next),/reopen|changed/i);noShare(f);
});
test('P029 a map not reflected in the reviewed preview cannot be shared',async()=>{
 const f=fixture(),v=f.values(f.show(),{location:'https://maps.app.goo.gl/changed'});await assert.rejects(f.submit(v),/reopen|changed|review/i);noShare(f);
});
test('P029 current map edit revokes consent and a newly checked current review shares only that preview',async()=>{
 const f=fixture(),hidden=f.show(),location='https://maps.app.goo.gl/newPin';const form=f.changeMap(hidden,location);assert.equal(form.elements.consent.checked,false);await assert.rejects(f.submit(f.values(hidden,{location,consent:''})),/permission/i);noShare(f);await f.submit(f.values(hidden,{location}));assert.equal(f.opened.length,1);const u=new URL(f.opened[0][0]);assert.equal(u.pathname,'/919876543210');assert.equal(u.searchParams.get('text'),form.elements.welcome_preview.value);assert.doesNotMatch(u.searchParams.get('text'),/9999/);
});
