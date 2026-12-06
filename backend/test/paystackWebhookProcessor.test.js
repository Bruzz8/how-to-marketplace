const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fulfilVerifiedPaystackEvents, processPaystackWebhookEvents, reconcileStalePaystackPayments, validateVerifiedTransaction } = require('../src/lib/paystackWebhookProcessor');

const successEvent = {
  id: 'event-1',
  event_type: 'charge.success',
  payload: { data: { reference: 'HTO-ORDER-123', amount: 1200, currency: 'KES', metadata: { order_id: 'order-1', order_reference: 'HTO-ORDER-123' } } },
};

function fakeDatabase(events, payment = { id: 'payment-1', amount_minor: '1200', currency_code: 'KES', status: 'pending', order_status: 'pending' }) {
  const state = { updates: [], queries: [] };
  return {
    state,
    async query(sql, values = []) {
      state.queries.push(sql);
      if (sql.includes('WITH next_events')) return { rowCount: events.length, rows: events };
      if (sql.includes('FROM payments p JOIN orders o')) return { rowCount: payment ? 1 : 0, rows: payment ? [{
        ...payment, payment_id: payment.id, order_id: 'order-1', order_reference: 'HTO-ORDER-123',
        customer_email: 'learner@example.com', total_minor: '1200', order_currency: 'KES',
      }] : [] };
      if (sql.includes('UPDATE payments') || sql.includes('UPDATE orders')) {
        state.updates.push({ sql, values });
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('UPDATE payment_webhook_events')) {
        state.updates.push({ sql, values });
        return { rowCount: 1, rows: [] };
      }
      throw new Error('Unexpected processor query: ' + sql);
    },
  };
}

test('verified transaction validator requires exact event status, reference, amount and currency', () => {
  assert.deepEqual(validateVerifiedTransaction(successEvent, {
    status: 'success', reference: 'HTO-ORDER-123', amount: 1200, currency: 'KES',
  }), { valid: true, status: 'success' });
  assert.equal(validateVerifiedTransaction(successEvent, {
    status: 'success', reference: 'HTO-ORDER-123', amount: 1201, currency: 'KES',
  }).valid, false);
  assert.equal(validateVerifiedTransaction(successEvent, {
    status: 'success', reference: 'HTO-ORDER-OTHER', amount: 1200, currency: 'KES',
  }).valid, false);
  assert.equal(validateVerifiedTransaction(successEvent, {
    status: 'failed', reference: 'HTO-ORDER-123', amount: 1200, currency: 'KES',
  }).valid, false);
});

test('webhook processor atomically claims events and recovers stale processing leases', async () => {
  const database = fakeDatabase([successEvent]);
  await processPaystackWebhookEvents(database, {
    verifyTransaction: async reference => ({
      status: 'success', reference, amount: 1200, currency: 'KES',
      customer: { email: 'learner@example.com' },
      metadata: { order_id: 'order-1', order_reference: 'HTO-ORDER-123' },
    }),
  });
  const claimSql = database.state.queries.find(sql => sql.includes('WITH next_events'));
  assert.match(claimSql, /FOR UPDATE SKIP LOCKED/);
  assert.match(claimSql, /processing_started_at < NOW\(\) - INTERVAL '10 minutes'/);
});

test('webhook processor claims an event, verifies it with Paystack and marks it processed', async () => {
  const database = fakeDatabase([successEvent]);
  const result = await processPaystackWebhookEvents(database, {
    verifyTransaction: async reference => ({
      status: 'success', reference, amount: 1200, currency: 'KES', customer: { email: 'learner@example.com' }, metadata: { order_id: 'order-1', order_reference: 'HTO-ORDER-123' },
    }),
  });
  assert.deepEqual(result, { claimed: 1, verified: 1, failed: 0, ignored: 0 });
  assert.equal(database.state.updates.length, 1);
  assert.match(database.state.updates[0].sql, /processing_status = 'processed'/);
});

