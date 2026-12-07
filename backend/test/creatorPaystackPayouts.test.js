const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initiateApprovedPaystackPayout } = require('../src/lib/creatorPaystackPayouts');

const PAYOUT_ID = '123e4567-e89b-42d3-a456-426614174000';

async function withPayoutEnvironment(callback, live = false) {
  const previous = {
    enabled: process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED,
    live: process.env.PAYSTACK_PAYOUT_LIVE_ENABLED,
    key: process.env.PAYSTACK_SECRET_KEY,
  };
  process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED = 'true';
  process.env.PAYSTACK_SECRET_KEY = live ? 'sk_live_example' : 'sk_test_example';
  if (live) delete process.env.PAYSTACK_PAYOUT_LIVE_ENABLED;
  try { return await callback(); }
  finally {
    if (previous.enabled === undefined) delete process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED;
    else process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED = previous.enabled;
    if (previous.live === undefined) delete process.env.PAYSTACK_PAYOUT_LIVE_ENABLED;
    else process.env.PAYSTACK_PAYOUT_LIVE_ENABLED = previous.live;
    if (previous.key === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = previous.key;
  }
}

function fakeDatabase(options = {}) {
  const state = {
    queries: [],
    committed: false,
    rolledBack: false,
    released: false,
    payoutStatus: options.payoutStatus || 'approved',
    attemptStatus: options.attempt?.status || null,
    attempt: options.attempt || null,
    attemptInsert: null,
    attemptUpdates: [],
    payoutUpdates: [],
  };
  const payout = {
    id: PAYOUT_ID,
    creator_id: 'creator-1',
    currency_code: options.currencyCode || 'KES',
    amount_minor: options.amountMinor || '1200',
    status: state.payoutStatus,
    ledger_transaction_id: options.ledgerTransactionId === null ? null : 'ledger-reservation-1',
  };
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
          if (sql.includes('FROM payouts WHERE id = $1 FOR UPDATE')) {
            return options.missingPayout ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ ...payout, status: state.payoutStatus }] };
          }
          if (sql.includes('FROM creator_payout_destinations')) {
            return options.noDestination ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ provider_recipient_code: 'RCP_1234567890' }] };
          }
          if (sql.includes('FROM payout_attempts')) {
            return state.attempt ? { rowCount: 1, rows: [state.attempt] } : { rowCount: 0, rows: [] };
          }
          if (sql.includes('INSERT INTO payout_attempts')) {
            state.attemptInsert = values;
            state.attempt = {
              id: 'attempt-1',
              provider_reference: values[1],
              attempt_number: values[2],
              status: 'pending',
            };
            state.attemptStatus = 'pending';
            return { rowCount: 1, rows: [state.attempt] };
          }
          if (sql.includes('UPDATE payouts SET status =')) {
            state.payoutStatus = sql.includes("status = 'failed'") ? 'failed' : 'processing';
            state.payoutUpdates.push(values);
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('FROM payouts p') && sql.includes('JOIN creator_profiles cp')) return { rowCount: 1, rows: [{ id: PAYOUT_ID, creator_id: 'creator-1', payout_reference: 'PAYOUT-TEST', amount_minor: '1200', currency_code: 'KES', user_id: 'creator-user-1', email: 'creator@example.com' }] };
          if (sql.includes('INSERT INTO notifications')) return { rowCount: 1, rows: [{ id: 'notification-1' }] };
          if (sql.includes('UPDATE payout_attempts')) {
            state.attemptUpdates.push(values);
            if (values[1] === true) state.attemptStatus = 'failed';
            else if (values[1] === false) state.attemptStatus = 'pending';
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('INSERT INTO audit_logs')) return { rowCount: 1, rows: [] };
          throw new Error('Unexpected payout orchestration query: ' + sql);
        },
        release() { state.released = true; },
      };
    },
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('UPDATE payout_attempts')) {
        state.attemptUpdates.push(values);
        if (values[1] === true) state.attemptStatus = 'failed';
        else if (values[1] === false) state.attemptStatus = 'pending';
        else state.attemptStatus = 'processing';
        return { rowCount: 1, rows: [{ ...state.attempt, status: state.attemptStatus }] };
      }
      if (sql.includes('UPDATE payouts SET status =')) {
        state.payoutStatus = 'failed';
        return { rowCount: 1, rows: [] };
      }
      throw new Error('Unexpected root payout query: ' + sql);
    },
  };
}

