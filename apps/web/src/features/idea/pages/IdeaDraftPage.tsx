import { useQuery, useQueryClient } from '@tanstack/react-query';
import { INPUT_LIMITS, type BrainstormSuggestionDto, type VoicePresetId } from '@aivelo/shared';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cloud,
  Info,
  Lightbulb,
  Loader2,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { LoadingState } from '@/components/common/LoadingState';
import { useSession } from '@/features/auth/hooks/useSession';
import { AutosaveStatusBadge } from '@/features/idea/components/AutosaveStatusBadge';
import { BrainstormPanel } from '@/features/idea/components/BrainstormPanel';
import { ConflictRecoveryBanner } from '@/features/idea/components/ConflictRecoveryBanner';
import { IdeaStepper } from '@/features/idea/components/IdeaStepper';
import { useIdeaDraftAutosave } from '@/features/idea/hooks/useIdeaDraftAutosave';
import { useVoicePreview } from '@/features/idea/hooks/useVoicePreview';
import { listProjectConversations } from '@/services/brainstorms';
import { getIdeaDraft } from '@/services/ideaDraft';
import { fetchCurrentUser, listVoicePresets } from '@/services/me';
import { getProject } from '@/services/projects';
import { createStoryboard } from '@/services/storyboards';

const VOICE_DESCRIPTIONS: Record<VoicePresetId, string> = {
  voice_indian_english_male: 'Clear, confident and engaging.',
  voice_indian_english_female: 'Warm, expressive and friendly.',
  voice_hindi_male: 'Patient, clear and articulate.',
  voice_hindi_female: 'Warm, clear and welcoming.',
  voice_telugu_male: 'Clear, engaging and professional.',
  voice_telugu_female: 'Clear, polite and knowledgeable.',
};

