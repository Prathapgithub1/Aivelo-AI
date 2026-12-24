import { zodResolver } from '@hookform/resolvers/zod';
import { createProjectSchema, type CreateProjectInput } from '@aivelo/shared';
import { AlertCircle, Loader2, X } from 'lucide-react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';

interface CreateProjectModalProps {
  open: boolean;
  initialTitle?: string;
  isSubmitting?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (input: CreateProjectInput) => void | Promise<void>;
}

export function CreateProjectModal({
  open,
  initialTitle = '',
  isSubmitting = false,
  errorMessage = null,
  onClose,
  onSubmit,
}: CreateProjectModalProps) {
  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<CreateProjectInput>({
    resolver: zodResolver(createProjectSchema),
    defaultValues: { title: initialTitle },
  });

  useEffect(() => {
    if (open) {
      reset({ title: initialTitle });
    }
  }, [open, initialTitle, reset]);

  if (!open) {
    return null;
  }

  const titleValue = watch('title') ?? '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-project-title"
    >
      <div
        className="fixed inset-0 bg-aivelo-bg/80 backdrop-blur-md"
        onClick={isSubmitting ? undefined : onClose}
      />

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="create-project-title" className="text-lg font-bold text-aivelo-ink">
              Create new project
            </h2>
            <p className="mt-1 text-xs text-aivelo-muted">
              Give your educational explainer video a working title. You can change it anytime.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close create project dialog"
            className="rounded-lg p-1 text-aivelo-muted hover:bg-aivelo-bg hover:text-aivelo-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="project-title-input" className="text-xs font-semibold text-aivelo-ink">
                Project title
              </label>
              <span className="text-[11px] text-aivelo-muted">{titleValue.length}/120</span>
            </div>
            <input
              id="project-title-input"
              type="text"
              autoFocus
              maxLength={120}
              placeholder="e.g., How Binary Search Works"
              aria-invalid={Boolean(errors.title)}
              className={`w-full rounded-[10px] border bg-white px-3.5 py-2.5 text-sm text-aivelo-ink placeholder:text-aivelo-muted/60 focus:outline-none focus:ring-2 focus:ring-aivelo-accent/20 ${
                errors.title
                  ? 'border-red-300 focus:border-red-400'
                  : 'border-aivelo-hairline focus:border-aivelo-accent'
              }`}
              {...register('title')}
            />
            {errors.title ? (
              <p className="text-xs text-red-600">{errors.title.message}</p>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-[10px] border border-aivelo-hairline bg-white px-4 py-2 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-aivelo-accent px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover disabled:opacity-65"
            >
              {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>{isSubmitting ? 'Creating…' : 'Create project'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
