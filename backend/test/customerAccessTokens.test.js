const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hashAccessToken,
  createOneTimeAccessToken,
  decryptAccessToken,
  createSessionToken,
} = require('../src/lib/customerAccessTokens');

const secret = 'a-test-access-token-secret-that-is-long-enough';

test('one-time access token is random, hashable and decryptable only with its secret', () => {
  const first = createOneTimeAccessToken(secret);
  const second = createOneTimeAccessToken(secret);
  assert.notEqual(first.token, second.token);
  assert.equal(first.tokenHash, hashAccessToken(first.token));
  assert.equal(decryptAccessToken(first.encryptedToken, secret), first.token);
  assert.throws(() => decryptAccessToken(first.encryptedToken, 'a-different-secret-that-is-long-enough'));
});

test('session tokens are cryptographically random and not the email access token', () => {
  const access = createOneTimeAccessToken(secret);
  const session = createSessionToken();
  assert.equal(session.length, 43);
  assert.notEqual(session, access.token);
  assert.equal(hashAccessToken(session).length, 64);
});

test('access token encryption requires a strong configured secret', () => {
  assert.throws(() => createOneTimeAccessToken('short'));
});
