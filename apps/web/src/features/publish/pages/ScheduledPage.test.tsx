import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ScheduleStatus, type ScheduleDto } from '@aivelo/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScheduledPage } from './ScheduledPage';

const mocks = vi.hoisted(() => ({
  listSchedules: vi.fn(),
  updateSchedule: vi.fn(),
  cancelSchedule: vi.fn(),
}));

vi.mock('@/services/scheduling', () => ({
  listSchedules: mocks.listSchedules,
  updateSchedule: mocks.updateSchedule,
  cancelSchedule: mocks.cancelSchedule,
}));

function renderScheduledPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ScheduledPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const sampleSchedule: ScheduleDto = {
  id: 'sched_1',
  projectId: 'proj_1',
  videoVersionId: 'vid_1',
  videoAssetId: 'asset_1',
  videoSha256: 'a'.repeat(64),
  instagramConnectionId: 'ig_1',
  igUserId: '17841400001',
  igUsername: 'aivelo_edu',
  caption: 'Binary Search Reel',
  scheduledAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
  timezone: 'Asia/Kolkata',
  status: ScheduleStatus.SCHEDULED,
  igContainerId: null,
  igMediaId: null,
  permalink: null,
  pausedReason: null,
  error: null,
  publishedAt: null,
  cancelledAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('ScheduledPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders scheduled posts and requires confirmation before atomic cancellation', async () => {
    mocks.listSchedules.mockResolvedValue([sampleSchedule]);
    mocks.cancelSchedule.mockResolvedValue({
      ...sampleSchedule,
      status: ScheduleStatus.CANCELLED,
    });

    renderScheduledPage();

    expect(await screen.findByText(/Binary Search Reel/i)).toBeTruthy();
    expect(screen.getByText(/@aivelo_edu/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(mocks.cancelSchedule).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Confirm cancel/i }));

    await waitFor(() => {
      expect(mocks.cancelSchedule).toHaveBeenCalledWith('sched_1');
    });
  });

  it('opens reschedule modal and submits updated schedule', async () => {
    mocks.listSchedules.mockResolvedValue([sampleSchedule]);
    mocks.updateSchedule.mockResolvedValue({
      ...sampleSchedule,
      caption: 'Updated Reel Caption',
    });

    renderScheduledPage();

    expect(await screen.findByText(/Binary Search Reel/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Edit \/ Reschedule/i }));

    expect(screen.getByRole('dialog')).toBeTruthy();
    const captionInput = screen.getByLabelText(/Caption/i);
    fireEvent.change(captionInput, { target: { value: 'Updated Reel Caption' } });
    fireEvent.click(screen.getByRole('button', { name: /Save schedule/i }));

    await waitFor(() => {
      expect(mocks.updateSchedule).toHaveBeenCalledWith(
        'sched_1',
        expect.objectContaining({
          caption: 'Updated Reel Caption',
          timezone: 'Asia/Kolkata',
        }),
      );
    });
  });

  it('shows error card with Retry when schedules fail to load', async () => {
    mocks.listSchedules.mockRejectedValueOnce(new Error('Network error'));
    renderScheduledPage();
    expect(await screen.findByText(/Failed to load scheduled posts/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('renders PAUSED reconnect CTA, OUTCOME_UNKNOWN, and FAILED badges', async () => {
    mocks.listSchedules.mockResolvedValue([
      {
        ...sampleSchedule,
        id: 'sched_paused',
        status: ScheduleStatus.PAUSED,
        pausedReason: 'Reconnect Instagram to resume.',
      },
      {
        ...sampleSchedule,
        id: 'sched_unknown',
        status: ScheduleStatus.OUTCOME_UNKNOWN,
      },
      {
        ...sampleSchedule,
        id: 'sched_failed',
        status: ScheduleStatus.FAILED,
        error: { code: 'MISSED_SCHEDULE_WINDOW', message: 'Missed window', retryable: false },
      },
    ]);

    renderScheduledPage();
    expect(await screen.findByRole('link', { name: /Reconnect Instagram/i })).toBeTruthy();
    expect(screen.getByText('Outcome uncertain')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getByText('Missed window')).toBeTruthy();
  });
});
