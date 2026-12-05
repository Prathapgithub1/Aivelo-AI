import type { Logger } from '@aivelo/logger';
import type { WorkerJob } from '../jobs/types.js';

/**
 * Replaceable queue consumer interface.
 * Concrete durable queue transport is intentionally deferred until architecture validation.
 */
export interface JobConsumer {
  start(handler: (job: WorkerJob) => Promise<void>): Promise<void>;
  stop(): Promise<void>;
}

export class PlaceholderJobConsumer implements JobConsumer {
  constructor(private readonly logger: Logger) {}

  async start(_handler: (job: WorkerJob) => Promise<void>): Promise<void> {
    this.logger.info('Worker queue consumer started in placeholder mode (no queue attached).');
  }

  async stop(): Promise<void> {
    this.logger.info('Worker queue consumer stopped.');
  }
}
