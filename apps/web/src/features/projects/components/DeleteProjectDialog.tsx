import type { ProjectDto } from '@aivelo/shared';
import { AlertCircle, AlertTriangle, Loader2, X } from 'lucide-react';

interface DeleteProjectDialogProps {
  project: ProjectDto | null;
  isDeleting?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onConfirm: (projectId: string) => void | Promise<void>;
}

export function DeleteProjectDialog({
  project,
  isDeleting = false,
  errorMessage = null,
  onClose,
  onConfirm,
}: DeleteProjectDialogProps) {
  if (!project) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-project-title"
    >
      <div
        className="fixed inset-0 bg-aivelo-bg/80 backdrop-blur-md"
        onClick={isDeleting ? undefined : onClose}
      />

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-50 text-red-600">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 id="delete-project-title" className="text-lg font-bold text-aivelo-ink">
              Delete project?
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            aria-label="Close delete dialog"
            className="rounded-lg p-1 text-aivelo-muted hover:bg-aivelo-bg hover:text-aivelo-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-aivelo-muted">
          This will immediately remove{' '}
          <span className="font-semibold text-aivelo-ink">{project.title}</span> from your
          workspace. Deleting a project does not remove any post already published to Instagram.
        </p>

        {errorMessage ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="rounded-[10px] border border-aivelo-hairline bg-white px-4 py-2 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void onConfirm(project.id)}
            disabled={isDeleting}
            className="inline-flex items-center gap-1.5 rounded-[10px] bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-65"
          >
            {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>{isDeleting ? 'Deleting…' : 'Delete project'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
