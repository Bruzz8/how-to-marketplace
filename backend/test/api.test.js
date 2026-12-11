const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { app } = require('../src/server');
const catalogueRoutes = require('../src/routes/catalogue');

let server;
let baseUrl;

before(async () => {
  server = createServer(app);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!server?.listening) return;

  await new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
});

test('health endpoint reports that the API is running', async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.message, 'HOW TO? API is running.');
  assert.equal(typeof body.timestamp, 'string');
});

test('authenticated account endpoint rejects requests without a bearer token', async () => {
  const response = await fetch(`${baseUrl}/api/auth/me`);
  const body = await response.json();

  assert.equal(response.status, 401);
  assert.equal(body.success, false);
  assert.equal(body.message, 'Authentication is required.');
});

test('creator tutorial API is mounted and protected by authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/tutorials`);
  const body = await response.json();

  assert.equal(response.status, 401);
  assert.equal(body.success, false);
  assert.equal(body.message, 'Authentication is required.');
});


test('creator tutorial submission endpoint is mounted and protected', async () => {
  const response = await fetch(`${baseUrl}/api/creators/tutorials/00000000-0000-4000-8000-000000000001/submit`, {
    method: 'POST',
  });
  const body = await response.json();

  assert.equal(response.status, 401);
  assert.equal(body.success, false);
  assert.equal(body.message, 'Authentication is required.');
});

test('company product catalogue API is mounted and protected', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products`);
  const body = await response.json();

  assert.equal(response.status, 401);
  assert.equal(body.success, false);
  assert.equal(body.message, 'Authentication is required.');
});

test('admin product moderation queue is mounted and protected', async () => {
  const response = await fetch(`${baseUrl}/api/admin/products/queue`);
  const body = await response.json();

  assert.equal(response.status, 401);
  assert.equal(body.success, false);
  assert.equal(body.message, 'Authentication is required.');
});

test('unknown API paths return the documented JSON 404 response', async () => {
  const response = await fetch(`${baseUrl}/api/route-that-does-not-exist`);
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.deepEqual(body, {
    success: false,
    message: 'API endpoint not found.',
  });
});

test('malformed JSON receives a safe 400 response', async () => {
  const response = await fetch(`${baseUrl}/api/creators/onboarding`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"invalid":',
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.deepEqual(body, {
    success: false,
    message: 'Request body contains invalid JSON.',
  });
});

test('oversized JSON receives a safe 413 response', async () => {
  const response = await fetch(`${baseUrl}/api/creators/onboarding`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: 'x'.repeat(1024 * 1024 + 1),
  });
  const body = await response.json();

  assert.equal(response.status, 413);
  assert.deepEqual(body, {
    success: false,
    message: 'Request body is too large.',
  });
});

test('email preflight rejects malformed addresses before Neon Auth signup', async () => {
  const response = await fetch(`${baseUrl}/api/auth/email-preflight`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@@example.com' }),
  });
  const body = await response.json();

  assert.equal(response.status, 422);
  assert.equal(body.success, false);
  assert.equal(body.valid, false);
});

test('shared email validation rejects common provider typos and suggests the correct domain', async () => {
  const response = await fetch(`${baseUrl}/api/auth/validate-email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@gmial.com' }),
  });
  const body = await response.json();
  assert.equal(response.status, 422);
  assert.equal(body.valid, false);
  assert.equal(body.suggestedDomain, 'gmail.com');
  assert.match(body.message, /gmail\.com/i);
});

test('shared email validation rejects disposable addresses', async () => {
  const response = await fetch(`${baseUrl}/api/auth/validate-email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@emailnator.com' }),
  });
  const body = await response.json();
  assert.equal(response.status, 422);
  assert.equal(body.valid, false);
  assert.match(body.message, /disposable/i);
});

test('email preflight rejects known disposable email providers', async () => {
  const response = await fetch(`${baseUrl}/api/auth/email-preflight`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'learner@mailinator.com' }),
  });
  const body = await response.json();

  assert.equal(response.status, 422);
  assert.equal(body.success, false);
  assert.match(body.message, /disposable/i);
});


test('public catalogue rejects unsupported sorting without querying the database', async () => {
  const response = await fetch(`${baseUrl}/api/catalogue?sort=untrusted_sql`);
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.success, false);
  assert.match(body.message, /sort order/i);
});

test('public catalogue requires a currency for price sorting', async () => {
  const response = await fetch(`${baseUrl}/api/catalogue?sort=price_low`);
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.success, false);
  assert.match(body.message, /currency/i);
});

test('public catalogue rejects array-valued filter parameters safely', async () => {
  const response = await fetch(`${baseUrl}/api/catalogue?currency=USD&currency=KES`);
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.success, false);
  assert.match(body.message, /single text value/i);
});


test('catalogue filter builder parameterizes combined search and discovery filters', () => {
  const built = catalogueRoutes.buildCatalogueFilters({
    search: 'javascript',
    category: 'web-development',
    language: 'en',
    owner_type: 'creator',
    price_type: 'paid',
    currency: 'kes',
    sort: 'price_low',
  });

  assert.equal(built.error, undefined);
  assert.deepEqual(built.values, [
    '%javascript%',
    'web-development',
    'en',
    'creator',
    'KES',
  ]);
  assert.ok(built.filters.some(filter => filter.includes('c.slug = $2')));
  assert.ok(built.filters.some(filter => filter.includes("COALESCE(pv.product_snapshot->>'languageCode',p.language_code) = $3")));
  assert.ok(built.filters.some(filter => filter.includes("pv.product_snapshot->>'title'")));
  assert.ok(built.filters.some(filter => filter.includes("jsonb_array_elements(COALESCE(pv.product_snapshot->'categories'")));
  assert.ok(built.filters.includes('p.owner_type = $4'));
  assert.ok(built.filters.includes('pv.is_free = FALSE'));
  assert.ok(built.filters.includes('pv.currency_code = $5'));
  assert.equal(built.sort, 'price_low');
});

test('catalogue sorting is selected only from the fixed SQL order whitelist', () => {
  for (const sort of ['recommended', 'newest', 'oldest', 'title_asc', 'price_low', 'price_high']) {
    assert.equal(typeof catalogueRoutes.ORDER_BY[sort], 'string');
    assert.ok(!catalogueRoutes.ORDER_BY[sort].includes(';'));
  }

  assert.equal(catalogueRoutes.buildCatalogueFilters({ sort: 'title_asc; DROP TABLE products' }).error !== undefined, true);
});

test('catalogue rejects invalid publisher and price filter values', () => {
  assert.match(
    catalogueRoutes.buildCatalogueFilters({ owner_type: 'admin' }).error,
    /owner filter/i
  );
  assert.match(
    catalogueRoutes.buildCatalogueFilters({ price_type: 'discounted' }).error,
    /free or paid/i
  );
});

test('admin user directory requires authenticated administrator access', async () => {
  const response = await fetch(baseUrl + '/api/admin/users');
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.equal(body.success, false);
  assert.equal(body.message, 'Authentication is required.');
});

test('admin account suspension rejects unauthenticated requests', async () => {
  const response = await fetch(baseUrl + '/api/admin/users/00000000-0000-4000-8000-000000000001/suspend', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'Policy violation confirmed by review.' }),
  });
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.equal(body.success, false);
});

test('permanent account deletion rejects unauthenticated requests', async () => {
  const response = await fetch(baseUrl + '/api/admin/users/00000000-0000-4000-8000-000000000001', {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'Confirmed account deletion request.' }),
  });
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.equal(body.success, false);
});