test('webhook processor does not mark mismatched provider data as verified', async () => {
  const database = fakeDatabase([successEvent]);
  const result = await processPaystackWebhookEvents(database, {
    verifyTransaction: async reference => ({
      status: 'success', reference, amount: 1201, currency: 'KES', customer: { email: 'learner@example.com' }, metadata: { order_id: 'order-1', order_reference: 'HTO-ORDER-123' },
    }),
  });
  assert.deepEqual(result, { claimed: 1, verified: 0, failed: 1, ignored: 0 });
  assert.match(database.state.updates[0].sql, /processing_status = 'failed'/);
});

test('webhook processor rejects a verified transaction whose customer email differs from the order', async () => {
  const database = fakeDatabase([successEvent]);
  const result = await processPaystackWebhookEvents(database, {
    verifyTransaction: async reference => ({
      status: 'success', reference, amount: 1200, currency: 'KES',
      customer: { email: 'attacker@example.com' },
      metadata: { order_id: 'order-1', order_reference: 'HTO-ORDER-123' },
    }),
  });
  assert.deepEqual(result, { claimed: 1, verified: 0, failed: 1, ignored: 0 });
});

test('webhook processor rejects a verified transaction whose order metadata differs', async () => {
  const database = fakeDatabase([successEvent]);
  const result = await processPaystackWebhookEvents(database, {
    verifyTransaction: async reference => ({
      status: 'success', reference, amount: 1200, currency: 'KES',
      customer: { email: 'learner@example.com' },
      metadata: { order_id: 'another-order', order_reference: 'HTO-ORDER-123' },
    }),
  });
  assert.deepEqual(result, { claimed: 1, verified: 0, failed: 1, ignored: 0 });
});

test('webhook processor records a verified failed charge without fulfilment', async () => {
  const failedEvent = {
    ...successEvent,
    event_type: 'charge.failed',
    payload: { data: { ...successEvent.payload.data, status: 'failed' } },
  };
  const database = fakeDatabase([failedEvent]);
  const result = await processPaystackWebhookEvents(database, {
    verifyTransaction: async reference => ({
      status: 'failed', reference, amount: 1200, currency: 'KES',
      customer: { email: 'learner@example.com' },
      metadata: { order_id: 'order-1', order_reference: 'HTO-ORDER-123' },
    }),
  });
  assert.deepEqual(result, { claimed: 1, verified: 1, failed: 0, ignored: 0 });
  const paymentFailureUpdate = database.state.updates.find(update => update.sql.includes('UPDATE payments'));
  const orderFailureUpdate = database.state.updates.find(update => update.sql.includes('UPDATE orders'));
  assert.ok(paymentFailureUpdate, 'the payment record should be marked failed');
  assert.ok(orderFailureUpdate, 'the order should be marked failed');
  assert.match(paymentFailureUpdate.sql, /WHERE id = \$1 AND status = 'pending'/);
  assert.match(orderFailureUpdate.sql, /WHERE id = \$1 AND status = 'pending'/);
  assert.equal(database.state.updates.filter(update => update.sql.includes('UPDATE payments') || update.sql.includes('UPDATE orders')).length, 2);
});

test('webhook processor ignores unrelated Paystack events without granting payment status', async () => {
  const event = { id: 'event-2', event_type: 'transfer.success', payload: { data: { id: 22 } } };
  const database = fakeDatabase([event]);
  const result = await processPaystackWebhookEvents(database, {
    verifyTransaction: async () => { throw new Error('Must not be called'); },
  });
  assert.deepEqual(result, { claimed: 1, verified: 0, failed: 0, ignored: 1 });
  assert.match(database.state.updates[0].sql, /processing_status = 'ignored'/);
});


function fakeReconciliationDatabase(candidate) {
  const state = { queries: [], updates: [] };
  return {
    state,
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('SELECT p.id AS payment_id')) {
        return { rowCount: candidate ? 1 : 0, rows: candidate ? [candidate] : [] };
      }
      if (sql.includes('INSERT INTO payment_webhook_events')) {
        return { rowCount: 1, rows: [{ id: 'reconciled-event-1' }] };
      }
      if (sql.includes('UPDATE payments') || sql.includes('UPDATE orders')) {
        state.updates.push({ sql, values });
        return { rowCount: 1, rows: [] };
      }
      throw new Error('Unexpected reconciliation query: ' + sql);
    },
  };
}

