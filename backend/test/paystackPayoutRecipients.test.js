const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeKenyanMobileNumber,
  listKenyanMobileMoneyProviders,
  createKenyanMobileMoneyRecipient,
  initiatePaystackTransfer,
  verifyPaystackTransfer,
} = require('../src/lib/paystack');

async function withPayoutEnvironment(values, callback) {
  const keys = ['PAYSTACK_PAYOUT_TRANSFERS_ENABLED', 'PAYSTACK_PAYOUT_LIVE_ENABLED'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(values, key)) process.env[key] = values[key];
    else delete process.env[key];
  }
  try { return await callback(); }
  finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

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
    assert.match(url, /bank\?currency=KES&type=mobile_money$/);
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


test('Paystack creator transfer is disabled unless explicitly enabled in the server environment', async () => {
  await withPayoutEnvironment({}, async () => {
    await assert.rejects(
      initiatePaystackTransfer({
        amountMinor: 1200,
        currencyCode: 'KES',
        recipientCode: 'RCP_1234567890',
        reference: 'payout_1234567890',
      }, { secretKey: 'sk_test_example', fetchImpl: async () => { throw new Error('must not call provider'); } }),
      /transfers are disabled/i
    );
  });
});

test('Paystack creator transfer requires separate approval before a live key can be used', async () => {
  await withPayoutEnvironment({ PAYSTACK_PAYOUT_TRANSFERS_ENABLED: 'true' }, async () => {
    await assert.rejects(
      initiatePaystackTransfer({
        amountMinor: 1200,
        currencyCode: 'KES',
        recipientCode: 'RCP_1234567890',
        reference: 'payout_1234567890',
      }, { secretKey: 'sk_live_example', fetchImpl: async () => { throw new Error('must not call provider'); } }),
      /separate PAYSTACK_PAYOUT_LIVE_ENABLED approval/i
    );
  });
});

test('Paystack transfer adapter sends only validated KES transfers and returns a traceable reference', async () => {
  let captured;
  const fetchImpl = async (url, options = {}) => {
    captured = { url, options };
    return response({ status: true, data: {
      reference: 'payout_1234567890',
      transfer_code: 'TRF_1234567890',
      status: 'pending',
      amount: 1200,
      currency: 'KES',
    } });
  };
  const result = await withPayoutEnvironment({ PAYSTACK_PAYOUT_TRANSFERS_ENABLED: 'true' }, () =>
    initiatePaystackTransfer({
      amountMinor: 1200,
      currencyCode: 'KES',
      recipientCode: 'RCP_1234567890',
      reference: 'payout_1234567890',
      reason: 'Creator payout',
    }, { secretKey: 'sk_test_example', fetchImpl })
  );

  assert.equal(captured.url, 'https://api.paystack.co/transfer');
  assert.equal(captured.options.method, 'POST');
  assert.deepEqual(JSON.parse(captured.options.body), {
    source: 'balance',
    amount: 1200,
    currency: 'KES',
    recipient: 'RCP_1234567890',
    reference: 'payout_1234567890',
    reason: 'Creator payout',
  });
  assert.deepEqual(result, {
    reference: 'payout_1234567890',
    transferCode: 'TRF_1234567890',
    status: 'pending',
    amountMinor: 1200,
    currencyCode: 'KES',
  });
});

test('Paystack transfer adapter rejects invalid amount, currency, recipient and reference before provider calls', async () => {
  const input = { amountMinor: 100, currencyCode: 'KES', recipientCode: 'RCP_1234567890', reference: 'payout_1234567890' };
  const options = { secretKey: 'sk_test_example', fetchImpl: async () => { throw new Error('must not call provider'); } };
  await withPayoutEnvironment({ PAYSTACK_PAYOUT_TRANSFERS_ENABLED: 'true' }, async () => {
    await assert.rejects(initiatePaystackTransfer({ ...input, amountMinor: 0 }, options), TypeError);
    await assert.rejects(initiatePaystackTransfer({ ...input, currencyCode: 'USD' }, options), /KES only/i);
    await assert.rejects(initiatePaystackTransfer({ ...input, recipientCode: 'invalid' }, options), /recipient code/i);
    await assert.rejects(initiatePaystackTransfer({ ...input, reference: 'bad' }, options), /reference/i);
  });
});

test('Paystack transfer verification requires matching reference and KES response', async () => {
  let requestedUrl = '';
  const fetchImpl = async url => {
    requestedUrl = url;
    return response({ status: true, data: {
      reference: 'payout_1234567890',
      transfer_code: 'TRF_1234567890',
      status: 'success',
      amount: 1200,
      currency: 'KES',
    } });
  };
  const result = await withPayoutEnvironment({ PAYSTACK_PAYOUT_TRANSFERS_ENABLED: 'true' }, () =>
    verifyPaystackTransfer('payout_1234567890', {
      secretKey: 'sk_test_example',
      fetchImpl,
    })
  );
  assert.equal(requestedUrl, 'https://api.paystack.co/transfer/verify/payout_1234567890');
  assert.equal(result.status, 'success');
  assert.equal(result.amountMinor, 1200);
});
