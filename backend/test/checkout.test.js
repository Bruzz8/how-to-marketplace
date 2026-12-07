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
    queries: [],
    initializationCount: 0,
    savedAuthorizationUrl: null,
    initializing: false,
    initializedAt: null,
    lastInitializationError: null,
  };
  const publishedPolicy = options.publishedPolicy || null;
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
          if (sql.includes('FROM orders o JOIN payments p')) {
            return { rowCount: state.existing ? 1 : 0, rows: state.existing ? [{
              ...state.existing, payment_id: '66666666-6666-4666-8666-666666666666',
              payment_status: 'pending', authorization_url: state.savedAuthorizationUrl,
              initialized_at: state.savedAuthorizationUrl ? new Date().toISOString() : state.initializedAt,
              last_initialization_error: state.lastInitializationError,
              initialization_started_at: state.initializing ? new Date().toISOString() : null,
              initialization_attempts: state.initializationCount,
            }] : [] };
          }
          if (sql.includes('UPDATE payments') && sql.includes('initialization_started_at = NOW()')) {
            state.initializing = true;
            state.initializationCount += 1;
            return { rowCount: 1, rows: [{ id: 'payment-id' }] };
          }
          if (sql.includes('FROM legal_documents') && sql.includes("document_type = 'refund_policy'")) return { rowCount: publishedPolicy ? 1 : 0, rows: publishedPolicy ? [publishedPolicy] : [] };
          if (sql.includes('INSERT INTO legal_document_acceptances')) { state.legalAcceptanceValues = values; return { rowCount: 1, rows: [] }; }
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
            state.purchasePolicyVersion = values[7];
            state.idempotencyKey = values[1];
            state.email = values[2];
            return { rowCount: 1, rows: [order] };
          }
          if (sql.includes('INSERT INTO order_items')) {
            state.orderItemValues = values;
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('INSERT INTO payments')) {
            state.paymentInsertCount += 1;
            state.paymentValues = values;
            state.existing = {
              ...state.createdOrder,
              customer_email: state.email,
              provider_reference: values[1],
              payment_id: '66666666-6666-4666-8666-666666666666',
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
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('FROM orders o') && sql.includes('INNER JOIN payments p')) {
        const matches = state.existing &&
          state.existing.order_reference === values[0] &&
          state.existing.customer_email.toLowerCase() === values[1];
        return { rowCount: matches ? 1 : 0, rows: matches ? [{
          order_reference: state.existing.order_reference,
          order_status: state.existing.status,
          currency_code: state.existing.currency_code,
          total_minor: state.existing.total_minor,
          payment_status: 'pending',
          provider: 'paystack',
          payment_updated_at: new Date().toISOString(),
        }] : [] };
      }
      if (sql.includes('SET authorization_url = $2')) {
        state.savedAuthorizationUrl = values[1];
        state.initializing = false;
        return { rowCount: 1, rows: [{ id: 'payment-id' }] };
      }
      if (sql.includes('SET initialization_started_at = NULL')) {
        state.initializing = false;
        state.initializedAt = new Date().toISOString();
        state.lastInitializationError = values[1];
        return { rowCount: 1, rows: [] };
      }
      throw new Error(`Unexpected root SQL in checkout test: ${sql}`);
    },
  };
}

async function withCheckout(database, callback, options = {}) {
  const app = express();
  app.use(express.json());
  app.use('/api/checkout', createCheckoutRouter(database, options));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    return await callback(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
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
      policyAccepted: true,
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

test('checkout requires explicit no-refund acknowledgement before creating an order', async () => {
  const database = createFakeDatabase();
  await withCheckout(database, async baseUrl => {
    const response = await checkoutRequest(baseUrl, { policyAccepted: false });
    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /no refunds are offered/i);
  });
  assert.equal(database.state.orderInsertCount, 0);
});

test('checkout creates an order using the published database price and snapshots the 80/20 creator split when creator monetization is enabled', async () => {
  const database = createFakeDatabase({ product: {
    product_id: PRODUCT_ID,
    title: 'Practical JavaScript',
    owner_type: 'creator',
    creator_id: '44444444-4444-4444-8444-444444444444',
    product_version_id: VERSION_ID,
    version_label: '1.2.0',
    price_minor: '12501',
    currency_code: 'KES',
    is_free: false,
  } });
  const previous = process.env.CREATOR_MONETIZATION_ENABLED;
  process.env.CREATOR_MONETIZATION_ENABLED = 'true';
  try {
    await withCheckout(database, async baseUrl => {
    const response = await checkoutRequest(baseUrl);
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.reused, false);
    assert.equal(body.order.subtotalMinor, '12501');
    assert.equal(body.order.processingFeeMinor, '0');
    assert.equal(body.order.totalMinor, '12501');
    assert.match(body.paymentReference, /^HTO-[A-F0-9]{32}$/);
    assert.equal(database.state.orderInsertCount, 1);
    assert.equal(database.state.paymentInsertCount, 1);
    assert.equal(database.state.orderItemValues[8], 10000);
    assert.equal(database.state.orderItemValues[9], 2501);
    assert.equal(database.state.paymentValues[2], 12501);
    assert.equal(database.state.purchasePolicyVersion, 'no-refund-policy-1.0');
    });
  } finally {
    if (previous === undefined) delete process.env.CREATOR_MONETIZATION_ENABLED;
    else process.env.CREATOR_MONETIZATION_ENABLED = previous;
  }
});

