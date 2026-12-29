import crypto from 'node:crypto';
import { ObjectId, type Db } from 'mongodb';
import type { Logger } from '@aivelo/logger';
import {
  InstagramConnectionStatus,
  PublishIntentStatus,
  type ReconcilePublishIntentInput,
} from '@aivelo/shared';
import { MetaReelsPublisher } from '../providers/meta-publisher.js';

const PUBLISH_INTENTS_COLLECTION = 'publishIntents';
const INSTAGRAM_CONNECTIONS_COLLECTION = 'instagramConnections';
const DEFAULT_PUBLISH_LEASE_MS = 5 * 60_000;

function resolveTokenKey(): Buffer {
  const raw =
    process.env.TOKEN_ENCRYPTION_KEY?.trim() ||
    process.env.META_TOKEN_ENCRYPTION_KEY?.trim() ||
    '';
  if (raw) {
    if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
    const b64 = Buffer.from(raw, 'base64');
    if (b64.length === 32) return b64;
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('TOKEN_ENCRYPTION_KEY must be configured in production.');
  }
  const devFallback = process.env.BETTER_AUTH_SECRET?.trim() || 'aivelo-local-dev-token-key';
  return crypto.createHash('sha256').update(`ig-token:${devFallback}`, 'utf8').digest();
}

