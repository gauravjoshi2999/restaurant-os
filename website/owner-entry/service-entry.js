// Preserve issued service links on the customer callback origin. This does not grant access.
(function(){
 'use strict';
 const q=new URLSearchParams(location.search),h=new URLSearchParams(location.hash.slice(1));
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
 const token=/^[a-f0-9]{64}$/;
 const direct=q.get('direct')==='1'&&uuid.test(q.get('restaurant')||'');
 const callback=(!location.hash&&q.get('code'))||(h.get('access_token')&&h.get('refresh_token'))||h.has('error');
 const payment=q.get('live_checkout_return')||(q.get('cashfree_return')==='1'&&q.get('order_id'));
 const bill=location.hash==='#guest-bill'||(h.size===1&&token.test(h.get('stay')||''));
 const room=h.size===1&&(token.test(h.get('room')||'')||uuid.test(h.get('room-entry')||''));
 if(room){
  const target=new URL('room-guest.html',location.href);
  target.search='';target.hash=location.hash;
  document.documentElement.classList.add('bite-exit');
  location.replace(target.href);return;
 }
 if(bill||direct||callback||payment)return;
 document.documentElement.classList.add('bite-exit');
 location.replace('/');
})();
