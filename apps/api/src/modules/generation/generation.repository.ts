import crypto from 'node:crypto';
import { ObjectId, type Db, type Document } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import {
  GenerationJobStatus,
  GenerationStage,
  ProjectStatus,
  type GenerationJobDto,
  type GenerationPipelineSummaryDto,
  type OperationErrorDto,
  type VoicePresetId,
  type WorkerJobEventInput,
} from '@aivelo/shared';
import { PROJECTS_COLLECTION } from '../projects/projects.indexes.js';

export const GENERATION_JOBS_COLLECTION = 'generationJobs';
export const DEFAULT_JOB_LEASE_MS = 180_000;
export const DEFAULT_MAX_JOB_ATTEMPTS = 3;

export interface GenerationJobDocument {
  _id: ObjectId;
  ownerId: ObjectId;
  projectId: ObjectId;
  storyboardVersionId: ObjectId;
  storyboardVersion: number;
  voicePresetId: VoicePresetId;
  language: 'en' | 'hi' | 'te';
  status: GenerationJobStatus;
  stage: GenerationStage;
  progressPercent: number | null;
  attempt: number;
  maxAttempts: number;
  cancelRequested: boolean;
  completedStages: GenerationStage[];
  stageArtifacts?: Document | null;
  pipelineSummary?: GenerationPipelineSummaryDto | null;
  retryOfJobId?: ObjectId | null;
  error: OperationErrorDto | null;
  leaseOwner: string | null;
  claimId: string | null;
  leaseExpiresAt: Date | null;
  heartbeatAt: Date | null;
  processedEventIds: string[];
  createdAt: Date;
  updatedAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

export type CreateGenerationJobResult =
  | { kind: 'created'; job: GenerationJobDto }
  | { kind: 'project_not_found' }
  | { kind: 'conflict_active_job' };

export type CancelGenerationJobResult =
  | { kind: 'updated'; job: GenerationJobDto }
  | { kind: 'not_found' }
  | { kind: 'conflict'; latest: GenerationJobDto };

export type RetryGenerationJobResult =
  | { kind: 'created'; job: GenerationJobDto }
  | { kind: 'not_found' }
  | { kind: 'conflict'; message: string };

export type ApplyWorkerEventResult =
  | { kind: 'applied'; job: GenerationJobDto }
  | { kind: 'duplicate'; job: GenerationJobDto }
  | { kind: 'not_found' }
  | { kind: 'conflict'; message: string };

export interface GenerationRepository {
  createJob(params: {
    ownerId: string;
    projectId: string;
    storyboardVersionId: string;
    storyboardVersion: number;
    voicePresetId: VoicePresetId;
    language: 'en' | 'hi' | 'te';
    completedStages?: GenerationStage[];
    stageArtifacts?: Document | null;
    pipelineSummary?: GenerationPipelineSummaryDto | null;
    retryOfJobId?: string | null;
  }): Promise<CreateGenerationJobResult>;
  findById(params: { ownerId: string; jobId: string }): Promise<GenerationJobDto | null>;
  listByProject(params: { ownerId: string; projectId: string }): Promise<GenerationJobDto[]>;
  requestCancel(params: { ownerId: string; jobId: string }): Promise<CancelGenerationJobResult>;
  retryJob(params: { ownerId: string; jobId: string }): Promise<RetryGenerationJobResult>;
  claimNextJob(params: {
    workerId: string;
    leaseDurationMs?: number;
  }): Promise<{ job: GenerationJobDto; claimId: string } | null>;
  applyWorkerEvent(params: {
    jobId: string;
    event: WorkerJobEventInput;
    leaseDurationMs?: number;
  }): Promise<ApplyWorkerEventResult>;
}

function parseObjectId(raw: string): ObjectId | null {
  if (!ObjectId.isValid(raw)) {
    return null;
  }
  const parsed = new ObjectId(raw);
  return parsed.toHexString() === raw.toLowerCase() ? parsed : null;
}

function toDto(doc: GenerationJobDocument): GenerationJobDto {
  return {
    id: doc._id.toHexString(),
    projectId: doc.projectId.toHexString(),
    storyboardVersionId: doc.storyboardVersionId.toHexString(),
    storyboardVersion: doc.storyboardVersion,
    voicePresetId: doc.voicePresetId,
    language: doc.language,
    status: doc.status,
    stage: doc.stage,
    progressPercent: doc.progressPercent ?? null,
    attempt: doc.attempt,
    maxAttempts: doc.maxAttempts,
    cancelRequested: Boolean(doc.cancelRequested),
    completedStages: doc.completedStages ?? [],
    pipelineSummary: doc.pipelineSummary ?? null,
    error: doc.error ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    startedAt: doc.startedAt ? doc.startedAt.toISOString() : null,
    completedAt: doc.completedAt ? doc.completedAt.toISOString() : null,
  };
}

function isTerminalStatus(status: GenerationJobStatus): boolean {
  return (
    status === GenerationJobStatus.SUCCEEDED ||
    status === GenerationJobStatus.FAILED ||
    status === GenerationJobStatus.CANCELLED
  );
}

const GENERATION_JOBS_JSON_SCHEMA = {
  bsonType: 'object',
  required: [
    'ownerId',
    'projectId',
    'storyboardVersionId',
    'storyboardVersion',
    'voicePresetId',
    'language',
    'status',
    'stage',
    'attempt',
    'maxAttempts',
    'cancelRequested',
    'completedStages',
    'processedEventIds',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    ownerId: { bsonType: 'objectId' },
    projectId: { bsonType: 'objectId' },
    storyboardVersionId: { bsonType: 'objectId' },
    storyboardVersion: { bsonType: 'int', minimum: 1 },
    voicePresetId: { bsonType: 'string', minLength: 1 },
    language: { enum: ['en', 'hi', 'te'] },
    status: {
      enum: ['QUEUED', 'RUNNING', 'CANCEL_REQUESTED', 'CANCELLED', 'SUCCEEDED', 'FAILED'],
    },
    stage: {
      enum: [
        'PREPARING_SCENES',
        'CREATING_NARRATION',
        'TIMING_CAPTIONS',
        'RENDERING_VIDEO',
        'VALIDATING_OUTPUT',
      ],
    },
    progressPercent: { bsonType: ['int', 'double', 'null'], minimum: 0, maximum: 100 },
    attempt: { bsonType: 'int', minimum: 0 },
    maxAttempts: { bsonType: 'int', minimum: 1 },
    cancelRequested: { bsonType: 'bool' },
    completedStages: { bsonType: 'array' },
    processedEventIds: { bsonType: 'array' },
    leaseOwner: { bsonType: ['string', 'null'] },
    claimId: { bsonType: ['string', 'null'] },
    leaseExpiresAt: { bsonType: ['date', 'null'] },
    heartbeatAt: { bsonType: ['date', 'null'] },
    createdAt: { bsonType: 'date' },
    updatedAt: { bsonType: 'date' },
    startedAt: { bsonType: ['date', 'null'] },
    completedAt: { bsonType: ['date', 'null'] },
  },
};

function isPrivilegeError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as { code?: unknown; codeName?: unknown; message?: unknown };
  if (err.code === 13 || err.code === 8000 || err.codeName === 'Unauthorized') {
    return true;
  }
  return typeof err.message === 'string' && /not allowed to do action \[collMod\]/i.test(err.message);
}

