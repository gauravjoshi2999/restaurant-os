'use strict';
// Review-only migration contract. No redirect, API call, deployment, or runtime wiring.
// Synthetic destination is deliberately non-resolving; real host requires release review.
const LEGACY = new URL('https://gauravjoshi2999.github.io/restaurant-os/');
const TARGET = new URL('https://bite-commercial.example.invalid/restaurant-os/');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const denied = status => Object.freeze({status,release_authorized:false});
function planLegacyTransition(input) {
 let u;
 try {u=new URL(input);} catch {return denied('unrecognized');}
 if(u.origin!==LEGACY.origin||u.username||u.password)return denied('unrecognized');
 const path=u.pathname;
 const query=[...u.searchParams];
 const frag=[...new URLSearchParams(u.hash.slice(1))];
 const has = (pairs,key) => pairs.some(([k])=>k===key);
 // Never transfer a stay credential, Auth callback or payment callback to another origin.
 if(has(frag,'room')||has(query,'room'))return denied('private_stay_reissue_required');
 if([...query,...frag].some(([k])=>['code','token','token_hash','access_token','refresh_token','id_token','type','order_id','payment_session_id','payment_id','state','error','error_description'].includes(k)))return denied('callback_requires_origin_review');
 let target;
 if(path===LEGACY.pathname+'menu-qr.html' && frag.length===0 && !u.hash &&
    query.length===1 && query[0][0]==='restaurant' && uuid.test(query[0][1])){
  target=new URL('menu-qr.html',TARGET);target.searchParams.set('restaurant',query[0][1]);
 }else if(path===LEGACY.pathname+'customer.html' && frag.length===0 && !u.hash &&
    query.length===2 && u.searchParams.getAll('direct').length===1 && u.searchParams.get('direct')==='1' &&
    u.searchParams.getAll('restaurant').length===1 && uuid.test(u.searchParams.get('restaurant'))){
  target=new URL('customer.html',TARGET);target.searchParams.set('direct','1');target.searchParams.set('restaurant',u.searchParams.get('restaurant'));
 }else if(path===LEGACY.pathname+'room-guest.html' && !u.search &&
    frag.length===1 && frag[0][0]==='room-entry' && uuid.test(frag[0][1])){
  // Candidate permanent room identity only; NOT an issued private stay token.
  target=new URL('room-guest.html',TARGET);target.hash='room-entry='+frag[0][1];
 }else{return denied('unrecognized');}
 return Object.freeze({status:'public_identity_only_review',destination:target.href,release_authorized:false});
}
module.exports={planLegacyTransition};
