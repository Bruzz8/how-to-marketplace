import { createAuthClient } from '@neon/neon-js/auth';

const authUrl = import.meta.env.VITE_NEON_AUTH_URL;

export const authConfigured = Boolean(authUrl);

// Neon Auth is hosted by Neon. Only the public Auth Base URL belongs here.
export const authClient = authConfigured
  ? createAuthClient(authUrl)
  : null;

export async function getAccessToken() {
  if (!authClient) return null;

  // Use Neon Auth's supported token() API. getJWTToken() is not a
  // public method on the managed browser client and can fail before
  // the request ever reaches our backend.
  const result = await authClient.token();

  if (result?.error) {
    throw result.error;
  }

  const token = result?.data?.token;
  return typeof token === 'string' && token.length > 0 ? token : null;
}
