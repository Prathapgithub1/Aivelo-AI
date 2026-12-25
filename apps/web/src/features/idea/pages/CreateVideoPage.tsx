import { useMutation, useQueryClient } from '@tanstack/react-query';
import { INPUT_LIMITS } from '@aivelo/shared';
import axios from 'axios';
import { AlertCircle, ArrowRight, Lightbulb, Loader2, Sparkles } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { IdeaStepper } from '@/features/idea/components/IdeaStepper';
import { saveIdeaDraft } from '@/services/ideaDraft';
import { createProject } from '@/services/projects';

export function CreateVideoPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const createdProjectIdRef = useRef<string | null>(null);

  const [topic, setTopic] = useState('');
  const [audienceContext, setAudienceContext] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const startMutation = useMutation({
    mutationFn: async () => {
      const cleanTopic = topic.trim();
      const title = cleanTopic.slice(0, INPUT_LIMITS.PROJECT_TITLE_MAX);
      // Reuse already-created project on retry if saveIdeaDraft failed previously (prevents orphan projects).
      let projectId = createdProjectIdRef.current;
      if (!projectId) {
        const project = await createProject({ title });
        projectId = project.id;
        createdProjectIdRef.current = projectId;
      }
      await saveIdeaDraft(projectId, {
        topic: cleanTopic,
        audienceContext: audienceContext.trim(),
        referenceNotes: '',
        voicePresetId: null,
        expectedRevision: 0,
      });
      return projectId;
    },
    onSuccess: async (projectId) => {
      createdProjectIdRef.current = null;
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      navigate(`/projects/${projectId}/notes`);
    },
    onError: (err) => {
      const apiMsg = axios.isAxiosError(err)
        ? (err.response?.data as { error?: { message?: string } } | undefined)?.error?.message
        : undefined;
      setErrorMessage(apiMsg || 'Could not create your video project. Please try again.');
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    if (!topic.trim()) {
      setErrorMessage('Enter a video topic to get started.');
      return;
    }
    startMutation.mutate();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-aivelo-muted">
        <Link to="/" className="hover:text-aivelo-ink">
          Dashboard
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-semibold text-aivelo-ink">Create Video</span>
      </nav>

      <div className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight text-aivelo-ink">
          What would you like to teach?
        </h1>
        <p className="text-sm text-aivelo-muted">
          Start with a topic and audience. You can add teaching notes, brainstorm angles with
          Gemini, and choose your narrator next.
        </p>
      </div>

      <IdeaStepper currentStep={1} />

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-card"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-aivelo-lavender text-aivelo-primary">
            <Lightbulb className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-aivelo-ink">Start your video idea</h2>
            <p className="text-xs text-aivelo-muted">
              We&apos;ll create a private draft project and autosave your progress.
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="create-topic" className="text-sm font-semibold text-aivelo-ink">
              Video topic
            </label>
            <span className="text-xs text-aivelo-muted">
              {topic.length}/{INPUT_LIMITS.TOPIC_MAX}
            </span>
          </div>
          <textarea
            id="create-topic"
            rows={3}
            maxLength={INPUT_LIMITS.TOPIC_MAX}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g., How does the human brain store memories?"
            className="w-full rounded-xl border border-aivelo-hairline bg-aivelo-bg/35 px-4 py-3 text-sm text-aivelo-ink placeholder:text-aivelo-muted/60 focus:border-aivelo-accent focus:bg-white focus:outline-none focus:ring-2 focus:ring-aivelo-accent/15"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="create-audience" className="text-sm font-semibold text-aivelo-ink">
              Audience <span className="font-normal text-aivelo-muted">(optional)</span>
            </label>
            <span className="text-xs text-aivelo-muted">
              {audienceContext.length}/{INPUT_LIMITS.AUDIENCE_CONTEXT_MAX}
            </span>
          </div>
          <input
            id="create-audience"
            type="text"
            maxLength={INPUT_LIMITS.AUDIENCE_CONTEXT_MAX}
            value={audienceContext}
            onChange={(e) => setAudienceContext(e.target.value)}
            placeholder="e.g., Beginners and curious learners"
            className="w-full rounded-xl border border-aivelo-hairline bg-aivelo-bg/35 px-4 py-2.5 text-sm text-aivelo-ink placeholder:text-aivelo-muted/60 focus:border-aivelo-accent focus:bg-white focus:outline-none focus:ring-2 focus:ring-aivelo-accent/15"
          />
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-aivelo-hairline pt-4">
          <p className="inline-flex items-center gap-1.5 text-xs text-aivelo-muted">
            <Sparkles className="h-3.5 w-3.5 text-aivelo-primary" aria-hidden="true" />
            <span>Optional Gemini brainstorming is available on the next step.</span>
          </p>

          <button
            type="submit"
            disabled={startMutation.isPending}
            className="inline-flex items-center gap-2 rounded-[10px] bg-aivelo-accent px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-aivelo-accent-hover disabled:opacity-60"
          >
            {startMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Creating draft…
              </>
            ) : (
              <>
                Continue to teaching notes
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
