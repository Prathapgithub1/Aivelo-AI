import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublishIntentStatus, ScheduleStatus } from '@aivelo/shared';
import { PublishedPage } from './PublishedPage';

const mockListMyPublishIntents = vi.fn();
const mockListSchedules = vi.fn();
const mockUpdateSchedule = vi.fn();

vi.mock('@/services/publishing', () => ({
  listMyPublishIntents: () => mockListMyPublishIntents(),
}));

vi.mock('@/services/scheduling', () => ({
  listSchedules: () => mockListSchedules(),
  updateSchedule: (...args: unknown[]) => mockUpdateSchedule(...args),
}));

function renderPublished() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <PublishedPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PublishedPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListSchedules.mockResolvedValue([]);
  });

  it('shows error card with Retry on query failure', async () => {
    mockListMyPublishIntents.mockRejectedValueOnce(new Error('Network down'));
    renderPublished();
    expect(await screen.findByText(/Could not load Instagram publish history/i)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDefined();
  });

  it('renders distinct status badges for PUBLISHED, OUTCOME_UNKNOWN, FAILED, and QUEUED', async () => {
    mockListMyPublishIntents.mockResolvedValueOnce([
      {
        id: '1',
        projectId: 'p1',
        igUserId: 'ig1',
        igUsername: 'u1',
        caption: 'Published post',
        status: PublishIntentStatus.PUBLISHED,
        permalink: 'https://instagram.com/reel/1',
        error: null,
      },
      {
        id: '2',
        projectId: 'p2',
        igUserId: 'ig1',
        igUsername: 'u1',
        caption: 'Unknown post',
        status: PublishIntentStatus.OUTCOME_UNKNOWN,
        permalink: null,
        error: { code: 'OUTCOME_UNKNOWN', message: 'Check profile', retryable: false },
      },
      {
        id: '3',
        projectId: 'p3',
        igUserId: 'ig1',
        igUsername: 'u1',
        caption: 'Failed post',
        status: PublishIntentStatus.FAILED,
        permalink: null,
        error: { code: 'PUBLISH_REJECTED', message: 'Rejected', retryable: false },
      },
      {
        id: '4',
        projectId: 'p4',
        igUserId: 'ig1',
        igUsername: 'u1',
        caption: 'Queued post',
        status: PublishIntentStatus.QUEUED,
        permalink: null,
        error: null,
      },
    ]);
    const { container } = renderPublished();
    expect(await screen.findByText('Published post')).toBeDefined();
    expect(screen.getByText('FAILED')).toBeDefined();
    expect(screen.getByText('OUTCOME_UNKNOWN')).toBeDefined();
    expect(screen.getByText('QUEUED')).toBeDefined();
    // Only QUEUED should render a spinning loader (not FAILED!)
    expect(container.querySelectorAll('.animate-spin')).toHaveLength(1);
  });

  it('merges scheduled-and-published posts alongside immediate intents and lets users edit upcoming schedules', async () => {
    mockListMyPublishIntents.mockResolvedValueOnce([
      {
        id: 'pub_1',
        projectId: 'p_imm',
        igUserId: 'ig1',
        igUsername: 'rana_hardhik3',
        igMediaId: 'media_imm',
        caption: 'Immediate DSA Reel',
        status: PublishIntentStatus.PUBLISHED,
        permalink: 'https://instagram.com/reel/imm',
        error: null,
        publishedAt: '2026-12-29T05:00:00.000Z',
        createdAt: '2026-12-29T04:59:00.000Z',
        updatedAt: '2026-12-29T05:00:00.000Z',
      },
    ]);

    const futureIso = new Date(Date.now() + 3 * 3600_000).toISOString();
    mockListSchedules.mockResolvedValue([
      {
        id: 'sched_pub',
        projectId: 'p_sched',
        videoVersionId: 'v1',
        videoAssetId: 'a1',
        videoSha256: 'a'.repeat(64),
        instagramConnectionId: 'conn1',
        igUserId: 'ig1',
        igUsername: 'rana_hardhik3',
        igContainerId: 'c1',
        igMediaId: 'media_sched',
        caption: 'Vietnam Travel Reel',
        scheduledAt: '2026-12-29T06:10:00.000Z',
        timezone: 'Asia/Kolkata',
        status: ScheduleStatus.PUBLISHED,
        permalink: 'https://instagram.com/reel/vietnam',
        pausedReason: null,
        error: null,
        publishedAt: '2026-12-29T06:10:30.000Z',
        cancelledAt: null,
        createdAt: '2026-12-29T05:30:00.000Z',
        updatedAt: '2026-12-29T06:10:30.000Z',
      },
      {
        id: 'sched_next',
        projectId: 'p_next',
        videoVersionId: 'v2',
        videoAssetId: 'a2',
        videoSha256: 'b'.repeat(64),
        instagramConnectionId: 'conn1',
        igUserId: 'ig1',
        igUsername: 'rana_hardhik3',
        igContainerId: null,
        igMediaId: null,
        caption: 'Upcoming Reel Caption',
        scheduledAt: futureIso,
        timezone: 'Asia/Kolkata',
        status: ScheduleStatus.SCHEDULED,
        permalink: null,
        pausedReason: null,
        error: null,
        publishedAt: null,
        cancelledAt: null,
        createdAt: '2026-12-29T06:00:00.000Z',
        updatedAt: '2026-12-29T06:00:00.000Z',
      },
    ]);
    mockUpdateSchedule.mockResolvedValue({});

    renderPublished();
    expect(await screen.findByText('Vietnam Travel Reel')).toBeDefined();
    expect(screen.getByText('Immediate DSA Reel')).toBeDefined();
    expect(screen.getByText('Upcoming Reel Caption')).toBeDefined();
    expect(screen.getByText('Immediate')).toBeDefined();
    expect(screen.getAllByText('Scheduled')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));
    const captionInput = screen.getByLabelText(/Caption/i);
    fireEvent.change(captionInput, { target: { value: 'Edited Caption' } });
    fireEvent.click(screen.getByRole('button', { name: /Save schedule/i }));

    await waitFor(() => {
      expect(mockUpdateSchedule).toHaveBeenCalledWith(
        'sched_next',
        expect.objectContaining({ caption: 'Edited Caption' }),
      );
    });
  });
});
