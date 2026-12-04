import { createAuthClient } from '@neon/neon-js/auth';

const authUrl = import.meta.env.VITE_NEON_AUTH_URL;

export const authConfigured = Boolean(authUrl);

// Neon Auth is hosted by Neon. Only the public Auth Base URL belongs here.
export const authClient = authConfigured
  ? createAuthClient(authUrl)
  : null;

export async function getAccessToken() {
  if (!authClient) return null;

  const result = await authClient.token();
  return result?.data?.token ?? null;
}
