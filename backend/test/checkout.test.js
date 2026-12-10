const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createServer } = require('node:http');
const { createCheckoutRouter } = require('../src/routes/checkout');

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const VERSION_ID = '22222222-2222-4222-8222-222222222222';
const IDEMPOTENCY_KEY = '33333333-3333-4333-8333-333333333333';

function createFakeDatabase(options = {}) {
  const state = {
    existing: null,
    orderInsertCount: 0,
    paymentInsertCount: 0,
    purchaseInsertCount: 0,
    accessTokenInsertCount: 0,
    queries: [],
  };
  const product = options.product === undefined ? {
    product_id: PRODUCT_ID,
    title: 'Practical JavaScript',
    owner_type: 'company',
    creator_id: null,
    product_version_id: VERSION_ID,
    version_label: '1.2.0',
    price_minor: '12501',
    currency_code: 'KES',
    is_free: false,
  } : options.product;

  return {
    state,
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) return { rowCount: 0, rows: [] };
          if (sql.includes('FROM orders o') && sql.includes('checkout_idempotency_key')) {
            return { rowCount: state.existing ? 1 : 0, rows: state.existing ? [state.existing] : [] };
          }
          if (sql.includes('FROM products p') && sql.includes('FOR SHARE OF p, pv')) {
            return { rowCount: product ? 1 : 0, rows: product ? [product] : [] };
          }
          if (sql.includes('INSERT INTO orders')) {
            state.orderInsertCount += 1;
            const order = {
              id: '55555555-5555-4555-8555-555555555555',
              order_reference: values[0],
              status: 'pending',
              currency_code: values[3],
              subtotal_minor: String(values[4]),
              processing_fee_minor: String(values[5]),
              total_minor: String(values[6]),
            };
            state.createdOrder = order;
            state.idempotencyKey = values[1];
            state.email = values[2];
            state.existing = {
              ...order,
              customer_email: values[2],
              provider_reference: null,
              product_id: PRODUCT_ID,
              product_version_id: VERSION_ID,
            };
            return { rowCount: 1, rows: [order] };
          }
          if (sql.includes('INSERT INTO order_items')) {
            state.orderItemValues = values;
            return { rowCount: 1, rows: [{ id: '66666666-6666-4666-8666-666666666666' }] };
          }
          if (sql.includes('INSERT INTO purchases')) {
            state.purchaseInsertCount += 1;
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('SELECT pu.id AS purchase_id')) {
            return { rowCount: 1, rows: [{ purchase_id: '77777777-7777-4777-8777-777777777777' }] };
          }
          if (sql.includes('INSERT INTO access_tokens')) {
            state.accessTokenInsertCount += 1;
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('INSERT INTO payments')) {
            state.paymentInsertCount += 1;
            state.paymentValues = values;
            state.existing = {
              ...state.createdOrder,
              customer_email: state.email,
              provider_reference: values[1],
              product_id: PRODUCT_ID,
              product_version_id: VERSION_ID,
            };
            return { rowCount: 1, rows: [] };
          }
          throw new Error(`Unexpected SQL in checkout test: ${sql}`);
        },
        release() {},
      };
    },
  };
}

async function withCheckout(database, callback, secretKey = 'sk_test_checkout_unit_test') {
  const originalFetch = global.fetch;
  const originalPaymentsEnabled = process.env.PAYMENTS_ENABLED;
  const originalPaystackKey = process.env.PAYSTACK_SECRET_KEY;
  const originalDeliveryEnabled = process.env.PURCHASE_DELIVERY_ENABLED;
  process.env.PAYMENTS_ENABLED = 'true';
  process.env.PAYSTACK_SECRET_KEY = secretKey;
  global.fetch = async (url, options) => {
    if (String(url).startsWith('https://cloudflare-dns.com/dns-query')) {
      return { ok: true, async json() { return { Status: 0, Answer: [{ type: 15, data: '10 mx.example.com.' }] }; } };
    }
    if (!String(url).startsWith('https://api.paystack.co/')) return originalFetch(url, options);
    const body = JSON.parse(options.body);
    return { ok: true, async json() { return { status: true, data: {
      authorization_url: 'https://checkout.paystack.com/test-session',
      access_code: 'test-session', reference: body.reference,
    } }; } };
  };
  const app = express();
  app.use(express.json());
  app.use('/api/checkout', createCheckoutRouter(database));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    return await callback(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    global.fetch = originalFetch;
    if (originalPaystackKey === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = originalPaystackKey;
    if (originalPaymentsEnabled === undefined) delete process.env.PAYMENTS_ENABLED;
    else process.env.PAYMENTS_ENABLED = originalPaymentsEnabled;
    if (originalDeliveryEnabled === undefined) delete process.env.PURCHASE_DELIVERY_ENABLED;
    else process.env.PURCHASE_DELIVERY_ENABLED = originalDeliveryEnabled;
  }
}

function checkoutRequest(baseUrl, overrides = {}, key = IDEMPOTENCY_KEY) {
  return fetch(`${baseUrl}/api/checkout/orders`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'idempotency-key': key,
    },
    body: JSON.stringify({
      email: 'Learner@example.com',
      productId: PRODUCT_ID,
      productVersionId: VERSION_ID,
      ...overrides,
    }),
  });
}

