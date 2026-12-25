import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectDto } from '@aivelo/shared';
import { App } from './App';

const mockUseSession = vi.fn();
const mockSignOut = vi.fn();
const mockSignInEmail = vi.fn();
const mockListProjects = vi.fn();
const mockCreateProject = vi.fn();
const mockUpdateProject = vi.fn();
const mockDeleteProject = vi.fn();
const mockFetchCurrentUser = vi.fn();
const mockUpdateMyPreferences = vi.fn();
const mockListVoicePresets = vi.fn();

vi.mock('@/features/auth/services/auth-client', () => ({
  authClient: {
    useSession: () => mockUseSession(),
    signOut: () => mockSignOut(),
    signIn: {
      email: (input: unknown) => mockSignInEmail(input),
    },
  },
}));

vi.mock('@/services/projects', () => ({
  listProjects: (opts?: unknown) => mockListProjects(opts),
  createProject: (input: unknown) => mockCreateProject(input),
  updateProject: (id: string, input: unknown) => mockUpdateProject(id, input),
  deleteProject: (id: string) => mockDeleteProject(id),
}));

vi.mock('@/services/me', () => ({
  fetchCurrentUser: () => mockFetchCurrentUser(),
  updateMyPreferences: (input: unknown) => mockUpdateMyPreferences(input),
  listVoicePresets: () => mockListVoicePresets(),
}));

vi.mock('@/services/health', () => ({
  fetchApiHealth: vi.fn().mockResolvedValue({
    status: 'ok',
    service: '@aivelo/api',
    timestamp: new Date().toISOString(),
    uptimeSeconds: 10,
  }),
}));

const MOCK_PROJECTS: ProjectDto[] = [
  {
    id: '675000000000000000000001',
    title: 'How Does Binary Search Work?',
    status: 'DRAFT',
    activeConversationId: null,
    currentStoryboardVersionId: null,
    approvedStoryboardVersionId: null,
    latestVideoVersionId: null,
    latestSuccessfulVideoVersionId: null,
    activeGenerationJobId: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-23T10:00:00.000Z',
  },
  {
    id: '675000000000000000000002',
    title: 'Understanding Black Holes',
    status: 'READY',
    activeConversationId: null,
    currentStoryboardVersionId: null,
    approvedStoryboardVersionId: null,
    latestVideoVersionId: null,
    latestSuccessfulVideoVersionId: null,
    activeGenerationJobId: null,
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-22T10:00:00.000Z',
  },
];