test('creator-owned paid checkout is blocked until creator monetization is explicitly enabled', async () => {
  const database = createFakeDatabase({ product: {
    product_id: PRODUCT_ID,
    title: 'Creator Guide',
    owner_type: 'creator',
    creator_id: '44444444-4444-4444-8444-444444444444',
    product_version_id: VERSION_ID,
    version_label: '1.0.0',
    price_minor: '5000',
    currency_code: 'KES',
    is_free: false,
  } });
  const previous = process.env.CREATOR_MONETIZATION_ENABLED;
  delete process.env.CREATOR_MONETIZATION_ENABLED;
  try {
    await withCheckout(database, async baseUrl => {
      const response = await checkoutRequest(baseUrl);
      const body = await response.json();
      assert.equal(response.status, 503);
      assert.equal(body.success, false);
      assert.match(body.message, /creator payments and payouts are being configured/i);
    });
    assert.equal(database.state.orderInsertCount, 0);
    assert.equal(database.state.paymentInsertCount, 0);
  } finally {
    if (previous === undefined) delete process.env.CREATOR_MONETIZATION_ENABLED;
    else process.env.CREATOR_MONETIZATION_ENABLED = previous;
  }
});

test('checkout records acceptance of the published no-refund legal document version', async () => {
  const database = createFakeDatabase({ publishedPolicy: { id: '77777777-7777-4777-8777-777777777777', version: '2.1' } });
  await withCheckout(database, async baseUrl => {
    const response = await checkoutRequest(baseUrl);
    assert.equal(response.status, 201);
    assert.equal(database.state.purchasePolicyVersion, '2.1');
    assert.equal(database.state.legalAcceptanceValues[0], '77777777-7777-4777-8777-777777777777');
    assert.equal(database.state.legalAcceptanceValues[1], 'learner@example.com');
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

test('checkout does not send free products through paid checkout', async () => {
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
    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /free/i);
  });
  assert.equal(database.state.orderInsertCount, 0);
});

test('Paystack initialization rejects currencies absent from the merchant allow-list', async () => {
  const database = createFakeDatabase({ product: {
    product_id: PRODUCT_ID,
    title: 'International Guide',
    owner_type: 'company',
    creator_id: null,
    product_version_id: VERSION_ID,
    version_label: '1.0.0',
    price_minor: '2500',
    currency_code: 'NGN',
    is_free: false,
  } });
  const previous = {
    enabled: process.env.PAYMENTS_ENABLED,
    fee: process.env.PAYMENT_FEE_POLICY_CONFIRMED,
    secret: process.env.PAYSTACK_SECRET_KEY,
    callback: process.env.PAYSTACK_CALLBACK_URL,
    currencies: process.env.PAYSTACK_SUPPORTED_CURRENCIES,
  };
  process.env.PAYMENTS_ENABLED = 'true';
  process.env.PAYMENT_FEE_POLICY_CONFIRMED = 'true';
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_checkout_example';
  process.env.PAYSTACK_CALLBACK_URL = 'https://example.test/payment/callback';
  process.env.PAYSTACK_SUPPORTED_CURRENCIES = 'KES';
  let providerCalls = 0;
  try {
    await withCheckout(database, async baseUrl => {
      const created = await checkoutRequest(baseUrl);
      const order = (await created.json()).order;
      const response = await fetch(`${baseUrl}/api/checkout/orders/${order.reference}/paystack/initialize`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'learner@example.com' }),
      });
      const body = await response.json();
      assert.equal(response.status, 422);
      assert.match(body.message, /not been confirmed as enabled/i);
      assert.equal(providerCalls, 0);
    }, { initializeTransaction: async () => {
      providerCalls += 1;
      return { authorizationUrl: 'https://pay.example.test/authorize', reference: 'PAYSTACK-REFERENCE' };
    } });
  } finally {
    if (previous.enabled === undefined) delete process.env.PAYMENTS_ENABLED; else process.env.PAYMENTS_ENABLED = previous.enabled;
    if (previous.fee === undefined) delete process.env.PAYMENT_FEE_POLICY_CONFIRMED; else process.env.PAYMENT_FEE_POLICY_CONFIRMED = previous.fee;
    if (previous.secret === undefined) delete process.env.PAYSTACK_SECRET_KEY; else process.env.PAYSTACK_SECRET_KEY = previous.secret;
    if (previous.callback === undefined) delete process.env.PAYSTACK_CALLBACK_URL; else process.env.PAYSTACK_CALLBACK_URL = previous.callback;
    if (previous.currencies === undefined) delete process.env.PAYSTACK_SUPPORTED_CURRENCIES; else process.env.PAYSTACK_SUPPORTED_CURRENCIES = previous.currencies;
  }
});

