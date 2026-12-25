import { useCallback, useEffect, useRef, useState } from 'react';

export const LAST_ACTIVITY_STORAGE_KEY = 'aivelo_last_activity_at';
export const DEFAULT_IDLE_TIMEOUT_SECONDS = 30 * 60; // 30 minutes
export const DEFAULT_WARNING_SECONDS = 10;

const ACTIVITY_EVENTS: readonly (keyof WindowEventMap)[] = [
  'click',
  'pointerdown',
  'keydown',
  'touchstart',
];

function readStoredActivity(): number | null {
  try {
    const raw = window.localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredActivity(timestamp: number): void {
  try {
    window.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(timestamp));
  } catch {
    // Ignore storage failures (e.g. restricted browser privacy modes).
  }
}

export function clearStoredActivity(): void {
  try {
    window.localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export interface UseIdleTimeoutOptions {
  timeoutMs: number;
  warningMs?: number;
  enabled?: boolean;
  onTimeout: () => void | Promise<void>;
}

export interface UseIdleTimeoutResult {
  secondsRemaining: number | null;
  isWarningVisible: boolean;
  resetTimer: () => void;
}

/**
 * Tracks deliberate user interactions (click, pointerdown, keydown, touchstart)
 * and fires `onTimeout` when the user stays idle for `timeoutMs`.
 * Syncs activity timestamps across tabs via localStorage.
 */
export function useIdleTimeout({
  timeoutMs,
  warningMs = DEFAULT_WARNING_SECONDS * 1000,
  enabled = true,
  onTimeout,
}: UseIdleTimeoutOptions): UseIdleTimeoutResult {
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;

  const lastActivityRef = useRef<number>(Date.now());
  const timedOutRef = useRef(false);
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);

  const resetTimer = useCallback(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    timedOutRef.current = false;
    setSecondsRemaining(null);
    writeStoredActivity(now);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setSecondsRemaining(null);
      return;
    }

    const now = Date.now();
    const existingStored = readStoredActivity();
    if (existingStored !== null) {
      // Honor existing activity timestamp on reload/new tab instead of resetting the clock (Bug #7 fix).
      if (now - existingStored >= timeoutMs) {
        timedOutRef.current = true;
        setSecondsRemaining(0);
        clearStoredActivity();
        void onTimeoutRef.current();
        return;
      }
      lastActivityRef.current = existingStored;
    } else {
      lastActivityRef.current = now;
      writeStoredActivity(now);
    }
    timedOutRef.current = false;

    const handleActivity = () => {
      if (timedOutRef.current) return;
      resetTimer();
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== LAST_ACTIVITY_STORAGE_KEY || !event.newValue) return;
      const externalTs = Number(event.newValue);
      if (Number.isFinite(externalTs) && externalTs > lastActivityRef.current) {
        lastActivityRef.current = externalTs;
        timedOutRef.current = false;
        setSecondsRemaining(null);
      }
    };

    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName, handleActivity, { passive: true });
    }
    window.addEventListener('storage', handleStorage);

    const intervalId = window.setInterval(() => {
      if (timedOutRef.current) return;

      const stored = readStoredActivity();
      if (stored && stored > lastActivityRef.current) {
        lastActivityRef.current = stored;
      }

      const elapsed = Date.now() - lastActivityRef.current;
      const remainingMs = timeoutMs - elapsed;

      if (remainingMs <= 0) {
        timedOutRef.current = true;
        setSecondsRemaining(0);
        clearStoredActivity();
        void onTimeoutRef.current();
        return;
      }

      const effectiveWarningMs = Math.min(warningMs, timeoutMs);
      if (remainingMs <= effectiveWarningMs) {
        setSecondsRemaining(Math.ceil(remainingMs / 1000));
      } else {
        setSecondsRemaining(null);
      }
    }, 1000);

    return () => {
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, handleActivity);
      }
      window.removeEventListener('storage', handleStorage);
      window.clearInterval(intervalId);
    };
  }, [enabled, timeoutMs, warningMs, resetTimer]);

  return {
    secondsRemaining,
    isWarningVisible: secondsRemaining !== null && secondsRemaining > 0,
    resetTimer,
  };
}
