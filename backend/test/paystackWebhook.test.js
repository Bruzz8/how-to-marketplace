const { test } = require('node:test');
const assert = require('node:assert/strict');
const { processPaystackWebhook } = require('../src/lib/paystackWebhook');

function fakeDatabase(options = {}) {
  const state = { queries: [], paymentStatus: 'pending', orderStatus: 'pending', purchases: 0, emails: 0, eventStatus: 'received' };
  const client = {
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql.trim().toUpperCase())) return { rowCount: 0, rows: [] };
      if (sql.includes('INSERT INTO payment_webhook_events')) {
        return options.duplicate ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ id: 'event-1' }] };
      }
      if (sql.includes('SELECT p.id AS payment_id')) {
        return { rowCount: 1, rows: [{
          payment_id: 'payment-1', order_id: 'order-1', amount_minor: '12500',
          currency_code: 'KES', payment_status: state.paymentStatus, order_status: state.orderStatus,
        }] };
      }
      if (sql.includes('UPDATE payments SET status = \'successful\'')) {
        state.paymentStatus = 'successful'; return { rowCount: 1, rows: [] };
      }
      if (sql.includes('UPDATE orders SET status = \'paid\'')) {
        state.orderStatus = 'paid'; return { rowCount: 1, rows: [] };
      }
      if (sql.includes('INSERT INTO purchases')) {
        state.purchases += 1; return { rowCount: 1, rows: [] };
      }
      if (sql.includes('INSERT INTO purchase_email_outbox')) {
        state.emails += 1; return { rowCount: 1, rows: [{ id: 'email-1' }] };
      }
      if (sql.includes('UPDATE payment_webhook_events')) {
        state.eventStatus = values[0] || 'processed'; return { rowCount: 1, rows: [] };
      }
      throw new Error('Unexpected SQL in webhook test: ' + sql);
    },
    release() {},
  };
  return { state, async connect() { return client; } };
}

const event = {
  event: 'charge.success',
  data: { id: 9001, reference: 'HTO-ABC123', amount: 12500, currency: 'KES', status: 'success' },
};
const verified = { id: 9001, reference: 'HTO-ABC123', amount: 12500, currency: 'KES', status: 'success' };

test('verified Paystack success settles payment, order, purchase entitlement and email outbox', async () => {
  const database = fakeDatabase();
  const result = await processPaystackWebhook(event, database, async () => verified);
  assert.equal(result.processed, true);
  assert.equal(database.state.paymentStatus, 'successful');
  assert.equal(database.state.orderStatus, 'paid');
  assert.equal(database.state.purchases, 1);
  assert.equal(database.state.emails, 1);
});

test('Paystack success with an amount mismatch cannot grant purchase access', async () => {
  const database = fakeDatabase();
  const mismatch = { ...event, data: { ...event.data, amount: 12501 } };
  const result = await processPaystackWebhook(mismatch, database, async () => verified);
  assert.equal(result.rejected, true);
  assert.equal(database.state.paymentStatus, 'pending');
  assert.equal(database.state.orderStatus, 'pending');
  assert.equal(database.state.purchases, 0);
  assert.equal(database.state.emails, 0);
});

test('duplicate Paystack webhook delivery is idempotently ignored', async () => {
  const database = fakeDatabase({ duplicate: true });
  const result = await processPaystackWebhook(event, database, async () => verified);
  assert.equal(result.duplicate, true);
  assert.equal(result.processed, false);
  assert.equal(database.state.purchases, 0);
});
