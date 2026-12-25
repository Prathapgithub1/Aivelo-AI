import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ObjectId, type Db } from 'mongodb';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetStatus, GenerationJobStatus, GenerationStage, VideoStatus } from '@aivelo/shared';
import { createApp } from '../src/app.js';
import { parseAllowedEmails } from '../src/config/allowlist.js';
import { createAuthInstance, type AiveloAuth } from '../src/config/auth.js';
import {
  LocalDevObjectStorageAdapter,
  MongoAssetsRepository,
  verifyLocalMediaToken,
} from '../src/modules/assets/index.js';
import { MongoProjectsRepository } from '../src/modules/projects/index.js';
import { MongoVideosRepository } from '../src/modules/videos/index.js';

type Doc = Record<string, unknown>;

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined && b === null) return true;
  if (a instanceof ObjectId && b instanceof ObjectId) return a.equals(b);
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return false;
}

function matchesFilter(doc: Doc, filter: Doc): boolean {
  for (const [k, v] of Object.entries(filter)) {
    if (k === '$or' && Array.isArray(v)) {
      if (!v.some((sub) => matchesFilter(doc, sub as Doc))) return false;
      continue;
    }
    if (!valuesEqual(doc[k], v)) return false;
  }
  return true;
}

function createInMemoryMongoDb(): { db: Db; store: Map<string, Doc[]> } {
  const store = new Map<string, Doc[]>();
  const getDocs = (name: string): Doc[] => {
    if (!store.has(name)) store.set(name, []);
    return store.get(name)!;
  };
  const makeCursor = (docs: Doc[]) => {
    let rows = [...docs];
    const cursor = {
      sort: (spec: Record<string, 1 | -1>) => {
        rows.sort((a, b) => {
          for (const [k, dir] of Object.entries(spec)) {
            const av = a[k] instanceof Date ? (a[k] as Date).getTime() : Number(a[k] ?? 0);
            const bv = b[k] instanceof Date ? (b[k] as Date).getTime() : Number(b[k] ?? 0);
            if (av < bv) return -1 * dir;
            if (av > bv) return 1 * dir;
          }
          return 0;
        });
        return cursor;
      },
      limit: (n: number) => {
        rows = rows.slice(0, n);
        return cursor;
      },
      toArray: async () => rows.map((d) => ({ ...d })),
    };
    return cursor;
  };

  const db = {
    collection: (name: string) => ({
      createIndex: async () => 'idx',
      findOne: async (filter: Doc = {}, opts?: { sort?: Record<string, 1 | -1> }) => {
        const matched = getDocs(name).filter((d) => matchesFilter(d, filter));
        if (opts?.sort && matched.length > 1) {
          const sorted = await makeCursor(matched).sort(opts.sort).toArray();
          return sorted[0] ?? null;
        }
        return matched[0] ? { ...matched[0] } : null;
      },
      find: (filter: Doc = {}) => makeCursor(getDocs(name).filter((d) => matchesFilter(d, filter))),
      insertOne: async (doc: Doc) => {
        const _id = doc._id ?? new ObjectId();
        getDocs(name).push({ ...doc, _id });
        return { insertedId: _id };
      },
      updateOne: async (filter: Doc, update: { $set?: Doc }) => {
        const target = getDocs(name).find((d) => matchesFilter(d, filter));
        if (!target) return { matchedCount: 0, modifiedCount: 0 };
        if (update.$set) Object.assign(target, update.$set);
        return { matchedCount: 1, modifiedCount: 1 };
      },
      findOneAndUpdate: async (filter: Doc, update: { $set?: Doc }) => {
        const target = getDocs(name).find((d) => matchesFilter(d, filter));
        if (!target) return null;
        if (update.$set) Object.assign(target, update.$set);
        return { ...target };
      },
      deleteOne: async (filter: Doc) => {
        const list = getDocs(name);
        const idx = list.findIndex((d) => matchesFilter(d, filter));
        if (idx === -1) return { deletedCount: 0 };
        list.splice(idx, 1);
        return { deletedCount: 1 };
      },
      aggregate: (pipeline: Doc[]) => ({
        toArray: async () => {
          let rows = [...getDocs(name)];
          for (const stage of pipeline) {
            if ('$match' in stage) rows = rows.filter((d) => matchesFilter(d, stage.$match as Doc));
            if ('$lookup' in stage) {
              const lk = stage.$lookup as { from: string; localField: string; foreignField: string; as: string };
              const foreign = getDocs(lk.from);
              rows = rows.map((row) => ({
                ...row,
                [lk.as]: foreign.filter((fd) => valuesEqual(fd[lk.foreignField], row[lk.localField])),
              }));
            }
            if ('$unwind' in stage) {
              const cfg = stage.$unwind as { path: string; preserveNullAndEmptyArrays?: boolean };
              const field = cfg.path.replace(/^\$/, '');
              rows = rows.flatMap((row) => {
                const arr = row[field];
                if (Array.isArray(arr) && arr.length > 0) return arr.map((el) => ({ ...row, [field]: el }));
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

const TEST_SECRET = 'test-secret-key-at-least-32-chars-long-0123456789';
const WORKER_SECRET = 'worker-test-secret-0123456789abcdef';
const MEDIA_SECRET = 'media-signing-test-secret-0123456789';

async function seedAndSignIn(
  auth: AiveloAuth,
  app: ReturnType<typeof createApp>,
  user: { email: string; name: string; password: string },
) {
  const ctx = await auth.$context;
  const created = await ctx.internalAdapter.createUser(
    { email: user.email, name: user.name, emailVerified: true },
    { method: 'admin' },
  );
  await ctx.internalAdapter.linkAccount({
    accountId: created.id,
    providerId: 'credential',
    userId: created.id,
    password: await ctx.password.hash(user.password),
  });
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/sign-in/email')
    .set('Origin', 'http://localhost:3000')
    .send({ email: user.email, password: user.password });
  expect(res.status).toBe(200);
  return { agent, userId: created.id };
}

describe('Feature 13 — Private Storage, Video Versions, Signed URLs & Export API', () => {
  let db: Db;
  let store: Map<string, Doc[]>;
  let auth: AiveloAuth;
  let tmpRoot: string;
  let assetsRepo: MongoAssetsRepository;
  let videosRepo: MongoVideosRepository;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    ({ db, store } = createInMemoryMongoDb());
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aivelo-f13-'));
    const allowedEmails = parseAllowedEmails('alice@example.com, bob@example.com');
    auth = createAuthInstance({
      db,
      secret: TEST_SECRET,
      baseURL: 'http://localhost:5000',
      trustedOrigins: ['http://localhost:3000'],
      allowedEmails,
      nodeEnv: 'test',
      transaction: false,
      rateLimitEnabled: false,
    });
    assetsRepo = new MongoAssetsRepository(db);
    videosRepo = new MongoVideosRepository(db);
    app = createApp({
      auth,
      allowedEmails,
      allowedOrigins: ['http://localhost:3000'],
      videosDb: db,
      projectsRepository: new MongoProjectsRepository(db),
      assetsRepository: assetsRepo,
      videosRepository: videosRepo,
      storageAdapter: new LocalDevObjectStorageAdapter({
        rootDir: tmpRoot,
        apiOrigin: 'http://localhost:5000',
        secret: MEDIA_SECRET,
      }),
      localArtifactsRootDir: tmpRoot,
      localMediaSigningSecret: MEDIA_SECRET,
      workerServiceSecret: WORKER_SECRET,
      recordEvent: vi.fn(async () => undefined),
    });
  });

  it('rejects unauthenticated requests on video and asset routes', async () => {
    const pid = new ObjectId().toHexString();
    const vid = new ObjectId().toHexString();
    const aid = new ObjectId().toHexString();
    expect((await request(app).get(`/api/v1/projects/${pid}/videos`)).status).toBe(401);
    expect((await request(app).get(`/api/v1/projects/${pid}/videos/${vid}`)).status).toBe(401);
    expect((await request(app).post(`/api/v1/projects/${pid}/videos/${vid}/approval`).send({ approved: true })).status).toBe(401);
    expect((await request(app).get(`/api/v1/projects/${pid}/videos/${vid}/download`)).status).toBe(401);
    expect((await request(app).get(`/api/v1/assets/${aid}/access`)).status).toBe(401);
    expect((await request(app).post(`/api/v1/internal/v1/jobs/${vid}/video-version`).send({})).status).toBe(401);
  });

  it('registers video version, streams signed MP4 with Range support, approves, downloads, detects missing media, and enforces two-user isolation', async () => {
    const alice = await seedAndSignIn(auth, app, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });
    const bob = await seedAndSignIn(auth, app, {
      email: 'bob@example.com',
      name: 'Bob',
      password: 'BobPassword!2',
    });

    const proj = await alice.agent.post('/api/v1/projects').send({ title: 'Binary Search Reel' });
    const projectId = proj.body.data.id as string;
    const jobId = new ObjectId().toHexString();
    const sbId = new ObjectId().toHexString();

    // Seed generation job document for worker callback verification
    store.set('generationJobs', [
      {
        _id: new ObjectId(jobId),
        ownerId: new ObjectId(alice.userId),
        projectId: new ObjectId(projectId),
        storyboardVersionId: new ObjectId(sbId),
        storyboardVersion: 1,
        voicePresetId: 'voice_indian_english_male',
        language: 'en',
        status: GenerationJobStatus.RUNNING,
        stage: GenerationStage.VALIDATING_OUTPUT,
        claimId: 'claim_valid',
      },
    ]);

    const mp4Bytes = Buffer.from('FAKE-MP4-CONTENT-FOR-STREAMING-TEST');
    const sha256 = crypto.createHash('sha256').update(mp4Bytes).digest('hex');
    const videoKey = `owners/${alice.userId}/projects/${projectId}/jobs/${jobId}/video.mp4`;
    const dest = path.join(tmpRoot, ...videoKey.split('/'));
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, mp4Bytes);

    // Stale claimId rejected (409)
    const staleReg = await request(app)
      .post(`/api/v1/internal/v1/jobs/${jobId}/video-version`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({
        claimId: 'claim_stale',
        storageProvider: 'local_dev',
        videoObjectKey: videoKey,
        videoByteLength: mp4Bytes.byteLength,
        videoSha256: sha256,
        durationSeconds: 70,
        width: 1080,
        height: 1920,
        fps: 30,
        videoCodec: 'h264',
        audioCodec: 'aac',
        captionCount: 16,
        outputValidated: true,
        title: 'Binary Search Reel',
      });
    expect(staleReg.status).toBe(409);

    // Valid worker callback registers videoVersion v1 (201)
    const reg = await request(app)
      .post(`/api/v1/internal/v1/jobs/${jobId}/video-version`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({
        claimId: 'claim_valid',
        storageProvider: 'local_dev',
        videoObjectKey: videoKey,
        videoByteLength: mp4Bytes.byteLength,
        videoSha256: sha256,
        durationSeconds: 70,
        width: 1080,
        height: 1920,
        fps: 30,
        videoCodec: 'h264',
        audioCodec: 'aac',
        captionCount: 16,
        outputValidated: true,
        title: 'Binary Search Reel',
      });
    expect(reg.status).toBe(201);
    const videoId = reg.body.data.id as string;
    const videoAssetId = reg.body.data.videoAssetId as string;

    // Cross-user isolation: Bob gets 404 everywhere
    expect((await bob.agent.get(`/api/v1/projects/${projectId}/videos`)).status).toBe(404);
    expect((await bob.agent.get(`/api/v1/projects/${projectId}/videos/${videoId}`)).status).toBe(404);
    expect((await bob.agent.get(`/api/v1/assets/${videoAssetId}/access`)).status).toBe(404);
    expect((await bob.agent.get(`/api/v1/projects/${projectId}/videos/${videoId}/download`)).status).toBe(404);

    // Alice gets signed inline playback URL and streams with Range 206
    const accessRes = await alice.agent.get(`/api/v1/assets/${videoAssetId}/access`);
    expect(accessRes.status).toBe(200);
    const token = decodeURIComponent((accessRes.body.data.url as string).split('/assets/local/')[1]!);
    expect(verifyLocalMediaToken(token, MEDIA_SECRET)).not.toBeNull();

    const streamRes = await request(app)
      .get(`/api/v1/assets/local/${encodeURIComponent(token)}`)
      .set('Range', 'bytes=0-7')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(streamRes.status).toBe(206);
    expect((streamRes.body as Buffer).toString('utf8')).toBe('FAKE-MP4');

    // Tampered token rejected (403)
    expect((await request(app).get('/api/v1/assets/local/bad.token')).status).toBe(403);

    // Download endpoint returns attachment signed URL without Instagram
    const dlRes = await alice.agent.get(`/api/v1/projects/${projectId}/videos/${videoId}/download`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.body.data.filename).toBe('binary-search-reel-v1.mp4');

    // Approve validated video version
    const approveRes = await alice.agent
      .post(`/api/v1/projects/${projectId}/videos/${videoId}/approval`)
      .send({ approved: true });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe(VideoStatus.APPROVED);

    // Delete underlying file -> access & download mark asset MISSING and return 409
    await fs.unlink(dest);
    const missingRes = await alice.agent.get(`/api/v1/assets/${videoAssetId}/access`);
    expect(missingRes.status).toBe(409);
    const refreshedAsset = await assetsRepo.findById({ ownerId: alice.userId, assetId: videoAssetId });
    expect(refreshedAsset?.status).toBe(AssetStatus.MISSING);
  });

  it('rejects video-version registration on cancelled jobs, blocks approving unvalidated videos, and handles idempotent asset retry without E11000', async () => {
    const alice = await seedAndSignIn(auth, app, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });
    const proj = await alice.agent.post('/api/v1/projects').send({ title: 'Cancel Guard' });
    const projectId = proj.body.data.id as string;
    const jobId = new ObjectId().toHexString();
    const sbId = new ObjectId().toHexString();
    const mp4Bytes = Buffer.from('BYTES-123');
    const sha256 = crypto.createHash('sha256').update(mp4Bytes).digest('hex');
    const key = `owners/${alice.userId}/projects/${projectId}/jobs/${jobId}/video.mp4`;

    // 1. Cancelled job rejects artifact registration (409)
    store.set('generationJobs', [
      {
        _id: new ObjectId(jobId),
        ownerId: new ObjectId(alice.userId),
        projectId: new ObjectId(projectId),
        storyboardVersionId: new ObjectId(sbId),
        storyboardVersion: 1,
        voicePresetId: 'voice_indian_english_male',
        language: 'en',
        status: GenerationJobStatus.CANCEL_REQUESTED,
        cancelRequested: true,
        stage: GenerationStage.RENDERING_VIDEO,
        claimId: 'claim_cancel',
      },
    ]);
    const cancelledReg = await request(app)
      .post(`/api/v1/internal/v1/jobs/${jobId}/video-version`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({
        claimId: 'claim_cancel',
        storageProvider: 'local_dev',
        videoObjectKey: key,
        videoByteLength: mp4Bytes.byteLength,
        videoSha256: sha256,
        durationSeconds: 70,
        width: 1080,
        height: 1920,
        fps: 30,
        videoCodec: 'h264',
        audioCodec: 'aac',
        captionCount: 10,
        outputValidated: true,
        title: 'Cancelled Reel',
      });
    expect(cancelledReg.status).toBe(409);

    // 2. Unvalidated video rejects approval (409)
    const job2Id = new ObjectId().toHexString();
    store.get('generationJobs')!.push({
      _id: new ObjectId(job2Id),
      ownerId: new ObjectId(alice.userId),
      projectId: new ObjectId(projectId),
      storyboardVersionId: new ObjectId(sbId),
      storyboardVersion: 1,
      voicePresetId: 'voice_indian_english_male',
      language: 'en',
      status: GenerationJobStatus.RUNNING,
      cancelRequested: false,
      stage: GenerationStage.VALIDATING_OUTPUT,
      claimId: 'claim_unval',
    });
    const unvalKey = `owners/${alice.userId}/projects/${projectId}/jobs/${job2Id}/video.mp4`;
    const unvalReg = await request(app)
      .post(`/api/v1/internal/v1/jobs/${job2Id}/video-version`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({
        claimId: 'claim_unval',
        storageProvider: 'local_dev',
        videoObjectKey: unvalKey,
        videoByteLength: mp4Bytes.byteLength,
        videoSha256: sha256,
        durationSeconds: 70,
        width: 1080,
        height: 1920,
        fps: 30,
        videoCodec: 'h264',
        audioCodec: 'aac',
        captionCount: 10,
        outputValidated: false,
        title: 'Unvalidated Reel',
      });
    expect(unvalReg.status).toBe(201);
    const approveUnval = await alice.agent
      .post(`/api/v1/projects/${projectId}/videos/${unvalReg.body.data.id}/approval`)
      .send({ approved: true });
    expect(approveUnval.status).toBe(409);

    // 3. Idempotent createAsset handles duplicate E11000 cleanly without throwing
    const baseCol = db.collection('assets');
    const origInsert = baseCol.insertOne.bind(baseCol);
    let throwDupOnce = true;
    const dupDb = {
      collection: (name: string) => {
        const col = db.collection(name);
        if (name !== 'assets') return col;
        return {
          ...col,
          insertOne: async (doc: Doc) => {
            if (throwDupOnce) {
              throwDupOnce = false;
              throw Object.assign(new Error('E11000'), { code: 11000 });
            }
            return origInsert(doc);
          },
        };
      },
    } as unknown as Db;
    const dupRepo = new MongoAssetsRepository(dupDb);
    const existingAsset = await dupRepo.createAsset({
      ownerId: alice.userId,
      projectId,
      videoVersionId: null,
      type: 'FINAL_VIDEO' as never,
      storageProvider: 'local_dev',
      objectKey: unvalKey,
      contentType: 'video/mp4',
      byteLength: mp4Bytes.byteLength,
    });
    expect(existingAsset.objectKey).toBe(unvalKey);
  });
});
