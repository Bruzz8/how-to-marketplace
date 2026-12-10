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


test('ebook delivery produces a buyer-watermarked PDF from a private Filebase object', async () => {
  const credential = createBuyerToken();
  const sourcePdf = await PDFDocument.create();
  sourcePdf.addPage([595, 842]);
  const sourceBytes = Buffer.from(await sourcePdf.save());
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
      if (sql.includes('LOWER(detected_content_type)')) {
        assert.equal(params[0], '11111111-1111-4111-8111-111111111111');
        assert.equal(params[1], 'version-2');
        return { rowCount: 1, rows: [{ storage_key: 'private/ebook.pdf', original_filename: 'guide.pdf', detected_content_type: 'application/pdf', size_bytes: sourceBytes.length }] };
      }
      throw new Error(`Unexpected database query: ${sql}`);
    },
  };
  const storage = {
    async createPrivateReadUrl(key, seconds) {
      assert.equal(key, 'private/ebook.pdf');
      assert.equal(seconds, 120);
      return 'https://private.example/signed-ebook';
    },
  };
  const upstreamMock = mock.method(global, 'fetch', async url => {
    assert.equal(String(url), 'https://private.example/signed-ebook');
    return new Response(sourceBytes, { status: 200, headers: { 'Content-Type': 'application/pdf' } });
  });

  try {
    await withServer(database, storage, async base => {
      const response = await new Promise((resolve, reject) => {
        http.get(`${base}/api/access/ebooks/11111111-1111-4111-8111-111111111111`, {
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
      assert.equal(response.body.subarray(0, 5).toString('ascii'), '%PDF-');
      const deliveredPdf = await PDFDocument.load(response.body);
      assert.equal(deliveredPdf.getPageCount(), 1);
      assert.ok(response.body.length > sourceBytes.length);
    });
  } finally {
    upstreamMock.mock.restore();
  }
});
