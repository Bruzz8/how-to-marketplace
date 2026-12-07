const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const express = require('express');
const { createCustomerAccessRouter } = require('../src/routes/customerAccess');
const { hashAccessToken } = require('../src/lib/customerAccessTokens');

const PURCHASE_ID = '123e4567-e89b-42d3-a456-426614174000';

function createDatabase() {
  const state = { consumed: false, sessionHash: null, sessionActive: true, customerEmail: null, failLastUsedUpdate: false, queries: [] };
  return {
    state,
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) return { rowCount: 0, rows: [] };
          if (sql.includes('FROM access_tokens at')) {
            if (state.consumed || values[0] !== hashAccessToken('a'.repeat(43))) return { rowCount: 0, rows: [] };
            return { rowCount: 1, rows: [{ access_token_id: 'access-token-1', purchase_id: PURCHASE_ID, customer_email: 'buyer@example.com' }] };
          }
          if (sql.includes('UPDATE access_tokens SET consumed_at')) {
            state.consumed = true;
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('INSERT INTO customer_access_sessions')) {
            state.customerEmail = values[1];
            state.sessionHash = values[2];
            return { rowCount: 1, rows: [] };
          }
          throw new Error('Unexpected access transaction query: ' + sql);
        },
        release() {},
      };
    },
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('JOIN lesson_media lm')) {
        return state.sessionActive && values[0] === state.sessionHash && values[1] === PURCHASE_ID
          ? { rowCount: 1, rows: [{
              storage_key: `how-to/products/123e4567-e89b-42d3-a456-426614174000/lessons/123e4567-e89b-42d3-a456-426614174001/document/asset-0123456789abcdef01234567`,
              media_type: 'document', content_type: 'application/pdf', original_filename: '../lesson\nrésumé.pdf',
            }] }
          : { rowCount: 0, rows: [] };
      }
      if (sql.includes('FROM customer_access_sessions s') && sql.includes('AND pu.id = $2')) {
        return values[0] === state.sessionHash && values[1] === PURCHASE_ID
          ? { rowCount: 1, rows: [{ purchase_id: PURCHASE_ID, product_version_id: 'version-1', product_title_snapshot: 'A useful tutorial', version_label_snapshot: '1.0.0' }] }
          : { rowCount: 0, rows: [] };
      }
      if (sql.includes('FROM customer_access_sessions s')) {
        return values[0] === state.sessionHash
          ? { rowCount: 2, rows: [
              { purchase_id: PURCHASE_ID, product_title_snapshot: 'A useful tutorial', version_label_snapshot: '1.0.0', entitlement_status: 'active', order_reference: 'HTO-ORDER-001', purchased_at: '2026-12-01T10:00:00.000Z', line_total_minor: '1500', currency_code: 'USD' },
              { purchase_id: '123e4567-e89b-42d3-a456-426614174003', product_title_snapshot: 'A second tutorial', version_label_snapshot: '2.0.0', entitlement_status: 'revoked', order_reference: 'HTO-ORDER-002', purchased_at: '2026-12-02T10:00:00.000Z', line_total_minor: '2500', currency_code: 'USD' },
            ] }
          : { rowCount: 0, rows: [] };
      }
      if (sql.includes('FROM lesson_media lm')) return { rowCount: 0, rows: [] };
      if (sql.includes('FROM lessons WHERE product_version_id')) {
        return { rowCount: 1, rows: [{ id: 'lesson-1', title: 'Getting started', content: 'Welcome to the lesson.', display_order: 1 }] };
      }
      if (sql.includes('UPDATE customer_access_sessions SET last_used_at')) {
        if (state.failLastUsedUpdate) throw new Error('Database unavailable while updating session activity');
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('UPDATE customer_access_sessions SET revoked_at')) return { rowCount: 1, rows: [] };
      throw new Error('Unexpected access query: ' + sql);
    },
  };
}

async function withServer(database, run) {
  const app = express();
  app.use(express.json());
  app.use('/api/customer-access', createCustomerAccessRouter(database));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('customer access email token exchanges once for an HttpOnly session cookie', async () => {
  const database = createDatabase();
  await withServer(database, async baseUrl => {
    const response = await fetch(`${baseUrl}/api/customer-access/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'a'.repeat(43) }),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('set-cookie'), /HttpOnly/i);
    assert.match(response.headers.get('set-cookie'), /SameSite=Lax/i);
    assert.equal(database.state.consumed, true);

    const replay = await fetch(`${baseUrl}/api/customer-access/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'a'.repeat(43) }),
    });
    assert.equal(replay.status, 400);
  });
});

