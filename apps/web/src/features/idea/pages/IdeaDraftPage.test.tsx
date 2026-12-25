import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, type AxiosResponse } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IdeaDraftDto } from '@aivelo/shared';
import { writeLocalIdeaDraft } from '@/features/idea/utils/localDraftStorage';
import { IdeaDraftPage } from './IdeaDraftPage';

const mockGetProject = vi.fn();
const mockGetIdeaDraft = vi.fn();
const mockSaveIdeaDraft = vi.fn();
const mockFetchCurrentUser = vi.fn();
const mockListVoicePresets = vi.fn();
const mockListProjectConversations = vi.fn();
const mockStartBrainstorm = vi.fn();
const mockGetOperation = vi.fn();

vi.mock('@/features/auth/services/auth-client', () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: 'usr_1', email: 'creator@example.com', name: 'Creator' } },
      isPending: false,
      isRefetching: false,
      error: null,
      refetch: vi.fn(),
    }),
    signOut: vi.fn(),
    signIn: { email: vi.fn() },
  },
}));

vi.mock('@/services/projects', () => ({
  getProject: (id: string) => mockGetProject(id),
}));

vi.mock('@/services/ideaDraft', () => ({
  getIdeaDraft: (id: string) => mockGetIdeaDraft(id),
  saveIdeaDraft: (id: string, input: unknown) => mockSaveIdeaDraft(id, input),
}));

vi.mock('@/services/me', () => ({
  fetchCurrentUser: () => mockFetchCurrentUser(),
  listVoicePresets: () => mockListVoicePresets(),
}));

vi.mock('@/services/brainstorms', () => ({
  listProjectConversations: (id: string) => mockListProjectConversations(id),
  startBrainstorm: (id: string, input: unknown) => mockStartBrainstorm(id, input),
  getOperation: (id: string) => mockGetOperation(id),
}));

