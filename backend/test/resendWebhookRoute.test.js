const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createServer } = require('node:http');
const express = require('express');
const { createResendWebhookRouter } = require('../src/routes/resendWebhook');

const SECRET = 'whsec_' + Buffer.from('route-resend-webhook-secret').toString('base64');

function makeDatabase() {
  const state = { queries: [] };
  return {
    state,
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) return { rowCount: 0, rows: [] };
          if (sql.includes('INSERT INTO email_delivery_events')) return { rowCount: 1, rows: [{ id: 'event-1' }] };
          if (sql.includes('UPDATE email_delivery_events')) return { rowCount: 1, rows: [] };
          if (sql.includes('UPDATE purchase_email_outbox') || sql.includes('UPDATE customer_access_email_outbox') || sql.includes('UPDATE notification_deliveries')) return { rowCount: 0, rows: [] };
          throw new Error('Unexpected webhook route query: ' + sql);
        },
        release() {},
      };
    },
  };
}

async function withServer(database, run) {
  const app = express();
  app.use('/api/email/resend/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
  app.use('/api/email/resend/webhook', createResendWebhookRouter(database));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

function sign(rawBody, messageId, timestamp) {
  const key = Buffer.from(SECRET.slice(6), 'base64');
  const signature = crypto.createHmac('sha256', key)
    .update(Buffer.concat([Buffer.from(messageId + '.' + timestamp + '.'), rawBody]))
    .digest('base64');
  return { 'svix-id': messageId, 'svix-timestamp': timestamp, 'svix-signature': 'v1,' + signature };
}

test('Resend route accepts signed raw webhook payloads and persists event idempotency', async () => {
  const previous = process.env.RESEND_WEBHOOK_SECRET;
  process.env.RESEND_WEBHOOK_SECRET = SECRET;
  const database = makeDatabase();
  try {
    await withServer(database, async base => {
      const body = Buffer.from(JSON.stringify({ type: 'email.delivered', data: { email_id: 'resend-email-1' } }));
      const timestamp = String(Math.floor(Date.now() / 1000));
      const response = await fetch(base + '/api/email/resend/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...sign(body, 'resend-event-1', timestamp) },
        body,
      });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).success, true);
      assert.ok(database.state.queries.some(item => item.sql.includes('INSERT INTO email_delivery_events')));
    });
  } finally {
    if (previous === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
    else process.env.RESEND_WEBHOOK_SECRET = previous;
  }
});

test('Resend route rejects invalid signatures before database access', async () => {
  const previous = process.env.RESEND_WEBHOOK_SECRET;
  process.env.RESEND_WEBHOOK_SECRET = SECRET;
  const database = makeDatabase();
  try {
    await withServer(database, async base => {
      const body = Buffer.from(JSON.stringify({ type: 'email.bounced', data: { email_id: 'resend-email-2' } }));
      const timestamp = String(Math.floor(Date.now() / 1000));
      const response = await fetch(base + '/api/email/resend/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...sign(body, 'resend-event-2', timestamp), 'svix-signature': 'v1,invalid' },
        body,
      });
      assert.equal(response.status, 400);
      assert.equal(database.state.queries.length, 0);
    });
  } finally {
    if (previous === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
    else process.env.RESEND_WEBHOOK_SECRET = previous;
  }
});

test('Resend route fails closed when the webhook signing secret is missing', async () => {
  const previous = process.env.RESEND_WEBHOOK_SECRET;
  delete process.env.RESEND_WEBHOOK_SECRET;
  const database = makeDatabase();
  try {
    await withServer(database, async base => {
      const response = await fetch(base + '/api/email/resend/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'email.delivered', data: { email_id: 'resend-email-3' } }),
      });
      assert.equal(response.status, 503);
      assert.equal(database.state.queries.length, 0);
    });
  } finally {
    if (previous !== undefined) process.env.RESEND_WEBHOOK_SECRET = previous;
  }
});
