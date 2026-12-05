import { createLogger } from '@aivelo/logger';
import { createApp } from './app.js';
import { apiEnv } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './database/connection.js';

const logger = createLogger({ service: '@aivelo/api' });

async function start(): Promise<void> {
  await connectDatabase(apiEnv.MONGODB_URI, logger);

  const app = createApp({ logger });
  const server = app.listen(apiEnv.PORT, () => {
    logger.info(
      { port: apiEnv.PORT, basePath: apiEnv.API_BASE_PATH },
      'Aivelo API server started.',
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
