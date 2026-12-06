const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getCreatorPayoutStatement } = require('../src/lib/creatorPayoutStatements');

const CREATOR_ID = '123e4567-e89b-42d3-a456-426614174000';

function fakeDatabase() {
  const queries = [];
  return {
    queries,
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (sql.includes('COUNT(*)::int AS total')) return { rowCount: 1, rows: [{ total: 21 }] };
      if (sql.includes('GROUP BY currency_code')) return { rowCount: 2, rows: [
        { currency_code: 'KES', payout_count: 2, total_requested_minor: '3500', paid_minor: '1000', in_progress_minor: '1000', failed_held_minor: '1500', cancelled_minor: '0' },
        { currency_code: 'USD', payout_count: 1, total_requested_minor: '2500', paid_minor: '2500', in_progress_minor: '0', failed_held_minor: '0', cancelled_minor: '0' },
      ] };
      if (sql.includes('FROM payouts p')) return { rowCount: 1, rows: [{
        id: 'payout-1', payout_reference: 'PAYOUT-EARLY-123', request_type: 'early_withdrawal',
        currency_code: 'KES', amount_minor: '1500', status: 'failed',
        reservation_transaction_reference: 'LEDGER-RESERVE-1',
        attempts: [{ id: 'attempt-1', attempt_number: 1, provider: 'paystack',
          provider_reference: 'payout_reference_123456', status: 'failed',
          failure_reason: 'Provider rejected the destination.' }],
      }] };
      throw new Error('Unexpected statement query: ' + sql);
    },
  };
}

test('creator payout statement returns individual history, attempts and currency-separated totals', async () => {
  const database = fakeDatabase();
  const result = await getCreatorPayoutStatement(database, CREATOR_ID, { page: '2', pageSize: '10' });
  assert.equal(result.history.length, 1);
  assert.equal(result.history[0].attempts[0].failure_reason, 'Provider rejected the destination.');
  assert.equal(result.history[0].reservation_transaction_reference, 'LEDGER-RESERVE-1');
  assert.equal(result.statements.length, 2);
  assert.equal(result.statements[0].currency_code, 'KES');
  assert.equal(result.statements[1].currency_code, 'USD');
  assert.equal(result.statements[0].failed_held_minor, '1500');
  assert.deepEqual(result.pagination, { page: 2, pageSize: 10, total: 21, totalPages: 3, hasMore: true });
  assert.ok(database.queries.every(query => query.values[0] === CREATOR_ID));
  assert.equal(database.queries[0].values[1], 10);
  assert.equal(database.queries[0].values[2], 10);
  assert.ok(database.queries[0].sql.includes('WHERE p.creator_id = $1'));
});

test('creator payout statement rejects invalid pagination and creator IDs before querying', async () => {
  const database = fakeDatabase();
  await assert.rejects(getCreatorPayoutStatement(database, CREATOR_ID, { page: '0' }), error => error.status === 400);
  await assert.rejects(getCreatorPayoutStatement(database, 'not-a-creator-id'), error => error.status === 400);
  assert.equal(database.queries.length, 0);
});

test('creator payout statement reports an empty history with one empty page', async () => {
  const database = fakeDatabase();
  database.query = async (sql, values = []) => {
    database.queries.push({ sql, values });
    if (sql.includes('COUNT(*)::int AS total')) return { rowCount: 1, rows: [{ total: 0 }] };
    if (sql.includes('GROUP BY currency_code')) return { rowCount: 0, rows: [] };
    if (sql.includes('FROM payouts p')) return { rowCount: 0, rows: [] };
    throw new Error('Unexpected statement query: ' + sql);
  };
  const result = await getCreatorPayoutStatement(database, CREATOR_ID);
  assert.deepEqual(result.pagination, { page: 1, pageSize: 20, total: 0, totalPages: 1, hasMore: false });
  assert.deepEqual(result.history, []);
});
