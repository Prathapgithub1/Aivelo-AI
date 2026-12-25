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
    ideaDraft: {
      bsonType: ['object', 'null'],
      properties: {
        topic: { bsonType: 'string', maxLength: 2000 },
        audienceContext: { bsonType: 'string', maxLength: 2000 },
        referenceNotes: { bsonType: 'string', maxLength: 20000 },
        voicePresetId: { bsonType: ['string', 'null'] },
        revision: { bsonType: 'int', minimum: 1 },
        updatedAt: { bsonType: 'date' },
      },
    },
    createdAt: { bsonType: 'date' },
    updatedAt: { bsonType: 'date' },
    deletedAt: { bsonType: ['date', 'null'] },
    schemaVersion: { bsonType: 'int', minimum: 1 },
  },
};

function isPrivilegeError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as { code?: unknown; codeName?: unknown; message?: unknown };
  if (err.code === 13 || err.code === 8000) {
    return true;
  }
  if (err.codeName === 'Unauthorized') {
    return true;
  }
  return typeof err.message === 'string' && /not allowed to do action \[collMod\]/i.test(err.message);
}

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
  } else {
    try {
      await db.command({
        collMod: PROJECTS_COLLECTION,
        validator: { $jsonSchema: PROJECTS_JSON_SCHEMA },
        validationLevel: 'strict',
        validationAction: 'error',
      });
      logger.info({ collection: PROJECTS_COLLECTION }, 'Updated projects collection validator via collMod.');
    } catch (error) {
      if (!isPrivilegeError(error)) {
        throw error;
      }
      logger.warn(
        { collection: PROJECTS_COLLECTION },
        'Skipping collMod validator update because the database user lacks collMod privilege; run collMod with an admin user to apply schema updates.',
      );
    }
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
