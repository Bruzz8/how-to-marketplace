const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { createCustomerProductRequestRouter } = require('../src/routes/productRequests');

function makePool() {
  const state = { requests: [], supports: [], queries: [], productRequestsEnabled: true };
  return {
    state,
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('SELECT setting_value FROM platform_settings')) return { rowCount: 1, rows: [{ setting_value: state.productRequestsEnabled }] };
      if (sql.includes('SELECT customer_email FROM customer_access_sessions')) return { rowCount: 1, rows: [{ customer_email: 'buyer@example.com' }] };
      if (sql.includes('FROM product_requests r') && sql.includes('WHERE r.is_public = TRUE')) return { rowCount: 1, rows: [{ id: '123e4567-e89b-42d3-a456-426614174000', title: 'Advanced TypeScript', status: 'under_review', supporter_count: 3 }] };
      if (sql.includes('INSERT INTO product_request_support (request_id, customer_email, notify_when_available)')) { state.supports.push(values); return { rowCount: 1, rows: [{ id: 'support-1' }] }; }
      if (sql.includes('SELECT COUNT(*)::int AS supporter_count')) return { rowCount: 1, rows: [{ supporter_count: 4 }] };
      if (sql.includes('SELECT s.id FROM product_request_support')) return { rowCount: 0, rows: [] };
      throw new Error('Unexpected product request query: ' + sql);
    },
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (/^(BEGIN|COMMIT|ROLLBACK)/i.test(sql.trim())) return { rowCount: 0, rows: [] };
          if (sql.includes('INSERT INTO product_requests')) {
            const row = { id: '123e4567-e89b-42d3-a456-426614174001', request_reference: values[0], title: values[2], status: 'submitted', is_public: values[6], created_at: new Date().toISOString() };
            state.requests.push(row);
            return { rowCount: 1, rows: [row] };
          }
          if (sql.includes('INSERT INTO product_request_support')) { state.supports.push(values); return { rowCount: 1, rows: [] }; }
          throw new Error('Unexpected product request transaction query: ' + sql);
        },
        release() {},
      };
    },
  };
}

async function withServer(pool, run) {
  const app = express(); app.use(express.json());
  app.use('/api/customer-access/product-requests', createCustomerProductRequestRouter(pool));
  app.use('/api/product-requests', createCustomerProductRequestRouter(pool));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('product request submission requires verified customer access and keeps requester identity private', async () => {
  const pool = makePool();
  await withServer(pool, async base => {
    const denied = await fetch(base + '/api/customer-access/product-requests/', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Advanced TypeScript', description: 'A detailed course on advanced TypeScript patterns and practical architecture.', category: 'Software', isPublic: true }),
    });
    assert.equal(denied.status, 401);
    const response = await fetch(base + '/api/customer-access/product-requests/', {
      method: 'POST', headers: { cookie: 'howto_access=verified-session', 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Advanced TypeScript', description: 'A detailed course on advanced TypeScript patterns and practical architecture.', category: 'Software', language: 'en', isPublic: true }),
    });
    assert.equal(response.status, 201);
    assert.equal(pool.state.supports.length, 1);
    assert.equal(pool.state.supports[0][1], 'buyer@example.com');
  });
});

test('public request discovery exposes only approved public fields and supports verified customer interest', async () => {
  const pool = makePool();
  await withServer(pool, async base => {
    const publicResponse = await fetch(base + '/api/product-requests/public');
    const data = await publicResponse.json();
    assert.equal(publicResponse.status, 200);
    assert.equal(data.requests.length, 1);
    assert.equal(Object.hasOwn(data.requests[0], 'customer_email'), false);
    const denied = await fetch(base + '/api/customer-access/product-requests/123e4567-e89b-42d3-a456-426614174000/support', { method: 'POST' });
    assert.equal(denied.status, 401);
    const supported = await fetch(base + '/api/customer-access/product-requests/123e4567-e89b-42d3-a456-426614174000/support', {
      method: 'POST', headers: { cookie: 'howto_access=verified-session', 'content-type': 'application/json' }, body: '{}',
    });
    assert.equal(supported.status, 200);
    assert.equal((await supported.json()).supporterCount, 4);
  });
});

test('admin request moderation is restricted to product moderators and not exposed to creator routes', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/productRequests.js'), 'utf8');
  const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/037_product_requests.sql'), 'utf8');
  const customerPage = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/ProductRequestsPage.jsx'), 'utf8');
  const adminPage = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminProductRequestsPage.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  assert.match(source, /requirePermission\('products\.moderate'\)/);
  assert.match(source, /req\.query\.status !== undefined/);
  assert.match(source, /status === 'available'/);
  assert.match(source, /moderation_status = 'approved' AND publication_status = 'published'/);
  assert.match(source, /product_request\.moderated/);
  assert.match(source, /product_request\.available/);
  assert.match(migration, /CREATE TABLE product_request_support/);
  assert.match(migration, /LOWER\(customer_email\)/);
  assert.match(customerPage, /t\('productRequests\.intro'\)/);
  assert.match(translations, /Creators cannot view or manage this portal/);
  assert.match(adminPage, /t\('productModeration\.title'\)/);
  assert.match(adminPage, /t\('productModeration\.publishPublic'\)/);
  assert.match(translations, /'productModeration\.title':\s*"Customer product requests"/);
  assert.match(translations, /'productModeration\.title':\s*"Maombi ya bidhaa kutoka kwa wateja"/);
  assert.doesNotMatch(source, /router\.(get|post|patch|put|delete)\('.*creator/);
});

test('disabled product request setting blocks new verified customer submissions', async () => {
  const pool = makePool();
  pool.state.productRequestsEnabled = false;
  await withServer(pool, async base => {
    const response = await fetch(base + '/api/customer-access/product-requests/', {
      method: 'POST', headers: { cookie: 'howto_access=verified-session', 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Advanced TypeScript', description: 'A detailed course on advanced TypeScript patterns and practical architecture.', category: 'Software', language: 'en', isPublic: true }),
    });
    assert.equal(response.status, 403);
    assert.equal(pool.state.requests.length, 0);
  });
});
