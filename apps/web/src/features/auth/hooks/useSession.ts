import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authClient } from '@/features/auth/services/auth-client';

export function useSession() {
  const sessionQuery = authClient.useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [isSigningOut, setIsSigningOut] = useState(false);

  const signOut = useCallback(async () => {
    setIsSigningOut(true);
    try {
      await authClient.signOut();
    } finally {
      // Clear all private cached server data regardless of network timing.
      queryClient.clear();
      setIsSigningOut(false);
      navigate('/sign-in', { replace: true });
    }
  }, [navigate, queryClient]);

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