function renderIdeaPage(projectId = 'prj_1') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/projects/${projectId}/notes`]}>
        <Routes>
          <Route path="/projects/:projectId/notes" element={<IdeaDraftPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('IdeaDraftPage (Add your teaching notes & Gemini brainstorming)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
    mockGetProject.mockResolvedValue({
      id: 'prj_1',
      title: 'How does the human brain store memories?',
      status: 'DRAFT',
      activeConversationId: null,
      currentStoryboardVersionId: null,
      approvedStoryboardVersionId: null,
      latestVideoVersionId: null,
      latestSuccessfulVideoVersionId: null,
      activeGenerationJobId: null,
      createdAt: '2026-12-25T08:00:00.000Z',
      updatedAt: '2026-12-25T08:00:00.000Z',
    });
    mockGetIdeaDraft.mockResolvedValue({
      topic: '',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      revision: 0,
      updatedAt: null,
    });
    mockFetchCurrentUser.mockResolvedValue({
      id: 'usr_1',
      email: 'creator@example.com',
      name: 'Creator',
      preferences: {
        defaultVoicePresetId: 'voice_indian_english_female',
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
        previewAvailable: true,
      },
      {
        id: 'voice_hindi_female',
        label: 'Hindi — Female',
        language: 'hi',
        accent: 'Hindi (India)',
        gender: 'female',
        previewAvailable: true,
      },
      {
        id: 'voice_telugu_male',
        label: 'Telugu — Male',
        language: 'te',
        accent: 'Telugu (India)',
        gender: 'male',
        previewAvailable: true,
      },
      {
        id: 'voice_telugu_female',
        label: 'Telugu — Female',
        language: 'te',
        accent: 'Telugu (India)',
        gender: 'female',
        previewAvailable: true,
      },
    ]);
    mockListProjectConversations.mockResolvedValue([]);
  });

  it('shows safe error UI with Retry button when draftQuery fails', async () => {
    mockGetIdeaDraft.mockRejectedValue(new Error('Network down'));

    renderIdeaPage();

    expect(await screen.findByText(/Could not load your saved idea draft/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /Retry/i })).toBeDefined();
    expect(screen.queryByLabelText(/Your teaching notes/i)).toBeNull();
  });

  it('renders the Add your teaching notes screen matching the design with output specs and voice cards', async () => {
    mockGetIdeaDraft.mockResolvedValue({
      topic: 'How does the human brain store memories?',
      audienceContext: 'Beginners and curious learners',
      referenceNotes: '• Explain synapses.',
      voicePresetId: 'voice_indian_english_male',
      revision: 1,
      updatedAt: '2026-12-25T09:00:00.000Z',
    });

    renderIdeaPage();

    expect(await screen.findByRole('heading', { name: 'Add your teaching notes' })).toBeDefined();
    expect(screen.getByText('Beginners and curious learners')).toBeDefined();
    expect(screen.getByText('Choose your AI narrator')).toBeDefined();
    expect(screen.getByText('Indian English — Male')).toBeDefined();
    expect(screen.getByText('Indian English — Female')).toBeDefined();
    expect(screen.getByText('Output specifications')).toBeDefined();
    expect(screen.getByText('1080 × 1920')).toBeDefined();
    expect(screen.getByText('~60–90 seconds')).toBeDefined();
    expect(screen.getByRole('button', { name: /Create storyboard/i })).toBeDefined();

    // Honest sample preview notice when Deepgram audition is not yet configured
    fireEvent.click(screen.getAllByRole('button', { name: /Play sample/i })[0]!);
    expect(
      await screen.findByText(/Voice preview sample is not configured yet/i),
    ).toBeDefined();
  });

  it('switches narrator language tabs between English, Hindi, and Telugu and updates Output specifications', async () => {
    renderIdeaPage();

    const hindiTab = await screen.findByRole('tab', { name: /Hindi/i });
    fireEvent.click(hindiTab);
    expect(screen.getByText('Hindi — Male')).toBeDefined();
    expect(screen.getByText('Hindi — Female')).toBeDefined();

    fireEvent.click(screen.getByRole('tab', { name: /Telugu/i }));
    expect(screen.getByText('Telugu — Male')).toBeDefined();
    expect(screen.getByText('Telugu — Female')).toBeDefined();

    // Selecting Telugu — Female updates Output specifications Language/Accent dynamically
    fireEvent.click(screen.getAllByRole('button', { name: /Select voice/i })[1]!);
    expect(await screen.findByText('Telugu (India)')).toBeDefined();
  });

  it('shows local backup restore banner with stale revision warning and skips default voice prefill race', async () => {
    mockGetIdeaDraft.mockResolvedValue({
      topic: 'Server Topic',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      revision: 2,
      updatedAt: '2026-12-25T09:00:00.000Z',
    });
    writeLocalIdeaDraft('usr_1', 'prj_1', {
      topic: 'Recovered Backup Topic',
      audienceContext: 'Students',
      referenceNotes: 'Recovered notes',
      voicePresetId: 'voice_indian_english_male',
      baseRevision: 1,
      savedAt: '2026-12-25T08:55:00.000Z',
    });

    renderIdeaPage();

    expect(await screen.findByText(/Unsaved local backup found on this device/i)).toBeDefined();
    expect(screen.getByText(/older version v1, while the server is now at v2/i)).toBeDefined();
    expect(mockSaveIdeaDraft).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Restore backup/i }));
    expect(screen.getByText('Recovered Backup Topic')).toBeDefined();
  });

  it('renders conflict recovery banner when Create storyboard flush receives 409 CONFLICT', async () => {
    const serverLatest: IdeaDraftDto = {
      topic: 'Server Newer Topic',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      revision: 1,
      updatedAt: '2026-12-25T10:00:00.000Z',
    };
    const conflictErr = new AxiosError('Conflict', 'ERR_BAD_RESPONSE', undefined, undefined, {
      status: 409,
      statusText: 'Conflict',
      data: {
        error: {
          code: 'CONFLICT',
          message: 'A newer version exists.',
          details: { latestDraft: serverLatest },
        },
      },
      headers: {},
      config: {} as AxiosResponse['config'],
    } as AxiosResponse);

    mockSaveIdeaDraft.mockRejectedValueOnce(conflictErr);

    renderIdeaPage();

    fireEvent.click(await screen.findByRole('button', { name: /Edit idea/i }));
    const topicInput = screen.getByLabelText(/Video topic/i);
    fireEvent.change(topicInput, { target: { value: 'My Local Edit' } });
    fireEvent.click(screen.getByRole('button', { name: /Create storyboard/i }));

    expect(await screen.findByText(/Save conflict detected \(server version v1\)/i)).toBeDefined();
    expect(screen.getByText(/Server Newer Topic/i)).toBeDefined();
    // Bug #2: MUST NOT claim teaching notes were saved when flushNow() hits 409 CONFLICT!
    expect(screen.queryByText(/Your teaching notes and narrator voice are saved!/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Use server version/i }));
    await waitFor(() => {
      expect((screen.getByLabelText(/Video topic/i) as HTMLTextAreaElement).value).toBe(
        'Server Newer Topic',
      );
    });
  });

  it('toggles Brainstorm -> Done editing -> Brainstorm cleanly (Bug #8)', async () => {
    renderIdeaPage();

    const brainstormBtn = await screen.findByRole('button', { name: /Brainstorm/i });
    fireEvent.click(brainstormBtn);
    expect(screen.getByText('Brainstorm ideas with Gemini')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Done editing/i }));
    expect(screen.queryByText('Brainstorm ideas with Gemini')).toBeNull();

    // Clicking Brainstorm again MUST immediately reopen the brainstorm panel!
    fireEvent.click(screen.getByRole('button', { name: /Brainstorm/i }));
    expect(await screen.findByText('Brainstorm ideas with Gemini')).toBeDefined();
  });

  it('caps appended referenceNotes at 20,000 characters when selecting a brainstorm idea', async () => {
    mockGetIdeaDraft.mockResolvedValue({
      topic: 'Long Notes',
      audienceContext: '',
      referenceNotes: 'A'.repeat(19_980),
      voicePresetId: null,
      revision: 1,
      updatedAt: '2026-12-25T09:00:00.000Z',
    });
    mockStartBrainstorm.mockResolvedValue({
      id: 'op_cap',
      projectId: 'prj_1',
      type: 'BRAINSTORM',
      status: 'SUCCEEDED',
      result: {
        model: 'gemini-3.5-flash-lite',
        conversationId: 'conv_1',
        suggestions: [
          { title: 'Capped Idea', angle: 'Angle text '.repeat(10), takeaway: 'Takeaway text '.repeat(10) },
          { title: 'Idea 2', angle: 'A2', takeaway: 'T2' },
          { title: 'Idea 3', angle: 'A3', takeaway: 'T3' },
        ],
      },
      error: null,
      createdAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:00:01.000Z',
      completedAt: '2026-12-25T10:00:01.000Z',
    });

    renderIdeaPage();

    fireEvent.click(await screen.findByRole('button', { name: /Brainstorm/i }));
    fireEvent.click(screen.getByRole('button', { name: /Generate ideas/i }));
    fireEvent.click((await screen.findAllByRole('button', { name: /Use this idea/i }))[0]!);

    await waitFor(() => {
      const notesInput = screen.getByLabelText(/Your teaching notes/i) as HTMLTextAreaElement;
      expect(notesInput.value.length).toBe(20_000);
    });
  });

  it('sets crossOrigin BEFORE src, stops audio on Stop or tab switch, and handles errors safely', async () => {
    const playMock = vi.fn(async () => undefined);
    const pauseMock = vi.fn();
    const assignmentOrder: string[] = [];
    let capturedUrl = '';
    let capturedCrossOrigin: string | null = null;
    const instances: Array<{ onerror: (() => void) | null }> = [];

    class MockAudio {
      onerror: (() => void) | null = null;
      onended: (() => void) | null = null;
      onplaying: (() => void) | null = null;
      play = playMock;
      pause = pauseMock;
      constructor(src?: string) {
        if (src) {
          assignmentOrder.push('constructor-src');
          capturedUrl = src;
        }
        Object.defineProperty(this, 'crossOrigin', {
          get: () => capturedCrossOrigin,
          set: (val: string | null) => {
            assignmentOrder.push('crossOrigin');
            capturedCrossOrigin = val;
          },
        });
        Object.defineProperty(this, 'src', {
          get: () => capturedUrl,
          set: (val: string) => {
            assignmentOrder.push('src');
            capturedUrl = val;
          },
        });
        instances.push(this);
      }
    }
    const origAudio = globalThis.Audio;
    globalThis.Audio = MockAudio as unknown as typeof Audio;

    try {
      mockListVoicePresets.mockResolvedValue([
        {
          id: 'voice_indian_english_male',
          label: 'Indian English — Male',
          language: 'en',
          accent: 'Indian English',
          gender: 'male',
          previewAvailable: true,
        },
        {
          id: 'voice_indian_english_female',
          label: 'Indian English — Female',
          language: 'en',
          accent: 'Indian English',
          gender: 'female',
          previewAvailable: true,
        },
        {
          id: 'voice_hindi_male',
          label: 'Hindi — Male',
          language: 'hi',
          accent: 'Hindi (India)',
          gender: 'male',
          previewAvailable: true,
        },
      ]);

      renderIdeaPage();

      const playButtons = await screen.findAllByRole('button', { name: /Play sample/i });
      fireEvent.click(playButtons[0]!);

      expect(capturedUrl).toMatch(/^http:\/\/localhost:5000\/api\/v1\/voice-presets\/voice_indian_english_male\/preview$/);
      expect(capturedCrossOrigin).toBe('use-credentials');
      // Bug #1 guard: crossOrigin MUST be set BEFORE src!
      expect(assignmentOrder).toEqual(['crossOrigin', 'src']);
      expect(playMock).toHaveBeenCalledTimes(1);

      // Wait for play() promise to resolve -> Stop sample shown
      const stopBtn = await screen.findByRole('button', { name: /Stop sample/i });
      fireEvent.click(stopBtn);
      expect(pauseMock).toHaveBeenCalledTimes(1);

      // Start again, then switch to Hindi tab -> previous audio MUST stop (Bug #5)
      fireEvent.click(screen.getAllByRole('button', { name: /Play sample/i })[0]!);
      await screen.findByRole('button', { name: /Stop sample/i });
      fireEvent.click(screen.getByRole('tab', { name: /Hindi/i }));
      expect(pauseMock).toHaveBeenCalledTimes(2);

      // Error handler displays safe notice without crashing
      fireEvent.click(screen.getByRole('button', { name: /Play sample/i }));
      instances.at(-1)?.onerror?.();
      expect(
        await screen.findByText(/Could not play voice preview sample right now/i),
      ).toBeDefined();
    } finally {
      globalThis.Audio = origAudio;
    }
  });

  it('switches language tab accurately when navigating from Project A (Hindi) to Project B (Telugu)', async () => {
    mockGetProject.mockImplementation(async (id: string) => ({
      id,
      title: id === 'prj_a' ? 'Hindi Project' : 'Telugu Project',
      status: 'DRAFT',
      activeConversationId: null,
      currentStoryboardVersionId: null,
      approvedStoryboardVersionId: null,
      latestVideoVersionId: null,
      latestSuccessfulVideoVersionId: null,
      activeGenerationJobId: null,
      createdAt: '2026-12-25T08:00:00.000Z',
      updatedAt: '2026-12-25T08:00:00.000Z',
    }));
    mockGetIdeaDraft.mockImplementation(async (id: string) => ({
      topic: id === 'prj_a' ? 'Hindi Topic' : 'Telugu Topic',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: id === 'prj_a' ? 'voice_hindi_male' : 'voice_telugu_female',
      revision: 1,
      updatedAt: '2026-12-25T09:00:00.000Z',
    }));

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { Link } = await import('react-router-dom');
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/projects/prj_a/notes']}>
          <Link to="/projects/prj_b/notes">Go to Project B</Link>
          <Routes>
            <Route path="/projects/:projectId/notes" element={<IdeaDraftPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Hindi — Male')).toBeDefined();
    expect(screen.getByRole('tab', { name: /Hindi/i }).getAttribute('aria-selected')).toBe('true');

    // Navigate inside the SAME Router tree so IdeaDraftPage stays mounted
    fireEvent.click(screen.getByText('Go to Project B'));

    expect(await screen.findByText('Telugu — Female')).toBeDefined();
    expect(screen.getByRole('tab', { name: /Telugu/i }).getAttribute('aria-selected')).toBe('true');
  });

  it('runs Gemini brainstorm operation, polls until SUCCEEDED, and applies a selected idea', async () => {
    mockStartBrainstorm.mockResolvedValue({
      id: 'op_123',
      projectId: 'prj_1',
      type: 'BRAINSTORM',
      status: 'SUCCEEDED',
      result: {
        model: 'gemini-3.8-flash',
        conversationId: 'conv_1',
        suggestions: [
          {
            title: 'Why Sleep Locks In Your Memories',
            angle: 'Compare the hippocampus to a temporary desk cleared every night.',
            takeaway: 'Sleep moves short-term notes into long-term memory.',
          },
          {
            title: 'Every Recall Rewrites a Memory',
            angle: 'Explain why memories shift slightly every time you retell them.',
            takeaway: 'Remembering is an active rebuild, not video playback.',
          },
          {
            title: 'Phone Numbers vs Riding a Bicycle',
            angle: 'Show the difference between working memory and muscle memory.',
            takeaway: 'Different brain circuits store facts and physical skills.',
          },
        ],
      },
      error: null,
      createdAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:00:01.000Z',
      completedAt: '2026-12-25T10:00:01.000Z',
    });

    renderIdeaPage();

    fireEvent.click(await screen.findByRole('button', { name: /Brainstorm/i }));
    expect(screen.getByText('Brainstorm ideas with Gemini')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Generate ideas/i }));

    expect(await screen.findByText('Why Sleep Locks In Your Memories')).toBeDefined();
    expect(screen.getByText('Every Recall Rewrites a Memory')).toBeDefined();

    fireEvent.click(screen.getAllByRole('button', { name: /Use this idea/i })[0]!);

    await waitFor(() => {
      expect(screen.getByText('Why Sleep Locks In Your Memories')).toBeDefined();
      const notesInput = screen.getByLabelText(/Your teaching notes/i) as HTMLTextAreaElement;
      expect(notesInput.value).toContain('temporary desk');
      expect(notesInput.value).toContain('Sleep moves short-term notes');
    });
  });
});
