import { createAuthClient } from 'better-auth/react';
import { authServerBaseUrl } from '@/lib/env';

export const authClient = createAuthClient({
  baseURL: authServerBaseUrl,
  basePath: '/api/auth',
  fetchOptions: {
    credentials: 'include',
  },
});
