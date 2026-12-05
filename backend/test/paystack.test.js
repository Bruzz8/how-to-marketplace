const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  initializeTransaction,
  verifyTransaction,
  verifyWebhookSignature,
  validateTransactionInput,
} = require('../src/lib/paystack');

const SECRET = 'sk_test_example_secret';

test('checkout validation requires safe amount, valid reference, email and supported currency', () => {
  assert.throws(() => validateTransactionInput({ email: 'bad', amount: 100, currency: 'KES', reference: 'ref-1' }), /email/i);
  assert.throws(() => validateTransactionInput({ email: 'a@example.com', amount: 0, currency: 'KES', reference: 'ref-1' }), /amount/i);
  assert.throws(() => validateTransactionInput({ email: 'a@example.com', amount: 100, currency: 'EUR', reference: 'ref-1' }), /currency/i);
  assert.throws(() => validateTransactionInput({ email: 'a@example.com', amount: 100, currency: 'KES', reference: 'bad/ref' }), /reference/i);
});

test('transaction initialization sends trusted server amount and validates checkout URL', async () => {
  let request;
  const result = await initializeTransaction({
    email: ' Learner@example.com ',
    amount: 12500,
    currency: 'KES',
    reference: 'HT-ORDER-123',
    callbackUrl: 'https://howto.example/checkout/return',
  }, {
    secretKey: SECRET,
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return {
        ok: true,
        async json() {
          return { status: true, data: { authorization_url: 'https://checkout.paystack.com/abc', access_code: 'abc', reference: 'HT-ORDER-123' } };
        },
      };
    },
  });
  assert.equal(request.url, 'https://api.paystack.co/transaction/initialize');
  assert.equal(request.options.headers.authorization, `Bearer ${SECRET}`);
  assert.equal(request.body.email, 'learner@example.com');
  assert.equal(request.body.amount, '12500');
  assert.equal(request.body.currency, 'KES');
  assert.equal(result.authorizationUrl, 'https://checkout.paystack.com/abc');
});

test('transaction initialization rejects an untrusted checkout URL', async () => {
  await assert.rejects(() => initializeTransaction({
    email: 'a@example.com', amount: 100, currency: 'KES', reference: 'HT-ORDER-123',
  }, {
    secretKey: SECRET,
    fetchImpl: async () => ({ ok: true, async json() { return { status: true, data: { authorization_url: 'https://evil.example', reference: 'HT-ORDER-123' } }; } }),
  }), /invalid checkout response/i);
});

test('transaction verification URL-encodes the reference and returns provider data', async () => {
  let url;
  const result = await verifyTransaction('HT-ORDER-123', {
    secretKey: SECRET,
    fetchImpl: async value => {
      url = value;
      return { ok: true, async json() { return { status: true, data: { status: 'success', reference: 'HT-ORDER-123', amount: 12500, currency: 'KES' } }; } };
    },
  });
  assert.equal(url, 'https://api.paystack.co/transaction/verify/HT-ORDER-123');
  assert.equal(result.status, 'success');
});

test('legacy X-Paystack-Signature validates exact raw request bytes', () => {
  const raw = Buffer.from('{"event":"charge.success","amount":12500}');
  const signature = crypto.createHmac('sha512', SECRET).update(raw).digest('hex');
  assert.equal(verifyWebhookSignature(raw, { 'x-paystack-signature': signature }, { webhookSecret: SECRET }), true);
  assert.equal(verifyWebhookSignature(Buffer.from(raw.toString() + ' '), { 'x-paystack-signature': signature }, { webhookSecret: SECRET }), false);
});

test('timestamped Paystack-Signature validates timestamp and v1 signature', () => {
  const raw = Buffer.from('{"event":"charge.success"}');
  const now = 1796500000000;
  const timestamp = String(Math.floor(now / 1000));
  const signature = crypto.createHmac('sha512', SECRET).update(timestamp).update('.').update(raw).digest('hex');
  const header = `t=${timestamp},v1=whk_test:${signature}`;
  assert.equal(verifyWebhookSignature(raw, { 'paystack-signature': header }, { webhookSecret: SECRET, now }), true);
  assert.equal(verifyWebhookSignature(raw, { 'paystack-signature': header }, { webhookSecret: SECRET, now: now + 301000 }), false);
});

test('webhook signatures reject malformed and missing headers', () => {
  const raw = Buffer.from('{}');
  assert.equal(verifyWebhookSignature(raw, { 'x-paystack-signature': 'abc' }, { webhookSecret: SECRET }), false);
  assert.equal(verifyWebhookSignature(raw, {}, { webhookSecret: SECRET }), false);
});
