const { before, test } = require('node:test');
const assert = require('node:assert/strict');

let formatMinorAmount;

before(async () => {
  ({ formatMinorAmount } = await import('../../frontend/src/lib/money.js'));
});

test('formats two-decimal currencies from minor units', () => {
  assert.equal(formatMinorAmount('12345', 'USD', 'en-US'), '$123.45');
});

test('formats zero-decimal currencies without dividing by one hundred', () => {
  assert.equal(formatMinorAmount('12345', 'JPY', 'ja-JP'), '￥12,345');
});

test('formats three-decimal currencies using their ISO currency precision', () => {
  assert.equal(formatMinorAmount('12345', 'KWD', 'en-US'), 'KWD 12.345');
});

test('rejects invalid currency codes and malformed minor-unit values safely', () => {
  assert.equal(formatMinorAmount('100', 'US', 'en-US'), '—');
  assert.equal(formatMinorAmount('not-a-number', 'USD', 'en-US'), '—');
});
