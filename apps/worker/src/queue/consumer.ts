import crypto from 'node:crypto';
import dns from 'node:dns';
import { MongoClient, ObjectId, type Db } from 'mongodb';
import type { Logger } from '@aivelo/logger';
import {
  GenerationJobStatus,
  GenerationStage,
  type RegisterVideoArtifactInput,
  type WorkerJobEventInput,
} from '@aivelo/shared';
import type { WorkerJob } from '../jobs/types.js';

const GENERATION_JOBS_COLLECTION = 'generationJobs';
const FALLBACK_DNS_SERVERS = ['8.8.8.8', '1.1.1.1'];

export interface JobConsumer {
  start(handler: (job: WorkerJob) => Promise<void>): Promise<void>;
  stop(): Promise<void>;
}

export class PlaceholderJobConsumer implements JobConsumer {
  constructor(private readonly logger: Logger) {}

  async start(_handler: (job: WorkerJob) => Promise<void>): Promise<void> {
    this.logger.info('Worker queue consumer started in placeholder mode (no queue attached).');
  }

  async stop(): Promise<void> {
    this.logger.info('Worker queue consumer stopped.');
  }
}

export interface ClaimedJobContext {
  jobId: string;
  projectId: string;
  ownerId: string;
  claimId: string;
  attempt: number;
  completedStages: GenerationStage[];
  payload: Record<string, unknown>;
}

export interface MongoJobConsumerOptions {
  db: Db;
  logger: Logger;
  workerId?: string;
  pollIntervalMs?: number;
  leaseDurationMs?: number;
  heartbeatIntervalMs?: number;
  apiBaseUrl?: string;
  workerSecret?: string;
  fetchImpl?: typeof fetch;
}

function resolveMongoDbName(uri: string): string {
  const envName = process.env.MONGODB_DB_NAME?.trim();
  if (envName) return envName;
  try {
    const withoutQuery = uri.split('?')[0] ?? '';
    const match = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^/]+)$/.exec(withoutQuery);
    const parsed = match?.[1]?.trim();
    if (parsed) return decodeURIComponent(parsed);
  } catch {
    // Fall back to default database name.
  }
  return 'aivelo';
}

export class WorkerEventConflictError extends Error {
  public readonly status = 409;
  constructor(message = 'Worker callback rejected with HTTP 409 (lease lost).') {
    super(message);
    this.name = 'WorkerEventConflictError';
  }
}

export async function connectWorkerDatabase(uri: string, logger: Logger): Promise<{
  client: MongoClient;
  db: Db;
}> {
  const dbName = resolveMongoDbName(uri);
  const tryConnect = async () => {
    const client = new MongoClient(uri);
    await client.connect();
    const db = client.db(dbName);
    await db.command({ ping: 1 });
    return { client, db };
  };

  try {
    return await tryConnect();
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const servers = dns.getServers();
    const isLoopback =
      servers.length === 0 || servers.every((s) => s === '127.0.0.1' || s === '::1');
    if (uri.startsWith('mongodb+srv://') && /querySrv\s+ECONNREFUSED/i.test(msg) && isLoopback) {
      logger.warn('SRV lookup failed against loopback DNS; retrying with fallback public DNS.');
      dns.setServers(FALLBACK_DNS_SERVERS);
      return await tryConnect();
    }
    throw err;
  }
}

