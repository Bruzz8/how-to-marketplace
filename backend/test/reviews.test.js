const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const express = require('express');
const { createReviewRouter } = require('../src/routes/reviews');
const { hashAccessToken } = require('../src/lib/customerAccessTokens');

const PURCHASE = '123e4567-e89b-42d3-a456-426614174000';
const PRODUCT = '123e4567-e89b-42d3-a456-426614174001';

function makePool() {
  const state = { reviewInserted: false, review: null, queries: [] };
  const pool = {
    state,
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('SELECT id FROM products')) return { rowCount: 1, rows: [{ id: PRODUCT }] };
      if (sql.includes('SELECT customer_email FROM customer_access_sessions')) return { rowCount: 1, rows: [{ customer_email: 'buyer@example.com' }] };
      if (sql.includes('INSERT INTO content_reports')) return { rowCount: 1, rows: [{ id: 'content-report-1', status: 'pending' }] };
      if (sql.includes('INSERT INTO review_reports')) return { rowCount: 1, rows: [{ id: 'review-report-1', status: 'pending' }] };
      if (sql.includes('COUNT(*)::int AS review_count')) return { rowCount: 1, rows: [{ review_count: 1, average_rating: '5.00' }] };
      if (sql.includes('FROM product_reviews r')) return { rowCount: 1, rows: [{ id: '123e4567-e89b-42d3-a456-426614174003', rating: 5, title: 'Excellent', review_text: 'Clear and useful', creator_response: null }] };
      throw new Error('Unexpected pool query: ' + sql);
    },
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (/^(BEGIN|COMMIT|ROLLBACK)/i.test(sql.trim())) return { rowCount: 0, rows: [] };
          if (sql.includes('INSERT INTO content_reports')) return { rowCount: 1, rows: [{ id: 'content-report-1', status: 'pending' }] };
          if (sql.includes('INSERT INTO review_reports')) return { rowCount: 1, rows: [{ id: 'review-report-1', status: 'pending' }] };
          if (sql.includes('INSERT INTO notifications')) return { rowCount: 1, rows: [{ id: 'admin-notification-1' }] };
          if (sql.includes('FROM customer_access_sessions s')) {
            return { rowCount: 1, rows: [{ id: PURCHASE, product_id: PRODUCT, product_version_id: '123e4567-e89b-42d3-a456-426614174002' }] };
          }
          if (sql.includes('INSERT INTO product_reviews')) {
            if (state.reviewInserted) return { rowCount: 0, rows: [] };
            state.reviewInserted = true;
            state.review = { id: '123e4567-e89b-42d3-a456-426614174003', rating: Number(values[3]), title: values[4], review_text: values[5], status: 'published' };
            return { rowCount: 1, rows: [state.review] };
          }
          if (sql.includes('UPDATE customer_access_sessions SET last_used_at')) return { rowCount: 1, rows: [] };
          throw new Error('Unexpected transaction query: ' + sql);
        },
        release() {},
      };
    },
  };
  return pool;
}

async function withServer(pool, run) {
  const app = express();
  app.use(express.json());
  app.use('/api/customer-access/reviews', createReviewRouter(pool));
  app.use('/api/reviews', createReviewRouter(pool));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('public review endpoint exposes only published product reviews and rating aggregate', async () => {
  const pool = makePool();
  await withServer(pool, async base => {
    const response = await fetch(base + '/api/reviews/products/example-product');
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.summary.review_count, 1);
    assert.equal(data.summary.average_rating, '5.00');
    assert.equal(data.reviews[0].rating, 5);
    assert.match(pool.state.queries.find(x => x.sql.includes('FROM product_reviews r')).sql, /r\.status = 'published'/);
  });
});