export function decryptWorkerOAuthToken(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted token format.');
  }
  const key = resolveTokenKey();
  const iv = Buffer.from(parts[1]!, 'base64url');
  const tag = Buffer.from(parts[2]!, 'base64url');
  const data = Buffer.from(parts[3]!, 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export interface PublishPollerOptions {
  db: Db;
  logger: Logger;
  apiBaseUrl: string;
  workerSecret: string;
  pollIntervalMs?: number;
  leaseDurationMs?: number;
  publisher?: MetaReelsPublisher;
  resolveVideoUrl?: (params: { ownerId: string; videoAssetId: string }) => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

export class PublishIntentPoller {
  private running = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly pollIntervalMs: number;
  private readonly leaseDurationMs: number;
  private readonly publisher: MetaReelsPublisher;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: PublishPollerOptions) {
    this.pollIntervalMs = options.pollIntervalMs ?? 3_000;
    this.leaseDurationMs = options.leaseDurationMs ?? DEFAULT_PUBLISH_LEASE_MS;
    this.publisher = options.publisher ?? new MetaReelsPublisher();
    this.fetchImpl = options.fetchImpl ?? fetch;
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
          this.options.logger.error({ err }, 'Unhandled error during publish intent pollOnce.');
        })
        .finally(() => {
          if (this.running) this.scheduleNext();
        });
    }, this.pollIntervalMs);
  }

  private async reapStaleIntents(now: Date): Promise<void> {
    const col = this.options.db.collection(PUBLISH_INTENTS_COLLECTION);

    // Stale PUBLISHING intents may have already hit media_publish -> lock as OUTCOME_UNKNOWN (never blindly re-run).
    for (let i = 0; i < 10; i += 1) {
      const stale = await col.findOneAndUpdate(
        {
          status: PublishIntentStatus.PUBLISHING,
          leaseExpiresAt: { $lt: now },
        },
        {
          $set: {
            status: PublishIntentStatus.OUTCOME_UNKNOWN,
            leaseExpiresAt: null,
            updatedAt: now,
            error: {
              code: 'OUTCOME_UNKNOWN',
              message:
                'Publishing worker stopped responding mid-publish. Check your Instagram profile before retrying.',
              retryable: false,
            },
          },
        },
        { returnDocument: 'after' },
      );
      if (!stale) break;
    }

    // Stale CLAIMED intents never reached media_publish -> safe to return to QUEUED.
    for (let i = 0; i < 10; i += 1) {
      const reclaimed = await col.findOneAndUpdate(
        {
          status: PublishIntentStatus.CLAIMED,
          leaseExpiresAt: { $lt: now },
        },
        {
          $set: {
            status: PublishIntentStatus.QUEUED,
            claimId: null,
            leaseExpiresAt: null,
            updatedAt: now,
          },
        },
        { returnDocument: 'after' },
      );
      if (!reclaimed) break;
    }
  }

  async pollOnce(): Promise<boolean> {
    const now = new Date();
    await this.reapStaleIntents(now);

    const claimId = `pub_${crypto.randomBytes(10).toString('hex')}`;
    const leaseExpiresAt = new Date(now.getTime() + this.leaseDurationMs);
    const doc = await this.options.db.collection(PUBLISH_INTENTS_COLLECTION).findOneAndUpdate(
      { status: PublishIntentStatus.QUEUED },
      { $set: { status: PublishIntentStatus.CLAIMED, claimId, leaseExpiresAt, updatedAt: now } },
      { sort: { createdAt: 1 }, returnDocument: 'after' },
    );

    if (!doc) return false;

    const intentId = (doc._id as ObjectId).toHexString();
    const ownerId = (doc.ownerId as ObjectId).toHexString();

    try {
      const conn = await this.options.db
        .collection(INSTAGRAM_CONNECTIONS_COLLECTION)
        .findOne({ _id: doc.instagramConnectionId, ownerId: doc.ownerId });

      const tokenExpired =
        conn?.tokenExpiresAt instanceof Date && conn.tokenExpiresAt.getTime() <= Date.now();
      if (
        !conn ||
        conn.status !== InstagramConnectionStatus.CONNECTED ||
        conn.eligibleForPublishing !== true ||
        tokenExpired ||
        typeof conn.encryptedAccessToken !== 'string'
      ) {
        await this.reconcile(intentId, {
          claimId,
          status: 'FAILED',
          error: {
            code: 'REAUTHORIZATION_REQUIRED',
            message: 'Instagram authorization expired, disconnected, or ineligible. Please reconnect Instagram.',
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
        : await this.fetchMediaUrl(intentId);

      if (!videoUrl || !/^https:\/\//i.test(videoUrl)) {
        await this.reconcile(intentId, {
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

      // Move to PUBLISHING only right before calling Meta Graph API so stale lease recovery distinguishes safe retry vs OUTCOME_UNKNOWN.
      await this.reconcile(intentId, { claimId, status: 'PUBLISHING' });

      const outcome = await this.publisher.publishReel({
        igUserId: String(doc.igUserId),
        accessToken,
        videoUrl,
        caption: String(doc.caption ?? ''),
      });

      if (outcome.kind === 'published') {
        await this.reconcile(intentId, {
          claimId,
          status: 'PUBLISHED',
          igContainerId: outcome.igContainerId,
          igMediaId: outcome.igMediaId,
          permalink: outcome.permalink,
        });
      } else if (outcome.kind === 'outcome_unknown') {
        await this.reconcile(intentId, {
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
        await this.reconcile(intentId, {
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
      this.options.logger.error({ err, intentId }, 'Publish intent worker failed.');
      await this.reconcile(intentId, {
        claimId,
        status: 'FAILED',
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Publishing failed unexpectedly due to an internal error.',
          retryable: false,
        },
      }).catch(() => {});
    }

    return true;
  }

  private async fetchMediaUrl(intentId: string): Promise<string | null> {
    const url = `${this.options.apiBaseUrl.replace(/\/+$/, '')}/internal/v1/publish-intents/${encodeURIComponent(intentId)}/media-url`;
    const res = await this.fetchImpl(url, {
      method: 'GET',
      headers: { 'x-worker-secret': this.options.workerSecret },
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { data?: { url?: string | null } };
    return payload.data?.url ?? null;
  }

  private async reconcile(intentId: string, body: ReconcilePublishIntentInput): Promise<void> {
    const url = `${this.options.apiBaseUrl.replace(/\/+$/, '')}/internal/v1/publish-intents/${encodeURIComponent(intentId)}/reconcile`;
    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-worker-secret': this.options.workerSecret,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`Publish reconciliation failed with HTTP ${res.status}`);
    }
  }
}
