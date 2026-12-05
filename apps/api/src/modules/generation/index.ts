import type { GenerationStage } from '@aivelo/shared';

// Generation module boundary: job orchestration, stage tracking, and retry/recovery.
export interface GenerationJobSummary {
  id: string;
  operationId: string;
  currentStage: GenerationStage;
}
