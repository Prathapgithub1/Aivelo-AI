import type { Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';

export const PROJECTS_COLLECTION = 'projects';

const PROJECTS_JSON_SCHEMA = {
  bsonType: 'object',
  required: ['ownerId', 'title', 'status', 'createdAt', 'updatedAt'],
  properties: {
    ownerId: { bsonType: 'objectId' },
    title: { bsonType: 'string', minLength: 1, maxLength: 120 },
    status: {
      enum: ['DRAFT', 'GENERATING', 'READY', 'SCHEDULED', 'PUBLISHED', 'NEEDS_ATTENTION'],
    },
    activeConversationId: { bsonType: ['objectId', 'null'] },
    currentStoryboardVersionId: { bsonType: ['objectId', 'null'] },
    approvedStoryboardVersionId: { bsonType: ['objectId', 'null'] },
    latestVideoVersionId: { bsonType: ['objectId', 'null'] },
    latestSuccessfulVideoVersionId: { bsonType: ['objectId', 'null'] },
    activeGenerationJobId: { bsonType: ['objectId', 'null'] },
    createdAt: { bsonType: 'date' },
    updatedAt: { bsonType: 'date' },
    deletedAt: { bsonType: ['date', 'null'] },
    schemaVersion: { bsonType: 'int', minimum: 1 },
  },
};

/**
 * Idempotently creates the `projects` collection validator (when missing)
 * and ensures owner-scoped indexes exist.
 */
export async function ensureProjectsCollection(
  db: Db,
  logger: Logger = createLogger({ service: '@aivelo/api' }),
): Promise<void> {
  const existing = await db.listCollections({ name: PROJECTS_COLLECTION }).toArray();
  if (existing.length === 0) {
    await db.createCollection(PROJECTS_COLLECTION, {
      validator: { $jsonSchema: PROJECTS_JSON_SCHEMA },
      validationLevel: 'strict',
      validationAction: 'error',
    });
    logger.info({ collection: PROJECTS_COLLECTION }, 'Created projects collection with validator.');
  }

  const collection = db.collection(PROJECTS_COLLECTION);
  await collection.createIndex(
    { ownerId: 1, updatedAt: -1, _id: -1 },
    { name: 'idx_projects_owner_updated' },
  );
  await collection.createIndex(
    { ownerId: 1, status: 1, updatedAt: -1, _id: -1 },
    { name: 'idx_projects_owner_status_updated' },
  );

  logger.info({ collection: PROJECTS_COLLECTION }, 'Ensured projects indexes.');
}