test('only an approved KES payout with a ledger reservation and active destination can be submitted', async () => {
  await withPayoutEnvironment(async () => {
    const database = fakeDatabase();
    let submitted;
    const result = await initiateApprovedPaystackPayout(database, PAYOUT_ID, {
      initiateTransfer: async input => {
        submitted = input;
        return { reference: input.reference, status: 'pending', amountMinor: input.amountMinor, currencyCode: 'KES' };
      },
    });
    assert.equal(result.initiated, true);
    assert.equal(result.attempt.status, 'processing');
    assert.equal(submitted.amountMinor, 1200);
    assert.equal(submitted.currencyCode, 'KES');
    assert.equal(submitted.recipientCode, 'RCP_1234567890');
    assert.match(submitted.reference, /^payout_[0-9a-f-]{36}$/);
    assert.equal(database.state.committed, true);
    assert.equal(database.state.released, true);
    assert.equal(database.state.payoutStatus, 'processing');
    assert.ok(
      database.state.queries.some(
        query =>
          query.sql.includes('INSERT INTO notifications') &&
          query.values.includes(`payout_status:${PAYOUT_ID}:processing:attempt-1`)
      )
    );
    assert.equal(database.state.attemptStatus, 'processing');
  });
});

test('requested payouts cannot bypass admin approval', async () => {
  await withPayoutEnvironment(async () => {
    const database = fakeDatabase({ payoutStatus: 'requested' });
    let called = false;
    await assert.rejects(
      initiateApprovedPaystackPayout(database, PAYOUT_ID, { initiateTransfer: async () => { called = true; } }),
      error => error.status === 409 && /admin-approved/i.test(error.message)
    );
    assert.equal(called, false);
    assert.equal(database.state.rolledBack, true);
    assert.equal(database.state.attemptInsert, null);
  });
});

test('payout without a ledger reservation cannot be transferred', async () => {
  await withPayoutEnvironment(async () => {
    const database = fakeDatabase({ ledgerTransactionId: null });
    await assert.rejects(
      initiateApprovedPaystackPayout(database, PAYOUT_ID, { initiateTransfer: async () => { throw new Error('must not call'); } }),
      error => error.status === 409 && /ledger reservation/i.test(error.message)
    );
    assert.equal(database.state.attemptInsert, null);
  });
});

test('payout without an active Paystack destination cannot be transferred', async () => {
  await withPayoutEnvironment(async () => {
    const database = fakeDatabase({ noDestination: true });
    await assert.rejects(
      initiateApprovedPaystackPayout(database, PAYOUT_ID, { initiateTransfer: async () => { throw new Error('must not call'); } }),
      error => error.status === 409 && /no active Paystack payout destination/i.test(error.message)
    );
    assert.equal(database.state.attemptInsert, null);
  });
});

test('processing payout attempts are not submitted twice', async () => {
  await withPayoutEnvironment(async () => {
    const database = fakeDatabase({
      payoutStatus: 'processing',
      attempt: { id: 'attempt-1', provider_reference: 'payout_1234567890', attempt_number: 1, status: 'processing' },
    });
    let called = false;
    const result = await initiateApprovedPaystackPayout(database, PAYOUT_ID, {
      initiateTransfer: async () => { called = true; },
    });
    assert.equal(result.alreadyProcessing, true);
    assert.equal(called, false);
    assert.equal(database.state.attemptInsert, null);
  });
});

