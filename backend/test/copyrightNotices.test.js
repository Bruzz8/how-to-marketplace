const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { createReviewRouter } = require('../src/routes/reviews');

const TARGET = '123e4567-e89b-42d3-a456-426614174001';

function makePool() {
  const state = { inserted: null, queries: [] };
  const pool = {
    state,
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('SELECT customer_email FROM customer_access_sessions')) return { rowCount: 1, rows: [{ customer_email: 'buyer@example.com' }] };
      if (sql.includes('SELECT id FROM products')) return { rowCount: 1, rows: [{ id: TARGET }] };
      if (sql.includes('INSERT INTO copyright_notices')) {
        state.inserted = values;
        return { rowCount: 1, rows: [{ id: '123e4567-e89b-42d3-a456-426614174099', status: 'pending' }] };
      }
      throw new Error('Unexpected copyright notice query: ' + sql);
    },
    async connect() {
      return {
        async query(sql, values = []) {
          if (/^(BEGIN|COMMIT|ROLLBACK)/i.test(sql.trim())) return { rowCount: 0, rows: [] };
          if (sql.includes('INSERT INTO notifications')) return { rowCount: 1, rows: [{ id: 'admin-notification-1' }] };
          return pool.query(sql, values);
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
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('copyright notice migration captures claimant, work, target and affirmative declarations', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/034_copyright_notices.sql'), 'utf8');
  assert.match(migration, /CREATE TABLE copyright_notices/);
  assert.match(migration, /claimant_email VARCHAR\(320\) NOT NULL/);
  assert.match(migration, /copyrighted_work_description TEXT NOT NULL/);
  assert.match(migration, /infringing_location_url TEXT NOT NULL/);
  assert.match(migration, /good_faith_confirmed = TRUE/);
  assert.match(migration, /authority_confirmed = TRUE/);
  assert.match(migration, /'takedown_issued'/);
});

test('copyright notice requires secure customer session, accurate claimant details and explicit declarations', async () => {
  const pool = makePool();
  await withServer(pool, async base => {
    const body = {
      claimantName: 'Alex Example',
      claimantEmail: 'rights@example.com',
      rightsOwnerName: 'Example Rights Ltd',
      targetType: 'product',
      targetId: TARGET,
      workDescription: 'Original instructional book and its distinctive written content.',
      infringingUrl: 'https://example.com/products/copy',
      goodFaithConfirmed: true,
      authorityConfirmed: true,
    };
    const denied = await fetch(base + '/api/customer-access/reviews/copyright-notices', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(denied.status, 401);
    const invalid = await fetch(base + '/api/customer-access/reviews/copyright-notices', {
      method: 'POST', headers: { cookie: 'howto_access=valid-session', 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, authorityConfirmed: false }),
    });
    assert.equal(invalid.status, 400);
    const response = await fetch(base + '/api/customer-access/reviews/copyright-notices', {
      method: 'POST', headers: { cookie: 'howto_access=valid-session', 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, 201);
    assert.equal(result.notice.status, 'pending');
    assert.match(result.message, /not automatically removed/i);
    assert.equal(pool.state.inserted[0], 'buyer@example.com');
    assert.equal(pool.state.inserted[2], 'rights@example.com');
    assert.equal(pool.state.inserted[7], 'https://example.com/products/copy');
  });
});

test('copyright takedown decisions are permission-gated, audited and only issue takedown after review', () => {
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  assert.match(admin, /router\.get\('\/copyright-notices', requirePermission\('products\.moderate'\)/);
  assert.match(admin, /router\.patch\('\/copyright-notices\/:noticeId', requirePermission\('products\.moderate'\)/);
  assert.match(admin, /decision === 'takedown_issued'/);
  assert.match(admin, /copyright\.notice_decided/);
  assert.match(admin, /INSERT INTO moderation_actions/);
});
