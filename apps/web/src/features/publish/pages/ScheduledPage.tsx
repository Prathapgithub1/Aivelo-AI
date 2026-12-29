import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ScheduleStatus, type ScheduleDto } from '@aivelo/shared';
import axios from 'axios';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Instagram,
  Loader2,
  PauseCircle,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { LoadingState } from '@/components/common/LoadingState';
import { ScheduleModal } from '@/features/publish/components/ScheduleModal';
import { cancelSchedule, listSchedules, updateSchedule } from '@/services/scheduling';

function extractErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const apiMsg = (error.response?.data as { error?: { message?: string } } | undefined)?.error
      ?.message;
    if (apiMsg) return apiMsg;
  }
  return fallback;
}

function formatScheduledLocal(iso: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

const SCHEDULE_POLL_LEAD_MS = 2 * 60_000;
const SCHEDULE_MISSED_WINDOW_MS = 15 * 60_000;

function isPollingItem(item: ScheduleDto, nowMs: number): boolean {
  if (item.status === ScheduleStatus.CLAIMED || item.status === ScheduleStatus.PUBLISHING) {
    return true;
  }
  if (item.status === ScheduleStatus.SCHEDULED) {
    const dueMs = Date.parse(item.scheduledAt);
    if (Number.isNaN(dueMs)) return false;
    return dueMs - nowMs <= SCHEDULE_POLL_LEAD_MS && nowMs - dueMs <= SCHEDULE_MISSED_WINDOW_MS + 60_000;
  }
  return false;
}

function statusBadge(status: ScheduleStatus): { label: string; className: string } {
  switch (status) {
    case ScheduleStatus.SCHEDULED:
      return { label: 'Scheduled', className: 'bg-aivelo-lavender text-aivelo-primary' };
    case ScheduleStatus.CLAIMED:
    case ScheduleStatus.PUBLISHING:
      return { label: 'Publishing', className: 'bg-indigo-100 text-indigo-700' };
    case ScheduleStatus.PUBLISHED:
      return { label: 'Published', className: 'bg-emerald-50 text-emerald-700' };
    case ScheduleStatus.PAUSED:
      return { label: 'Paused', className: 'bg-amber-50 text-amber-700' };
    case ScheduleStatus.OUTCOME_UNKNOWN:
      return { label: 'Outcome uncertain', className: 'bg-amber-50 text-amber-800' };
    case ScheduleStatus.CANCELLED:
      return { label: 'Cancelled', className: 'bg-slate-100 text-slate-600' };
    case ScheduleStatus.FAILED:
      return { label: 'Failed', className: 'bg-red-50 text-red-700' };
  }
}

export function ScheduledPage() {
  const queryClient = useQueryClient();
  const [rescheduleTarget, setRescheduleTarget] = useState<ScheduleDto | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ScheduleDto | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!cancelTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCancelTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancelTarget]);

  const schedulesQuery = useQuery({
    queryKey: ['schedules'],
    queryFn: () => listSchedules(),
    refetchInterval: (query) => {
      const items = query.state.data ?? [];
      const nowMs = Date.now();
      return items.some((item) => isPollingItem(item, nowMs)) ? 5000 : false;
    },
  });

  const rescheduleMutation = useMutation({
    mutationFn: ({
      scheduleId,
      values,
    }: {
      scheduleId: string;
      values: { scheduledAt: string; timezone: string; caption: string };
    }) => updateSchedule(scheduleId, values),
    onSuccess: async () => {
      setActionError(null);
      setRescheduleTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['schedules'] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setActionError(extractErrorMessage(err, 'Could not update schedule.'));
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (scheduleId: string) => cancelSchedule(scheduleId),
    onSuccess: async () => {
      setActionError(null);
      setCancelTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['schedules'] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setCancelTarget(null);
      setActionError(extractErrorMessage(err, 'Could not cancel schedule.'));
    },
  });

  if (schedulesQuery.isLoading) {
    return <LoadingState label="Loading scheduled posts…" />;
  }

  const schedules = schedulesQuery.data ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-aivelo-ink">Scheduled Posts</h1>
          <p className="mt-1 text-sm text-aivelo-muted">
            Manage upcoming Instagram Reels, reschedule before worker claim, or cancel atomically.
          </p>
        </div>
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-aivelo-hairline bg-white px-4 py-2 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
        >
          Browse projects
        </Link>
      </div>

      {actionError && !rescheduleTarget ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      ) : null}

      {schedulesQuery.isError ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
          <p className="text-sm font-semibold text-red-700">Failed to load scheduled posts.</p>
          <button
            type="button"
            onClick={() => void schedulesQuery.refetch()}
            className="mt-3 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700"
          >
            Retry
          </button>
        </div>
      ) : schedules.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-aivelo-active-border bg-white px-6 py-14 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-aivelo-lavender text-aivelo-primary">
            <CalendarClock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-aivelo-ink">No scheduled posts yet</h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-aivelo-muted">
            Approve a generated video and choose “Schedule for later” on Step 4 to queue an
            automated Instagram Reel release.
          </p>
          <Link
            to="/projects"
            className="mt-5 inline-flex items-center gap-1.5 rounded-[10px] bg-aivelo-accent px-4 py-2 text-xs font-semibold text-white hover:bg-aivelo-accent-hover"
          >
            Go to My Projects
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {schedules.map((item) => {
            const badge = statusBadge(item.status);
            const canModify =
              item.status === ScheduleStatus.SCHEDULED || item.status === ScheduleStatus.PAUSED;

            return (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card sm:flex-row sm:items-center"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                    >
                      {item.status === ScheduleStatus.CLAIMED ||
                      item.status === ScheduleStatus.PUBLISHING ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : item.status === ScheduleStatus.PAUSED ? (
                        <PauseCircle className="h-3 w-3" aria-hidden="true" />
                      ) : item.status === ScheduleStatus.PUBLISHED ? (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      ) : item.status === ScheduleStatus.OUTCOME_UNKNOWN ? (
                        <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                      ) : item.status === ScheduleStatus.FAILED ? (
                        <AlertCircle className="h-3 w-3" aria-hidden="true" />
                      ) : null}
                      {badge.label}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-aivelo-ink">
                      <Instagram className="h-3.5 w-3.5 text-aivelo-muted" aria-hidden="true" />
                      @{item.igUsername || item.igUserId}
                    </span>
                  </div>

                  <p className="text-sm font-semibold text-aivelo-ink">
                    {formatScheduledLocal(item.scheduledAt, item.timezone)}{' '}
                    <span className="text-xs font-normal text-aivelo-muted">
                      ({item.timezone})
                    </span>
                  </p>

                  <p className="line-clamp-2 max-w-xl text-xs text-aivelo-muted">
                    {item.caption || 'No caption'}
                  </p>

                  {item.pausedReason ? (
                    <p className="text-xs font-medium text-amber-700">{item.pausedReason}</p>
                  ) : item.error?.message ? (
                    <p className="text-xs font-medium text-red-700">{item.error.message}</p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {item.status === ScheduleStatus.PAUSED ? (
                    <Link
                      to="/settings"
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      Reconnect Instagram
                    </Link>
                  ) : null}

                  {canModify ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setActionError(null);
                          setRescheduleTarget(item);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-aivelo-hairline bg-white px-3 py-1.5 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit / Reschedule
                      </button>
                      <button
                        type="button"
                        disabled={cancelMutation.isPending && cancelMutation.variables === item.id}
                        onClick={() => {
                          setActionError(null);
                          setCancelTarget(item);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-55"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Cancel
                      </button>
                    </>
                  ) : null}

                  <Link
                    to={`/projects/${item.projectId}/publish`}
                    className="rounded-lg border border-aivelo-hairline bg-aivelo-bg px-3 py-1.5 text-xs font-medium text-aivelo-ink hover:bg-aivelo-lavender hover:text-aivelo-primary"
                  >
                    Open project
                  </Link>
                  {item.permalink ? (
                    <a
                      href={item.permalink}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      View Reel
                    </a>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ScheduleModal
        open={Boolean(rescheduleTarget)}
        mode="reschedule"
        initialCaption={rescheduleTarget?.caption ?? ''}
        initialScheduledAt={rescheduleTarget?.scheduledAt}
        initialTimezone={rescheduleTarget?.timezone}
        igUsername={rescheduleTarget?.igUsername}
        isSubmitting={rescheduleMutation.isPending}
        errorMessage={actionError}
        onClose={() => {
          setActionError(null);
          setRescheduleTarget(null);
        }}
        onSubmit={(values) => {
          if (!rescheduleTarget) return;
          rescheduleMutation.mutate({ scheduleId: rescheduleTarget.id, values });
        }}
      />

      {cancelTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-schedule-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCancelTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-xl">
            <h2 id="cancel-schedule-title" className="text-base font-bold text-aivelo-ink">
              Cancel scheduled post?
            </h2>
            <p className="text-xs leading-relaxed text-aivelo-muted">
              This cancels your scheduled Reel for{' '}
              <strong className="text-aivelo-ink">
                @{cancelTarget.igUsername || cancelTarget.igUserId}
              </strong>{' '}
              scheduled on{' '}
              <strong className="text-aivelo-ink">
                {formatScheduledLocal(cancelTarget.scheduledAt, cancelTarget.timezone)} (
                {cancelTarget.timezone})
              </strong>
              . If the worker has already claimed it, cancellation will be safely blocked.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded-[10px] border border-aivelo-hairline bg-white px-4 py-2 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
              >
                Keep schedule
              </button>
              <button
                type="button"
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate(cancelTarget.id)}
                className="inline-flex items-center gap-1.5 rounded-[10px] bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {cancelMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                <span>Confirm cancel</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
