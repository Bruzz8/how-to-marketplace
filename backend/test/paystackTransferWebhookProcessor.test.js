const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  reconcilePaystackTransferEvent,
  processPaystackTransferWebhookEvents,
} = require('../src/lib/paystackTransferWebhookProcessor');

function fakeDatabase(options = {}) {
  const state = { queries: [], committed: false, rolledBack: false, released: false, payoutStatus: options.payoutStatus || 'processing', attemptStatus: options.attemptStatus || 'processing' };
  const payout = {
    attempt_id: 'attempt-1',
    attempt_status: state.attemptStatus,
    id: '123e4567-e89b-42d3-a456-426614174000',
    creator_id: 'creator-1',
    currency_code: 'KES',
    amount_minor: '1200',
    payout_status: state.payoutStatus,
  };
  return {
    state,
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
            if (sql === 'COMMIT') state.committed = true;
            if (sql === 'ROLLBACK') state.rolledBack = true;
            return { rowCount: 0, rows: [] };
          }
          if (sql.includes('FROM payout_attempts pa')) {
            return options.missingAttempt ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [payout] };
          }
          if (sql.includes('INSERT INTO financial_accounts')) {
            return { rowCount: 1, rows: [{ id: values[2] + '-account' }] };
          }
          if (sql.includes('INSERT INTO ledger_transactions')) {
            return options.duplicateLedger ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ id: 'ledger-transaction-1' }] };
          }
          if (sql.includes('INSERT INTO ledger_entries')) return { rowCount: 2, rows: [] };
          if (sql.includes('UPDATE payout_attempts')) {
            state.attemptStatus = values[0] ? 'successful' : 'failed';
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('UPDATE payouts')) {
            state.payoutStatus = values[0] || (sql.includes("status = 'paid'") ? 'paid' : 'failed');
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('FROM payouts p') && sql.includes('JOIN creator_profiles cp')) return { rowCount: 1, rows: [{ id: payout.id, creator_id: payout.creator_id, payout_reference: 'PAYOUT-TEST', amount_minor: payout.amount_minor, currency_code: payout.currency_code, user_id: 'creator-user-1', email: 'creator@example.com' }] };
          if (sql.includes('INSERT INTO notifications')) return { rowCount: 1, rows: [{ id: 'notification-1' }] };
          if (sql.includes('INSERT INTO audit_logs')) return { rowCount: 1, rows: [] };
          if (sql.includes('UPDATE payment_webhook_events')) return { rowCount: 1, rows: [] };
          throw new Error('Unexpected test query: ' + sql);
        },
        release() { state.released = true; },
      };
    },
  };
}

function event(type) {
  return {
    id: 'event-1',
    event_type: type,
    payload: { data: { reference: 'payout_reference_123', amount: 1200, currency: 'KES' } },
  };
}

const verifySuccess = async reference => ({ reference, status: 'success', amountMinor: 1200, currencyCode: 'KES' });
const verifyFailed = async reference => ({ reference, status: 'failed', amountMinor: 1200, currencyCode: 'KES' });
const verifyReversed = async reference => ({ reference, status: 'reversed', amountMinor: 1200, currencyCode: 'KES' });

test('transfer.success posts reserved-to-paid ledger movement and marks payout paid', async () => {
  const db = fakeDatabase();
  const result = await reconcilePaystackTransferEvent(db, event('transfer.success'), { verifyTransfer: verifySuccess });
  assert.equal(result.status, 'success');
  assert.equal(db.state.committed, true);
  assert.equal(db.state.released, true);
  assert.ok(db.state.queries.some(q => q.values.includes('creator_reserved')));
  assert.ok(db.state.queries.some(q => q.values.includes('creator_paid')));
  assert.ok(db.state.queries.some(q => q.sql.includes("status = 'paid'")));
  assert.ok(
    db.state.queries.some(
      q =>
        q.sql.includes('INSERT INTO notifications') &&
        q.values.includes('payout_status:123e4567-e89b-42d3-a456-426614174000:paid:attempt-1')
    )
  );
});

test('transfer.failed marks attempt and payout failed without releasing reserved earnings', async () => {
  const db = fakeDatabase();
  const result = await reconcilePaystackTransferEvent(db, event('transfer.failed'), { verifyTransfer: verifyFailed });
  assert.equal(result.status, 'failed');
  assert.equal(db.state.committed, true);
  assert.ok(!db.state.queries.some(q => q.sql.includes('INSERT INTO ledger_entries')));
  assert.ok(db.state.queries.some(q => q.sql.includes('reserved earnings remain reserved')));
  assert.ok(
    db.state.queries.some(
      q =>
        q.sql.includes('INSERT INTO notifications') &&
        q.values.includes('payout_status:123e4567-e89b-42d3-a456-426614174000:failed:attempt-1')
    )
  );
});

test('transfer.reversed moves paid earnings back to available with a new immutable ledger transaction', async () => {
  const db = fakeDatabase({ payoutStatus: 'paid', attemptStatus: 'successful' });
  const result = await reconcilePaystackTransferEvent(db, event('transfer.reversed'), { verifyTransfer: verifyReversed });
  assert.equal(result.status, 'reversed');
  assert.ok(db.state.queries.some(q => q.values.includes('creator_paid')));
  assert.ok(db.state.queries.some(q => q.values.includes('creator_available')));
  assert.ok(db.state.queries.some(q => q.values.some(value => String(value).startsWith('creator-payout-reversed:'))));
  assert.ok(
    db.state.queries.some(
      q =>
        q.sql.includes('INSERT INTO notifications') &&
        q.values.includes('payout_status:123e4567-e89b-42d3-a456-426614174000:reversed:attempt-1')
    )
  );
});

test('mismatched provider verification is rejected and transaction rolls back', async () => {
  const db = fakeDatabase();
  await assert.rejects(
    reconcilePaystackTransferEvent(db, event('transfer.success'), {
      verifyTransfer: async reference => ({ reference, status: 'failed', amountMinor: 1200, currencyCode: 'KES' }),
    }),
    /does not match the signed event/
  );
  assert.equal(db.state.rolledBack, false);
  assert.equal(db.state.queries.length, 0);
});

test('unknown transfer references are rejected without changing payout records', async () => {
  const db = fakeDatabase({ missingAttempt: true });
  await assert.rejects(
    reconcilePaystackTransferEvent(db, event('transfer.success'), { verifyTransfer: verifySuccess }),
    /does not match a stored payout attempt/
  );
  assert.equal(db.state.rolledBack, true);
});

test('duplicate successful webhook for an already paid payout is idempotent', async () => {
  const db = fakeDatabase({ payoutStatus: 'paid', attemptStatus: 'successful' });
  const result = await reconcilePaystackTransferEvent(db, event('transfer.success'), { verifyTransfer: verifySuccess });
  assert.equal(result.duplicate, true);
  assert.equal(db.state.committed, true);
  assert.ok(!db.state.queries.some(q => q.sql.includes('INSERT INTO ledger_transactions')));
});

test('transfer webhook worker does not claim or process events while transfers are disabled', async () => {
  const prior = process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED;
  delete process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED;
  try {
    const result = await processPaystackTransferWebhookEvents({ query: async () => { throw new Error('must not query'); } });
    assert.deepEqual(result, { claimed: 0, processed: 0, failed: 0 });
  } finally {
    if (prior === undefined) delete process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED;
    else process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED = prior;
  }
});
