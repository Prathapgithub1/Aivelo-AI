import crypto from 'node:crypto';
import { ObjectId, type Db } from 'mongodb';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '@aivelo/logger';
import { InstagramConnectionStatus, ScheduleStatus } from '@aivelo/shared';
import { MetaReelsPublisher } from '../providers/meta-publisher.js';
import { SchedulePoller } from './schedule-processor.js';

function encryptTestToken(plaintext: string): string {
  const key = crypto
    .createHash('sha256')
    .update('ig-token:aivelo-local-dev-token-key', 'utf8')
    .digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

type Doc = Record<string, unknown>;

function valueIsMissing(val: unknown): boolean {
  return val === undefined;
}

function createFakeWorkerDb(initial: Record<string, Doc[]>) {
  const store = new Map<string, Doc[]>(Object.entries(initial));
  const matches = (doc: Doc, filter: Doc) =>
    Object.entries(filter).every(([k, cond]) => {
      const val = doc[k];
      if (val instanceof ObjectId || cond instanceof ObjectId) {
        return String(val) === String(cond);
      }
      if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
        if ('$in' in cond && Array.isArray((cond as { $in: unknown[] }).$in)) {
          return (cond as { $in: unknown[] }).$in.includes(val);
        }
        const range = cond as { $lte?: Date; $gte?: Date; $lt?: Date };
        if (!(val instanceof Date)) return false;
        if (range.$lte && val.getTime() > range.$lte.getTime()) return false;
        if (range.$gte && val.getTime() < range.$gte.getTime()) return false;
        if (range.$lt && val.getTime() >= range.$lt.getTime()) return false;
        return true;
      }
      if (cond === null && (val === null || valueIsMissing(val))) return true;
      return val === cond;
    });

  const db = {
    collection: (name: string) => ({
      findOne: async (filter: Doc) => (store.get(name) ?? []).find((d) => matches(d, filter)) ?? null,
      updateOne: async (filter: Doc, update: { $set?: Doc }) => {
        const doc = (store.get(name) ?? []).find((d) => matches(d, filter));
        if (doc && update.$set) Object.assign(doc, update.$set);
        return { matchedCount: doc ? 1 : 0, modifiedCount: doc ? 1 : 0 };
      },
      findOneAndUpdate: async (filter: Doc, update: { $set?: Doc }) => {
        const doc = (store.get(name) ?? []).find((d) => matches(d, filter));
        if (!doc) return null;
        if (update.$set) Object.assign(doc, update.$set);
        return { ...doc };
      },
    }),
  } as unknown as Db;

  return { db, store };
}

