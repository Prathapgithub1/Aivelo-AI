import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { clearStoredActivity } from '@/features/auth/hooks/useIdleTimeout';
import { authClient } from '@/features/auth/services/auth-client';
import { clearAllLocalIdeaDrafts } from '@/features/idea/utils/localDraftStorage';

export type SignOutReason = 'manual' | 'idle_timeout';

export interface SignOutOptions {
  reason?: SignOutReason;
}

export function useSession() {
  const sessionQuery = authClient.useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [isSigningOut, setIsSigningOut] = useState(false);

  const signOut = useCallback(
    async (options: SignOutOptions = {}) => {
      setIsSigningOut(true);
      try {
        await authClient.signOut();
      } finally {
        clearStoredActivity();
        // Wipe local drafts on explicit sign-out, but preserve owner-scoped backups on idle timeout
        // so the creator doesn't lose unsaved work after stepping away.
        if (options.reason !== 'idle_timeout') {
          clearAllLocalIdeaDrafts();
        }
        // Clear all private cached server data regardless of network timing.
        queryClient.clear();
        setIsSigningOut(false);
        navigate('/sign-in', {
          replace: true,
          state: options.reason === 'idle_timeout' ? { reason: 'idle_timeout' } : undefined,
        });
      }
    },
    [navigate, queryClient],
  );

  return {
    session: sessionQuery.data,
    user: sessionQuery.data?.user ?? null,
    isPending: sessionQuery.isPending,
    isRefetching: sessionQuery.isRefetching,
    error: sessionQuery.error,
    refetch: sessionQuery.refetch,
    signOut,
    isSigningOut,
  };
}
