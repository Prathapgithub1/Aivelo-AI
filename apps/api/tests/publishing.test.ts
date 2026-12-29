import { ObjectId, type Db } from 'mongodb';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  InstagramConnectionStatus,
  ProjectStatus,
  PublishIntentStatus,
  VideoStatus,
} from '@aivelo/shared';
import { createApp } from '../src/app.js';
import { parseAllowedEmails } from '../src/config/allowlist.js';
import { createAuthInstance, type AiveloAuth } from '../src/config/auth.js';
import { IdempotencyService } from '../src/modules/idempotency/index.js';
import { MongoInstagramRepository } from '../src/modules/instagram/index.js';
import { MongoProjectsRepository } from '../src/modules/projects/index.js';
import { MongoPublishingRepository } from '../src/modules/publishing/index.js';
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
        const hit = getRows(name).find((d) => matchesFilter(d, filter));
        return hit ? { ...hit } : null;
      },
      find: (filter: Doc = {}) => {
        let rows = getRows(name).filter((d) => matchesFilter(d, filter));
        const cursor = {
          sort: () => cursor,
          limit: (n: number) => {
            rows = rows.slice(0, n);
            return cursor;
          },
          toArray: async () => rows.map((d) => ({ ...d })),
        };
        return cursor;
      },
      insertOne: async (doc: Doc) => {
        const _id = doc._id ?? new ObjectId();
        getRows(name).push({ ...doc, _id });
        return { insertedId: _id };
      },
      updateOne: async (filter: Doc, update: { $set?: Doc }) => {
        const doc = getRows(name).find((d) => matchesFilter(d, filter));
        if (!doc) return { matchedCount: 0, modifiedCount: 0 };
        if (update.$set) {
          if (
            name === 'publishIntents' &&
            typeof update.$set.igMediaId === 'string' &&
            rows.some(
              (other) =>
                other !== doc &&
                String(other.ownerId) === String(doc!.ownerId) &&
                other.igMediaId === update.$set!.igMediaId,
            )
          ) {
            const err = new Error('E11000 duplicate igMediaId') as Error & { code?: number };
            err.code = 11000;
            throw err;
          }
          Object.assign(doc, update.$set);
        }
        return { matchedCount: 1, modifiedCount: 1 };
      },
      findOneAndUpdate: async (
        filter: Doc,
        update: { $set?: Doc; $setOnInsert?: Doc },
        options?: { upsert?: boolean },
      ) => {
        const rows = getRows(name);
        let doc = rows.find((d) => matchesFilter(d, filter));
        if (!doc && options?.upsert) {
          doc = { ...(update.$setOnInsert ?? {}), ...filter };
          rows.push(doc);
        }
        if (!doc) return null;
        if (update.$set) {
          if (
            name === 'publishIntents' &&
            typeof update.$set.igMediaId === 'string' &&
            rows.some(
              (other) =>
                other !== doc &&
                String(other.ownerId) === String(doc!.ownerId) &&
                other.igMediaId === update.$set!.igMediaId,
            )
          ) {
            const err = new Error('E11000 duplicate igMediaId') as Error & { code?: number };
            err.code = 11000;
            throw err;
          }
          Object.assign(doc, update.$set);
        }
        return { ...doc };
      },
      deleteOne: async (filter: Doc) => {
        const rows = getRows(name);
        const idx = rows.findIndex((d) => matchesFilter(d, filter));
        if (idx === -1) return { deletedCount: 0 };
        rows.splice(idx, 1);
        return { deletedCount: 1 };
      },
      aggregate: (pipeline: Doc[]) => ({
        toArray: async () => {
          let rows = [...getRows(name)];
          for (const stage of pipeline) {
            if ('$match' in stage) rows = rows.filter((d) => matchesFilter(d, stage.$match as Doc));
            if ('$lookup' in stage) {
              const lk = stage.$lookup as {
                from: string;
                localField: string;
                foreignField: string;
                as: string;
              };
              const foreign = getRows(lk.from);
              rows = rows.map((row) => ({
                ...row,
                [lk.as]: foreign.filter(
                  (fd) => String(fd[lk.foreignField]) === String(row[lk.localField]),
                ),
              }));
            }
            if ('$unwind' in stage) {
              const cfg = stage.$unwind as { path: string; preserveNullAndEmptyArrays?: boolean };
              const field = cfg.path.replace(/^\$/, '');
              rows = rows.flatMap((row) => {
                const arr = row[field];
                if (Array.isArray(arr) && arr.length > 0) {
                  return arr.map((el) => ({ ...row, [field]: el }));
                }
                return cfg.preserveNullAndEmptyArrays ? [{ ...row, [field]: null }] : [];
              });
            }
            if ('$limit' in stage) rows = rows.slice(0, Number(stage.$limit));
          }
          return rows;
        },
      }),
    }),
  } as unknown as Db;

  return { db, store };
}

