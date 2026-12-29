import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createLogger } from '@aivelo/logger';
import { workerEnv } from './config/env.js';
import { RemotionVideoRenderer } from './pipeline/render-video.js';
import { validateRenderedVideo } from './pipeline/validate-output.js';
import { createProcessorRegistry } from './processors/interfaces.js';
import { PublishIntentPoller } from './processors/publish-processor.js';
import { SchedulePoller } from './processors/schedule-processor.js';
import { createDefaultArtifactUploader } from './storage/artifact-uploader.js';
import {
  MongoJobConsumer,
  PlaceholderJobConsumer,
  connectWorkerDatabase,
  type JobConsumer,
} from './queue/consumer.js';

function getWorkerSecret(): string {
  const explicit = workerEnv.WORKER_SERVICE_SECRET?.trim();
  if (explicit) return explicit;
  if (workerEnv.NODE_ENV === 'production') {
    throw new Error('WORKER_SERVICE_SECRET is required in production.');
  }
  const base = workerEnv.BETTER_AUTH_SECRET?.trim() || 'aivelo-local-dev-worker-secret';
  return crypto.createHash('sha256').update(`worker:${base}`).digest('hex');
}

export async function startWorker() {
  const logger = createLogger({ service: '@aivelo/worker', environment: workerEnv.NODE_ENV });

  let consumer: JobConsumer;
  let publishPoller: PublishIntentPoller | null = null;
  let schedulePoller: SchedulePoller | null = null;
  let closeDb: (() => Promise<void>) | null = null;
  let processors = createProcessorRegistry();

  if (workerEnv.MONGODB_URI?.trim()) {
    const { client, db } = await connectWorkerDatabase(workerEnv.MONGODB_URI.trim(), logger);
    closeDb = async () => {
      await client.close();
    };
    const outputPreset =
      workerEnv.REMOTION_OUTPUT_PRESET ?? (workerEnv.NODE_ENV === 'production' ? '1080p' : '480p');
    processors = createProcessorRegistry({
      db,
      videoRenderer: new RemotionVideoRenderer({
        entryPoint: workerEnv.RENDERER_ENTRY_POINT?.trim() || undefined,
        artifactsRootDir: workerEnv.WORKER_ARTIFACTS_DIR?.trim() || undefined,
        outputPreset,
      }),
      artifactUploader: createDefaultArtifactUploader({
        nodeEnv: workerEnv.NODE_ENV,
        bucket: workerEnv.AWS_S3_BUCKET,
        region: workerEnv.AWS_REGION,
        accessKeyId: workerEnv.AWS_ACCESS_KEY_ID,
        secretAccessKey: workerEnv.AWS_SECRET_ACCESS_KEY,
        artifactsRootDir: workerEnv.WORKER_ARTIFACTS_DIR,
      }),
      artifactsRootDir: workerEnv.WORKER_ARTIFACTS_DIR?.trim() || undefined,
      outputPreset,
      strictDuration:
        workerEnv.WORKER_STRICT_DURATION === 'true' ||
        (workerEnv.WORKER_STRICT_DURATION === undefined && workerEnv.NODE_ENV === 'production'),
      verifyDecode:
        workerEnv.WORKER_VERIFY_DECODE === 'true' ||
        (workerEnv.WORKER_VERIFY_DECODE === undefined && workerEnv.NODE_ENV === 'production'),
      validateOutput: validateRenderedVideo,
    });
    const workerSecret = getWorkerSecret();
    consumer = new MongoJobConsumer({
      db,
      logger,
      pollIntervalMs: workerEnv.WORKER_POLL_INTERVAL_MS,
      leaseDurationMs: workerEnv.WORKER_LEASE_DURATION_MS,
      heartbeatIntervalMs: workerEnv.WORKER_HEARTBEAT_INTERVAL_MS,
      apiBaseUrl: workerEnv.API_BASE_URL,
      workerSecret,
    });
    publishPoller = new PublishIntentPoller({
      db,
      logger,
      apiBaseUrl: workerEnv.API_BASE_URL,
      workerSecret,
      pollIntervalMs: workerEnv.WORKER_POLL_INTERVAL_MS,
    });
    publishPoller.start();

    schedulePoller = new SchedulePoller({
      db,
      logger,
      apiBaseUrl: workerEnv.API_BASE_URL,
      workerSecret,
      pollIntervalMs: workerEnv.WORKER_POLL_INTERVAL_MS,
    });
    schedulePoller.start();
  } else {
    consumer = new PlaceholderJobConsumer(logger);
  }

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

  return { consumer, publishPoller, schedulePoller, processors, logger, closeDb };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  startWorker()
    .then(({ consumer, publishPoller, schedulePoller, logger, closeDb }) => {
      const shutdown = async (signal: string) => {
        logger.info({ signal }, 'Worker shutdown initiated.');
        publishPoller?.stop();
        schedulePoller?.stop();
        await consumer.stop();
        if (closeDb) await closeDb();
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