test('review submission requires a verified purchase session cookie and a valid 1–5 rating', async () => {
  const pool = makePool();
  await withServer(pool, async base => {
    const denied = await fetch(base + '/api/customer-access/reviews/purchases/' + PURCHASE, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rating: 5, reviewText: 'Great' }),
    });
    assert.equal(denied.status, 401);
    const invalid = await fetch(base + '/api/customer-access/reviews/purchases/' + PURCHASE, {
      method: 'POST', headers: { cookie: 'howto_access=session-secret', 'content-type': 'application/json' }, body: JSON.stringify({ rating: 6, reviewText: 'Great' }),
    });
    assert.equal(invalid.status, 400);
    const response = await fetch(base + '/api/customer-access/reviews/purchases/' + PURCHASE, {
      method: 'POST', headers: { cookie: 'howto_access=session-secret', 'content-type': 'application/json' }, body: JSON.stringify({ rating: 5, title: 'Excellent', reviewText: 'Clear and useful.' }),
    });
    const data = await response.json();
    assert.equal(response.status, 201);
    assert.equal(data.review.rating, 5);
    const eligible = pool.state.queries.find(x => x.sql.includes('FROM customer_access_sessions s'));
    assert.match(eligible.sql, /o\.status = 'paid'/);
    assert.match(eligible.sql, /pu\.entitlement_status = 'active'/);
    assert.equal(eligible.values[0], hashAccessToken('session-secret'));
    assert.match(pool.state.queries.find(x => x.sql.includes('INSERT INTO product_reviews')).sql, /ON CONFLICT \(purchase_id\) DO NOTHING/);
  });
});

test('a second review for the same purchase is rejected by the unique purchase constraint', async () => {
  const pool = makePool();
  pool.state.reviewInserted = true;
  await withServer(pool, async base => {
    const response = await fetch(base + '/api/customer-access/reviews/purchases/' + PURCHASE, {
      method: 'POST', headers: { cookie: 'howto_access=session-secret', 'content-type': 'application/json' }, body: JSON.stringify({ rating: 4, reviewText: 'Updated thoughts' }),
    });
    assert.equal(response.status, 409);
  });
});

test('creator review endpoints scope reviews and responses to the authenticated creator owner', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/reviews.js'), 'utf8');
  assert.match(source, /router\.get\('\/creator\/products', authenticate, requireRole\('creator'\)/);
  assert.match(source, /WHERE cp\.user_id = \$1/);
  assert.match(source, /router\.post\('\/products\/:productId\/reviews\/:reviewId\/response', authenticate, requireRole\('creator'\)/);
  assert.match(source, /cp\.user_id = \$4/);
  assert.match(source, /r\.status = 'published'/);
});

test('customer reporting endpoints require a valid session and constrain report targets and reasons', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/reviews.js'), 'utf8');
  assert.match(source, /router\.post\('\/content-reports'/);
  assert.match(source, /const targetTypes = new Set\(\['product', 'product_version', 'lesson', 'media', 'creator'\]\)/);
  assert.match(source, /router\.post\('\/reviews\/:reviewId\/reports'/);
  assert.match(source, /const reasons = new Set\(\['fake_review', 'spam', 'abuse', 'conflict_of_interest', 'irrelevant', 'other'\]\)/);
});

test('admin moderation queue and decisions are permission-gated, reasoned, and audited atomically', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  assert.match(source, /router\.get\('\/reports', requirePermission\('products\.moderate'\)/);
  assert.match(source, /router\.patch\('\/reports\/:reportType\/:reportId', requirePermission\('products\.moderate'\)/);
  assert.match(source, /INSERT INTO moderation_actions/);
  assert.match(source, /moderation\.report_updated/);
  assert.match(source, /hide_content/);
  assert.match(source, /suspend_creator/);
  assert.match(source, /await client\.query\('BEGIN'\)/);
  assert.match(source, /await client\.query\('COMMIT'\)/);
});

test('customer can submit product and review reports only through their secure session', async () => {
  const pool = makePool();
  await withServer(pool, async base => {
    const denied = await fetch(base + '/api/customer-access/reviews/content-reports', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetType: 'product', targetId: PRODUCT, reason: 'misleading', description: 'The published details do not match the tutorial.' }),
    });
    assert.equal(denied.status, 401);
    const productReport = await fetch(base + '/api/customer-access/reviews/content-reports', {
      method: 'POST', headers: { cookie: 'howto_access=session-secret', 'content-type': 'application/json' },
      body: JSON.stringify({ targetType: 'product', targetId: PRODUCT, reason: 'misleading', description: 'The published details do not match the tutorial.' }),
    });
    assert.equal(productReport.status, 201);
    const reviewReport = await fetch(base + '/api/customer-access/reviews/reviews/123e4567-e89b-42d3-a456-426614174003/reports', {
      method: 'POST', headers: { cookie: 'howto_access=session-secret', 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'spam', details: 'This appears to be promotional spam.' }),
    });
    assert.equal(reviewReport.status, 201);
  });
});
