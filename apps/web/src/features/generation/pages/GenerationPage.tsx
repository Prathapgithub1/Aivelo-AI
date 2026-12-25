import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CURATED_VOICE_PRESETS,
  GenerationJobStatus,
  GenerationStage,
  type GenerationJobDto,
} from '@aivelo/shared';
import axios from 'axios';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  EyeOff,
  Film,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { LoadingState } from '@/components/common/LoadingState';
import { IdeaStepper } from '@/features/idea/components/IdeaStepper';
import {
  cancelGenerationJob,
  listProjectGenerationJobs,
  retryGenerationJob,
  startGenerationJob,
} from '@/services/generation';
import { getProject } from '@/services/projects';

const STAGES: ReadonlyArray<{
  key: GenerationStage;
  label: string;
  description: string;
}> = [
  {
    key: GenerationStage.PREPARING_SCENES,
    label: 'Preparing scenes',
    description: 'Validating approved storyboard scenes and timing manifest.',
  },
  {
    key: GenerationStage.CREATING_NARRATION,
    label: 'Creating narration',
    description: 'Synthesizing voiceover audio using your selected AI narrator.',
  },
  {
    key: GenerationStage.TIMING_CAPTIONS,
    label: 'Timing visuals and captions',
    description: 'Aligning word-level timestamps and grouping captions safely.',
  },
  {
    key: GenerationStage.RENDERING_VIDEO,
    label: 'Rendering video',
    description: 'Composing 1080 × 1920 vertical motion graphics at 30 FPS.',
  },
  {
    key: GenerationStage.VALIDATING_OUTPUT,
    label: 'Checking output',
    description: 'Verifying audio sync, duration, encoding, and caption bounds.',
  },
];

function isActiveJobStatus(status: GenerationJobStatus): boolean {
  return (
    status === GenerationJobStatus.QUEUED ||
    status === GenerationJobStatus.RUNNING ||
    status === GenerationJobStatus.CANCEL_REQUESTED
  );
}

