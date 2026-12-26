import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { StoryboardStatus, VisualPattern, type StoryboardVersionDto } from '@aivelo/shared';
import { StoryboardPage } from './StoryboardPage';

const mockGetProject = vi.fn();
const mockGetIdeaDraft = vi.fn();
const mockListStoryboardVersions = vi.fn();
const mockCreateStoryboard = vi.fn();
const mockUpdateStoryboardDraft = vi.fn();
const mockRequestStoryboardRevision = vi.fn();
const mockApproveStoryboardVersion = vi.fn();
const mockStartGenerationJob = vi.fn();
const mockGetOperation = vi.fn();

vi.mock('@/services/projects', () => ({
  getProject: (id: string) => mockGetProject(id),
}));
vi.mock('@/services/ideaDraft', () => ({
  getIdeaDraft: (id: string) => mockGetIdeaDraft(id),
}));
vi.mock('@/services/brainstorms', () => ({
  getOperation: (id: string) => mockGetOperation(id),
}));
vi.mock('@/services/generation', () => ({
  startGenerationJob: (...args: unknown[]) => mockStartGenerationJob(...args),
}));
vi.mock('@/services/storyboards', () => ({
  listStoryboardVersions: (id: string) => mockListStoryboardVersions(id),
  createStoryboard: (...args: unknown[]) => mockCreateStoryboard(...args),
  updateStoryboardDraft: (...args: unknown[]) => mockUpdateStoryboardDraft(...args),
  requestStoryboardRevision: (...args: unknown[]) => mockRequestStoryboardRevision(...args),
  approveStoryboardVersion: (...args: unknown[]) => mockApproveStoryboardVersion(...args),
}));

const SAMPLE_VERSION: StoryboardVersionDto = {
  id: 'sbv_1',
  projectId: 'prj_1',
  version: 1,
  parentVersionId: null,
  status: StoryboardStatus.DRAFT,
  revision: 1,
  title: 'How Does Your Brain Store Memories?',
  audience: 'Beginners and curious learners',
  learningObjective: 'Understand how the brain encodes, stores, and retrieves memories.',
  estimatedDurationSeconds: 72,
  totalWords: 45,
  voicePresetId: 'voice_indian_english_female',
  language: 'en',
  changeSummary: 'Initial AI storyboard',
  model: 'gemini-3.5-flash-lite',
  approvedAt: null,
  createdAt: '2026-12-25T10:00:00.000Z',
  updatedAt: '2026-12-25T10:00:00.000Z',
  scenes: [
    {
      sceneId: 'scene_01',
      order: 1,
      heading: 'The Mystery of Memory',
      narration: 'Have you ever wondered how your brain remembers a name or song?',
      estimatedDurationSeconds: 18,
      visual: { pattern: 'TITLE_HOOK', description: 'Brain illustration.', parameters: {} },
      animationCues: ['Icons fade in.'],
    },
    {
      sceneId: 'scene_02',
      order: 2,
      heading: 'Meet Your Neurons',
      narration: 'Billions of nerve cells called neurons communicate through synapses.',
      estimatedDurationSeconds: 18,
      visual: { pattern: 'LABELED_DIAGRAM', description: 'Neuron diagram.', parameters: {} },
      animationCues: ['Signal pulses along axon.'],
    },
    {
      sceneId: 'scene_03',
      order: 3,
      heading: 'Short-Term vs Long-Term',
      narration: 'Sleep helps turn fragile short-term memories into lasting knowledge.',
      estimatedDurationSeconds: 18,
      visual: { pattern: 'COMPARISON', description: 'Two-box comparison.', parameters: {} },
      animationCues: ['Arrow moves right.'],
    },
    {
      sceneId: 'scene_04',
      order: 4,
      heading: 'The Big Takeaway',
      narration: 'Every time you recall a memory, your brain reshapes it slightly.',
      estimatedDurationSeconds: 18,
      visual: { pattern: 'TAKEAWAY', description: 'Connected network takeaway.', parameters: {} },
      animationCues: ['Nodes pulse gently.'],
    },
  ],
};

