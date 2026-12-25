import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAST_ACTIVITY_STORAGE_KEY, useIdleTimeout } from './useIdleTimeout';

describe('useIdleTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('shows warning during the final 10s and calls onTimeout after 60s of inactivity', () => {
    const onTimeout = vi.fn();
    const { result } = renderHook(() =>
      useIdleTimeout({ timeoutMs: 60_000, warningMs: 10_000, onTimeout }),
    );

    act(() => {
      vi.advanceTimersByTime(49_000);
    });
    expect(result.current.isWarningVisible).toBe(false);
    expect(onTimeout).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(result.current.isWarningVisible).toBe(true);
    expect(result.current.secondsRemaining).toBe(10);

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('resets the 60s timer when the user clicks on the screen', () => {
    const onTimeout = vi.fn();
    const { result } = renderHook(() =>
      useIdleTimeout({ timeoutMs: 60_000, warningMs: 10_000, onTimeout }),
    );

    act(() => {
      vi.advanceTimersByTime(52_000);
    });
    expect(result.current.isWarningVisible).toBe(true);

    act(() => {
      window.dispatchEvent(new MouseEvent('click'));
    });
    expect(result.current.isWarningVisible).toBe(false);
    expect(result.current.secondsRemaining).toBeNull();

    act(() => {
      vi.advanceTimersByTime(50_000);
    });
    expect(onTimeout).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('resets timer when another tab dispatches a newer localStorage activity event', () => {
    const onTimeout = vi.fn();
    const { result } = renderHook(() =>
      useIdleTimeout({ timeoutMs: 60_000, warningMs: 10_000, onTimeout }),
    );

    act(() => {
      vi.advanceTimersByTime(52_000);
    });
    expect(result.current.isWarningVisible).toBe(true);

    // Another tab records a click right now
    act(() => {
      const newerTs = String(Date.now());
      window.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, newerTs);
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: LAST_ACTIVITY_STORAGE_KEY,
          newValue: newerTs,
        }),
      );
    });

    expect(result.current.isWarningVisible).toBe(false);
    expect(result.current.secondsRemaining).toBeNull();

    act(() => {
      vi.advanceTimersByTime(50_000);
    });
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('immediately calls onTimeout on mount if stored activity timestamp is already expired (Bug #7)', () => {
    const staleTs = Date.now() - 90_000;
    window.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(staleTs));
    const onTimeout = vi.fn();

    renderHook(() => useIdleTimeout({ timeoutMs: 60_000, warningMs: 10_000, onTimeout }));

    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY)).toBeNull();
  });

  it('preserves remaining time on mount when stored timestamp is recent (cannot reset clock by reloading)', () => {
    const fortySecondsAgo = Date.now() - 40_000;
    window.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(fortySecondsAgo));
    const onTimeout = vi.fn();

    const { result } = renderHook(() =>
      useIdleTimeout({ timeoutMs: 60_000, warningMs: 10_000, onTimeout }),
    );

    // Only 20s remain — after 12s warning appears
    act(() => {
      vi.advanceTimersByTime(12_000);
    });
    expect(result.current.isWarningVisible).toBe(true);

    act(() => {
      vi.advanceTimersByTime(8_000);
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('does not trigger timeout when disabled', () => {
    const onTimeout = vi.fn();
    renderHook(() =>
      useIdleTimeout({ timeoutMs: 60_000, warningMs: 10_000, enabled: false, onTimeout }),
    );

    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(onTimeout).not.toHaveBeenCalled();
  });
});
