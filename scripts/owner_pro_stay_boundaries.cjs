const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');

module.exports = async function checkStayBoundaries({db, admin, api, cmd, quote, spec, book, property, rooms, day, stayId, folioId}) {
  async function isolated(id, run) {
    await db.query('savepoint workbook_case');
    try {
      await run();
    } catch (error) {
      throw new Error(id + ': ' + error.message, {cause: error});
    } finally {
      await db.query('rollback to savepoint workbook_case');
      await db.query('release savepoint workbook_case');
    }
    console.log('PASS workflow ' + id);
  }
  const hotelCommand = (action, data) => api('bite_property_command', [property, action, data, randomUUID()]);
  const paid = async id => {
    const ws = await api('bite_owner_pro_hotel_workspace', [property]);
    return Number(ws.folios.find(folio => folio.id === id).totals.paid);
  };
  const plusDays = offset => {
    const value = new Date(day + 'T00:00:00Z');
    value.setUTCDate(value.getUTCDate() + offset);
    return value.toISOString().slice(0, 10);
  };
  const housekeepingOn = () => admin("insert into public.bite_property_ui_preferences(property_id,show_housekeeping) values ($1,true) on conflict(property_id) do update set show_housekeeping=true", [property]);
  for (const [id, state, targetNumber] of [['L007','occupied','102'],['L009','reserved','103'],['L027','occupied','101'],
    ['L028','occupied','102'],['L029','reserved','104'],['L030','cleaning','201'],['L031','blocked','203'],['L008','ready','106']]) {
    await isolated(id, async () => {
      await housekeepingOn();
      const sourceSpec=spec(rooms[6],{arrival_time:'00:01',departure:plusDays(2),departure_time:'11:00'});
      const source=(await book(sourceSpec,{advance:{amount:300,method:'Cash'},security:{amount:100,method:'Cash'}})).stays[0];
      let target=rooms[Number(targetNumber)-101];
      if(!target)target=(await hotelCommand('room_save',{number:targetNumber,room_type:'Synthetic',nightly_rate:1000,adults:2,children:0})).id;
      if(state==='occupied'&&target!==rooms[0])await book(spec(target,{arrival_time:'00:01',departure:plusDays(2),departure_time:'11:00'}));
      if(state==='reserved')await book(spec(target,{mode:'reserve',arrival:plusDays(1),departure:plusDays(2)}));
      if(['cleaning','blocked'].includes(state))await hotelCommand('room_status',{id:target,status:state,note:'Verified synthetic room readiness'});
      const ws=()=>api('bite_owner_pro_hotel_workspace',[property]);
      const initial=await ws();
      const stay=initial.stays.find(row=>row.id===source.id);
      const moveSpec=spec(target,{mode:'amend',move:true,stay_id:source.id,arrival_time:'00:01',departure:plusDays(2),departure_time:'11:00'});
      const move=async()=>{
        const request=await quote(moveSpec);
        return cmd('room_move',{id:source.id,expected_version:stay.owner_pro_version,quote:moveSpec,quote_hash:request.hash,reason:'Guest requested room change'});
      };
      if(state!=='ready') {
        await assert.rejects(move,/room|occupied|unavailable|overlap|ready|clean|inspect/i);
      } else {
        await move();
        const after=await ws();
        assert.equal(after.stays.find(row=>row.id===source.id).room_id,target);
        const beforeTotals=initial.folios.find(f=>f.id===source.folio_id).totals;
        assert.deepEqual(after.folios.find(f=>f.id===source.folio_id).totals,beforeTotals);
      }
    });
  }
  await isolated('L013',async()=>{
    await housekeepingOn();
    const occupied=(await book(spec(rooms[5]),{advance:{amount:1000,method:'Cash'}})).stays[0];
    const request=randomUUID(),payload={stay_ids:[occupied.id],expected_balance:0,cash:0,upi:0,card:0,apply_deposit:false};
    const first=await cmd('checkout',payload,request);
    assert.deepEqual(await cmd('checkout',payload,request),first);
    const tasks=await admin("select count(*)::int n from public.bite_service_tasks where property_id=$1 and room_id=$2 and kind='cleaning' and status not in('cancelled','completed')",[property,rooms[5]]);
    assert.equal(tasks[0].n,1);
  });
  for(const [id,offset] of [['L049',-1],['L050',2],['L051',4]]){
    await isolated(id,async()=>{
      const date=days=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
      const base=spec(rooms[6],{arrival_time:'00:01',departure:date(2),departure_time:'11:00'});
      const stay=(await book(base)).stays[0];
      const view=()=>api('bite_owner_pro_hotel_workspace',[property]);
      const before=await view(),version=before.stays.find(s=>s.id===stay.id).owner_pro_version;
      const total=w=>Number(w.folios.find(f=>f.id===stay.folio_id).totals.charges);
      const amended={...base,mode:'amend',stay_id:stay.id,departure:date(offset)};
      const submit=async()=>{
       const reviewed=await quote(amended);
       return cmd('stay_amend',{id:stay.id,expected_version:version,quote:amended,quote_hash:reviewed.hash,reason:'Guest requested stay amendment'});
      };
      if(offset<0){
       await assert.rejects(submit,/dates|times|departure|arrival/i);
      }else if(offset===2){
       await db.query('savepoint unchanged_terms');
       await assert.rejects(submit,/No stay terms changed/);
       await db.query('rollback to savepoint unchanged_terms');
       const after=await view();
       assert.equal(after.stays.find(s=>s.id===stay.id).owner_pro_version,version);
       assert.equal(total(after),total(before));
      }else{
       await submit();const after=await view();
       assert.equal(total(after)-total(before),(offset-2)*1000);
       assert.equal(after.stays.find(s=>s.id===stay.id).departure,date(offset));
      }
    });
  }
  for (const [roomIndex, firstId] of [[0, 35], [1, 38]]) {
    for (const [offset, amount] of [0, -1, 1000000, 100].entries()) {
      const id = 'L' + String(offset === 3 ? 41 + roomIndex : firstId + offset).padStart(3, '0');
      await isolated(id, async () => {
        const folio = roomIndex === 0 ? folioId : (await book(spec(rooms[roomIndex]))).stays[0].folio_id;
        const before = await paid(folio);
        const payment = () => cmd('payment', {folio_id: folio, amount, method: 'Cash'});
        if (amount === 100) {
          await payment();
          assert.equal(await paid(folio), before + 100);
        } else {
          await assert.rejects(payment, /amount|balance|positive/i);
        }
      });
    }
  }
  await isolated('L006', async () => {
    const request = randomUUID(), payload = {folio_id: folioId, amount: 20, method: 'Cash'};
    const before = await paid(folioId);
    const receipt = await cmd('payment', payload, request);
    assert.deepEqual(await cmd('payment', payload, request), receipt);
    assert.equal(await paid(folioId), before + 20);
  });
  await isolated('L011', () => assert.rejects(() => cmd('charge_add', {id: stayId, folio_id: folioId, amount: -1,
    description: 'Synthetic service', reason: 'Boundary test'}), /amount|positive/i));
  for (const [id, number] of [['L064', '101'], ['L065', ' 101 ']]) {
    await isolated(id, () => assert.rejects(() => hotelCommand('room_save', {number, room_type: 'Synthetic',
      floor: '1', nightly_rate: 1000, adults: 2, children: 0}), /duplicate|unique|already/i));
  }
  for (const [index, status] of ['ready', 'cleaning', 'blocked'].entries()) {
    await isolated('L0' + (43 + index), async () => {
      const change = () => hotelCommand('room_status', {id: rooms[0], status, note: 'Synthetic room check'});
      if (status === 'blocked') {
        await assert.rejects(change, /guest|occupied/i);
      } else {
        await change();
        const stays = await admin("select id from public.bite_stays where room_id=$1 and status='in_house'", [rooms[0]]);
        assert.deepEqual(stays.map(stay => stay.id), [stayId]);
        await assert.rejects(() => quote(spec(rooms[0])), /occupied|overlap|unavailable|inspected/i);
      }
    });
    await isolated('L0' + (46 + index), async () => {
      await hotelCommand('room_status', {id: rooms[1], status, note: 'Synthetic room check'});
      const row = (await admin('select housekeeping from public.bite_rooms where id=$1', [rooms[1]]))[0];
      assert.equal(row.housekeeping, status);
    });
  }
  for (const [id, reversed] of [['L032', true], ['L033', false], ['L034', true]]) {
    await isolated(id, async () => {
      const arrival = new Date(day + 'T00:00:00Z');
      arrival.setUTCDate(arrival.getUTCDate() + (id === 'L034' ? 10 : 1));
      const departure = new Date(arrival);
      if (reversed) departure.setUTCDate(departure.getUTCDate() - 1);
      const draft = spec(rooms[1], {mode:'reserve', arrival:arrival.toISOString().slice(0,10), departure:departure.toISOString().slice(0,10)});
      delete draft.arrival_time;
      delete draft.departure_time;
      await assert.rejects(() => quote(draft), /dates|times|departure|arrival/i);
    });
  }
};
