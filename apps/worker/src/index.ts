import { pathToFileURL } from 'node:url';
import { createLogger } from '@aivelo/logger';
import { workerEnv } from './config/env.js';
import { createProcessorRegistry } from './processors/interfaces.js';
import { PlaceholderJobConsumer } from './queue/consumer.js';

export async function startWorker() {
  const logger = createLogger({ service: '@aivelo/worker', environment: workerEnv.NODE_ENV });
  const processors = createProcessorRegistry();
  const consumer = new PlaceholderJobConsumer(logger);

  await consumer.start(async (job) => {
    const processor = processors.get(job.type);
    if (!processor) {
      logger.error({ jobId: job.id, jobType: job.type }, 'No processor registered for job type.');
      return;
    }
    await processor.process(job);
  });

  logger.info(
    { registeredProcessors: Array.from(processors.keys()) },
    'Aivelo worker initialized.',
  );

  return { consumer, processors, logger };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  startWorker()
    .then(({ consumer, logger }) => {
      const shutdown = async (signal: string) => {
        logger.info({ signal }, 'Worker shutdown initiated.');
        await consumer.stop();
        process.exit(0);
      };
      process.on('SIGINT', () => void shutdown('SIGINT'));
      process.on('SIGTERM', () => void shutdown('SIGTERM'));
    })
    .catch((err) => {
      console.error('Failed to start worker:', err);
      process.exit(1);
    });
}