function renderPage(initialEntry = '/projects/prj_1/storyboard') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/projects/:projectId/storyboard" element={<StoryboardPage />} />
          <Route path="/projects/:projectId/generation" element={<div>Generation Screen Loaded</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('StoryboardPage (Review your storyboard)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    mockGetProject.mockResolvedValue({
      id: 'prj_1',
      title: 'How Does the Human Brain Store Memories?',
      status: 'DRAFT',
    });
    mockGetIdeaDraft.mockResolvedValue({
      topic: 'How Does the Human Brain Store Memories?',
      audienceContext: 'Beginners and curious learners',
      referenceNotes: 'Explain synapses.',
      voicePresetId: 'voice_indian_english_female',
      revision: 1,
      updatedAt: '2026-12-25T10:00:00.000Z',
    });
    mockListStoryboardVersions.mockResolvedValue([SAMPLE_VERSION]);
  });

  it('renders Review your storyboard screen with metadata, scenes, summary, Refine with AI, and Version History', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Review your storyboard' })).toBeDefined();
    expect(await screen.findByText('How Does Your Brain Store Memories?')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'The Mystery of Memory' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Meet Your Neurons' })).toBeDefined();
    expect(screen.getByText('Storyboard Summary')).toBeDefined();
    expect(screen.getByText('Refine with AI')).toBeDefined();
    expect(screen.getByText('Version History')).toBeDefined();
    expect(screen.getByText('Read complete narration')).toBeDefined();

    // Expand full narration accordion
    fireEvent.click(screen.getByRole('button', { name: /Read complete narration/i }));
    expect(screen.getByText('[Scene 1]')).toBeDefined();

    // Collapse all toggles cleanly
    fireEvent.click(screen.getByRole('button', { name: /Collapse all/i }));
    expect(screen.getByRole('button', { name: /Expand all/i })).toBeDefined();
  });

  it('approves draft storyboard, starts generation job, and navigates to /generation', async () => {
    mockApproveStoryboardVersion.mockResolvedValueOnce({
      ...SAMPLE_VERSION,
      status: StoryboardStatus.APPROVED,
      approvedAt: '2026-12-25T11:00:00.000Z',
    });
    mockStartGenerationJob.mockResolvedValueOnce({
      id: 'job_1',
      projectId: 'prj_1',
      storyboardVersionId: 'sbv_1',
    });

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Approve & Generate Video/i }));

    await waitFor(() => {
      expect(mockApproveStoryboardVersion).toHaveBeenCalledWith('prj_1', 'sbv_1', {
        approved: true,
        expectedRevision: 1,
      });
      expect(mockStartGenerationJob).toHaveBeenCalledWith('prj_1', {
        storyboardVersionId: 'sbv_1',
      });
      expect(screen.getByText('Generation Screen Loaded')).toBeDefined();
    });
  });

  it('renders content-aware 9:16 diagrams instead of generic boilerplate labels', async () => {
    mockListStoryboardVersions.mockResolvedValue([
      {
        ...SAMPLE_VERSION,
        scenes: [
          {
            sceneId: 's1',
            order: 1,
            heading: 'Why is my code suddenly lagging?',
            narration: 'Your app ran smoothly with ten users, then slowed down with ten thousand.',
            estimatedDurationSeconds: 10,
            visual: { pattern: 'TITLE_HOOK', description: 'App slows down as data grows.', parameters: {} },
            animationCues: ['Headline fades in smoothly.'],
          },
          {
            sceneId: 's2',
            order: 2,
            heading: 'Comparing O(1) versus O(N)',
            narration: 'Constant time stays instant while linear time grows with input size.',
            estimatedDurationSeconds: 12,
            visual: { pattern: 'COMPARISON', description: 'Direct lookup stays fast. Full scan checks every item.', parameters: {} },
            animationCues: ['Compare side by side.'],
          },
          {
            sceneId: 's3',
            order: 3,
            heading: 'Growth Rate Chart',
            narration: 'Compare O(1), O(log n), O(n), and O(n^2) as input size increases.',
            estimatedDurationSeconds: 12,
            visual: { pattern: 'CHART', description: 'Bar chart comparing Big-O growth rates.', parameters: {} },
            animationCues: ['Bars grow left to right.'],
          },
        ],
      },
    ]);

    renderPage();

    expect(await screen.findAllByText('9:16 Vertical Layout')).toHaveLength(3);
    expect(screen.queryByText(/16:9 Vector Canvas/i)).toBeNull();
    expect(screen.queryByText('Concept A')).toBeNull();
    expect(screen.queryByText('Temporary')).toBeNull();
    expect(screen.getAllByText('O(1)').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('O(N)')).toBeDefined();
    expect(screen.getByText('O(log n)')).toBeDefined();
    expect(screen.getByText('O(n)')).toBeDefined();
    expect(screen.getByText('O(n²)')).toBeDefined();
    expect(screen.getByText(/Relative visual scale/i)).toBeDefined();
  });

  it('shows Generate storyboard empty state when no version exists yet', async () => {
    mockListStoryboardVersions.mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText(/Ready to generate your storyboard/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /Generate storyboard/i })).toBeDefined();
  });

  it('shows error card with Retry instead of empty state when versionsQuery fails', async () => {
    mockListStoryboardVersions.mockRejectedValueOnce(new Error('Network down'));
    renderPage();

    expect(await screen.findByText(/Could not load storyboard versions right now/i)).toBeDefined();
    expect(screen.queryByText(/Ready to generate your storyboard/i)).toBeNull();

    mockListStoryboardVersions.mockResolvedValueOnce([SAMPLE_VERSION]);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('How Does Your Brain Store Memories?')).toBeDefined();
  });

  it('allows typing two-digit durations and semicolon-separated animation cues cleanly in SceneCard', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit Scene 1' }));
    const durationInput = screen.getByLabelText('Duration (sec)') as HTMLInputElement;
    fireEvent.change(durationInput, { target: { value: '' } });
    expect(durationInput.value).toBe('');
    fireEvent.change(durationInput, { target: { value: '1' } });
    expect(durationInput.value).toBe('1');
    fireEvent.change(durationInput, { target: { value: '15' } });
    expect(durationInput.value).toBe('15');
    fireEvent.blur(durationInput);
    expect(durationInput.value).toBe('15');

    // Out-of-range duration clamps only on blur
    fireEvent.change(durationInput, { target: { value: '99' } });
    expect(durationInput.value).toBe('99');
    fireEvent.blur(durationInput);
    expect(durationInput.value).toBe('30');

    const cuesInput = screen.getByLabelText('Animation description') as HTMLInputElement;
    fireEvent.change(cuesInput, { target: { value: 'Icons fade in; ' } });
    expect(cuesInput.value).toBe('Icons fade in; ');
    fireEvent.change(cuesInput, { target: { value: 'Icons fade in; Slide up' } });
    expect(cuesInput.value).toBe('Icons fade in; Slide up');
  });

  it('flushes unsaved edits before requesting AI revision or switching versions', async () => {
    const v2: StoryboardVersionDto = {
      ...SAMPLE_VERSION,
      id: 'sbv_2',
      version: 2,
      changeSummary: 'Revised hook',
    };
    mockListStoryboardVersions.mockResolvedValue([SAMPLE_VERSION, v2]);
    mockUpdateStoryboardDraft.mockResolvedValue({
      ...SAMPLE_VERSION,
      title: 'Edited Title',
      revision: 2,
    });
    mockRequestStoryboardRevision.mockResolvedValue({
      id: 'op_rev_1',
      projectId: 'prj_1',
      type: 'STORYBOARD_REVISION',
      status: 'QUEUED',
      result: null,
      error: null,
      createdAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:00:00.000Z',
      completedAt: null,
    });

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit video title' }));
    const titleInput = screen.getByDisplayValue('How Does Your Brain Store Memories?');
    fireEvent.change(titleInput, { target: { value: 'Edited Title' } });

    // Trigger Refine with AI chip while dirty -> must save draft first
    fireEvent.click(screen.getByRole('button', { name: 'Explain this more simply' }));

    await waitFor(() => {
      expect(mockUpdateStoryboardDraft).toHaveBeenCalledTimes(1);
      expect(mockRequestStoryboardRevision).toHaveBeenCalledTimes(1);
    });
    expect(mockUpdateStoryboardDraft.mock.invocationCallOrder[0]!).toBeLessThan(
      mockRequestStoryboardRevision.mock.invocationCallOrder[0]!,
    );
  });

  it('shows Reload latest recovery action on 409 CONFLICT during save', async () => {
    const conflictErr = new axios.AxiosError('Conflict');
    Object.assign(conflictErr, {
      response: {
        status: 409,
        data: { error: { message: 'A newer draft revision exists. Reload to avoid overwriting changes.' } },
      },
    });
    mockUpdateStoryboardDraft.mockRejectedValueOnce(conflictErr);

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit video title' }));
    fireEvent.change(screen.getByDisplayValue('How Does Your Brain Store Memories?'), {
      target: { value: 'Conflicting Title' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByText(/A newer draft revision exists/i)).toBeDefined();
    const reloadBtn = screen.getByRole('button', { name: 'Reload latest' });

    mockListStoryboardVersions.mockResolvedValueOnce([
      { ...SAMPLE_VERSION, title: 'Server Latest Title', revision: 2 },
    ]);
    fireEvent.click(reloadBtn);

    expect(await screen.findByText('Server Latest Title')).toBeDefined();
  });

  it('flushes unsaved edits when switching storyboard versions', async () => {
    const v2: StoryboardVersionDto = {
      ...SAMPLE_VERSION,
      id: 'sbv_2',
      version: 2,
      title: 'Version Two Title',
      changeSummary: 'Second draft',
    };
    mockListStoryboardVersions.mockResolvedValue([SAMPLE_VERSION, v2]);
    mockUpdateStoryboardDraft.mockResolvedValueOnce({
      ...SAMPLE_VERSION,
      title: 'Saved Before Switch',
      revision: 2,
    });

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit video title' }));
    fireEvent.change(screen.getByDisplayValue('How Does Your Brain Store Memories?'), {
      target: { value: 'Saved Before Switch' },
    });
    fireEvent.change(screen.getByLabelText('Select storyboard version'), {
      target: { value: 'sbv_2' },
    });

    await waitFor(() => {
      expect(mockUpdateStoryboardDraft).toHaveBeenCalledWith(
        'prj_1',
        'sbv_1',
        expect.objectContaining({ expectedRevision: 1, title: 'Saved Before Switch' }),
      );
      expect(screen.getByText('Version Two Title')).toBeDefined();
    });
  });

  it('closes open SceneCard editing state after approval', async () => {
    mockApproveStoryboardVersion.mockResolvedValueOnce({
      ...SAMPLE_VERSION,
      status: StoryboardStatus.APPROVED,
      approvedAt: '2026-12-25T11:00:00.000Z',
    });

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Scene 1' }));
    expect(screen.getByLabelText('Scene heading')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Approve & Generate Video/i }));
    await waitFor(() => {
      expect(screen.queryByLabelText('Scene heading')).toBeNull();
      expect(screen.getByText('Generation Screen Loaded')).toBeDefined();
    });
  });

  it('renders structured diagram nodes, connections, highlightLabel, and aligned chart values in VisualSchematic', async () => {
    const structuredVersion: StoryboardVersionDto = {
      ...SAMPLE_VERSION,
      scenes: [
        {
          sceneId: 'scene_01',
          order: 1,
          heading: 'Request Lifecycle',
          narration: 'Requests travel cleanly through our API layers.',
          estimatedDurationSeconds: 12,
          visual: {
            pattern: VisualPattern.LABELED_DIAGRAM,
            description: 'Fallback description',
            parameters: {
              diagramType: 'architecture',
              centerNode: 'API Hub',
              nodes: 'Client | Auth Guard | Service Layer',
              connections: 'HTTPS | JWT | RPC',
              highlightLabel: 'Zero-trust flow',
            },
          },
          animationCues: ['Draw branches'],
        },
        {
          sceneId: 'scene_02',
          order: 2,
          heading: 'Lookup Latency',
          narration: 'Compare lookup strategies.',
          estimatedDurationSeconds: 12,
          visual: {
            pattern: VisualPattern.CHART,
            description: 'Fallback chart',
            parameters: {
              chartLabels: 'Linear|Binary|Hash',
              chartValues: '100|N/A|1',
            },
          },
          animationCues: ['Grow bars'],
        },
      ],
    };
    mockListStoryboardVersions.mockResolvedValue([structuredVersion]);

    renderPage();
    expect(await screen.findByText('API Hub')).toBeDefined();
    expect(screen.getByText('Client')).toBeDefined();
    expect(screen.getByText('RPC')).toBeDefined();
    expect(screen.getByText('Zero-trust flow')).toBeDefined();
    expect(screen.getByText('Linear')).toBeDefined();
    expect(screen.getByText('Hash')).toBeDefined();
    expect(screen.queryByText('Binary')).toBeNull();
  });
});