test('customer library requires and honours the hashed session cookie', async () => {
  const database = createDatabase();
  await withServer(database, async baseUrl => {
    const exchange = await fetch(`${baseUrl}/api/customer-access/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'a'.repeat(43) }),
    });
    const cookie = exchange.headers.get('set-cookie').split(';')[0];
    const response = await fetch(`${baseUrl}/api/customer-access/library`, { headers: { cookie } });
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(payload.purchases[0].product_title_snapshot, 'A useful tutorial');
    assert.equal(payload.purchases.length, 2, 'purchase history should include active and inactive entitlements for that verified email');
    assert.equal(payload.purchases[1].entitlement_status, 'revoked');
    assert.equal(payload.purchases[0].order_reference, 'HTO-ORDER-001');
    const libraryQuery = database.state.queries.find(query => query.sql.includes('FROM customer_access_sessions s') && !query.sql.includes('AND pu.id = $2'));
    assert.match(libraryQuery.sql, /LOWER\(pu\.customer_email\) = LOWER\(s\.customer_email\)/);
    assert.match(libraryQuery.sql, /o\.order_reference/);
    assert.match(libraryQuery.sql, /oi\.line_total_minor/);
    assert.doesNotMatch(libraryQuery.sql, /pu\.entitlement_status = 'active'/);
    assert.equal(database.state.sessionHash, hashAccessToken(decodeURIComponent(cookie.split('=')[1])));
    assert.equal(database.state.customerEmail, 'buyer@example.com');
  });
});


test('protected lesson content is scoped to the exact active purchase version', async () => {
  const database = createDatabase();
  await withServer(database, async baseUrl => {
    const exchange = await fetch(`${baseUrl}/api/customer-access/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'a'.repeat(43) }),
    });
    const cookie = exchange.headers.get('set-cookie').split(';')[0];
    const response = await fetch(`${baseUrl}/api/customer-access/library/${PURCHASE_ID}/lessons`, { headers: { cookie } });
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(payload.product.version, '1.0.0');
    assert.equal(payload.lessons[0].content, 'Welcome to the lesson.');
    assert.equal(response.headers.get('cache-control'), 'no-store, private');

    const otherPurchase = await fetch(`${baseUrl}/api/customer-access/library/123e4567-e89b-42d3-a456-426614174001/lessons`, { headers: { cookie } });
    assert.equal(otherPurchase.status, 404);
  });
});


