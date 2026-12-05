import { createInternalNeonAuth } from '@neon/neon-js/auth';

const authUrl = import.meta.env.VITE_NEON_AUTH_URL;

export const authConfigured = Boolean(authUrl);

// Keep the public auth URL in frontend configuration. Neon issues and refreshes
// the short-lived JWT through its SDK; the application must never store it.
const neonAuth = authConfigured
  ? createInternalNeonAuth(authUrl)
  : null;

// Preserve the existing Better Auth client interface used by the UI.
export const authClient = neonAuth?.adapter ?? null;

export async function getAccessToken() {
  if (!neonAuth) return null;

  // This SDK helper returns the JWT string directly (or null when no session
  // is available). Do not use authClient.token(), which is a different API.
  const token = await neonAuth.getJWTToken();

  if (typeof token === 'string' && token.length > 0) {
    return token;
  }

  const error = new Error(
    'Neon Auth has no access token for the current session. Please sign in again.'
  );
  error.authTokenDiagnostics = 'getJWTToken() returned no JWT.';
  throw error;
}
