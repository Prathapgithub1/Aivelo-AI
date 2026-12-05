import mongoose from 'mongoose';
import type { Logger } from '@aivelo/logger';

export type DatabaseHealthStatus = 'connected' | 'disconnected' | 'unconfigured';

export async function connectDatabase(uri: string | undefined, logger: Logger): Promise<void> {
  if (!uri) {
    logger.warn('MONGODB_URI is not configured; skipping database connection.');
    return;
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  logger.info('Connected to MongoDB.');
}

export async function disconnectDatabase(logger: Logger): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    return;
  }
  await mongoose.disconnect();
  logger.info('Disconnected from MongoDB.');
}

export function getDatabaseHealth(uriConfigured: boolean): DatabaseHealthStatus {
  if (!uriConfigured) {
    return 'unconfigured';
  }
  return mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
}