export async function ensureGenerationJobsIndexes(
  db: Db,
  logger: Logger = createLogger({ service: '@aivelo/api' }),
): Promise<void> {
  if (typeof db.listCollections === 'function') {
    const existing = await db.listCollections({ name: GENERATION_JOBS_COLLECTION }).toArray();
    if (existing.length === 0) {
      await db.createCollection(GENERATION_JOBS_COLLECTION, {
        validator: { $jsonSchema: GENERATION_JOBS_JSON_SCHEMA },
        validationLevel: 'strict',
        validationAction: 'error',
      });
      logger.info(
        { collection: GENERATION_JOBS_COLLECTION },
        'Created generationJobs collection with validator.',
      );
    } else {
      try {
        await db.command({
          collMod: GENERATION_JOBS_COLLECTION,
          validator: { $jsonSchema: GENERATION_JOBS_JSON_SCHEMA },
          validationLevel: 'strict',
          validationAction: 'error',
        });
        logger.info(
          { collection: GENERATION_JOBS_COLLECTION },
          'Updated generationJobs collection validator via collMod.',
        );
      } catch (error) {
        if (!isPrivilegeError(error)) {
          throw error;
        }
        logger.warn(
          { collection: GENERATION_JOBS_COLLECTION },
          'Skipping collMod validator update because the database user lacks collMod privilege.',
        );
      }
    }
  }

  const col = db.collection<GenerationJobDocument>(GENERATION_JOBS_COLLECTION);

  // Enforce at most one active generation job per project at the database layer.
  await col.createIndex(
    { projectId: 1 },
    {
      unique: true,
      name: 'uq_generation_active_project',
      partialFilterExpression: {
        status: {
          $in: [
            GenerationJobStatus.QUEUED,
            GenerationJobStatus.RUNNING,
            GenerationJobStatus.CANCEL_REQUESTED,
          ],
        },
      },
    },
  );
  await col.createIndex(
    { ownerId: 1, projectId: 1, createdAt: -1 },
    { name: 'idx_generation_owner_project_created' },
  );
  await col.createIndex(
    { status: 1, leaseExpiresAt: 1, createdAt: 1 },
    { name: 'idx_generation_claim_lease' },
  );

  logger.info({ collection: GENERATION_JOBS_COLLECTION }, 'Ensured generationJobs indexes.');
}

