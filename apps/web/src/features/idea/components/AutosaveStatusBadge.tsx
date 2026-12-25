import { AlertCircle, AlertTriangle, CloudOff, Loader2 } from 'lucide-react';
import type { AutosaveStatus } from '@/features/idea/hooks/useIdeaDraftAutosave';

interface AutosaveStatusBadgeProps {
  status: AutosaveStatus;
  revision: number;
  lastSavedAt: string | null;
  onRetry?: () => void;
}

export function AutosaveStatusBadge({
  status,
  revision,
  lastSavedAt,
  onRetry,
}: AutosaveStatusBadgeProps) {
  if (status === 'saving') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-aivelo-lavender px-3 py-1 text-xs font-medium text-aivelo-primary">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        Saving…
      </span>
    );
  }

  if (status === 'dirty') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-aivelo-bg px-3 py-1 text-xs font-medium text-aivelo-muted">
        Unsaved changes
      </span>
    );
  }

  if (status === 'saved') {
    const timeLabel = lastSavedAt
      ? new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : null;
    return (
      <span
        title={timeLabel ? `Saved v${revision} at ${timeLabel}` : undefined}
        className="inline-flex items-center gap-1.5 rounded-full border border-aivelo-accent/15 bg-[#F5F4FF] px-3 py-1 text-xs font-medium text-aivelo-ink"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-aivelo-accent" aria-hidden="true" />
        All changes saved
      </span>
    );
  }

  if (status === 'offline') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
        <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
        Offline · saved locally
      </span>
    );
  }

  if (status === 'conflict') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        Conflict detected
      </span>
    );
  }

  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-red-50 px-3 py-1 text-xs font-medium text-red-700">
        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
        Save failed
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="font-semibold underline underline-offset-2 hover:text-red-900"
          >
            Retry
          </button>
        ) : null}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-aivelo-bg px-3 py-1 text-xs font-medium text-aivelo-muted">
      Draft ready
    </span>
  );
}
