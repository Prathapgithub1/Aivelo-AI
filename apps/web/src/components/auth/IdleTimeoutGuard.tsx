import { Clock } from 'lucide-react';
import { useCallback } from 'react';
import {
  DEFAULT_WARNING_SECONDS,
  useIdleTimeout,
} from '@/features/auth/hooks/useIdleTimeout';
import { useSession } from '@/features/auth/hooks/useSession';
import { webEnv } from '@/lib/env';

export function IdleTimeoutGuard() {
  const { signOut } = useSession();

  const handleTimeout = useCallback(() => {
    void signOut({ reason: 'idle_timeout' });
  }, [signOut]);

  const { isWarningVisible, secondsRemaining, resetTimer } = useIdleTimeout({
    timeoutMs: webEnv.PARCEL_IDLE_TIMEOUT_SECONDS * 1000,
    warningMs: DEFAULT_WARNING_SECONDS * 1000,
    enabled: true,
    onTimeout: handleTimeout,
  });

  if (!isWarningVisible) {
    return null;
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-3 rounded-2xl border border-amber-200 bg-white px-4 py-3 shadow-xl"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
        <Clock className="h-4 w-4" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-aivelo-ink">
          Signing out in {secondsRemaining}s
        </p>
        <p className="text-[11px] text-aivelo-muted">No activity detected on screen.</p>
      </div>
      <button
        type="button"
        onClick={resetTimer}
        className="shrink-0 rounded-lg bg-aivelo-lavender px-2.5 py-1.5 text-xs font-semibold text-aivelo-primary transition-colors hover:bg-aivelo-accent hover:text-white"
      >
        Stay signed in
      </button>
    </div>
  );
}