describe('App authentication, Creative Studio dashboard & Projects CRUD', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.pushState({}, '', '/');
    mockListProjects.mockResolvedValue({
      data: MOCK_PROJECTS,
      meta: {
        requestId: 'req_1',
        pagination: { limit: 100, nextCursor: null, hasMore: false },
      },
    });
    mockFetchCurrentUser.mockResolvedValue({
      id: 'usr_1',
      email: 'creator@example.com',
      name: 'Creator User',
      preferences: {
        defaultVoicePresetId: 'voice_indian_english_male',
        timezone: 'Asia/Kolkata',
      },
    });
    mockListVoicePresets.mockResolvedValue([
      {
        id: 'voice_indian_english_male',
        label: 'Indian English — Male',
        language: 'en',
        accent: 'Indian English',
        gender: 'male',
        previewAvailable: false,
      },
      {
        id: 'voice_indian_english_female',
        label: 'Indian English — Female',
        language: 'en',
        accent: 'Indian English',
        gender: 'female',
        previewAvailable: false,
      },
      {
        id: 'voice_hindi_male',
        label: 'Hindi — Male',
        language: 'hi',
        accent: 'Hindi (India)',
        gender: 'male',
        previewAvailable: false,
      },
      {
        id: 'voice_hindi_female',
        label: 'Hindi — Female',
        language: 'hi',
        accent: 'Hindi (India)',
        gender: 'female',
        previewAvailable: false,
      },
      {
        id: 'voice_telugu_male',
        label: 'Telugu — Male',
        language: 'te',
        accent: 'Telugu (India)',
        gender: 'male',
        previewAvailable: false,
      },
      {
        id: 'voice_telugu_female',
        label: 'Telugu — Female',
        language: 'te',
        accent: 'Telugu (India)',
        gender: 'female',
        previewAvailable: false,
      },
    ]);
  });

  const authenticatedSession = {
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
  };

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

  it('renders live projects from the API and supports filtering and search', async () => {
    mockUseSession.mockReturnValue(authenticatedSession);

    render(<App />);

    expect(await screen.findByText('What would you like to teach the world today?')).toBeDefined();
    expect(screen.getByText('Welcome back, Creator!')).toBeDefined();
    expect(await screen.findByText('How Does Binary Search Work?')).toBeDefined();
    expect(screen.getByText('Understanding Black Holes')).toBeDefined();

    // Filter to Ready
    fireEvent.click(screen.getByRole('tab', { name: /Ready/i }));
    expect(screen.getByText('Understanding Black Holes')).toBeDefined();
    expect(screen.queryByText('How Does Binary Search Work?')).toBeNull();

    // Search filters live
    fireEvent.click(screen.getByRole('tab', { name: /^All$/i }));
    fireEvent.change(screen.getByLabelText(/Search your educational videos/i), {
      target: { value: 'binary' },
    });
    expect(screen.getByText('How Does Binary Search Work?')).toBeDefined();
    expect(screen.queryByText('Understanding Black Holes')).toBeNull();
  });

  it('shows empty state and creates a project from the modal', async () => {
    mockUseSession.mockReturnValue(authenticatedSession);
    mockListProjects.mockResolvedValue({
      data: [],
      meta: {
        requestId: 'req_empty',
        pagination: { limit: 100, nextCursor: null, hasMore: false },
      },
    });
    mockCreateProject.mockResolvedValue({
      ...MOCK_PROJECTS[0],
      id: '675000000000000000000099',
      title: 'How Photosynthesis Works',
    });

    render(<App />);

    expect(await screen.findByText('Create your first explainer video')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Start creating/i }));
    const input = await screen.findByLabelText(/Project title/i);
    fireEvent.change(input, { target: { value: 'How Photosynthesis Works' } });
    fireEvent.click(screen.getByRole('button', { name: /^Create project$/i }));

    await waitFor(() => {
      expect(mockCreateProject).toHaveBeenCalledWith({ title: 'How Photosynthesis Works' });
    });
  });

  it('renames and deletes a project on /projects', async () => {
    window.history.pushState({}, '', '/projects');
    mockUseSession.mockReturnValue(authenticatedSession);
    mockUpdateProject.mockResolvedValue({
      ...MOCK_PROJECTS[0],
      title: 'Binary Search Updated',
    });
    mockDeleteProject.mockResolvedValue({
      id: MOCK_PROJECTS[0]!.id,
      deleted: true,
      deletedAt: new Date().toISOString(),
    });

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'My Projects' })).toBeDefined();
    expect(await screen.findByText('How Does Binary Search Work?')).toBeDefined();

    // Rename
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for How Does Binary Search Work?' }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Rename/i }));
    const renameInput = await screen.findByLabelText(/New title/i);
    fireEvent.change(renameInput, { target: { value: 'Binary Search Updated' } });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }));

    await waitFor(() => {
      expect(mockUpdateProject).toHaveBeenCalledWith(MOCK_PROJECTS[0]!.id, {
        title: 'Binary Search Updated',
      });
    });

    // Delete
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for How Does Binary Search Work?' }),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Delete$/i }));
    expect(await screen.findByText(/Delete project\?/i)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Delete project/i }));

    await waitFor(() => {
      expect(mockDeleteProject).toHaveBeenCalledWith(MOCK_PROJECTS[0]!.id);
    });
  });

  it('renders Settings page with English/Hindi/Telugu tabs, error recovery, and saves preferences', async () => {
    window.history.pushState({}, '', '/settings');
    mockUseSession.mockReturnValue(authenticatedSession);
    mockUpdateMyPreferences.mockResolvedValue({
      id: 'usr_1',
      email: 'creator@example.com',
      name: 'Creator User',
      preferences: {
        defaultVoicePresetId: 'voice_telugu_female',
        timezone: 'Europe/London',
      },
    });

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeDefined();
    expect(await screen.findByText('Indian English — Female')).toBeDefined();

    fireEvent.click(screen.getByRole('tab', { name: 'Hindi' }));
    expect(screen.getByText('Hindi — Male')).toBeDefined();
    expect(screen.getByText('Hindi — Female')).toBeDefined();

    fireEvent.click(screen.getByRole('tab', { name: 'Telugu' }));
    expect(screen.getByText('Telugu — Male')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Telugu — Female/i }));
    fireEvent.change(screen.getByLabelText(/Default timezone/i), {
      target: { value: 'Europe/London' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save preferences/i }));

    await waitFor(() => {
      expect(mockUpdateMyPreferences).toHaveBeenCalledWith({
        defaultVoicePresetId: 'voice_telugu_female',
        timezone: 'Europe/London',
      });
    });
    expect(await screen.findByText(/Preferences saved/i)).toBeDefined();
  });

  it('blocks saving on Settings page and shows Retry when preferences fail to load', async () => {
    window.history.pushState({}, '', '/settings');
    mockUseSession.mockReturnValue(authenticatedSession);
    mockFetchCurrentUser.mockRejectedValue(new Error('API offline'));

    render(<App />);

    expect(
      await screen.findByText(/Could not load your settings/i, {}, { timeout: 3000 }),
    ).toBeDefined();
    expect(screen.queryByRole('button', { name: /Save preferences/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Retry/i })).toBeDefined();
  });

  it('redirects authenticated users away from /sign-in to dashboard', async () => {
    window.history.pushState({}, '', '/sign-in');
    mockUseSession.mockReturnValue(authenticatedSession);

    render(<App />);

    expect(await screen.findByText('What would you like to teach the world today?')).toBeDefined();
  });
});
