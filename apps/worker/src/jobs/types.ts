export type WorkerJobType =
  | 'video_generation'
  | 'brainstorming'
  | 'storyboard'
  | 'narration'
  | 'transcription'
  | 'timeline'
  | 'captions'
  | 'rendering'
  | 'validation';

export interface WorkerJob {
  id: string;
  type: WorkerJobType;
  operationId: string;
  projectId: string;
  ownerId: string;
  payload: Record<string, unknown>;
  attempt: number;
}

export interface JobResult {
  success: boolean;
  output?: Record<string, unknown>;
  errorMessage?: string;
}