describe('Feature 16 — Immediate Instagram Publishing & Reconciliation', () => {
  const WORKER_SECRET = 'publish-worker-test-secret';
  let db: Db;
  let store: Map<string, Doc[]>;
  let auth: AiveloAuth;
  let app: ReturnType<typeof createApp>;

  async function signInUser(email: string, name: string) {
    const password = 'ValidPassword#2026!';
    const ctx = await auth.$context;
    const created = await ctx.internalAdapter.createUser(
      { email, name, emailVerified: true },
      { method: 'admin' },
    );
    await ctx.internalAdapter.linkAccount({
      accountId: created.id,
      providerId: 'credential',
      userId: created.id,
      password: await ctx.password.hash(password),
    });
    const agent = request.agent(app);
    const res = await agent
      .post('/api/auth/sign-in/email')
      .set('Origin', 'http://localhost:3000')
      .send({ email, password });
    expect(res.status).toBe(200);
    return { agent, userId: created.id };
  }

  beforeEach(() => {
    const fake = createFakeDb();
    db = fake.db;
    store = fake.store;
    auth = createAuthInstance({
      db,
      secret: 'test-better-auth-secret-minimum-32-characters-long',
      baseURL: 'http://localhost:5000',
      trustedOrigins: ['http://localhost:3000'],
      allowedEmails: parseAllowedEmails('creator1@aivelo.app,creator2@aivelo.app'),
    });

    app = createApp({
      auth,
      allowedEmails: parseAllowedEmails('creator1@aivelo.app,creator2@aivelo.app'),
      projectsRepository: new MongoProjectsRepository(db),
      videosRepository: new MongoVideosRepository(db),
      instagramRepository: new MongoInstagramRepository(db),
      publishingRepository: new MongoPublishingRepository(db),
      publishingDb: db,
      idempotencyService: new IdempotencyService(db),
      workerServiceSecret: WORKER_SECRET,
      recordEvent: async () => {},
    });
  });

  it('rejects unauthenticated requests and creates immutable publish intent + reconciles safely', async () => {
    expect((await request(app).get('/api/v1/publish-intents')).status).toBe(401);
    expect(
      (await request(app).post('/api/v1/projects/prj_1/publish-intents')).status,
    ).toBe(401);

    const { agent: agent1, userId: user1 } = await signInUser('creator1@aivelo.app', 'Creator 1');
    const { agent: agent2 } = await signInUser('creator2@aivelo.app', 'Creator 2');

    // Create project
    const projRes = await agent1
      .post('/api/v1/projects')
      .send({ title: 'Binary Search Reel' });
    expect(projRes.status).toBe(201);
    const projectId = projRes.body.data.id as string;

    // Seed an APPROVED + validated video version
    const videoId = new ObjectId();
    const assetId = new ObjectId();
    store.set('videoVersions', [
      {
        _id: videoId,
        ownerId: new ObjectId(user1),
        projectId: new ObjectId(projectId),
        storyboardVersionId: new ObjectId(),
        generationJobId: new ObjectId(),
        version: 1,
        status: VideoStatus.APPROVED,
        title: 'Binary Search Reel',
        durationSeconds: 72,
        width: 1080,
        height: 1920,
        fps: 30,
        videoCodec: 'h264',
        audioCodec: 'aac',
        byteLength: 102400,
        captionCount: 14,
        outputValidated: true,
        sha256Checksum: 'a'.repeat(64),
        videoAssetId: assetId,
        thumbnailAssetId: null,
        approvedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    // Fails when Instagram is not connected
    const noIgRes = await agent1
      .post(`/api/v1/projects/${projectId}/publish-intents`)
      .set('Idempotency-Key', 'pub_key_1')
      .send({ videoVersionId: videoId.toHexString(), caption: 'Learn Binary Search!' });
    expect(noIgRes.status).toBe(409);

    // Seed connected IG account
    await new MongoInstagramRepository(db).upsertConnection({
      ownerId: user1,
      status: InstagramConnectionStatus.CONNECTED,
      igUserId: '17841406743057245',
      igUsername: 'rana_hardhik3',
      accountType: 'BUSINESS',
      pageId: '497035897426365',
      pageName: 'Rana Kunarapu',
      scopes: ['instagram_basic', 'instagram_content_publish'],
      eligibleForPublishing: true,
      ineligibilityReason: null,
      encryptedAccessToken: 'v1:iv:tag:cipher',
      tokenExpiresAt: new Date(Date.now() + 86_400_000),
    });

    // Create publish intent (202 Accepted)
    const createRes = await agent1
      .post(`/api/v1/projects/${projectId}/publish-intents`)
      .set('Idempotency-Key', 'pub_key_2')
      .send({ videoVersionId: videoId.toHexString(), caption: 'Learn Binary Search!' });
    expect(createRes.status).toBe(202);
    const intentId = createRes.body.data.id as string;
    expect(createRes.body.data.status).toBe(PublishIntentStatus.QUEUED);
    expect(createRes.body.data.igUsername).toBe('rana_hardhik3');

    // Idempotent replay
    const replayRes = await agent1
      .post(`/api/v1/projects/${projectId}/publish-intents`)
      .set('Idempotency-Key', 'pub_key_2')
      .send({ videoVersionId: videoId.toHexString(), caption: 'Learn Binary Search!' });
    expect(replayRes.status).toBe(202);
    expect(replayRes.body.data.id).toBe(intentId);

    // Two-user isolation
    expect((await agent2.get(`/api/v1/publish-intents/${intentId}`)).status).toBe(404);

    // Internal reconcile requires worker secret
    expect(
      (
        await request(app)
          .post(`/api/v1/internal/v1/publish-intents/${intentId}/reconcile`)
          .send({ claimId: 'c1', status: 'PUBLISHED' })
      ).status,
    ).toBe(401);

    // Worker reconciles to PUBLISHED
    const recRes = await request(app)
      .post(`/api/v1/internal/v1/publish-intents/${intentId}/reconcile`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({
        claimId: 'claim_pub_1',
        status: 'PUBLISHED',
        igContainerId: 'ctr_123',
        igMediaId: 'media_999',
        permalink: 'https://www.instagram.com/reel/ABC123/',
      });
    expect(recRes.status).toBe(200);
    expect(recRes.body.data.status).toBe(PublishIntentStatus.PUBLISHED);
    expect(recRes.body.data.permalink).toBe('https://www.instagram.com/reel/ABC123/');

    // Project status updated to PUBLISHED
    const updatedProj = await agent1.get(`/api/v1/projects/${projectId}`);
    expect(updatedProj.body.data.status).toBe(ProjectStatus.PUBLISHED);

    // Terminal state cannot be overwritten
    const dupRec = await request(app)
      .post(`/api/v1/internal/v1/publish-intents/${intentId}/reconcile`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({ claimId: 'claim_pub_1', status: 'FAILED' });
    expect(dupRec.status).toBe(409);
  });

  it('blocks duplicate active/OUTCOME_UNKNOWN intents, protects OUTCOME_UNKNOWN, handles E11000, cleans up dispatch errors, and validates media-url', async () => {
    const { agent: agent1, userId: user1 } = await signInUser('creator1@aivelo.app', 'Creator 1');
    const projRes = await agent1.post('/api/v1/projects').send({ title: 'Guard Test' });
    const projectId = projRes.body.data.id as string;

    const videoId = new ObjectId();
    const assetId = new ObjectId();
    store.set('videoVersions', [
      {
        _id: videoId,
        ownerId: new ObjectId(user1),
        projectId: new ObjectId(projectId),
        storyboardVersionId: new ObjectId(),
        generationJobId: new ObjectId(),
        version: 1,
        status: VideoStatus.APPROVED,
        title: 'Guard Test',
        durationSeconds: 70,
        width: 450,
        height: 800,
        fps: 30,
        videoCodec: 'h264',
        audioCodec: 'aac',
        byteLength: 1000,
        captionCount: 5,
        outputValidated: true,
        sha256Checksum: 'b'.repeat(64),
        videoAssetId: assetId,
        thumbnailAssetId: null,
        approvedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    await new MongoInstagramRepository(db).upsertConnection({
      ownerId: user1,
      status: InstagramConnectionStatus.CONNECTED,
      igUserId: 'ig_guard_1',
      igUsername: 'guard.account',
      accountType: 'BUSINESS',
      pageId: null,
      pageName: null,
      scopes: ['instagram_business_basic', 'instagram_business_content_publish'],
      eligibleForPublishing: true,
      ineligibilityReason: null,
      encryptedAccessToken: 'v1:iv:tag:cipher',
      tokenExpiresAt: new Date(Date.now() + 86_400_000),
    });

    // Unauth & bad ObjectId on media-url
    expect(
      (await request(app).get('/api/v1/internal/v1/publish-intents/bad-id/media-url')).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .get('/api/v1/internal/v1/publish-intents/not-an-object-id/media-url')
          .set('x-worker-secret', WORKER_SECRET)
      ).status,
    ).toBe(404);

    // Create first intent
    const first = await agent1
      .post(`/api/v1/projects/${projectId}/publish-intents`)
      .set('Idempotency-Key', 'k_first')
      .send({ videoVersionId: videoId.toHexString(), caption: 'First' });
    expect(first.status).toBe(202);
    const firstId = first.body.data.id as string;

    // Duplicate intent with DIFFERENT Idempotency-Key while QUEUED -> 409
    const dupActive = await agent1
      .post(`/api/v1/projects/${projectId}/publish-intents`)
      .set('Idempotency-Key', 'k_second')
      .send({ videoVersionId: videoId.toHexString(), caption: 'Second' });
    expect(dupActive.status).toBe(409);

    // Reconcile to OUTCOME_UNKNOWN -> locked against FAILED overwrite
    const unknownRes = await request(app)
      .post(`/api/v1/internal/v1/publish-intents/${firstId}/reconcile`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({
        claimId: 'claim_u1',
        status: 'OUTCOME_UNKNOWN',
        igContainerId: 'ctr_u1',
        error: { code: 'OUTCOME_UNKNOWN', message: 'Uncertain', retryable: false },
      });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.data.status).toBe(PublishIntentStatus.OUTCOME_UNKNOWN);

    const overwriteRes = await request(app)
      .post(`/api/v1/internal/v1/publish-intents/${firstId}/reconcile`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({ claimId: 'claim_u1', status: 'FAILED' });
    expect(overwriteRes.status).toBe(409);

    // Still blocks new intent creation while OUTCOME_UNKNOWN
    const dupUnknown = await agent1
      .post(`/api/v1/projects/${projectId}/publish-intents`)
      .set('Idempotency-Key', 'k_third')
      .send({ videoVersionId: videoId.toHexString(), caption: 'Third' });
    expect(dupUnknown.status).toBe(409);

    // Reconcile REAUTHORIZATION_REQUIRED marks IG connection EXPIRED
    const reauthIntent = await new MongoPublishingRepository(db).createIntent({
      ownerId: user1,
      projectId,
      videoVersionId: new ObjectId().toHexString(),
      videoAssetId: assetId.toHexString(),
      videoSha256: 'c'.repeat(64),
      instagramConnectionId: String(store.get('instagramConnections')?.[0]?._id),
      igUserId: 'ig_guard_1',
      igUsername: 'guard.account',
      caption: 'Reauth test',
    });
    const reauthRes = await request(app)
      .post(`/api/v1/internal/v1/publish-intents/${reauthIntent.id}/reconcile`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({
        claimId: 'claim_r1',
        status: 'FAILED',
        error: {
          code: 'REAUTHORIZATION_REQUIRED',
          message: 'Expired',
          retryable: false,
        },
      });
    expect(reauthRes.status).toBe(200);
    expect(store.get('instagramConnections')?.[0]?.status).toBe(InstagramConnectionStatus.EXPIRED);

    // Duplicate igMediaId maps E11000 -> 409
    const repo = new MongoPublishingRepository(db);
    const i1 = await repo.createIntent({
      ownerId: user1,
      projectId,
      videoVersionId: new ObjectId().toHexString(),
      videoAssetId: assetId.toHexString(),
      videoSha256: 'd'.repeat(64),
      instagramConnectionId: String(store.get('instagramConnections')?.[0]?._id),
      igUserId: 'ig_guard_1',
      igUsername: 'guard.account',
      caption: 'Media 1',
    });
    const i2 = await repo.createIntent({
      ownerId: user1,
      projectId,
      videoVersionId: new ObjectId().toHexString(),
      videoAssetId: assetId.toHexString(),
      videoSha256: 'e'.repeat(64),
      instagramConnectionId: String(store.get('instagramConnections')?.[0]?._id),
      igUserId: 'ig_guard_1',
      igUsername: 'guard.account',
      caption: 'Media 2',
    });
    await repo.reconcileIntent({
      publishIntentId: i1.id,
      input: { claimId: 'c1', status: 'PUBLISHED', igMediaId: 'dup_media_1' },
    });
    const e11000Res = await repo.reconcileIntent({
      publishIntentId: i2.id,
      input: { claimId: 'c2', status: 'PUBLISHED', igMediaId: 'dup_media_1' },
    });
    expect(e11000Res.kind).toBe('conflict');

    // Dispatch failure deletes orphaned QUEUED intent
    const failDispatchApp = createApp({
      auth,
      allowedEmails: parseAllowedEmails('creator1@aivelo.app'),
      projectsRepository: new MongoProjectsRepository(db),
      videosRepository: new MongoVideosRepository(db),
      instagramRepository: new MongoInstagramRepository(db),
      publishingRepository: repo,
      publishingDb: db,
      idempotencyService: new IdempotencyService(db),
      jobDispatcher: {
        dispatch: async () => {
          throw new Error('Queue down');
        },
      },
      workerServiceSecret: WORKER_SECRET,
      recordEvent: async () => {},
    });
    const igRow = store.get('instagramConnections')?.[0];
    if (igRow) {
      igRow.status = InstagramConnectionStatus.CONNECTED;
      igRow.eligibleForPublishing = true;
    }
    const freshVid = new ObjectId();
    store.get('videoVersions')?.push({
      _id: freshVid,
      ownerId: new ObjectId(user1),
      projectId: new ObjectId(projectId),
      storyboardVersionId: new ObjectId(),
      generationJobId: new ObjectId(),
      version: 2,
      status: VideoStatus.APPROVED,
      title: 'Dispatch Rollback',
      durationSeconds: 70,
      width: 450,
      height: 800,
      fps: 30,
      videoCodec: 'h264',
      audioCodec: 'aac',
      byteLength: 1000,
      captionCount: 5,
      outputValidated: true,
      sha256Checksum: 'f'.repeat(64),
      videoAssetId: assetId,
      thumbnailAssetId: null,
      approvedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const dispatchAgent = request.agent(failDispatchApp);
    const ctx = await auth.$context;
    const loginRes = await dispatchAgent
      .post('/api/auth/sign-in/email')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'creator1@aivelo.app', password: 'ValidPassword#2026!' });
    expect(loginRes.status).toBe(200);
    expect(ctx).toBeDefined();

    const failRes = await dispatchAgent
      .post(`/api/v1/projects/${projectId}/publish-intents`)
      .set('Idempotency-Key', 'k_dispatch_fail')
      .send({ videoVersionId: freshVid.toHexString(), caption: 'Should rollback' });
    expect(failRes.status).toBe(500);
    const orphan = await repo.findBlockingIntent({
      ownerId: user1,
      videoVersionId: freshVid.toHexString(),
      igUserId: 'ig_guard_1',
    });
    expect(orphan).toBeNull();
  });
});