function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) {
    return '~60–90s';
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function GenerationPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const queryClient = useQueryClient();
  const [showOpInfo, setShowOpInfo] = useState(false);

  const projectQuery = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => getProject(projectId),
    enabled: Boolean(projectId),
  });

  const jobsQuery = useQuery({
    queryKey: ['generation-jobs', projectId],
    queryFn: () => listProjectGenerationJobs(projectId),
    enabled: Boolean(projectId),
    refetchInterval: (query) => {
      const latest = query.state.data?.[0];
      return latest && isActiveJobStatus(latest.status) ? 1500 : false;
    },
  });

  const latestJob: GenerationJobDto | null = jobsQuery.data?.[0] ?? null;

  const startMutation = useMutation({
    mutationFn: () => {
      const versionId = projectQuery.data?.approvedStoryboardVersionId;
      if (!versionId) {
        throw new Error('Approve a storyboard version before starting generation.');
      }
      return startGenerationJob(projectId, { storyboardVersionId: versionId });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['generation-jobs', projectId] });
      await queryClient.invalidateQueries({ queryKey: ['project', projectId] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (jobId: string) => cancelGenerationJob(jobId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['generation-jobs', projectId] });
    },
  });

  const retryMutation = useMutation({
    mutationFn: (jobId: string) => retryGenerationJob(jobId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['generation-jobs', projectId] });
    },
  });

  if (projectQuery.isLoading || jobsQuery.isLoading) {
    return <LoadingState label="Loading generation status…" />;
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

  if (jobsQuery.isError) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <IdeaStepper
          currentStep={3}
          projectId={projectId}
          unlockedSteps={{ 1: true, 2: true, 3: true, 4: false }}
        />
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
          <p className="text-sm font-semibold text-red-700">
            Could not load generation status right now.
          </p>
          <p className="mt-1 text-xs text-red-600/90">
            To avoid starting a duplicate job, please retry checking your generation history.
          </p>
          <button
            type="button"
            onClick={() => void jobsQuery.refetch()}
            className="mt-4 inline-flex items-center rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const project = projectQuery.data;
  const mutationError = startMutation.error || cancelMutation.error || retryMutation.error;
  const mutationErrorMsg = axios.isAxiosError(mutationError)
    ? (mutationError.response?.data as { error?: { message?: string } } | undefined)?.error?.message
    : mutationError instanceof Error
      ? mutationError.message
      : null;

  const voiceLabel =
    CURATED_VOICE_PRESETS.find((v) => v.id === latestJob?.voicePresetId)?.label ??
    'Indian English';
  const summary = latestJob?.pipelineSummary ?? null;
  const completedCount = latestJob ? latestJob.completedStages.length : 0;
  const isSucceeded = latestJob?.status === GenerationJobStatus.SUCCEEDED;

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-10">
      <IdeaStepper
        currentStep={3}
        projectId={projectId}
        unlockedSteps={{ 1: true, 2: true, 3: true, 4: isSucceeded }}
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

      {mutationErrorMsg ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{mutationErrorMsg}</span>
        </div>
      ) : null}

      {!latestJob ? (
        <section className="rounded-2xl border border-aivelo-hairline bg-white p-8 text-center shadow-card">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEECFF] text-aivelo-primary">
            <Sparkles className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-aivelo-ink">
            {project.approvedStoryboardVersionId
              ? 'Ready to start video generation'
              : 'Approve a storyboard first'}
          </h1>
          <p className="mx-auto mt-1 max-w-md text-xs text-aivelo-muted">
            {project.approvedStoryboardVersionId
              ? 'Your approved storyboard version is locked and ready for the background pipeline.'
              : 'Review and approve a storyboard version on Step 2 before starting generation.'}
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              to={`/projects/${projectId}/storyboard`}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-aivelo-hairline bg-white px-4 py-2 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Storyboard
            </Link>
            {project.approvedStoryboardVersionId ? (
              <button
                type="button"
                disabled={startMutation.isPending}
                onClick={() => startMutation.mutate()}
                className="inline-flex items-center gap-2 rounded-[10px] bg-aivelo-accent px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover disabled:opacity-60"
              >
                {startMutation.isPending ? 'Starting…' : 'Start generation'}
              </button>
            ) : null}
          </div>
        </section>
      ) : isSucceeded ? (
        /* ── Ready View (matches Aivelo - Video Generation Ready mockup) ── */
        <div className="space-y-6">
          <section className="rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-card sm:p-8">
            <div className="grid items-center gap-8 md:grid-cols-[260px_1fr]">
              {/* Vertical 9:16 Video Preview Card */}
              <div className="relative mx-auto aspect-[9/16] w-full max-w-[260px] overflow-hidden rounded-2xl bg-gradient-to-br from-[#131836] via-[#1C234A] to-[#2B1F52] p-4 text-white shadow-lg">
                <div className="flex items-center justify-between text-[10px] font-semibold">
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 backdrop-blur-sm">
                    9:16 REEL
                  </span>
                  <span className="rounded-full bg-aivelo-accent px-2 py-0.5">
                    {formatDuration(summary?.narrationDurationSeconds)}
                  </span>
                </div>

                <div className="flex h-[70%] flex-col items-center justify-center text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/95 text-aivelo-accent shadow-md">
                    <Play className="ml-0.5 h-6 w-6 fill-current" aria-hidden="true" />
                  </div>
                  <p className="mt-3 text-[11px] font-medium text-white/80">
                    Narration & captions synced
                  </p>
                </div>

                <div className="absolute inset-x-4 bottom-4 space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-white/70">
                    AIVELO STUDIO
                  </p>
                  <p className="line-clamp-2 text-sm font-bold leading-snug">{project.title}</p>
                </div>
              </div>

              {/* Right Details */}
              <div className="space-y-5">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEECFF] px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-aivelo-primary">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {summary?.outputValidated ? 'Rendered & validated' : 'Production complete'}
                  </span>
                  <h1 className="mt-3 text-3xl font-bold tracking-tight text-aivelo-ink">
                    Your video is ready!
                  </h1>
                  <p className="mt-1.5 text-sm text-aivelo-muted">
                    {summary?.outputValidated
                      ? 'Your 9:16 H.264/AAC MP4 passed automated codec, resolution, duration, audio sync, and caption bounds validation. Private S3 playback and download connect in Feature 13.'
                      : 'Your educational video pipeline has completed narration, word-level timing, and caption checkpoints. Final MP4 playback and S3 download connect in Features 12–13.'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 rounded-xl border border-aivelo-hairline bg-[#FAF9FF] p-4 sm:grid-cols-4">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                      Duration
                    </p>
                    <p className="mt-1 text-sm font-bold text-aivelo-ink">
                      {formatDuration(summary?.narrationDurationSeconds)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                      Resolution
                    </p>
                    <p className="mt-1 text-sm font-bold text-aivelo-ink">
                      {summary?.outputWidth && summary?.outputHeight
                        ? `${summary.outputWidth} × ${summary.outputHeight}`
                        : '1080 × 1920'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                      Format
                    </p>
                    <p className="mt-1 text-sm font-bold text-aivelo-ink">
                      {summary?.outputByteLength
                        ? `MP4 · ${(summary.outputByteLength / (1024 * 1024)).toFixed(1)} MB`
                        : 'MP4'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                      Subtitles
                    </p>
                    <p className="mt-1 text-sm font-bold text-aivelo-primary">
                      {summary?.captionCount
                        ? `${summary.captionCount} captions`
                        : 'Captions included'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    to={`/projects/${projectId}/preview`}
                    className="inline-flex items-center gap-2 rounded-[10px] bg-aivelo-accent px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover"
                  >
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    Preview &amp; Download MP4
                  </Link>
                  <Link
                    to={`/projects/${projectId}/storyboard`}
                    className="inline-flex items-center gap-2 rounded-[10px] border border-aivelo-hairline bg-white px-4 py-2.5 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
                  >
                    <Film className="h-4 w-4" aria-hidden="true" />
                    Review storyboard
                  </Link>
                  <Link
                    to="/"
                    className="inline-flex items-center gap-1.5 rounded-[10px] border border-aivelo-hairline bg-white px-4 py-2.5 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
                  >
                    Back to Dashboard
                  </Link>
                </div>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-bold text-aivelo-ink">Generation Pipeline</h2>
                <span className="rounded-full bg-[#EEECFF] px-2.5 py-0.5 text-[11px] font-semibold text-aivelo-primary">
                  {completedCount} / {STAGES.length} completed
                </span>
              </div>
            </div>

            <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Generation stages">
              {STAGES.map((stageInfo, idx) => (
                <li
                  key={stageInfo.key}
                  className="flex items-start gap-3 rounded-xl border border-aivelo-hairline bg-white p-4 shadow-sm"
                >
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-aivelo-accent"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-aivelo-primary">
                      Stage 0{idx + 1} · Completed
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-aivelo-ink">
                      {idx + 1}. {stageInfo.label}
                    </p>
                    <p className="mt-0.5 text-xs text-aivelo-muted">{stageInfo.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
      ) : (
        /* ── Progress / Active / Failed View (matches Aivelo - Video Generation Progress mockup) ── */
        <div className="space-y-5">
          <section className="rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-card">
            <div className="grid items-center gap-6 md:grid-cols-[1fr_220px]">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wide">
                  <span className="rounded-full bg-[#EEECFF] px-2.5 py-0.5 text-aivelo-primary">
                    AI Video Production
                  </span>
                  <span className="text-aivelo-muted">Step 03 / 04</span>
                </div>

                <h1 className="text-3xl font-bold tracking-tight text-aivelo-ink">
                  Your video is coming to life
                </h1>
                <p className="text-sm text-aivelo-muted">
                  Aivelo is turning your approved storyboard into a narrated educational video. You
                  can leave this page — generation will continue in the background.
                </p>

                <p className="text-base font-bold text-aivelo-ink">{project.title}</p>

                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="rounded-lg border border-aivelo-hairline bg-[#FAF9FF] px-2.5 py-1 font-medium text-aivelo-ink">
                    Approved storyboard: Version {latestJob.storyboardVersion}
                  </span>
                  {summary?.sceneCount ? (
                    <span className="rounded-lg border border-aivelo-hairline bg-[#FAF9FF] px-2.5 py-1 font-medium text-aivelo-ink">
                      {summary.sceneCount} scenes
                    </span>
                  ) : null}
                  <span className="rounded-lg border border-aivelo-hairline bg-[#FAF9FF] px-2.5 py-1 font-medium text-aivelo-ink">
                    Narrator: {voiceLabel}
                  </span>
                  <span className="rounded-lg border border-aivelo-hairline bg-[#FAF9FF] px-2.5 py-1 font-medium text-aivelo-ink">
                    Vertical 1080p
                  </span>
                  <span className="rounded-lg border border-aivelo-hairline bg-[#FAF9FF] px-2.5 py-1 font-medium text-aivelo-ink">
                    ~60–90 seconds
                  </span>
                </div>
              </div>

              <div
                aria-hidden="true"
                className="hidden h-40 flex-col items-center justify-center rounded-2xl border border-aivelo-hairline bg-[#F6F5FF] p-4 md:flex"
              >
                <div className="flex h-16 w-12 items-center justify-center rounded-xl bg-aivelo-accent/15 text-aivelo-accent">
                  <Play className="h-6 w-6 fill-current" />
                </div>
                <div className="mt-3 flex items-end gap-1">
                  {[12, 22, 16, 26, 18, 24, 14].map((h, i) => (
                    <span
                      key={i}
                      style={{ height: `${h}px` }}
                      className="w-1.5 rounded-full bg-aivelo-accent/60"
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Real Stage Progress Bar (no fabricated percentages) */}
            <div className="mt-6 space-y-2 border-t border-aivelo-hairline pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-aivelo-ink">
                    {latestJob.status === GenerationJobStatus.QUEUED
                      ? 'Queued for worker'
                      : latestJob.status === GenerationJobStatus.RUNNING
                        ? 'Production in progress'
                        : latestJob.status === GenerationJobStatus.CANCEL_REQUESTED
                          ? 'Cancelling…'
                          : latestJob.status === GenerationJobStatus.CANCELLED
                            ? 'Generation cancelled'
                            : 'Generation paused'}
                  </span>
                  <span className="rounded-full bg-[#EEECFF] px-2.5 py-0.5 font-semibold text-aivelo-primary">
                    {completedCount} of {STAGES.length} stages
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {(latestJob.status === GenerationJobStatus.QUEUED ||
                    latestJob.status === GenerationJobStatus.RUNNING) && (
                    <button
                      type="button"
                      disabled={cancelMutation.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            'Cancel video generation? You can start a new generation anytime.',
                          )
                        ) {
                          cancelMutation.mutate(latestJob.id);
                        }
                      }}
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                    >
                      {cancelMutation.isPending ? 'Cancelling…' : 'Cancel generation'}
                    </button>
                  )}

                  {latestJob.status === GenerationJobStatus.CANCELLED &&
                  project.approvedStoryboardVersionId ? (
                    <button
                      type="button"
                      disabled={startMutation.isPending}
                      onClick={() => startMutation.mutate()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-aivelo-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-aivelo-accent-hover disabled:opacity-60"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      {startMutation.isPending ? 'Starting…' : 'Start new generation'}
                    </button>
                  ) : null}

                  {latestJob.status === GenerationJobStatus.FAILED && latestJob.error?.retryable ? (
                    <button
                      type="button"
                      disabled={retryMutation.isPending}
                      onClick={() => retryMutation.mutate(latestJob.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-aivelo-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-aivelo-accent-hover disabled:opacity-60"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      {retryMutation.isPending ? 'Retrying…' : 'Retry generation'}
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEECFF]">
                <div
                  className="h-full rounded-full bg-aivelo-accent transition-all duration-300"
                  style={{ width: `${Math.max(8, (completedCount / STAGES.length) * 100)}%` }}
                />
              </div>
            </div>

            {/* 5-Stage Generation Pipeline */}
            <div className="mt-6 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <h2 className="text-sm font-bold text-aivelo-ink">5-Stage Generation Pipeline</h2>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-aivelo-muted">
                  {isActiveJobStatus(latestJob.status) ? 'Pipeline Active' : latestJob.status}
                </span>
              </div>

              <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Generation stages">
                {STAGES.map((stageInfo, idx) => {
                  const isDone = latestJob.completedStages.includes(stageInfo.key);
                  const isCurrent =
                    isActiveJobStatus(latestJob.status) &&
                    latestJob.stage === stageInfo.key &&
                    !isDone;
                  const isFailedHere =
                    latestJob.status === GenerationJobStatus.FAILED &&
                    latestJob.stage === stageInfo.key;

                  return (
                    <li
                      key={stageInfo.key}
                      className={`flex flex-col justify-between gap-3 rounded-xl border p-4 transition-colors ${
                        isCurrent
                          ? 'border-aivelo-accent/50 bg-[#F5F4FF]'
                          : isDone
                            ? 'border-emerald-200 bg-emerald-50/40'
                            : isFailedHere
                              ? 'border-red-200 bg-red-50/50'
                              : 'border-aivelo-hairline bg-[#FAF9FF]'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 shrink-0">
                          {isDone ? (
                            <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                          ) : isFailedHere ? (
                            <XCircle className="h-5 w-5 text-red-600" aria-hidden="true" />
                          ) : isCurrent ? (
                            <Loader2
                              className="h-5 w-5 animate-spin text-aivelo-accent"
                              aria-hidden="true"
                            />
                          ) : latestJob.status === GenerationJobStatus.QUEUED && idx === 0 ? (
                            <Clock className="h-5 w-5 text-aivelo-primary" aria-hidden="true" />
                          ) : (
                            <Circle className="h-5 w-5 text-aivelo-muted/40" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="text-sm font-bold text-aivelo-ink">
                            {idx + 1}. {stageInfo.label}
                          </span>
                          <p className="mt-0.5 text-xs text-aivelo-muted">
                            {stageInfo.description}
                          </p>
                        </div>
                      </div>

                      <span className="text-[11px] font-semibold text-aivelo-primary">
                        {isDone
                          ? 'Completed'
                          : isFailedHere
                            ? 'Failed'
                            : isCurrent
                              ? stageInfo.key === GenerationStage.RENDERING_VIDEO &&
                                typeof latestJob.progressPercent === 'number'
                                ? `In progress · ${latestJob.progressPercent}%`
                                : 'In progress'
                              : 'Pending'}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>

            {latestJob.status === GenerationJobStatus.FAILED && latestJob.error ? (
              <div
                role="alert"
                className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700"
              >
                <p className="font-semibold">Generation stopped</p>
                <p className="mt-1">{latestJob.error.message}</p>
              </div>
            ) : null}

            {latestJob.status === GenerationJobStatus.CANCELLED ? (
              <div
                role="status"
                className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800"
              >
                Generation was cancelled. You can adjust your storyboard or start a new generation
                job anytime.
              </div>
            ) : null}
          </section>

          {/* Scenes being prepared */}
          {summary?.sceneTitles && summary.sceneTitles.length > 0 ? (
            <section className="space-y-3 rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-aivelo-ink">Scenes being prepared</h2>
                <span className="text-xs text-aivelo-muted">
                  {summary.sceneTitles.length} storyboard scenes
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {summary.sceneTitles.map((sceneTitle, idx) => (
                  <div
                    key={`${idx}-${sceneTitle}`}
                    className="rounded-xl border border-aivelo-hairline bg-[#FAF9FF] p-3"
                  >
                    <p className="truncate text-xs font-bold text-aivelo-ink">
                      {idx + 1}. {sceneTitle}
                    </p>
                    <span className="mt-1.5 inline-block rounded-full bg-[#EEECFF] px-2 py-0.5 text-[10px] font-semibold text-aivelo-primary">
                      {latestJob.completedStages.includes(GenerationStage.PREPARING_SCENES)
                        ? 'Prepared'
                        : 'Preparing'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Safe-to-leave banner */}
          <section className="flex flex-col justify-between gap-4 rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEECFF] text-aivelo-primary">
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-bold text-aivelo-ink">You can safely leave this page</p>
                <p className="mt-0.5 text-xs text-aivelo-muted">
                  Your video is being generated in the background. Closing this tab will not stop
                  the process.
                </p>
              </div>
            </div>
            <Link
              to="/"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-[10px] bg-aivelo-accent px-4 py-2 text-xs font-semibold text-white hover:bg-aivelo-accent-hover"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Dashboard
            </Link>
          </section>

          {/* Collapsible Current Operation Information */}
          <section className="rounded-2xl border border-aivelo-hairline bg-white shadow-card">
            <button
              type="button"
              onClick={() => setShowOpInfo((prev) => !prev)}
              className="flex w-full items-center justify-between px-5 py-3.5 text-xs font-semibold text-aivelo-ink"
            >
              <span>Current operation information</span>
              <ChevronDown
                className={`h-4 w-4 text-aivelo-muted transition-transform ${showOpInfo ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {showOpInfo ? (
              <div className="grid gap-3 border-t border-aivelo-hairline px-5 py-4 text-xs text-aivelo-muted sm:grid-cols-4">
                <div>
                  <span className="font-semibold text-aivelo-ink">Job ID:</span> {latestJob.id}
                </div>
                <div>
                  <span className="font-semibold text-aivelo-ink">Storyboard:</span> v
                  {latestJob.storyboardVersion}
                </div>
                <div>
                  <span className="font-semibold text-aivelo-ink">Attempt:</span>{' '}
                  {latestJob.attempt} of {latestJob.maxAttempts}
                </div>
                <div>
                  <span className="font-semibold text-aivelo-ink">Captions:</span>{' '}
                  {summary?.captionCount ?? 'Pending'}
                </div>
              </div>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}