test('ambiguous Paystack request failures retain a pending attempt for safe retry with the same reference', async () => {
  await withPayoutEnvironment(async () => {
    const database = fakeDatabase();
    const error = new Error('Network timeout');
    await assert.rejects(
      initiateApprovedPaystackPayout(database, PAYOUT_ID, { initiateTransfer: async () => { throw error; } }),
      /Network timeout/
    );
    assert.equal(database.state.attemptStatus, 'pending');
    assert.equal(database.state.payoutStatus, 'processing');
    assert.equal(database.state.attemptUpdates[0][1], false);
  });
});

test('definitive provider rejection marks the attempt and payout failed without releasing reserved earnings', async () => {
  await withPayoutEnvironment(async () => {
    const database = fakeDatabase();
    const error = new Error('Invalid recipient');
    error.status = 400;
    await assert.rejects(
      initiateApprovedPaystackPayout(database, PAYOUT_ID, { initiateTransfer: async () => { throw error; } }),
      /Invalid recipient/
    );
    assert.equal(database.state.attemptStatus, 'failed');
    assert.equal(database.state.payoutStatus, 'failed');
    assert.ok(
      database.state.queries.some(
        query =>
          query.sql.includes('INSERT INTO notifications') &&
          query.values.includes(`payout_status:${PAYOUT_ID}:failed:attempt-1`)
      )
    );
    assert.equal(database.state.attemptUpdates[0][1], true);
  });
});

test('retry after an ambiguous timeout reuses the exact pending provider reference', async () => {
  await withPayoutEnvironment(async () => {
    const database = fakeDatabase();
    let firstReference;
    await assert.rejects(
      initiateApprovedPaystackPayout(database, PAYOUT_ID, {
        initiateTransfer: async input => {
          firstReference = input.reference;
          throw new Error('Network timeout');
        },
      }),
      /Network timeout/
    );
    let secondReference;
    const retry = await initiateApprovedPaystackPayout(database, PAYOUT_ID, {
      initiateTransfer: async input => {
        secondReference = input.reference;
        return { reference: input.reference, status: 'pending', amountMinor: input.amountMinor, currencyCode: 'KES' };
      },
    });
    assert.equal(retry.initiated, true);
    assert.equal(secondReference, firstReference);
    assert.equal(database.state.attemptInsert !== null, true);
    assert.equal(database.state.attemptUpdates.length, 2);
    assert.equal(database.state.attemptStatus, 'processing');
  });
});

test('a failed attempt can only be retried after admin re-approval and receives a new traceable reference', async () => {
  await withPayoutEnvironment(async () => {
    const database = fakeDatabase({
      payoutStatus: 'approved',
      attempt: {
        id: 'attempt-failed',
        provider_reference: 'payout_previous-reference-123',
        attempt_number: 1,
        status: 'failed',
      },
    });
    let submittedReference;
    const result = await initiateApprovedPaystackPayout(database, PAYOUT_ID, {
      initiateTransfer: async input => {
        submittedReference = input.reference;
        return { reference: input.reference, status: 'pending', amountMinor: input.amountMinor, currencyCode: 'KES' };
      },
    });
    assert.equal(result.initiated, true);
    assert.equal(result.attempt.attempt_number, 2);
    assert.equal(submittedReference, result.attempt.provider_reference);
    assert.notEqual(submittedReference, 'payout_previous-reference-123');
    assert.equal(database.state.attemptInsert[2], 2);
  });
});

test('live Paystack transfers require separate owner approval', async () => {
  await withPayoutEnvironment(async () => {
    await assert.rejects(
      initiateApprovedPaystackPayout(fakeDatabase(), PAYOUT_ID, { initiateTransfer: async () => { throw new Error('must not call'); } }),
      /Live creator payouts require separate owner approval/i
    );
  }, true);
});
