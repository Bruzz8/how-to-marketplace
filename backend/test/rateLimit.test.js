const test = require('node:test');
const assert = require('node:assert/strict');
const { createRateLimiter } = require('../src/middleware/rateLimit');

function response() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('rate limiter allows requests within the configured window', async () => {
  const pool = { query: async () => ({ rows: [{ request_count: 2, retry_after_seconds: 42 }] }) };
  const limiter = createRateLimiter({
    pool, scope: 'auth', windowMs: 60000, maxRequests: 5, hashSecret: 'test-secret-that-is-long-enough',
    keyGenerator: () => '203.0.113.8',
  });
  const res = response();
  let continued = false;
  await limiter({ socket: {} }, res, () => { continued = true; });
  assert.equal(continued, true);
  assert.equal(res.headers['RateLimit-Limit'], '5');
  assert.equal(res.headers['RateLimit-Remaining'], '3');
  assert.equal(res.statusCode, 200);
});

test('rate limiter rejects requests over the limit with Retry-After', async () => {
  const pool = { query: async () => ({ rows: [{ request_count: 6, retry_after_seconds: 17 }] }) };
  const limiter = createRateLimiter({ pool, scope: 'checkout', windowMs: 60000, maxRequests: 5, hashSecret: 'test-secret-that-is-long-enough' });
  const res = response();
  let continued = false;
  await limiter({ socket: {} }, res, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers['Retry-After'], '17');
  assert.equal(res.body.success, false);
});

test('rate limiter fails closed when PostgreSQL is unavailable', async () => {
  const limiter = createRateLimiter({
    pool: { query: async () => { throw new Error('database offline'); } },
    scope: 'auth', windowMs: 60000, maxRequests: 5,
    hashSecret: 'test-secret-that-is-long-enough',
  });
  const res = response();
  let continued = false;
  const originalError = console.error;
  console.error = () => {};
  try {
    await limiter({ socket: {} }, res, () => { continued = true; });
  } finally {
    console.error = originalError;
  }
  assert.equal(continued, false);
  assert.equal(res.statusCode, 503);
});