test('verified delayed success is only queued for normal verification and is not paid directly by reconciliation', async () => {
  const candidate = {
    payment_id: 'payment-1', provider_reference: 'HTO-ORDER-123',
    amount_minor: '1200', payment_currency: 'KES', order_id: 'order-1',
    order_reference: 'HTO-ORDER-123', customer_email: 'learner@example.com',
    total_minor: '1200', order_currency: 'KES',
  };
  const database = fakeReconciliationDatabase(candidate);
  const result = await reconcileStalePaystackPayments(database, {
    verifyTransaction: async reference => ({
      status: 'success', reference, amount: 1200, currency: 'KES',
      customer: { email: 'learner@example.com' },
      metadata: { order_id: 'order-1', order_reference: 'HTO-ORDER-123' },
    }),
  });
  assert.deepEqual(result, { checked: 1, queued: 1, failed: 0, abandoned: 0 });
  assert.equal(database.state.updates.length, 0, 'reconciliation must queue success for the webhook processor, not mark the order paid');
  assert.match(database.state.queries[1].sql, /INSERT INTO payment_webhook_events/);
  assert.match(database.state.queries[1].sql, /ON CONFLICT \(provider, provider_event_id\) DO NOTHING/);
});

test('verified abandoned checkout marks only pending payment and order as abandoned/cancelled', async () => {
  const candidate = {
    payment_id: 'payment-1', provider_reference: 'HTO-ORDER-123',
    amount_minor: '1200', payment_currency: 'KES', order_id: 'order-1',
    order_reference: 'HTO-ORDER-123', customer_email: 'learner@example.com',
    total_minor: '1200', order_currency: 'KES',
  };
  const database = fakeReconciliationDatabase(candidate);
  const result = await reconcileStalePaystackPayments(database, {
    verifyTransaction: async reference => ({
      status: 'abandoned', reference, amount: 1200, currency: 'KES',
      customer: { email: 'learner@example.com' },
      metadata: { order_id: 'order-1', order_reference: 'HTO-ORDER-123' },
    }),
  });
  assert.deepEqual(result, { checked: 1, queued: 0, failed: 0, abandoned: 1 });
  const paymentUpdate = database.state.updates.find(update => update.sql.includes('UPDATE payments'));
  const orderUpdate = database.state.updates.find(update => update.sql.includes('UPDATE orders'));
  assert.ok(paymentUpdate);
  assert.ok(orderUpdate);
  assert.match(paymentUpdate.sql, /status = 'abandoned'/);
  assert.match(paymentUpdate.sql, /WHERE id = \$1 AND status = 'pending'/);
  assert.match(orderUpdate.sql, /status = 'cancelled'/);
  assert.match(orderUpdate.sql, /WHERE id = \$1 AND status = 'pending'/);
});

test('pending provider outcome remains pending and only advances bounded reconciliation metadata', async () => {
  const candidate = {
    payment_id: 'payment-1', provider_reference: 'HTO-ORDER-123',
    amount_minor: '1200', payment_currency: 'KES', order_id: 'order-1',
    order_reference: 'HTO-ORDER-123', customer_email: 'learner@example.com',
    total_minor: '1200', order_currency: 'KES',
  };
  const database = fakeReconciliationDatabase(candidate);
  const result = await reconcileStalePaystackPayments(database, {
    verifyTransaction: async reference => ({
      status: 'pending', reference, amount: 1200, currency: 'KES',
      customer: { email: 'learner@example.com' },
      metadata: { order_id: 'order-1', order_reference: 'HTO-ORDER-123' },
    }),
  });
  assert.deepEqual(result, { checked: 1, queued: 0, failed: 0, abandoned: 0 });
  assert.equal(database.state.updates.length, 1);
  assert.match(database.state.updates[0].sql, /last_provider_check_at = NOW\(\)/);
  assert.match(database.state.updates[0].sql, /provider_check_attempts = provider_check_attempts \+ 1/);
  assert.doesNotMatch(database.state.updates[0].sql, /SET status =/);
});


