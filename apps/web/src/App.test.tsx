import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const mockUseSession = vi.fn();
const mockSignOut = vi.fn();
const mockSignInEmail = vi.fn();

vi.mock('@/features/auth/services/auth-client', () => ({
  authClient: {
    useSession: () => mockUseSession(),
    signOut: () => mockSignOut(),
    signIn: {
      email: (input: unknown) => mockSignInEmail(input),
    },
  },
}));

describe('App authentication & Creative Studio dashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.pushState({}, '', '/');
  });

  it('redirects unauthenticated users to the Sign-In screen with work email field', async () => {
    mockUseSession.mockReturnValue({
      data: null,
      isPending: false,
      isRefetching: false,
      error: null,
      refetch: vi.fn(),
    });

    render(<App />);

    expect(await screen.findByText(/Welcome back/i)).toBeDefined();
    expect(screen.getByLabelText(/Work email/i)).toBeDefined();
    expect(screen.getByLabelText('Password')).toBeDefined();
    expect(screen.getByRole('button', { name: /Sign In/i })).toBeDefined();
    expect(screen.queryByText(/elena@aivelo\.ai/i)).toBeNull();
    expect(screen.queryByText(/Sign up/i)).toBeNull();
  });

  it('renders the Creative Studio dashboard with authenticated user and working filters', async () => {
    mockUseSession.mockReturnValue({
      data: {
        user: {
          id: 'usr_1',
          email: 'creator@example.com',
          name: 'Creator User',
        },
        session: {
          id: 'ses_1',
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      },
      isPending: false,
      isRefetching: false,
      error: null,
      refetch: vi.fn(),
    });

    render(<App />);

    expect(await screen.findByText('What would you like to teach the world today?')).toBeDefined();
    expect(screen.getByText('Welcome back, Creator!')).toBeDefined();
    expect(screen.getByText('Your Creative Studio')).toBeDefined();
    expect(screen.getByText('creator@example.com')).toBeDefined();
    expect(screen.getByText('How Does the Human Brain Work?')).toBeDefined();

    // Filter to Needs attention
    fireEvent.click(screen.getByRole('tab', { name: /Needs attention/i }));
    expect(screen.getByText('The Science Behind Electric Vehicles')).toBeDefined();
    expect(screen.queryByText('How Does the Human Brain Work?')).toBeNull();

    // Search filters live
    fireEvent.click(screen.getByRole('tab', { name: /^All$/i }));
    fireEvent.change(screen.getByLabelText(/Search your educational videos/i), {
      target: { value: 'black holes' },
    });
    expect(screen.getByText('Understanding Black Holes')).toBeDefined();
    expect(screen.queryByText('CRISPR & Gene Editing Explained')).toBeNull();
  });

  it('redirects authenticated users away from /sign-in to dashboard', async () => {
    window.history.pushState({}, '', '/sign-in');
    mockUseSession.mockReturnValue({
      data: {
        user: {
          id: 'usr_1',
          email: 'creator@example.com',
          name: 'Creator User',
        },
        session: {
          id: 'ses_1',
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      },
      isPending: false,
      isRefetching: false,
      error: null,
      refetch: vi.fn(),
    });

    render(<App />);

    expect(await screen.findByText('What would you like to teach the world today?')).toBeDefined();
  });
});
