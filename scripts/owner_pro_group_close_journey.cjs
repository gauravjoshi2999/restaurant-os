'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');

module.exports=async function groupCloseJourney({rpc,q,admin,pid,rid,guest,day,registration,lines,pass,rejected}){
 const hotel=()=>rpc('bite_owner_pro_hotel_workspace',[pid]);
 const command=(action,payload,key)=>rpc('bite_owner_pro_hotel_command',[pid,action,payload,key]);
 async function replay(send){
  const key=randomUUID(),first=await send(key);
  assert.deepEqual(await send(key),first);
  return first;
 }
 const rooms=[];
 for(const number of ['QA-J1','QA-J2']){
  const room=await rpc('bite_property_command',[pid,'room_save',{number,room_type:'Journey fixture',nightly_rate:1000,adults:2,children:0},randomUUID()]);
  rooms.push({room_id:room.id,nightly_rate:1000,adults:1,children:0});
 }
 const {tomorrow,business_day}= (await admin("select ($1::date+1)::text tomorrow,private.owner_ops_business_day(now())::text business_day",[day]))[0];
 const spec={mode:'reserve',arrival:day,departure:tomorrow,arrival_time:'00:01',departure_time:'11:00',rooms};
 const quote=await rpc('bite_owner_pro_hotel_quote',[pid,spec]);
 const booking=await replay(key=>command('book',{quote:spec,quote_hash:quote.hash,guest_id:guest,source:'phone',
  advance:{amount:350,method:'Bank Transfer',account_note:'Synthetic Receiver',verified:false}},key));
 const ids=booking.stays.map(s=>s.id),folios=booking.stays.map(s=>s.folio_id);
 assert.equal(new Set(folios).size,2);
 const reserved=await hotel();
 const arrivals=Object.fromEntries(ids.map(id=>[id,{version:reserved.stays.find(s=>s.id===id).owner_pro_version,registration}]));
 const arrived=await replay(key=>rpc('bite_owner_pro_group_arrival',[pid,booking.group_id,arrivals,key]));
 assert.deepEqual(arrived.stays.map(s=>s.folio_id).sort(),folios.slice().sort());
 const advances=(await hotel()).entries.filter(x=>folios.includes(x.folio_id)&&x.kind==='advance');
 assert.equal(advances.length,1);const advance=advances[0];
 assert.equal(Number(advance.amount),350);assert.equal(advance.account_note,'Synthetic Receiver');assert.equal(advance.status,'pending');
 await rpc('bite_property_command',[pid,'payment_confirm',{folio_id:advance.folio_id,id:advance.id,reference:'QA-BANK-350',description:'Synthetic receipt checked'},randomUUID()]);
 const foodQuote=await rpc('bite_owner_pos_quote_v1',[rid,pid,lines,'room-service']);
 const issued=await replay(key=>rpc('bite_owner_room_issue_v1',[rid,pid,key,{folio_id:folios[1],service:'room-service',lines,
  quote_token:foodQuote.quote_token,discount_amount:'0.00',discount_reason:'',note:'Group room service'}]));
 const food=(await q('select folio_id,amount from public.bite_folio_entries where source_order_id=$1',[issued.order_id]));
 assert.equal(food.length,1);assert.equal(food[0].folio_id,folios[1]);assert.equal(Number(food[0].amount),40.10);
 const balances=(await hotel()).folios.filter(f=>folios.includes(f.id));
 const duePaise=balances.reduce((sum,f)=>sum+Math.round(Number(f.totals.balance)*100),0);
 assert.equal(duePaise,169010);
 const settle={stay_ids:ids,expected_balance:duePaise/100,cash:duePaise/100,upi:0,card:0,apply_deposit:false,allow_credit:false};
 await rejected('Group checkout waits for the outstanding room POS task',()=>command('checkout',settle,randomUUID()),/outstanding room-service/i);
 const [task]=await q('select id,status from public.bite_service_tasks where order_id=$1',[issued.order_id]);
 const transitions={requested:'in_progress',assigned:'in_progress',in_progress:'ready',ready:'completed'};
 for(let state=task.status;state!=='completed';state=transitions[state]){
  assert.ok(transitions[state]);
  await replay(key=>command('service_next',{id:task.id},key));
  const [updated]=await q('select status from public.bite_service_tasks where id=$1',[task.id]);
  assert.equal(updated.status,transitions[state]);
 }
 const checkout=await replay(key=>command('checkout',settle,key));
 assert.equal(checkout.stays.length,2);assert.equal(new Set(checkout.stays.map(s=>s.invoice.number)).size,2);
 const ops=()=>rpc('owner_operations_workspace',[pid,rid,business_day,business_day,business_day,business_day,business_day.slice(0,7)+'-01']);
 const workspace=await ops();
 const sales=workspace.ledger.filter(e=>e.kind==='sale'&&folios.includes(e.ref));
 assert.equal(sales.length,2);assert.equal(sales.reduce((n,e)=>n+e.amountPaise,0),204010);
 assert(!workspace.ledger.some(e=>e.kind==='sale'&&e.ref===issued.order_id));
 assert(checkout.stays.every(s=>s.invoice?.number));
 const collections=workspace.ledger.filter(e=>folios.includes(e.ref)&&e.kind==='collection');
 const sum=(method)=>collections.filter(e=>e.method===method).reduce((n,e)=>n+e.amountPaise,0);
 assert.equal(sum('bank'),35000);assert.equal(sum('cash'),169010);
 const cash=workspace.ledger.filter(e=>e.day===business_day&&e.method==='cash'&&!e.depositApplied)
  .reduce((n,e)=>n+(e.direction==='in'?e.amountPaise:e.direction==='out'?-e.amountPaise:0),0);
 const snapshot=workspace.cashSnapshots[business_day];
 const counted=snapshot.openingPaise+cash;
 await replay(key=>rpc('owner_operations_command',[pid,rid,'cash_close',{day:business_day,opening:String(snapshot.openingPaise/100),
  countedPaise:counted,expectedPaise:counted,sourceHash:snapshot.sourceHash,reviewed:'on',note:'Synthetic counted cash reconciled'},key]));
 const closings=(await ops()).cashClosings.filter(x=>x.day===business_day&&x.status==='closed');
 assert.equal(closings.length,1);assert.equal(closings[0].variancePaise,0);
 assert.equal(closings[0].countedPaise,counted);assert.equal(closings[0].expectedPaise,counted);
 for(const receipt of collections)assert(closings[0].entryIds.includes(receipt.id));
 pass('Two-room reservation, named bank advance, group arrival, replayed room POS, two original invoices, collected cash and one daily closing reconcile end-to-end');
};