test('Paystack initialization persists and reuses one authorization URL for the same order', async () => {
  const database = createFakeDatabase();
  const previous = {
    enabled: process.env.PAYMENTS_ENABLED, fee: process.env.PAYMENT_FEE_POLICY_CONFIRMED,
    secret: process.env.PAYSTACK_SECRET_KEY, callback: process.env.PAYSTACK_CALLBACK_URL,
    currencies: process.env.PAYSTACK_SUPPORTED_CURRENCIES,
  };
  process.env.PAYMENTS_ENABLED = 'true';
  process.env.PAYMENT_FEE_POLICY_CONFIRMED = 'true';
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_checkout_example';
  process.env.PAYSTACK_CALLBACK_URL = 'https://example.test/payment/callback';
  process.env.PAYSTACK_SUPPORTED_CURRENCIES = 'KES';
  let providerCalls = 0;
  try {
    await withCheckout(database, async baseUrl => {
      const created = await checkoutRequest(baseUrl);
      const order = (await created.json()).order;
      const initialize = () => fetch(`${baseUrl}/api/checkout/orders/${order.reference}/paystack/initialize`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'learner@example.com' }),
      });
      const firstResponse = await initialize();
      const first = await firstResponse.json();
      assert.equal(firstResponse.status, 200);
      assert.equal(first.authorizationUrl, 'https://pay.example.test/authorize');
      const secondResponse = await initialize();
      const second = await secondResponse.json();
      assert.equal(secondResponse.status, 200);
      assert.equal(second.reused, true);
      assert.equal(second.authorizationUrl, first.authorizationUrl);
      assert.equal(providerCalls, 1);
    }, { initializeTransaction: async args => {
      providerCalls += 1;
      return { authorizationUrl: 'https://pay.example.test/authorize', reference: args.reference };
    } });
    assert.equal(database.state.initializationCount, 1);
  } finally {
    for (const [key, value] of Object.entries({
      PAYMENTS_ENABLED: previous.enabled, PAYMENT_FEE_POLICY_CONFIRMED: previous.fee,
      PAYSTACK_SECRET_KEY: previous.secret, PAYSTACK_CALLBACK_URL: previous.callback,
      PAYSTACK_SUPPORTED_CURRENCIES: previous.currencies,
    })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('Paystack initialization remains disabled until payment and fee policy are explicitly confirmed', async () => {
  const previous = {
    enabled: process.env.PAYMENTS_ENABLED,
    fee: process.env.PAYMENT_FEE_POLICY_CONFIRMED,
    secret: process.env.PAYSTACK_SECRET_KEY,
    callback: process.env.PAYSTACK_CALLBACK_URL,
  };
  process.env.PAYMENTS_ENABLED = 'false';
  process.env.PAYMENT_FEE_POLICY_CONFIRMED = 'false';
  delete process.env.PAYSTACK_SECRET_KEY;
  delete process.env.PAYSTACK_CALLBACK_URL;
  try {
    await withCheckout(createFakeDatabase(), async baseUrl => {
      const response = await fetch(`${baseUrl}/api/checkout/orders/HTO-12345678901234567890123456789012/paystack/initialize`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'learner@example.com' }),
      });
      assert.equal(response.status, 503);
      const body = await response.json();
      assert.equal(body.success, false);
      assert.match(body.message, /not enabled/i);
    });
  } finally {
    if (previous.enabled === undefined) delete process.env.PAYMENTS_ENABLED; else process.env.PAYMENTS_ENABLED = previous.enabled;
    if (previous.fee === undefined) delete process.env.PAYMENT_FEE_POLICY_CONFIRMED; else process.env.PAYMENT_FEE_POLICY_CONFIRMED = previous.fee;
    if (previous.secret === undefined) delete process.env.PAYSTACK_SECRET_KEY; else process.env.PAYSTACK_SECRET_KEY = previous.secret;
    if (previous.callback === undefined) delete process.env.PAYSTACK_CALLBACK_URL; else process.env.PAYSTACK_CALLBACK_URL = previous.callback;
  }
});



