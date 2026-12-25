import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CURATED_VOICE_PRESETS,
  OperationStatus,
  StoryboardStatus,
  type OperationDto,
  type StoryboardGenerationResultDto,
  type StoryboardSceneDto,
  type StoryboardVersionDto,
} from '@aivelo/shared';
import axios from 'axios';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Loader2,
  Lock,
  Pencil,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { LoadingState } from '@/components/common/LoadingState';
import { IdeaStepper } from '@/features/idea/components/IdeaStepper';
import { SceneCard } from '@/features/storyboard/components/SceneCard';
import { getOperation } from '@/services/brainstorms';
import { startGenerationJob } from '@/services/generation';
import { getIdeaDraft } from '@/services/ideaDraft';
import { getProject } from '@/services/projects';
import {
  approveStoryboardVersion,
  createStoryboard,
  listStoryboardVersions,
  requestStoryboardRevision,
  updateStoryboardDraft,
} from '@/services/storyboards';

const QUICK_REFINEMENTS = [
  'Explain this more simply',
  'Make it suitable for beginners',
  'Add a practical example',
  'Make the narration shorter',
  'Improve the opening hook',
  'Add more detail to a scene',
] as const;

const POLL_INTERVAL_MS = 1_500;
const MAX_POLL_ATTEMPTS = 60;

