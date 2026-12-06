const crypto = require('node:crypto');

const API_BASE_URL = 'https://api.paystack.co';
const SUPPORTED_CURRENCIES = new Set(['GHS', 'KES', 'NGN', 'ZAR', 'USD']);
const REFERENCE_PATTERN = /^[A-Za-z0-9.=-]{1,100}$/;

function getSecretKey(explicitKey) {
  const key = explicitKey || process.env.PAYSTACK_SECRET_KEY;
  if (typeof key !== 'string' || !/^(sk_(test|live)_|rk_)/.test(key)) {
    throw new Error('Paystack server credentials are not configured.');
  }
  return key;
}

function validateTransactionInput(input) {
  if (!input || typeof input !== 'object') throw new TypeError('Transaction details are required.');
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new TypeError('A valid customer email is required.');
  }
  if (!Number.isSafeInteger(input.amount) || input.amount < 1) {
    throw new TypeError('Amount must be a positive safe integer in the currency subunit.');
  }
  const currency = String(input.currency || '').toUpperCase();
  if (!SUPPORTED_CURRENCIES.has(currency)) {
    throw new TypeError('Paystack does not support the requested checkout currency.');
  }
  if (typeof input.reference !== 'string' || !REFERENCE_PATTERN.test(input.reference)) {
    throw new TypeError('A valid Paystack transaction reference is required.');
  }
  if (input.callbackUrl) {
    let callback;
    try { callback = new URL(input.callbackUrl); } catch { throw new TypeError('A valid checkout callback URL is required.'); }
    if (callback.protocol !== 'https:' && callback.hostname !== 'localhost') {
      throw new TypeError('Checkout callback URLs must use HTTPS.');
    }
  }
  return { ...input, email, currency };
}