test('customer order status lookup requires the matching email and does not expose customer details', async () => {
  const database = createFakeDatabase();
  await withCheckout(database, async baseUrl => {
    const created = await checkoutRequest(baseUrl);
    const order = (await created.json()).order;
    const valid = await fetch(`${baseUrl}/api/checkout/orders/${order.reference}/status`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'LEARNER@example.com' }),
    });
    assert.equal(valid.status, 200);
    assert.equal(valid.headers.get('cache-control'), 'no-store, private');
    const body = await valid.json();
    assert.deepEqual(body.order, {
      reference: order.reference,
      status: 'pending',
      paymentStatus: 'pending',
      currencyCode: 'KES',
      totalMinor: '12501',
      updatedAt: body.order.updatedAt,
    });
    assert.equal(JSON.stringify(body).includes('learner@example.com'), false);

    const mismatch = await fetch(`${baseUrl}/api/checkout/orders/${order.reference}/status`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'someone-else@example.com' }),
    });
    assert.equal(mismatch.status, 404);
  });
});


test('checkout recovers the committed order after a concurrent idempotency-key insert conflict', async () => {
  const database = createFakeDatabase();
  const existingOrder = {
    id: '55555555-5555-4555-8555-555555555555',
    order_reference: 'HTO-CONCURRENT-ORDER-1234567890',
    customer_email: 'learner@example.com',
    currency_code: 'KES',
    subtotal_minor: '12501',
    processing_fee_minor: '0',
    total_minor: '12501',
    status: 'pending',
    provider_reference: 'HTO-CONCURRENT-ORDER-1234567890',
    product_id: PRODUCT_ID,
    product_version_id: VERSION_ID,
  };
  const originalConnect = database.connect.bind(database);
  database.connect = async () => {
    const client = await originalConnect();
    const originalQuery = client.query.bind(client);
    client.query = async (sql, values = []) => {
      if (sql.includes('INSERT INTO orders')) {
        database.state.existing = existingOrder;
        const conflict = new Error('duplicate idempotency key');
        conflict.code = '23505';
        throw conflict;
      }
      return originalQuery(sql, values);
    };
    return client;
  };
  const originalRootQuery = database.query.bind(database);
  database.query = async (sql, values = []) => {
    if (sql.includes('FROM orders o') && sql.includes('checkout_idempotency_key')) {
      const match = database.state.existing &&
        database.state.existing.order_reference === existingOrder.order_reference &&
        values[0] === IDEMPOTENCY_KEY;
      return { rowCount: match ? 1 : 0, rows: match ? [existingOrder] : [] };
    }
    return originalRootQuery(sql, values);
  };

  await withCheckout(database, async baseUrl => {
    const response = await checkoutRequest(baseUrl);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.reused, true);
    assert.equal(body.order.reference, existingOrder.order_reference);
  });
});


test('uncertain Paystack initialization is reconciled before another provider session can be started', async () => {
  const database = createFakeDatabase();
  const previous = {
    enabled: process.env.PAYMENTS_ENABLED, fee: process.env.PAYMENT_FEE_POLICY_CONFIRMED,
    secret: process.env.PAYSTACK_SECRET_KEY, callback: process.env.PAYSTACK_CALLBACK_URL,
    currencies: process.env.PAYSTACK_SUPPORTED_CURRENCIES,
  };
  process.env.PAYMENTS_ENABLED = 'true';
  process.env.PAYMENT_FEE_POLICY_CONFIRMED = 'true';
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_checkout_example';
  process.env.PAYSTACK_CALLBACK_URL = 'https://example.test/payment/status';
  process.env.PAYSTACK_SUPPORTED_CURRENCIES = 'KES';
  let providerCalls = 0;
  try {
    await withCheckout(database, async baseUrl => {
      const created = await checkoutRequest(baseUrl);
      const order = (await created.json()).order;
      const initialize = () => fetch(`${baseUrl}/api/checkout/orders/${order.reference}/paystack/initialize`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'learner@example.com' }),
      });
      const first = await initialize();
      assert.equal(first.status, 503);
      const second = await initialize();
      assert.equal(second.status, 202);
      const body = await second.json();
      assert.equal(body.pending, true);
      assert.match(body.message, /Do not start another payment/);
      assert.equal(providerCalls, 1);
      assert.ok(database.state.initializedAt);
      assert.ok(database.state.lastInitializationError);
    }, { initializeTransaction: async () => {
      providerCalls += 1;
      throw new Error('Provider response timed out after request submission');
    } });
  } finally {
    for (const [key, value] of Object.entries({
      PAYMENTS_ENABLED: previous.enabled, PAYMENT_FEE_POLICY_CONFIRMED: previous.fee,
      PAYSTACK_SECRET_KEY: previous.secret, PAYSTACK_CALLBACK_URL: previous.callback,
      PAYSTACK_SUPPORTED_CURRENCIES: previous.currencies,
    })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
