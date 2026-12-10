'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createBuyerToken,
  hashBuyerToken,
  readBearerToken,
} = require('../src/lib/buyerAccess');

test('buyer access tokens are cryptographically random and stored as hashes', () => {
  const first = createBuyerToken();
  const second = createBuyerToken();
  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.token, second.token);
  assert.equal(first.tokenHash, hashBuyerToken(first.token));
  assert.notEqual(first.tokenHash, first.token);
  assert.match(first.tokenHash, /^[a-f0-9]{64}$/);
});

test('buyer access token parser accepts only a strict bearer credential', () => {
  const { token } = createBuyerToken();
  assert.equal(readBearerToken(`Bearer ${token}`), token);
  assert.equal(readBearerToken(token), null);
  assert.equal(readBearerToken(`bearer ${token}`), null);
  assert.equal(readBearerToken('Bearer invalid-token'), null);
  assert.equal(readBearerToken(undefined), null);
});

test('buyer token hashing rejects malformed credentials', () => {
  assert.throws(() => hashBuyerToken('not-a-token'), /valid buyer access token/i);
});


test('purchase access recovery scopes credentials to the order reference and purchase email', async () => {
  const { issuePurchaseTokens } = require('../src/lib/buyerAccess');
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
  const issued = await issuePurchaseTokens(database, 'HTO-0123456789ABCDEF0123456789ABCDEF', 'buyer@example.com');
  assert.equal(issued.length, 1);
  assert.match(calls[1].sql, /o\.total_minor = 0/);
  assert.match(calls[1].sql, /verified_payment\.status = 'successful'/);
  assert.match(calls[1].sql, /verified_payment\.verified_at IS NOT NULL/);
  assert.equal(calls[1].params[0], 'HTO-0123456789ABCDEF0123456789ABCDEF');
  assert.equal(calls[1].params[1], 'buyer@example.com');
  const insert = calls.find(call => call.sql.includes('INSERT INTO access_tokens'));
  assert.ok(insert);
  assert.equal(insert.params[0], 'purchase-1');
  assert.equal(insert.params[1], hashBuyerToken(issued[0].token));
  assert.ok(calls.some(call => call.sql === 'COMMIT'));
});

test('active purchase lookup includes the saved full product description', async () => {
  const { findActivePurchase } = require('../src/lib/buyerAccess');
  const { token } = createBuyerToken();
  let lookup;
  const database = {
    async query(sql, params = []) {
      if (sql.includes('SELECT pu.id AS purchase_id')) {
        lookup = { sql, params };
        return { rowCount: 1, rows: [{
          purchase_id: 'purchase-1',
          product_title: 'A practical guide',
          product_description: 'Everything included in this guide.',
        }] };
      }
      return { rowCount: 1, rows: [] };
    },
  };
  const purchase = await findActivePurchase(database, token);
  assert.equal(lookup.params[0], hashBuyerToken(token));
  assert.ok(lookup.sql.includes('p.description AS product_description'));
  assert.equal(purchase.product_description, 'Everything included in this guide.');
});