test('late verified success for an abandoned order is recorded for admin review without fulfilment', async () => {
  const state = { statements: [] };
  const database = {
    async query(sql, values = []) {
      state.statements.push({ sql, values });
      if (sql.includes('SELECT id FROM payment_webhook_events')) {
        return { rowCount: 1, rows: [{ id: 'event-late-success' }] };
      }
      throw new Error('Unexpected root fulfilment query: ' + sql);
    },
    async connect() {
      return {
        async query(sql, values = []) {
          state.statements.push({ sql, values });
          if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) return { rowCount: 0, rows: [] };
          if (sql.includes('SELECT id, payload FROM payment_webhook_events')) {
            return { rowCount: 1, rows: [{ id: 'event-late-success', payload: {
              data: { reference: 'HTO-ORDER-123', amount: 1200, currency: 'KES' },
            } }] };
          }
          if (sql.includes('FROM payments p JOIN orders o')) {
            return { rowCount: 1, rows: [{
              payment_id: 'payment-1', amount_minor: '1200', currency_code: 'KES',
              payment_status: 'abandoned', order_id: 'order-1', order_status: 'cancelled',
              total_minor: '1200', order_currency: 'KES',
            }] };
          }
          if (sql.includes('UPDATE payment_webhook_events') && sql.includes('last_error = $2')) {
            return { rowCount: 1, rows: [] };
          }
          throw new Error('Unexpected transaction query: ' + sql);
        },
        release() {},
      };
    },
  };
  const result = await fulfilVerifiedPaystackEvents(database, {
    accessTokenSecret: 'test-access-token-secret-that-is-long-enough',
  });
  assert.deepEqual(result, { fulfilled: 0, failed: 1 });
  const candidateQuery = state.statements.find(item => item.sql.includes('SELECT id FROM payment_webhook_events'));
  assert.match(candidateQuery.sql, /fulfilment.*attempts/);
  assert.match(candidateQuery.sql, /< 24/);
  const exception = state.statements.find(item => item.sql.includes('last_error = $2'));
  assert.ok(exception, 'the unfulfillable late success should be recorded for admin review');
  assert.match(exception.sql, /fulfilment/);
  assert.equal(state.statements.some(item => item.sql.includes('INSERT INTO purchases')), false);
});


test('payment fulfilment records a retryable exception when a worker cannot acquire a database connection', async () => {
  const statements = [];
  const database = {
    async query(sql, values = []) {
      statements.push({ sql, values });
      if (sql.includes('SELECT id FROM payment_webhook_events')) {
        return { rowCount: 1, rows: [{ id: 'event-db-unavailable' }] };
      }
      if (sql.includes('UPDATE payment_webhook_events') && sql.includes('last_error = $2')) {
        return { rowCount: 1, rows: [] };
      }
      throw new Error('Unexpected database query: ' + sql);
    },
    async connect() {
      throw new Error('Database connection unavailable');
    },
  };
  const result = await fulfilVerifiedPaystackEvents(database, {
    accessTokenSecret: 'test-access-token-secret-that-is-long-enough',
  });
  assert.deepEqual(result, { fulfilled: 0, failed: 1 });
  assert.ok(statements.some(item => item.sql.includes('last_error = $2')));
});


test('provider verification outage records a retryable webhook failure without changing payment or order state', async () => {
  const database = fakeDatabase([successEvent]);
  const result = await processPaystackWebhookEvents(database, {
    verifyTransaction: async () => { throw new Error('Paystack verification timed out'); },
  });
  assert.deepEqual(result, { claimed: 1, verified: 0, failed: 1, ignored: 0 });
  assert.equal(database.state.updates.some(update => update.sql.includes('UPDATE payments')), false);
  assert.equal(database.state.updates.some(update => update.sql.includes('UPDATE orders')), false);
  const eventFailure = database.state.updates.find(update => update.sql.includes("processing_status = 'failed'"));
  assert.ok(eventFailure);
  assert.match(eventFailure.values[1], /timed out/);
});