export class MongoJobConsumer implements JobConsumer {
  private readonly workerId: string;
  private readonly pollIntervalMs: number;
  private readonly leaseDurationMs: number;
  private readonly heartbeatIntervalMs: number;
  private readonly apiBaseUrl: string;
  private readonly workerSecret: string;
  private readonly fetchImpl: typeof fetch;
  private running = false;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: MongoJobConsumerOptions) {
    this.workerId = options.workerId ?? `worker_${process.pid}_${crypto.randomBytes(4).toString('hex')}`;
    this.pollIntervalMs = options.pollIntervalMs ?? 2_000;
    this.leaseDurationMs = options.leaseDurationMs ?? 180_000;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 15_000;
    this.apiBaseUrl = (options.apiBaseUrl ?? 'http://localhost:5000/api/v1').replace(/\/+$/, '');
    this.workerSecret = options.workerSecret ?? '';
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async start(handler: (job: WorkerJob) => Promise<void>): Promise<void> {
    this.running = true;
    this.options.logger.info(
      { workerId: this.workerId, pollIntervalMs: this.pollIntervalMs },
      'Durable MongoJobConsumer started.',
    );
    this.scheduleNextPoll(handler);
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    this.options.logger.info({ workerId: this.workerId }, 'Durable MongoJobConsumer stopped.');
  }

  private scheduleNextPoll(handler: (job: WorkerJob) => Promise<void>): void {
    if (!this.running) return;
    this.pollTimer = setTimeout(() => {
      void this.pollOnce(handler)
        .catch((err) => {
          this.options.logger.error({ err }, 'Unhandled error during worker pollOnce cycle.');
        })
        .finally(() => {
          if (this.running) {
            this.scheduleNextPoll(handler);
          }
        });
    }, this.pollIntervalMs);
  }

  async pollOnce(handler: (job: WorkerJob) => Promise<void>): Promise<boolean> {
    const claimed = await this.claimNextJob();
    if (!claimed) {
      return false;
    }

    let leaseLost = false;
    const leaseAbortController = new AbortController();
    let heartbeat: ReturnType<typeof setInterval> | null = null;

    const markLeaseLost = () => {
      if (leaseLost) return;
      leaseLost = true;
      leaseAbortController.abort();
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
      this.options.logger.warn(
        { jobId: claimed.jobId, claimId: claimed.claimId },
        'Worker lost lease (HTTP 409); halting ongoing processing.',
      );
    };

    const guardedEmit = async (event: Omit<WorkerJobEventInput, 'claimId'>) => {
      try {
        await this.emitEvent(claimed.jobId, { ...event, claimId: claimed.claimId });
      } catch (err) {
        if (err instanceof WorkerEventConflictError) {
          markLeaseLost();
        }
        throw err;
      }
    };

    heartbeat = setInterval(() => {
      if (leaseLost) return;
      void guardedEmit({
        eventId: `hb_${crypto.randomBytes(8).toString('hex')}`,
        eventType: 'HEARTBEAT',
      }).catch((err) => {
        if (!(err instanceof WorkerEventConflictError)) {
          this.options.logger.warn({ err, jobId: claimed.jobId }, 'Worker heartbeat failed.');
        }
      });
    }, this.heartbeatIntervalMs);

    try {
      await handler({
        id: claimed.jobId,
        type: 'video_generation',
        operationId: claimed.jobId,
        projectId: claimed.projectId,
        ownerId: claimed.ownerId,
        attempt: claimed.attempt,
        payload: {
          ...claimed.payload,
          claimId: claimed.claimId,
          completedStages: claimed.completedStages,
          emitEvent: guardedEmit,
          registerVideoVersion: (artifact: Omit<RegisterVideoArtifactInput, 'claimId'>) =>
            this.registerVideoVersion(claimed.jobId, { ...artifact, claimId: claimed.claimId }),
          isCancelRequested: () => this.checkCancelRequested(claimed.jobId),
          isLeaseLost: () => leaseLost,
          signal: leaseAbortController.signal,
        },
      });
      return true;
    } finally {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
    }
  }

  private async reapExpiredJobs(now: Date): Promise<void> {
    const jobsCol = this.options.db.collection(GENERATION_JOBS_COLLECTION);
    const projectsCol = this.options.db.collection('projects');

    for (let i = 0; i < 20; i += 1) {
      const expired = await jobsCol.findOneAndUpdate(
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
      const projectDoc = await projectsCol.findOne(
        { _id: expired.projectId as ObjectId },
        { projection: { latestSuccessfulVideoVersionId: 1 } },
      );
      const fallbackStatus = projectDoc?.latestSuccessfulVideoVersionId
        ? 'READY'
        : 'NEEDS_ATTENTION';
      await projectsCol.updateOne(
        { _id: expired.projectId as ObjectId, activeGenerationJobId: expired._id as ObjectId },
        {
          $set: {
            activeGenerationJobId: null,
            status: fallbackStatus,
            updatedAt: now,
          },
        },
      );
    }
  }

  async claimNextJob(): Promise<ClaimedJobContext | null> {
    const now = new Date();
    await this.reapExpiredJobs(now);

    const leaseExpiresAt = new Date(now.getTime() + this.leaseDurationMs);
    const claimId = `claim_${crypto.randomBytes(12).toString('hex')}`;
    const col = this.options.db.collection(GENERATION_JOBS_COLLECTION);

    // 1. Fresh QUEUED job (sets startedAt)
    let doc = await col.findOneAndUpdate(
      { status: GenerationJobStatus.QUEUED },
      {
        $set: {
          status: GenerationJobStatus.RUNNING,
          leaseOwner: this.workerId,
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

    // 2. Expired CANCEL_REQUESTED job (preserves CANCEL_REQUESTED and startedAt)
    if (!doc) {
      doc = await col.findOneAndUpdate(
        {
          status: GenerationJobStatus.CANCEL_REQUESTED,
          leaseExpiresAt: { $lt: now },
          $expr: { $lt: ['$attempt', '$maxAttempts'] },
        },
        {
          $set: {
            status: GenerationJobStatus.CANCEL_REQUESTED,
            leaseOwner: this.workerId,
            claimId,
            leaseExpiresAt,
            heartbeatAt: now,
            updatedAt: now,
          },
          $inc: { attempt: 1 },
        },
        { sort: { createdAt: 1 }, returnDocument: 'after' },
      );
    }

    // 3. Expired RUNNING job (preserves original startedAt)
    if (!doc) {
      doc = await col.findOneAndUpdate(
        {
          status: GenerationJobStatus.RUNNING,
          leaseExpiresAt: { $lt: now },
          $expr: { $lt: ['$attempt', '$maxAttempts'] },
        },
        {
          $set: {
            status: GenerationJobStatus.RUNNING,
            leaseOwner: this.workerId,
            claimId,
            leaseExpiresAt,
            heartbeatAt: now,
            updatedAt: now,
          },
          $inc: { attempt: 1 },
        },
        { sort: { createdAt: 1 }, returnDocument: 'after' },
      );
    }

    if (!doc) {
      return null;
    }

    return {
      jobId: (doc._id as ObjectId).toHexString(),
      projectId: (doc.projectId as ObjectId).toHexString(),
      ownerId: (doc.ownerId as ObjectId).toHexString(),
      claimId,
      attempt: Number(doc.attempt ?? 1),
      completedStages: (doc.completedStages as GenerationStage[] | undefined) ?? [],
      payload: {
        storyboardVersionId: (doc.storyboardVersionId as ObjectId).toHexString(),
        storyboardVersion: doc.storyboardVersion,
        voicePresetId: doc.voicePresetId,
        language: doc.language,
      },
    };
  }

  async checkCancelRequested(jobId: string): Promise<boolean> {
    if (!ObjectId.isValid(jobId)) return false;
    const doc = await this.options.db
      .collection(GENERATION_JOBS_COLLECTION)
      .findOne({ _id: new ObjectId(jobId) }, { projection: { cancelRequested: 1, status: 1 } });
    return Boolean(
      doc &&
        (doc.cancelRequested === true || doc.status === GenerationJobStatus.CANCEL_REQUESTED),
    );
  }

  async emitEvent(jobId: string, event: WorkerJobEventInput): Promise<void> {
    const url = `${this.apiBaseUrl}/internal/v1/jobs/${encodeURIComponent(jobId)}/events`;
    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-secret': this.workerSecret,
      },
      body: JSON.stringify(event),
    });

    if (!res.ok) {
      if (res.status === 409) {
        throw new WorkerEventConflictError();
      }
      throw new Error(`Worker callback failed with HTTP ${res.status}`);
    }
  }

  async registerVideoVersion(jobId: string, payload: RegisterVideoArtifactInput): Promise<void> {
    const url = `${this.apiBaseUrl}/internal/v1/jobs/${encodeURIComponent(jobId)}/video-version`;
    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-secret': this.workerSecret,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      if (res.status === 409) {
        throw new WorkerEventConflictError('Video version registration rejected with HTTP 409.');
      }
      throw new Error(`Video version registration failed with HTTP ${res.status}`);
    }
  }
}
