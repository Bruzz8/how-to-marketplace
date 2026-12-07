const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const { createServer } = require('node:http');
const { createPaystackWebhookRouter } = require('../src/routes/paystackWebhook');

const SECRET = 'sk_test_webhook_example';

function signedHeaders(rawBody) {
  return {
    'content-type': 'application/json',
    'x-paystack-signature': crypto.createHmac('sha512', SECRET).update(rawBody).digest('hex'),
  };
}

async function withWebhook(database, callback) {
  const app = express();
  app.use('/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
  app.use('/webhook', createPaystackWebhookRouter(database, { webhookSecret: SECRET }));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { return await callback(`http://127.0.0.1:${server.address().port}/webhook`); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

function makeDatabase() {
  const state = { calls: 0, values: null, duplicate: false };
  return {
    state,
    async query(sql, values) {
      state.calls += 1;
      state.values = values;
      return { rowCount: state.duplicate ? 0 : 1, rows: [{ id: 'event-id' }] };
    },
  };
}

test('Paystack webhook verifies raw bytes and stores a privacy-minimized idempotent event', async () => {
  const database = makeDatabase();
  const raw = Buffer.from(JSON.stringify({
    event: 'charge.success',
    data: {
      id: 12345, reference: 'HTO-ORDER-12345678901234567890123456789012',
      status: 'success', amount: 1200, currency: 'KES',
      customer: { email: 'private@example.com' },
      authorization: { card_type: 'visa', last4: '1234' },
      metadata: { order_id: '11111111-1111-4111-8111-111111111111', order_reference: 'HTO-ORDER-123' },
    },
  }));
  await withWebhook(database, async url => {
    const response = await fetch(url, { method: 'POST', headers: signedHeaders(raw), body: raw });
    const body = await response.json();
    assert.equal(response.status, 202);
    assert.equal(body.received, true);
    assert.equal(body.duplicate, false);
  });
  assert.equal(database.state.calls, 1);
  assert.equal(database.state.values[0], 'charge.success:12345');
  const stored = JSON.parse(database.state.values[2]);
  assert.equal(stored.data.currency, 'KES');
  assert.equal(JSON.stringify(stored).includes('private@example.com'), false);
  assert.equal(stored.data.authorization, undefined);
  assert.equal(stored.data.last4, undefined);
});

test('Paystack webhook returns duplicate without creating another event record', async () => {
  const database = makeDatabase();
  database.state.duplicate = true;
  const raw = Buffer.from(JSON.stringify({ event: 'charge.success', data: { id: 12345, reference: 'HTO-ORDER-123' } }));
  await withWebhook(database, async url => {
    const response = await fetch(url, { method: 'POST', headers: signedHeaders(raw), body: raw });
    const body = await response.json();
    assert.equal(response.status, 202);
    assert.equal(body.duplicate, true);
  });
});

test('Paystack webhook rejects invalid signatures before touching storage', async () => {
  const database = makeDatabase();
  const raw = Buffer.from(JSON.stringify({ event: 'charge.success', data: { id: 12345 } }));
  await withWebhook(database, async url => {
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-paystack-signature': 'bad' }, body: raw });
    assert.equal(response.status, 401);
  });
  assert.equal(database.state.calls, 0);
});

test('Paystack webhook rejects malformed JSON and events without unique IDs', async () => {
  const database = makeDatabase();
  const malformed = Buffer.from('{not-json');
  await withWebhook(database, async url => {
    const badJson = await fetch(url, { method: 'POST', headers: signedHeaders(malformed), body: malformed });
    assert.equal(badJson.status, 400);
    const noId = Buffer.from(JSON.stringify({ event: 'charge.success', data: { status: 'success' } }));
    const missingId = await fetch(url, { method: 'POST', headers: signedHeaders(noId), body: noId });
    assert.equal(missingId.status, 400);
  });
  assert.equal(database.state.calls, 0);
});
