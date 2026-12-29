import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  InstagramConnectionStatus,
  PublishIntentStatus,
  ScheduleStatus,
  VideoStatus,
} from '@aivelo/shared';
import { PublishPage } from './PublishPage';

const mockGetProject = vi.fn();
const mockListProjectVideos = vi.fn();
const mockGetInstagramConnection = vi.fn();
const mockListProjectPublishIntents = vi.fn();
const mockCreatePublishIntent = vi.fn();
const mockListProjectSchedules = vi.fn();
const mockCreateSchedule = vi.fn();

vi.mock('@/services/projects', () => ({
  getProject: (id: string) => mockGetProject(id),
}));
vi.mock('@/services/videos', () => ({
  listProjectVideos: (id: string) => mockListProjectVideos(id),
}));
vi.mock('@/services/instagram', () => ({
  getInstagramConnection: () => mockGetInstagramConnection(),
}));
vi.mock('@/services/publishing', () => ({
  listProjectPublishIntents: (id: string) => mockListProjectPublishIntents(id),
  createPublishIntent: (...args: unknown[]) => mockCreatePublishIntent(...args),
}));
vi.mock('@/services/scheduling', () => ({
  listProjectSchedules: (id: string) => mockListProjectSchedules(id),
  createSchedule: (...args: unknown[]) => mockCreateSchedule(...args),
}));

function renderPublishPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/projects/prj_1/publish']}>
        <Routes>
          <Route path="/projects/:projectId/publish" element={<PublishPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PublishPage (Step 4 — Immediate Instagram Publishing)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetProject.mockResolvedValue({
      id: 'prj_1',
      title: 'Binary Search Reel',
      status: 'READY',
    });
    mockListProjectVideos.mockResolvedValue([
      {
        id: 'vid_1',
        version: 1,
        status: VideoStatus.APPROVED,
        outputValidated: true,
        durationSeconds: 72,
        width: 1080,
        height: 1920,
        sha256Checksum: 'a'.repeat(64),
      },
    ]);
    mockGetInstagramConnection.mockResolvedValue({
      id: 'ig_1',
      status: InstagramConnectionStatus.CONNECTED,
      igUserId: '17841406743057245',
      igUsername: 'rana_hardhik3',
      accountType: 'BUSINESS',
      pageName: 'Rana Kunarapu',
      eligibleForPublishing: true,
    });
    mockListProjectSchedules.mockResolvedValue([]);
  });

  it('opens confirmation modal and submits publish intent, then displays permalink', async () => {
    mockListProjectPublishIntents
      .mockResolvedValueOnce([])
      .mockResolvedValue([
        {
          id: 'pub_1',
          projectId: 'prj_1',
          videoVersionId: 'vid_1',
          videoAssetId: 'ast_1',
          videoSha256: 'a'.repeat(64),
          instagramConnectionId: 'ig_1',
          igUserId: '17841406743057245',
          igUsername: 'rana_hardhik3',
          caption: 'Binary Search Reel',
          status: PublishIntentStatus.PUBLISHED,
          igContainerId: 'ctr_1',
          igMediaId: 'media_1',
          permalink: 'https://www.instagram.com/reel/XYZ/',
          error: null,
          publishedAt: '2026-12-29T04:00:00.000Z',
          createdAt: '2026-12-29T03:59:00.000Z',
          updatedAt: '2026-12-29T04:00:00.000Z',
        },
      ]);
    mockCreatePublishIntent.mockResolvedValueOnce({ id: 'pub_1' });

    renderPublishPage();

    expect(await screen.findByText('@rana_hardhik3')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Post now/i }));
    expect(screen.getByRole('dialog')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Confirm & Post now/i }));

    await waitFor(() => {
      expect(mockCreatePublishIntent).toHaveBeenCalledWith('prj_1', {
        videoVersionId: 'vid_1',
        caption: 'Binary Search Reel',
      });
    });

    expect(await screen.findByText('Published to Instagram!')).toBeDefined();
    expect(screen.getByRole('link', { name: /View on Instagram/i })).toBeDefined();
  });

  it('disables Post now on OUTCOME_UNKNOWN', async () => {
    mockListProjectPublishIntents.mockResolvedValueOnce([
      {
        id: 'pub_u',
        projectId: 'prj_1',
        videoVersionId: 'vid_1',
        videoAssetId: 'ast_1',
        videoSha256: 'a'.repeat(64),
        instagramConnectionId: 'ig_1',
        igUserId: '17841406743057245',
        igUsername: 'rana_hardhik3',
        caption: 'Binary Search Reel',
        status: PublishIntentStatus.OUTCOME_UNKNOWN,
        igContainerId: 'ctr_1',
        igMediaId: null,
        permalink: null,
        error: { code: 'OUTCOME_UNKNOWN', message: 'Check Instagram first', retryable: false },
        publishedAt: null,
        createdAt: '2026-12-29T03:59:00.000Z',
        updatedAt: '2026-12-29T04:00:00.000Z',
      },
    ]);
    renderPublishPage();
    expect(await screen.findByText(/outcome uncertain/i)).toBeDefined();
    expect((screen.getByRole('button', { name: /Post now/i }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('shows error card with Retry when videos query fails', async () => {
    mockListProjectVideos.mockRejectedValueOnce(new Error('Network down'));
    mockListProjectPublishIntents.mockResolvedValueOnce([]);
    renderPublishPage();
    expect(await screen.findByText(/Could not load publishing details/i)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDefined();
  });

  it('closes confirmation modal on Escape key', async () => {
    mockListProjectPublishIntents.mockResolvedValueOnce([]);
    renderPublishPage();
    fireEvent.click(await screen.findByRole('button', { name: /Post now/i }));
    expect(screen.getByRole('dialog')).toBeDefined();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('blocks Post now and Schedule for later when an OUTCOME_UNKNOWN schedule exists', async () => {
    mockListProjectPublishIntents.mockResolvedValueOnce([]);
    mockListProjectSchedules.mockResolvedValueOnce([
      {
        id: 'sched_u',
        projectId: 'prj_1',
        videoVersionId: 'vid_1',
        videoAssetId: 'ast_1',
        videoSha256: 'a'.repeat(64),
        instagramConnectionId: 'ig_1',
        igUserId: '17841406743057245',
        igUsername: 'rana_hardhik3',
        caption: 'Uncertain schedule',
        scheduledAt: '2026-12-29T12:00:00.000Z',
        timezone: 'Asia/Kolkata',
        status: ScheduleStatus.OUTCOME_UNKNOWN,
        igContainerId: null,
        igMediaId: null,
        permalink: null,
        pausedReason: null,
        error: null,
        publishedAt: null,
        cancelledAt: null,
        createdAt: '2026-12-29T10:00:00.000Z',
        updatedAt: '2026-12-29T12:00:00.000Z',
      },
    ]);
    renderPublishPage();
    expect(await screen.findByText(/previous schedule has an uncertain outcome/i)).toBeDefined();
    expect((screen.getByRole('button', { name: /Post now/i }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (screen.getByRole('button', { name: /Schedule for later/i }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('shows error card with Retry when schedules query fails', async () => {
    mockListProjectPublishIntents.mockResolvedValueOnce([]);
    mockListProjectSchedules.mockRejectedValueOnce(new Error('Schedules down'));
    renderPublishPage();
    expect(await screen.findByText(/Could not load publishing details/i)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDefined();
  });
});
