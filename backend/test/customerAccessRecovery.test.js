const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const express = require('express');
const { createCustomerAccessRouter } = require('../src/routes/customerAccess');

const SECRET = 'customer-access-recovery-secret-with-at-least-32-characters';

function createDatabase(options = {}) {
  const state = {
    queries: [],
    attemptCount: options.attemptCount || 0,
    purchaseFound: options.purchaseFound !== false,
    revoked: false,
    tokenHash: null,
    outboxValues: null,
  };
  return {
    state,
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (/^\\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) return { rowCount: 0, rows: [] };
          if (sql.includes('INSERT INTO customer_access_recovery_limits')) {
            state.attemptCount += 1;
            return { rowCount: 1, rows: [{ attempt_count: state.attemptCount }] };
          }
          if (sql.includes('FROM purchases pu')) {
            return state.purchaseFound
              ? { rowCount: 1, rows: [{ purchase_id: 'purchase-1', customer_email: 'learner@example.com' }] }
              : { rowCount: 0, rows: [] };
          }
          if (sql.includes('UPDATE access_tokens')) {
            state.revoked = true;
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('INSERT INTO access_tokens')) {
            state.tokenHash = values[1];
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('INSERT INTO customer_access_email_outbox')) {
            state.outboxValues = values;
            return { rowCount: 1, rows: [] };
          }
          throw new Error('Unexpected recovery query: ' + sql);
        },
        release() {},
      };
    },
  };
}

async function withServer(database, run) {
  const previous = {
    secret: process.env.ACCESS_TOKEN_SECRET,
    resend: process.env.RESEND_API_KEY,
    from: process.env.EMAIL_FROM,
  };
  process.env.ACCESS_TOKEN_SECRET = SECRET;
  process.env.RESEND_API_KEY = 'test-resend-key';
  process.env.EMAIL_FROM = 'HOW TO? <learn@example.com>';
  const app = express();
  app.use(express.json());
  app.use('/api/customer-access', createCustomerAccessRouter(database));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (previous.secret === undefined) delete process.env.ACCESS_TOKEN_SECRET; else process.env.ACCESS_TOKEN_SECRET = previous.secret;
    if (previous.resend === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = previous.resend;
    if (previous.from === undefined) delete process.env.EMAIL_FROM; else process.env.EMAIL_FROM = previous.from;
  }
}

const requestBody = { email: 'learner@example.com', orderReference: 'HTO-0123456789ABCDEF0123456789ABCDEF' };

test('customer access recovery queues a fresh one-time link without revealing purchase existence', async () => {
  const database = createDatabase();
  await withServer(database, async baseUrl => {
    const response = await fetch(`${baseUrl}/api/customer-access/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
    const payload = await response.json();
    assert.equal(response.status, 202);
    assert.match(payload.message, /If those details match an active purchase/i);
    assert.equal(database.state.revoked, true);
    assert.match(database.state.tokenHash, /^[a-f0-9]{64}$/);
    assert.equal(database.state.outboxValues[1], 'learner@example.com');
    assert.ok(database.state.outboxValues[2]);
  });
});

test('unknown order recovery returns the same generic response and creates no access token', async () => {
  const database = createDatabase({ purchaseFound: false });
  await withServer(database, async baseUrl => {
    const response = await fetch(`${baseUrl}/api/customer-access/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
    const payload = await response.json();
    assert.equal(response.status, 202);
    assert.match(payload.message, /If those details match an active purchase/i);
    assert.equal(database.state.tokenHash, null);
    assert.equal(database.state.outboxValues, null);
  });
});

test('customer access recovery rate-limits repeated requests for the same order and email', async () => {
  const database = createDatabase({ attemptCount: 3 });
  await withServer(database, async baseUrl => {
    const response = await fetch(`${baseUrl}/api/customer-access/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
    const payload = await response.json();
    assert.equal(response.status, 202);
    assert.match(payload.message, /If those details match an active purchase/i);
    assert.equal(database.state.tokenHash, null);
    assert.equal(database.state.queries.some(query => query.sql.includes('FROM purchases pu')), false);
  });
});