test('verified successful payment posts creator and company sale allocations with exact-version access in one transaction', async () => {
  const statements = [];
  const database = {
    async query(sql, values = []) {
      statements.push({ sql, values });
      if (sql.includes('SELECT id FROM payment_webhook_events')) {
        return { rowCount: 1, rows: [{ id: 'event-success' }] };
      }
      throw new Error('Unexpected root query: ' + sql);
    },
    async connect() {
      return {
        async query(sql, values = []) {
          statements.push({ sql, values });
          if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) return { rowCount: 0, rows: [] };
          if (sql.includes('SELECT id, payload FROM payment_webhook_events')) {
            return { rowCount: 1, rows: [{
              id: 'event-success',
              payload: { data: { reference: 'HTO-ORDER-123', amount: 1200, currency: 'KES' } },
            }] };
          }
          if (sql.includes('FROM payments p JOIN orders o')) {
            return { rowCount: 1, rows: [{
              payment_id: 'payment-1', amount_minor: '1200', currency_code: 'KES',
              payment_status: 'pending', order_id: 'order-1', order_status: 'pending',
              total_minor: '1200', order_currency: 'KES',
            }] };
          }
          if (sql.includes('FROM order_items WHERE order_id')) {
            return { rowCount: 2, rows: [
              {
                id: 'order-item-1', product_id: 'product-1', product_title_snapshot: 'Creator course',
                product_version_id: 'version-1', owner_type_snapshot: 'creator',
                creator_id_snapshot: '123e4567-e89b-42d3-a456-426614174000',
                line_total_minor: '1200', creator_share_minor: '960',
                platform_share_minor: '240', currency_code: 'KES',
              },
              {
                id: 'order-item-2', product_id: 'product-2', product_title_snapshot: 'Company course',
                product_version_id: 'version-2', owner_type_snapshot: 'company',
                creator_id_snapshot: null, line_total_minor: '2500',
                creator_share_minor: '0', platform_share_minor: '2500', currency_code: 'KES',
              },
            ] };
          }
          if (sql.includes('INSERT INTO purchases')) {
            return { rowCount: 1, rows: [{ id: `purchase-${values[0]}` }] };
          }
          if (sql.includes('INSERT INTO financial_accounts')) {
            if (sql.includes("'creator_pending'")) return { rowCount: 1, rows: [{ id: 'creator-pending-account' }] };
            if (values[2] === 'payment_clearing') return { rowCount: 1, rows: [{ id: 'payment-clearing-account' }] };
            if (values[2] === 'platform_commission') return { rowCount: 1, rows: [{ id: 'platform-commission-account' }] };
            if (values[2] === 'company_product_revenue') return { rowCount: 1, rows: [{ id: 'company-product-revenue-account' }] };
          }
          if (sql.includes('INSERT INTO ledger_transactions')) return { rowCount: 1, rows: [{ id: `ledger-${values[2]}` }] };
          if (sql.includes('INSERT INTO ledger_entries')) return { rowCount: 1, rows: [] };
          if (sql.includes('INSERT INTO notifications')) return { rowCount: 1, rows: [{ id: 'creator-notification-1' }] };
          if (sql.includes('INSERT INTO access_tokens') ||
              sql.includes('INSERT INTO customer_access_email_outbox') ||
              sql.includes('INSERT INTO purchase_email_outbox') ||
              sql.includes('UPDATE payments') ||
              sql.includes('UPDATE orders') ||
              sql.includes('UPDATE payment_webhook_events')) {
            return { rowCount: 1, rows: [] };
          }
          throw new Error('Unexpected fulfilment query: ' + sql);
        },
        release() {},
      };
    },
  };
  const result = await fulfilVerifiedPaystackEvents(database, {
    accessTokenSecret: 'test-access-token-secret-that-is-long-enough',
  });
  assert.deepEqual(result, { fulfilled: 1, failed: 0 });
  const statementsText = statements.map(item => item.sql).join('\n');
  assert.match(statementsText, /BEGIN/);
  assert.match(statementsText, /COMMIT/);
  assert.match(statementsText, /product_version_id/);
  assert.match(statementsText, /INSERT INTO access_tokens/);
  assert.match(statementsText, /INSERT INTO customer_access_email_outbox/);
  assert.match(statementsText, /INSERT INTO purchase_email_outbox/);
  assert.match(statementsText, /INSERT INTO notifications/);
  assert.equal(statements.filter(item => item.sql.includes('INSERT INTO notifications')).length, 1);
  assert.ok(statements.some(item => item.values.includes('creator_sale:order_item:order-item-1')));
  assert.match(statementsText, /INSERT INTO ledger_transactions/);
  assert.equal(statements.some(item => item.values.includes('company_product_revenue')), true);
  assert.equal(statements.filter(item => item.sql.includes('INSERT INTO ledger_transactions')).length, 2);
  assert.equal(statements.filter(item => item.sql.includes('INSERT INTO ledger_entries')).length, 5);
  assert.match(statementsText, /'completed', true/);
  assert.equal(statements.filter(item => item.sql.includes('INSERT INTO purchases')).length, 2);
  assert.equal(statements.some(item => item.sql.includes('ROLLBACK')), false);
});


