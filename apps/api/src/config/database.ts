import dns from 'node:dns';
import { MongoClient, type Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';

const DATABASE_NAME = 'aivelo';
const FALLBACK_DNS_SERVERS = ['8.8.8.8', '1.1.1.1'];

export type DatabaseHealthStatus = 'connected' | 'disconnected' | 'unconfigured';

let client: MongoClient | null = null;
let database: Db | null = null;
let pendingConnection: Promise<Db> | null = null;

function sanitizeErrorMessage(error: unknown): string {
  const rawMessage = error instanceof Error ? error.message : 'Unknown database error';
  return rawMessage.replace(/mongodb(\+srv)?:\/\/[^@\s]+@/gi, 'mongodb$1://[REDACTED]@');
}

function shouldRetryWithFallbackDns(uri: string, error: unknown): boolean {
  if (!uri.startsWith('mongodb+srv://')) {
    return false;
  }

  const message = error instanceof Error ? error.message : '';
  if (!/querySrv\s+ECONNREFUSED/i.test(message)) {
    return false;
  }

  const servers = dns.getServers();
  return servers.length === 0 || servers.every((server) => server === '127.0.0.1' || server === '::1');
}

async function connectAndPing(uri: string, logger: Logger): Promise<{ mongoClient: MongoClient; db: Db }> {
  const mongoClient = new MongoClient(uri);

  try {
    await mongoClient.connect();
    logger.info({ database: DATABASE_NAME }, 'MongoDB connected successfully');
    logger.info({ database: DATABASE_NAME }, `Database: ${DATABASE_NAME}`);

    const db = mongoClient.db(DATABASE_NAME);
    const pingResult = await db.command({ ping: 1 });
    if (pingResult.ok !== 1) {
      throw new Error('MongoDB ping command did not return ok: 1.');
    }

    logger.info({ database: DATABASE_NAME, ping: pingResult }, 'MongoDB ping successful');
    return { mongoClient, db };
  } catch (error) {
    await mongoClient.close().catch(() => undefined);
    throw error;
  }
}

export async function connectDatabase(logger: Logger = createLogger({ service: '@aivelo/api' })): Promise<Db> {
  if (database) {
    return database;
  }

  if (pendingConnection) {
    return pendingConnection;
  }

  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error(
      'Missing required environment variable: MONGODB_URI. Add your MongoDB connection string to .env before starting the API.',
    );
  }

  pendingConnection = (async () => {
    try {
      let connection: { mongoClient: MongoClient; db: Db };

      try {
        connection = await connectAndPing(uri, logger);
      } catch (initialError) {
        if (!shouldRetryWithFallbackDns(uri, initialError)) {
          throw initialError;
        }

        const previousServers = dns.getServers();
        logger.warn(
          { previousDnsServers: previousServers, fallbackDnsServers: FALLBACK_DNS_SERVERS },
          'SRV lookup failed against loopback DNS; retrying with fallback public DNS servers.',
        );
        dns.setServers(FALLBACK_DNS_SERVERS);
        connection = await connectAndPing(uri, logger);
      }

      client = connection.mongoClient;
      database = connection.db;
      return connection.db;
    } catch (error) {
      const safeMessage = sanitizeErrorMessage(error);
      logger.error({ database: DATABASE_NAME, reason: safeMessage }, 'Failed to connect to MongoDB Atlas.');
      throw new Error(`MongoDB connection failed: ${safeMessage}`);
    } finally {
      pendingConnection = null;
    }
  })();

  return pendingConnection;
}

export function getDatabase(): Db {
  if (!database) {
    throw new Error('MongoDB is not connected. Call connectDatabase() before accessing the database.');
  }

  return database;
}

export function getMongoClient(): MongoClient {
  if (!client) {
    throw new Error('MongoDB is not connected. Call connectDatabase() before accessing the MongoDB client.');
  }

  return client;
}

export async function disconnectDatabase(logger: Logger = createLogger({ service: '@aivelo/api' })): Promise<void> {
  if (!client) {
    return;
  }

  try {
    await client.close();
    logger.info({ database: DATABASE_NAME }, 'Disconnected from MongoDB Atlas.');
  } finally {
    client = null;
    database = null;
    pendingConnection = null;
  }
}

export function getDatabaseHealth(): DatabaseHealthStatus {
  if (!process.env.MONGODB_URI?.trim()) {
    return 'unconfigured';
  }

  return database ? 'connected' : 'disconnected';
}
