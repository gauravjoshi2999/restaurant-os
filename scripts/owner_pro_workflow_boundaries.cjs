const assert = require('node:assert/strict');

// Each case uses the same committed fixture and discards its own writes.
module.exports = async function checkWorkflowBoundaries({db, call, workspace, dates, stock, supplierPayment, customer}) {
  async function check(id, run) {
    await db.query('begin');
    try {
      await run();
    } catch (error) {
      throw new Error(id + ': ' + error.message, {cause: error});
    } finally {
      await db.query('rollback');
    }
    console.log('PASS workflow ' + id);
  }

  for (const [id, amount] of [['L094', 1], ['L095', 5], ['L096', 1000000], ['L097', -1]]) {
    await check(id, async () => {
      const balance = async () => (await workspace()).customers.find(row => row.id === customer).balancePaise;
      const before = await balance();
      const collect = () => call('customer_receipt', {id: customer, amount, day: dates.day, method: 'cash', reference: id});
      if (amount <= 0 || amount * 100 > before) {
        await assert.rejects(collect, /amount|balance|outstanding|due/i);
      } else {
        await collect();
        assert.equal(await balance(), before - amount * 100);
      }
    });
  }
  for (const [id, amount] of [['L098', 1], ['L099', 1000000], ['L100', -1]]) {
    await check(id, async () => {
      const paid = async () => (await workspace()).purchases.find(row => row.id === supplierPayment.billId)
        .payments.reduce((sum, payment) => sum + payment.amountPaise, 0);
      const before = await paid();
      const pay = () => call('supplier_payment', {...supplierPayment, amount, reference: id});
      if (amount !== 1) {
        await assert.rejects(pay, /amount|exceeds/i);
      } else {
        await pay();
        assert.equal(await paid(), before + 100);
      }
    });
  }
  for (const [id, change] of [['L101', -1], ['L102', -5], ['L103', -1000000], ['L104', 1], ['L105', 5]]) {
    await check(id, async () => {
      const onHand = async () => (await workspace()).stock.find(item => item.id === stock).quantity;
      const before = await onHand();
      const adjust = () => call('stock_count', {id: stock, before, after: before + change, day: dates.day,
        reason: 'Physical count', note: 'Verified stock adjustment for ' + id});
      if (before + change < 0) {
        await assert.rejects(adjust, /invalid count/i);
      } else {
        await adjust();
        assert.equal(await onHand(), before + change);
      }
    });
  }
  const employee = async () => (await call('staff_save', {name: 'Synthetic boundary employee', role: 'Chef',
    joined: dates.month, salary: '1000', note: 'Disposable workflow fixture'})).id;
  for (const [id, status] of [['L106', 'Present'], ['L107', 'Absent'], ['L108', 'Half-day'], ['L110', 'Holiday']]) {
    await check(id, async () => {
      const staffId = await employee();
      const result = await call('attendance_save', {id: staffId, day: dates.day, status, inTime: '', outTime: '',
        note: 'Synthetic shift review', expectedUpdated: null});
      const row = (await workspace()).attendance.find(entry => entry.id === result.id);
      assert.equal(row.status, status);
    });
  }
  for (const [id, amount] of [['L111', 100], ['L112', 500], ['L113', -10]]) {
    await check(id, async () => {
      const staffId = await employee();
      const record = () => call('staff_advance', {id: staffId, month: dates.day.slice(0, 7),
        amount, day: dates.day, method: 'cash', reference: id});
      if (amount < 0) {
        await assert.rejects(record, /valid amount/i);
      } else {
        await record();
        const advances = (await workspace()).advances.filter(row => row.staffId === staffId);
        assert.deepEqual(advances.map(row => row.amountPaise), [amount * 100]);
      }
    });
  }
  for (const [id, days] of [['L114', 1], ['L115', 7], ['L116', 0], ['L117', 31]]) {
    await check(id, async () => {
      const staffId = await employee();
      const end = new Date(dates.day + 'T00:00:00Z');
      end.setUTCDate(end.getUTCDate() + days - 1);
      const save = () => call('leave_save', {staffId, from: dates.day, to: end.toISOString().slice(0, 10),
        type: 'Unpaid', reason: 'Synthetic leave length check'});
      if (!days) {
        await assert.rejects(save, /leave dates/i);
      } else {
        const result = await save();
        const row = (await workspace()).leaves.find(leave => leave.id === result.id);
        assert.equal(row.status, 'Pending');
        assert.equal(row.from, dates.day);
        assert.equal(row.to, end.toISOString().slice(0, 10));
      }
    });
  }
  await check('L020', async () => {
    await assert.rejects(() => call('expense_save', {title: 'Synthetic invalid expense', amount: -1,
      day: dates.day, category: 'Other', workspace: 'restaurant', initialMethod: 'unpaid'}), /valid amount/i);
  });
};
