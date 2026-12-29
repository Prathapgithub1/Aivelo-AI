import { ObjectId, type Db } from 'mongodb';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  InstagramConnectionStatus,
  ProjectStatus,
  ScheduleStatus,
  VideoStatus,
} from '@aivelo/shared';
import { createApp } from '../src/app.js';
import { parseAllowedEmails } from '../src/config/allowlist.js';
import { type AiveloAuth } from '../src/config/auth.js';
import { IdempotencyService } from '../src/modules/idempotency/index.js';
import { MongoInstagramRepository } from '../src/modules/instagram/index.js';
import { MongoProjectsRepository } from '../src/modules/projects/index.js';
import { MongoPublishingRepository } from '../src/modules/publishing/index.js';
import { MongoSchedulesRepository } from '../src/modules/scheduling/index.js';
import { MongoVideosRepository } from '../src/modules/videos/index.js';

type Doc = Record<string, unknown>;

function matchesFilter(doc: Doc, filter: Doc): boolean {
  for (const [key, condition] of Object.entries(filter)) {
    if (key === '$or' && Array.isArray(condition)) {
      if (!condition.some((sub) => matchesFilter(doc, sub as Doc))) return false;
      continue;
    }
    const value = doc[key];
    if (value instanceof ObjectId || condition instanceof ObjectId) {
      if (String(value) !== String(condition)) return false;
      continue;
    }
    if (condition === null && (value === null || value === undefined)) continue;
    if (condition && typeof condition === 'object') {
      if ('$in' in condition && Array.isArray((condition as { $in: unknown[] }).$in)) {
        if (!(condition as { $in: unknown[] }).$in.includes(value)) return false;
        continue;
      }
      if ('$nin' in condition && Array.isArray((condition as { $nin: unknown[] }).$nin)) {
        if ((condition as { $nin: unknown[] }).$nin.includes(value)) return false;
        continue;
      }
    }
    if (value !== condition) return false;
  }
  return true;
}

function createFakeDb(): { db: Db; store: Map<string, Doc[]> } {
  const store = new Map<string, Doc[]>();
  const getRows = (name: string): Doc[] => {
    const rows = store.get(name) ?? [];
    store.set(name, rows);
    return rows;
  };

  const db = {
    collection: (name: string) => ({
      createIndex: async () => 'idx',
      createIndexes: async () => [],
      findOne: async (filter: Doc = {}) => {
        return getRows(name).find((d) => matchesFilter(d, filter)) ?? null;
      },
      find: (filter: Doc = {}) => {
        const matched = getRows(name).filter((d) => matchesFilter(d, filter));
        const cursor = {
          sort: () => cursor,
          limit: () => cursor,
          project: () => cursor,
          toArray: async () => matched,
        };
        return cursor;
      },
      insertOne: async (doc: Doc) => {
        const rows = getRows(name);
        if (name === 'schedules') {
          const blocking = new Set([
            ScheduleStatus.SCHEDULED,
            ScheduleStatus.CLAIMED,
            ScheduleStatus.PUBLISHING,
            ScheduleStatus.PAUSED,
            ScheduleStatus.OUTCOME_UNKNOWN,
          ]);
          if (
            blocking.has(doc.status as ScheduleStatus) &&
            rows.some(
              (other) =>
                String(other.ownerId) === String(doc.ownerId) &&
                String(other.videoVersionId) === String(doc.videoVersionId) &&
                other.igUserId === doc.igUserId &&
                blocking.has(other.status as ScheduleStatus),
            )
          ) {
            const dup = new Error('E11000 duplicate schedule') as Error & { code?: number };
            dup.code = 11000;
            throw dup;
          }
        }
        rows.push({ ...doc });
        return { insertedId: doc._id };
      },
      updateOne: async (filter: Doc, update: { $set?: Doc }) => {
        const doc = getRows(name).find((d) => matchesFilter(d, filter));
        if (!doc) return { matchedCount: 0, modifiedCount: 0 };
        if (update.$set) Object.assign(doc, update.$set);
        return { matchedCount: 1, modifiedCount: 1 };
      },
      updateMany: async (filter: Doc, update: { $set?: Doc }) => {
        const docs = getRows(name).filter((d) => matchesFilter(d, filter));
        for (const doc of docs) {
          if (update.$set) Object.assign(doc, update.$set);
        }
        return { matchedCount: docs.length, modifiedCount: docs.length };
      },
      findOneAndUpdate: async (
        filter: Doc,
        update: { $set?: Doc; $setOnInsert?: Doc },
        opts?: { upsert?: boolean; returnDocument?: 'before' | 'after' },
      ) => {
        const rows = getRows(name);
        let doc = rows.find((d) => matchesFilter(d, filter)) ?? null;
        if (!doc && opts?.upsert) {
          doc = { _id: new ObjectId(), ...(update.$setOnInsert ?? {}) };
          rows.push(doc);
        }
        if (!doc) return null;
        if (update.$set) Object.assign(doc, update.$set);
        return { ...doc };
      },
      deleteOne: async (filter: Doc) => {
        const rows = getRows(name);
        const idx = rows.findIndex((d) => matchesFilter(d, filter));
        if (idx === -1) return { deletedCount: 0 };
        rows.splice(idx, 1);
        return { deletedCount: 1 };
      },
    }),
  } as unknown as Db;

  return { db, store };
}