export function StoryboardPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const initialOpId = searchParams.get('op');

  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftObjective, setDraftObjective] = useState('');
  const [draftScenes, setDraftScenes] = useState<StoryboardSceneDto[]>([]);
  const [isDirty, setIsDirty] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveErrorIsConflict, setSaveErrorIsConflict] = useState(false);

  const [editingTitle, setEditingTitle] = useState(false);
  const [editingObjective, setEditingObjective] = useState(false);
  const [collapsedSceneIds, setCollapsedSceneIds] = useState<Set<string>>(new Set());
  const [showFullNarration, setShowFullNarration] = useState(false);

  const [refineText, setRefineText] = useState('');
  const [targetScene, setTargetScene] = useState<StoryboardSceneDto | null>(null);

  const [activeOp, setActiveOp] = useState<OperationDto<StoryboardGenerationResultDto> | null>(null);
  const [opError, setOpError] = useState<string | null>(null);
  const [isStartingOp, setIsStartingOp] = useState(false);
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);
  const [isApproving, setIsApproving] = useState(false);

  const mountedRef = useRef(true);
  const prevProjectIdRef = useRef(projectId);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refineInputRef = useRef<HTMLTextAreaElement | null>(null);
  const loadedKeyRef = useRef<string | null>(null);

  // Refs to prevent stale closures and serialize concurrent autosave requests.
  const draftRevisionRef = useRef(1);
  const draftTitleRef = useRef('');
  const draftObjectiveRef = useRef('');
  const draftScenesRef = useRef<StoryboardSceneDto[]>([]);
  const activeVersionRef = useRef<StoryboardVersionDto | null>(null);
  const dirtySeqRef = useRef(0);
  const isDirtyRef = useRef(false);
  const inFlightSaveRef = useRef<Promise<boolean> | null>(null);
  const pendingSaveRef = useRef<{
    version: StoryboardVersionDto;
    title: string;
    objective: string;
    scenes: StoryboardSceneDto[];
    seq: number;
  } | null>(null);

  const projectQuery = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => getProject(projectId),
    enabled: Boolean(projectId),
  });

  const draftQuery = useQuery({
    queryKey: ['idea-draft', projectId],
    queryFn: () => getIdeaDraft(projectId),
    enabled: Boolean(projectId),
  });

  const versionsQuery = useQuery({
    queryKey: ['storyboards', projectId],
    queryFn: () => listStoryboardVersions(projectId),
    enabled: Boolean(projectId),
  });

  const versions = versionsQuery.data ?? [];
  const activeVersion: StoryboardVersionDto | null =
    versions.find((v) => v.id === selectedVersionId) ?? versions[0] ?? null;

  const isEditable = activeVersion?.status === StoryboardStatus.DRAFT;

  activeVersionRef.current = activeVersion;
  isDirtyRef.current = isDirty;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, []);

  // Reset all local editor state when navigating between projects.
  useEffect(() => {
    if (prevProjectIdRef.current === projectId) return;
    prevProjectIdRef.current = projectId;
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    loadedKeyRef.current = null;
    pendingSaveRef.current = null;
    inFlightSaveRef.current = null;
    dirtySeqRef.current = 0;
    draftRevisionRef.current = 1;
    draftTitleRef.current = '';
    draftObjectiveRef.current = '';
    draftScenesRef.current = [];
    setSelectedVersionId(null);
    setDraftTitle('');
    setDraftObjective('');
    setDraftScenes([]);
    setIsDirty(false);
    isDirtyRef.current = false;
    setSaveState('saved');
    setSaveError(null);
    setSaveErrorIsConflict(false);
    setEditingTitle(false);
    setEditingObjective(false);
    setCollapsedSceneIds(new Set());
    setShowFullNarration(false);
    setRefineText('');
    setTargetScene(null);
    setActiveOp(null);
    setOpError(null);
    setIsStartingOp(false);
    setApprovalNotice(null);
    setIsApproving(false);
  }, [projectId]);

  // Warn before closing or reloading tab while edits are unsaved or saving.
  useEffect(() => {
    if (!isDirty && saveState !== 'saving') return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty, saveState]);

  // Hydrate editable fields when activeVersion switches or loads.
  useEffect(() => {
    if (!activeVersion) return;
    const key = `${activeVersion.id}:${activeVersion.revision}:${activeVersion.status}`;
    if (loadedKeyRef.current === key || isDirty) return;
    loadedKeyRef.current = key;
    setSelectedVersionId(activeVersion.id);
    setDraftTitle(activeVersion.title);
    setDraftObjective(activeVersion.learningObjective);
    setDraftScenes(activeVersion.scenes);
    draftTitleRef.current = activeVersion.title;
    draftObjectiveRef.current = activeVersion.learningObjective;
    draftScenesRef.current = activeVersion.scenes;
    draftRevisionRef.current = activeVersion.revision;
    setSaveState('saved');
    setSaveError(null);
    setSaveErrorIsConflict(false);
  }, [activeVersion, isDirty]);

  const stopPolling = () => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const pollOperation = (operationId: string, attempt: number) => {
    stopPolling();
    if (!mountedRef.current) return;
    if (attempt >= MAX_POLL_ATTEMPTS) {
      setOpError(
        'Storyboard generation is still running on the server. Refresh in a moment to view it.',
      );
      return;
    }

    pollTimerRef.current = setTimeout(() => {
      void (async () => {
        try {
          const latest = await getOperation<StoryboardGenerationResultDto>(operationId);
          if (!mountedRef.current) return;
          setActiveOp(latest);
          if (latest.status === OperationStatus.SUCCEEDED && latest.result) {
            setOpError(null);
            setActiveOp(null);
            loadedKeyRef.current = null;
            setIsDirty(false);
            setSelectedVersionId(latest.result.storyboardVersionId);
            await queryClient.invalidateQueries({ queryKey: ['storyboards', projectId] });
            setSearchParams((prev) => {
              const next = new URLSearchParams(prev);
              next.delete('op');
              return next;
            }, { replace: true });
            return;
          }
          if (latest.status === OperationStatus.FAILED) {
            setOpError(latest.error?.message || 'Storyboard generation failed. Please try again.');
            setActiveOp(null);
            setSearchParams((prev) => {
              const next = new URLSearchParams(prev);
              next.delete('op');
              return next;
            }, { replace: true });
            return;
          }
          pollOperation(operationId, attempt + 1);
        } catch (err) {
          if (!mountedRef.current) return;
          const status = axios.isAxiosError(err) ? err.response?.status : undefined;
          if (status === 401 || status === 403 || status === 404) {
            setOpError('This generation operation is no longer accessible.');
            setActiveOp(null);
            return;
          }
          pollOperation(operationId, attempt + 1);
        }
      })();
    }, POLL_INTERVAL_MS);
  };

  // Resume polling if navigated with ?op=<operationId>
  useEffect(() => {
    if (!initialOpId) return;
    setOpError(null);
    setActiveOp({
      id: initialOpId,
      projectId,
      type: 'STORYBOARD_CREATE' as OperationDto<StoryboardGenerationResultDto>['type'],
      status: OperationStatus.RUNNING,
      result: null,
      error: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      completedAt: null,
    });
    pollOperation(initialOpId, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOpId, projectId]);

  const runSaveRequest = async (
    targetVersion: StoryboardVersionDto,
    nextTitle: string,
    nextObjective: string,
    nextScenes: StoryboardSceneDto[],
    seqAtStart: number,
  ): Promise<boolean> => {
    if (targetVersion.status !== StoryboardStatus.DRAFT) return false;
    setSaveState('saving');
    setSaveError(null);
    setSaveErrorIsConflict(false);
    try {
      const updated = await updateStoryboardDraft(projectId, targetVersion.id, {
        expectedRevision: draftRevisionRef.current,
        title: nextTitle,
        learningObjective: nextObjective,
        scenes: nextScenes,
      });
      if (!mountedRef.current) return false;
      draftRevisionRef.current = updated.revision;
      loadedKeyRef.current = `${updated.id}:${updated.revision}:${updated.status}`;
      queryClient.setQueryData<StoryboardVersionDto[]>(['storyboards', projectId], (prev = []) =>
        prev.map((v) => (v.id === updated.id ? updated : v)),
      );
      if (dirtySeqRef.current === seqAtStart && !pendingSaveRef.current) {
        setIsDirty(false);
        isDirtyRef.current = false;
        setSaveState('saved');
      } else {
        setIsDirty(true);
        isDirtyRef.current = true;
        setSaveState('dirty');
      }
      return true;
    } catch (err) {
      if (!mountedRef.current) return false;
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      const apiMsg = axios.isAxiosError(err)
        ? (err.response?.data as { error?: { message?: string } } | undefined)?.error?.message
        : undefined;
      setSaveState('error');
      setSaveErrorIsConflict(status === 409);
      setSaveError(apiMsg || 'Could not save storyboard changes.');
      return false;
    }
  };

  const persistDraft = async (
    targetVersion: StoryboardVersionDto,
    nextTitle: string,
    nextObjective: string,
    nextScenes: StoryboardSceneDto[],
    seq: number = dirtySeqRef.current,
  ): Promise<boolean> => {
    if (targetVersion.status !== StoryboardStatus.DRAFT) return false;

    if (inFlightSaveRef.current) {
      pendingSaveRef.current = {
        version: targetVersion,
        title: nextTitle,
        objective: nextObjective,
        scenes: nextScenes,
        seq,
      };
      return inFlightSaveRef.current;
    }

    const executeLoop = async (): Promise<boolean> => {
      let ok = await runSaveRequest(targetVersion, nextTitle, nextObjective, nextScenes, seq);
      while (ok && pendingSaveRef.current && mountedRef.current) {
        const queued = pendingSaveRef.current;
        pendingSaveRef.current = null;
        if (queued.version.id !== activeVersionRef.current?.id) {
          break;
        }
        ok = await runSaveRequest(
          queued.version,
          queued.title,
          queued.objective,
          queued.scenes,
          queued.seq,
        );
      }
      if (!ok) {
        pendingSaveRef.current = null;
      }
      return ok;
    };

    const promise = executeLoop().finally(() => {
      inFlightSaveRef.current = null;
    });
    inFlightSaveRef.current = promise;
    return promise;
  };

  const scheduleAutosave = (
    nextTitle: string,
    nextObjective: string,
    nextScenes: StoryboardSceneDto[],
  ) => {
    if (!activeVersion || !isEditable) return;
    dirtySeqRef.current += 1;
    const seq = dirtySeqRef.current;
    draftTitleRef.current = nextTitle;
    draftObjectiveRef.current = nextObjective;
    draftScenesRef.current = nextScenes;
    setIsDirty(true);
    isDirtyRef.current = true;
    setSaveState('dirty');
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    const versionSnapshot = activeVersion;
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;
      void persistDraft(versionSnapshot, nextTitle, nextObjective, nextScenes, seq);
    }, 1000);
  };

  const handleSaveDraftNow = async (): Promise<boolean> => {
    const versionSnapshot = activeVersionRef.current;
    if (!versionSnapshot || versionSnapshot.status !== StoryboardStatus.DRAFT) return false;
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    return persistDraft(
      versionSnapshot,
      draftTitleRef.current,
      draftObjectiveRef.current,
      draftScenesRef.current,
      dirtySeqRef.current,
    );
  };

  const handleReloadLatest = async () => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    pendingSaveRef.current = null;
    loadedKeyRef.current = null;
    setIsDirty(false);
    isDirtyRef.current = false;
    setSaveError(null);
    setSaveErrorIsConflict(false);
    setSaveState('saved');
    setEditingTitle(false);
    setEditingObjective(false);
    await versionsQuery.refetch();
  };

  const handleGenerateInitial = async () => {
    const idea = draftQuery.data;
    const topic = idea?.topic?.trim() || projectQuery.data?.title || '';
    if (!topic) {
      setOpError('Please add a video topic on the Idea screen first.');
      return;
    }
    const voicePresetId = idea?.voicePresetId ?? 'voice_indian_english_male';
    setIsStartingOp(true);
    setOpError(null);
    try {
      const op = await createStoryboard(projectId, {
        topic,
        audienceContext: idea?.audienceContext || undefined,
        referenceNotes: idea?.referenceNotes || undefined,
        voicePresetId,
      });
      setActiveOp(op);
      pollOperation(op.id, 0);
    } catch (err) {
      const apiMsg = axios.isAxiosError(err)
        ? (err.response?.data as { error?: { message?: string } } | undefined)?.error?.message
        : undefined;
      setOpError(apiMsg || 'Could not start storyboard generation.');
    } finally {
      setIsStartingOp(false);
    }
  };

  const handleRequestRevision = async (promptOverride?: string) => {
    const text = (promptOverride ?? refineText).trim();
    if (!activeVersion || !text) return;
    setOpError(null);
    setApprovalNotice(null);
    if (isEditable && (isDirtyRef.current || inFlightSaveRef.current)) {
      const saved = await handleSaveDraftNow();
      if (!saved) {
        setOpError('Please save or reload your draft changes before asking AI to revise.');
        return;
      }
    }
    setIsStartingOp(true);
    try {
      const op = await requestStoryboardRevision(projectId, activeVersion.id, {
        request: text,
        ...(targetScene ? { sceneId: targetScene.sceneId } : {}),
      });
      setRefineText('');
      setTargetScene(null);
      setActiveOp(op);
      pollOperation(op.id, 0);
    } catch (err) {
      const apiMsg = axios.isAxiosError(err)
        ? (err.response?.data as { error?: { message?: string } } | undefined)?.error?.message
        : undefined;
      setOpError(apiMsg || 'Could not request AI revision.');
    } finally {
      setIsStartingOp(false);
    }
  };

  const handleApprove = async () => {
    if (!activeVersion) return;
    stopPolling();
    setApprovalNotice(null);
    setSaveError(null);
    setSaveErrorIsConflict(false);
    if (isEditable && (isDirtyRef.current || inFlightSaveRef.current)) {
      const ok = await handleSaveDraftNow();
      if (!ok) return;
    }
    setIsApproving(true);
    try {
      let targetVersion = activeVersion;
      if (activeVersion.status === StoryboardStatus.DRAFT) {
        targetVersion = await approveStoryboardVersion(projectId, activeVersion.id, {
          approved: true,
          expectedRevision: draftRevisionRef.current,
        });
        loadedKeyRef.current = `${targetVersion.id}:${targetVersion.revision}:${targetVersion.status}`;
        setEditingTitle(false);
        setEditingObjective(false);
        queryClient.setQueryData<StoryboardVersionDto[]>(['storyboards', projectId], (prev = []) =>
          prev.map((v) => (v.id === targetVersion.id ? targetVersion : v)),
        );
        // Invalidate immediately so approvedStoryboardVersionId stays fresh even if job start fails.
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
          queryClient.invalidateQueries({ queryKey: ['projects'] }),
        ]);
      }
      await startGenerationJob(projectId, { storyboardVersionId: targetVersion.id });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
      ]);
      navigate(`/projects/${projectId}/generation`);
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      const apiMsg = axios.isAxiosError(err)
        ? (err.response?.data as { error?: { message?: string } } | undefined)?.error?.message
        : undefined;
      setSaveErrorIsConflict(status === 409);
      setSaveError(apiMsg || 'Could not approve this storyboard version.');
    } finally {
      setIsApproving(false);
    }
  };

  const handleSwitchVersion = async (versionId: string) => {
    if (versionId === activeVersion?.id) return;
    if (isEditable && (isDirtyRef.current || inFlightSaveRef.current)) {
      const saved = await handleSaveDraftNow();
      if (!saved) {
        const discard = window.confirm(
          'Your unsaved changes could not be saved. Switch versions and discard them?',
        );
        if (!discard) return;
      }
    }
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    pendingSaveRef.current = null;
    setIsDirty(false);
    isDirtyRef.current = false;
    setSaveError(null);
    setSaveErrorIsConflict(false);
    setEditingTitle(false);
    setEditingObjective(false);
    loadedKeyRef.current = null;
    setSelectedVersionId(versionId);
    setApprovalNotice(null);
  };

  const handleToggleScene = (sceneId: string) => {
    setCollapsedSceneIds((prev) => {
      const next = new Set(prev);
      if (next.has(sceneId)) next.delete(sceneId);
      else next.add(sceneId);
      return next;
    });
  };

  const allCollapsed =
    draftScenes.length > 0 && draftScenes.every((s) => collapsedSceneIds.has(s.sceneId));

  const handleCollapseAllToggle = () => {
    if (allCollapsed) {
      setCollapsedSceneIds(new Set());
    } else {
      setCollapsedSceneIds(new Set(draftScenes.map((s) => s.sceneId)));
    }
  };

  const isGenerating =
    isStartingOp ||
    activeOp?.status === OperationStatus.QUEUED ||
    activeOp?.status === OperationStatus.RUNNING;

  if (projectQuery.isLoading || versionsQuery.isLoading || draftQuery.isLoading) {
    return <LoadingState label="Loading storyboard workspace…" />;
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

  if (versionsQuery.isError) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <IdeaStepper currentStep={2} />
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center"
        >
          <p className="text-sm font-semibold text-red-700">
            Could not load storyboard versions right now.
          </p>
          <p className="mt-1 text-xs text-red-600/90">
            To avoid creating duplicate storyboards, please retry loading your existing versions.
          </p>
          <button
            type="button"
            onClick={() => void versionsQuery.refetch()}
            className="mt-4 inline-flex items-center rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const totalDuration = draftScenes.reduce((sum, s) => sum + s.estimatedDurationSeconds, 0);
  const totalWords = draftScenes.reduce(
    (sum, s) => sum + s.narration.trim().split(/\s+/).filter(Boolean).length,
    0,
  );
  const durationOutOfRange = totalDuration < 60 || totalDuration > 90;
  const narratorPreset = CURATED_VOICE_PRESETS.find(
    (p) => p.id === (activeVersion?.voicePresetId ?? draftQuery.data?.voicePresetId),
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-8">
      {/* Stepper */}
      <IdeaStepper
        currentStep={2}
        projectId={projectId}
        unlockedSteps={{
          1: true,
          2: true,
          3: Boolean(
            projectQuery.data.activeGenerationJobId ||
              projectQuery.data.approvedStoryboardVersionId,
          ),
          4: false,
        }}
      />

      {/* Breadcrumb & Heading */}
      <div className="space-y-2">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-aivelo-muted">
          <Link to="/" className="hover:text-aivelo-ink">
            Dashboard
          </Link>
          <span>/</span>
          <Link to="/projects" className="hover:text-aivelo-ink">
            My Projects
          </Link>
          <span>/</span>
          <span className="truncate font-semibold text-aivelo-ink">{projectQuery.data.title}</span>
        </nav>

        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-aivelo-ink">
              Review your storyboard
            </h1>
            <p className="mt-1 text-sm text-aivelo-muted">
              Your idea has been transformed into a complete educational story. Review the narration
              and visuals before generating your video.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {activeVersion ? (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-aivelo-accent/15 bg-[#F5F4FF] px-3 py-1 text-xs font-medium text-aivelo-ink">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      saveState === 'error'
                        ? 'bg-red-500'
                        : saveState === 'dirty' || saveState === 'saving'
                          ? 'bg-amber-500'
                          : 'bg-aivelo-accent'
                    }`}
                  />
                  {saveState === 'saving'
                    ? 'Saving…'
                    : saveState === 'dirty'
                      ? 'Unsaved changes'
                      : saveState === 'error'
                        ? 'Save failed'
                        : 'All changes saved'}
                </span>

                <select
                  aria-label="Select storyboard version"
                  value={activeVersion.id}
                  onChange={(e) => void handleSwitchVersion(e.target.value)}
                  className="rounded-lg border border-aivelo-hairline bg-white px-3 py-1.5 text-xs font-semibold text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      Version {v.version}
                      {v.status === StoryboardStatus.APPROVED ? ' (Approved)' : ''}
                    </option>
                  ))}
                </select>
              </>
            ) : null}

            <Link
              to={`/projects/${projectId}/notes`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-aivelo-hairline bg-white px-3 py-1.5 text-xs font-semibold text-aivelo-ink hover:bg-[#F5F4FF]"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit idea
            </Link>
          </div>
        </div>
      </div>

      {/* Operation progress / error banners */}
      {isGenerating ? (
        <div
          role="status"
          className="flex items-center gap-3 rounded-2xl border border-aivelo-accent/25 bg-[#F5F4FF] p-5"
        >
          <Loader2 className="h-5 w-5 shrink-0 animate-spin text-aivelo-accent" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold text-aivelo-ink">
              {activeVersion
                ? 'Creating a revised storyboard version with Gemini…'
                : 'Aivelo is crafting your script, learning objective, and scene-by-scene storyboard…'}
            </p>
            <p className="text-xs text-aivelo-muted">
              This usually takes 5–15 seconds. You can safely stay here while we finish.
            </p>
          </div>
        </div>
      ) : null}

      {opError ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-700"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{opError}</span>
          </div>
          {!activeVersion ? (
            <button
              type="button"
              onClick={() => void handleGenerateInitial()}
              className="shrink-0 rounded-lg border border-red-200 bg-white px-3 py-1 font-semibold hover:bg-red-100"
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {draftQuery.isError && !activeVersion ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800"
        >
          <span>Could not load your saved teaching notes. Retry before generating so your notes and voice selection are included.</span>
          <button
            type="button"
            onClick={() => void draftQuery.refetch()}
            className="shrink-0 rounded-lg border border-amber-200 bg-white px-3 py-1 font-semibold hover:bg-amber-100"
          >
            Retry
          </button>
        </div>
      ) : null}

      {saveError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700"
        >
          <span>{saveError}</span>
          {saveErrorIsConflict ? (
            <button
              type="button"
              onClick={() => void handleReloadLatest()}
              className="shrink-0 rounded-lg border border-red-200 bg-white px-3 py-1 font-semibold text-red-700 hover:bg-red-100"
            >
              Reload latest
            </button>
          ) : null}
        </div>
      ) : null}

      {approvalNotice ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{approvalNotice}</span>
        </div>
      ) : null}

      {/* Empty state if no storyboard version yet */}
      {!activeVersion && !isGenerating ? (
        <section className="rounded-2xl border border-aivelo-hairline bg-white p-10 text-center shadow-card">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEECFF] text-aivelo-primary">
            <Sparkles className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-aivelo-ink">Ready to generate your storyboard?</h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-aivelo-muted">
            Aivelo will transform your teaching notes and chosen narrator voice into a 6–8 scene
            educational storyboard ready for review.
          </p>
          <button
            type="button"
            onClick={() => void handleGenerateInitial()}
            className="mt-5 inline-flex items-center gap-2 rounded-[10px] bg-aivelo-accent px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Generate storyboard
          </button>
        </section>
      ) : null}

      {/* Main Storyboard View */}
      {activeVersion ? (
        <>
          {/* 6-column metadata summary strip */}
          <section className="grid grid-cols-2 gap-4 rounded-2xl border border-aivelo-hairline bg-white px-5 py-4 shadow-card sm:grid-cols-3 lg:grid-cols-6">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                Topic
              </div>
              <div className="mt-0.5 truncate text-xs font-bold text-aivelo-ink">
                {projectQuery.data.title}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                Audience
              </div>
              <div className="mt-0.5 truncate text-xs font-bold text-aivelo-ink">
                {activeVersion.audience}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                Narrator
              </div>
              <div className="mt-0.5 truncate text-xs font-bold text-aivelo-ink">
                {narratorPreset?.label ?? 'Indian English'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                Est. duration
              </div>
              <div className="mt-0.5 text-xs font-bold text-aivelo-ink">
                {totalDuration} seconds
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                Scenes count
              </div>
              <div className="mt-0.5 text-xs font-bold text-aivelo-ink">
                {draftScenes.length} scenes
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                Status
              </div>
              <div className="mt-0.5">
                {activeVersion.status === StoryboardStatus.APPROVED ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Approved
                  </span>
                ) : (
                  <span className="inline-flex rounded-full bg-[#EEECFF] px-2.5 py-0.5 text-[11px] font-semibold text-aivelo-primary">
                    Draft storyboard
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Video Title & Learning Objective */}
          <section className="space-y-4 rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                  Video title
                </div>
                {editingTitle && isEditable ? (
                  <input
                    type="text"
                    maxLength={120}
                    autoFocus
                    value={draftTitle}
                    onBlur={() => setEditingTitle(false)}
                    onChange={(e) => {
                      const next = e.target.value;
                      setDraftTitle(next);
                      scheduleAutosave(next, draftObjectiveRef.current, draftScenesRef.current);
                    }}
                    className="mt-1 w-full rounded-lg border border-aivelo-accent bg-white px-3 py-1.5 text-xl font-bold text-aivelo-ink focus:outline-none"
                  />
                ) : (
                  <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-aivelo-ink">
                    {draftTitle}
                  </h2>
                )}
              </div>
              {isEditable ? (
                <button
                  type="button"
                  aria-label="Edit video title"
                  onClick={() => setEditingTitle((prev) => !prev)}
                  className="rounded-lg p-1.5 text-aivelo-muted hover:bg-[#F5F4FF] hover:text-aivelo-primary"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="flex items-start gap-3 rounded-xl bg-[#F5F4FF] p-3.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-aivelo-accent text-white">
                <Lightbulb className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-primary">
                  Learning objective
                </div>
                {editingObjective && isEditable ? (
                  <textarea
                    aria-label="Edit learning objective"
                    rows={2}
                    maxLength={400}
                    autoFocus
                    value={draftObjective}
                    onBlur={() => setEditingObjective(false)}
                    onChange={(e) => {
                      const next = e.target.value;
                      setDraftObjective(next);
                      scheduleAutosave(draftTitleRef.current, next, draftScenesRef.current);
                    }}
                    className="mt-1 w-full rounded-lg border border-aivelo-accent bg-white px-3 py-1.5 text-xs leading-relaxed text-aivelo-ink focus:outline-none"
                  />
                ) : (
                  <p className="mt-0.5 text-xs leading-relaxed text-aivelo-ink">
                    {draftObjective}
                  </p>
                )}
              </div>
              {isEditable ? (
                <button
                  type="button"
                  aria-label="Edit learning objective"
                  onClick={() => setEditingObjective((prev) => !prev)}
                  className="rounded-lg p-1.5 text-aivelo-primary/70 hover:bg-white hover:text-aivelo-primary"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </section>

          {/* 2-Column Workspace */}
          <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
            {/* Left column: Scene cards + Full narration */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-aivelo-ink">Your storyboard</h2>
                  <p className="text-xs text-aivelo-muted">
                    Review each scene, its narration, and the visual explanation planned by Aivelo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCollapseAllToggle}
                  className="rounded-lg border border-aivelo-hairline bg-white px-3 py-1.5 text-xs font-semibold text-aivelo-ink hover:bg-[#F5F4FF]"
                >
                  {allCollapsed ? 'Expand all' : 'Collapse all'}
                </button>
              </div>

              {draftScenes.map((scene) => (
                <SceneCard
                  key={`${activeVersion.id}-${scene.sceneId}-${activeVersion.status}`}
                  scene={scene}
                  isExpanded={!collapsedSceneIds.has(scene.sceneId)}
                  isEditable={isEditable}
                  onToggleExpand={() => handleToggleScene(scene.sceneId)}
                  onUpdateScene={(updatedScene) => {
                    const nextScenes = draftScenesRef.current.map((s) =>
                      s.sceneId === updatedScene.sceneId ? updatedScene : s,
                    );
                    setDraftScenes(nextScenes);
                    scheduleAutosave(draftTitleRef.current, draftObjectiveRef.current, nextScenes);
                  }}
                  onAskAiRevise={(s) => {
                    setTargetScene(s);
                    refineInputRef.current?.focus();
                    refineInputRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
                  }}
                />
              ))}

              {/* Read complete narration accordion */}
              <div className="rounded-2xl border border-aivelo-hairline bg-white px-5 py-4 shadow-card">
                <button
                  type="button"
                  onClick={() => setShowFullNarration((prev) => !prev)}
                  className="flex w-full items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <BookOpen className="h-4 w-4 text-aivelo-primary" aria-hidden="true" />
                    <span className="text-sm font-bold text-aivelo-ink">
                      Read complete narration
                    </span>
                    <span className="rounded-full bg-[#F5F4FF] px-2.5 py-0.5 text-[11px] font-semibold text-aivelo-primary">
                      {totalWords} words • ~{totalDuration}s
                    </span>
                  </div>
                  {showFullNarration ? (
                    <ChevronUp className="h-4 w-4 text-aivelo-muted" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-aivelo-muted" />
                  )}
                </button>
                {showFullNarration ? (
                  <div className="mt-4 space-y-3 border-t border-aivelo-hairline pt-4 text-sm leading-relaxed text-aivelo-ink">
                    {draftScenes.map((scene) => (
                      <p key={scene.sceneId}>
                        <span className="font-semibold text-aivelo-primary">
                          [Scene {scene.order}]
                        </span>{' '}
                        {scene.narration}
                      </p>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Right sticky sidebar */}
            <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
              {/* Storyboard Summary */}
              <div className="rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card">
                <h3 className="text-sm font-bold text-aivelo-ink">Storyboard Summary</h3>
                <dl className="mt-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <dt className="text-aivelo-muted">Total scenes</dt>
                    <dd className="font-bold text-aivelo-ink">{draftScenes.length}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-aivelo-muted">Estimated total duration</dt>
                    <dd className="font-bold text-aivelo-ink">{totalDuration} seconds</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-aivelo-muted">Narration</dt>
                    <dd className="rounded-full bg-[#EEECFF] px-2 py-0.5 text-[11px] font-semibold text-aivelo-primary">
                      Complete
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-aivelo-muted">Visual plan</dt>
                    <dd className="rounded-full bg-[#EEECFF] px-2 py-0.5 text-[11px] font-semibold text-aivelo-primary">
                      Ready for review
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-aivelo-muted">Unresolved issues</dt>
                    <dd
                      className={`font-bold ${
                        durationOutOfRange ? 'text-amber-700' : 'text-aivelo-ink'
                      }`}
                    >
                      {durationOutOfRange ? 'Check duration' : 'None'}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Refine with AI */}
              <div className="rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EEECFF] text-aivelo-primary">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-aivelo-ink">Refine with AI</h3>
                    <p className="text-[11px] text-aivelo-muted">
                      Tell Aivelo what you&apos;d like to improve.
                    </p>
                  </div>
                </div>

                {targetScene ? (
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-[#EEECFF] px-2.5 py-1.5 text-[11px] font-semibold text-aivelo-primary">
                    <span>Targeting Scene {targetScene.order}: {targetScene.heading}</span>
                    <button
                      type="button"
                      aria-label="Clear targeted scene"
                      onClick={() => setTargetScene(null)}
                      className="ml-2 hover:text-aivelo-ink"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}

                <div className="mt-3 flex flex-col gap-1.5">
                  {QUICK_REFINEMENTS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      disabled={isGenerating}
                      onClick={() => void handleRequestRevision(chip)}
                      className="rounded-lg bg-[#F5F4FF] px-3 py-1.5 text-left text-[11px] font-medium text-aivelo-ink transition-colors hover:bg-[#EEECFF] hover:text-aivelo-primary disabled:opacity-50"
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                <div className="mt-3 flex items-end gap-2">
                  <textarea
                    ref={refineInputRef}
                    aria-label="Ask Aivelo to improve your storyboard"
                    rows={2}
                    maxLength={2000}
                    value={refineText}
                    onChange={(e) => setRefineText(e.target.value)}
                    placeholder="Ask Aivelo to improve your storyboard…"
                    className="flex-1 resize-none rounded-xl border border-aivelo-hairline bg-[#FAF9FF] px-3 py-2 text-xs text-aivelo-ink placeholder:text-aivelo-muted/70 focus:border-aivelo-accent focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Send refinement request"
                    disabled={isGenerating || !refineText.trim()}
                    onClick={() => void handleRequestRevision()}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-aivelo-accent text-white shadow-sm hover:bg-aivelo-accent-hover disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Version History */}
              <div className="rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card">
                <h3 className="text-sm font-bold text-aivelo-ink">Version History</h3>
                <div className="mt-3 space-y-2">
                  {versions.map((v) => {
                    const isCurrent = v.id === activeVersion.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => void handleSwitchVersion(v.id)}
                        className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${
                          isCurrent
                            ? 'border-aivelo-accent/30 bg-[#F5F4FF]'
                            : 'border-aivelo-hairline bg-white hover:bg-aivelo-bg/50'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-bold text-aivelo-ink">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                v.status === StoryboardStatus.APPROVED
                                  ? 'bg-emerald-500'
                                  : 'bg-aivelo-accent'
                              }`}
                            />
                            Version {v.version}
                            {isCurrent ? ' (Current)' : ''}
                          </span>
                          {v.status === StoryboardStatus.APPROVED ? (
                            <span className="text-[10px] font-semibold text-emerald-700">
                              Approved
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-aivelo-muted">
                          {v.changeSummary}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>
          </div>

          {/* Bottom Approval Action Bar */}
          <footer className="flex flex-col justify-between gap-4 rounded-2xl border border-aivelo-hairline bg-white px-5 py-4 shadow-card sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={!isEditable || saveState === 'saving'}
                onClick={() => void handleSaveDraftNow()}
                className="rounded-[10px] border border-aivelo-hairline bg-aivelo-bg/60 px-4 py-2 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg disabled:opacity-50"
              >
                Save draft
              </button>
              <p className="text-xs text-aivelo-muted">
                {activeVersion.status === StoryboardStatus.APPROVED
                  ? `Version ${activeVersion.version} is locked and immutable. Use Refine with AI to create a new draft.`
                  : durationOutOfRange
                    ? `Note: Total duration is ${totalDuration}s (recommended target: 60–90s). Approving will still lock this version.`
                    : 'Your storyboard will be saved as an approved version and used to create the narrated educational video.'}
              </p>
            </div>

            <button
              type="button"
              disabled={isApproving || isGenerating}
              onClick={() => void handleApprove()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-[10px] bg-aivelo-accent px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover disabled:opacity-60"
            >
              {isApproving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Approving…
                </>
              ) : activeVersion.status === StoryboardStatus.APPROVED ? (
                <>
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  Approved · v{activeVersion.version}
                </>
              ) : (
                <>
                  <span>Approve &amp; Generate Video</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
          </footer>
        </>
      ) : null}
    </div>
  );
}
