export enum ProjectStatus {
  DRAFT = 'draft',
  IDEATING = 'ideating',
  STORYBOARD_REVIEW = 'storyboard_review',
  GENERATING = 'generating',
  READY_FOR_REVIEW = 'ready_for_review',
  APPROVED = 'approved',
  ARCHIVED = 'archived',
}

export enum OperationStatus {
  QUEUED = 'queued',
  RUNNING = 'running',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

export enum GenerationStage {
  NARRATION = 'narration',
  TRANSCRIPTION = 'transcription',
  TIMELINE = 'timeline',
  CAPTIONS = 'captions',
  RENDERING = 'rendering',
  VALIDATION = 'validation',
}

export enum VisualPattern {
  TITLE_HOOK = 'title-hook',
  LABELED_DIAGRAM = 'labeled-diagram',
  PROCESS_FLOW = 'process-flow',
  COMPARISON = 'comparison',
  TIMELINE = 'timeline',
  CHART = 'chart',
  STEP_SEQUENCE = 'step-sequence',
  TAKEAWAY = 'takeaway',
}