async function requestPaystack(path, options = {}) {
  const secretKey = getSecretKey(options.secretKey);
  const fetchImpl = options.fetchImpl || fetch;
  const response = await fetchImpl(`${API_BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers: {
      authorization: `Bearer ${secretKey}`,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    signal: AbortSignal.timeout(options.timeoutMs || 15000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.status !== true || !payload.data) {
    const message = typeof payload.message === 'string' ? payload.message : 'Paystack could not complete the request.';
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return payload.data;
}

async function initializeTransaction(input, options = {}) {
  const transaction = validateTransactionInput(input);
  const body = {
    email: transaction.email,
    amount: String(transaction.amount),
    currency: transaction.currency,
    reference: transaction.reference,
    ...(transaction.callbackUrl ? { callback_url: transaction.callbackUrl } : {}),
    ...(transaction.metadata ? { metadata: transaction.metadata } : {}),
    ...(Array.isArray(transaction.channels) ? { channels: transaction.channels } : {}),
  };
  const data = await requestPaystack('/transaction/initialize', { ...options, method: 'POST', body });
  if (
    typeof data.authorization_url !== 'string' ||
    !data.authorization_url.startsWith('https://checkout.paystack.com/') ||
    data.reference !== transaction.reference
  ) {
    throw new Error('Paystack returned an invalid checkout response.');
  }
  return {
    authorizationUrl: data.authorization_url,
    accessCode: typeof data.access_code === 'string' ? data.access_code : null,
    reference: data.reference,
  };
}

async function verifyTransaction(reference, options = {}) {
  if (typeof reference !== 'string' || !REFERENCE_PATTERN.test(reference)) {
    throw new TypeError('A valid Paystack reference is required.');
  }
  const data = await requestPaystack(`/transaction/verify/${encodeURIComponent(reference)}`, options);
  return data;
}

function safeSignatureMatch(expectedHex, suppliedHex) {
  if (typeof suppliedHex !== 'string' || !/^[a-f0-9]{128}$/i.test(suppliedHex)) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const supplied = Buffer.from(suppliedHex, 'hex');
  return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
}

function verifyWebhookSignature(rawBody, headers, options = {}) {
  const secret = options.webhookSecret || process.env.PAYSTACK_WEBHOOK_SECRET || process.env.PAYSTACK_SECRET_KEY;
  if (typeof secret !== 'string' || !secret || !Buffer.isBuffer(rawBody)) return false;

  const header = headers?.['paystack-signature'] || headers?.['Paystack-Signature'];
  if (typeof header === 'string') {
    const parts = header.split(',').map(part => part.trim());
    const timestampPart = parts.find(part => part.startsWith('t='));
    const timestamp = timestampPart?.slice(2);
    const timestampNumber = Number(timestamp);
    const nowSeconds = Math.floor((options.now ?? Date.now()) / 1000);
    if (!/^\d{10}$/.test(timestamp || '') || !Number.isSafeInteger(timestampNumber) || Math.abs(nowSeconds - timestampNumber) > 300) {
      return false;
    }
    const expected = crypto.createHmac('sha512', secret).update(timestamp).update('.').update(rawBody).digest('hex');
    return parts.filter(part => part.startsWith('v1=')).some(part => {
      const value = part.slice(3);
      const separator = value.indexOf(':');
      const signature = separator >= 0 ? value.slice(separator + 1) : value;
      return safeSignatureMatch(expected, signature);
    });
  }

  const legacy = headers?.['x-paystack-signature'];
  if (typeof legacy !== 'string') return false;
  const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  return safeSignatureMatch(expected, legacy);
}

async function listKenyanMobileMoneyProviders(options = {}) {
  const providers = await requestPaystack('/bank?currency=KES&type=mobile_money', options);
  if (!Array.isArray(providers)) throw new Error('Paystack returned an invalid mobile-money provider list.');
  return providers
    .filter(provider => provider && provider.active === true && typeof provider.code === 'string' && typeof provider.name === 'string')
    .map(provider => ({ code: provider.code, name: provider.name }));
}

function normalizeKenyanMobileNumber(value) {
  const digits = String(value || '').replace(/[\s()-]/g, '').replace(/^\+/, '');
  const local = digits.startsWith('254') ? '0' + digits.slice(3) : digits;
  if (!/^0[17]\d{8}$/.test(local)) {
    throw new TypeError('Enter a valid Kenyan mobile number, including its leading 07 or 01.');
  }
  return local;
}

async function createKenyanMobileMoneyRecipient(input, options = {}) {
  if (!input || typeof input !== 'object') throw new TypeError('Payout recipient details are required.');
  const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
  const bankCode = typeof input.bankCode === 'string' ? input.bankCode.trim() : '';
  if (name.length < 2 || name.length > 160 || /[<>]/.test(name)) {
    throw new TypeError('Enter the recipient name as registered with the mobile-money provider.');
  }
  if (!/^[A-Z0-9_]{2,40}$/.test(bankCode)) throw new TypeError('Choose a supported mobile-money provider.');
  const accountNumber = normalizeKenyanMobileNumber(input.phoneNumber);
  const providers = await listKenyanMobileMoneyProviders(options);
  if (!providers.some(provider => provider.code === bankCode)) {
    throw new TypeError('The selected mobile-money provider is not currently supported by Paystack.');
  }
  const data = await requestPaystack('/transferrecipient', {
    ...options,
    method: 'POST',
    body: { type: 'mobile_money', name, account_number: accountNumber, bank_code: bankCode, currency: 'KES' },
  });
  if (typeof data.recipient_code !== 'string' || !/^RCP_[A-Za-z0-9]+$/.test(data.recipient_code)) {
    throw new Error('Paystack returned an invalid payout recipient reference.');
  }
  return {
    recipientCode: data.recipient_code,
    active: data.active === true,
    currency: data.currency,
    providerName: providers.find(provider => provider.code === bankCode).name,
    bankCode,
    accountLast4: accountNumber.slice(-4),
    maskedAccount: `${accountNumber.slice(0, 3)}••••${accountNumber.slice(-4)}`,
  };
}

function assertPaystackPayoutTransfersEnabled(options = {}) {
  const secretKey = getSecretKey(options.secretKey);
  const enabled = options.enabled ?? (process.env.PAYSTACK_PAYOUT_TRANSFERS_ENABLED === 'true');
  if (!enabled) throw new Error('Paystack creator transfers are disabled.');
  const liveAllowed = options.allowLive ?? (process.env.PAYSTACK_PAYOUT_LIVE_ENABLED === 'true');
  if (secretKey.startsWith('sk_live_') && !liveAllowed) {
    throw new Error('Live creator payouts require the separate PAYSTACK_PAYOUT_LIVE_ENABLED approval.');
  }
  if (!secretKey.startsWith('sk_test_') && !secretKey.startsWith('sk_live_')) {
    throw new Error('A Paystack secret key is required for creator transfers.');
  }
  return secretKey;
}

async function initiatePaystackTransfer(input, options = {}) {
  const secretKey = assertPaystackPayoutTransfersEnabled(options);
  if (!input || typeof input !== 'object') throw new TypeError('Payout transfer details are required.');
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new TypeError('Transfer amount must be a positive safe integer in minor currency units.');
  }
  if (String(input.currencyCode || '').toUpperCase() !== 'KES') {
    throw new TypeError('The initial Paystack payout integration supports KES only.');
  }
  if (typeof input.recipientCode !== 'string' || !/^RCP_[A-Za-z0-9]+$/.test(input.recipientCode)) {
    throw new TypeError('A valid Paystack recipient code is required.');
  }
  if (typeof input.reference !== 'string' || !/^[a-z0-9_-]{16,50}$/.test(input.reference)) {
    throw new TypeError('Transfer reference must contain 16-50 lowercase letters, digits, underscores or hyphens.');
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : 'HOW TO? creator earnings payout';
  if (!reason || reason.length > 100) throw new TypeError('Transfer reason must be between 1 and 100 characters.');

  const data = await requestPaystack('/transfer', {
    ...options,
    secretKey,
    method: 'POST',
    body: {
      source: 'balance',
      amount: input.amountMinor,
      currency: 'KES',
      recipient: input.recipientCode,
      reference: input.reference,
      reason,
    },
  });
  if (data.reference !== input.reference || String(data.currency || '').toUpperCase() !== 'KES') {
    throw new Error('Paystack returned transfer details that do not match the requested payout.');
  }
  return {
    reference: data.reference,
    transferCode: typeof data.transfer_code === 'string' ? data.transfer_code : null,
    status: typeof data.status === 'string' ? data.status : 'pending',
    amountMinor: data.amount,
    currencyCode: data.currency,
  };
}

async function verifyPaystackTransfer(reference, options = {}) {
  const secretKey = assertPaystackPayoutTransfersEnabled(options);
  if (typeof reference !== 'string' || !/^[a-z0-9_-]{16,50}$/.test(reference)) {
    throw new TypeError('A valid Paystack transfer reference is required.');
  }
  const data = await requestPaystack(\`/transfer/verify/\${encodeURIComponent(reference)}\`, {
    ...options,
    secretKey,
  });
  if (data.reference !== reference || String(data.currency || '').toUpperCase() !== 'KES') {
    throw new Error('Paystack returned transfer details that do not match the requested payout.');
  }
  return {
    reference: data.reference,
    transferCode: typeof data.transfer_code === 'string' ? data.transfer_code : null,
    status: typeof data.status === 'string' ? data.status : 'pending',
    amountMinor: data.amount,
    currencyCode: data.currency,
  };
}

module.exports = {
  SUPPORTED_CURRENCIES,
  listKenyanMobileMoneyProviders,
  createKenyanMobileMoneyRecipient,
  normalizeKenyanMobileNumber,
  initiatePaystackTransfer,
  verifyPaystackTransfer,
  initializeTransaction,
  verifyTransaction,
  verifyWebhookSignature,
  validateTransactionInput,
};
