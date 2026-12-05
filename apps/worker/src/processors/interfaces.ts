import type { JobResult, WorkerJob, WorkerJobType } from '../jobs/types.js';

export interface JobProcessor {
  readonly jobType: WorkerJobType;
  process(job: WorkerJob): Promise<JobResult>;
}

export class PlaceholderProcessor implements JobProcessor {
  constructor(public readonly jobType: WorkerJobType) {}

  async process(job: WorkerJob): Promise<JobResult> {
    return {
      success: false,
      errorMessage: `Processor for "${this.jobType}" is a placeholder (job ${job.id}).`,
    };
  }
}

export function createProcessorRegistry(): Map<WorkerJobType, JobProcessor> {
  const types: WorkerJobType[] = [
    'brainstorming',
    'storyboard',
    'narration',
    'transcription',
    'timeline',
    'captions',
    'rendering',
    'validation',
  ];
  return new Map(types.map((type) => [type, new PlaceholderProcessor(type)]));
}
