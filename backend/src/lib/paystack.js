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
  if (email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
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
    if (!/^\\d{10}$/.test(timestamp || '') || !Number.isSafeInteger(timestampNumber) || Math.abs(nowSeconds - timestampNumber) > 300) {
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

module.exports = {
  SUPPORTED_CURRENCIES,
  initializeTransaction,
  verifyTransaction,
  verifyWebhookSignature,
  validateTransactionInput,
};
