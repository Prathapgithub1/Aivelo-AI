import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  PublishIntentStatus,
  ScheduleStatus,
  type PublishIntentDto,
  type ScheduleDto,
} from '@aivelo/shared';
import axios from 'axios';
import {
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  PauseCircle,
  Pencil,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { LoadingState } from '@/components/common/LoadingState';
import { ScheduleModal } from '@/features/publish/components/ScheduleModal';
import { listMyPublishIntents } from '@/services/publishing';
import { listSchedules, updateSchedule } from '@/services/scheduling';

function isActiveIntentStatus(status: PublishIntentStatus): boolean {
  return (
    status === PublishIntentStatus.QUEUED ||
    status === PublishIntentStatus.CLAIMED ||
    status === PublishIntentStatus.PUBLISHING
  );
}

const SCHEDULE_POLL_LEAD_MS = 2 * 60_000;
const SCHEDULE_MISSED_WINDOW_MS = 15 * 60_000;

function isPollingSchedule(item: ScheduleDto, nowMs: number): boolean {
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

type ActivityStatus = PublishIntentStatus | ScheduleStatus;

interface ActivityItem {
  key: string;
  source: 'immediate' | 'scheduled';
  projectId: string;
  igUsername: string | null;
  igUserId: string;
  igMediaId: string | null;
  caption: string;
  status: ActivityStatus;
  permalink: string | null;
  errorMessage: string | null;
  sortTimestampMs: number;
  displayTimeIso: string | null;
  timezone?: string;
  schedule?: ScheduleDto;
}

function toTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

function mergeActivity(intents: PublishIntentDto[], schedules: ScheduleDto[]): ActivityItem[] {
  const seenMediaIds = new Set<string>();
  const items: ActivityItem[] = [];

  for (const intent of intents) {
    if (intent.igMediaId) seenMediaIds.add(intent.igMediaId);
    const displayTimeIso = intent.publishedAt ?? intent.updatedAt ?? intent.createdAt;
    items.push({
      key: `intent:${intent.id}`,
      source: 'immediate',
      projectId: intent.projectId,
      igUsername: intent.igUsername,
      igUserId: intent.igUserId,
      igMediaId: intent.igMediaId,
      caption: intent.caption,
      status: intent.status,
      permalink: intent.permalink,
      errorMessage: intent.error?.message ?? null,
      sortTimestampMs: toTimestampMs(displayTimeIso),
      displayTimeIso,
    });
  }

  for (const sched of schedules) {
    if (sched.igMediaId && seenMediaIds.has(sched.igMediaId)) continue;
    if (sched.igMediaId) seenMediaIds.add(sched.igMediaId);
    const displayTimeIso = sched.publishedAt ?? sched.scheduledAt ?? sched.updatedAt ?? sched.createdAt;
    items.push({
      key: `schedule:${sched.id}`,
      source: 'scheduled',
      projectId: sched.projectId,
      igUsername: sched.igUsername,
      igUserId: sched.igUserId,
      igMediaId: sched.igMediaId,
      caption: sched.caption,
      status: sched.status,
      permalink: sched.permalink,
      errorMessage: sched.pausedReason ?? sched.error?.message ?? null,
      sortTimestampMs: toTimestampMs(sched.publishedAt ?? sched.updatedAt ?? sched.scheduledAt),
      displayTimeIso,
      timezone: sched.timezone,
      schedule: sched,
    });
  }

  return items.sort((a, b) => b.sortTimestampMs - a.sortTimestampMs);
}

function formatActivityTime(iso: string | null, timezone?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function PublishedPage() {
  const queryClient = useQueryClient();
  const [editTarget, setEditTarget] = useState<ScheduleDto | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const intentsQuery = useQuery({
    queryKey: ['my-publish-intents'],
    queryFn: listMyPublishIntents,
    refetchInterval: (query) => {
      const items = query.state.data ?? [];
      return items.some((item) => isActiveIntentStatus(item.status)) ? 2500 : false;
    },
  });

  const schedulesQuery = useQuery({
    queryKey: ['schedules'],
    queryFn: () => listSchedules(),
    refetchInterval: (query) => {
      const items = query.state.data ?? [];
      const nowMs = Date.now();
      return items.some((item) => isPollingSchedule(item, nowMs)) ? 5000 : false;
    },
  });

  const editMutation = useMutation({
    mutationFn: ({
      scheduleId,
      values,
    }: {
      scheduleId: string;
      values: { scheduledAt: string; timezone: string; caption: string };
    }) => updateSchedule(scheduleId, values),
    onSuccess: async () => {
      setEditError(null);
      setEditTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['schedules'] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { error?: { message?: string } } | undefined)?.error
          ?.message;
        setEditError(msg || 'Could not update schedule.');
        return;
      }
      setEditError('Could not update schedule.');
    },
  });

  if (intentsQuery.isLoading || schedulesQuery.isLoading) {
    return <LoadingState label="Loading Instagram publish history…" />;
  }

  if (intentsQuery.isError || schedulesQuery.isError) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-sm font-semibold text-red-700">
          Could not load Instagram publish history.
        </p>
        <button
          type="button"
          onClick={() => {
            void intentsQuery.refetch();
            void schedulesQuery.refetch();
          }}
          className="mt-4 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
        >
          Retry
        </button>
      </div>
    );
  }

  const activity = mergeActivity(intentsQuery.data ?? [], schedulesQuery.data ?? []);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-aivelo-ink">
          Published &amp; Instagram Activity
        </h1>
        <p className="mt-1 text-sm text-aivelo-muted">
          Track immediate and scheduled Instagram Reels, permalinks, and reconciliation status.
        </p>
      </div>

      {activity.length === 0 ? (
        <section className="rounded-2xl border border-aivelo-hairline bg-white p-10 text-center shadow-card">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-aivelo-lavender text-aivelo-primary">
            <Globe className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-aivelo-ink">No Instagram posts yet</h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-aivelo-muted">
            Approve a rendered video in any project and publish or schedule it to Instagram to see
            it here.
          </p>
          <Link
            to="/projects"
            className="mt-4 inline-block rounded-[10px] bg-aivelo-accent px-4 py-2 text-xs font-semibold text-white hover:bg-aivelo-accent-hover"
          >
            Browse My Projects
          </Link>
        </section>
      ) : (
        <div className="space-y-3">
          {activity.map((item) => {
            const canEditSchedule =
              item.schedule &&
              (item.schedule.status === ScheduleStatus.SCHEDULED ||
                item.schedule.status === ScheduleStatus.PAUSED);
            const timeLabel = formatActivityTime(item.displayTimeIso, item.timezone);

            return (
              <article
                key={item.key}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.status === 'PUBLISHED' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    ) : item.status === 'OUTCOME_UNKNOWN' ? (
                      <ShieldAlert className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    ) : item.status === 'PAUSED' ? (
                      <PauseCircle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    ) : item.status === 'SCHEDULED' ? (
                      <CalendarClock className="h-4 w-4 text-aivelo-primary" aria-hidden="true" />
                    ) : item.status === 'FAILED' || item.status === 'CANCELLED' ? (
                      <XCircle className="h-4 w-4 text-red-600" aria-hidden="true" />
                    ) : (
                      <Loader2 className="h-4 w-4 animate-spin text-aivelo-primary" aria-hidden="true" />
                    )}
                    <span className="text-xs font-bold text-aivelo-ink">{item.status}</span>
                    <span className="rounded-full bg-aivelo-bg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-aivelo-muted">
                      {item.source === 'scheduled' ? 'Scheduled' : 'Immediate'}
                    </span>
                    <span className="text-xs text-aivelo-muted">
                      · @{item.igUsername || item.igUserId}
                    </span>
                    {timeLabel ? (
                      <span className="text-xs text-aivelo-muted">
                        · {timeLabel}
                        {item.timezone ? ` (${item.timezone})` : ''}
                      </span>
                    ) : null}
                  </div>
                  <p className="truncate text-sm font-medium text-aivelo-ink">
                    {item.caption || '(No caption)'}
                  </p>
                  {item.errorMessage ? (
                    <p
                      className={`text-xs ${
                        item.status === 'PAUSED' || item.status === 'OUTCOME_UNKNOWN'
                          ? 'text-amber-700'
                          : 'text-red-600'
                      }`}
                    >
                      {item.errorMessage}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {item.status === 'PAUSED' ? (
                    <Link
                      to="/settings"
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      Reconnect Instagram
                    </Link>
                  ) : null}
                  {canEditSchedule ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditError(null);
                        setEditTarget(item.schedule!);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-aivelo-hairline bg-white px-3 py-1.5 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </button>
                  ) : null}
                  <Link
                    to={`/projects/${item.projectId}/publish`}
                    className="rounded-lg border border-aivelo-hairline px-3 py-1.5 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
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
                      Instagram
                    </a>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ScheduleModal
        open={Boolean(editTarget)}
        mode="reschedule"
        initialCaption={editTarget?.caption ?? ''}
        initialScheduledAt={editTarget?.scheduledAt}
        initialTimezone={editTarget?.timezone}
        igUsername={editTarget?.igUsername}
        isSubmitting={editMutation.isPending}
        errorMessage={editError}
        onClose={() => {
          setEditError(null);
          setEditTarget(null);
        }}
        onSubmit={(values) => {
          if (!editTarget) return;
          editMutation.mutate({ scheduleId: editTarget.id, values });
        }}
      />
    </div>
  );
}