export class MongoGenerationRepository implements GenerationRepository {
  constructor(private readonly db: Db) {}

  private jobsCol() {
    return this.db.collection<GenerationJobDocument>(GENERATION_JOBS_COLLECTION);
  }

  private projectsCol() {
    return this.db.collection(PROJECTS_COLLECTION);
  }

  async createJob(params: {
    ownerId: string;
    projectId: string;
    storyboardVersionId: string;
    storyboardVersion: number;
    voicePresetId: VoicePresetId;
    language: 'en' | 'hi' | 'te';
    completedStages?: GenerationStage[];
    stageArtifacts?: Document | null;
    pipelineSummary?: GenerationPipelineSummaryDto | null;
    retryOfJobId?: string | null;
  }): Promise<CreateGenerationJobResult> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    const storyboardObjectId = parseObjectId(params.storyboardVersionId);
    if (!ownerObjectId || !projectObjectId || !storyboardObjectId) {
      throw new Error('Invalid identifier for generation job.');
    }

    const jobId = new ObjectId();
    const now = new Date();

    const existingProject = await this.projectsCol().findOne({
      _id: projectObjectId,
      ownerId: ownerObjectId,
      deletedAt: null,
    });
    if (!existingProject) {
      return { kind: 'project_not_found' };
    }
    const previousStatus =
      (existingProject.status as ProjectStatus | undefined) ??
      (existingProject.latestSuccessfulVideoVersionId
        ? ProjectStatus.READY
        : ProjectStatus.DRAFT);

    // Atomically claim the project's activeGenerationJobId slot (1 active pipeline per project).
    const claimedProject = await this.projectsCol().findOneAndUpdate(
      {
        _id: projectObjectId,
        ownerId: ownerObjectId,
        deletedAt: null,
        activeGenerationJobId: null,
      },
      {
        $set: {
          activeGenerationJobId: jobId,
          status: ProjectStatus.GENERATING,
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    );

    if (!claimedProject) {
      return { kind: 'conflict_active_job' };
    }

    const completed = params.completedStages ?? [];
    const doc: GenerationJobDocument = {
      _id: jobId,
      ownerId: ownerObjectId,
      projectId: projectObjectId,
      storyboardVersionId: storyboardObjectId,
      storyboardVersion: params.storyboardVersion,
      voicePresetId: params.voicePresetId,
      language: params.language,
      status: GenerationJobStatus.QUEUED,
      stage: GenerationStage.PREPARING_SCENES,
      progressPercent: null,
      attempt: 0,
      maxAttempts: DEFAULT_MAX_JOB_ATTEMPTS,
      cancelRequested: false,
      completedStages: completed,
      ...(params.stageArtifacts ? { stageArtifacts: params.stageArtifacts } : {}),
      ...(params.pipelineSummary ? { pipelineSummary: params.pipelineSummary } : {}),
      ...(params.retryOfJobId ? { retryOfJobId: parseObjectId(params.retryOfJobId) } : {}),
      error: null,
      leaseOwner: null,
      claimId: null,
      leaseExpiresAt: null,
      heartbeatAt: null,
      processedEventIds: [],
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      completedAt: null,
    };

    try {
      await this.jobsCol().insertOne(doc);
      return { kind: 'created', job: toDto(doc) };
    } catch (error) {
      // Roll back project claim AND previous status on insert failure.
      await this.projectsCol().updateOne(
        { _id: projectObjectId, activeGenerationJobId: jobId },
        {
          $set: {
            activeGenerationJobId: null,
            status: previousStatus,
            updatedAt: new Date(),
          },
        },
      );
      if (
        error &&
        typeof error === 'object' &&
        (error as { code?: number }).code === 11000
      ) {
        return { kind: 'conflict_active_job' };
      }
      throw error;
    }
  }

  async findById(params: { ownerId: string; jobId: string }): Promise<GenerationJobDto | null> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const jobObjectId = parseObjectId(params.jobId);
    if (!ownerObjectId || !jobObjectId) {
      return null;
    }

    const doc = await this.jobsCol().findOne({ _id: jobObjectId, ownerId: ownerObjectId });
    return doc ? toDto(doc) : null;
  }

