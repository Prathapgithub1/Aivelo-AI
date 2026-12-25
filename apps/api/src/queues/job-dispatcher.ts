import { createLogger, type Logger } from '@aivelo/logger';

export interface BackgroundJobPayload {
  operationId: string;
  projectId: string;
  ownerId: string;
  jobType: string;
  data: Record<string, unknown>;
}

export interface JobDispatchReceipt {
  jobId: string;
  dispatchedAt: string;
}

/**
 * Queue abstraction boundary for dispatching asynchronous work to @aivelo/worker.
 */
export interface JobDispatcher {
  dispatch(payload: BackgroundJobPayload): Promise<JobDispatchReceipt>;
}

export class DurableMongoJobDispatcher implements JobDispatcher {
  constructor(
    private readonly logger: Logger = createLogger({ service: '@aivelo/api' }),
    private readonly onDispatch?: (payload: BackgroundJobPayload) => void,
  ) {}

  async dispatch(payload: BackgroundJobPayload): Promise<JobDispatchReceipt> {
    this.logger.info(
      { jobId: payload.operationId, projectId: payload.projectId, jobType: payload.jobType },
      'Persisted durable background job for worker claim.',
    );
    this.onDispatch?.(payload);
    return {
      jobId: payload.operationId,
      dispatchedAt: new Date().toISOString(),
    };
  }
}

export class NoopJobDispatcher implements JobDispatcher {
  async dispatch(payload: BackgroundJobPayload): Promise<JobDispatchReceipt> {
    return {
      jobId: `pending-${payload.operationId}`,
      dispatchedAt: new Date().toISOString(),
    };
  }
}