const NARRATOR_LANGUAGES: ReadonlyArray<{
  code: 'en' | 'hi' | 'te';
  label: string;
  native: string;
}> = [
  { code: 'en', label: 'English', native: 'Indian English' },
  { code: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { code: 'te', label: 'Telugu', native: 'తెలుగు' },
];

const WAVEFORM_BARS = [24, 42, 68, 36, 82, 54, 92, 62, 46, 76, 38, 60, 28];

export function IdeaDraftPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { user } = useSession();
  const queryClient = useQueryClient();

  const [isEditingIdea, setIsEditingIdea] = useState(false);
  const [showBrainstorm, setShowBrainstorm] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState<'en' | 'hi' | 'te'>('en');
  const [storyboardNotice, setStoryboardNotice] = useState<string | null>(null);
  const [isCreatingStoryboard, setIsCreatingStoryboard] = useState(false);
  const {
    playingPresetId,
    loadingPresetId,
    sampleNotice,
    setSampleNotice,
    toggleSample,
    stopPreview,
  } = useVoicePreview();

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

  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: fetchCurrentUser,
  });

  const voicesQuery = useQuery({
    queryKey: ['voice-presets'],
    queryFn: listVoicePresets,
  });

  const conversationsQuery = useQuery({
    queryKey: ['conversations', projectId],
    queryFn: () => listProjectConversations(projectId),
    enabled: Boolean(projectId),
  });

  const autosave = useIdeaDraftAutosave({
    userId: user?.id ?? 'anonymous',
    projectId,
    initialDraft: draftQuery.data ?? null,
  });

  const prefilledProjectRef = useRef<string | null>(null);
  const syncedLangProjectRef = useRef<string | null>(null);
  const ideaSectionRef = useRef<HTMLDivElement | null>(null);
  const {
    isInitialized: isAutosaveInitialized,
    activeProjectId: autosaveActiveProjectId,
    revision: autosaveRevision,
    draft: autosaveDraft,
    recoverableLocalDraft,
    hasUserEdited,
    updateDraft,
  } = autosave;

  // Sync the visible narrator language tab to the saved voice preset once per project load.
  useEffect(() => {
    if (
      !isAutosaveInitialized ||
      autosaveActiveProjectId !== projectId ||
      !voicesQuery.data ||
      syncedLangProjectRef.current === projectId
    ) {
      return;
    }
    const matched = voicesQuery.data.find((p) => p.id === autosaveDraft.voicePresetId);
    if (matched) {
      setSelectedLanguage(matched.language);
      syncedLangProjectRef.current = projectId;
    } else if (autosaveDraft.voicePresetId === null) {
      syncedLangProjectRef.current = projectId;
    }
  }, [
    isAutosaveInitialized,
    autosaveActiveProjectId,
    autosaveDraft.voicePresetId,
    voicesQuery.data,
    projectId,
  ]);

  // Stop any active audio preview if the user switches projects.
  useEffect(() => {
    stopPreview();
  }, [projectId, stopPreview]);

  // Prefill user's default voice preset ONLY on brand-new drafts once hydrated,
  // never racing against a recoverable local backup or user edits.
  useEffect(() => {
    const defaultVoice = meQuery.data?.preferences.defaultVoicePresetId;
    if (
      !isAutosaveInitialized ||
      autosaveActiveProjectId !== projectId ||
      !defaultVoice ||
      prefilledProjectRef.current === projectId ||
      autosaveRevision !== 0 ||
      autosaveDraft.voicePresetId !== null ||
      recoverableLocalDraft !== null ||
      hasUserEdited
    ) {
      return;
    }

    prefilledProjectRef.current = projectId;
    updateDraft({
      voicePresetId: defaultVoice as VoicePresetId,
    });
  }, [
    projectId,
    isAutosaveInitialized,
    autosaveActiveProjectId,
    autosaveRevision,
    autosaveDraft.voicePresetId,
    recoverableLocalDraft,
    hasUserEdited,
    updateDraft,
    meQuery.data?.preferences.defaultVoicePresetId,
  ]);

  if (projectQuery.isLoading || draftQuery.isLoading || voicesQuery.isLoading) {
    return <LoadingState label="Loading idea draft…" />;
  }

  if (projectQuery.isError || !projectQuery.data) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-sm font-semibold text-red-700">Project not found or inaccessible.</p>
        <Link
          to="/projects"
          className="mt-4 inline-flex items-center gap-1.5 rounded-[10px] border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Projects
        </Link>
      </div>
    );
  }

  if (draftQuery.isError || !draftQuery.data) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-sm font-semibold text-red-700">Could not load your saved idea draft.</p>
        <p className="mt-1 text-xs text-red-600">
          To prevent overwriting newer work, editing is paused until the latest server draft loads.
        </p>
        <button
          type="button"
          onClick={() => void draftQuery.refetch()}
          className="mt-4 inline-flex items-center gap-1.5 rounded-[10px] border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
        >
          Retry
        </button>
      </div>
    );
  }

  const latestAssistantSuggestions: BrainstormSuggestionDto[] = (() => {
    const convs = conversationsQuery.data ?? [];
    for (const conv of convs) {
      for (let i = conv.messages.length - 1; i >= 0; i -= 1) {
        const msg = conv.messages[i];
        if (msg?.role === 'ASSISTANT' && msg.suggestions && msg.suggestions.length > 0) {
          return msg.suggestions;
        }
      }
    }
    return [];
  })();

  const handleSelectSuggestion = (suggestion: BrainstormSuggestionDto) => {
    const nextNotes = autosave.draft.referenceNotes.trim()
      ? `${autosave.draft.referenceNotes.trim()}\n• Angle: ${suggestion.angle}\n• Takeaway: ${suggestion.takeaway}`
      : `• Angle: ${suggestion.angle}\n• Takeaway: ${suggestion.takeaway}`;

    autosave.updateDraft({
      topic: suggestion.title,
      referenceNotes: nextNotes.slice(0, INPUT_LIMITS.REFERENCE_NOTES_MAX),
    });
    setIsEditingIdea(false);
    setShowBrainstorm(false);
    void queryClient.invalidateQueries({ queryKey: ['conversations', projectId] });
  };

  const handlePlaySample = toggleSample;

  const handleCreateStoryboardClick = async () => {
    setStoryboardNotice(null);
    if (!autosave.draft.topic.trim()) {
      setIsEditingIdea(true);
      ideaSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      setStoryboardNotice('Please enter a video topic before creating a storyboard.');
      return;
    }
    const savedOk = await autosave.flushNow();
    if (!savedOk) {
      return;
    }
    setIsCreatingStoryboard(true);
    try {
      const voicePresetId: VoicePresetId =
        autosave.draft.voicePresetId ?? 'voice_indian_english_male';
      const op = await createStoryboard(projectId, {
        topic: autosave.draft.topic.trim(),
        ...(autosave.draft.audienceContext.trim()
          ? { audienceContext: autosave.draft.audienceContext.trim() }
          : {}),
        ...(autosave.draft.referenceNotes.trim()
          ? { referenceNotes: autosave.draft.referenceNotes.trim() }
          : {}),
        voicePresetId,
      });
      navigate(`/projects/${projectId}/storyboard?op=${encodeURIComponent(op.id)}`);
    } catch {
      setStoryboardNotice('Could not start storyboard generation. Please try again.');
    } finally {
      setIsCreatingStoryboard(false);
    }
  };

  const handleBrainstormToggle = () => {
    if (!isEditingIdea) {
      setIsEditingIdea(true);
      setShowBrainstorm(true);
      ideaSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      return;
    }
    setShowBrainstorm((open) => !open);
  };

  const handleEditIdeaToggle = () => {
    if (isEditingIdea) {
      setIsEditingIdea(false);
      setShowBrainstorm(false);
      return;
    }
    setIsEditingIdea(true);
  };

  const openIdeaEditor = (withBrainstorm = false) => {
    setIsEditingIdea(true);
    if (withBrainstorm) {
      setShowBrainstorm(true);
    }
    ideaSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const selectedPreset = (voicesQuery.data ?? []).find(
    (p) => p.id === autosave.draft.voicePresetId,
  );
  const visibleVoicePresets = (voicesQuery.data ?? []).filter(
    (p) => p.language === selectedLanguage,
  );
  const outputSpecs = [
    {
      label: 'Language',
      value:
        selectedPreset?.language === 'hi'
          ? 'Hindi'
          : selectedPreset?.language === 'te'
            ? 'Telugu'
            : 'English',
    },
    { label: 'Accent', value: selectedPreset?.accent ?? 'Indian English' },
    { label: 'Format', value: 'Vertical 9:16' },
    { label: 'Resolution', value: '1080 × 1920' },
    { label: 'Duration', value: '~60–90 seconds' },
    { label: 'Captions', value: 'Automatically included' },
    { label: 'Visuals', value: 'Minimal motion graphics' },
  ] as const;

  const displayTopic = autosave.draft.topic.trim() || projectQuery.data.title;
  const displayAudience = autosave.draft.audienceContext.trim() || 'Not specified yet';

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-aivelo-muted">
        <Link to="/" className="hover:text-aivelo-ink">
          Dashboard
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-semibold text-aivelo-ink">Create Video</span>
      </nav>

      {/* Page heading & autosave pill */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight text-aivelo-ink">
            Add your teaching notes
          </h1>
          <p className="text-sm text-aivelo-muted">
            Give Aivelo the important details and choose how your story should be narrated.
          </p>
        </div>

        <AutosaveStatusBadge
          status={autosave.status}
          revision={autosave.revision}
          lastSavedAt={autosave.lastSavedAt}
          onRetry={() => void autosave.flushNow()}
        />
      </div>

      {/* Stepper */}
      <IdeaStepper
        currentStep={1}
        projectId={projectId}
        unlockedSteps={{
          1: true,
          2: Boolean(projectQuery.data.currentStoryboardVersionId),
          3: Boolean(
            projectQuery.data.activeGenerationJobId ||
              projectQuery.data.approvedStoryboardVersionId,
          ),
          4: false,
        }}
      />

      {/* Conflict recovery banner */}
      {autosave.status === 'conflict' && autosave.conflictDraft ? (
        <ConflictRecoveryBanner
          latestDraft={autosave.conflictDraft}
          onUseServer={autosave.resolveUseServer}
          onKeepMine={() => void autosave.resolveKeepMine()}
        />
      ) : null}

      {/* Local unsaved backup restore banner */}
      {autosave.recoverableLocalDraft && autosave.status !== 'conflict' ? (
        <div
          role="status"
          className="flex flex-col justify-between gap-3 rounded-2xl border border-aivelo-accent/30 bg-aivelo-lavender/45 p-4 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5">
            <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-aivelo-primary" aria-hidden="true" />
            <div className="text-xs text-aivelo-ink">
              <p className="font-semibold">Unsaved local backup found on this device</p>
              <p className="text-aivelo-muted">
                Saved locally at{' '}
                {new Date(autosave.recoverableLocalDraft.savedAt).toLocaleString()}.
                {autosave.isStaleLocalBackup
                  ? ` Warning: based on older version v${autosave.recoverableLocalDraft.baseRevision}, while the server is now at v${autosave.revision}.`
                  : ' Restore it or keep the server copy?'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={autosave.discardLocalBackup}
              className="rounded-[10px] border border-aivelo-hairline bg-white px-3 py-1.5 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={autosave.restoreLocalBackup}
              className="rounded-[10px] bg-aivelo-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-aivelo-accent-hover"
            >
              Restore backup
            </button>
          </div>
        </div>
      ) : null}

      {/* Error / Offline message */}
      {autosave.errorMessage && autosave.status !== 'conflict' ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          {autosave.errorMessage}
        </p>
      ) : null}

      {/* Video Topic & Audience summary card */}
      <section
        ref={ideaSectionRef}
        className="space-y-4 rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card"
      >
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex flex-1 flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3.5 sm:min-w-0 sm:flex-1">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-aivelo-lavender text-aivelo-primary">
                <Lightbulb className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-aivelo-muted">
                  Video topic
                </p>
                <p className="truncate text-sm font-bold text-aivelo-ink">{displayTopic}</p>
              </div>
            </div>

            <div className="hidden h-9 w-px bg-aivelo-hairline sm:block" aria-hidden="true" />

            <div className="min-w-0 sm:flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-aivelo-muted">
                Audience
              </p>
              <p className="truncate text-sm font-medium text-aivelo-ink">{displayAudience}</p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleBrainstormToggle}
              className="inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-medium text-aivelo-muted transition-colors hover:bg-[#F5F4FF] hover:text-aivelo-primary"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Brainstorm
            </button>
            <button
              type="button"
              onClick={handleEditIdeaToggle}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#F5F4FF] px-3.5 py-1.5 text-xs font-semibold text-aivelo-primary transition-colors hover:bg-aivelo-lavender"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              {isEditingIdea ? 'Done editing' : 'Edit idea'}
            </button>
          </div>
        </div>

        {isEditingIdea ? (
          <div className="space-y-4 border-t border-aivelo-hairline pt-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="idea-topic" className="text-xs font-semibold text-aivelo-ink">
                    Video topic
                  </label>
                  <span className="text-[11px] text-aivelo-muted">
                    {autosave.draft.topic.length}/{INPUT_LIMITS.TOPIC_MAX}
                  </span>
                </div>
                <textarea
                  id="idea-topic"
                  rows={2}
                  maxLength={INPUT_LIMITS.TOPIC_MAX}
                  value={autosave.draft.topic}
                  onChange={(e) => autosave.updateDraft({ topic: e.target.value })}
                  placeholder="e.g., How does the human brain store memories?"
                  className="w-full rounded-xl border border-aivelo-hairline bg-white px-3.5 py-2 text-sm text-aivelo-ink placeholder:text-aivelo-muted/60 focus:border-aivelo-accent focus:outline-none focus:ring-2 focus:ring-aivelo-accent/15"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="idea-audience" className="text-xs font-semibold text-aivelo-ink">
                    Audience context <span className="font-normal text-aivelo-muted">(optional)</span>
                  </label>
                  <span className="text-[11px] text-aivelo-muted">
                    {autosave.draft.audienceContext.length}/{INPUT_LIMITS.AUDIENCE_CONTEXT_MAX}
                  </span>
                </div>
                <textarea
                  id="idea-audience"
                  rows={2}
                  maxLength={INPUT_LIMITS.AUDIENCE_CONTEXT_MAX}
                  value={autosave.draft.audienceContext}
                  onChange={(e) => autosave.updateDraft({ audienceContext: e.target.value })}
                  placeholder="e.g., Beginners and curious learners"
                  className="w-full rounded-xl border border-aivelo-hairline bg-white px-3.5 py-2 text-sm text-aivelo-ink placeholder:text-aivelo-muted/60 focus:border-aivelo-accent focus:outline-none focus:ring-2 focus:ring-aivelo-accent/15"
                />
              </div>
            </div>

            {showBrainstorm ? (
              <BrainstormPanel
                projectId={projectId}
                initialInterest={autosave.draft.topic || projectQuery.data.title}
                initialAudience={autosave.draft.audienceContext}
                initialSuggestions={latestAssistantSuggestions}
                onSelectSuggestion={handleSelectSuggestion}
              />
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Teaching notes card */}
      <section className="space-y-3 rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-aivelo-ink">Your teaching notes</h2>
            <p className="text-xs text-aivelo-muted">
              Share the important points, facts, examples, and explanations you want included.
            </p>
          </div>
          <span className="rounded-full bg-aivelo-bg px-3 py-1 text-xs font-medium text-aivelo-muted">
            Optional
          </span>
        </div>

        <div className="relative">
          <textarea
            id="idea-notes"
            aria-label="Your teaching notes"
            rows={8}
            maxLength={INPUT_LIMITS.REFERENCE_NOTES_MAX}
            value={autosave.draft.referenceNotes}
            onChange={(e) => autosave.updateDraft({ referenceNotes: e.target.value })}
            placeholder={
              '• Explain the core concept in simple terms.\n• Include one relatable everyday example.\n• End with one memorable takeaway.'
            }
            className="w-full resize-y rounded-xl border border-[#ECEAF8] bg-[#F5F4FF] px-4 py-3.5 pb-9 text-sm leading-relaxed text-[#36336B] placeholder:text-aivelo-muted/60 focus:border-aivelo-accent focus:bg-white focus:outline-none focus:ring-2 focus:ring-aivelo-accent/15"
          />
          <div className="pointer-events-none absolute bottom-3 left-4 right-4 flex items-center justify-between text-[11px] text-aivelo-muted">
            <span>
              {autosave.draft.referenceNotes.length.toLocaleString()} /{' '}
              {INPUT_LIMITS.REFERENCE_NOTES_MAX.toLocaleString()} characters
            </span>
            <span className="inline-flex items-center gap-1 text-aivelo-primary/80">
              <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              {autosave.status === 'saving'
                ? 'Saving…'
                : autosave.status === 'saved'
                  ? 'Autosaved just now'
                  : autosave.status === 'dirty'
                    ? 'Unsaved changes'
                    : 'Ready'}
            </span>
          </div>
        </div>

        <div className="flex items-start gap-2 pt-1 text-xs text-aivelo-muted">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-aivelo-primary" aria-hidden="true" />
          <span>
            AI will use these notes as guidance when preparing your educational script. Important
            information should be clearly explained and factually accurate.
          </span>
        </div>
      </section>

      {/* Choose your AI narrator */}
      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-lg font-bold text-aivelo-ink">Choose your AI narrator</h2>
            <p className="text-xs text-aivelo-muted">
              Every great explanation deserves the right voice — English, Hindi, or Telugu.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Narrator language"
            className="inline-flex rounded-xl border border-aivelo-hairline bg-white p-1 shadow-sm"
          >
            {NARRATOR_LANGUAGES.map((lang) => {
              const active = selectedLanguage === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    if (lang.code !== selectedLanguage) {
                      stopPreview();
                    }
                    setSelectedLanguage(lang.code);
                    setSampleNotice(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-aivelo-accent text-white shadow-sm'
                      : 'text-aivelo-muted hover:bg-[#F5F4FF] hover:text-aivelo-ink'
                  }`}
                >
                  {lang.label}
                  {lang.code !== 'en' ? (
                    <span className={`ml-1 font-normal ${active ? 'text-white/85' : 'text-aivelo-muted/75'}`}>
                      · {lang.native}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {visibleVoicePresets.map((preset) => {
            const selected = autosave.draft.voicePresetId === preset.id;
            return (
              <div
                key={preset.id}
                onClick={() => autosave.updateDraft({ voicePresetId: preset.id })}
                className={`cursor-pointer rounded-2xl border p-5 transition-all ${
                  selected
                    ? 'border-aivelo-accent/50 bg-[#F3F2FF] shadow-card ring-1 ring-aivelo-accent/15'
                    : 'border-aivelo-hairline bg-white hover:border-aivelo-active-border hover:bg-[#F9F8FF]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                        selected
                          ? 'bg-aivelo-accent text-white shadow-sm'
                          : 'bg-aivelo-lavender text-aivelo-primary'
                      }`}
                    >
                      <Volume2 className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-aivelo-ink">{preset.label}</div>
                      <div className="text-xs text-aivelo-muted">
                        {VOICE_DESCRIPTIONS[preset.id]}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={(e) => {
                      e.stopPropagation();
                      autosave.updateDraft({ voicePresetId: preset.id });
                    }}
                    className={
                      selected
                        ? 'inline-flex shrink-0 items-center gap-1 rounded-full bg-aivelo-accent px-2.5 py-1 text-[11px] font-semibold text-white'
                        : 'shrink-0 rounded-full border border-aivelo-hairline bg-white px-2.5 py-1 text-[11px] font-semibold text-aivelo-muted hover:border-aivelo-accent/40 hover:text-aivelo-primary'
                    }
                  >
                    {selected ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Selected
                      </>
                    ) : (
                      'Select voice'
                    )}
                  </button>
                </div>

                <div className="mt-5 flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePlaySample(preset.id, preset.previewAvailable);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-semibold transition-colors ${
                      selected
                        ? 'bg-aivelo-accent text-white hover:bg-aivelo-accent-hover'
                        : 'border border-aivelo-hairline bg-white text-aivelo-ink hover:bg-aivelo-bg'
                    }`}
                  >
                    {loadingPresetId === preset.id ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        Loading…
                      </>
                    ) : playingPresetId === preset.id ? (
                      <>
                        <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                        Stop sample
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                        Play sample
                      </>
                    )}
                  </button>

                  <div className="flex h-7 items-center gap-1" aria-hidden="true">
                    {WAVEFORM_BARS.map((height, barIdx) => (
                      <span
                        key={barIdx}
                        style={{ height: `${Math.round((height / 100) * 24)}px` }}
                        className={`w-1 rounded-full transition-colors ${
                          playingPresetId === preset.id
                            ? 'animate-pulse bg-aivelo-accent'
                            : selected
                              ? 'bg-aivelo-accent/70'
                              : 'bg-aivelo-muted/35'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {sampleNotice ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
            {sampleNotice}
          </p>
        ) : null}

        <div className="flex items-center gap-2 rounded-xl border border-aivelo-accent/15 bg-aivelo-lavender/40 px-4 py-2.5 text-xs text-aivelo-ink/80">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-aivelo-primary" aria-hidden="true" />
          <span>
            Your selected narrator will read the AI-generated script. Aivelo will synchronize the
            narration with animated scenes and captions.
          </span>
        </div>
      </section>

      {/* Output specifications */}
      <section className="space-y-3 rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card">
        <div className="flex items-center gap-2 text-xs font-semibold text-aivelo-ink">
          <Sparkles className="h-3.5 w-3.5 text-aivelo-accent" aria-hidden="true" />
          <span>Output specifications</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          {outputSpecs.map((spec) => (
            <div
              key={spec.label}
              className="rounded-xl bg-[#F5F4FF] px-3 py-2.5"
            >
              <div className="text-[11px] font-medium text-aivelo-muted">{spec.label}</div>
              <div className="mt-0.5 truncate text-xs font-bold text-aivelo-ink" title={spec.value}>
                {spec.value}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Storyboard notice */}
      {storyboardNotice ? (
        <div
          role="status"
          className="rounded-xl border border-aivelo-accent/25 bg-aivelo-lavender/45 px-4 py-3 text-xs font-medium text-aivelo-ink"
        >
          {storyboardNotice}
        </div>
      ) : null}

      {/* Footer action bar */}
      <footer className="flex flex-col justify-between gap-4 rounded-2xl border border-aivelo-hairline bg-white px-5 py-4 shadow-card sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => openIdeaEditor(false)}
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-aivelo-hairline bg-aivelo-bg/70 px-4 py-2 text-xs font-semibold text-aivelo-ink transition-colors hover:bg-aivelo-bg"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to idea
          </button>
          <Link
            to="/projects"
            className="text-xs font-medium text-aivelo-muted hover:text-aivelo-ink"
          >
            My Projects
          </Link>
        </div>

        <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-aivelo-muted sm:inline">
              {autosave.status === 'saved'
                ? 'All changes saved'
                : autosave.status === 'saving'
                  ? 'Saving…'
                  : autosave.status === 'dirty'
                    ? 'Unsaved changes'
                    : ''}
            </span>
            <button
              type="button"
              onClick={() => void handleCreateStoryboardClick()}
              disabled={autosave.status === 'conflict' || isCreatingStoryboard}
              className="inline-flex items-center gap-2 rounded-[10px] bg-aivelo-accent px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-aivelo-accent-hover disabled:opacity-50"
            >
              <span>{isCreatingStoryboard ? 'Creating storyboard…' : 'Create storyboard'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <p className="text-[11px] text-aivelo-muted">
            Next, Aivelo will prepare your script, learning objective, and scene-by-scene
            storyboard for review.
          </p>
        </div>
      </footer>
    </div>
  );
}
