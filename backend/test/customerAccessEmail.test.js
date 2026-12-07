const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  buildCustomerAccessEmail,
  processOneCustomerAccessEmail,
} = require('../src/lib/customerAccessEmailOutbox');
const { createOneTimeAccessToken } = require('../src/lib/customerAccessTokens');

const SECRET = 'customer-access-test-secret-with-at-least-32-characters';

function createAccessEmailDatabase(options = {}) {
  const state = { queries: [], sentUpdates: [], failureUpdates: [] };
  const accessLink = createOneTimeAccessToken(SECRET);
  return {
    state,
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) return { rowCount: 0, rows: [] };
          if (sql.includes('SELECT id, event_type FROM email_delivery_events')) return { rowCount: 0, rows: [] };
          if (sql.includes('UPDATE customer_access_email_outbox') && sql.includes('CASE WHEN attempt_count')) {
            return { rowCount: 0, rows: [] };
          }
          if (sql.includes('WITH candidate')) {
            return {
              rowCount: 1,
              rows: [{ id: 'outbox-1', purchase_id: 'purchase-1', recipient_email: 'learner@example.com', attempt_count: 1 }],
            };
          }
          throw new Error('Unexpected outbox claim query: ' + sql);
        },
        release() {},
      };
    },
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('FROM purchases pu')) {
        const tokenHash = options.invalidToken ? 'invalid-token-hash' : accessLink.tokenHash;
        return {
          rowCount: 1,
          rows: [{
            purchase_id: 'purchase-1',
            customer_email: 'learner@example.com',
            product_id: 'product-1',
            product_version_id: 'version-1',
            entitlement_status: 'active',
            product_title_snapshot: 'Practical Web Development',
            version_label_snapshot: '2.1.0',
            order_reference: 'HTO-ORDER-123',
            token_hash: tokenHash,
            encrypted_access_token: accessLink.encryptedToken,
          }],
        };
      }
      if (sql.includes('UPDATE access_tokens SET expires_at')) return { rowCount: 1, rows: [{ id: 'access-token-1' }] };
      if (sql.includes("SET status = 'sent'")) {
        state.sentUpdates.push({ sql, values });
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('SET status = $2')) {
        state.failureUpdates.push({ sql, values });
        return { rowCount: 1, rows: [] };
      }
      throw new Error('Unexpected access email query: ' + sql);
    },
  };
}

test('customer access email escapes customer/product-controlled HTML and states exact-version lifetime access', () => {
  const message = buildCustomerAccessEmail({
    customer_email: 'learner@example.com',
    product_title_snapshot: '<img src=x onerror=alert(1)>',
    version_label_snapshot: '<script>alert(1)</script>',
    order_reference: '<b>ORDER</b>',
  }, 'https://learn.example/access#token=opaque');
  assert.equal(message.to, 'learner@example.com');
  assert.doesNotMatch(message.html, /<img src=x/);
  assert.doesNotMatch(message.html, /<script>/);
  assert.match(message.html, /&lt;img src=x/);
  assert.match(message.html, /&lt;script&gt;/);
  assert.match(message.text, /lifetime access to the exact version purchased/i);
  assert.match(message.text, /Later major versions are separate purchases/);
});

test('customer access email worker verifies stored token hash before sending a secure HTTPS access link', async () => {
  const database = createAccessEmailDatabase();
  let delivered;
  const result = await processOneCustomerAccessEmail({
    database,
    accessTokenSecret: SECRET,
    frontendUrl: 'https://learn.example',
    sendEmail: async message => { delivered = message; return 'resend-message-123'; },
  });
  assert.equal(result, true);
  assert.equal(delivered.to, 'learner@example.com');
  assert.match(delivered.html, /https:\/\/learn\.example\/access#token=/);
  assert.match(delivered.text, /HTO-ORDER-123/);
  assert.equal(database.state.sentUpdates.length, 1);
  assert.doesNotMatch(database.state.sentUpdates[0].sql, /encrypted_access_token = NULL/);
  assert.equal(database.state.failureUpdates.length, 0);
  assert.ok(database.state.queries.some(query => query.sql.includes('at.revoked_at IS NULL')));
});

test('customer access email worker refuses to send when stored token hash does not match', async () => {
  const database = createAccessEmailDatabase({ invalidToken: true });
  let sendCount = 0;
  const result = await processOneCustomerAccessEmail({
    database,
    accessTokenSecret: SECRET,
    frontendUrl: 'https://learn.example',
    sendEmail: async () => { sendCount += 1; return 'should-not-send'; },
  });
  assert.equal(result, false);
  assert.equal(sendCount, 0);
  assert.equal(database.state.sentUpdates.length, 0);
  assert.equal(database.state.failureUpdates.length, 1);
  assert.match(database.state.failureUpdates[0].values[3], /integrity check failed/i);
});

test('customer access email stops automatic retries after a permanent provider rejection', async () => {
  const database = createAccessEmailDatabase();
  const result = await processOneCustomerAccessEmail({
    database,
    accessTokenSecret: SECRET,
    frontendUrl: 'https://learn.example',
    sendEmail: async () => { throw Object.assign(new Error('Invalid sender domain'), { retryable: false }); },
  });
  assert.equal(result, false);
  assert.equal(database.state.failureUpdates.length, 1);
  assert.equal(database.state.failureUpdates[0].values[1], 'dead');
});

test('customer access email worker refuses non-HTTPS public origins', async () => {
  const database = createAccessEmailDatabase();
  let sendCount = 0;
  const result = await processOneCustomerAccessEmail({
    database,
    accessTokenSecret: SECRET,
    frontendUrl: 'http://learn.example',
    sendEmail: async () => { sendCount += 1; return 'should-not-send'; },
  });
  assert.equal(result, false);
  assert.equal(sendCount, 0);
  assert.equal(database.state.failureUpdates.length, 1);
  assert.match(database.state.failureUpdates[0].values[3], /HTTPS/i);
});