test('private lesson media is streamed only through an active purchase session', async () => {
  const database = createDatabase();
  const originalFetch = global.fetch;
  const previous = {
    cloud: process.env.CLOUDINARY_CLOUD_NAME,
    key: process.env.CLOUDINARY_API_KEY,
    secret: process.env.CLOUDINARY_API_SECRET,
    frontend: process.env.FRONTEND_URL,
  };
  process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
  process.env.CLOUDINARY_API_KEY = 'test-key';
  process.env.CLOUDINARY_API_SECRET = 'test-cloudinary-secret';
  process.env.FRONTEND_URL = 'https://storefront.example';
  let requestedUrl = '';
  let forwardedRange = null;
  let redirectMode = null;
  global.fetch = async (url, options) => {
    if (!String(url).includes('res.cloudinary.com')) return originalFetch(url, options);
    requestedUrl = String(url);
    forwardedRange = options.headers?.Range || null;
    redirectMode = options.redirect;
    if (forwardedRange === 'bytes=999-') {
      return new Response(null, { status: 416, headers: { 'content-range': 'bytes */19', 'accept-ranges': 'bytes' } });
    }
    if (forwardedRange === 'bytes=0-3') {
      return new Response(Buffer.from('priv'), { status: 206, headers: { 'content-type': 'application/pdf', 'content-length': '4', 'content-range': 'bytes 0-3/19', 'accept-ranges': 'bytes' } });
    }
    return new Response(Buffer.from('private-pdf-content'), {
      status: forwardedRange ? 206 : 200,
      headers: {
        'content-type': 'application/pdf', 'content-length': '19', 'accept-ranges': 'bytes',
        ...(forwardedRange ? { 'content-range': 'bytes 0-18/19' } : {}),
      },
    });
  };
  try {
    await withServer(database, async baseUrl => {
      const mediaUrl = `${baseUrl}/api/customer-access/library/${PURCHASE_ID}/media/123e4567-e89b-42d3-a456-426614174002`;
      const denied = await fetch(mediaUrl);
      assert.equal(denied.status, 401);
      const malformedCookie = await fetch(mediaUrl, { headers: { cookie: 'howto_access=%' } });
      assert.equal(malformedCookie.status, 401, 'malformed cookies must fail as unauthenticated requests');

      const exchange = await fetch(`${baseUrl}/api/customer-access/exchange`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'a'.repeat(43) }),
      });
      const cookie = exchange.headers.get('set-cookie').split(';')[0];
      const allowedOrigin = await fetch(mediaUrl, { headers: { cookie, origin: 'https://storefront.example' } });
      assert.equal(allowedOrigin.status, 200, 'the configured storefront origin must be allowed');
      await allowedOrigin.arrayBuffer();
      const allowedReferer = await fetch(mediaUrl, { headers: { cookie, referer: 'https://storefront.example/reader' } });
      assert.equal(allowedReferer.status, 200, 'official storefront PDF links must remain usable across origins');
      await allowedReferer.arrayBuffer();
      const hostileReferer = await fetch(mediaUrl, { headers: { cookie, referer: 'https://attacker.example/steal' } });
      assert.equal(hostileReferer.status, 403);
      await hostileReferer.arrayBuffer();
      const crossOrigin = await fetch(mediaUrl, { headers: { cookie, origin: 'https://attacker.example' } });
      assert.equal(crossOrigin.status, 403, 'cross-origin sites must not be able to embed cookie-authenticated media');
      const crossSite = await fetch(mediaUrl, { headers: { cookie, 'sec-fetch-site': 'cross-site' } });
      assert.equal(crossSite.status, 403, 'cross-site requests without an allowed Origin must be rejected');
      const response = await fetch(mediaUrl, { headers: { cookie, origin: 'https://storefront.example', range: 'bytes=0-3,5-8' } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'application/pdf');
      assert.match(response.headers.get('content-disposition'), /^inline/);
      assert.match(response.headers.get('content-disposition'), /filename\*=UTF-8''/);
      assert.match(response.headers.get('content-disposition'), /%C3%A9/);
      assert.doesNotMatch(response.headers.get('content-disposition'), /[\r\n]/);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.match(response.headers.get('cache-control'), /no-store/);
      assert.equal(await response.text(), 'private-pdf-content');
      assert.equal(forwardedRange, null, 'multi-range requests must not be forwarded as a single media response');
      assert.equal(redirectMode, 'error', 'protected media fetches must not follow untrusted redirects');
      const partial = await fetch(mediaUrl, { headers: { cookie, origin: 'https://storefront.example', range: 'bytes=0-3' } });
      assert.equal(partial.status, 206);
      assert.equal(partial.headers.get('content-range'), 'bytes 0-3/19');
      assert.equal(forwardedRange, 'bytes=0-3');
      assert.equal(await partial.text(), 'priv');
      const unsatisfiable = await fetch(mediaUrl, { headers: { cookie, origin: 'https://storefront.example', range: 'bytes=999-' } });
      assert.equal(unsatisfiable.status, 416);
      assert.equal(unsatisfiable.headers.get('content-range'), 'bytes */19');
      await unsatisfiable.arrayBuffer();
      database.state.failLastUsedUpdate = true;
      const auditFailure = await fetch(mediaUrl, { headers: { cookie, origin: 'https://storefront.example' } });
      assert.equal(auditFailure.status, 502);
      assert.match(auditFailure.headers.get('content-type') || '', /application\/json/, 'session audit failures must not leave a PDF content type on an error response');
      await auditFailure.arrayBuffer();
      database.state.failLastUsedUpdate = false;
      const mediaQuery = database.state.queries.find(query => query.sql.includes('JOIN lesson_media lm'));
      assert.match(mediaQuery.sql, /JOIN purchases pu ON LOWER\(pu\.customer_email\) = LOWER\(s\.customer_email\)/, 'media must be authorized across purchases belonging to the verified email session');
      assert.match(requestedUrl, /\/raw\/authenticated\/s--[A-Za-z0-9_-]{8}--\//);
      assert.doesNotMatch(response.url, /res\.cloudinary\.com/);
      const otherPurchase = await fetch(`${baseUrl}/api/customer-access/library/123e4567-e89b-42d3-a456-426614174003/media/123e4567-e89b-42d3-a456-426614174002`, { headers: { cookie, origin: 'https://storefront.example' } });
      assert.equal(otherPurchase.status, 404, 'a session cannot fetch a media ID through another purchase reference');
      await otherPurchase.arrayBuffer();
      database.state.sessionActive = false;
      const revokedSession = await fetch(mediaUrl, { headers: { cookie, origin: 'https://storefront.example' } });
      assert.equal(revokedSession.status, 404, 'revoked or expired sessions must not retrieve protected media');
      await revokedSession.arrayBuffer();
    });
  } finally {
    global.fetch = originalFetch;
    if (previous.cloud === undefined) delete process.env.CLOUDINARY_CLOUD_NAME; else process.env.CLOUDINARY_CLOUD_NAME = previous.cloud;
    if (previous.key === undefined) delete process.env.CLOUDINARY_API_KEY; else process.env.CLOUDINARY_API_KEY = previous.key;
    if (previous.secret === undefined) delete process.env.CLOUDINARY_API_SECRET; else process.env.CLOUDINARY_API_SECRET = previous.secret;
    if (previous.frontend === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = previous.frontend;
  }
});
