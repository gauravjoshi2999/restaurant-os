const assert=require('node:assert/strict'),{harness}=require('./owner_pro_hotel.test.cjs'),w=require('./fixtures/owner_pro_hotel_data.json');
(async()=>{
const {root,A,module,state}=harness(w),id=w.stays.find(s=>s.status==='reserved').id;
let shared,link,rows={};Object.assign(root,{location:{href:'https://biteos.pages.dev/restaurant-os/#owner/reservations'},setTimeout:(fn,t)=>setTimeout(fn,t).unref(),clearTimeout,open:url=>{shared=new URL(url)}});
A.s.uiLanguage='en';A.ctx.sb={rpc(){}};A.copy=t=>{link=t};const original=A.rpc.bind(A);
A.rpc=async(n,p)=>{
 if(n!=='bite_pc_staff')return original(n,p);
 if(p.p_action==='list')return {enabled:true,rows:structuredClone(rows)};
 assert.equal(p.p_stay,id);
 if(p.p_action==='issue'){rows[id]={status:'issued',revision:'a',expires:new Date(Date.now()+100000).toISOString()};return {token:'x'.repeat(64),revision:'a'}}
 if(p.p_action==='sent'){rows[id].status='sent';return {}}
 if(p.p_action==='review'||p.p_action==='prefill')return {data:{name:'Test form',city:'Test',phone:'0000000000',companions:[],country:'India',time:'12:15',idType:'Aadhaar',last4:'0000'}};
 if(p.p_action==='approve'){rows[id]={status:'approved',revision:'c'};return {}}
 throw Error('unexpected')
};
const sync=async()=>{await module.load(A.scope());await new Promise(r=>setImmediate(r))};
await sync();A.p={id};const detail=()=>A.routes['reservation-detail'].render();
assert.match(detail(),/Generate secure link/);
const act=(op,rev)=>A.actions['h-pc']({id,op,rev});
await act('issue',null);await act('copy','a');await act('share','a');
assert.equal(shared.host,'wa.me');assert.ok(shared.searchParams.get('text').includes(link));assert.match(shared.searchParams.get('text'),/Synthetic QA Hotel/);
await act('sent','a');assert.match(detail(),/Sent/);
rows[id]={status:'submitted',revision:'b'};await sync();
await act('review','b');assert.match(A.dialog.body,/Test form/);
await act('approve','b');assert.match(detail(),/Open prefilled check-in/);
assert.doesNotMatch(detail(),/data-act="h-start"/);
await A.actions['h-start']({bookingId:id});assert.equal(A.s.hotel.draft.guestName,'Test form');
assert.equal(A.s.hotel.draft.pcRevision,'c');
await act('prefill','c');assert.equal(A.s.hotel.draft.guestName,'Test form');
assert.equal(A.s.hotel.draft.bookingId,id);assert.equal(A.s.hotel.draft.maskedConfirmed,false);assert.equal(A.view,'checkin');
assert.equal(A.s.hotel.stays.find(s=>s.id===id).status,'reserved');console.log('PASS owner UI test doubles: share, mark sent, review, approval, check-in draft only')
})().catch(e=>{console.log(e.stack.slice(0,390));process.exitCode=1});
