import { createAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';

const authUrl = import.meta.env.VITE_NEON_AUTH_URL;

export const authConfigured = Boolean(authUrl);

export const authClient = authConfigured
  ? createAuthClient(authUrl, {
      adapter: BetterAuthReactAdapter(),
    })
  : null;

export async function getAccessToken() {
  if (!authClient) return null;

  const result = await authClient.token();
  return result?.data?.token ?? null;
}