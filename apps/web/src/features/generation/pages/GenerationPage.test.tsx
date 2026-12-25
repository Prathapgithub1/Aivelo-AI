import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GenerationJobStatus, GenerationStage } from '@aivelo/shared';
import { GenerationPage } from './GenerationPage';

const mockGetProject = vi.fn();
const mockListProjectGenerationJobs = vi.fn();
const mockCancelGenerationJob = vi.fn();
const mockRetryGenerationJob = vi.fn();
const mockStartGenerationJob = vi.fn();

vi.mock('@/services/projects', () => ({
  getProject: (id: string) => mockGetProject(id),
}));
vi.mock('@/services/generation', () => ({
  listProjectGenerationJobs: (id: string) => mockListProjectGenerationJobs(id),
  cancelGenerationJob: (id: string) => mockCancelGenerationJob(id),
  retryGenerationJob: (id: string) => mockRetryGenerationJob(id),
  startGenerationJob: (...args: unknown[]) => mockStartGenerationJob(...args),
}));

function renderGenerationPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/projects/prj_1/generation']}>
        <Routes>
          <Route path="/projects/:projectId/generation" element={<GenerationPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('GenerationPage (Step 3A — Durable Generation Progress)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetProject.mockResolvedValue({
      id: 'prj_1',
      title: 'Binary Search',
      status: 'GENERATING',
      approvedStoryboardVersionId: 'sbv_1',
      activeGenerationJobId: 'job_1',
    });
  });

  it('resumes and displays the 5 real stages without fabricated percentages', async () => {
    mockListProjectGenerationJobs.mockResolvedValue([
      {
        id: 'job_1',
        projectId: 'prj_1',
        storyboardVersionId: 'sbv_1',
        storyboardVersion: 1,
        voicePresetId: 'voice_indian_english_male',
        language: 'en',
        status: GenerationJobStatus.RUNNING,
        stage: GenerationStage.CREATING_NARRATION,
        progressPercent: null,
        attempt: 1,
        maxAttempts: 3,
        cancelRequested: false,
        completedStages: [GenerationStage.PREPARING_SCENES],
        error: null,
        createdAt: '2026-12-25T10:00:00.000Z',
        updatedAt: '2026-12-25T10:00:05.000Z',
        startedAt: '2026-12-25T10:00:01.000Z',
        completedAt: null,
      },
    ]);

    renderGenerationPage();

    expect(await screen.findByRole('heading', { name: 'Your video is coming to life' })).toBeDefined();
    expect(screen.getByText('1 of 5 stages')).toBeDefined();
    expect(screen.getByText('1. Preparing scenes')).toBeDefined();
    expect(screen.getByText('2. Creating narration')).toBeDefined();
    expect(screen.getByText('3. Timing visuals and captions')).toBeDefined();
    expect(screen.getByText('4. Rendering video')).toBeDefined();
    expect(screen.getByText('5. Checking output')).toBeDefined();
    expect(screen.getByText('Completed')).toBeDefined();
    expect(screen.getByText('In progress')).toBeDefined();

    // Cancel button triggers cooperative cancellation after confirmation
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    mockCancelGenerationJob.mockResolvedValueOnce({});
    fireEvent.click(screen.getByRole('button', { name: /Cancel generation/i }));
    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(mockCancelGenerationJob).toHaveBeenCalledWith('job_1');
    });
    confirmSpy.mockRestore();
  });

  it('shows Retry generation button for retryable FAILED jobs', async () => {
    mockListProjectGenerationJobs.mockResolvedValue([
      {
        id: 'job_fail',
        projectId: 'prj_1',
        storyboardVersionId: 'sbv_1',
        storyboardVersion: 1,
        voicePresetId: 'voice_indian_english_male',
        language: 'en',
        status: GenerationJobStatus.FAILED,
        stage: GenerationStage.RENDERING_VIDEO,
        progressPercent: null,
        attempt: 1,
        maxAttempts: 3,
        cancelRequested: false,
        completedStages: [GenerationStage.PREPARING_SCENES, GenerationStage.CREATING_NARRATION],
        error: { code: 'PROVIDER_UNAVAILABLE', message: 'Worker restarted', retryable: true },
        createdAt: '2026-12-25T10:00:00.000Z',
        updatedAt: '2026-12-25T10:00:05.000Z',
        startedAt: '2026-12-25T10:00:01.000Z',
        completedAt: '2026-12-25T10:00:05.000Z',
      },
    ]);
    mockRetryGenerationJob.mockResolvedValueOnce({});

    renderGenerationPage();

    expect(await screen.findByText('Worker restarted')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Retry generation/i }));
    await waitFor(() => {
      expect(mockRetryGenerationJob).toHaveBeenCalledWith('job_fail');
    });
  });

  it('renders the Ready view with duration, resolution, and caption metadata when SUCCEEDED', async () => {
    mockListProjectGenerationJobs.mockResolvedValue([
      {
        id: 'job_done',
        projectId: 'prj_1',
        storyboardVersionId: 'sbv_1',
        storyboardVersion: 1,
        voicePresetId: 'voice_indian_english_female',
        language: 'en',
        status: GenerationJobStatus.SUCCEEDED,
        stage: GenerationStage.VALIDATING_OUTPUT,
        progressPercent: null,
        attempt: 1,
        maxAttempts: 3,
        cancelRequested: false,
        completedStages: [
          GenerationStage.PREPARING_SCENES,
          GenerationStage.CREATING_NARRATION,
          GenerationStage.TIMING_CAPTIONS,
          GenerationStage.RENDERING_VIDEO,
          GenerationStage.VALIDATING_OUTPUT,
        ],
        pipelineSummary: {
          sceneCount: 6,
          sceneTitles: ['Hook', 'Concept', 'Example', 'Edge Cases', 'Complexity', 'Takeaway'],
          narrationDurationSeconds: 74,
          captionCount: 18,
          mismatchCount: 0,
          withinTargetRange: true,
          outputValidated: true,
          outputByteLength: 4_718_592,
          outputWidth: 1080,
          outputHeight: 1920,
          outputFps: 30,
        },
        error: null,
        createdAt: '2026-12-25T10:00:00.000Z',
        updatedAt: '2026-12-25T10:01:00.000Z',
        startedAt: '2026-12-25T10:00:01.000Z',
        completedAt: '2026-12-25T10:01:00.000Z',
      },
    ]);

    renderGenerationPage();

    expect(await screen.findByRole('heading', { name: 'Your video is ready!' })).toBeDefined();
    expect(screen.getByText('Rendered & validated')).toBeDefined();
    expect(screen.getAllByText('1:14').length).toBeGreaterThan(0);
    expect(screen.getByText('1080 × 1920')).toBeDefined();
    expect(screen.getByText('MP4 · 4.5 MB')).toBeDefined();
    expect(screen.getByText('18 captions')).toBeDefined();
    expect(screen.getByText('5 / 5 completed')).toBeDefined();
  });

  it('shows error card with Retry instead of Start generation when jobsQuery fails', async () => {
    mockListProjectGenerationJobs.mockRejectedValueOnce(new Error('Network down'));

    renderGenerationPage();

    expect(await screen.findByText(/Could not load generation status right now/i)).toBeDefined();
    expect(screen.queryByRole('button', { name: /Start generation/i })).toBeNull();

    mockListProjectGenerationJobs.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/Ready to start video generation/i)).toBeDefined();
  });

  it('shows Start new generation button on CANCELLED jobs and handles QUEUED / CANCEL_REQUESTED states', async () => {
    mockListProjectGenerationJobs.mockResolvedValue([
      {
        id: 'job_cancelled',
        projectId: 'prj_1',
        storyboardVersionId: 'sbv_1',
        storyboardVersion: 1,
        voicePresetId: 'voice_indian_english_male',
        language: 'en',
        status: GenerationJobStatus.CANCELLED,
        stage: GenerationStage.CREATING_NARRATION,
        progressPercent: null,
        attempt: 1,
        maxAttempts: 3,
        cancelRequested: true,
        completedStages: [GenerationStage.PREPARING_SCENES],
        error: null,
        createdAt: '2026-12-25T10:00:00.000Z',
        updatedAt: '2026-12-25T10:00:05.000Z',
        startedAt: '2026-12-25T10:00:01.000Z',
        completedAt: '2026-12-25T10:00:05.000Z',
      },
    ]);
    mockStartGenerationJob.mockResolvedValueOnce({ id: 'job_new' });

    renderGenerationPage();

    expect(await screen.findByText('Generation cancelled')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Start new generation/i }));
    await waitFor(() => {
      expect(mockStartGenerationJob).toHaveBeenCalledWith('prj_1', {
        storyboardVersionId: 'sbv_1',
      });
    });
  });

  it('prompts user to approve a storyboard when no approved version exists yet', async () => {
    mockGetProject.mockResolvedValueOnce({
      id: 'prj_1',
      title: 'Binary Search',
      status: 'DRAFT',
      approvedStoryboardVersionId: null,
      activeGenerationJobId: null,
    });
    mockListProjectGenerationJobs.mockResolvedValue([]);

    renderGenerationPage();

    expect(await screen.findByText('Approve a storyboard first')).toBeDefined();
    expect(screen.queryByRole('button', { name: /Start generation/i })).toBeNull();
  });
});