test('checkout rejects invalid email, product identifiers and missing idempotency key', async () => {
  const database = createFakeDatabase();
  await withCheckout(database, async baseUrl => {
    const invalidEmail = await checkoutRequest(baseUrl, { email: 'bad-email' });
    assert.equal(invalidEmail.status, 400);
    assert.match((await invalidEmail.json()).message, /email/i);

    const invalidProduct = await checkoutRequest(baseUrl, { productId: 'not-a-uuid' });
    assert.equal(invalidProduct.status, 400);

    const missingKey = await checkoutRequest(baseUrl, {}, '');
    assert.equal(missingKey.status, 400);
  });
  assert.equal(database.state.orderInsertCount, 0);
});

test('checkout rejects misspelled email provider domains before creating an order', async () => {
  const database = createFakeDatabase();
  await withCheckout(database, async baseUrl => {
    const response = await checkoutRequest(baseUrl, { email: 'learner@gmial.com' });
    assert.equal(response.status, 422);
    assert.match((await response.json()).message, /gmail\.com/i);
  });
  assert.equal(database.state.orderInsertCount, 0);
});

test('checkout creates an order for a published YB TECH COMPANY product without creator earnings', async () => {
  const database = createFakeDatabase();
  await withCheckout(database, async baseUrl => {
    const response = await checkoutRequest(baseUrl);
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.reused, false);
    assert.equal(body.authorizationUrl, 'https://checkout.paystack.com/test-session');
    assert.equal(body.order.subtotalMinor, '12501');
    assert.equal(body.order.processingFeeMinor, '0');
    assert.equal(body.order.totalMinor, '12501');
    assert.match(body.paymentReference, /^HTO-[A-F0-9]{32}$/);
    assert.equal(database.state.orderInsertCount, 1);
    assert.equal(database.state.paymentInsertCount, 1);
    assert.equal(database.state.orderItemValues[8], 0);
    assert.equal(database.state.orderItemValues[9], 12501);
    assert.equal(database.state.paymentValues[2], 12501);
  });
});

test('checkout reuses an idempotent order and rejects reusing its key for different customer details', async () => {
  const database = createFakeDatabase();
  await withCheckout(database, async baseUrl => {
    const first = await checkoutRequest(baseUrl);
    assert.equal(first.status, 201);

    const repeated = await checkoutRequest(baseUrl);
    const repeatedBody = await repeated.json();
    assert.equal(repeated.status, 200);
    assert.equal(repeatedBody.reused, true);
    assert.equal(database.state.orderInsertCount, 1);

    const conflict = await checkoutRequest(baseUrl, { email: 'different@example.com' });
    assert.equal(conflict.status, 409);
  });
});

test('checkout refuses unpublished or unavailable products and does not create an order', async () => {
  const database = createFakeDatabase({ product: null });
  await withCheckout(database, async baseUrl => {
    const response = await checkoutRequest(baseUrl);
    assert.equal(response.status, 404);
  });
  assert.equal(database.state.orderInsertCount, 0);
});

test('free company products create an active purchase and access token without Paystack', async () => {
  const database = createFakeDatabase({ product: {
    product_id: PRODUCT_ID,
    title: 'Free Guide',
    owner_type: 'company',
    creator_id: null,
    product_version_id: VERSION_ID,
    version_label: '1.0.0',
    price_minor: '0',
    currency_code: 'KES',
    is_free: true,
  } });
  await withCheckout(database, async baseUrl => {
    const response = await checkoutRequest(baseUrl);
    const body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.free, true);
    assert.equal(body.paid, false);
    assert.equal(body.authorizationUrl, undefined);
    assert.equal(body.paymentReference, null);
    assert.equal(body.order.totalMinor, '0');
    assert.equal(body.buyerAccess.length, 1);
    assert.equal(typeof body.buyerAccess[0].token, 'string');
  });
  assert.equal(database.state.orderInsertCount, 1);
  assert.equal(database.state.paymentInsertCount, 0);
  assert.equal(database.state.purchaseInsertCount, 1);
  assert.equal(database.state.accessTokenInsertCount, 1);
});


test('live Paystack checkout remains blocked until secure delivery is enabled', async () => {
  const database = createFakeDatabase();
  await withCheckout(database, async baseUrl => {
    const response = await checkoutRequest(baseUrl);
    assert.equal(response.status, 503);
    assert.match((await response.json()).message, /secure buyer delivery/i);
  }, 'sk_live_checkout_unit_test');
  assert.equal(database.state.orderInsertCount, 0);
});