describe('SchedulePoller', () => {
  const logger = createLogger({ service: 'test' });

  it('claims due schedule within 15-min window and publishes Reel', async () => {
    const now = new Date('2026-12-29T10:00:00.000Z');
    const ownerId = new ObjectId();
    const projectId = new ObjectId();
    const connId = new ObjectId();
    const scheduleId = new ObjectId();

    const { db } = createFakeWorkerDb({
      projects: [{ _id: projectId, ownerId, status: 'SCHEDULED', deletedAt: null }],
      instagramConnections: [
        {
          _id: connId,
          ownerId,
          status: InstagramConnectionStatus.CONNECTED,
          eligibleForPublishing: true,
          encryptedAccessToken: encryptTestToken('ig_token_123'),
          tokenExpiresAt: new Date(now.getTime() + 86_400_000),
        },
      ],
      schedules: [
        {
          _id: scheduleId,
          ownerId,
          projectId,
          videoAssetId: new ObjectId(),
          instagramConnectionId: connId,
          igUserId: '17841400001',
          caption: 'Scheduled Reel',
          scheduledAt: new Date(now.getTime() - 60_000), // 1 min due
          status: ScheduleStatus.SCHEDULED,
          claimId: null,
        },
      ],
    });

    const reconciledStatuses: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.body) {
        const parsed = JSON.parse(String(init.body)) as { status: string };
        reconciledStatuses.push(parsed.status);
      }
      return new Response(JSON.stringify({ data: {} }), { status: 200 });
    });

    const publisher = {
      publishReel: vi.fn().mockResolvedValue({
        kind: 'published',
        igContainerId: 'cont_1',
        igMediaId: 'media_1',
        permalink: 'https://www.instagram.com/reel/abc/',
      }),
    } as unknown as MetaReelsPublisher;

    const poller = new SchedulePoller({
      db,
      logger,
      apiBaseUrl: 'http://localhost:5000/api/v1',
      workerSecret: 'secret',
      publisher,
      resolveVideoUrl: async () => 'https://cdn.example.com/video.mp4',
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => now,
    });

    const processed = await poller.pollOnce();
    expect(processed).toBe(true);
    expect(reconciledStatuses).toEqual(['PUBLISHING', 'PUBLISHED']);
  });

  it('marks schedules overdue beyond 15-min missed window as FAILED without publishing', async () => {
    const now = new Date('2026-12-29T10:20:00.000Z');
    const ownerId = new ObjectId();
    const projectId = new ObjectId();
    const scheduleId = new ObjectId();

    const { db, store } = createFakeWorkerDb({
      projects: [{ _id: projectId, ownerId, status: 'SCHEDULED', deletedAt: null }],
      schedules: [
        {
          _id: scheduleId,
          ownerId,
          projectId,
          videoAssetId: new ObjectId(),
          instagramConnectionId: new ObjectId(),
          igUserId: '17841400001',
          caption: 'Missed Reel',
          scheduledAt: new Date(now.getTime() - 16 * 60_000), // 16 min overdue
          status: ScheduleStatus.SCHEDULED,
          claimId: null,
        },
      ],
    });

    const poller = new SchedulePoller({
      db,
      logger,
      apiBaseUrl: 'http://localhost:5000/api/v1',
      workerSecret: 'secret',
      now: () => now,
    });

    const processed = await poller.pollOnce();
    expect(processed).toBe(false);
    expect(store.get('schedules')?.[0]?.status).toBe(ScheduleStatus.FAILED);
    expect(
      (store.get('schedules')?.[0]?.error as { code?: string } | undefined)?.code,
    ).toBe('MISSED_SCHEDULE_WINDOW');
    expect(store.get('projects')?.[0]?.status).toBe('NEEDS_ATTENTION');
  });

  it('pauses due schedule when Instagram token is expired', async () => {
    const now = new Date('2026-12-29T10:00:00.000Z');
    const ownerId = new ObjectId();
    const projectId = new ObjectId();
    const connId = new ObjectId();
    const scheduleId = new ObjectId();

    const { db } = createFakeWorkerDb({
      projects: [{ _id: projectId, ownerId, status: 'SCHEDULED', deletedAt: null }],
      instagramConnections: [
        {
          _id: connId,
          ownerId,
          status: InstagramConnectionStatus.CONNECTED,
          eligibleForPublishing: true,
          encryptedAccessToken: encryptTestToken('ig_token_old'),
          tokenExpiresAt: new Date(now.getTime() - 1_000), // expired
        },
      ],
      schedules: [
        {
          _id: scheduleId,
          ownerId,
          projectId,
          videoAssetId: new ObjectId(),
          instagramConnectionId: connId,
          igUserId: '17841400001',
          caption: 'Expired token Reel',
          scheduledAt: new Date(now.getTime() - 10_000),
          status: ScheduleStatus.SCHEDULED,
          claimId: null,
        },
      ],
    });

    const reconciledStatuses: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.body) {
        const parsed = JSON.parse(String(init.body)) as { status: string };
        reconciledStatuses.push(parsed.status);
      }
      return new Response(JSON.stringify({ data: {} }), { status: 200 });
    });

    const poller = new SchedulePoller({
      db,
      logger,
      apiBaseUrl: 'http://localhost:5000/api/v1',
      workerSecret: 'secret',
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => now,
    });

    const processed = await poller.pollOnce();
    expect(processed).toBe(true);
    expect(reconciledStatuses).toEqual(['PAUSED']);
  });

  it('preserves PUBLISHED project status when an older schedule misses its window', async () => {
    const now = new Date('2026-12-29T10:20:00.000Z');
    const ownerId = new ObjectId();
    const projectId = new ObjectId();

    const { db, store } = createFakeWorkerDb({
      projects: [{ _id: projectId, ownerId, status: 'PUBLISHED', deletedAt: null }],
      schedules: [
        {
          _id: new ObjectId(),
          ownerId,
          projectId,
          videoAssetId: new ObjectId(),
          instagramConnectionId: new ObjectId(),
          igUserId: '17841400001',
          caption: 'Published Reel',
          scheduledAt: new Date(now.getTime() - 3600_000),
          status: ScheduleStatus.PUBLISHED,
          claimId: null,
        },
        {
          _id: new ObjectId(),
          ownerId,
          projectId,
          videoAssetId: new ObjectId(),
          instagramConnectionId: new ObjectId(),
          igUserId: '17841400001',
          caption: 'Missed second Reel',
          scheduledAt: new Date(now.getTime() - 20 * 60_000),
          status: ScheduleStatus.SCHEDULED,
          claimId: null,
        },
      ],
    });

    const poller = new SchedulePoller({
      db,
      logger,
      apiBaseUrl: 'http://localhost:5000/api/v1',
      workerSecret: 'secret',
      now: () => now,
    });

    await poller.pollOnce();
    expect(store.get('schedules')?.[1]?.status).toBe(ScheduleStatus.FAILED);
    expect(store.get('projects')?.[0]?.status).toBe('PUBLISHED');
  });

  it('fails with PUBLIC_MEDIA_URL_REQUIRED when video URL is not HTTPS', async () => {
    const now = new Date('2026-12-29T10:00:00.000Z');
    const ownerId = new ObjectId();
    const projectId = new ObjectId();
    const connId = new ObjectId();

    const { db } = createFakeWorkerDb({
      projects: [{ _id: projectId, ownerId, status: 'SCHEDULED', deletedAt: null }],
      instagramConnections: [
        {
          _id: connId,
          ownerId,
          status: InstagramConnectionStatus.CONNECTED,
          eligibleForPublishing: true,
          encryptedAccessToken: encryptTestToken('ig_token_123'),
          tokenExpiresAt: new Date(now.getTime() + 86_400_000),
        },
      ],
      schedules: [
        {
          _id: new ObjectId(),
          ownerId,
          projectId,
          videoAssetId: new ObjectId(),
          instagramConnectionId: connId,
          igUserId: '17841400001',
          caption: 'Non-HTTPS URL test',
          scheduledAt: new Date(now.getTime() - 30_000),
          status: ScheduleStatus.SCHEDULED,
          claimId: null,
        },
      ],
    });

    const bodies: Array<{ status: string; error?: { code?: string } }> = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ data: {} }), { status: 200 });
    });

    const poller = new SchedulePoller({
      db,
      logger,
      apiBaseUrl: 'http://localhost:5000/api/v1',
      workerSecret: 'secret',
      resolveVideoUrl: async () => 'http://localhost:5000/local.mp4',
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => now,
    });

    await poller.pollOnce();
    expect(bodies).toEqual([
      expect.objectContaining({
        status: 'FAILED',
        error: expect.objectContaining({ code: 'PUBLIC_MEDIA_URL_REQUIRED' }),
      }),
    ]);
  });

  it('publishes resumed schedule after Instagram reconnect updates connection ID', async () => {
    const now = new Date('2026-12-29T10:00:00.000Z');
    const ownerId = new ObjectId();
    const projectId = new ObjectId();
    const newConnId = new ObjectId();

    const { db } = createFakeWorkerDb({
      projects: [{ _id: projectId, ownerId, status: 'SCHEDULED', deletedAt: null }],
      instagramConnections: [
        {
          _id: newConnId,
          ownerId,
          status: InstagramConnectionStatus.CONNECTED,
          eligibleForPublishing: true,
          encryptedAccessToken: encryptTestToken('ig_token_new'),
          tokenExpiresAt: new Date(now.getTime() + 86_400_000),
        },
      ],
      schedules: [
        {
          _id: new ObjectId(),
          ownerId,
          projectId,
          videoAssetId: new ObjectId(),
          instagramConnectionId: newConnId,
          igUserId: '17841400002',
          caption: 'Resumed post',
          scheduledAt: new Date(now.getTime() - 10_000),
          status: ScheduleStatus.SCHEDULED,
          claimId: null,
        },
      ],
    });

    const statuses: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.body) statuses.push((JSON.parse(String(init.body)) as { status: string }).status);
      return new Response(JSON.stringify({ data: {} }), { status: 200 });
    });

    const publisher = {
      publishReel: vi.fn().mockResolvedValue({
        kind: 'published',
        igContainerId: 'cont_2',
        igMediaId: 'media_2',
        permalink: 'https://www.instagram.com/reel/resumed/',
      }),
    } as unknown as MetaReelsPublisher;

    const poller = new SchedulePoller({
      db,
      logger,
      apiBaseUrl: 'http://localhost:5000/api/v1',
      workerSecret: 'secret',
      publisher,
      resolveVideoUrl: async () => 'https://cdn.example.com/resumed.mp4',
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => now,
    });

    await poller.pollOnce();
    expect(statuses).toEqual(['PUBLISHING', 'PUBLISHED']);
  });
});
