import {
  INPUT_LIMITS,
  type BrainstormResultDto,
  type BrainstormSuggestionDto,
  type OperationDto,
} from '@aivelo/shared';
import axios from 'axios';
import { AlertCircle, ArrowUpRight, Loader2, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getOperation, startBrainstorm } from '@/services/brainstorms';

interface BrainstormPanelProps {
  projectId: string;
  initialInterest: string;
  initialAudience: string;
  initialSuggestions?: BrainstormSuggestionDto[];
  onSelectSuggestion: (suggestion: BrainstormSuggestionDto) => void;
}

export const BRAINSTORM_POLL_INTERVAL_MS = 1_200;
export const BRAINSTORM_MAX_POLL_ATTEMPTS = 40;

export function BrainstormPanel({
  projectId,
  initialInterest,
  initialAudience,
  initialSuggestions = [],
  onSelectSuggestion,
}: BrainstormPanelProps) {
  const [interest, setInterest] = useState(initialInterest);
  const [audience, setAudience] = useState(initialAudience);
  const [operation, setOperation] = useState<OperationDto<BrainstormResultDto> | null>(null);
  const [suggestions, setSuggestions] = useState<BrainstormSuggestionDto[]>(initialSuggestions);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pollWarning, setPollWarning] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const activeProjectRef = useRef(projectId);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopPolling();
    };
  }, []);

  // Reset all state and cancel any active polling whenever projectId changes.
  useEffect(() => {
    if (activeProjectRef.current !== projectId) {
      stopPolling();
      activeProjectRef.current = projectId;
      setInterest(initialInterest);
      setAudience(initialAudience);
      setOperation(null);
      setSuggestions(initialSuggestions);
      setIsSubmitting(false);
      setErrorMessage(null);
      setPollWarning(null);
    }
  }, [projectId, initialInterest, initialAudience, initialSuggestions]);

  useEffect(() => {
    if (initialSuggestions.length > 0 && suggestions.length === 0) {
      setSuggestions(initialSuggestions);
    }
  }, [initialSuggestions, suggestions.length]);

  const pollOperation = (targetProjectId: string, operationId: string, attempt: number) => {
    stopPolling();
    if (!mountedRef.current || activeProjectRef.current !== targetProjectId) {
      return;
    }

    if (attempt >= BRAINSTORM_MAX_POLL_ATTEMPTS) {
      setPollWarning(
        'Brainstorming is still running on the server. Refresh or check back shortly — your request was not cancelled.',
      );
      return;
    }

    pollTimerRef.current = setTimeout(() => {
      void (async () => {
        try {
          const latest = await getOperation<BrainstormResultDto>(operationId);
          if (!mountedRef.current || activeProjectRef.current !== targetProjectId) {
            return;
          }
          setOperation(latest);
          if (latest.status === 'SUCCEEDED' && latest.result) {
            setSuggestions(latest.result.suggestions);
            setErrorMessage(null);
            setPollWarning(null);
            return;
          }
          if (latest.status === 'FAILED') {
            setErrorMessage(
              latest.error?.message || 'AI brainstorming failed. Please try again.',
            );
            setPollWarning(null);
            return;
          }
          pollOperation(targetProjectId, operationId, attempt + 1);
        } catch (err) {
          if (!mountedRef.current || activeProjectRef.current !== targetProjectId) {
            return;
          }
          const status = axios.isAxiosError(err) ? err.response?.status : undefined;
          if (status === 401 || status === 403 || status === 404) {
            stopPolling();
            setPollWarning(null);
            setOperation(null);
            setErrorMessage(
              status === 404
                ? 'This brainstorming operation is no longer available.'
                : 'Your session cannot access this brainstorming operation. Please sign in again.',
            );
            return;
          }
          setPollWarning('Connection hiccup while checking status. Retrying…');
          pollOperation(targetProjectId, operationId, attempt + 1);
        }
      })();
    }, BRAINSTORM_POLL_INTERVAL_MS);
  };

  const handleGenerate = async () => {
    const trimmed = interest.trim();
    if (!trimmed) {
      setErrorMessage('Enter a topic or area of interest to brainstorm ideas.');
      return;
    }

    const requestProjectId = projectId;
    setErrorMessage(null);
    setPollWarning(null);
    setIsSubmitting(true);

    try {
      const op = await startBrainstorm(requestProjectId, {
        interest: trimmed,
        ...(audience.trim() ? { audienceContext: audience.trim() } : {}),
      });
      if (!mountedRef.current || activeProjectRef.current !== requestProjectId) {
        return;
      }
      setOperation(op);
      if (op.status === 'SUCCEEDED' && op.result) {
        setSuggestions(op.result.suggestions);
      } else if (op.status === 'FAILED') {
        setErrorMessage(op.error?.message || 'AI brainstorming failed. Please try again.');
      } else {
        pollOperation(requestProjectId, op.id, 0);
      }
    } catch (err) {
      if (!mountedRef.current || activeProjectRef.current !== requestProjectId) {
        return;
      }
      const apiMessage = axios.isAxiosError(err)
        ? (err.response?.data as { error?: { message?: string } } | undefined)?.error?.message
        : undefined;
      setErrorMessage(apiMessage || 'Could not start brainstorming. Please try again.');
    } finally {
      if (mountedRef.current && activeProjectRef.current === requestProjectId) {
        setIsSubmitting(false);
      }
    }
  };

  const isRunning =
    isSubmitting || operation?.status === 'QUEUED' || operation?.status === 'RUNNING';

  return (
    <div className="space-y-4 rounded-2xl border border-aivelo-accent/25 bg-[#F5F4FF] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-aivelo-accent text-white">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-aivelo-ink">
              Brainstorm ideas with Gemini
            </h3>
            <p className="text-xs text-aivelo-muted">
              Optional · Get 3–5 tailored educational reel angles without overwriting your draft.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="brainstorm-interest" className="text-xs font-semibold text-aivelo-ink">
            What do you want to teach?
          </label>
          <input
            id="brainstorm-interest"
            type="text"
            maxLength={INPUT_LIMITS.TOPIC_MAX}
            value={interest}
            onChange={(e) => setInterest(e.target.value)}
            placeholder="e.g., How the human brain stores memories"
            className="w-full rounded-xl border border-aivelo-hairline bg-white px-3 py-2 text-sm text-aivelo-ink placeholder:text-aivelo-muted/60 focus:border-aivelo-accent focus:outline-none focus:ring-2 focus:ring-aivelo-accent/15"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="brainstorm-audience" className="text-xs font-semibold text-aivelo-ink">
            Target audience <span className="font-normal text-aivelo-muted">(optional)</span>
          </label>
          <input
            id="brainstorm-audience"
            type="text"
            maxLength={INPUT_LIMITS.AUDIENCE_CONTEXT_MAX}
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
            placeholder="e.g., Beginners and curious learners"
            className="w-full rounded-xl border border-aivelo-hairline bg-white px-3 py-2 text-sm text-aivelo-ink placeholder:text-aivelo-muted/60 focus:border-aivelo-accent focus:outline-none focus:ring-2 focus:ring-aivelo-accent/15"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handleGenerate()}
          disabled={isRunning}
          className="inline-flex items-center gap-1.5 rounded-[10px] bg-aivelo-accent px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-aivelo-accent-hover disabled:opacity-60"
        >
          {isRunning ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Generating ideas…
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Generate ideas
            </>
          )}
        </button>
        {operation?.status === 'QUEUED' || operation?.status === 'RUNNING' ? (
          <span className="text-xs text-aivelo-muted">
            Status: {operation.status === 'QUEUED' ? 'Queued' : 'Thinking…'}
          </span>
        ) : null}
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {pollWarning ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {pollWarning}
        </p>
      ) : null}

      {suggestions.length > 0 ? (
        <div className="grid gap-3 pt-1 sm:grid-cols-2">
          {suggestions.map((suggestion, idx) => (
            <div
              key={`${suggestion.title}-${idx}`}
              className="flex flex-col justify-between rounded-xl border border-aivelo-hairline bg-white p-3.5 shadow-sm"
            >
              <div className="space-y-1.5">
                <h4 className="text-sm font-semibold text-aivelo-ink">{suggestion.title}</h4>
                <p className="text-xs leading-relaxed text-aivelo-ink/80">{suggestion.angle}</p>
                <p className="rounded-lg bg-aivelo-bg/80 px-2.5 py-1.5 text-[11px] text-aivelo-muted">
                  <span className="font-semibold text-aivelo-ink">Takeaway:</span>{' '}
                  {suggestion.takeaway}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectSuggestion(suggestion)}
                className="mt-3 inline-flex items-center justify-center gap-1 rounded-[10px] border border-aivelo-accent/30 bg-aivelo-lavender/50 px-3 py-1.5 text-xs font-semibold text-aivelo-primary transition-colors hover:bg-aivelo-lavender"
              >
                Use this idea
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
