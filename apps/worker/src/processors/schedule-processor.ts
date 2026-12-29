import crypto from 'node:crypto';
import { ObjectId, type Db } from 'mongodb';
import type { Logger } from '@aivelo/logger';
import {
  InstagramConnectionStatus,
  ProjectStatus,
  PublishIntentStatus,
  ScheduleStatus,
  type ReconcileScheduleInput,
} from '@aivelo/shared';
import { MetaReelsPublisher } from '../providers/meta-publisher.js';
import { decryptWorkerOAuthToken } from './publish-processor.js';

const SCHEDULES_COLLECTION = 'schedules';
const PUBLISH_INTENTS_COLLECTION = 'publishIntents';
const PROJECTS_COLLECTION = 'projects';
const INSTAGRAM_CONNECTIONS_COLLECTION = 'instagramConnections';
const DEFAULT_SCHEDULE_LEASE_MS = 5 * 60_000;
export const DEFAULT_MISSED_WINDOW_MS = 15 * 60_000;

export interface SchedulePollerOptions {
  db: Db;
  logger: Logger;
  apiBaseUrl: string;
  workerSecret: string;
  pollIntervalMs?: number;
  leaseDurationMs?: number;
  missedWindowMs?: number;
  publisher?: MetaReelsPublisher;
  resolveVideoUrl?: (params: { ownerId: string; videoAssetId: string }) => Promise<string | null>;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export class SchedulePoller {
  private running = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly pollIntervalMs: number;
  private readonly leaseDurationMs: number;
  private readonly missedWindowMs: number;
  private readonly publisher: MetaReelsPublisher;
  private readonly fetchImpl: typeof fetch;
  private readonly getNow: () => Date;

  constructor(private readonly options: SchedulePollerOptions) {
    this.pollIntervalMs = options.pollIntervalMs ?? 3_000;
    this.leaseDurationMs = options.leaseDurationMs ?? DEFAULT_SCHEDULE_LEASE_MS;
    this.missedWindowMs = options.missedWindowMs ?? DEFAULT_MISSED_WINDOW_MS;
    this.publisher = options.publisher ?? new MetaReelsPublisher();
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.getNow = options.now ?? (() => new Date());
  }

  start(): void {
    this.running = true;
    this.scheduleNext();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNext(): void {
    if (!this.running) return;
    this.timer = setTimeout(() => {
      void this.pollOnce()
        .catch((err) => {
          this.options.logger.error({ err }, 'Unhandled error during schedule pollOnce.');
        })
        .finally(() => {
          if (this.running) this.scheduleNext();
        });
    }, this.pollIntervalMs);
  }

  private async syncProjectDashboardStatus(
    ownerId: ObjectId,
    projectId: ObjectId,
    now: Date,
  ): Promise<void> {
    const projectsCol = this.options.db.collection(PROJECTS_COLLECTION);
    const project = await projectsCol.findOne({ _id: projectId, ownerId, deletedAt: null });
    if (!project) return;

    const intentsCol = this.options.db.collection(PUBLISH_INTENTS_COLLECTION);
    const schedulesCol = this.options.db.collection(SCHEDULES_COLLECTION);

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
  }

  private async reapStaleAndMissed(now: Date): Promise<void> {
    const col = this.options.db.collection(SCHEDULES_COLLECTION);
    const windowStart = new Date(now.getTime() - this.missedWindowMs);

    // 1. Stale PUBLISHING schedules -> OUTCOME_UNKNOWN (never blindly re-run media_publish)
    for (let i = 0; i < 10; i += 1) {
      const stale = await col.findOneAndUpdate(
        {
          status: ScheduleStatus.PUBLISHING,
          leaseExpiresAt: { $lt: now },
        },
        {
          $set: {
            status: ScheduleStatus.OUTCOME_UNKNOWN,
            leaseExpiresAt: null,
            updatedAt: now,
            error: {
              code: 'OUTCOME_UNKNOWN',
              message:
                'Scheduled publisher stopped responding mid-publish. Check your Instagram profile before retrying.',
              retryable: false,
            },
          },
        },
        { returnDocument: 'after' },
      );
      if (!stale) break;
      await this.syncProjectDashboardStatus(
        stale.ownerId as ObjectId,
        stale.projectId as ObjectId,
        now,
      );
    }

    // 2. Stale CLAIMED schedules -> return to SCHEDULED if still inside missed-window
    for (let i = 0; i < 10; i += 1) {
      const reclaimed = await col.findOneAndUpdate(
        {
          status: ScheduleStatus.CLAIMED,
          leaseExpiresAt: { $lt: now },
        },
        {
          $set: {
            status: ScheduleStatus.SCHEDULED,
            claimId: null,
            leaseExpiresAt: null,
            updatedAt: now,
          },
        },
        { returnDocument: 'after' },
      );
      if (!reclaimed) break;
    }

    // 3. Missed-window recovery policy (default 15 minutes): fail schedules overdue past windowStart
    for (let i = 0; i < 10; i += 1) {
      const missed = await col.findOneAndUpdate(
        {
          status: ScheduleStatus.SCHEDULED,
          scheduledAt: { $lt: windowStart },
        },
        {
          $set: {
            status: ScheduleStatus.FAILED,
            claimId: null,
            leaseExpiresAt: null,
            updatedAt: now,
            error: {
              code: 'MISSED_SCHEDULE_WINDOW',
              message:
                'Scheduled publish window (15 min) was missed while the worker was unavailable. Reschedule or publish manually.',
              retryable: false,
            },
          },
        },
        { returnDocument: 'after' },
      );
      if (!missed) break;
      await this.syncProjectDashboardStatus(
        missed.ownerId as ObjectId,
        missed.projectId as ObjectId,
        now,
      );
    }
  }

  async pollOnce(): Promise<boolean> {
    const now = this.getNow();
    await this.reapStaleAndMissed(now);

    const windowStart = new Date(now.getTime() - this.missedWindowMs);
    const claimId = `sched_${crypto.randomBytes(10).toString('hex')}`;
    const leaseExpiresAt = new Date(now.getTime() + this.leaseDurationMs);

    // Atomic due-schedule claim: only claims SCHEDULED docs within [now - 15m, now]
    const doc = await this.options.db.collection(SCHEDULES_COLLECTION).findOneAndUpdate(
      {
        status: ScheduleStatus.SCHEDULED,
        scheduledAt: { $lte: now, $gte: windowStart },
      },
      {
        $set: {
          status: ScheduleStatus.CLAIMED,
          claimId,
          leaseExpiresAt,
          updatedAt: now,
        },
      },
      { sort: { scheduledAt: 1 }, returnDocument: 'after' },
    );

    if (!doc) return false;

    const scheduleId = (doc._id as ObjectId).toHexString();
    const ownerId = (doc.ownerId as ObjectId).toHexString();

    try {
      const conn = await this.options.db
        .collection(INSTAGRAM_CONNECTIONS_COLLECTION)
        .findOne({ _id: doc.instagramConnectionId, ownerId: doc.ownerId });

      const tokenExpired =
        conn?.tokenExpiresAt instanceof Date && conn.tokenExpiresAt.getTime() <= now.getTime();

      if (
        !conn ||
        conn.status !== InstagramConnectionStatus.CONNECTED ||
        conn.eligibleForPublishing !== true ||
        tokenExpired ||
        typeof conn.encryptedAccessToken !== 'string'
      ) {
        const pausedMessage =
          'Instagram authorization expired or disconnected. Reconnect Instagram and reschedule to resume.';
        await this.reconcile(scheduleId, {
          claimId,
          status: 'PAUSED',
          pausedReason: pausedMessage,
          error: {
            code: 'REAUTHORIZATION_REQUIRED',
            message: pausedMessage,
            retryable: false,
          },
        });
        return true;
      }

      const accessToken = decryptWorkerOAuthToken(conn.encryptedAccessToken);
      const videoUrl = this.options.resolveVideoUrl
        ? await this.options.resolveVideoUrl({
            ownerId,
            videoAssetId: (doc.videoAssetId as ObjectId).toHexString(),
          })
        : await this.fetchMediaUrl(scheduleId);

      if (!videoUrl || !/^https:\/\//i.test(videoUrl)) {
        await this.reconcile(scheduleId, {
          claimId,
          status: 'FAILED',
          error: {
            code: 'PUBLIC_MEDIA_URL_REQUIRED',
            message:
              'Instagram publishing requires a public HTTPS video URL (AWS S3 pre-signed URL).',
            retryable: false,
          },
        });
        return true;
      }

      await this.reconcile(scheduleId, { claimId, status: 'PUBLISHING' });

      const outcome = await this.publisher.publishReel({
        igUserId: String(doc.igUserId),
        accessToken,
        videoUrl,
        caption: String(doc.caption ?? ''),
      });

      if (outcome.kind === 'published') {
        await this.reconcile(scheduleId, {
          claimId,
          status: 'PUBLISHED',
          igContainerId: outcome.igContainerId,
          igMediaId: outcome.igMediaId,
          permalink: outcome.permalink,
        });
      } else if (outcome.kind === 'outcome_unknown') {
        await this.reconcile(scheduleId, {
          claimId,
          status: 'OUTCOME_UNKNOWN',
          igContainerId: outcome.igContainerId,
          error: {
            code: outcome.code,
            message: outcome.message,
            retryable: false,
          },
        });
      } else {
        await this.reconcile(scheduleId, {
          claimId,
          status: 'FAILED',
          igContainerId: outcome.igContainerId,
          error: {
            code: outcome.code,
            message: outcome.message,
            retryable: outcome.retryable,
          },
        });
      }
    } catch (err) {
      this.options.logger.error({ err, scheduleId }, 'Schedule worker failed.');
      await this.reconcile(scheduleId, {
        claimId,
        status: 'FAILED',
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Scheduled publishing failed unexpectedly due to an internal error.',
          retryable: false,
        },
      }).catch(() => {});
    }

    return true;
  }

  private async fetchMediaUrl(scheduleId: string): Promise<string | null> {
    const url = `${this.options.apiBaseUrl.replace(/\/+$/, '')}/internal/v1/schedules/${encodeURIComponent(scheduleId)}/media-url`;
    const res = await this.fetchImpl(url, {
      method: 'GET',
      headers: { 'x-worker-secret': this.options.workerSecret },
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { data?: { url?: string | null } };
    return payload.data?.url ?? null;
  }

  private async reconcile(scheduleId: string, body: ReconcileScheduleInput): Promise<void> {
    const url = `${this.options.apiBaseUrl.replace(/\/+$/, '')}/internal/v1/schedules/${encodeURIComponent(scheduleId)}/reconcile`;
    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-secret': this.options.workerSecret,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`Schedule reconciliation failed with HTTP ${res.status}`);
    }
  }
}
