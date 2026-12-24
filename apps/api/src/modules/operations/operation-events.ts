import { ObjectId, type Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';

export const OPERATION_EVENTS_COLLECTION = 'operationEvents';

export type OperationEventActor = 'USER' | 'SYSTEM' | 'WORKER';

export interface OperationEventDocument {
  _id: ObjectId;
  ownerId: string;
  projectId: string | null;
  entityType: string;
  entityId: string;
  eventType: string;
  stage?: string;
  actorType: OperationEventActor;
  correlationId?: string;
  safeMetadata?: Record<string, string | number | boolean | null>;
  createdAt: Date;
}

export async function ensureOperationEventsIndexes(
  db: Db,
  logger: Logger = createLogger({ service: '@aivelo/api' }),
): Promise<void> {
  const col = db.collection<OperationEventDocument>(OPERATION_EVENTS_COLLECTION);
  await col.createIndex(
    { ownerId: 1, projectId: 1, createdAt: -1 },
    { name: 'idx_events_owner_project_created' },
  );
  await col.createIndex(
    { entityType: 1, entityId: 1, createdAt: 1 },
    { name: 'idx_events_entity_timeline' },
  );
  logger.info({ collection: OPERATION_EVENTS_COLLECTION }, 'Ensured operationEvents indexes.');
}

export interface RecordOperationEventInput {
  ownerId: string;
  projectId?: string | null;
  entityType: string;
  entityId: string;
  eventType: string;
  stage?: string;
  actorType: OperationEventActor;
  correlationId?: string;
  safeMetadata?: Record<string, string | number | boolean | null>;
}

/**
 * Append-only lightweight audit/diagnostic writer.
 * Callers must pass only bounded non-sensitive metadata (no tokens, secrets, or raw prompts).
 */
export async function recordOperationEvent(
  db: Db,
  input: RecordOperationEventInput,
): Promise<void> {
  const doc: OperationEventDocument = {
    _id: new ObjectId(),
    ownerId: input.ownerId,
    projectId: input.projectId ?? null,
    entityType: input.entityType,
    entityId: input.entityId,
    eventType: input.eventType,
    ...(input.stage ? { stage: input.stage } : {}),
    actorType: input.actorType,
    ...(input.correlationId ? { correlationId: input.correlationId } : {}),
    ...(input.safeMetadata ? { safeMetadata: input.safeMetadata } : {}),
    createdAt: new Date(),
  };

  await db.collection<OperationEventDocument>(OPERATION_EVENTS_COLLECTION).insertOne(doc);
}
