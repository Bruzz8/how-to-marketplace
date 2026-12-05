const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PURCHASE_POLICY } = require('../src/lib/purchasePolicy');

test('marketplace purchase policy is final sale and does not offer refunds', () => {
  assert.equal(PURCHASE_POLICY.refundsAllowed, false);
  assert.equal(PURCHASE_POLICY.code, 'FINAL_SALE');
  assert.match(PURCHASE_POLICY.notice, /no refunds/i);
});