function createMockAuth(usersByCookie: Record<string, { id: string; email: string; name: string }>): AiveloAuth {
  return {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const cookie = headers.get('cookie') ?? '';
        const match = /session=([^;]+)/.exec(cookie);
        const token = match?.[1];
        if (!token || !usersByCookie[token]) return null;
        const u = usersByCookie[token]!;
        return {
          user: { id: u.id, email: u.email, name: u.name },
          session: { id: `sess_${token}`, userId: u.id, expiresAt: new Date(Date.now() + 3600_000) },
        };
      },
    },
  } as unknown as AiveloAuth;
}

describe('Scheduling & Atomic Cancel/Claim API routes', () => {
  const user1Id = new ObjectId().toHexString();
  const user2Id = new ObjectId().toHexString();
  const workerSecret = 'test-worker-secret-schedule';
  let store: Map<string, Doc[]>;
  let db: Db;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    const fake = createFakeDb();
    db = fake.db;
    store = fake.store;
    const auth = createMockAuth({
      u1: { id: user1Id, email: 'creator1@example.com', name: 'Creator One' },
      u2: { id: user2Id, email: 'creator2@example.com', name: 'Creator Two' },
    });
    app = createApp({
      auth,
      allowedEmails: parseAllowedEmails('creator1@example.com,creator2@example.com'),
      projectsRepository: new MongoProjectsRepository(db),
      videosRepository: new MongoVideosRepository(db),
      instagramRepository: new MongoInstagramRepository(db),
      publishingRepository: new MongoPublishingRepository(db),
      schedulesRepository: new MongoSchedulesRepository(db),
      schedulingDb: db,
      idempotencyService: new IdempotencyService(db),
      workerServiceSecret: workerSecret,
      recordEvent: async () => {},
    });
  });

  function seedReadyProjectAndConnection(ownerId = user1Id, eligible = true) {
    const projectId = new ObjectId();
    const videoId = new ObjectId();
    const videoAssetId = new ObjectId();
    const connId = new ObjectId();
    const now = new Date();

    store.set('projects', [
      {
        _id: projectId,
        ownerId: new ObjectId(ownerId),
        title: 'How Does Binary Search Work?',
        status: ProjectStatus.READY,
        activeConversationId: null,
        currentStoryboardVersionId: null,
        approvedStoryboardVersionId: null,
        latestVideoVersionId: videoId,
        latestSuccessfulVideoVersionId: videoId,
        activeGenerationJobId: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        schemaVersion: 1,
      },
    ]);

    store.set('videoVersions', [
      {
        _id: videoId,
        ownerId: new ObjectId(ownerId),
        projectId,
        version: 1,
        storyboardVersionId: new ObjectId(),
        storyboardVersion: 1,
        generationJobId: new ObjectId(),
        status: VideoStatus.APPROVED,
        title: 'Binary Search',
        language: 'en',
        voicePresetId: 'voice_indian_english_male',
        durationSeconds: 72,
        width: 1080,
        height: 1920,
        fps: 30,
        videoCodec: 'h264',
        audioCodec: 'aac',
        byteLength: 5_000_000,
        captionCount: 18,
        outputValidated: true,
        sha256Checksum: 'a'.repeat(64),
        videoAssetId,
        thumbnailAssetId: null,
        approvedAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    store.set('instagramConnections', [
      {
        _id: connId,
        ownerId: new ObjectId(ownerId),
        status: eligible
          ? InstagramConnectionStatus.CONNECTED
          : InstagramConnectionStatus.DISCONNECTED,
        igUserId: eligible ? '17841400000000001' : null,
        igUsername: eligible ? 'aivelo_edu' : null,
        accountType: 'BUSINESS',
        pageId: '1001',
        pageName: 'Aivelo Edu',
        scopes: ['instagram_business_basic', 'instagram_business_content_publish'],
        eligibleForPublishing: eligible,
        ineligibilityReason: eligible ? null : 'Not connected',
        encryptedAccessToken: eligible ? 'v1:encrypted' : null,
        tokenExpiresAt: new Date(Date.now() + 86_400_000),
        connectedAt: eligible ? now : null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    return {
      projectId: projectId.toHexString(),
      videoId: videoId.toHexString(),
    };
  }

  it('creates a schedule (201), replays idempotently, and updates project status to SCHEDULED', async () => {
    const { projectId, videoId } = seedReadyProjectAndConnection();
    const futureIso = new Date(Date.now() + 60 * 60_000).toISOString();

    const res = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-key-1')
      .send({
        videoVersionId: videoId,
        caption: 'Learn binary search in 60 seconds!',
        scheduledAt: futureIso,
        timezone: 'Asia/Kolkata',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe(ScheduleStatus.SCHEDULED);
    expect(res.body.data.timezone).toBe('Asia/Kolkata');
    expect(res.body.data.igUsername).toBe('aivelo_edu');

    const proj = store.get('projects')?.[0];
    expect(proj?.status).toBe(ProjectStatus.SCHEDULED);

    const replay = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-key-1')
      .send({
        videoVersionId: videoId,
        caption: 'Learn binary search in 60 seconds!',
        scheduledAt: futureIso,
        timezone: 'Asia/Kolkata',
      });

    expect(replay.status).toBe(201);
    expect(replay.body.data.id).toBe(res.body.data.id);
  });

  it('rejects past scheduledAt, invalid IANA timezone, and duplicate active schedules', async () => {
    const { projectId, videoId } = seedReadyProjectAndConnection();

    const pastRes = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-past')
      .send({
        videoVersionId: videoId,
        caption: 'Past post',
        scheduledAt: new Date(Date.now() - 60_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });
    expect(pastRes.status).toBe(400);

    const badTzRes = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-tz')
      .send({
        videoVersionId: videoId,
        caption: 'Bad tz',
        scheduledAt: new Date(Date.now() + 60_000).toISOString(),
        timezone: 'Mars/Olympus',
      });
    expect(badTzRes.status).toBe(400);

    const first = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-first')
      .send({
        videoVersionId: videoId,
        caption: 'First',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });
    expect(first.status).toBe(201);

    const dup = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-dup')
      .send({
        videoVersionId: videoId,
        caption: 'Second',
        scheduledAt: new Date(Date.now() + 240_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });
    expect(dup.status).toBe(409);
  });

  it('enforces owner isolation on GET/PATCH/DELETE /schedules/:scheduleId and project schedules', async () => {
    const { projectId, videoId } = seedReadyProjectAndConnection();
    const created = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-iso')
      .send({
        videoVersionId: videoId,
        caption: 'Owner only',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });

    const scheduleId = created.body.data.id as string;
    expect(
      (await request(app).get(`/api/v1/schedules/${scheduleId}`).set('Cookie', 'session=u2'))
        .status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .patch(`/api/v1/schedules/${scheduleId}`)
          .set('Cookie', 'session=u2')
          .send({ caption: 'Hijack' })
      ).status,
    ).toBe(404);
    expect(
      (await request(app).delete(`/api/v1/schedules/${scheduleId}`).set('Cookie', 'session=u2'))
        .status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/projects/${projectId}/schedules`)
          .set('Cookie', 'session=u2')
      ).status,
    ).toBe(404);
  });

  it('resolves concurrent atomic cancel vs worker claim with exactly one winner', async () => {
    const { projectId, videoId } = seedReadyProjectAndConnection();
    const created = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-race')
      .send({
        videoVersionId: videoId,
        caption: 'Race test',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });

    const scheduleId = created.body.data.id as string;
    const repo = new MongoSchedulesRepository(db);
    const now = new Date();
    const [cancelResult, claimResult] = await Promise.all([
      repo.cancelAtomic({ ownerId: user1Id, scheduleId }),
      db.collection('schedules').findOneAndUpdate(
        { _id: new ObjectId(scheduleId), status: ScheduleStatus.SCHEDULED },
        {
          $set: {
            status: ScheduleStatus.CLAIMED,
            claimId: 'claim_race',
            leaseExpiresAt: new Date(now.getTime() + 60_000),
            updatedAt: now,
          },
        },
        { returnDocument: 'after' },
      ),
    ]);

    const cancelWon = cancelResult.kind === 'cancelled';
    const claimWon = Boolean(claimResult);
    expect(Number(cancelWon) + Number(claimWon)).toBe(1);
  });

  it('supports pre-claim PATCH reschedule and rejects PATCH/DELETE after worker CLAIMED', async () => {
    const { projectId, videoId } = seedReadyProjectAndConnection();
    const created = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-patch')
      .send({
        videoVersionId: videoId,
        caption: 'Initial caption',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });

    const scheduleId = created.body.data.id as string;
    const newTime = new Date(Date.now() + 300_000).toISOString();

    const patched = await request(app)
      .patch(`/api/v1/schedules/${scheduleId}`)
      .set('Cookie', 'session=u1')
      .send({
        scheduledAt: newTime,
        timezone: 'UTC',
        caption: 'Updated caption',
      });
    expect(patched.status).toBe(200);
    expect(patched.body.data.timezone).toBe('UTC');
    expect(patched.body.data.caption).toBe('Updated caption');

    // Simulate worker atomic claim
    const schedDoc = store.get('schedules')?.[0];
    if (schedDoc) {
      schedDoc.status = ScheduleStatus.CLAIMED;
      schedDoc.claimId = 'sched_claim_1';
    }

    const patchAfterClaim = await request(app)
      .patch(`/api/v1/schedules/${scheduleId}`)
      .set('Cookie', 'session=u1')
      .send({ caption: 'Too late' });
    expect(patchAfterClaim.status).toBe(409);

    const cancelAfterClaim = await request(app)
      .delete(`/api/v1/schedules/${scheduleId}`)
      .set('Cookie', 'session=u1');
    expect(cancelAfterClaim.status).toBe(409);
  });

  it('atomically cancels a SCHEDULED post and restores project status to READY', async () => {
    const { projectId, videoId } = seedReadyProjectAndConnection();
    const created = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-cancel')
      .send({
        videoVersionId: videoId,
        caption: 'Will cancel',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });

    const scheduleId = created.body.data.id as string;
    const del = await request(app)
      .delete(`/api/v1/schedules/${scheduleId}`)
      .set('Cookie', 'session=u1');

    expect(del.status).toBe(200);
    expect(del.body.data.status).toBe(ScheduleStatus.CANCELLED);
    expect(del.body.data.cancelledAt).toBeTruthy();

    const proj = store.get('projects')?.[0];
    expect(proj?.status).toBe(ProjectStatus.READY);
  });

  it('pauses active schedules when Instagram is disconnected and resumes on PATCH after reconnect', async () => {
    const { projectId, videoId } = seedReadyProjectAndConnection();
    const created = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-pause')
      .send({
        videoVersionId: videoId,
        caption: 'Scheduled before disconnect',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });

    const scheduleId = created.body.data.id as string;

    const disconnectRes = await request(app)
      .delete('/api/v1/integrations/instagram/connection')
      .set('Cookie', 'session=u1');
    expect(disconnectRes.status).toBe(204);

    const pausedGet = await request(app)
      .get(`/api/v1/schedules/${scheduleId}`)
      .set('Cookie', 'session=u1');
    expect(pausedGet.status).toBe(200);
    expect(pausedGet.body.data.status).toBe(ScheduleStatus.PAUSED);

    const projAfterDisconnect = store.get('projects')?.[0];
    expect(projAfterDisconnect?.status).toBe(ProjectStatus.NEEDS_ATTENTION);

    // Reconnect IG directly in store with a NEW _id and username and resume via PATCH
    const newConnId = new ObjectId();
    store.set('instagramConnections', [
      {
        _id: newConnId,
        ownerId: new ObjectId(user1Id),
        status: InstagramConnectionStatus.CONNECTED,
        igUserId: '17841400000000002',
        igUsername: 'aivelo_edu_reconnected',
        accountType: 'BUSINESS',
        pageId: '1002',
        pageName: 'Aivelo Edu 2',
        scopes: ['instagram_business_basic', 'instagram_business_content_publish'],
        eligibleForPublishing: true,
        ineligibilityReason: null,
        encryptedAccessToken: 'v1:encrypted',
        tokenExpiresAt: new Date(Date.now() + 86_400_000),
        connectedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const resumed = await request(app)
      .patch(`/api/v1/schedules/${scheduleId}`)
      .set('Cookie', 'session=u1')
      .send({ scheduledAt: new Date(Date.now() + 600_000).toISOString() });
    expect(resumed.status).toBe(200);
    expect(resumed.body.data.status).toBe(ScheduleStatus.SCHEDULED);
    expect(resumed.body.data.instagramConnectionId).toBe(newConnId.toHexString());
    expect(resumed.body.data.igUserId).toBe('17841400000000002');
    expect(resumed.body.data.igUsername).toBe('aivelo_edu_reconnected');
  });

  it('rejects resuming a PAUSED schedule whose stored scheduledAt is in the past', async () => {
    const { projectId, videoId } = seedReadyProjectAndConnection();
    const created = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-past-resume')
      .send({
        videoVersionId: videoId,
        caption: 'Past resume test',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });
    const scheduleId = created.body.data.id as string;

    const schedDoc = store.get('schedules')?.[0];
    if (schedDoc) {
      schedDoc.status = ScheduleStatus.PAUSED;
      schedDoc.scheduledAt = new Date(Date.now() - 60_000);
    }

    const res = await request(app)
      .patch(`/api/v1/schedules/${scheduleId}`)
      .set('Cookie', 'session=u1')
      .send({ caption: 'Updated caption only' });
    expect(res.status).toBe(400);
  });

  it('blocks POST /publish-intents when an active or OUTCOME_UNKNOWN schedule exists', async () => {
    const { projectId, videoId } = seedReadyProjectAndConnection();
    const created = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-blocks-publish')
      .send({
        videoVersionId: videoId,
        caption: 'Scheduled Reel',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });
    expect(created.status).toBe(201);

    const publishRes = await request(app)
      .post(`/api/v1/projects/${projectId}/publish-intents`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'pub-blocked-by-sched')
      .send({ videoVersionId: videoId, caption: 'Immediate post attempt' });
    expect(publishRes.status).toBe(409);

    const schedDoc = store.get('schedules')?.[0];
    if (schedDoc) schedDoc.status = ScheduleStatus.OUTCOME_UNKNOWN;

    const publishUnknownRes = await request(app)
      .post(`/api/v1/projects/${projectId}/publish-intents`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'pub-blocked-by-unknown')
      .send({ videoVersionId: videoId, caption: 'Retry attempt' });
    expect(publishUnknownRes.status).toBe(409);
  });

  it('returns 409 when E11000 duplicate schedule collision happens on insert', async () => {
    const { projectId, videoId } = seedReadyProjectAndConnection();
    const repo = new MongoSchedulesRepository(db);
    const first = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-dup-1')
      .send({
        videoVersionId: videoId,
        caption: 'First',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });
    expect(first.status).toBe(201);

    await expect(
      repo.createSchedule({
        ownerId: user1Id,
        projectId,
        videoVersionId: videoId,
        videoAssetId: new ObjectId().toHexString(),
        videoSha256: 'a'.repeat(64),
        instagramConnectionId: store.get('instagramConnections')![0]!._id!.toString(),
        igUserId: '17841400000000001',
        igUsername: 'aivelo_edu',
        caption: 'Dup',
        scheduledAt: new Date(Date.now() + 240_000),
        timezone: 'Asia/Kolkata',
      }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('enforces auth and ObjectId validation on GET /internal/v1/schedules/:id/media-url', async () => {
    const unauth = await request(app).get('/api/v1/internal/v1/schedules/abc/media-url');
    expect(unauth.status).toBe(401);

    const invalidId = await request(app)
      .get('/api/v1/internal/v1/schedules/not-an-oid!!/media-url')
      .set('x-worker-secret', workerSecret);
    expect(invalidId.status).toBe(404);

    const { projectId, videoId } = seedReadyProjectAndConnection();
    const created = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-media-url')
      .send({
        videoVersionId: videoId,
        caption: 'Media URL test',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });
    const scheduleId = created.body.data.id as string;

    const noAsset = await request(app)
      .get(`/api/v1/internal/v1/schedules/${scheduleId}/media-url`)
      .set('x-worker-secret', workerSecret);
    expect(noAsset.status).toBe(200);
    expect(noAsset.body.data.url).toBeNull();
  });

  it('reconciles worker publish outcome and locks OUTCOME_UNKNOWN', async () => {
    const { projectId, videoId } = seedReadyProjectAndConnection();
    const created = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-reconcile')
      .send({
        videoVersionId: videoId,
        caption: 'Worker reconcile test',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });

    const scheduleId = created.body.data.id as string;
    const schedDoc = store.get('schedules')?.[0];
    if (schedDoc) {
      schedDoc.status = ScheduleStatus.CLAIMED;
      schedDoc.claimId = 'claim_abc';
    }

    const unauth = await request(app)
      .post(`/api/v1/internal/v1/schedules/${scheduleId}/reconcile`)
      .send({ claimId: 'claim_abc', status: 'PUBLISHING' });
    expect(unauth.status).toBe(401);

    const unknownRes = await request(app)
      .post(`/api/v1/internal/v1/schedules/${scheduleId}/reconcile`)
      .set('x-worker-secret', workerSecret)
      .send({
        claimId: 'claim_abc',
        status: 'OUTCOME_UNKNOWN',
        error: { code: 'OUTCOME_UNKNOWN', message: 'Timed out', retryable: false },
      });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.data.status).toBe(ScheduleStatus.OUTCOME_UNKNOWN);

    const proj = store.get('projects')?.[0];
    expect(proj?.status).toBe(ProjectStatus.NEEDS_ATTENTION);

    const lockedRes = await request(app)
      .post(`/api/v1/internal/v1/schedules/${scheduleId}/reconcile`)
      .set('x-worker-secret', workerSecret)
      .send({ claimId: 'claim_abc', status: 'FAILED' });
    expect(lockedRes.status).toBe(409);

    // Reject reconcile when claimId is null or mismatched on an unclaimed schedule
    const sched2Res = await request(app)
      .post(`/api/v1/projects/${projectId}/schedules`)
      .set('Cookie', 'session=u1')
      .set('Idempotency-Key', 'sched-null-claim')
      .send({
        videoVersionId: new ObjectId().toHexString(),
        caption: 'Unclaimed test',
        scheduledAt: new Date(Date.now() + 120_000).toISOString(),
        timezone: 'Asia/Kolkata',
      });
    // Seed matching video directly if needed
    expect(sched2Res.status).toBe(404);

    // Directly test repo reconcileSchedule rejects null claimId & pauses sibling on REAUTHORIZATION_REQUIRED
    const repo = new MongoSchedulesRepository(db);
    const otherScheduleId = new ObjectId();
    const siblingScheduleId = new ObjectId();
    const connId = store.get('instagramConnections')![0]!._id as ObjectId;
    store.get('schedules')!.push(
      {
        _id: otherScheduleId,
        ownerId: new ObjectId(user1Id),
        projectId: new ObjectId(projectId),
        videoVersionId: new ObjectId(),
        videoAssetId: new ObjectId(),
        videoSha256: 'b'.repeat(64),
        instagramConnectionId: connId,
        igUserId: '17841400000000001',
        igUsername: 'aivelo_edu',
        caption: 'Unclaimed',
        scheduledAt: new Date(Date.now() + 180_000),
        timezone: 'Asia/Kolkata',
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
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        _id: siblingScheduleId,
        ownerId: new ObjectId(user1Id),
        projectId: new ObjectId(projectId),
        videoVersionId: new ObjectId(),
        videoAssetId: new ObjectId(),
        videoSha256: 'c'.repeat(64),
        instagramConnectionId: connId,
        igUserId: '17841400000000001',
        igUsername: 'aivelo_edu',
        caption: 'Claimed reauth',
        scheduledAt: new Date(Date.now() + 180_000),
        timezone: 'Asia/Kolkata',
        status: ScheduleStatus.CLAIMED,
        claimId: 'claim_reauth',
        leaseExpiresAt: new Date(Date.now() + 60_000),
        igContainerId: null,
        igMediaId: null,
        permalink: null,
        pausedReason: null,
        error: null,
        publishedAt: null,
        cancelledAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    );

    const nullClaimAttempt = await repo.reconcileSchedule({
      scheduleId: otherScheduleId.toHexString(),
      input: { claimId: 'claim_spoofed', status: 'PUBLISHING' },
    });
    expect(nullClaimAttempt.kind).toBe('conflict');

    const reauthAttempt = await repo.reconcileSchedule({
      scheduleId: siblingScheduleId.toHexString(),
      input: {
        claimId: 'claim_reauth',
        status: 'PAUSED',
        pausedReason: 'Token expired',
        error: { code: 'REAUTHORIZATION_REQUIRED', message: 'Expired', retryable: false },
      },
    });
    expect(reauthAttempt.kind).toBe('updated');
    const siblingAfter = store.get('schedules')!.find((s) => String(s._id) === otherScheduleId.toHexString());
    expect(siblingAfter?.status).toBe(ScheduleStatus.PAUSED);
  });
});
