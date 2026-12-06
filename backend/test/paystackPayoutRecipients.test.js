const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeKenyanMobileNumber,
  listKenyanMobileMoneyProviders,
  createKenyanMobileMoneyRecipient,
} = require('../src/lib/paystack');

function response(payload, ok = true) {
  return { ok, status: ok ? 200 : 400, async json() { return payload; } };
}

test('normalizes Kenyan mobile numbers to the local format', () => {
  assert.equal(normalizeKenyanMobileNumber('0712 345 678'), '0712345678');
  assert.equal(normalizeKenyanMobileNumber('+254712345678'), '0712345678');
  assert.equal(normalizeKenyanMobileNumber('0112-345-678'), '0112345678');
});

test('rejects malformed or non-Kenyan mobile numbers', () => {
  for (const value of ['', '12345678', '+255712345678', '071234567', '0812345678']) {
    assert.throws(() => normalizeKenyanMobileNumber(value), TypeError);
  }
});

test('lists only active Paystack Kenya mobile-money providers', async () => {
  const fetchImpl = async url => {
    assert.match(url, /bank\\?currency=KES&type=mobile_money$/);
    return response({ status: true, data: [
      { code: 'MPESA', name: 'M-PESA', active: true },
      { code: 'ATL_KE', name: 'Airtel Kenya', active: false },
      { code: '97', name: 'Telkom Kenya', active: true },
      { code: null, name: 'Invalid', active: true },
    ] });
  };
  const providers = await listKenyanMobileMoneyProviders({ secretKey: 'sk_test_example', fetchImpl });
  assert.deepEqual(providers, [{ code: 'MPESA', name: 'M-PESA' }, { code: '97', name: 'Telkom Kenya' }]);
});

test('creates a Paystack recipient only for a currently listed provider and KES mobile number', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/bank?currency=KES&type=mobile_money')) {
      return response({ status: true, data: [{ code: 'MPESA', name: 'M-PESA', active: true }] });
    }
    if (url.endsWith('/transferrecipient')) {
      return response({ status: true, data: {
        recipient_code: 'RCP_1234567890',
        active: true,
        currency: 'KES',
      } });
    }
    throw new Error('Unexpected Paystack URL: ' + url);
  };
  const recipient = await createKenyanMobileMoneyRecipient({
    name: 'Example Creator',
    phoneNumber: '+254712345678',
    bankCode: 'MPESA',
  }, { secretKey: 'sk_test_example', fetchImpl });

  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.method, 'POST');
  const body = JSON.parse(calls[1].options.body);
  assert.deepEqual(body, {
    type: 'mobile_money',
    name: 'Example Creator',
    account_number: '0712345678',
    bank_code: 'MPESA',
    currency: 'KES',
  });
  assert.equal(recipient.recipientCode, 'RCP_1234567890');
  assert.equal(recipient.active, true);
  assert.equal(recipient.maskedAccount, '071••••5678');
  assert.equal(recipient.accountLast4, '5678');
});

test('rejects provider codes not returned by Paystack', async () => {
  const fetchImpl = async () => response({ status: true, data: [{ code: 'MPESA', name: 'M-PESA', active: true }] });
  await assert.rejects(
    createKenyanMobileMoneyRecipient({
      name: 'Example Creator',
      phoneNumber: '0712345678',
      bankCode: 'UNKNOWN',
    }, { secretKey: 'sk_test_example', fetchImpl }),
    /not currently supported/i
  );
});
