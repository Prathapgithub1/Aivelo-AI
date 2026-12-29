import { createLogger } from '@aivelo/logger';
import { createApp } from './app.js';
import { getAuth, initAuth } from './config/auth.js';
import {
  connectDatabase,
  disconnectDatabase,
  getDatabase,
  getMongoClient,
} from './config/database.js';
import { apiEnv, validateAuthStartupEnv } from './config/env.js';
import { ensureAssetsCollection } from './modules/assets/index.js';
import { ensureConversationsIndexes } from './modules/conversations/index.js';
import { ensureGenerationJobsIndexes } from './modules/generation/index.js';
import { ensureVideoVersionsCollection } from './modules/videos/index.js';
import { ensureIdempotencyIndexes } from './modules/idempotency/index.js';
import {
  ensureOperationEventsIndexes,
  ensureOperationsIndexes,
} from './modules/operations/index.js';
import { ensureProjectsCollection } from './modules/projects/index.js';
import { ensureInstagramIndexes } from './modules/instagram/index.js';
import { ensurePublishIntentsIndexes } from './modules/publishing/index.js';
import { ensureSchedulesIndexes } from './modules/scheduling/index.js';
import { ensureStoryboardsIndexes } from './modules/storyboards/index.js';

const logger = createLogger({ service: '@aivelo/api' });

async function start(): Promise<void> {
  validateAuthStartupEnv(apiEnv);
  await connectDatabase(logger);
  const db = getDatabase();
  await ensureProjectsCollection(db, logger);
  await ensureStoryboardsIndexes(db, logger);
  await ensureGenerationJobsIndexes(db, logger);
  await ensureAssetsCollection(db, logger);
  await ensureVideoVersionsCollection(db, logger);
  await ensureConversationsIndexes(db, logger);
  await ensureOperationsIndexes(db, logger);
  await ensureIdempotencyIndexes(db, logger);
  await ensureOperationEventsIndexes(db, logger);
  await ensureInstagramIndexes(db, logger);
  await ensurePublishIntentsIndexes(db, logger);
  await ensureSchedulesIndexes(db, logger);

  initAuth({
    db: getDatabase(),
    client: getMongoClient(),
    logger,
  });

  const app = createApp({ logger, auth: getAuth() });
  const server = app.listen(apiEnv.PORT, () => {
    logger.info(
      { port: apiEnv.PORT, basePath: apiEnv.API_BASE_PATH },
      'Aivelo API started successfully',
    );
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Graceful shutdown initiated.');
    server.close(async () => {
      await disconnectDatabase(logger);
      logger.info('HTTP server closed.');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch((err) => {
  logger.error({ err }, 'Failed to start API server.');
  process.exit(1);
});
