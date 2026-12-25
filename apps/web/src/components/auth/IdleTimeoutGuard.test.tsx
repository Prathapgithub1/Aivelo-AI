import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignInForm } from '@/features/auth/components/SignInForm';
import {
  readLocalIdeaDraft,
  writeLocalIdeaDraft,
} from '@/features/idea/utils/localDraftStorage';
import { IdleTimeoutGuard } from './IdleTimeoutGuard';

const mockAuthSignOut = vi.fn();

vi.mock('@/features/auth/services/auth-client', () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: 'usr_1', email: 'creator@example.com', name: 'Creator' } },
      isPending: false,
      isRefetching: false,
      error: null,
      refetch: vi.fn(),
    }),
    signOut: () => mockAuthSignOut(),
    signIn: { email: vi.fn() },
  },
}));

describe('IdleTimeoutGuard & idle_timeout sign-out behavior', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    window.localStorage.clear();
    mockAuthSignOut.mockResolvedValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
  });

  function renderGuard() {
    const queryClient = new QueryClient();
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<IdleTimeoutGuard />} />
            <Route path="/sign-in" element={<SignInForm />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('shows warning 10s before the 30-minute timeout and resets timer when clicking Stay signed in', () => {
    renderGuard();

    act(() => {
      vi.advanceTimersByTime(1_790_000);
    });
    expect(screen.getByText(/Signing out in 10s/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Stay signed in/i }));
    expect(screen.queryByText(/Signing out in/i)).toBeNull();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(mockAuthSignOut).not.toHaveBeenCalled();
  });

  it('renders idle_timeout notice on SignInForm and preserves owner local drafts on timeout', async () => {
    writeLocalIdeaDraft('usr_1', 'prj_1', {
      topic: 'Unsaved Work',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      baseRevision: 0,
      savedAt: '2026-12-25T10:00:00.000Z',
    });

    renderGuard();

    await act(async () => {
      vi.advanceTimersByTime(1_800_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockAuthSignOut).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(/You were signed out after 30 minutes of inactivity/i),
    ).toBeDefined();
    // Local owner-scoped draft MUST still exist after idle timeout so creator doesn't lose work!
    expect(readLocalIdeaDraft('usr_1', 'prj_1')?.topic).toBe('Unsaved Work');
  });
});
