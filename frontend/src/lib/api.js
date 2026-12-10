import { getAccessToken } from './auth';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? 'https://how-to-marketplace.ybhowto.workers.dev' : '');

export async function validateEmail(email) {
  const response = await fetch(`${API_BASE_URL}/api/auth/validate-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.valid !== true) {
    throw new Error(payload.message || 'Enter a valid, permanent email address.');
  }
  return payload.email;
}

export async function preflightEmail(email) {
  const response = await fetch(`${API_BASE_URL}/api/auth/email-preflight`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });

  const responseText = await response.text();
  let payload = {};
  try {
    payload = responseText ? JSON.parse(responseText) : {};
  } catch {
    payload = {};
  }

  if (!response.ok || payload.valid !== true) {
    throw new Error(payload.message || 'We could not validate this email address.');
  }

  return payload;
}

export async function apiRequest(path, options = {}) {
  const requestUrl = `${API_BASE_URL}${path}`;
  let token;

  try {
    token = await getAccessToken();
  } catch (error) {
    error.status = 'Not sent';
    error.requestUrl = requestUrl;
    error.responsePreview = error.authTokenDiagnostics || error.message;
    throw error;
  }

  if (!token) {
    const error = new Error('No Neon Auth access token is available. The backend request was not sent.');
    error.status = 'Not sent';
    error.requestUrl = requestUrl;
    error.responsePreview = 'getAccessToken() returned no token. Check that the Neon Auth session can issue a JWT.';
    throw error;
  }

  const headers = new Headers(options.headers || {});

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(requestUrl, {
    ...options,
    headers,
  });

  const responseText = await response.text();
  let payload = {};
  try {
    payload = responseText ? JSON.parse(responseText) : {};
  } catch {
    payload = {};
  }

  if (!response.ok) {
    const error = new Error(payload.message || `HTTP ${response.status}`);
    error.status = response.status;
    error.requestUrl = requestUrl;
    error.responseUrl = response.url;
    error.contentType = response.headers.get('content-type') || 'unknown';
    error.responsePreview = responseText.slice(0, 500);
    throw error;
  }

  return payload;
}

export async function publicApiRequest(path) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { Accept: 'application/json' },
  });
  const responseText = await response.text();
  let payload = {};
  try {
    payload = responseText ? JSON.parse(responseText) : {};
  } catch {
    payload = {};
  }
  if (!response.ok) {
    throw new Error(payload.message || `HTTP ${response.status}`);
  }
  return payload;
}