test('a fulfilment insert failure rolls back payment, order and entitlement changes together', async () => {
  const statements = [];
  const database = {
    async query(sql, values = []) {
      statements.push({ sql, values });
      if (sql.includes('SELECT id FROM payment_webhook_events')) {
        return { rowCount: 1, rows: [{ id: 'event-rollback' }] };
      }
      if (sql.includes('UPDATE payment_webhook_events') && sql.includes('last_error = $2')) {
        return { rowCount: 1, rows: [] };
      }
      throw new Error('Unexpected root query: ' + sql);
    },
    async connect() {
      return {
        async query(sql, values = []) {
          statements.push({ sql, values });
          if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) return { rowCount: 0, rows: [] };
          if (sql.includes('SELECT id, payload FROM payment_webhook_events')) {
            return { rowCount: 1, rows: [{
              id: 'event-rollback',
              payload: { data: { reference: 'HTO-ORDER-123', amount: 1200, currency: 'KES' } },
            }] };
          }
          if (sql.includes('FROM payments p JOIN orders o')) {
            return { rowCount: 1, rows: [{
              payment_id: 'payment-1', amount_minor: '1200', currency_code: 'KES',
              payment_status: 'pending', order_id: 'order-1', order_status: 'pending',
              total_minor: '1200', order_currency: 'KES',
            }] };
          }
          if (sql.includes('FROM order_items WHERE order_id')) {
            return { rowCount: 1, rows: [{
              id: 'order-item-1', product_id: 'product-1', product_version_id: 'version-1',
              creator_id_snapshot: null,
            }] };
          }
          if (sql.includes('INSERT INTO purchases')) return { rowCount: 1, rows: [{ id: 'purchase-1' }] };
          if (sql.includes('INSERT INTO access_tokens')) throw new Error('Simulated token storage failure');
          throw new Error('Unexpected transaction query: ' + sql);
        },
        release() {},
      };
    },
  };
  const result = await fulfilVerifiedPaystackEvents(database, {
    accessTokenSecret: 'test-access-token-secret-that-is-long-enough',
  });
  assert.deepEqual(result, { fulfilled: 0, failed: 1 });
  assert.equal(statements.some(item => item.sql.trim() === 'COMMIT'), false);
  assert.equal(statements.some(item => item.sql.trim() === 'ROLLBACK'), true);
  assert.ok(statements.some(item => item.sql.includes('last_error = $2')));
});
