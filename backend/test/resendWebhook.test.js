const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  verifyResendWebhook,
  processResendWebhook,
  reconcileUnmatchedResendEvents,
} = require('../src/lib/resendWebhook');

const SECRET = 'whsec_' + Buffer.from('test-resend-webhook-signing-secret').toString('base64');
const NOW = 1796565600000;
const MESSAGE_ID = 'msg_01JTESTRESENDEVENT0000000001';
const EMAIL_ID = 're_01JTESTRESENDEMAIL0000000001';

function signedHeaders(rawBody, overrides = {}) {
  const timestamp = String(Math.floor(NOW / 1000));
  const key = Buffer.from(SECRET.slice(6), 'base64');
  const signature = crypto.createHmac('sha256', key)
    .update(Buffer.concat([Buffer.from(MESSAGE_ID + '.' + timestamp + '.'), rawBody]))
    .digest('base64');
  return {
    'svix-id': MESSAGE_ID,
    'svix-timestamp': timestamp,
    'svix-signature': 'v1,' + signature,
    ...overrides,
  };
}

function makeDatabase(options = {}) {
  const state = { queries: [], updates: [], eventRows: options.events || [] };
  return {
    state,
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) return { rowCount: 0, rows: [] };
          if (sql.includes('INSERT INTO email_delivery_events')) {
            if (options.duplicate) return { rowCount: 0, rows: [] };
            state.eventRows.push({ id: 'event-row-1', event_type: values[1], provider_email_id: values[2], processing_status: 'received' });
            return { rowCount: 1, rows: [{ id: 'event-row-1' }] };
          }
          if (sql.includes('SELECT id, event_type FROM email_delivery_events')) {
            return { rowCount: state.eventRows.length, rows: state.eventRows };
          }
          if (sql.includes('INSERT INTO notifications')) return { rowCount: 2, rows: [{ id: 'admin-alert-1' }, { id: 'admin-alert-2' }] };
          if (sql.includes('UPDATE email_delivery_events')) {
            state.updates.push({ sql, values });
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('UPDATE purchase_email_outbox')) return { rowCount: options.affected ?? 1, rows: [{ id: 'purchase-email-1' }] };
          if (sql.includes('UPDATE customer_access_email_outbox')) return { rowCount: options.affected ?? 1, rows: [{ id: 'access-email-1' }] };
          if (sql.includes('UPDATE notification_deliveries')) return { rowCount: options.affected ?? 1, rows: [{ notification_id: 'notification-1' }] };
          if (sql.includes('UPDATE notifications')) return { rowCount: 1, rows: [] };
          throw new Error('Unexpected webhook transaction query: ' + sql);
        },
        release() {},
      };
    },
  };
}

test('Resend webhook signature verification uses the raw body and Svix timestamp replay window', () => {
  const rawBody = Buffer.from(JSON.stringify({ type: 'email.delivered', data: { email_id: EMAIL_ID } }));
  const headers = signedHeaders(rawBody);
  const verified = verifyResendWebhook({ rawBody, headers, secret: SECRET, now: NOW });
  assert.equal(verified.messageId, MESSAGE_ID);
  assert.equal(verified.timestamp, Math.floor(NOW / 1000));
  assert.throws(() => verifyResendWebhook({ rawBody: Buffer.from(rawBody.toString() + ' '), headers, secret: SECRET, now: NOW }), /signature verification failed/);
  assert.throws(() => verifyResendWebhook({ rawBody, headers: signedHeaders(rawBody, { 'svix-timestamp': '1' }), secret: SECRET, now: NOW }), /replay window/);
  assert.throws(() => verifyResendWebhook({ rawBody, headers, secret: 'missing-secret', now: NOW }), /secret is not configured/);
});

test('verified delivered events are idempotently stored and update all matching email outboxes', async () => {
  const database = makeDatabase();
  const event = {
    type: 'email.delivered',
    created_at: '2026-12-06T12:00:00.000Z',
    data: { email_id: EMAIL_ID, to: ['Creator@Example.com'] },
  };
  const result = await processResendWebhook(database, MESSAGE_ID, event);
  assert.deepEqual(result, { duplicate: false, applied: true, affected: 3, processingStatus: 'applied' });
  const insert = database.state.queries.find(item => item.sql.includes('INSERT INTO email_delivery_events'));
  assert.equal(insert.values[0], MESSAGE_ID);
  assert.equal(insert.values[1], 'email.delivered');
  assert.equal(insert.values[2], EMAIL_ID);
  assert.match(insert.values[3], /^[a-f0-9]{64}$/);
  assert.match(database.state.queries.find(item => item.sql.includes('UPDATE customer_access_email_outbox')).sql, /encrypted_access_token = CASE WHEN \$2 = 'delivered' THEN NULL/);
});

test('bounce, complaint and suppression states are terminal while provider failures remain retryable', async () => {
  for (const [eventType, expectedStatus] of [
    ['email.bounced', 'bounced'],
    ['email.complained', 'complained'],
    ['email.suppressed', 'suppressed'],
    ['email.failed', 'failed'],
    ['email.delivery_delayed', 'delayed'],
  ]) {
    const database = makeDatabase();
    await processResendWebhook(database, MESSAGE_ID + eventType.slice(6), {
      type: eventType, data: { email_id: EMAIL_ID, to: ['creator@example.com'] },
    });
    const update = database.state.queries.find(item => item.sql.includes('UPDATE purchase_email_outbox'));
    assert.equal(update.values[1], expectedStatus);
    if (expectedStatus === 'failed') assert.match(update.sql, /NOW\(\) \+ INTERVAL '5 minutes'/);
    if (['bounced', 'complained', 'suppressed'].includes(expectedStatus)) {
      const alert = database.state.queries.find(item => item.sql.includes('INSERT INTO notifications'));
      assert.ok(alert);
      assert.deepEqual(alert.values[2], ['super_admin', 'platform_admin']);
      assert.match(alert.sql, /email_verified_at/);
    }
  }
});

test('duplicate provider event IDs do not repeat delivery state changes', async () => {
  const database = makeDatabase({ duplicate: true });
  const result = await processResendWebhook(database, MESSAGE_ID, {
    type: 'email.bounced', data: { email_id: EMAIL_ID },
  });
  assert.deepEqual(result, { duplicate: true, applied: false });
  assert.equal(database.state.queries.filter(item => item.sql.includes('UPDATE purchase_email_outbox')).length, 0);
});

test('webhook events that arrive before provider references are reconciled after send completion', async () => {
  const database = makeDatabase({
    events: [{ id: 'event-row-1', event_type: 'email.delivered', provider_email_id: EMAIL_ID, processing_status: 'unmatched' }],
  });
  const applied = await reconcileUnmatchedResendEvents(database, EMAIL_ID);
  assert.equal(applied, 1);
  assert.ok(database.state.queries.some(item => item.sql.includes('UPDATE purchase_email_outbox')));
  assert.ok(database.state.updates.some(item => /processing_status = 'applied'/.test(item.sql)));
});

test('email delivery migration records idempotent provider events and permanent outcomes', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/041_resend_delivery_events.sql'), 'utf8');
  assert.match(migration, /CREATE TABLE email_delivery_events/);
  assert.match(migration, /UNIQUE \(provider, provider_event_id\)/);
  assert.match(migration, /'bounced', 'complained', 'suppressed'/);
  assert.match(migration, /'delivered', 'delayed', 'bounced', 'complained', 'suppressed'/);
});
