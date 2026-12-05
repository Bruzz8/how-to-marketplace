import { createAuthClient } from '@neon/neon-js/auth';

const authUrl = import.meta.env.VITE_NEON_AUTH_URL;

export const authConfigured = Boolean(authUrl);

// Neon Auth is hosted by Neon. Only the public Auth Base URL belongs here.
export const authClient = authConfigured
  ? createAuthClient(authUrl)
  : null;

export async function getAccessToken() {
  if (!authClient) return null;

  // Use Neon Auth's supported token() API. Never expose the token in diagnostics.
  const result = await authClient.token();

  if (result?.error) {
    throw result.error;
  }

  const token = result?.data?.token;
  if (typeof token === 'string' && token.length > 0) return token;

  const responseKeys = Object.keys(result || {}).join(', ') || '(none)';
  const dataKeys = Object.keys(result?.data || {}).join(', ') || '(none)';
  const error = new Error('Neon Auth did not return an access token for this signed-in session.');
  error.authTokenDiagnostics = `token() response keys: ${responseKeys}; data keys: ${dataKeys}`;
  throw error;
}
