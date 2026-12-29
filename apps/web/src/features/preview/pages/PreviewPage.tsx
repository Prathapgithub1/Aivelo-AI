import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CURATED_VOICE_PRESETS,
  VideoStatus,
  type VideoVersionDto,
} from '@aivelo/shared';
import axios from 'axios';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Film,
  Lock,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { LoadingState } from '@/components/common/LoadingState';
import { IdeaStepper } from '@/features/idea/components/IdeaStepper';
import { startGenerationJob } from '@/services/generation';
import { getProject } from '@/services/projects';
import {
  approveVideoVersion,
  getAssetAccessUrl,
  getVideoDownloadUrl,
  listProjectVideos,
} from '@/services/videos';

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PreviewPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);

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

  const videos = videosQuery.data ?? [];
  const activeVideo: VideoVersionDto | null =
    videos.find((v) => v.id === selectedVideoId) ?? videos[0] ?? null;

  const videoAccessQuery = useQuery({
    queryKey: ['asset-access', activeVideo?.videoAssetId],
    queryFn: () => getAssetAccessUrl(activeVideo!.videoAssetId),
    enabled: Boolean(activeVideo?.videoAssetId),
    staleTime: 60_000,
    retry: false,
  });

  const thumbnailAccessQuery = useQuery({
    queryKey: ['asset-access', activeVideo?.thumbnailAssetId],
    queryFn: () => getAssetAccessUrl(activeVideo!.thumbnailAssetId!),
    enabled: Boolean(activeVideo?.thumbnailAssetId),
    staleTime: 60_000,
    retry: false,
  });

  const approveMutation = useMutation({
    mutationFn: (videoVersionId: string) => approveVideoVersion(projectId, videoVersionId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['videos', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
      ]);
    },
  });

  const regenerateMutation = useMutation({
    mutationFn: (storyboardVersionId: string) =>
      startGenerationJob(projectId, { storyboardVersionId }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['generation-jobs', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
      ]);
      navigate(`/projects/${projectId}/generation`);
    },
  });

  const handleDownload = async () => {
    if (!activeVideo) return;
    setDownloadError(null);
    setIsDownloading(true);
    try {
      const downloadInfo = await getVideoDownloadUrl(projectId, activeVideo.id);
      const link = document.createElement('a');
      link.href = downloadInfo.url;
      link.download = downloadInfo.filename;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      const apiMsg = axios.isAxiosError(err)
        ? (err.response?.data as { error?: { message?: string } } | undefined)?.error?.message
        : undefined;
      setDownloadError(apiMsg || 'Could not generate download link. Please try again.');
    } finally {
      setIsDownloading(false);
    }
  };

  if (projectQuery.isLoading || videosQuery.isLoading) {
    return <LoadingState label="Loading video preview…" />;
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

  if (videosQuery.isError) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <IdeaStepper currentStep={4} projectId={projectId} />
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
          <p className="text-sm font-semibold text-red-700">
            Could not load generated video versions.
          </p>
          <button
            type="button"
            onClick={() => void videosQuery.refetch()}
            className="mt-4 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const project = projectQuery.data;
  const mediaMissing =
    axios.isAxiosError(videoAccessQuery.error) && videoAccessQuery.error.response?.status === 409;
  const mutationError = approveMutation.error || regenerateMutation.error;
  const mutationErrorMsg = axios.isAxiosError(mutationError)
    ? (mutationError.response?.data as { error?: { message?: string } } | undefined)?.error?.message
    : mutationError instanceof Error
      ? mutationError.message
      : null;

  const voiceLabel =
    CURATED_VOICE_PRESETS.find((v) => v.id === activeVideo?.voicePresetId)?.label ??
    'Indian English';

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-10">
      <IdeaStepper
        currentStep={4}
        projectId={projectId}
        unlockedSteps={{ 1: true, 2: true, 3: true, 4: true }}
      />

      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-aivelo-muted">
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

      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-aivelo-ink">
            Preview &amp; export video
          </h1>
          <p className="mt-1 text-sm text-aivelo-muted">
            Review your rendered 9:16 MP4 video, approve the validated version, or download it
            directly to your device.
          </p>
        </div>

        {videos.length > 0 && activeVideo ? (
          <select
            aria-label="Select video version"
            value={activeVideo.id}
            onChange={(e) => {
              setSelectedVideoId(e.target.value);
              setDownloadError(null);
            }}
            className="rounded-lg border border-aivelo-hairline bg-white px-3 py-2 text-xs font-semibold text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
          >
            {videos.map((v) => (
              <option key={v.id} value={v.id}>
                Video v{v.version}
                {v.status === VideoStatus.APPROVED ? ' (Approved)' : ''}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {mutationErrorMsg ? (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{mutationErrorMsg}</span>
        </div>
      ) : null}

      {downloadError ? (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{downloadError}</span>
        </div>
      ) : null}

      {!activeVideo ? (
        <section className="rounded-2xl border border-aivelo-hairline bg-white p-10 text-center shadow-card">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEECFF] text-aivelo-primary">
            <Film className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-aivelo-ink">No rendered video yet</h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-aivelo-muted">
            Generate your approved storyboard on Step 3 first. Once rendering and validation pass,
            your playable MP4 will appear here.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              to={`/projects/${projectId}/generation`}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-aivelo-accent px-5 py-2.5 text-xs font-semibold text-white hover:bg-aivelo-accent-hover"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Go to Generation
            </Link>
          </div>
        </section>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
          {/* Left: Vertical 9:16 HTML5 Video Player */}
          <div className="flex flex-col items-center">
            <div className="relative w-full max-w-[340px] overflow-hidden rounded-3xl border border-aivelo-hairline bg-[#131836] shadow-xl">
              {videoAccessQuery.isLoading ? (
                <div className="flex aspect-[9/16] items-center justify-center text-xs text-white/75">
                  Loading signed playback URL…
                </div>
              ) : mediaMissing ? (
                <div className="flex aspect-[9/16] flex-col items-center justify-center gap-3 p-6 text-center text-white">
                  <AlertTriangle className="h-8 w-8 text-amber-300" aria-hidden="true" />
                  <p className="text-sm font-bold">Media file missing from storage</p>
                  <p className="text-xs text-white/75">
                    This video asset is no longer available in private storage. Regenerate to
                    create a new reviewable version.
                  </p>
                  <button
                    type="button"
                    disabled={regenerateMutation.isPending}
                    onClick={() => regenerateMutation.mutate(activeVideo.storyboardVersionId)}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-aivelo-accent px-4 py-2 text-xs font-semibold text-white hover:bg-aivelo-accent-hover disabled:opacity-60"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    {regenerateMutation.isPending ? 'Starting…' : 'Regenerate video'}
                  </button>
                </div>
              ) : videoAccessQuery.isError ? (
                <div className="flex aspect-[9/16] flex-col items-center justify-center gap-3 p-6 text-center text-white">
                  <AlertCircle className="h-7 w-7 text-red-300" aria-hidden="true" />
                  <p className="text-xs text-white/80">Could not load signed playback URL.</p>
                  <button
                    type="button"
                    onClick={() => void videoAccessQuery.refetch()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retry
                  </button>
                </div>
              ) : (
                <video
                  key={videoAccessQuery.data?.url}
                  src={videoAccessQuery.data?.url}
                  poster={thumbnailAccessQuery.data?.url}
                  controls
                  playsInline
                  preload="metadata"
                  onError={() => {
                    void videoAccessQuery.refetch();
                  }}
                  className="aspect-[9/16] w-full bg-black object-contain"
                >
                  Your browser does not support HTML5 video playback.
                </video>
              )}
            </div>
          </div>

          {/* Right: Metadata, Validation & Export Actions */}
          <div className="space-y-5">
            <section className="space-y-5 rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {activeVideo.status === VideoStatus.APPROVED ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      Approved · v{activeVideo.version}
                    </span>
                  ) : activeVideo.outputValidated ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEECFF] px-3 py-1 text-xs font-semibold text-aivelo-primary">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      Validated · Ready for review
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Validation failed
                    </span>
                  )}
                  <span className="rounded-full bg-aivelo-bg px-2.5 py-1 text-[11px] font-medium text-aivelo-muted">
                    Storyboard v{activeVideo.storyboardVersion}
                  </span>
                </div>
              </div>

              <div>
                <h2 className="text-2xl font-bold tracking-tight text-aivelo-ink">
                  {activeVideo.title}
                </h2>
                <p className="mt-1 text-xs text-aivelo-muted">
                  Narrator: {voiceLabel} · Language: {activeVideo.language.toUpperCase()}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-aivelo-hairline bg-[#FAF9FF] p-4 sm:grid-cols-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                    Duration
                  </p>
                  <p className="mt-1 text-sm font-bold text-aivelo-ink">
                    {formatDuration(activeVideo.durationSeconds)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                    Resolution
                  </p>
                  <p className="mt-1 text-sm font-bold text-aivelo-ink">
                    {activeVideo.width} × {activeVideo.height}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                    Frame rate
                  </p>
                  <p className="mt-1 text-sm font-bold text-aivelo-ink">{activeVideo.fps} FPS</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                    Codec
                  </p>
                  <p className="mt-1 text-sm font-bold text-aivelo-ink">
                    {activeVideo.videoCodec.toUpperCase()}
                    {activeVideo.audioCodec ? ` / ${activeVideo.audioCodec.toUpperCase()}` : ''}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                    File size
                  </p>
                  <p className="mt-1 text-sm font-bold text-aivelo-ink">
                    {formatBytes(activeVideo.byteLength)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                    Captions
                  </p>
                  <p className="mt-1 text-sm font-bold text-aivelo-primary">
                    {activeVideo.captionCount} cues
                  </p>
                </div>
              </div>

              <div className="text-[11px] text-aivelo-muted">
                <span className="font-semibold text-aivelo-ink">SHA-256:</span>{' '}
                <code className="rounded bg-aivelo-bg px-1.5 py-0.5 text-[10px]">
                  {activeVideo.sha256Checksum.slice(0, 16)}…{activeVideo.sha256Checksum.slice(-8)}
                </code>
              </div>

              {/* Primary Export & Approval Actions */}
              <div className="flex flex-wrap items-center gap-3 border-t border-aivelo-hairline pt-4">
                {activeVideo.status !== VideoStatus.APPROVED ? (
                  <button
                    type="button"
                    disabled={
                      !activeVideo.outputValidated || approveMutation.isPending || mediaMissing
                    }
                    onClick={() => approveMutation.mutate(activeVideo.id)}
                    className="inline-flex items-center gap-2 rounded-[10px] bg-aivelo-accent px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    {approveMutation.isPending ? 'Approving…' : 'Approve video'}
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={isDownloading || mediaMissing}
                  onClick={() => void handleDownload()}
                  className="inline-flex items-center gap-2 rounded-[10px] border border-aivelo-hairline bg-white px-4 py-2.5 text-xs font-semibold text-aivelo-ink hover:bg-[#F5F4FF] disabled:opacity-50"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  {isDownloading ? 'Preparing link…' : 'Download MP4'}
                </button>

                <Link
                  to={`/projects/${projectId}/storyboard`}
                  className="inline-flex items-center gap-1.5 rounded-[10px] border border-aivelo-hairline bg-aivelo-bg/50 px-4 py-2.5 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Request revision
                </Link>

                {activeVideo.status === VideoStatus.APPROVED && activeVideo.outputValidated ? (
                  <Link
                    to={`/projects/${projectId}/publish`}
                    className="inline-flex items-center gap-1.5 rounded-[10px] bg-aivelo-accent px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover"
                  >
                    Publish to Instagram →
                  </Link>
                ) : null}
              </div>

              <p className="text-[11px] text-aivelo-muted">
                Playback and download links are short-lived signed URLs from private storage. No
                Instagram connection is required to download your MP4.
              </p>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
