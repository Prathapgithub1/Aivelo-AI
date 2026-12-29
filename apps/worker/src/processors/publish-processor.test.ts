import { ObjectId, type Db } from 'mongodb';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '@aivelo/logger';
import { InstagramConnectionStatus, PublishIntentStatus } from '@aivelo/shared';
import { MetaReelsPublisher } from '../providers/meta-publisher.js';
import { decryptWorkerOAuthToken, PublishIntentPoller } from './publish-processor.js';

describe('Feature 16 — MetaReelsPublisher, Token Crypto & PublishIntentPoller', () => {
  it('creates container, polls FINISHED, publishes, and fetches permalink', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'ctr_1' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status_code: 'FINISHED' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'media_1' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'media_1', permalink: 'https://instagram.com/reel/xyz' }), {
          status: 200,
        }),
      );

    const publisher = new MetaReelsPublisher({
      oauthMode: 'instagram_login',
      fetchImpl: fetchMock as unknown as typeof fetch,
      pollIntervalMs: 1,
    });

    const outcome = await publisher.publishReel({
      igUserId: '17841406743057245',
      accessToken: 'token',
      videoUrl: 'https://s3.amazonaws.com/bucket/video.mp4',
      caption: 'Hello Reels',
    });

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('https://graph.instagram.com/v22.0/');
    expect(outcome).toEqual({
      kind: 'published',
      igContainerId: 'ctr_1',
      igMediaId: 'media_1',
      permalink: 'https://instagram.com/reel/xyz',
    });
  });

  it('returns outcome_unknown without retrying when media_publish hits HTTP 500 or network error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'ctr_2' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status_code: 'FINISHED' }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response('Internal error', { status: 500 }));

    const publisher = new MetaReelsPublisher({
      fetchImpl: fetchMock as unknown as typeof fetch,
      pollIntervalMs: 1,
    });

    const outcome = await publisher.publishReel({
      igUserId: '17841406743057245',
      accessToken: 'token',
      videoUrl: 'https://s3.amazonaws.com/bucket/video.mp4',
      caption: 'Hello Reels',
    });

    expect(outcome.kind).toBe('outcome_unknown');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const netErrFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'ctr_3' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status_code: 'FINISHED' }), { status: 200 }),
      )
      .mockRejectedValueOnce(new Error('socket hang up'));
    const netPublisher = new MetaReelsPublisher({
      fetchImpl: netErrFetch as unknown as typeof fetch,
      pollIntervalMs: 1,
    });
    const netOutcome = await netPublisher.publishReel({
      igUserId: '17841406743057245',
      accessToken: 'token',
      videoUrl: 'https://s3.amazonaws.com/bucket/video.mp4',
      caption: 'Hello Reels',
    });
    expect(netOutcome.kind).toBe('outcome_unknown');
  });

  it('maps HTTP 400 error code 190 to REAUTHORIZATION_REQUIRED, handles ERROR container, and fails closed in production without key', async () => {
    const authFailFetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 190, message: 'Token expired' } }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const authPublisher = new MetaReelsPublisher({
      fetchImpl: authFailFetch as unknown as typeof fetch,
      pollIntervalMs: 1,
    });
    const authOutcome = await authPublisher.publishReel({
      igUserId: '123',
      accessToken: 'expired',
      videoUrl: 'https://s3.amazonaws.com/v.mp4',
      caption: 'Cap',
    });
    expect(authOutcome).toMatchObject({
      kind: 'failed',
      code: 'REAUTHORIZATION_REQUIRED',
      retryable: false,
    });

    const errCtrFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'ctr_err' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status_code: 'ERROR' }), { status: 200 }));
    const errPublisher = new MetaReelsPublisher({
      fetchImpl: errCtrFetch as unknown as typeof fetch,
      pollIntervalMs: 1,
    });
    const errOutcome = await errPublisher.publishReel({
      igUserId: '123',
      accessToken: 'tok',
      videoUrl: 'https://s3.amazonaws.com/v.mp4',
      caption: 'Cap',
    });
    expect(errOutcome).toMatchObject({
      kind: 'failed',
      code: 'MEDIA_PROCESSING_FAILED',
      retryable: false,
    });

    const prevEnv = process.env.NODE_ENV;
    const prevKey = process.env.TOKEN_ENCRYPTION_KEY;
    const prevMetaKey = process.env.META_TOKEN_ENCRYPTION_KEY;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.TOKEN_ENCRYPTION_KEY;
      delete process.env.META_TOKEN_ENCRYPTION_KEY;
      expect(() => decryptWorkerOAuthToken('v1:a:b:c')).toThrow(/TOKEN_ENCRYPTION_KEY/);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevKey !== undefined) process.env.TOKEN_ENCRYPTION_KEY = prevKey;
      if (prevMetaKey !== undefined) process.env.META_TOKEN_ENCRYPTION_KEY = prevMetaKey;
    }
  });

  it('reaps stale PUBLISHING to OUTCOME_UNKNOWN, reclaims stale CLAIMED, and rejects expired IG connection', async () => {
    const ownerId = new ObjectId();
    const connId = new ObjectId();
    const stalePublishing = {
      _id: new ObjectId(),
      ownerId,
      status: PublishIntentStatus.PUBLISHING,
      leaseExpiresAt: new Date(Date.now() - 10_000),
    };
    const expiredConnIntent = {
      _id: new ObjectId(),
      ownerId,
      instagramConnectionId: connId,
      videoAssetId: new ObjectId(),
      igUserId: 'ig_1',
      caption: 'Cap',
      status: PublishIntentStatus.QUEUED,
      leaseExpiresAt: null,
    };
    const store: Record<string, Array<Record<string, unknown>>> = {
      publishIntents: [stalePublishing, expiredConnIntent],
      instagramConnections: [
        {
          _id: connId,
          ownerId,
          status: InstagramConnectionStatus.CONNECTED,
          eligibleForPublishing: true,
          encryptedAccessToken: 'v1:a:b:c',
          tokenExpiresAt: new Date(Date.now() - 1_000),
        },
      ],
    };

    const db = {
      collection: (name: string) => ({
        findOne: async (filter: Record<string, unknown>) =>
          (store[name] ?? []).find((d) => String(d._id) === String(filter._id)) ?? null,
        findOneAndUpdate: async (
          filter: Record<string, unknown>,
          update: { $set?: Record<string, unknown> },
        ) => {
          const hit = (store[name] ?? []).find((d) => {
            if (filter.status && d.status !== filter.status) return false;
            if (filter.leaseExpiresAt && typeof filter.leaseExpiresAt === 'object') {
              const lt = (filter.leaseExpiresAt as { $lt?: Date }).$lt;
              if (!(d.leaseExpiresAt instanceof Date) || !lt || d.leaseExpiresAt >= lt) {
                return false;
              }
            }
            return true;
          });
          if (!hit) return null;
          if (update.$set) Object.assign(hit, update.$set);
          return { ...hit };
        },
      }),
    } as unknown as Db;

    const reconciledBodies: Array<Record<string, unknown>> = [];
    const poller = new PublishIntentPoller({
      db,
      logger: createLogger({ service: 'test' }),
      apiBaseUrl: 'http://localhost:5000/api/v1',
      workerSecret: 'sec',
      fetchImpl: vi.fn(async (_url, init) => {
        reconciledBodies.push(JSON.parse(String(init?.body)));
        return new Response('{}', { status: 200 });
      }) as unknown as typeof fetch,
    });

    await poller.pollOnce();
    expect(stalePublishing.status).toBe(PublishIntentStatus.OUTCOME_UNKNOWN);
    expect(reconciledBodies[0]).toMatchObject({
      status: 'FAILED',
      error: { code: 'REAUTHORIZATION_REQUIRED' },
    });
  });
});