  async listByProject(params: {
    ownerId: string;
    projectId: string;
  }): Promise<GenerationJobDto[]> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    if (!ownerObjectId || !projectObjectId) {
      return [];
    }

    const docs = await this.jobsCol()
      .find({ ownerId: ownerObjectId, projectId: projectObjectId })
      .sort({ createdAt: -1 })
      .toArray();

    return docs.map(toDto);
  }

  async requestCancel(params: {
    ownerId: string;
    jobId: string;
  }): Promise<CancelGenerationJobResult> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const jobObjectId = parseObjectId(params.jobId);
    if (!ownerObjectId || !jobObjectId) {
      return { kind: 'not_found' };
    }

    const existing = await this.jobsCol().findOne({ _id: jobObjectId, ownerId: ownerObjectId });
    if (!existing) {
      return { kind: 'not_found' };
    }

    if (isTerminalStatus(existing.status)) {
      return { kind: 'conflict', latest: toDto(existing) };
    }

    const now = new Date();

    // If still QUEUED and unclaimed, cancel immediately and free the project slot.
    if (existing.status === GenerationJobStatus.QUEUED) {
      const cancelled = await this.jobsCol().findOneAndUpdate(
        {
          _id: jobObjectId,
          ownerId: ownerObjectId,
          status: GenerationJobStatus.QUEUED,
        },
        {
          $set: {
            status: GenerationJobStatus.CANCELLED,
            cancelRequested: true,
            updatedAt: now,
            completedAt: now,
          },
        },
        { returnDocument: 'after' },
      );

      if (cancelled) {
        await this.releaseProjectSlot(cancelled.projectId, cancelled._id, ProjectStatus.DRAFT);
        return { kind: 'updated', job: toDto(cancelled) };
      }
    }

    // Cooperative cancel for RUNNING jobs.
    const cancelRequested = await this.jobsCol().findOneAndUpdate(
      {
        _id: jobObjectId,
        ownerId: ownerObjectId,
        status: {
          $in: [GenerationJobStatus.RUNNING, GenerationJobStatus.CANCEL_REQUESTED],
        },
      },
      {
        $set: {
          status: GenerationJobStatus.CANCEL_REQUESTED,
          cancelRequested: true,
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    );

    if (cancelRequested) {
      return { kind: 'updated', job: toDto(cancelRequested) };
    }

    const latest = await this.jobsCol().findOne({ _id: jobObjectId, ownerId: ownerObjectId });
    return latest ? { kind: 'conflict', latest: toDto(latest) } : { kind: 'not_found' };
  }

  async retryJob(params: { ownerId: string; jobId: string }): Promise<RetryGenerationJobResult> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const jobObjectId = parseObjectId(params.jobId);
    if (!ownerObjectId || !jobObjectId) {
      return { kind: 'not_found' };
    }

    const existing = await this.jobsCol().findOne({ _id: jobObjectId, ownerId: ownerObjectId });
    if (!existing) {
      return { kind: 'not_found' };
    }

    if (existing.status !== GenerationJobStatus.FAILED || !existing.error?.retryable) {
      return {
        kind: 'conflict',
        message: 'Only failed jobs with a retryable error can be retried.',
      };
    }

    // Only carry forward completedStages whose backing artifacts actually exist on the failed job.
    const rawCompleted = existing.completedStages ?? [];
    const artifacts = existing.stageArtifacts as
      | { timeline?: unknown; render?: unknown; sceneManifest?: unknown }
      | null
      | undefined;
    const safeCompleted = rawCompleted.filter((stage) => {
      if (stage === GenerationStage.TIMING_CAPTIONS && !artifacts?.timeline) {
        return false;
      }
      if (stage === GenerationStage.RENDERING_VIDEO && !artifacts?.render) {
        return false;
      }
      return true;
    });

    const created = await this.createJob({
      ownerId: params.ownerId,
      projectId: existing.projectId.toHexString(),
      storyboardVersionId: existing.storyboardVersionId.toHexString(),
      storyboardVersion: existing.storyboardVersion,
      voicePresetId: existing.voicePresetId,
      language: existing.language,
      completedStages: safeCompleted,
      stageArtifacts: artifacts ?? null,
      pipelineSummary: existing.pipelineSummary ?? null,
      retryOfJobId: existing._id.toHexString(),
    });

    if (created.kind === 'project_not_found') {
      return { kind: 'not_found' };
    }
    if (created.kind === 'conflict_active_job') {
      return {
        kind: 'conflict',
        message: 'An active generation job is already running for this project.',
      };
    }

    return { kind: 'created', job: created.job };
  }

  async reapExpiredJobs(now: Date = new Date()): Promise<number> {
    let reaped = 0;
    for (let i = 0; i < 20; i += 1) {
      const expired = await this.jobsCol().findOneAndUpdate(
        {
          status: {
            $in: [GenerationJobStatus.RUNNING, GenerationJobStatus.CANCEL_REQUESTED],
          },
          leaseExpiresAt: { $lt: now },
          $expr: { $gte: ['$attempt', '$maxAttempts'] },
        },
        {
          $set: {
            status: GenerationJobStatus.FAILED,
            leaseExpiresAt: null,
            completedAt: now,
            updatedAt: now,
            error: {
              code: 'PROVIDER_UNAVAILABLE',
              message:
                'Generation worker stopped responding after maximum retry attempts. You can retry safely.',
              retryable: true,
            },
          },
        },
        { sort: { leaseExpiresAt: 1 }, returnDocument: 'after' },
      );
      if (!expired) break;
      await this.releaseProjectSlot(expired.projectId, expired._id, ProjectStatus.NEEDS_ATTENTION);
      reaped += 1;
    }
    return reaped;
  }

  async claimNextJob(params: {
    workerId: string;
    leaseDurationMs?: number;
  }): Promise<{ job: GenerationJobDto; claimId: string } | null> {
    const now = new Date();
    await this.reapExpiredJobs(now);

    const leaseDurationMs = params.leaseDurationMs ?? DEFAULT_JOB_LEASE_MS;
    const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs);
    const claimId = `claim_${crypto.randomBytes(12).toString('hex')}`;

    // 1. Prefer fresh QUEUED jobs (set startedAt on first claim).
    const queuedClaim = await this.jobsCol().findOneAndUpdate(
      { status: GenerationJobStatus.QUEUED },
      {
        $set: {
          status: GenerationJobStatus.RUNNING,
          leaseOwner: params.workerId,
          claimId,
          leaseExpiresAt,
          heartbeatAt: now,
          updatedAt: now,
          startedAt: now,
        },
        $inc: { attempt: 1 },
      },
      { sort: { createdAt: 1 }, returnDocument: 'after' },
    );
    if (queuedClaim) {
      return { job: toDto(queuedClaim), claimId };
    }

    // 2. Reclaim expired CANCEL_REQUESTED jobs while preserving CANCEL_REQUESTED status & startedAt.
    const cancelReclaim = await this.jobsCol().findOneAndUpdate(
      {
        status: GenerationJobStatus.CANCEL_REQUESTED,
        leaseExpiresAt: { $lt: now },
        $expr: { $lt: ['$attempt', '$maxAttempts'] },
      },
      {
        $set: {
          status: GenerationJobStatus.CANCEL_REQUESTED,
          leaseOwner: params.workerId,
          claimId,
          leaseExpiresAt,
          heartbeatAt: now,
          updatedAt: now,
        },
        $inc: { attempt: 1 },
      },
      { sort: { createdAt: 1 }, returnDocument: 'after' },
    );
    if (cancelReclaim) {
      return { job: toDto(cancelReclaim), claimId };
    }

    // 3. Reclaim expired RUNNING jobs while preserving original startedAt.
    const runningReclaim = await this.jobsCol().findOneAndUpdate(
      {
        status: GenerationJobStatus.RUNNING,
        leaseExpiresAt: { $lt: now },
        $expr: { $lt: ['$attempt', '$maxAttempts'] },
      },
      {
        $set: {
          status: GenerationJobStatus.RUNNING,
          leaseOwner: params.workerId,
          claimId,
          leaseExpiresAt,
          heartbeatAt: now,
          updatedAt: now,
        },
        $inc: { attempt: 1 },
      },
      { sort: { createdAt: 1 }, returnDocument: 'after' },
    );
    if (runningReclaim) {
      return { job: toDto(runningReclaim), claimId };
    }

    return null;
  }

  async applyWorkerEvent(params: {
    jobId: string;
    event: WorkerJobEventInput;
    leaseDurationMs?: number;
  }): Promise<ApplyWorkerEventResult> {
    const jobObjectId = parseObjectId(params.jobId);
    if (!jobObjectId) {
      return { kind: 'not_found' };
    }

    const existing = await this.jobsCol().findOne({ _id: jobObjectId });
    if (!existing) {
      return { kind: 'not_found' };
    }

    if (existing.processedEventIds.includes(params.event.eventId)) {
      return { kind: 'duplicate', job: toDto(existing) };
    }

    if (existing.claimId !== params.event.claimId) {
      return {
        kind: 'conflict',
        message: 'Stale or invalid worker claimId for this generation job.',
      };
    }

    if (isTerminalStatus(existing.status)) {
      return {
        kind: 'conflict',
        message: 'Generation job is already in a terminal state.',
      };
    }

    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + (params.leaseDurationMs ?? DEFAULT_JOB_LEASE_MS));
    const $set: Document = {
      heartbeatAt: now,
      leaseExpiresAt,
      updatedAt: now,
    };

    if (params.event.eventType === 'STAGE_STARTED' && params.event.stage) {
      $set.stage = params.event.stage as GenerationStage;
    } else if (params.event.eventType === 'STAGE_COMPLETED' && params.event.stage) {
      $set.stage = params.event.stage as GenerationStage;
      const completed = new Set(existing.completedStages ?? []);
      completed.add(params.event.stage as GenerationStage);
      $set.completedStages = Array.from(completed);
    } else if (params.event.eventType === 'JOB_SUCCEEDED') {
      $set.status = GenerationJobStatus.SUCCEEDED;
      $set.stage = GenerationStage.VALIDATING_OUTPUT;
      $set.completedAt = now;
      $set.leaseExpiresAt = null;
      $set.error = null;
    } else if (params.event.eventType === 'JOB_FAILED') {
      $set.status = GenerationJobStatus.FAILED;
      $set.completedAt = now;
      $set.leaseExpiresAt = null;
      $set.error = params.event.error ?? {
        code: 'INTERNAL_ERROR',
        message: 'Video generation failed unexpectedly.',
        retryable: true,
      };
    } else if (params.event.eventType === 'JOB_CANCELLED') {
      $set.status = GenerationJobStatus.CANCELLED;
      $set.completedAt = now;
      $set.leaseExpiresAt = null;
    }

    const updated = await this.jobsCol().findOneAndUpdate(
      {
        _id: jobObjectId,
        claimId: params.event.claimId,
        processedEventIds: { $ne: params.event.eventId },
      },
      {
        $set,
        $push: { processedEventIds: params.event.eventId } as never,
      },
      { returnDocument: 'after' },
    );

    if (!updated) {
      const recheck = await this.jobsCol().findOne({ _id: jobObjectId });
      if (recheck?.processedEventIds.includes(params.event.eventId)) {
        return { kind: 'duplicate', job: toDto(recheck) };
      }
      return { kind: 'conflict', message: 'Concurrent state change on generation job.' };
    }

    if (params.event.eventType === 'JOB_SUCCEEDED') {
      await this.releaseProjectSlot(updated.projectId, updated._id, ProjectStatus.READY);
    } else if (params.event.eventType === 'JOB_FAILED') {
      await this.releaseProjectSlot(updated.projectId, updated._id, ProjectStatus.NEEDS_ATTENTION);
    } else if (params.event.eventType === 'JOB_CANCELLED') {
      await this.releaseProjectSlot(updated.projectId, updated._id, ProjectStatus.DRAFT);
    }

    return { kind: 'applied', job: toDto(updated) };
  }

  private async releaseProjectSlot(
    projectId: ObjectId,
    jobId: ObjectId,
    fallbackStatus: ProjectStatus,
  ): Promise<void> {
    const project = await this.projectsCol().findOne({ _id: projectId });
    if (!project) return;
    const nextStatus =
      fallbackStatus === ProjectStatus.DRAFT && project.latestSuccessfulVideoVersionId
        ? ProjectStatus.READY
        : fallbackStatus;
    await this.projectsCol().updateOne(
      { _id: projectId, activeGenerationJobId: jobId },
      { $set: { activeGenerationJobId: null, status: nextStatus, updatedAt: new Date() } },
    );
  }
}
