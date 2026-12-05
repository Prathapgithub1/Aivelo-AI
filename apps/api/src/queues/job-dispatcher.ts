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
 * Concrete durable queue technology (e.g. Redis/BullMQ, SQS, etc.) is intentionally
 * deferred until architecture benchmarks are validated.
 */
export interface JobDispatcher {
  dispatch(payload: BackgroundJobPayload): Promise<JobDispatchReceipt>;
}

export class NoopJobDispatcher implements JobDispatcher {
  async dispatch(payload: BackgroundJobPayload): Promise<JobDispatchReceipt> {
    return {
      jobId: `pending-${payload.operationId}`,
      dispatchedAt: new Date().toISOString(),
    };
  }
}
