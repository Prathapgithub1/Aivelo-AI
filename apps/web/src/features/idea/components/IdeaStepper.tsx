import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';

export type WorkflowStepNumber = 1 | 2 | 3 | 4;

interface IdeaStepperProps {
  currentStep?: WorkflowStepNumber;
  projectId?: string;
  unlockedSteps?: Partial<Record<WorkflowStepNumber, boolean>>;
}

const STEPS: ReadonlyArray<{
  num: WorkflowStepNumber;
  label: string;
  disabledHint: string;
  buildPath: (projectId: string) => string;
}> = [
  {
    num: 1,
    label: 'Idea',
    disabledHint: 'Create a project to open the Idea step',
    buildPath: (id) => `/projects/${id}/notes`,
  },
  {
    num: 2,
    label: 'Storyboard',
    disabledHint: 'Create a storyboard first to unlock this step',
    buildPath: (id) => `/projects/${id}/storyboard`,
  },
  {
    num: 3,
    label: 'Generate Video',
    disabledHint: 'Video generation connects in Feature 10',
    buildPath: (id) => `/projects/${id}/generation`,
  },
  {
    num: 4,
    label: 'Publish',
    disabledHint: 'Publishing connects in Phase 2',
    buildPath: (id) => `/projects/${id}/preview`,
  },
];

export function IdeaStepper({
  currentStep = 1,
  projectId,
  unlockedSteps,
}: IdeaStepperProps) {
  const isStepClickable = (stepNum: WorkflowStepNumber): boolean => {
    if (!projectId) {
      return false;
    }
    if (unlockedSteps && stepNum in unlockedSteps) {
      return Boolean(unlockedSteps[stepNum]);
    }
    // By default, only Idea (1) and Storyboard (2) are implemented, and only up to currentStep.
    return stepNum <= currentStep && stepNum <= 2;
  };

  return (
    <nav
      aria-label="Video creation steps"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-aivelo-hairline bg-white px-5 py-3.5 shadow-card"
    >
      {STEPS.map((step, index) => {
        const isActive = step.num === currentStep;
        const isDone = step.num < currentStep;
        const clickable = isStepClickable(step.num);
        const isUnlockedFuture = !isActive && !isDone && clickable;

        const badgeAndLabel = (
          <>
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                isActive
                  ? 'bg-aivelo-accent text-white shadow-sm'
                  : isDone || isUnlockedFuture
                    ? 'bg-aivelo-lavender text-aivelo-primary'
                    : 'bg-aivelo-bg text-aivelo-muted'
              }`}
            >
              {isDone ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : step.num}
            </span>
            <span
              className={`text-sm font-semibold ${
                isActive
                  ? 'text-aivelo-primary'
                  : isDone || isUnlockedFuture
                    ? 'text-aivelo-ink'
                    : 'text-aivelo-muted'
              }`}
            >
              {step.label}
            </span>
          </>
        );

        return (
          <div key={step.num} className="flex flex-1 items-center gap-3">
            {clickable && projectId ? (
              <Link
                to={step.buildPath(projectId)}
                aria-current={isActive ? 'step' : undefined}
                className="flex shrink-0 items-center gap-2.5 rounded-xl px-2 py-1 -mx-2 -my-1 transition-colors hover:bg-[#F5F4FF]"
              >
                {badgeAndLabel}
              </Link>
            ) : (
              <span
                aria-current={isActive ? 'step' : undefined}
                aria-disabled={!isActive ? 'true' : undefined}
                title={!isActive ? step.disabledHint : undefined}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-2 py-1 -mx-2 -my-1 ${
                  isActive ? '' : 'cursor-not-allowed opacity-75'
                }`}
              >
                {badgeAndLabel}
              </span>
            )}

            {index < STEPS.length - 1 ? (
              <div
                className={`hidden h-[1.5px] flex-1 sm:block ${
                  isDone ? 'bg-aivelo-accent/40' : 'bg-aivelo-hairline'
                }`}
                aria-hidden="true"
              />
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
