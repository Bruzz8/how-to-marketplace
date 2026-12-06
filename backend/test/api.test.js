const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { app } = require('../src/server');
const catalogueRoutes = require('../src/routes/catalogue');
const { productShareHtml } = catalogueRoutes;
const companyProductRoutes = require('../src/routes/companyProducts');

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

test('creator profile editing requires creator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/profile`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ publicName: 'Creator Name', preferredLanguage: 'en' }),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('public creator profile rejects malformed identifiers safely', async () => {
  const response = await fetch(`${baseUrl}/api/catalogue/creators/not-a-uuid`);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).success, false);
});

test('admin payout queue requires administrator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/admin/payouts`);
  assert.equal(response.status, 401);
});

test('creator payout statement requires creator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/payouts/statement`);
  assert.equal(response.status, 401);
});

test('creator analytics dashboard requires creator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/dashboard`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('creator agreement endpoint requires an authenticated applicant', async () => {
  const response = await fetch(`${baseUrl}/api/creators/agreement`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('creator onboarding requires authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/onboarding`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ publicName: 'Test Creator' }),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('creator tutorial API is mounted and protected by authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/tutorials`);
  const body = await response.json();

  assert.equal(response.status, 401);
  assert.equal(body.success, false);
  assert.equal(body.message, 'Authentication is required.');
});


test('creator lesson media listing is protected by creator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/tutorials/00000000-0000-4000-8000-000000000001/lessons/00000000-0000-4000-8000-000000000002/media`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('creator lesson media upload is protected by creator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/tutorials/00000000-0000-4000-8000-000000000001/lessons/00000000-0000-4000-8000-000000000002/media`, {
    method: 'POST', headers: { 'content-type': 'application/pdf' }, body: '%PDF-1.7 test',
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('creator lesson media removal is protected by creator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/tutorials/00000000-0000-4000-8000-000000000001/lessons/00000000-0000-4000-8000-000000000002/media/00000000-0000-4000-8000-000000000003`, { method: 'DELETE' });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('creator pricing updates require creator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/tutorials/00000000-0000-4000-8000-000000000001/pricing`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ currencyCode: 'USD', priceMinor: 1200, isFree: false }),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('creator version listing and creation require creator authentication', async () => {
  const list = await fetch(`${baseUrl}/api/creators/tutorials/00000000-0000-4000-8000-000000000001/versions`);
  assert.equal(list.status, 401);
  const create = await fetch(`${baseUrl}/api/creators/tutorials/00000000-0000-4000-8000-000000000001/versions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ majorVersion: 2, minorVersion: 0, patchVersion: 0 }),
  });
  assert.equal(create.status, 401);
  assert.equal((await create.json()).success, false);
});

test('creator version editing and publication require creator authentication', async () => {
  const edit = await fetch(`${baseUrl}/api/creators/tutorials/00000000-0000-4000-8000-000000000001/versions/00000000-0000-4000-8000-000000000002`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ majorVersion: 2, minorVersion: 0, patchVersion: 0 }),
  });
  assert.equal(edit.status, 401);
  const publish = await fetch(`${baseUrl}/api/creators/tutorials/00000000-0000-4000-8000-000000000001/versions/00000000-0000-4000-8000-000000000002/publish`, { method: 'POST' });
  assert.equal(publish.status, 401);
  assert.equal((await publish.json()).success, false);
});

test('creator tutorial unpublishing requires creator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/tutorials/00000000-0000-4000-8000-000000000001/unpublish`, { method: 'POST' });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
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

test('company product detail editor API is protected by company product permissions', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001`);
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.equal(body.success, false);
});

test('company product metadata updates require an authenticated product manager', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Updated product', languageCode: 'en', categoryId: null }),
  });
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.equal(body.success, false);
});

test('company lesson updates require an authenticated product manager', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001/lessons/00000000-0000-4000-8000-000000000002`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Updated lesson', content: 'Lesson content' }),
  });
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.equal(body.success, false);
});

