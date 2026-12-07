const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  previousCompletedWeek,
  createWeeklyPayoutBatches,
} = require('../src/lib/weeklyPayouts');

function fakeDatabase(options = {}) {
  const state = { queries: [], batches: [], payouts: [], ledgerEntries: [], committed: false, rolledBack: false };
  return {
    state,
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) {
            if (sql === 'COMMIT') state.committed = true;
            if (sql === 'ROLLBACK') state.rolledBack = true;
            return { rowCount: 0, rows: [] };
          }
          if (sql.includes('FROM creator_financial_balances')) {
            return { rowCount: options.balances?.length ?? 0, rows: options.balances || [] };
          }
          if (sql.includes('INSERT INTO payout_batches')) {
            state.batches.push({ sql, values });
            return options.existingBatch
              ? { rowCount: 0, rows: [] }
              : { rowCount: 1, rows: [{ id: `batch-${values[3]}` }] };
          }
          if (sql.includes('FROM financial_accounts') && sql.includes('FOR UPDATE')) {
            return { rowCount: 1, rows: [{ id: `available-${values[0]}-${values[1]}` }] };
          }
          if (sql.includes('FROM financial_account_balances')) {
            return { rowCount: 1, rows: [{ balance_minor: options.amounts?.[values[0]] || '0' }] };
          }
          if (sql.includes('INSERT INTO payouts')) {
            state.payouts.push({ sql, values });
            return { rowCount: 1, rows: [{ id: `payout-${values[1]}-${values[3]}` }] };
          }
          if (sql.includes('INSERT INTO financial_accounts')) {
            return { rowCount: 1, rows: [{ id: `reserved-${values[0]}-${values[3]}` }] };
          }
          if (sql.includes('INSERT INTO ledger_transactions')) {
            return { rowCount: 1, rows: [{ id: `ledger-${values[2]}` }] };
          }
          if (sql.includes('INSERT INTO ledger_entries')) {
            state.ledgerEntries.push({ sql, values });
            if (options.failLedger) throw new Error('ledger insert failed');
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('UPDATE payouts')) return { rowCount: 1, rows: [] };
          if (sql.includes('FROM payouts p') && sql.includes('JOIN creator_profiles cp')) return { rowCount: 1, rows: [{ id: values[0], creator_id: 'creator-1', payout_reference: 'PAYOUT-WEEKLY-1', amount_minor: '1000', currency_code: 'KES', user_id: 'creator-user-1', email: 'creator@example.com' }] };
          if (sql.includes('INSERT INTO notifications')) return { rowCount: 1, rows: [{ id: 'notification-1' }] };
          if (sql.includes('DELETE FROM payout_batches')) return { rowCount: 1, rows: [] };
          throw new Error('Unexpected weekly payout query: ' + sql);
        },
        release() {},
      };
    },
  };
}

test('previous completed payout week uses UTC Monday-to-Sunday boundaries', () => {
  assert.deepEqual(previousCompletedWeek(new Date('2026-12-06T18:00:00.000Z')), {
    periodStart: '2026-11-23', periodEnd: '2026-11-29',
  });
  assert.deepEqual(previousCompletedWeek(new Date('2026-12-07T00:05:00.000Z')), {
    periodStart: '2026-11-30', periodEnd: '2026-12-06',
  });
});

test('weekly payout batches reserve every positive available balance separately by currency', async () => {
  const database = fakeDatabase({
    balances: [
      { creator_id: 'creator-1', currency_code: 'KES' },
      { creator_id: 'creator-2', currency_code: 'KES' },
      { creator_id: 'creator-3', currency_code: 'USD' },
    ],
    amounts: {
      'available-creator-1-KES': '1000',
      'available-creator-2-KES': '2000',
      'available-creator-3-USD': '3000',
    },
  });
  const result = await createWeeklyPayoutBatches(database, { now: new Date('2026-12-07T01:00:00.000Z') });
  assert.deepEqual(result, { batchesCreated: 2, payoutsCreated: 3 });
  assert.equal(database.state.batches.length, 2);
  assert.equal(database.state.payouts.length, 3);
  assert.equal(database.state.ledgerEntries.length, 3);
  assert.equal(
    database.state.queries.filter(
      query => query.sql.includes('INSERT INTO notifications')
    ).length,
    3
  );
  assert.equal(database.state.committed, true);
  assert.equal(database.state.rolledBack, false);
  assert.deepEqual(database.state.payouts.map(payout => payout.values[3]).sort(), ['KES', 'KES', 'USD']);
  assert.deepEqual(database.state.payouts.map(payout => payout.values[4]).sort(), ['1000', '2000', '3000']);
  assert.ok(database.state.queries.some(query => query.sql.includes("WHERE available_minor > 0")));
  assert.ok(database.state.queries.every(query => !query.sql.includes('SUM(') || query.sql.includes('financial_account_balances')));
});

test('weekly payout batch creation is idempotent when the currency period already exists', async () => {
  const database = fakeDatabase({
    balances: [{ creator_id: 'creator-1', currency_code: 'KES' }],
    existingBatch: true,
  });
  const result = await createWeeklyPayoutBatches(database, { now: new Date('2026-12-07T01:00:00.000Z') });
  assert.deepEqual(result, { batchesCreated: 0, payoutsCreated: 0 });
  assert.equal(database.state.payouts.length, 0);
  assert.equal(database.state.committed, true);
});

test('weekly payout reservation rolls back the batch and payout if ledger posting fails', async () => {
  const database = fakeDatabase({
    balances: [{ creator_id: 'creator-1', currency_code: 'KES' }],
    amounts: { 'available-creator-1-KES': '1000' },
    failLedger: true,
  });
  await assert.rejects(
    createWeeklyPayoutBatches(database, { now: new Date('2026-12-07T01:00:00.000Z') }),
    /ledger insert failed/
  );
  assert.equal(database.state.rolledBack, true);
  assert.equal(database.state.committed, false);
});
