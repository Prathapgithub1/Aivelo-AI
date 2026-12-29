import { ObjectId, type Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import {
  InstagramConnectionStatus,
  ProjectStatus,
  PublishIntentStatus,
  type OperationErrorDto,
  type PublishIntentDto,
  type ReconcilePublishIntentInput,
} from '@aivelo/shared';
import { INSTAGRAM_CONNECTIONS_COLLECTION } from '../instagram/instagram.repository.js';
import { PROJECTS_COLLECTION } from '../projects/projects.indexes.js';

export const PUBLISH_INTENTS_COLLECTION = 'publishIntents';

const BLOCKING_PUBLISH_STATUSES: readonly PublishIntentStatus[] = [
  PublishIntentStatus.QUEUED,
  PublishIntentStatus.CLAIMED,
  PublishIntentStatus.PUBLISHING,
  PublishIntentStatus.OUTCOME_UNKNOWN,
];

export interface PublishIntentDocument {
  _id: ObjectId;
  ownerId: ObjectId;
  projectId: ObjectId;
  videoVersionId: ObjectId;
  videoAssetId: ObjectId;
  videoSha256: string;
  instagramConnectionId: ObjectId;
  igUserId: string;
  igUsername: string | null;
  caption: string;
  status: PublishIntentStatus;
  claimId: string | null;
  leaseExpiresAt?: Date | null;
  igContainerId: string | null;
  igMediaId: string | null;
  permalink: string | null;
  error: OperationErrorDto | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ReconcilePublishIntentResult =
  | { kind: 'updated'; intent: PublishIntentDto }
  | { kind: 'not_found' }
  | { kind: 'conflict'; message: string };

export interface PublishingRepository {
  createIntent(params: {
    ownerId: string;
    projectId: string;
    videoVersionId: string;
    videoAssetId: string;
    videoSha256: string;
    instagramConnectionId: string;
    igUserId: string;
    igUsername: string | null;
    caption: string;
  }): Promise<PublishIntentDto>;
  findBlockingIntent(params: {
    ownerId: string;
    videoVersionId: string;
    igUserId: string;
  }): Promise<PublishIntentDto | null>;
  deleteQueuedIntent(params: { ownerId: string; publishIntentId: string }): Promise<boolean>;
  findById(params: { ownerId: string; publishIntentId: string }): Promise<PublishIntentDto | null>;
  listByProject(params: { ownerId: string; projectId: string }): Promise<PublishIntentDto[]>;
  listByOwner(params: { ownerId: string }): Promise<PublishIntentDto[]>;
  reconcileIntent(params: {
    publishIntentId: string;
    input: ReconcilePublishIntentInput;
  }): Promise<ReconcilePublishIntentResult>;
}

function parseObjectId(raw: string): ObjectId | null {
  if (!ObjectId.isValid(raw)) return null;
  const parsed = new ObjectId(raw);
  return parsed.toHexString() === raw.toLowerCase() ? parsed : null;
}

function toDto(doc: PublishIntentDocument): PublishIntentDto {
  return {
    id: doc._id.toHexString(),
    projectId: doc.projectId.toHexString(),
    videoVersionId: doc.videoVersionId.toHexString(),
    videoAssetId: doc.videoAssetId.toHexString(),
    videoSha256: doc.videoSha256,
    instagramConnectionId: doc.instagramConnectionId.toHexString(),
    igUserId: doc.igUserId,
    igUsername: doc.igUsername ?? null,
    caption: doc.caption,
    status: doc.status,
    igContainerId: doc.igContainerId ?? null,
    igMediaId: doc.igMediaId ?? null,
    permalink: doc.permalink ?? null,
    error: doc.error ?? null,
    publishedAt: doc.publishedAt ? doc.publishedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

const PUBLISH_INTENTS_JSON_SCHEMA = {
  bsonType: 'object',
  required: [
    'ownerId',
    'projectId',
    'videoVersionId',
    'videoAssetId',
    'videoSha256',
    'instagramConnectionId',
    'igUserId',
    'caption',
    'status',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    ownerId: { bsonType: 'objectId' },
    projectId: { bsonType: 'objectId' },
    videoVersionId: { bsonType: 'objectId' },
    videoAssetId: { bsonType: 'objectId' },
    videoSha256: { bsonType: 'string', minLength: 1 },
    instagramConnectionId: { bsonType: 'objectId' },
    igUserId: { bsonType: 'string', minLength: 1 },
    igUsername: { bsonType: ['string', 'null'] },
    caption: { bsonType: 'string' },
    status: {
      enum: ['QUEUED', 'CLAIMED', 'PUBLISHING', 'PUBLISHED', 'FAILED', 'OUTCOME_UNKNOWN', 'CANCELLED'],
    },
    claimId: { bsonType: ['string', 'null'] },
    leaseExpiresAt: { bsonType: ['date', 'null'] },
    igContainerId: { bsonType: ['string', 'null'] },
    igMediaId: { bsonType: ['string', 'null'] },
    permalink: { bsonType: ['string', 'null'] },
    publishedAt: { bsonType: ['date', 'null'] },
    createdAt: { bsonType: 'date' },
    updatedAt: { bsonType: 'date' },
  },
};

function isPrivilegeError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: unknown; codeName?: unknown; message?: unknown };
  if (err.code === 13 || err.code === 8000 || err.codeName === 'Unauthorized') return true;
  return typeof err.message === 'string' && /not allowed to do action \[collMod\]/i.test(err.message);
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

export async function ensurePublishIntentsIndexes(db: Db, logger?: Logger): Promise<void> {
  const log = logger ?? createLogger({ service: '@aivelo/api' });

  if (typeof db.listCollections === 'function') {
    const existing = await db.listCollections({ name: PUBLISH_INTENTS_COLLECTION }).toArray();
    if (existing.length === 0) {
      await db.createCollection(PUBLISH_INTENTS_COLLECTION, {
        validator: { $jsonSchema: PUBLISH_INTENTS_JSON_SCHEMA },
        validationLevel: 'strict',
        validationAction: 'error',
      });
    } else {
      try {
        await db.command({
          collMod: PUBLISH_INTENTS_COLLECTION,
          validator: { $jsonSchema: PUBLISH_INTENTS_JSON_SCHEMA },
          validationLevel: 'strict',
          validationAction: 'error',
        });
      } catch (error) {
        if (!isPrivilegeError(error)) throw error;
        log.warn(
          { collection: PUBLISH_INTENTS_COLLECTION },
          'Skipping collMod validator update (insufficient privilege).',
        );
      }
    }
  }

  await db.collection(PUBLISH_INTENTS_COLLECTION).createIndexes([
    {
      key: { ownerId: 1, projectId: 1, createdAt: -1 },
      name: 'idx_publish_owner_project_created',
    },
    {
      key: { status: 1, leaseExpiresAt: 1, createdAt: 1 },
      name: 'idx_publish_status_lease_created',
    },
    {
      key: { ownerId: 1, videoVersionId: 1, igUserId: 1 },
      name: 'uq_publish_active_or_unknown',
      unique: true,
      partialFilterExpression: {
        status: { $in: [...BLOCKING_PUBLISH_STATUSES] },
      },
    },
    {
      key: { ownerId: 1, igMediaId: 1 },
      name: 'uq_publish_owner_ig_media',
      unique: true,
      partialFilterExpression: {
        igMediaId: { $type: 'string' },
      },
    },
  ]);

  log.info({ collection: PUBLISH_INTENTS_COLLECTION }, 'Ensured publishIntents indexes.');
}

export class MongoPublishingRepository implements PublishingRepository {
  constructor(private readonly db: Db) {}

  async createIntent(params: {
    ownerId: string;
    projectId: string;
    videoVersionId: string;
    videoAssetId: string;
    videoSha256: string;
    instagramConnectionId: string;
    igUserId: string;
    igUsername: string | null;
    caption: string;
  }): Promise<PublishIntentDto> {
    const ownerId = parseObjectId(params.ownerId);
    const projectId = parseObjectId(params.projectId);
    const videoVersionId = parseObjectId(params.videoVersionId);
    const videoAssetId = parseObjectId(params.videoAssetId);
    const instagramConnectionId = parseObjectId(params.instagramConnectionId);

    if (!ownerId || !projectId || !videoVersionId || !videoAssetId || !instagramConnectionId) {
      throw new Error('Invalid ObjectId reference for publish intent.');
    }

    const now = new Date();
    const doc: PublishIntentDocument = {
      _id: new ObjectId(),
      ownerId,
      projectId,
      videoVersionId,
      videoAssetId,
      videoSha256: params.videoSha256,
      instagramConnectionId,
      igUserId: params.igUserId,
      igUsername: params.igUsername,
      caption: params.caption,
      status: PublishIntentStatus.QUEUED,
      claimId: null,
      leaseExpiresAt: null,
      igContainerId: null,
      igMediaId: null,
      permalink: null,
      error: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await this.db.collection<PublishIntentDocument>(PUBLISH_INTENTS_COLLECTION).insertOne(doc);
    return toDto(doc);
  }

  async findBlockingIntent(params: {
    ownerId: string;
    videoVersionId: string;
    igUserId: string;
  }): Promise<PublishIntentDto | null> {
    const ownerId = parseObjectId(params.ownerId);
    const videoVersionId = parseObjectId(params.videoVersionId);
    if (!ownerId || !videoVersionId) return null;

    const doc = await this.db
      .collection<PublishIntentDocument>(PUBLISH_INTENTS_COLLECTION)
      .findOne({
        ownerId,
        videoVersionId,
        igUserId: params.igUserId,
        status: { $in: [...BLOCKING_PUBLISH_STATUSES] },
      });
    return doc ? toDto(doc) : null;
  }

  async deleteQueuedIntent(params: {
    ownerId: string;
    publishIntentId: string;
  }): Promise<boolean> {
    const ownerId = parseObjectId(params.ownerId);
    const intentId = parseObjectId(params.publishIntentId);
    if (!ownerId || !intentId) return false;

    const result = await this.db
      .collection<PublishIntentDocument>(PUBLISH_INTENTS_COLLECTION)
      .deleteOne({
        _id: intentId,
        ownerId,
        status: PublishIntentStatus.QUEUED,
      });
    return result.deletedCount > 0;
  }

  async findById(params: {
    ownerId: string;
    publishIntentId: string;
  }): Promise<PublishIntentDto | null> {
    const ownerId = parseObjectId(params.ownerId);
    const intentId = parseObjectId(params.publishIntentId);
    if (!ownerId || !intentId) return null;

    const doc = await this.db
      .collection<PublishIntentDocument>(PUBLISH_INTENTS_COLLECTION)
      .findOne({ _id: intentId, ownerId });
    return doc ? toDto(doc) : null;
  }

  async listByProject(params: {
    ownerId: string;
    projectId: string;
  }): Promise<PublishIntentDto[]> {
    const ownerId = parseObjectId(params.ownerId);
    const projectId = parseObjectId(params.projectId);
    if (!ownerId || !projectId) return [];

    const docs = await this.db
      .collection<PublishIntentDocument>(PUBLISH_INTENTS_COLLECTION)
      .find({ ownerId, projectId })
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();
    return docs.map(toDto);
  }

  async listByOwner(params: { ownerId: string }): Promise<PublishIntentDto[]> {
    const ownerId = parseObjectId(params.ownerId);
    if (!ownerId) return [];

    const docs = await this.db
      .collection<PublishIntentDocument>(PUBLISH_INTENTS_COLLECTION)
      .find({ ownerId })
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    return docs.map(toDto);
  }

  async reconcileIntent(params: {
    publishIntentId: string;
    input: ReconcilePublishIntentInput;
  }): Promise<ReconcilePublishIntentResult> {
    const intentId = parseObjectId(params.publishIntentId);
    if (!intentId) return { kind: 'not_found' };

    const col = this.db.collection<PublishIntentDocument>(PUBLISH_INTENTS_COLLECTION);
    const now = new Date();
    const nextStatus = params.input.status as PublishIntentStatus;
    const setUpdate: Record<string, unknown> = {
      status: nextStatus,
      claimId: params.input.claimId,
      updatedAt: now,
    };

    if (params.input.igContainerId !== undefined) {
      setUpdate.igContainerId = params.input.igContainerId;
    }
    if (params.input.igMediaId !== undefined) {
      setUpdate.igMediaId = params.input.igMediaId;
    }
    if (params.input.permalink !== undefined) {
      setUpdate.permalink = params.input.permalink;
    }
    if (params.input.error !== undefined) {
      setUpdate.error = params.input.error;
    }
    if (nextStatus === PublishIntentStatus.PUBLISHED) {
      setUpdate.publishedAt = now;
      setUpdate.error = null;
      setUpdate.leaseExpiresAt = null;
    } else if (
      nextStatus === PublishIntentStatus.FAILED ||
      nextStatus === PublishIntentStatus.OUTCOME_UNKNOWN
    ) {
      setUpdate.leaseExpiresAt = null;
    } else if (nextStatus === PublishIntentStatus.PUBLISHING) {
      setUpdate.leaseExpiresAt = new Date(now.getTime() + 5 * 60_000);
    }

    let updated: PublishIntentDocument | null;
    try {
      updated = await col.findOneAndUpdate(
        {
          _id: intentId,
          status: {
            $nin: [
              PublishIntentStatus.PUBLISHED,
              PublishIntentStatus.CANCELLED,
              PublishIntentStatus.OUTCOME_UNKNOWN,
            ],
          },
          $or: [{ claimId: null }, { claimId: params.input.claimId }],
        },
        { $set: setUpdate },
        { returnDocument: 'after' },
      );
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        return {
          kind: 'conflict',
          message: 'This Instagram media ID is already linked to another publish record.',
        };
      }
      throw err;
    }

    if (!updated) {
      const existing = await col.findOne({ _id: intentId });
      if (!existing) return { kind: 'not_found' };
      if (
        existing.status === PublishIntentStatus.PUBLISHED ||
        existing.status === PublishIntentStatus.CANCELLED ||
        existing.status === PublishIntentStatus.OUTCOME_UNKNOWN
      ) {
        return {
          kind: 'conflict',
          message: `Publish intent is locked in status ${existing.status}.`,
        };
      }
      return { kind: 'conflict', message: 'Stale publish claim ID.' };
    }

    if (nextStatus === PublishIntentStatus.PUBLISHED) {
      await this.db
        .collection(PROJECTS_COLLECTION)
        .updateOne(
          { _id: updated.projectId, ownerId: updated.ownerId },
          { $set: { status: ProjectStatus.PUBLISHED, updatedAt: now } },
        );
    } else if (nextStatus === PublishIntentStatus.OUTCOME_UNKNOWN) {
      await this.db
        .collection(PROJECTS_COLLECTION)
        .updateOne(
          { _id: updated.projectId, ownerId: updated.ownerId },
          { $set: { status: ProjectStatus.NEEDS_ATTENTION, updatedAt: now } },
        );
    } else if (
      nextStatus === PublishIntentStatus.FAILED &&
      params.input.error?.code === 'REAUTHORIZATION_REQUIRED'
    ) {
      await this.db.collection(INSTAGRAM_CONNECTIONS_COLLECTION).updateOne(
        { _id: updated.instagramConnectionId, ownerId: updated.ownerId },
        {
          $set: {
            status: InstagramConnectionStatus.EXPIRED,
            eligibleForPublishing: false,
            ineligibilityReason:
              'Instagram authorization expired or was revoked. Please reconnect Instagram.',
            encryptedAccessToken: null,
            updatedAt: now,
          },
        },
      );
    }

    return { kind: 'updated', intent: toDto(updated) };
  }
}
