import { ObjectId, type Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import {
  InstagramConnectionStatus,
  ProjectStatus,
  PublishIntentStatus,
  ScheduleStatus,
  type OperationErrorDto,
  type ReconcileScheduleInput,
  type ScheduleDto,
} from '@aivelo/shared';
import { INSTAGRAM_CONNECTIONS_COLLECTION } from '../instagram/instagram.repository.js';
import { PROJECTS_COLLECTION } from '../projects/projects.indexes.js';
import { type ProjectDocument } from '../projects/projects.repository.js';
import { PUBLISH_INTENTS_COLLECTION } from '../publishing/publishing.repository.js';

export const SCHEDULES_COLLECTION = 'schedules';

const BLOCKING_SCHEDULE_STATUSES: readonly ScheduleStatus[] = [
  ScheduleStatus.SCHEDULED,
  ScheduleStatus.CLAIMED,
  ScheduleStatus.PUBLISHING,
  ScheduleStatus.PAUSED,
  ScheduleStatus.OUTCOME_UNKNOWN,
];

const MODIFIABLE_SCHEDULE_STATUSES: readonly ScheduleStatus[] = [
  ScheduleStatus.SCHEDULED,
  ScheduleStatus.PAUSED,
];

export interface ScheduleDocument {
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
  scheduledAt: Date;
  timezone: string;
  status: ScheduleStatus;
  claimId: string | null;
  leaseExpiresAt: Date | null;
  igContainerId: string | null;
  igMediaId: string | null;
  permalink: string | null;
  pausedReason: string | null;
  error: OperationErrorDto | null;
  publishedAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RescheduleResult =
  | { kind: 'updated'; schedule: ScheduleDto }
  | { kind: 'not_found' }
  | { kind: 'conflict'; message: string };

export type CancelScheduleResult =
  | { kind: 'cancelled'; schedule: ScheduleDto }
  | { kind: 'not_found' }
  | { kind: 'conflict'; message: string };

export type ReconcileScheduleResult =
  | { kind: 'updated'; schedule: ScheduleDto }
  | { kind: 'not_found' }
  | { kind: 'conflict'; message: string };

export interface SchedulesRepository {
  createSchedule(params: {
    ownerId: string;
    projectId: string;
    videoVersionId: string;
    videoAssetId: string;
    videoSha256: string;
    instagramConnectionId: string;
    igUserId: string;
    igUsername: string | null;
    caption: string;
    scheduledAt: Date;
    timezone: string;
  }): Promise<ScheduleDto>;
  findBlockingSchedule(params: {
    ownerId: string;
    videoVersionId: string;
    igUserId: string;
  }): Promise<ScheduleDto | null>;
  findById(params: { ownerId: string; scheduleId: string }): Promise<ScheduleDto | null>;
  listByOwner(params: { ownerId: string; status?: ScheduleStatus }): Promise<ScheduleDto[]>;
  listByProject(params: { ownerId: string; projectId: string }): Promise<ScheduleDto[]>;
  reschedule(params: {
    ownerId: string;
    scheduleId: string;
    scheduledAt?: Date;
    timezone?: string;
    caption?: string;
    resumeFromPaused?: boolean;
    instagramConnectionId?: string;
    igUserId?: string;
    igUsername?: string | null;
  }): Promise<RescheduleResult>;
  cancelAtomic(params: { ownerId: string; scheduleId: string }): Promise<CancelScheduleResult>;
  pauseActiveByOwner(params: { ownerId: string; reason: string }): Promise<number>;
  reconcileSchedule(params: {
    scheduleId: string;
    input: ReconcileScheduleInput;
  }): Promise<ReconcileScheduleResult>;
}

function parseObjectId(raw: string): ObjectId | null {
  if (!ObjectId.isValid(raw)) return null;
  const parsed = new ObjectId(raw);
  return parsed.toHexString() === raw.toLowerCase() ? parsed : null;
}

function toDto(doc: ScheduleDocument): ScheduleDto {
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
    scheduledAt: doc.scheduledAt.toISOString(),
    timezone: doc.timezone,
    status: doc.status,
    igContainerId: doc.igContainerId ?? null,
    igMediaId: doc.igMediaId ?? null,
    permalink: doc.permalink ?? null,
    pausedReason: doc.pausedReason ?? null,
    error: doc.error ?? null,
    publishedAt: doc.publishedAt ? doc.publishedAt.toISOString() : null,
    cancelledAt: doc.cancelledAt ? doc.cancelledAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

const SCHEDULES_JSON_SCHEMA = {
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
    'scheduledAt',
    'timezone',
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
    scheduledAt: { bsonType: 'date' },
    timezone: { bsonType: 'string', minLength: 1 },
    status: {
      enum: [
        'SCHEDULED',
        'CLAIMED',
        'PUBLISHING',
        'PUBLISHED',
        'FAILED',
        'OUTCOME_UNKNOWN',
        'CANCELLED',
        'PAUSED',
      ],
    },
    claimId: { bsonType: ['string', 'null'] },
    leaseExpiresAt: { bsonType: ['date', 'null'] },
    igContainerId: { bsonType: ['string', 'null'] },
    igMediaId: { bsonType: ['string', 'null'] },
    permalink: { bsonType: ['string', 'null'] },
    pausedReason: { bsonType: ['string', 'null'] },
    publishedAt: { bsonType: ['date', 'null'] },
    cancelledAt: { bsonType: ['date', 'null'] },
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
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: unknown };
  return err.code === 11000;
}

async function ensureCollectionValidator(
  db: Db,
  name: string,
  schema: Record<string, unknown>,
  log: Logger,
): Promise<void> {
  if (typeof db.listCollections !== 'function') return;
  const existing = await db.listCollections({ name }).toArray();
  if (existing.length === 0) {
    await db.createCollection(name, {
      validator: { $jsonSchema: schema },
      validationLevel: 'strict',
      validationAction: 'error',
    });
    return;
  }
  try {
    await db.command({
      collMod: name,
      validator: { $jsonSchema: schema },
      validationLevel: 'strict',
      validationAction: 'error',
    });
  } catch (error) {
    if (!isPrivilegeError(error)) throw error;
    log.warn({ collection: name }, 'Skipping collMod validator update (insufficient privilege).');
  }
}

export async function ensureSchedulesIndexes(db: Db, logger?: Logger): Promise<void> {
  const log = logger ?? createLogger({ service: '@aivelo/api' });

  await ensureCollectionValidator(db, SCHEDULES_COLLECTION, SCHEDULES_JSON_SCHEMA, log);

  await db.collection(SCHEDULES_COLLECTION).createIndexes([
    {
      key: { status: 1, scheduledAt: 1 },
      name: 'idx_schedules_due_worker',
    },
    {
      key: { ownerId: 1, scheduledAt: 1, _id: -1 },
      name: 'idx_schedules_owner_scheduled',
    },
    {
      key: { ownerId: 1, projectId: 1, createdAt: -1 },
      name: 'idx_schedules_owner_project_created',
    },
    {
      key: { ownerId: 1, videoVersionId: 1, igUserId: 1 },
      name: 'uq_schedule_active_or_unknown',
      unique: true,
      partialFilterExpression: {
        status: { $in: [...BLOCKING_SCHEDULE_STATUSES] },
      },
    },
    {
      key: { ownerId: 1, igMediaId: 1 },
      name: 'uq_schedule_owner_ig_media',
      unique: true,
      partialFilterExpression: {
        igMediaId: { $type: 'string' },
      },
    },
  ]);

  log.info({ collection: SCHEDULES_COLLECTION }, 'Ensured schedules indexes.');
}

/**
 * Recomputes a project's derived Phase 2 dashboard status using priority:
 * NEEDS_ATTENTION (OUTCOME_UNKNOWN / PAUSED) > GENERATING > PUBLISHED > SCHEDULED > NEEDS_ATTENTION (FAILED) > READY > DRAFT.
 */
export async function syncProjectDashboardStatus(
  db: Db,
  ownerId: ObjectId,
  projectId: ObjectId,
  now = new Date(),
): Promise<ProjectStatus | null> {
  const projectsCol = db.collection<ProjectDocument>(PROJECTS_COLLECTION);
  const project = await projectsCol.findOne({ _id: projectId, ownerId, deletedAt: null });
  if (!project) return null;

  const intentsCol = db.collection(PUBLISH_INTENTS_COLLECTION);
  const schedulesCol = db.collection<ScheduleDocument>(SCHEDULES_COLLECTION);

  const [
    unknownIntent,
    unknownSchedule,
    pausedSchedule,
    publishedIntent,
    publishedSchedule,
    activeSchedule,
    failedSchedule,
  ] = await Promise.all([
    intentsCol.findOne({ ownerId, projectId, status: PublishIntentStatus.OUTCOME_UNKNOWN }),
    schedulesCol.findOne({ ownerId, projectId, status: ScheduleStatus.OUTCOME_UNKNOWN }),
    schedulesCol.findOne({ ownerId, projectId, status: ScheduleStatus.PAUSED }),
    intentsCol.findOne({ ownerId, projectId, status: PublishIntentStatus.PUBLISHED }),
    schedulesCol.findOne({ ownerId, projectId, status: ScheduleStatus.PUBLISHED }),
    schedulesCol.findOne({
      ownerId,
      projectId,
      status: {
        $in: [
          ScheduleStatus.SCHEDULED,
          ScheduleStatus.CLAIMED,
          ScheduleStatus.PUBLISHING,
        ],
      },
    }),
    schedulesCol.findOne({ ownerId, projectId, status: ScheduleStatus.FAILED }),
  ]);

  let derived: ProjectStatus;
  if (unknownIntent || unknownSchedule || pausedSchedule) {
    derived = ProjectStatus.NEEDS_ATTENTION;
  } else if (project.activeGenerationJobId) {
    derived = ProjectStatus.GENERATING;
  } else if (publishedIntent || publishedSchedule) {
    derived = ProjectStatus.PUBLISHED;
  } else if (activeSchedule) {
    derived = ProjectStatus.SCHEDULED;
  } else if (failedSchedule) {
    derived = ProjectStatus.NEEDS_ATTENTION;
  } else if (project.latestSuccessfulVideoVersionId) {
    derived = ProjectStatus.READY;
  } else {
    derived = ProjectStatus.DRAFT;
  }

  if (project.status !== derived) {
    await projectsCol.updateOne(
      { _id: projectId, ownerId },
      { $set: { status: derived, updatedAt: now } },
    );
  }
  return derived;
}

export class MongoSchedulesRepository implements SchedulesRepository {
  constructor(private readonly db: Db) {}

  async createSchedule(params: {
    ownerId: string;
    projectId: string;
    videoVersionId: string;
    videoAssetId: string;
    videoSha256: string;
    instagramConnectionId: string;
    igUserId: string;
    igUsername: string | null;
    caption: string;
    scheduledAt: Date;
    timezone: string;
  }): Promise<ScheduleDto> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    const videoVersionObjectId = parseObjectId(params.videoVersionId);
    const videoAssetObjectId = parseObjectId(params.videoAssetId);
    const connectionObjectId = parseObjectId(params.instagramConnectionId);
    if (
      !ownerObjectId ||
      !projectObjectId ||
      !videoVersionObjectId ||
      !videoAssetObjectId ||
      !connectionObjectId
    ) {
      throw new Error('Invalid identifier for schedule creation.');
    }

    const now = new Date();
    const doc: ScheduleDocument = {
      _id: new ObjectId(),
      ownerId: ownerObjectId,
      projectId: projectObjectId,
      videoVersionId: videoVersionObjectId,
      videoAssetId: videoAssetObjectId,
      videoSha256: params.videoSha256,
      instagramConnectionId: connectionObjectId,
      igUserId: params.igUserId,
      igUsername: params.igUsername,
      caption: params.caption,
      scheduledAt: params.scheduledAt,
      timezone: params.timezone,
      status: ScheduleStatus.SCHEDULED,
      claimId: null,
      leaseExpiresAt: null,
      igContainerId: null,
      igMediaId: null,
      permalink: null,
      pausedReason: null,
      error: null,
      publishedAt: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await this.db.collection<ScheduleDocument>(SCHEDULES_COLLECTION).insertOne(doc);
    await syncProjectDashboardStatus(this.db, ownerObjectId, projectObjectId, now);
    return toDto(doc);
  }

  async findBlockingSchedule(params: {
    ownerId: string;
    videoVersionId: string;
    igUserId: string;
  }): Promise<ScheduleDto | null> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const videoVersionObjectId = parseObjectId(params.videoVersionId);
    if (!ownerObjectId || !videoVersionObjectId) return null;

    const doc = await this.db.collection<ScheduleDocument>(SCHEDULES_COLLECTION).findOne({
      ownerId: ownerObjectId,
      videoVersionId: videoVersionObjectId,
      igUserId: params.igUserId,
      status: { $in: [...BLOCKING_SCHEDULE_STATUSES] },
    });
    return doc ? toDto(doc) : null;
  }

  async findById(params: { ownerId: string; scheduleId: string }): Promise<ScheduleDto | null> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const scheduleObjectId = parseObjectId(params.scheduleId);
    if (!ownerObjectId || !scheduleObjectId) return null;

    const doc = await this.db
      .collection<ScheduleDocument>(SCHEDULES_COLLECTION)
      .findOne({ _id: scheduleObjectId, ownerId: ownerObjectId });
    return doc ? toDto(doc) : null;
  }

  async listByOwner(params: { ownerId: string; status?: ScheduleStatus }): Promise<ScheduleDto[]> {
    const ownerObjectId = parseObjectId(params.ownerId);
    if (!ownerObjectId) return [];

    const filter: Record<string, unknown> = { ownerId: ownerObjectId };
    if (params.status) {
      filter.status = params.status;
    }

    const docs = await this.db
      .collection<ScheduleDocument>(SCHEDULES_COLLECTION)
      .find(filter)
      .sort({ scheduledAt: 1, createdAt: -1 })
      .limit(100)
      .toArray();
    return docs.map(toDto);
  }

  async listByProject(params: { ownerId: string; projectId: string }): Promise<ScheduleDto[]> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    if (!ownerObjectId || !projectObjectId) return [];

    const docs = await this.db
      .collection<ScheduleDocument>(SCHEDULES_COLLECTION)
      .find({ ownerId: ownerObjectId, projectId: projectObjectId })
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    return docs.map(toDto);
  }

  async reschedule(params: {
    ownerId: string;
    scheduleId: string;
    scheduledAt?: Date;
    timezone?: string;
    caption?: string;
    resumeFromPaused?: boolean;
    instagramConnectionId?: string;
    igUserId?: string;
    igUsername?: string | null;
  }): Promise<RescheduleResult> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const scheduleObjectId = parseObjectId(params.scheduleId);
    if (!ownerObjectId || !scheduleObjectId) return { kind: 'not_found' };

    const col = this.db.collection<ScheduleDocument>(SCHEDULES_COLLECTION);
    const now = new Date();
    const setUpdate: Record<string, unknown> = { updatedAt: now };

    if (params.scheduledAt !== undefined) setUpdate.scheduledAt = params.scheduledAt;
    if (params.timezone !== undefined) setUpdate.timezone = params.timezone;
    if (params.caption !== undefined) setUpdate.caption = params.caption;
    if (params.resumeFromPaused) {
      setUpdate.status = ScheduleStatus.SCHEDULED;
      setUpdate.pausedReason = null;
      setUpdate.error = null;
      setUpdate.claimId = null;
      setUpdate.leaseExpiresAt = null;
      if (params.instagramConnectionId) {
        const connObjectId = parseObjectId(params.instagramConnectionId);
        if (!connObjectId) return { kind: 'conflict', message: 'Invalid Instagram connection ID.' };
        setUpdate.instagramConnectionId = connObjectId;
      }
      if (params.igUserId !== undefined) setUpdate.igUserId = params.igUserId;
      if (params.igUsername !== undefined) setUpdate.igUsername = params.igUsername;
    }

    let updated: ScheduleDocument | null;
    try {
      updated = await col.findOneAndUpdate(
        {
          _id: scheduleObjectId,
          ownerId: ownerObjectId,
          status: { $in: [...MODIFIABLE_SCHEDULE_STATUSES] },
        },
        { $set: setUpdate },
        { returnDocument: 'after' },
      );
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        return {
          kind: 'conflict',
          message:
            'Another active or uncertain schedule already exists for this video and Instagram account.',
        };
      }
      throw err;
    }

    if (!updated) {
      const existing = await col.findOne({ _id: scheduleObjectId, ownerId: ownerObjectId });
      if (!existing) return { kind: 'not_found' };
      return {
        kind: 'conflict',
        message: `Schedule cannot be modified in status ${existing.status}.`,
      };
    }

    await syncProjectDashboardStatus(this.db, ownerObjectId, updated.projectId, now);
    return { kind: 'updated', schedule: toDto(updated) };
  }

  async cancelAtomic(params: {
    ownerId: string;
    scheduleId: string;
  }): Promise<CancelScheduleResult> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const scheduleObjectId = parseObjectId(params.scheduleId);
    if (!ownerObjectId || !scheduleObjectId) return { kind: 'not_found' };

    const col = this.db.collection<ScheduleDocument>(SCHEDULES_COLLECTION);
    const now = new Date();

    const updated = await col.findOneAndUpdate(
      {
        _id: scheduleObjectId,
        ownerId: ownerObjectId,
        status: { $in: [...MODIFIABLE_SCHEDULE_STATUSES] },
      },
      {
        $set: {
          status: ScheduleStatus.CANCELLED,
          cancelledAt: now,
          updatedAt: now,
          claimId: null,
          leaseExpiresAt: null,
        },
      },
      { returnDocument: 'after' },
    );

    if (!updated) {
      const existing = await col.findOne({ _id: scheduleObjectId, ownerId: ownerObjectId });
      if (!existing) return { kind: 'not_found' };
      return {
        kind: 'conflict',
        message: `Schedule cannot be cancelled because it is already ${existing.status}.`,
      };
    }

    await syncProjectDashboardStatus(this.db, ownerObjectId, updated.projectId, now);
    return { kind: 'cancelled', schedule: toDto(updated) };
  }

  async pauseActiveByOwner(params: { ownerId: string; reason: string }): Promise<number> {
    const ownerObjectId = parseObjectId(params.ownerId);
    if (!ownerObjectId) return 0;

    const col = this.db.collection<ScheduleDocument>(SCHEDULES_COLLECTION);
    const now = new Date();
    const pausableStatuses = [ScheduleStatus.SCHEDULED, ScheduleStatus.CLAIMED];
    const activeDocs = await col
      .find({ ownerId: ownerObjectId, status: { $in: pausableStatuses } })
      .project<{ projectId: ObjectId }>({ projectId: 1 })
      .toArray();

    if (activeDocs.length === 0) return 0;

    const res = await col.updateMany(
      { ownerId: ownerObjectId, status: { $in: pausableStatuses } },
      {
        $set: {
          status: ScheduleStatus.PAUSED,
          pausedReason: params.reason,
          claimId: null,
          leaseExpiresAt: null,
          updatedAt: now,
          error: {
            code: 'INSTAGRAM_DISCONNECTED',
            message: params.reason,
            retryable: false,
          },
        },
      },
    );

    const uniqueProjectIds = new Map<string, ObjectId>();
    for (const d of activeDocs) {
      uniqueProjectIds.set(d.projectId.toHexString(), d.projectId);
    }
    for (const projectId of uniqueProjectIds.values()) {
      await syncProjectDashboardStatus(this.db, ownerObjectId, projectId, now);
    }

    return res.modifiedCount;
  }

  async reconcileSchedule(params: {
    scheduleId: string;
    input: ReconcileScheduleInput;
  }): Promise<ReconcileScheduleResult> {
    const scheduleObjectId = parseObjectId(params.scheduleId);
    if (!scheduleObjectId) return { kind: 'not_found' };

    const col = this.db.collection<ScheduleDocument>(SCHEDULES_COLLECTION);
    const now = new Date();
    const nextStatus = params.input.status as ScheduleStatus;
    const setUpdate: Record<string, unknown> = {
      status: nextStatus,
      claimId: params.input.claimId,
      updatedAt: now,
    };

    if (params.input.igContainerId !== undefined) setUpdate.igContainerId = params.input.igContainerId;
    if (params.input.igMediaId !== undefined) setUpdate.igMediaId = params.input.igMediaId;
    if (params.input.permalink !== undefined) setUpdate.permalink = params.input.permalink;
    if (params.input.pausedReason !== undefined) setUpdate.pausedReason = params.input.pausedReason;
    if (params.input.error !== undefined) setUpdate.error = params.input.error;

    if (nextStatus === ScheduleStatus.PUBLISHED) {
      setUpdate.publishedAt = now;
      setUpdate.error = null;
      setUpdate.pausedReason = null;
      setUpdate.leaseExpiresAt = null;
    } else if (
      nextStatus === ScheduleStatus.FAILED ||
      nextStatus === ScheduleStatus.OUTCOME_UNKNOWN ||
      nextStatus === ScheduleStatus.PAUSED
    ) {
      setUpdate.leaseExpiresAt = null;
      if (nextStatus === ScheduleStatus.PAUSED) {
        setUpdate.claimId = null;
      }
    } else if (nextStatus === ScheduleStatus.PUBLISHING) {
      setUpdate.leaseExpiresAt = new Date(now.getTime() + 5 * 60_000);
    }

    let updated: ScheduleDocument | null;
    try {
      updated = await col.findOneAndUpdate(
        {
          _id: scheduleObjectId,
          status: {
            $nin: [
              ScheduleStatus.PUBLISHED,
              ScheduleStatus.CANCELLED,
              ScheduleStatus.OUTCOME_UNKNOWN,
            ],
          },
          claimId: params.input.claimId,
        },
        { $set: setUpdate },
        { returnDocument: 'after' },
      );
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        return {
          kind: 'conflict',
          message: 'This Instagram media ID is already linked to another schedule.',
        };
      }
      throw err;
    }

    if (!updated) {
      const existing = await col.findOne({ _id: scheduleObjectId });
      if (!existing) return { kind: 'not_found' };
      if (
        existing.status === ScheduleStatus.PUBLISHED ||
        existing.status === ScheduleStatus.CANCELLED ||
        existing.status === ScheduleStatus.OUTCOME_UNKNOWN
      ) {
        return {
          kind: 'conflict',
          message: `Schedule is locked in status ${existing.status}.`,
        };
      }
      return { kind: 'conflict', message: 'Stale schedule claim ID.' };
    }

    await syncProjectDashboardStatus(this.db, updated.ownerId, updated.projectId, now);

    if (
      (nextStatus === ScheduleStatus.PAUSED || nextStatus === ScheduleStatus.FAILED) &&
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
      await this.pauseActiveByOwner({
        ownerId: updated.ownerId.toHexString(),
        reason:
          'Instagram authorization expired or was revoked. Reconnect Instagram to resume.',
      });
    }

    return { kind: 'updated', schedule: toDto(updated) };
  }
}