test('company lesson media listing requires an authenticated product manager', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001/lessons/00000000-0000-4000-8000-000000000002/media`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('company lesson media upload requires authentication before storage', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001/lessons/00000000-0000-4000-8000-000000000002/media`, {
    method: 'POST', headers: { 'content-type': 'application/pdf' }, body: '%PDF-1.7 test',
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('company lesson media deletion requires authentication', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001/lessons/00000000-0000-4000-8000-000000000002/media/00000000-0000-4000-8000-000000000003`, { method: 'DELETE' });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('company product version listing requires authentication', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001/versions`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('company product version creation requires authentication', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001/versions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ majorVersion: 2, minorVersion: 0, patchVersion: 0, isFree: true, currencyCode: 'USD', priceMinor: 0 }),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('company product version editing requires authentication', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001/versions/00000000-0000-4000-8000-000000000002`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ majorVersion: 2, minorVersion: 0, patchVersion: 0, isFree: true, currencyCode: 'USD', priceMinor: 0 }),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('company product version archiving requires authentication', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001/versions/00000000-0000-4000-8000-000000000002/archive`, { method: 'POST' });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('company product version publication requires authentication', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001/versions/00000000-0000-4000-8000-000000000002/publish`, { method: 'POST' });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('company product unpublishing requires authentication', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001/unpublish`, { method: 'POST' });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('company product archiving requires authentication', async () => {
  const response = await fetch(`${baseUrl}/api/admin/company-products/00000000-0000-4000-8000-000000000001/archive`, { method: 'POST' });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('company publishing rules identify every missing requirement', () => {
  const missing = companyProductRoutes.publicationRequirements({
    moderation_status: 'pending',
    title: 'A',
    short_description: '',
    description: 'Too short',
    cover_image_key: null,
  }, 0, 0);
  assert.deepEqual(missing, [
    'approved company product status',
    'complete product title and descriptions',
    'product cover image',
    'at least one active category',
    'at least one lesson in this version',
  ]);
});

test('company publishing rules pass only when every requirement is satisfied', () => {
  const missing = companyProductRoutes.publicationRequirements({
    moderation_status: 'approved',
    title: 'A complete learning product',
    short_description: 'A clear summary',
    description: 'A'.repeat(50),
    cover_image_key: 'how-to/products/example/cover',
  }, 1, 1);
  assert.deepEqual(missing, []);
});

test('company publishing rules reject whitespace-only descriptions and empty counts', () => {
  const missing = companyProductRoutes.publicationRequirements({
    moderation_status: 'approved',
    title: 'Valid title',
    short_description: '   ',
    description: ' '.repeat(50),
    cover_image_key: 'cover-key',
  }, 1, 0);
  assert.ok(missing.includes('complete product title and descriptions'));
  assert.ok(missing.includes('at least one lesson in this version'));
});

test('creator suspension and reinstatement require an authorized administrator', async () => {
  const response = await fetch(`${baseUrl}/api/admin/creators/00000000-0000-4000-8000-000000000001/suspension`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ decision: 'suspend', reason: 'Policy violation' }),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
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
  assert.ok(built.filters.includes('p.language_code = $3'));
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

test('product social preview HTML safely escapes metadata and provides canonical Open Graph tags', () => {
  const previous = {
    frontend: process.env.FRONTEND_URL,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  };
  process.env.FRONTEND_URL = 'https://howto.example';
  process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
  process.env.CLOUDINARY_API_KEY = 'test-key';
  process.env.CLOUDINARY_API_SECRET = 'test-secret';
  try {
    const html = productShareHtml({
      title: 'Learn <script>alert(1)</script>',
      slug: 'learn-basics',
      short_description: 'A   useful\n guide & practical tutorial.',
      cover_image_key: 'products/cover',
    });
    assert.match(html, /<title>Learn &lt;script&gt;alert\(1\)&lt;\/script&gt; \| HOW TO\?<\/title>/);
    assert.match(html, /property="og:title"/);
    assert.match(html, /property="og:description"/);
    assert.match(html, /content="A useful guide &amp; practical tutorial\."/);
    assert.match(html, /property="og:image"/);
    assert.match(html, /rel="canonical" href="https:\/\/howto\.example\/products\/learn-basics"/);
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  } finally {
    if (previous.frontend === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = previous.frontend;
    if (previous.cloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME; else process.env.CLOUDINARY_CLOUD_NAME = previous.cloudName;
    if (previous.apiKey === undefined) delete process.env.CLOUDINARY_API_KEY; else process.env.CLOUDINARY_API_KEY = previous.apiKey;
    if (previous.apiSecret === undefined) delete process.env.CLOUDINARY_API_SECRET; else process.env.CLOUDINARY_API_SECRET = previous.apiSecret;
  }
});


test('payment exception queue requires finance reconciliation permission', async () => {
  const response = await fetch(`${baseUrl}/api/admin/payments/exceptions`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('payment exception review requires finance reconciliation permission', async () => {
  const response = await fetch(`${baseUrl}/api/admin/payments/exceptions/00000000-0000-4000-8000-000000000001/review`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ note: 'Reviewed payment provider exception.' }),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});


test('customer access exchange rejects malformed one-time tokens', async () => {
  const response = await fetch(`${baseUrl}/api/customer-access/exchange`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: 'not-a-valid-access-token' }),
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).success, false);
});

test('customer learning library requires an access session cookie', async () => {
  const response = await fetch(`${baseUrl}/api/customer-access/library`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});


test('creator Paystack payout provider options require creator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/payout-destinations/options`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('creator payout destination records cannot be read without creator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/payout-destinations`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test('creator payout destination changes cannot be submitted without creator authentication', async () => {
  const response = await fetch(`${baseUrl}/api/creators/payout-destinations/mobile-money`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      accountHolderName: 'Example Creator',
      phoneNumber: '0712345678',
      providerCode: 'MPESA',
      confirmOwnership: true,
    }),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});
