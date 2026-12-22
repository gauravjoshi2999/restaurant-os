'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(root,'assets/customer-smart-room.js'),'utf8');
const start=src.indexOf('const pushUI='),end=src.indexOf('function displayPage()',start);
const fragment=src.slice(start,end);
const TOKEN='a'.repeat(64),KEY=Buffer.concat([Buffer.from([4]),Buffer.alloc(64)]).toString('base64url'),ENDPOINT='https://fcm.googleapis.com/fcm/send/example';
function fixture({permission='granted',configEnabled=true,subscribeFail=false}={}){
 const calls=[],state={token:TOKEN,view:{}},content={querySelector:()=>null};let existing=null;
 const reg={active:{state:'activated'},pushManager:{getSubscription:async()=>existing,subscribe:async options=>{calls.push(['subscribe',options]);if(subscribeFail)throw Error();return existing={endpoint:ENDPOINT,unsubscribe:async()=>{existing=null;calls.push(['unsubscribe']);return true;}}}}};
 const win={isSecureContext:true,location:{href:'https://biteos.pages.dev/restaurant-os/room-guest.html#room='+TOKEN},navigator:{serviceWorker:{register:async(...args)=>{calls.push(['register',...args]);return reg;}}},PushManager:function(){},Notification:{requestPermission:async()=>{calls.push(['permission']);return permission;}},atob};
 const ctx=vm.createContext({root:win,content,state,URL,Uint8Array,setTimeout,tr:x=>x,esc:x=>x,rpc:async(name,args)=>{calls.push([name,args]);return name.includes('config')?{enabled:configEnabled,public_key:KEY,subscribed:false}:true;}});
 vm.runInContext(fragment+'\nglobalThis.pushUI=pushUI;globalThis.changeGuestPush=changeGuestPush;',ctx);
 return {ctx,calls,state,win};
}
test('notification setup uses independent SW scope and requires a separate explicit permission click',async()=>{
 const f=fixture();await f.ctx.changeGuestPush('push-check');assert.equal(f.calls.filter(x=>x[0]==='permission').length,0);
 assert.equal(f.calls[0][1],'https://biteos.pages.dev/restaurant-os/assets/guest-push/sw.js');assert.equal(f.calls[0][2].scope,'/restaurant-os/assets/guest-push/');
 await f.ctx.changeGuestPush('push-on');assert.equal(f.calls.filter(x=>x[0]==='permission').length,1);
 const send=f.calls.find(x=>x[0]==='bite_guest_push_set_v1')[1];assert.equal(send.p_token,TOKEN);assert.equal(send.p_endpoint,ENDPOINT);assert.equal(send.p_enable,true);assert.equal(f.ctx.pushUI.enabled,true);
 await f.ctx.changeGuestPush('push-off');assert.equal(f.ctx.pushUI.enabled,false);assert.equal(f.calls.at(-1)[0],'unsubscribe');
});
test('denied permission never subscribes or writes server destination',async()=>{const f=fixture({permission:'denied'});await f.ctx.changeGuestPush('push-check');await f.ctx.changeGuestPush('push-on');assert.equal(f.ctx.pushUI.enabled,false);assert.ok(!f.calls.some(x=>x[0]==='subscribe'||x[0]==='bite_guest_push_set_v1'));});
test('disabled property offers status fallback and never requests permission',async()=>{const f=fixture({configEnabled:false});await f.ctx.changeGuestPush('push-check');assert.equal(f.ctx.pushUI.key,null);assert.match(f.ctx.pushUI.message,/not enabled/);assert.ok(!f.calls.some(x=>x[0]==='permission'||x[0]==='subscribe'));});
test('worker shows generic notification with no bearer; closed tab opens safe landing',async()=>{
 const handlers={},writes=[];const self={location:{href:'https://biteos.pages.dev/restaurant-os/assets/guest-push/sw.js'},addEventListener:(type,cb)=>handlers[type]=cb,registration:{showNotification:async(...args)=>writes.push(args)},clients:{matchAll:async()=>[],openWindow:async(url)=>writes.push(url)}};
 vm.runInNewContext(fs.readFileSync(path.join(root,'assets/guest-push/sw.js'),'utf8'),{self,URL});let promise;
 handlers.push({data:{text:()=>TOKEN},waitUntil:p=>promise=p});await promise;
 assert.equal(writes[0][0],'BITE Smart Room');assert.ok(!JSON.stringify(writes).includes(TOKEN));assert.deepEqual(Object.keys(handlers).sort(),['notificationclick','push']);
 handlers.notificationclick({notification:{close(){}},waitUntil:p=>promise=p});await promise;
 assert.equal(writes[1],'https://biteos.pages.dev/restaurant-os/room-guest.html');
});
