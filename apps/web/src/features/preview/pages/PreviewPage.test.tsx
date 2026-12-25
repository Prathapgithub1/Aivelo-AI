import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VideoStatus, type VideoVersionDto } from '@aivelo/shared';
import { PreviewPage } from './PreviewPage';

const mockGetProject = vi.fn();
const mockListProjectVideos = vi.fn();
const mockGetAssetAccessUrl = vi.fn();
const mockApproveVideoVersion = vi.fn();
const mockGetVideoDownloadUrl = vi.fn();
const mockStartGenerationJob = vi.fn();

vi.mock('@/services/projects', () => ({
  getProject: (id: string) => mockGetProject(id),
}));
vi.mock('@/services/videos', () => ({
  listProjectVideos: (id: string) => mockListProjectVideos(id),
  getAssetAccessUrl: (id: string) => mockGetAssetAccessUrl(id),
  approveVideoVersion: (pid: string, vid: string) => mockApproveVideoVersion(pid, vid),
  getVideoDownloadUrl: (pid: string, vid: string) => mockGetVideoDownloadUrl(pid, vid),
}));
vi.mock('@/services/generation', () => ({
  startGenerationJob: (...args: unknown[]) => mockStartGenerationJob(...args),
}));

const SAMPLE_VIDEO: VideoVersionDto = {
  id: 'vid_1',
  projectId: 'prj_1',
  version: 1,
  storyboardVersionId: 'sbv_1',
  storyboardVersion: 1,
  generationJobId: 'job_1',
  status: VideoStatus.READY_FOR_REVIEW,
  title: 'Binary Search Reel',
  language: 'en',
  voicePresetId: 'voice_indian_english_male',
  durationSeconds: 74,
  width: 1080,
  height: 1920,
  fps: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
  byteLength: 4_718_592,
  captionCount: 18,
  outputValidated: true,
  sha256Checksum: 'a'.repeat(64),
  videoAssetId: 'ast_video_1',
  thumbnailAssetId: 'ast_thumb_1',
  approvedAt: null,
  createdAt: '2026-12-25T12:00:00.000Z',
  updatedAt: '2026-12-25T12:00:00.000Z',
};

function renderPreview() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/projects/prj_1/preview']}>
        <Routes>
          <Route path="/projects/:projectId/preview" element={<PreviewPage />} />
          <Route path="/projects/:projectId/generation" element={<div>Generation Screen</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PreviewPage (Step 3B — Private Video Preview, Approval & Download)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetProject.mockResolvedValue({
      id: 'prj_1',
      title: 'Binary Search',
      status: 'READY',
      approvedStoryboardVersionId: 'sbv_1',
    });
    mockListProjectVideos.mockResolvedValue([SAMPLE_VIDEO]);
    mockGetAssetAccessUrl.mockImplementation(async (assetId: string) => ({
      assetId,
      url: `https://signed.example/${assetId}`,
      contentType: assetId === 'ast_video_1' ? 'video/mp4' : 'image/png',
      byteLength: 4_718_592,
      expiresAt: '2026-12-25T12:05:00.000Z',
      expiresInSeconds: 300,
    }));
  });

  it('renders HTML5 player, metadata, Approve video, and Download MP4 actions', async () => {
    mockApproveVideoVersion.mockResolvedValueOnce({ ...SAMPLE_VIDEO, status: VideoStatus.APPROVED });
    mockGetVideoDownloadUrl.mockResolvedValueOnce({
      videoVersionId: 'vid_1',
      filename: 'binary-search-reel-v1.mp4',
      url: 'https://signed.example/download.mp4',
      contentType: 'video/mp4',
      byteLength: 4_718_592,
      sha256Checksum: 'a'.repeat(64),
      expiresAt: '2026-12-25T12:02:00.000Z',
      expiresInSeconds: 120,
    });

    renderPreview();

    expect(await screen.findByRole('heading', { name: 'Preview & export video' })).toBeDefined();
    expect(screen.getByText('1080 × 1920')).toBeDefined();
    expect(screen.getByText('30 FPS')).toBeDefined();
    expect(screen.getByText('H264 / AAC')).toBeDefined();
    expect(screen.getByText('4.50 MB')).toBeDefined();
    expect(screen.getByText('18 cues')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Approve video/i }));
    await waitFor(() => {
      expect(mockApproveVideoVersion).toHaveBeenCalledWith('prj_1', 'vid_1');
    });

    fireEvent.click(screen.getByRole('button', { name: /Download MP4/i }));
    await waitFor(() => {
      expect(mockGetVideoDownloadUrl).toHaveBeenCalledWith('prj_1', 'vid_1');
    });
  });

  it('shows missing-media warning and Regenerate video button on 409 CONFLICT', async () => {
    const conflictErr = new axios.AxiosError('Conflict');
    Object.assign(conflictErr, { response: { status: 409, data: { error: { message: 'Missing' } } } });
    mockGetAssetAccessUrl.mockRejectedValue(conflictErr);
    mockStartGenerationJob.mockResolvedValueOnce({ id: 'job_regen' });

    renderPreview();

    expect(await screen.findByText(/Media file missing from storage/i)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Regenerate video/i }));
    await waitFor(() => {
      expect(mockStartGenerationJob).toHaveBeenCalledWith('prj_1', {
        storyboardVersionId: 'sbv_1',
      });
      expect(screen.getByText('Generation Screen')).toBeDefined();
    });
  });

  it('shows error card with Retry when videosQuery fails and empty state when no videos exist', async () => {
    mockListProjectVideos.mockRejectedValueOnce(new Error('Network error'));
    renderPreview();

    expect(await screen.findByText(/Could not load generated video versions/i)).toBeDefined();
    mockListProjectVideos.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No rendered video yet')).toBeDefined();
  });
});
