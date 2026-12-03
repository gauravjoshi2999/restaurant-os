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
