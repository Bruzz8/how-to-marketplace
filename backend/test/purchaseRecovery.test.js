'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { codeDigest } = require('../src/routes/purchaseRecovery');

test('purchase recovery codes are HMAC digests and never stored as plaintext', () => {
  const previous = process.env.PURCHASE_RECOVERY_SECRET;
  process.env.PURCHASE_RECOVERY_SECRET = 'test-only-recovery-secret-with-more-than-32-bytes';
  try {
    const first = codeDigest('012345');
    assert.match(first, /^[a-f0-9]{64}$/);
    assert.equal(first, codeDigest('012345'));
    assert.notEqual(first, '012345');
    assert.notEqual(first, codeDigest('543210'));
  } finally {
    if (previous === undefined) delete process.env.PURCHASE_RECOVERY_SECRET;
    else process.env.PURCHASE_RECOVERY_SECRET = previous;
  }
});

test('purchase recovery refuses to digest codes without a dedicated secret', () => {
  const previous = process.env.PURCHASE_RECOVERY_SECRET;
  delete process.env.PURCHASE_RECOVERY_SECRET;
  try {
    assert.throws(() => codeDigest('012345'), /signing secret is not configured/);
  } finally {
    if (previous !== undefined) process.env.PURCHASE_RECOVERY_SECRET = previous;
  }
});
