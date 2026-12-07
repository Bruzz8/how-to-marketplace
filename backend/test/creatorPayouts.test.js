const { test } = require('node:test');
const assert = require('node:assert/strict');
const { requestEarlyWithdrawal } = require('../src/lib/creatorPayouts');

const USER_ID = '123e4567-e89b-42d3-a456-426614174000';
const IDEMPOTENCY_KEY = 'early-withdrawal-test-key-0001';

function fakeDatabase(options = {}) {
  const state = { queries: [], entries: [], payoutValues: null, committed: false, rolledBack: false, released: false };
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
          if (sql.includes('SELECT id, payout_reference, amount_minor')) {
            return options.existing
              ? { rowCount: 1, rows: [{ id: 'payout-existing', payout_reference: 'PAYOUT-EARLY-EXISTING', amount_minor: '4000', currency_code: 'KES', status: 'requested', request_type: 'early_withdrawal' }] }
              : { rowCount: 0, rows: [] };
          }
          if (sql.includes('SELECT creator_id FROM payouts')) return { rowCount: 0, rows: [] };
          if (sql.includes('SELECT id FROM creator_profiles WHERE user_id')) {
            return options.profileStatus === 'missing'
              ? { rowCount: 0, rows: [] }
              : { rowCount: 1, rows: [{ id: 'creator-1' }] };
          }
          if (sql.includes('FROM financial_accounts') && sql.includes('FOR UPDATE')) {
            return options.availableAccount === false
              ? { rowCount: 0, rows: [] }
              : { rowCount: 1, rows: [{ id: 'available-account' }] };
          }
          if (sql.includes('SELECT balance_minor FROM financial_account_balances')) {
            return { rowCount: 1, rows: [{ balance_minor: options.availableMinor || '10000' }] };
          }
          if (sql.includes('INSERT INTO financial_accounts')) return { rowCount: 1, rows: [{ id: 'reserved-account' }] };
          if (sql.includes('INSERT INTO payouts')) {
            state.payoutValues = values;
            return { rowCount: 1, rows: [{ id: 'payout-1', payout_reference: values[0], amount_minor: values[3], currency_code: values[2], status: 'requested', request_type: 'early_withdrawal' }] };
          }
          if (sql.includes('INSERT INTO ledger_transactions')) return { rowCount: 1, rows: [{ id: 'ledger-1' }] };
          if (sql.includes('INSERT INTO ledger_entries')) {
            state.entries.push({ sql, values });
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('UPDATE payouts')) return { rowCount: 1, rows: [] };
          if (sql.includes('FROM payouts p') && sql.includes('JOIN creator_profiles cp')) return { rowCount: 1, rows: [{ id: 'payout-1', creator_id: 'creator-1', payout_reference: 'PAYOUT-EARLY-1', amount_minor: '4000', currency_code: 'KES', user_id: USER_ID, email: 'creator@example.com' }] };
          if (sql.includes('INSERT INTO notifications')) return { rowCount: 1, rows: [{ id: 'notification-1' }] };
          if (sql.includes('INSERT INTO audit_logs')) return { rowCount: 1, rows: [] };
          throw new Error('Unexpected payout query: ' + sql);
        },
        release() { state.released = true; },
      };
    },
  };
}

test('creator can reserve a requested amount from available earnings in its own currency', async () => {
  const database = fakeDatabase({ availableMinor: '10000' });
  const result = await requestEarlyWithdrawal(database, USER_ID, '4000', 'KES', IDEMPOTENCY_KEY);
  assert.equal(result.duplicate, false);
  assert.equal(result.payout.amount_minor, '4000');
  assert.equal(database.state.payoutValues[3], '4000');
  assert.equal(database.state.entries.length, 1);
  assert.equal(database.state.entries[0].values[1], 'available-account');
  assert.equal(database.state.entries[0].values[2], '4000');
  assert.equal(database.state.entries[0].values[3], 'reserved-account');
  assert.equal(
    database.state.queries.filter(
      query => query.sql.includes('INSERT INTO notifications')
    ).length,
    1
  );
  assert.equal(database.state.committed, true);
  assert.equal(database.state.rolledBack, false);
  assert.equal(database.state.released, true);
  assert.ok(database.state.queries.some(query => query.sql.includes('FOR UPDATE')));
  assert.ok(database.state.queries.some(query => query.sql.includes('creator.early_withdrawal_requested')));
});

test('creator cannot withdraw more than available earnings', async () => {
  const database = fakeDatabase({ availableMinor: '1000' });
  await assert.rejects(
    requestEarlyWithdrawal(database, USER_ID, '1001', 'KES', IDEMPOTENCY_KEY),
    error => error.status === 409 && /exceeds your available earnings/i.test(error.message)
  );
  assert.equal(database.state.payoutValues, null);
  assert.equal(database.state.entries.length, 0);
  assert.equal(database.state.rolledBack, true);
});

test('creator cannot withdraw pending earnings when no available account exists', async () => {
  const database = fakeDatabase({ availableAccount: false });
  await assert.rejects(
    requestEarlyWithdrawal(database, USER_ID, '100', 'KES', IDEMPOTENCY_KEY),
    error => error.status === 409 && /no available earnings/i.test(error.message)
  );
  assert.equal(database.state.payoutValues, null);
  assert.equal(database.state.rolledBack, true);
});

test('repeated early withdrawal request with the same idempotency key returns the original payout', async () => {
  const database = fakeDatabase({ existing: true });
  const result = await requestEarlyWithdrawal(database, USER_ID, '4000', 'KES', IDEMPOTENCY_KEY);
  assert.equal(result.duplicate, true);
  assert.equal(result.payout.id, 'payout-existing');
  assert.equal(database.state.payoutValues, null);
  assert.equal(database.state.entries.length, 0);
  assert.equal(database.state.committed, true);
});

test('a creator can withdraw already-available earnings even if publishing access is suspended', async () => {
  const database = fakeDatabase({ profileStatus: 'suspended' });
  const result = await requestEarlyWithdrawal(database, USER_ID, '100', 'KES', IDEMPOTENCY_KEY);
  assert.equal(result.payout.amount_minor, '100');
  assert.equal(database.state.committed, true);
});

test('early withdrawal validates positive minor-unit amount, currency and idempotency key', async () => {
  const database = fakeDatabase();
  await assert.rejects(requestEarlyWithdrawal(database, USER_ID, '0', 'KES', IDEMPOTENCY_KEY), error => error.status === 400);
  await assert.rejects(requestEarlyWithdrawal(database, USER_ID, '100', 'KESX', IDEMPOTENCY_KEY), error => error.status === 400);
  await assert.rejects(requestEarlyWithdrawal(database, USER_ID, '100', 'KES', 'bad'), error => error.status === 400);
  assert.equal(database.state.queries.length, 0);
});
