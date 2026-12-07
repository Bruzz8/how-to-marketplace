const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ADMIN_PURCHASE_EMAIL, buildPurchaseEmail, sendTransactionalEmail } = require('../src/lib/purchaseEmail');
const { enqueuePurchaseEmail } = require('../src/lib/purchaseEmailOutbox');

function sampleOrder(overrides = {}) {
  return {
    order_reference: 'HT-2026-00042',
    customer_email: 'learner@example.com',
    customer_name: 'Alex Learner',
    currency_code: 'KES',
    total_minor: 12500,
    provider: 'paystack',
    provider_reference: 'PSK-REFERENCE-42',
    verified_at: '2026-12-05T10:30:00.000Z',
    items: [
      {
        product_title_snapshot: 'Secure Web Development',
        version_label_snapshot: '1.0.0',
        owner_type_snapshot: 'company',
        line_total_minor: 7500,
        currency_code: 'KES',
      },
      {
        product_title_snapshot: 'Creator Photography Course',
        version_label_snapshot: '2.1.0',
        owner_type_snapshot: 'creator',
        line_total_minor: 5000,
        currency_code: 'KES',
      },
    ],
    ...overrides,
  };
}

test('purchase notification is addressed to the company admin', () => {
  const message = buildPurchaseEmail(sampleOrder());
  assert.equal(ADMIN_PURCHASE_EMAIL, 'ybhowto@gmail.com');
  assert.equal(message.to, 'ybhowto@gmail.com');
});

test('purchase email includes company and creator items and verified payment details', () => {
  const message = buildPurchaseEmail(sampleOrder());
  assert.match(message.subject, /HT-2026-00042/);
  assert.match(message.html, /Secure Web Development/);
  assert.match(message.html, /Creator Photography Course/);
  assert.match(message.html, /YB TECH COMPANY/);
  assert.match(message.html, /Creator marketplace/);
  assert.match(message.text, /PSK-REFERENCE-42/);
  assert.match(message.text, /learner@example.com/);
});

test('purchase email escapes customer-controlled HTML', () => {
  const message = buildPurchaseEmail(sampleOrder({
    customer_name: '<img src=x onerror=alert(1)>',
  }));
  assert.doesNotMatch(message.html, /<img src=x/);
  assert.match(message.html, /&lt;img src=x/);
});

test('purchase email supports zero-decimal currencies', () => {
  const message = buildPurchaseEmail(sampleOrder({
    currency_code: 'JPY',
    total_minor: 500,
    items: [{
      product_title_snapshot: 'Japanese Language Basics',
      version_label_snapshot: '1.0.0',
      owner_type_snapshot: 'company',
      line_total_minor: 500,
      currency_code: 'JPY',
    }],
  }));
  assert.match(message.text, /¥500/);
});

test('purchase email refuses empty order items', () => {
  assert.throws(() => buildPurchaseEmail(sampleOrder({ items: [] })), /at least one order item/);
});

test('purchase email outbox enqueue is idempotent and only selects paid orders with successful payments', async () => {
  let query;
  let values;
  const result = await enqueuePurchaseEmail({
    async query(sql, params) {
      query = sql;
      values = params;
      return { rowCount: 1, rows: [{ id: 'outbox-id' }] };
    },
  }, '00000000-0000-4000-8000-000000000042');

  assert.equal(result.queued, true);
  assert.match(query, /o\.status = 'paid'/);
  assert.match(query, /p\.status = 'successful'/);
  assert.match(query, /ON CONFLICT \(order_id\) DO NOTHING/);
  assert.deepEqual(values, ['00000000-0000-4000-8000-000000000042', 'ybhowto@gmail.com']);
});

test('purchase email outbox requires the payment transaction client', async () => {
  await assert.rejects(() => enqueuePurchaseEmail(null, 'order-id'), /transaction-scoped database client/);
});

test('Resend API rate limits and server errors are retryable while configuration/client errors are permanent', async () => {
  const message = { to: 'buyer@example.com', subject: 'Test', html: '<p>Test</p>', text: 'Test' };
  const response = status => ({ ok: false, status, json: async () => ({}) });
  await assert.rejects(
    () => sendTransactionalEmail(message, { apiKey: 're_test', from: 'HOW TO? <mail@example.com>', fetcher: async () => response(400) }),
    error => error.providerStatus === 400 && error.retryable === false
  );
  await assert.rejects(
    () => sendTransactionalEmail(message, { apiKey: 're_test', from: 'HOW TO? <mail@example.com>', fetcher: async () => response(429) }),
    error => error.providerStatus === 429 && error.retryable === true
  );
  await assert.rejects(
    () => sendTransactionalEmail(message, { apiKey: 're_test', from: 'HOW TO? <mail@example.com>', fetcher: async () => response(503) }),
    error => error.providerStatus === 503 && error.retryable === true
  );
  const id = await sendTransactionalEmail(message, {
    apiKey: 're_test',
    from: 'HOW TO? <mail@example.com>',
    fetcher: async () => ({ ok: true, status: 200, json: async () => ({ id: 'resend-email-id' }) }),
  });
  assert.equal(id, 'resend-email-id');
});
