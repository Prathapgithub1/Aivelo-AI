import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  InstagramConnectionStatus,
  PublishIntentStatus,
  ScheduleStatus,
  VideoStatus,
  type PublishIntentDto,
} from '@aivelo/shared';
import axios from 'axios';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Instagram,
  Loader2,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { LoadingState } from '@/components/common/LoadingState';
import { IdeaStepper } from '@/features/idea/components/IdeaStepper';
import { ScheduleModal } from '@/features/publish/components/ScheduleModal';
import { getInstagramConnection } from '@/services/instagram';
import { getProject } from '@/services/projects';
import { createPublishIntent, listProjectPublishIntents } from '@/services/publishing';
import { createSchedule, listProjectSchedules } from '@/services/scheduling';
import { listProjectVideos } from '@/services/videos';

function isActivePublishStatus(status: PublishIntentStatus): boolean {
  return (
    status === PublishIntentStatus.QUEUED ||
    status === PublishIntentStatus.CLAIMED ||
    status === PublishIntentStatus.PUBLISHING
  );
}

export function PublishPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [caption, setCaption] = useState('');
  const [captionTouched, setCaptionTouched] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const scheduleIdempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setCaption('');
    setCaptionTouched(false);
    setConfirmOpen(false);
    setScheduleOpen(false);
    setScheduleError(null);
    scheduleIdempotencyKeyRef.current = null;
  }, [projectId]);

  useEffect(() => {
    if (!confirmOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmOpen]);

  const projectQuery = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => getProject(projectId),
    enabled: Boolean(projectId),
  });

  const videosQuery = useQuery({
    queryKey: ['videos', projectId],
    queryFn: () => listProjectVideos(projectId),
    enabled: Boolean(projectId),
  });

  const igQuery = useQuery({
    queryKey: ['instagram-connection'],
    queryFn: getInstagramConnection,
  });

  const intentsQuery = useQuery({
    queryKey: ['publish-intents', projectId],
    queryFn: () => listProjectPublishIntents(projectId),
    enabled: Boolean(projectId),
    refetchInterval: (query) => {
      const latest = query.state.data?.[0];
      return latest && isActivePublishStatus(latest.status) ? 2000 : false;
    },
  });

  const schedulesQuery = useQuery({
    queryKey: ['project-schedules', projectId],
    queryFn: () => listProjectSchedules(projectId),
    enabled: Boolean(projectId),
  });

  const approvedVideo =
    videosQuery.data?.find((v) => v.status === VideoStatus.APPROVED && v.outputValidated) ?? null;

  const effectiveCaption = captionTouched ? caption : projectQuery.data?.title || '';

  const scheduleMutation = useMutation({
    mutationFn: (values: { scheduledAt: string; timezone: string; caption: string }) => {
      if (!approvedVideo) {
        throw new Error('Approve a validated video version before scheduling.');
      }
      if (!scheduleIdempotencyKeyRef.current) {
        scheduleIdempotencyKeyRef.current = `sched_${crypto.randomUUID()}`;
      }
      return createSchedule(
        projectId,
        {
          videoVersionId: approvedVideo.id,
          caption: values.caption,
          scheduledAt: values.scheduledAt,
          timezone: values.timezone,
        },
        scheduleIdempotencyKeyRef.current,
      );
    },
    onSuccess: async () => {
      scheduleIdempotencyKeyRef.current = null;
      setScheduleError(null);
      setScheduleOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['project-schedules', projectId] });
      await queryClient.invalidateQueries({ queryKey: ['schedules'] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      navigate('/scheduled');
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { error?: { message?: string } } | undefined)?.error
          ?.message;
        setScheduleError(msg || 'Could not schedule post. Please try again.');
        return;
      }
      setScheduleError('Could not schedule post. Please try again.');
    },
  });

  const publishMutation = useMutation({
    mutationFn: () => {
      if (!approvedVideo) {
        throw new Error('Approve a validated video version before publishing.');
      }
      return createPublishIntent(projectId, {
        videoVersionId: approvedVideo.id,
        caption: effectiveCaption.trim(),
      });
    },
    onSuccess: async () => {
      setConfirmOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['publish-intents', projectId] });
      await queryClient.invalidateQueries({ queryKey: ['project', projectId] });
    },
  });

  if (
    projectQuery.isLoading ||
    videosQuery.isLoading ||
    igQuery.isLoading ||
    intentsQuery.isLoading ||
    schedulesQuery.isLoading
  ) {
    return <LoadingState label="Loading publishing studio…" />;
  }

  if (projectQuery.isError || !projectQuery.data) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-sm font-semibold text-red-700">Project not found or inaccessible.</p>
        <Link to="/projects" className="mt-3 inline-block text-xs font-semibold text-red-700 underline">
          Back to My Projects
        </Link>
      </div>
    );
  }

  if (
    videosQuery.isError ||
    igQuery.isError ||
    intentsQuery.isError ||
    schedulesQuery.isError
  ) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <IdeaStepper
          currentStep={4}
          projectId={projectId}
          unlockedSteps={{ 1: true, 2: true, 3: true, 4: true }}
        />
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
          <p className="text-sm font-semibold text-red-700">
            Could not load publishing details right now.
          </p>
          <p className="mt-1 text-xs text-red-600/90">
            Retry loading your approved video, Instagram status, schedules, and publish history
            before posting.
          </p>
          <button
            type="button"
            onClick={() => {
              void videosQuery.refetch();
              void igQuery.refetch();
              void intentsQuery.refetch();
              void schedulesQuery.refetch();
            }}
            className="mt-4 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const project = projectQuery.data;
  const igConn = igQuery.data;
  const igReady =
    igConn?.status === InstagramConnectionStatus.CONNECTED && igConn.eligibleForPublishing;
  const latestIntent: PublishIntentDto | null = intentsQuery.data?.[0] ?? null;
  const activeSchedule =
    schedulesQuery.data?.find(
      (s) =>
        s.status === ScheduleStatus.SCHEDULED ||
        s.status === ScheduleStatus.CLAIMED ||
        s.status === ScheduleStatus.PUBLISHING ||
        s.status === ScheduleStatus.PAUSED ||
        s.status === ScheduleStatus.OUTCOME_UNKNOWN,
    ) ?? null;
  const publishedSchedule =
    schedulesQuery.data?.find(
      (s) =>
        s.status === ScheduleStatus.PUBLISHED &&
        (!approvedVideo || s.videoVersionId === approvedVideo.id),
    ) ?? null;
  const publishBlockedByIntent = Boolean(
    activeSchedule ||
      publishedSchedule ||
      (latestIntent &&
        (isActivePublishStatus(latestIntent.status) ||
          latestIntent.status === PublishIntentStatus.OUTCOME_UNKNOWN ||
          (approvedVideo &&
            latestIntent.videoVersionId === approvedVideo.id &&
            latestIntent.status === PublishIntentStatus.PUBLISHED))),
  );

  const mutationErrorMsg = publishMutation.error
    ? axios.isAxiosError(publishMutation.error)
      ? (publishMutation.error.response?.data as { error?: { message?: string } } | undefined)
          ?.error?.message || publishMutation.error.message
      : publishMutation.error instanceof Error
        ? publishMutation.error.message
        : 'Could not start publish.'
    : null;

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-10">
      <IdeaStepper
        currentStep={4}
        projectId={projectId}
        unlockedSteps={{ 1: true, 2: true, 3: true, 4: true }}
      />

      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-aivelo-muted">
        <Link to="/" className="hover:text-aivelo-ink">
          Dashboard
        </Link>
        <span>/</span>
        <Link to="/projects" className="hover:text-aivelo-ink">
          My Projects
        </Link>
        <span>/</span>
        <span className="truncate font-semibold text-aivelo-ink">{project.title}</span>
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-aivelo-ink">
            Publish to Instagram
          </h1>
          <p className="mt-1 text-sm text-aivelo-muted">
            Post your approved 9:16 Reel directly to your connected Instagram Professional account.
          </p>
        </div>

        <Link
          to={`/projects/${projectId}/preview`}
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-aivelo-hairline bg-white px-3.5 py-2 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Preview
        </Link>
      </div>

      {/* Instagram connection gate */}
      {!igReady ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Instagram className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <p className="font-bold">
                  {igConn?.status === InstagramConnectionStatus.EXPIRED
                    ? 'Instagram authorization expired'
                    : 'Instagram account not ready for publishing'}
                </p>
                <p className="mt-0.5">
                  {igConn?.ineligibilityReason ||
                    'Connect your Instagram Professional account in Settings before posting.'}
                </p>
              </div>
            </div>
            <Link
              to="/settings"
              className="rounded-lg bg-amber-800 px-3.5 py-1.5 font-semibold text-white hover:bg-amber-900"
            >
              Connect in Settings
            </Link>
          </div>
        </section>
      ) : (
        <section className="flex items-center justify-between rounded-2xl border border-aivelo-hairline bg-white px-5 py-4 shadow-card">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-aivelo-lavender text-aivelo-primary">
              <Instagram className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-bold text-aivelo-ink">
                @{igConn.igUsername || igConn.igUserId}
              </p>
              <p className="text-[11px] text-aivelo-muted">
                {igConn.pageName ? `Page: ${igConn.pageName} · ` : ''}
                {igConn.accountType ?? 'BUSINESS'} · Ready to publish
              </p>
            </div>
          </div>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
            Connected
          </span>
        </section>
      )}

      {/* Latest Publish Intent Status */}
      {!latestIntent && publishedSchedule ? (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
              <div>
                <p className="text-sm font-bold text-aivelo-ink">
                  Published to Instagram via schedule!
                </p>
                <p className="mt-0.5 text-xs text-aivelo-muted">
                  @{publishedSchedule.igUsername || publishedSchedule.igUserId}
                  {publishedSchedule.publishedAt
                    ? ` · ${new Date(publishedSchedule.publishedAt).toLocaleString()}`
                    : ''}
                </p>
              </div>
            </div>

            {publishedSchedule.permalink ? (
              <a
                href={publishedSchedule.permalink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                View on Instagram
              </a>
            ) : null}
          </div>
        </section>
      ) : null}

      {latestIntent ? (
        <section
          className={`rounded-2xl border p-5 shadow-card ${
            latestIntent.status === PublishIntentStatus.PUBLISHED
              ? 'border-emerald-200 bg-emerald-50/60'
              : latestIntent.status === PublishIntentStatus.OUTCOME_UNKNOWN
                ? 'border-amber-200 bg-amber-50'
                : latestIntent.status === PublishIntentStatus.FAILED
                  ? 'border-red-200 bg-red-50'
                  : 'border-aivelo-accent/30 bg-[#F6F5FF]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {isActivePublishStatus(latestIntent.status) ? (
                <Loader2 className="h-5 w-5 animate-spin text-aivelo-accent" aria-hidden="true" />
              ) : latestIntent.status === PublishIntentStatus.PUBLISHED ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
              ) : latestIntent.status === PublishIntentStatus.OUTCOME_UNKNOWN ? (
                <ShieldAlert className="h-5 w-5 text-amber-700" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-5 w-5 text-red-600" aria-hidden="true" />
              )}
              <div>
                <p className="text-sm font-bold text-aivelo-ink">
                  {latestIntent.status === PublishIntentStatus.QUEUED
                    ? 'Queued for publishing…'
                    : latestIntent.status === PublishIntentStatus.CLAIMED ||
                        latestIntent.status === PublishIntentStatus.PUBLISHING
                      ? 'Uploading & publishing Reel to Instagram…'
                      : latestIntent.status === PublishIntentStatus.PUBLISHED
                        ? 'Published to Instagram!'
                        : latestIntent.status === PublishIntentStatus.OUTCOME_UNKNOWN
                          ? 'Publish outcome uncertain — check Instagram before retrying'
                          : 'Publish failed'}
                </p>
                {latestIntent.error?.message ? (
                  <p className="mt-0.5 text-xs text-aivelo-muted">{latestIntent.error.message}</p>
                ) : null}
              </div>
            </div>

            {latestIntent.permalink ? (
              <a
                href={latestIntent.permalink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                View on Instagram
              </a>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Caption & Post Now Form */}
      {!approvedVideo ? (
        <section className="rounded-2xl border border-aivelo-hairline bg-white p-6 text-center shadow-card">
          <p className="text-sm font-semibold text-aivelo-ink">
            Approve a validated video version first
          </p>
          <p className="mt-1 text-xs text-aivelo-muted">
            Only an approved, validated 9:16 MP4 can be published to Instagram.
          </p>
          <Link
            to={`/projects/${projectId}/preview`}
            className="mt-4 inline-flex items-center gap-1.5 rounded-[10px] bg-aivelo-accent px-4 py-2 text-xs font-semibold text-white hover:bg-aivelo-accent-hover"
          >
            Go to Video Preview
          </Link>
        </section>
      ) : (
        <section className="space-y-4 rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-aivelo-hairline pb-3 text-xs text-aivelo-muted">
            <span>
              Approved Video: <strong className="text-aivelo-ink">v{approvedVideo.version}</strong> ·{' '}
              {Math.round(approvedVideo.durationSeconds)}s · {approvedVideo.width}×
              {approvedVideo.height}
            </span>
            <span className="font-mono text-[11px]">
              SHA-256: {approvedVideo.sha256Checksum.slice(0, 12)}…
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="ig-caption" className="text-xs font-semibold text-aivelo-ink">
                Instagram Reel caption
              </label>
              <span className="text-[11px] text-aivelo-muted">
                {effectiveCaption.length} / 2,200
              </span>
            </div>
            <textarea
              id="ig-caption"
              rows={4}
              maxLength={2200}
              value={effectiveCaption}
              onChange={(e) => {
                setCaptionTouched(true);
                setCaption(e.target.value);
              }}
              placeholder="Write your educational Reel caption and hashtags…"
              className="w-full rounded-xl border border-aivelo-hairline bg-[#FAF9FF] p-3 text-sm text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
            />
          </div>

          {mutationErrorMsg ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{mutationErrorMsg}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            {activeSchedule ? (
              <Link
                to="/scheduled"
                className={`text-xs font-semibold underline underline-offset-2 ${
                  activeSchedule.status === ScheduleStatus.OUTCOME_UNKNOWN
                    ? 'text-amber-800'
                    : 'text-aivelo-primary'
                }`}
              >
                {activeSchedule.status === ScheduleStatus.OUTCOME_UNKNOWN
                  ? 'A previous schedule has an uncertain outcome — check Instagram before retrying →'
                  : `This video already has an active schedule (${activeSchedule.status}) →`}
              </Link>
            ) : (
              <span />
            )}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={!igReady || publishMutation.isPending || publishBlockedByIntent}
                onClick={() => {
                  scheduleIdempotencyKeyRef.current = `sched_${crypto.randomUUID()}`;
                  setScheduleError(null);
                  setScheduleOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-[10px] border border-aivelo-hairline bg-white px-4 py-2.5 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg disabled:opacity-55"
              >
                <CalendarClock className="h-3.5 w-3.5 text-aivelo-primary" aria-hidden="true" />
                Schedule for later
              </button>
              <button
                type="button"
                disabled={!igReady || publishMutation.isPending || publishBlockedByIntent}
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-2 rounded-[10px] bg-aivelo-accent px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover disabled:opacity-55"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Post now
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Confirmation Modal */}
      {confirmOpen && approvedVideo && igConn ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-publish-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-xl">
            <h2 id="confirm-publish-title" className="text-lg font-bold text-aivelo-ink">
              Confirm Instagram post
            </h2>
            <div className="space-y-2 rounded-xl border border-aivelo-hairline bg-[#FAF9FF] p-3.5 text-xs">
              <p>
                <span className="font-semibold text-aivelo-ink">Account:</span> @
                {igConn.igUsername || igConn.igUserId}
              </p>
              <p>
                <span className="font-semibold text-aivelo-ink">Video:</span> v
                {approvedVideo.version} ({Math.round(approvedVideo.durationSeconds)}s)
              </p>
              <p className="line-clamp-3">
                <span className="font-semibold text-aivelo-ink">Caption:</span>{' '}
                {effectiveCaption.trim() || '(No caption)'}
              </p>
            </div>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="rounded-lg border border-aivelo-hairline px-3.5 py-2 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={publishMutation.isPending}
                onClick={() => publishMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-aivelo-accent px-4 py-2 text-xs font-semibold text-white hover:bg-aivelo-accent-hover disabled:opacity-60"
              >
                {publishMutation.isPending ? 'Submitting…' : 'Confirm & Post now'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ScheduleModal
        open={scheduleOpen}
        mode="create"
        initialCaption={effectiveCaption}
        igUsername={igConn?.igUsername}
        isSubmitting={scheduleMutation.isPending}
        errorMessage={scheduleError}
        onClose={() => {
          scheduleIdempotencyKeyRef.current = null;
          setScheduleError(null);
          setScheduleOpen(false);
        }}
        onSubmit={(values) => scheduleMutation.mutate(values)}
      />
    </div>
  );
}
