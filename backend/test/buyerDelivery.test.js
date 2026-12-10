'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { mock } = require('node:test');
const { PDFDocument } = require('pdf-lib');
const { once } = require('node:events');
const { createBuyerAccessRouter } = require('../src/routes/buyerAccess');
const { createBuyerToken } = require('../src/lib/buyerAccess');

async function withServer(database, storage, run) {
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    if (String(url).startsWith('https://cloudflare-dns.com/dns-query')) {
      return new Response(JSON.stringify({ Status: 0, Answer: [{ type: 15, data: '10 mx.example.com.' }] }), {
        status: 200, headers: { 'content-type': 'application/dns-json' },
      });
    }
    return originalFetch(url, options);
  };
  const app = express();
  app.use(express.json());
  app.use('/api/access', createBuyerAccessRouter(database, storage));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise(resolve => server.close(resolve));
    global.fetch = originalFetch;
  }
}

test('buyer content requires a valid purchase token and returns only that purchased version', async () => {
  const credential = createBuyerToken();
  const purchase = {
    purchase_id: 'purchase-1',
    customer_email: 'buyer@example.com',
    product_id: 'product-1',
    product_version_id: 'version-2',
    version_label: '2.0.0',
    product_title: 'Practical Guide',
  };
  const database = {
    async query(sql, params = []) {
      if (sql.includes('FROM access_tokens at')) {
        assert.equal(params[0], credential.tokenHash);
        return { rowCount: 1, rows: [purchase] };
      }
      if (sql.includes('UPDATE access_tokens')) return { rowCount: 1, rows: [] };
      if (sql.includes('FROM lessons')) {
        assert.equal(params[0], 'version-2');
        return { rowCount: 1, rows: [{ id: 'lesson-1', title: 'Lesson 1', content_document: { type: 'doc', content: [] } }] };
      }
      if (sql.includes('FROM studio_assets') && sql.includes('SELECT id, lesson_id')) {
        assert.equal(params[0], 'version-2');
        return { rowCount: 1, rows: [{ id: 'video-1', lesson_id: 'lesson-1', asset_kind: 'video', original_filename: 'lesson.mp4', detected_content_type: 'video/mp4', size_bytes: 1024, processing_status: 'ready' }] };
      }
      if (sql.includes('FROM product_reviews WHERE purchase_id')) return { rowCount: 0, rows: [] };
      if (sql.includes('SELECT storage_key')) {
        assert.equal(params[0], 'video-1');
        assert.equal(params[1], 'version-2');
        return { rowCount: 1, rows: [{ storage_key: 'private/video.mp4' }] };
      }
      throw new Error(`Unexpected database query: ${sql}`);
    },
  };
  const storage = {
    async createPrivateReadUrl(key, seconds) {
      assert.equal(key, 'private/video.mp4');
      assert.equal(seconds, 300);
      return 'https://private.example/signed-video';
    },
  };

  await withServer(database, storage, async base => {
    const denied = await fetch(`${base}/api/access/content`);
    assert.equal(denied.status, 401);
    const response = await fetch(`${base}/api/access/content`, {
      headers: { Authorization: `Bearer ${credential.token}` },
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.purchase.versionLabel, '2.0.0');
    assert.equal(payload.purchase.purchasedVersionOnly, true);
    assert.equal(payload.lessons[0].id, 'lesson-1');
    assert.equal(payload.videos[0].playbackUrl, 'https://private.example/signed-video');
    assert.equal(payload.videos[0].expiresInSeconds, 300);
  });
});


test('buyer can submit one verified review using only the purchase access token', async () => {
  const credential = createBuyerToken();
  const purchase = {
    purchase_id: 'purchase-review', customer_email: 'buyer@example.com',
    product_id: 'product-review', product_version_id: 'version-review',
    version_label: '1.0.0', product_title: 'Useful Guide',
    product_slug: 'useful-guide', order_reference: 'HTO-0123456789ABCDEF0123456789ABCDEF',
  };
  const calls = [];
  const database = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('FROM access_tokens at')) return { rowCount: 1, rows: [purchase] };
      if (sql.includes('UPDATE access_tokens')) return { rowCount: 1, rows: [] };
      if (sql.includes('INSERT INTO product_reviews')) {
        assert.deepEqual(params, ['purchase-review', 'product-review', 'version-review', 5, 'Excellent', 'Very useful guide.']);
        return { rowCount: 1, rows: [{ id: 'review-1', rating: 5, title: 'Excellent', reviewText: 'Very useful guide.' }] };
      }
      throw new Error(`Unexpected database query: ${sql}`);
    },
  };

  await withServer(database, {}, async base => {
    const denied = await fetch(`${base}/api/access/review`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 5, reviewText: 'Very useful guide.' }),
    });
    assert.equal(denied.status, 401);

    const response = await fetch(`${base}/api/access/review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${credential.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 5, title: 'Excellent', reviewText: 'Very useful guide.', email: 'attacker@example.com', orderReference: 'FAKE-ORDER' }),
    });
    assert.equal(response.status, 201);
    const payload = await response.json();
    assert.equal(payload.success, true);
    assert.equal(payload.review.id, 'review-1');
    assert.equal(calls.filter(call => call.sql.includes('INSERT INTO product_reviews')).length, 1);
  });
});

test('buyer can preview a purchased PDF inline but unsafe HTML files are not rendered', async () => {
  const credential = createBuyerToken();
  const pdf = Buffer.from('%PDF-1.4 preview');
  let contentType = 'application/pdf';
  const database = {
    async query(sql) {
      if (sql.includes('FROM access_tokens at')) return { rowCount: 1, rows: [{
        purchase_id: 'purchase-preview', customer_email: 'buyer@example.com', product_id: 'product-1',
        product_version_id: 'version-2', version_label: '2.0.0', product_title: 'Guide',
      }] };
      if (sql.includes('UPDATE access_tokens')) return { rowCount: 1, rows: [] };
      if (sql.includes('LIMIT 1')) return { rowCount: 1, rows: [{
        storage_key: 'private/guide', original_filename: 'guide.pdf', detected_content_type: contentType,
        size_bytes: pdf.length, asset_kind: 'document',
      }] };
      throw new Error(`Unexpected database query: ${sql}`);
    },
  };
  const storage = { async createPrivateReadUrl(key, seconds) {
    assert.equal(key, 'private/guide');
    assert.equal(seconds, 120);
    return 'https://private.example/preview';
  } };
  const upstreamMock = mock.method(global, 'fetch', async () => new Response(pdf, { status: 200 }));
  try {
    await withServer(database, storage, async base => {
      const request = () => new Promise((resolve, reject) => {
        http.get(`${base}/api/access/products/11111111-1111-4111-8111-111111111111/preview`, {
          headers: { Authorization: `Bearer ${credential.token}` },
        }, incoming => {
          const chunks = [];
          incoming.on('data', chunk => chunks.push(chunk));
          incoming.on('end', () => resolve({ status: incoming.statusCode, headers: incoming.headers, body: Buffer.concat(chunks) }));
        }).on('error', reject);
      });
      const response = await request();
      assert.equal(response.status, 200);
      assert.equal(response.headers['content-type'], 'application/pdf');
      assert.equal(response.headers['content-disposition'], 'inline');
      assert.deepEqual(response.body, pdf);

      contentType = 'text/html';
      const unsafe = await request();
      assert.equal(unsafe.status, 415);
    });
  } finally {
    upstreamMock.mock.restore();
  }
});

test('purchase recovery requires matching email and order reference and issues a bearer token', async () => {
  const calls = [];
  const database = {
    async connect() {
      return {
        async query(sql, params = []) {
          calls.push({ sql, params });
          if (sql.includes('SELECT pu.id AS purchase_id')) return { rows: [{ purchase_id: 'purchase-1' }] };
          return { rows: [], rowCount: 1 };
        },
        release() {},
      };
    },
  };

  await withServer(database, {}, async base => {
    const invalid = await fetch(`${base}/api/access/recover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'buyer@example.com', orderReference: 'not-a-reference' }),
    });
    assert.equal(invalid.status, 400);

    const response = await fetch(`${base}/api/access/recover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'buyer@example.com', orderReference: 'HTO-0123456789ABCDEF0123456789ABCDEF' }),
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.success, true);
    assert.match(payload.buyerAccess[0].token, /^[A-Za-z0-9_-]{43}$/);
    const select = calls.find(call => call.sql.includes('SELECT pu.id AS purchase_id'));
    assert.equal(select.params[0], 'HTO-0123456789ABCDEF0123456789ABCDEF');
    assert.equal(select.params[1], 'buyer@example.com');
  });
});


test('buyer can download the original purchased product file without buyer-specific watermarking', async () => {
  const credential = createBuyerToken();
  const sourceFile = Buffer.from('%PDF-1.4 original company-prepared product');
  const purchase = {
    purchase_id: 'purchase-2',
    customer_email: 'buyer@example.com',
    product_id: 'product-1',
    product_version_id: 'version-2',
    version_label: '2.0.0',
    product_title: 'Practical Guide',
  };
  const database = {
    async query(sql, params = []) {
      if (sql.includes('FROM access_tokens at')) return { rowCount: 1, rows: [purchase] };
      if (sql.includes('UPDATE access_tokens')) return { rowCount: 1, rows: [] };
      if (sql.includes('FROM studio_assets') && sql.includes('LIMIT 1')) {
        assert.equal(params[0], '11111111-1111-4111-8111-111111111111');
        assert.equal(params[1], 'version-2');
        return { rowCount: 1, rows: [{ storage_key: 'private/product.pdf', original_filename: 'guide.pdf', detected_content_type: 'application/pdf', size_bytes: sourceFile.length, asset_kind: 'document' }] };
      }
      throw new Error(`Unexpected database query: ${sql}`);
    },
  };
  const storage = {
    async createPrivateReadUrl(key, seconds) {
      assert.equal(key, 'private/product.pdf');
      assert.equal(seconds, 120);
      return 'https://private.example/signed-product';
    },
  };
  const upstreamMock = mock.method(global, 'fetch', async url => {
    assert.equal(String(url), 'https://private.example/signed-product');
    return new Response(sourceFile, { status: 200, headers: { 'Content-Type': 'application/pdf' } });
  });

  try {
    await withServer(database, storage, async base => {
      const response = await new Promise((resolve, reject) => {
        http.get(`${base}/api/access/products/11111111-1111-4111-8111-111111111111/download`, {
          headers: { Authorization: `Bearer ${credential.token}` },
        }, incoming => {
          const chunks = [];
          incoming.on('data', chunk => chunks.push(chunk));
          incoming.on('end', () => resolve({ status: incoming.statusCode, headers: incoming.headers, body: Buffer.concat(chunks) }));
        }).on('error', reject);
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers['content-type'], 'application/pdf');
      assert.match(response.headers['content-disposition'], /attachment/);
      assert.deepEqual(response.body, sourceFile);
    });
  } finally {
    upstreamMock.mock.restore();
  }
});
