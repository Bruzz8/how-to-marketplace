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
