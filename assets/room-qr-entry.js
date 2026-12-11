/* Printed room identity never authorizes a stay. */
(function(root){
'use strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const token=/^[a-f0-9]{64}$/;
function parseRoute(hash){
 const entries=[...new URLSearchParams(String(hash||'').replace(/^#/,''))];
 if(entries.length!==1)return null;
 const [key,value]=entries[0];
 if(key==='room-entry'&&uuid.test(value))return {kind:'entry',room:value.toLowerCase()};
 if(key==='room'&&token.test(value))return {kind:'guest',token:value};
 return null;
}
function privateToken(value,base){
 const input=String(value||'').trim();
 if(token.test(input))return input;
 try{
  const here=new URL(base),url=new URL(input);
  if(url.origin!==here.origin||url.username||url.password||url.search)return null;
  // Cloudflare Pages canonicalizes .html routes; keep both exact paths valid.
  if(!['room-guest.html','room-guest','customer.html','customer'].some(name=>url.pathname===new URL(name,here).pathname))return null;
  const route=parseRoute(url.hash);
  return route?.kind==='guest'?route.token:null;
 }catch{return null;}
}
function roomUrl(base,room){
 if(!uuid.test(room||''))throw Error('Invalid room identity');
 const url=new URL('room-guest.html',base);url.search='';url.hash='room-entry='+room.toLowerCase();return url.href;
}
async function verifyEntry(client,room,secret){
 if(!uuid.test(room||'')||!token.test(secret||''))return false;
 let timer;
 try{
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Unable to verify guest access.')),15000);});
  const result=await Promise.race([client.rpc('bite_room_guest_entry_v1',{p_room:room.toLowerCase(),p_token:secret}),deadline]);
  return !result.error&&result.data===true;
 }finally{clearTimeout(timer);}
}
const api={parseRoute,privateToken,roomUrl,verifyEntry};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BiteRoomQrEntry=api;
})(typeof window!=='undefined'?window:globalThis);
