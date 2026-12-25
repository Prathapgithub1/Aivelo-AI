import { ObjectId, type Db } from 'mongodb';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GenerationJobStatus, GenerationStage } from '@aivelo/shared';
import { createApp } from '../src/app.js';
import { parseAllowedEmails } from '../src/config/allowlist.js';
import { createAuthInstance, type AiveloAuth } from '../src/config/auth.js';
import { MongoGenerationRepository } from '../src/modules/generation/index.js';
import { IdempotencyService } from '../src/modules/idempotency/index.js';
import { MongoProjectsRepository } from '../src/modules/projects/index.js';
import { MongoStoryboardsRepository } from '../src/modules/storyboards/index.js';

type Doc = Record<string, unknown>;

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined && b === null) return true;
  if (a instanceof ObjectId && b instanceof ObjectId) return a.equals(b);
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return false;
}

function matchesFilter(doc: Doc, filter: Doc): boolean {
  for (const [key, value] of Object.entries(filter)) {
    if (key === '$or' && Array.isArray(value)) {
      if (!value.some((sub) => matchesFilter(doc, sub as Doc))) return false;
      continue;
    }
    if (key === '$expr' && value && typeof value === 'object') {
      const expr = value as Record<string, unknown>;
      const resolveOperand = (op: unknown): number => {
        if (typeof op === 'string' && op.startsWith('$')) {
          return Number(doc[op.slice(1)] ?? 0);
        }
        return Number(op);
      };
      if ('$lt' in expr && Array.isArray(expr.$lt)) {
        if (!(resolveOperand(expr.$lt[0]) < resolveOperand(expr.$lt[1]))) return false;
        continue;
      }
      if ('$gte' in expr && Array.isArray(expr.$gte)) {
        if (!(resolveOperand(expr.$gte[0]) >= resolveOperand(expr.$gte[1]))) return false;
        continue;
      }
      continue;
    }
    const actual = doc[key];
    if (value && typeof value === 'object' && !(value instanceof Date) && !(value instanceof ObjectId)) {
      const ops = value as Record<string, unknown>;
      if ('$in' in ops && Array.isArray(ops.$in)) {
        if (!ops.$in.some((item) => valuesEqual(actual, item))) return false;
        continue;
      }
      if ('$ne' in ops) {
        if (Array.isArray(actual)) {
          if (actual.some((el) => valuesEqual(el, ops.$ne))) return false;
        } else if (valuesEqual(actual, ops.$ne)) {
          return false;
        }
        continue;
      }
      if ('$lt' in ops) {
        const av = actual instanceof Date ? actual.getTime() : Number(actual);
        const bv = ops.$lt instanceof Date ? ops.$lt.getTime() : Number(ops.$lt);
        if (!(av < bv)) return false;
        continue;
      }
    }
    if (!valuesEqual(actual, value)) return false;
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

  const applyUpdate = (target: Doc, update: { $set?: Doc; $inc?: Doc; $push?: Doc }) => {
    if (update.$set) Object.assign(target, update.$set);
    if (update.$inc) {
      for (const [k, delta] of Object.entries(update.$inc)) {
        target[k] = Number(target[k] ?? 0) + Number(delta);
      }
    }
    if (update.$push) {
      for (const [k, val] of Object.entries(update.$push)) {
        const arr = Array.isArray(target[k]) ? [...(target[k] as unknown[])] : [];
        arr.push(val);
        target[k] = arr;
      }
    }
  };

  const db = {
    collection: (name: string) => ({
      createIndex: async () => 'idx',
      findOne: async (filter: Doc = {}) => {
        const hit = getDocs(name).find((d) => matchesFilter(d, filter));
        return hit ? { ...hit } : null;
      },
      find: (filter: Doc = {}) => makeCursor(getDocs(name).filter((d) => matchesFilter(d, filter))),
      insertOne: async (doc: Doc) => {
        const _id = doc._id ?? new ObjectId();
        getDocs(name).push({ ...doc, _id });
        return { insertedId: _id };
      },
      updateOne: async (filter: Doc, update: { $set?: Doc; $inc?: Doc; $push?: Doc }) => {
        const target = getDocs(name).find((d) => matchesFilter(d, filter));
        if (!target) return { matchedCount: 0, modifiedCount: 0 };
        applyUpdate(target, update);
        return { matchedCount: 1, modifiedCount: 1 };
      },
      findOneAndUpdate: async (
        filter: Doc,
        update: { $set?: Doc; $inc?: Doc; $push?: Doc },
        opts?: { sort?: Record<string, 1 | -1> },
      ) => {
        const matched = getDocs(name).filter((d) => matchesFilter(d, filter));
        if (matched.length === 0) return null;
        if (opts?.sort) {
          matched.sort((a, b) => {
            for (const [k, dir] of Object.entries(opts.sort!)) {
              const av = a[k] instanceof Date ? (a[k] as Date).getTime() : Number(a[k] ?? 0);
              const bv = b[k] instanceof Date ? (b[k] as Date).getTime() : Number(b[k] ?? 0);
              if (av < bv) return -1 * dir;
              if (av > bv) return 1 * dir;
            }
            return 0;
          });
        }
        const target = matched[0]!;
        applyUpdate(target, update);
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

describe('Feature 10 — Durable Generation Jobs, Leases, Cancel, Retry & Worker Events', () => {
  let db: Db;
  let store: Map<string, Doc[]>;
  let auth: AiveloAuth;
  let projectsRepo: MongoProjectsRepository;
  let storyboardsRepo: MongoStoryboardsRepository;
  let generationRepo: MongoGenerationRepository;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    ({ db, store } = createInMemoryMongoDb());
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
    projectsRepo = new MongoProjectsRepository(db);
    storyboardsRepo = new MongoStoryboardsRepository(db);
    generationRepo = new MongoGenerationRepository(db);
    app = createApp({
      auth,
      allowedEmails,
      allowedOrigins: ['http://localhost:3000'],
      projectsRepository: projectsRepo,
      storyboardsRepository: storyboardsRepo,
      generationRepository: generationRepo,
      idempotencyService: new IdempotencyService(db),
      workerServiceSecret: WORKER_SECRET,
      recordEvent: vi.fn(async () => undefined),
    });
  });

  async function seedApprovedStoryboard(userId: string, projectId: string) {
    const version = await storyboardsRepo.createVersion({
      ownerId: userId,
      projectId,
      title: 'Binary Search',
      audience: 'Beginners',
      learningObjective: 'Understand binary search',
      voicePresetId: 'voice_indian_english_male',
      language: 'en',
      scenes: [
        {
          sceneId: 's1',
          order: 1,
          heading: 'Intro',
          narration: 'Hello',
          estimatedDurationSeconds: 10,
          visual: { pattern: 'TITLE_HOOK', description: 'Title', parameters: {} },
          animationCues: ['Fade in'],
        },
        {
          sceneId: 's2',
          order: 2,
          heading: 'Steps',
          narration: 'Split in half',
          estimatedDurationSeconds: 15,
          visual: { pattern: 'STEP_SEQUENCE', description: 'Steps', parameters: {} },
          animationCues: ['Slide'],
        },
        {
          sceneId: 's3',
          order: 3,
          heading: 'Compare',
          narration: 'Faster than linear',
          estimatedDurationSeconds: 15,
          visual: { pattern: 'COMPARISON', description: 'Compare', parameters: {} },
          animationCues: ['Highlight'],
        },
        {
          sceneId: 's4',
          order: 4,
          heading: 'Takeaway',
          narration: 'O(log n)',
          estimatedDurationSeconds: 20,
          visual: { pattern: 'TAKEAWAY', description: 'Takeaway', parameters: {} },
          animationCues: ['Pulse'],
        },
      ],
      changeSummary: 'Initial',
      model: 'gemini-3.5-flash-lite',
    });
    await storyboardsRepo.approveVersion({
      ownerId: userId,
      projectId,
      versionId: version.id,
      expectedRevision: 1,
    });
    return version;
  }

  it('requires authentication and Idempotency-Key, and rejects unapproved storyboards', async () => {
    const pid = new ObjectId().toHexString();
    expect((await request(app).post(`/api/v1/projects/${pid}/generation-jobs`).send({})).status).toBe(401);

    const { agent, userId } = await seedAndSignIn(auth, app, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });
    const proj = await agent.post('/api/v1/projects').send({ title: 'Test' });
    const projectId = proj.body.data.id as string;

    const draftSb = await storyboardsRepo.createVersion({
      ownerId: userId,
      projectId,
      title: 'Draft',
      audience: 'All',
      learningObjective: 'Learn',
      voicePresetId: 'voice_indian_english_male',
      language: 'en',
      scenes: [],
      changeSummary: 'Draft',
      model: null,
    });

    // Missing Idempotency-Key -> 400
    expect(
      (
        await agent
          .post(`/api/v1/projects/${projectId}/generation-jobs`)
          .send({ storyboardVersionId: draftSb.id })
      ).status,
    ).toBe(400);

    // Unapproved storyboard -> 409 CONFLICT
    expect(
      (
        await agent
          .post(`/api/v1/projects/${projectId}/generation-jobs`)
          .set('Idempotency-Key', 'idem-unapproved')
          .send({ storyboardVersionId: draftSb.id })
      ).status,
    ).toBe(409);
  });

  it('enforces 1 active job per project, idempotent replay, worker claim, replay-safe events, and SUCCEEDED', async () => {
    const { agent, userId } = await seedAndSignIn(auth, app, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });
    const proj = await agent.post('/api/v1/projects').send({ title: 'Binary Search' });
    const projectId = proj.body.data.id as string;
    const approvedSb = await seedApprovedStoryboard(userId, projectId);

    // Start job (202)
    const startRes = await agent
      .post(`/api/v1/projects/${projectId}/generation-jobs`)
      .set('Idempotency-Key', 'idem-gen-1')
      .send({ storyboardVersionId: approvedSb.id });
    expect(startRes.status).toBe(202);
    expect(startRes.body.data.status).toBe(GenerationJobStatus.QUEUED);
    expect(startRes.body.data.progressPercent).toBeNull();
    const jobId = startRes.body.data.id as string;

    // Replay same Idempotency-Key returns same job
    const replayRes = await agent
      .post(`/api/v1/projects/${projectId}/generation-jobs`)
      .set('Idempotency-Key', 'idem-gen-1')
      .send({ storyboardVersionId: approvedSb.id });
    expect(replayRes.status).toBe(202);
    expect(replayRes.body.data.id).toBe(jobId);

    // Second concurrent job with DIFFERENT Idempotency-Key is blocked with 409 CONFLICT
    const duplicateActive = await agent
      .post(`/api/v1/projects/${projectId}/generation-jobs`)
      .set('Idempotency-Key', 'idem-gen-2')
      .send({ storyboardVersionId: approvedSb.id });
    expect(duplicateActive.status).toBe(409);

    // Worker claims job
    const claimed = await generationRepo.claimNextJob({ workerId: 'worker-1' });
    expect(claimed).not.toBeNull();
    expect(claimed!.job.status).toBe(GenerationJobStatus.RUNNING);

    // Unauthenticated worker callback rejected (401)
    expect(
      (
        await request(app)
          .post(`/api/v1/internal/v1/jobs/${jobId}/events`)
          .send({ eventId: 'e1', claimId: claimed!.claimId, eventType: 'HEARTBEAT' })
      ).status,
    ).toBe(401);

    // Authenticated worker completes stage + succeeds (replay-safe)
    const stageDone = await request(app)
      .post(`/api/v1/internal/v1/jobs/${jobId}/events`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({
        eventId: 'evt-stage-1',
        claimId: claimed!.claimId,
        eventType: 'STAGE_COMPLETED',
        stage: GenerationStage.PREPARING_SCENES,
      });
    expect(stageDone.status).toBe(202);
    expect(stageDone.body.data.completedStages).toContain(GenerationStage.PREPARING_SCENES);

    // Replaying identical eventId is tolerated cleanly
    const replayEvt = await request(app)
      .post(`/api/v1/internal/v1/jobs/${jobId}/events`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({
        eventId: 'evt-stage-1',
        claimId: claimed!.claimId,
        eventType: 'STAGE_COMPLETED',
        stage: GenerationStage.PREPARING_SCENES,
      });
    expect(replayEvt.status).toBe(202);

    const succeedEvt = await request(app)
      .post(`/api/v1/internal/v1/jobs/${jobId}/events`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({
        eventId: 'evt-succeed',
        claimId: claimed!.claimId,
        eventType: 'JOB_SUCCEEDED',
      });
    expect(succeedEvt.status).toBe(202);
    expect(succeedEvt.body.data.status).toBe(GenerationJobStatus.SUCCEEDED);
  });

  it('supports cooperative cancel, stale lease reclaim, safe retry, and two-user isolation', async () => {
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

    const proj = await alice.agent.post('/api/v1/projects').send({ title: 'Cancel & Retry' });
    const projectId = proj.body.data.id as string;
    const approvedSb = await seedApprovedStoryboard(alice.userId, projectId);

    const startRes = await alice.agent
      .post(`/api/v1/projects/${projectId}/generation-jobs`)
      .set('Idempotency-Key', 'idem-cr-1')
      .send({ storyboardVersionId: approvedSb.id });
    const jobId = startRes.body.data.id as string;

    // Cross-user isolation: Bob gets 404 on GET, cancel, retry, and project jobs list
    expect((await bob.agent.get(`/api/v1/generation-jobs/${jobId}`)).status).toBe(404);
    expect((await bob.agent.post(`/api/v1/generation-jobs/${jobId}/cancel`)).status).toBe(404);
    expect((await bob.agent.post(`/api/v1/generation-jobs/${jobId}/retry`)).status).toBe(404);
    expect((await bob.agent.get(`/api/v1/projects/${projectId}/generation-jobs`)).status).toBe(404);

    // Worker-1 claims job then "crashes" (lease expires)
    const claim1 = await generationRepo.claimNextJob({ workerId: 'worker-dead', leaseDurationMs: 1 });
    expect(claim1!.job.attempt).toBe(1);
    const jobDoc = (store.get('generationJobs') ?? []).find((d) => String(d._id) === jobId)!;
    jobDoc.leaseExpiresAt = new Date(Date.now() - 5000);

    // Worker-2 reclaims expired job with a NEW claimId
    const claim2 = await generationRepo.claimNextJob({ workerId: 'worker-alive' });
    expect(claim2).not.toBeNull();
    expect(claim2!.job.attempt).toBe(2);
    expect(claim2!.claimId).not.toBe(claim1!.claimId);

    // Old dead worker's stale claimId MUST be rejected (409)
    expect(
      (
        await request(app)
          .post(`/api/v1/internal/v1/jobs/${jobId}/events`)
          .set('x-worker-secret', WORKER_SECRET)
          .send({ eventId: 'stale-evt', claimId: claim1!.claimId, eventType: 'HEARTBEAT' })
      ).status,
    ).toBe(409);

    // Alice requests cooperative cancel -> RUNNING transitions to CANCEL_REQUESTED
    const cancelRes = await alice.agent.post(`/api/v1/generation-jobs/${jobId}/cancel`);
    expect(cancelRes.status).toBe(202);
    expect(cancelRes.body.data.status).toBe(GenerationJobStatus.CANCEL_REQUESTED);
    expect(cancelRes.body.data.cancelRequested).toBe(true);

    // Worker-2 acknowledges cancellation -> CANCELLED, releasing activeGenerationJobId
    const cancelledEvt = await request(app)
      .post(`/api/v1/internal/v1/jobs/${jobId}/events`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({ eventId: 'evt-cancelled', claimId: claim2!.claimId, eventType: 'JOB_CANCELLED' });
    expect(cancelledEvt.status).toBe(202);
    expect(cancelledEvt.body.data.status).toBe(GenerationJobStatus.CANCELLED);

    // Start a new job -> simulate retryable failure -> retry creates a new QUEUED job
    const start2 = await alice.agent
      .post(`/api/v1/projects/${projectId}/generation-jobs`)
      .set('Idempotency-Key', 'idem-cr-2')
      .send({ storyboardVersionId: approvedSb.id });
    expect(start2.status).toBe(202);
    const job2Id = start2.body.data.id as string;
    const claim3 = await generationRepo.claimNextJob({ workerId: 'worker-alive' });

    await request(app)
      .post(`/api/v1/internal/v1/jobs/${job2Id}/events`)
      .set('x-worker-secret', WORKER_SECRET)
      .send({
        eventId: 'evt-fail-1',
        claimId: claim3!.claimId,
        eventType: 'JOB_FAILED',
        error: { code: 'PROVIDER_UNAVAILABLE', message: 'Transient outage', retryable: true },
      });

    const retryRes = await alice.agent.post(`/api/v1/generation-jobs/${job2Id}/retry`);
    expect(retryRes.status).toBe(202);
    expect(retryRes.body.data.id).not.toBe(job2Id);
    expect(retryRes.body.data.status).toBe(GenerationJobStatus.QUEUED);
  });

  it('reaps expired jobs at maxAttempts, preserves CANCEL_REQUESTED & startedAt on reclaim, and handles idempotency & retry edge cases', async () => {
    const alice = await seedAndSignIn(auth, app, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });

    const proj = await alice.agent.post('/api/v1/projects').send({ title: 'Edge Cases' });
    const projectId = proj.body.data.id as string;
    const approvedSb = await seedApprovedStoryboard(alice.userId, projectId);

    // 1. Mismatched Idempotency-Key payload -> 409 IDEMPOTENCY_KEY_REUSED
    const start1 = await alice.agent
      .post(`/api/v1/projects/${projectId}/generation-jobs`)
      .set('Idempotency-Key', 'idem-edge-1')
      .send({ storyboardVersionId: approvedSb.id });
    expect(start1.status).toBe(202);
    const job1Id = start1.body.data.id as string;

    const approvedSb2 = await seedApprovedStoryboard(alice.userId, projectId);
    const mismatch = await alice.agent
      .post(`/api/v1/projects/${projectId}/generation-jobs`)
      .set('Idempotency-Key', 'idem-edge-1')
      .send({ storyboardVersionId: approvedSb2.id });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // 2. Reclaiming an expired CANCEL_REQUESTED job keeps CANCEL_REQUESTED status and original startedAt
    const c1 = await generationRepo.claimNextJob({ workerId: 'w-1' });
    expect(c1).not.toBeNull();
    const originalStartedAt = c1!.job.startedAt;
    await alice.agent.post(`/api/v1/generation-jobs/${job1Id}/cancel`);

    const job1Doc = (store.get('generationJobs') ?? []).find((d) => String(d._id) === job1Id)!;
    job1Doc.leaseExpiresAt = new Date(Date.now() - 5000);
    await new Promise((r) => setTimeout(r, 15));

    const c2 = await generationRepo.claimNextJob({ workerId: 'w-2' });
    expect(c2).not.toBeNull();
    expect(c2!.job.status).toBe(GenerationJobStatus.CANCEL_REQUESTED);
    expect(c2!.job.startedAt).toBe(originalStartedAt);
    expect(c2!.job.attempt).toBe(2);

    // 3. Expired job at attempt === maxAttempts is reaped to FAILED and releases project slot
    job1Doc.attempt = 3;
    job1Doc.maxAttempts = 3;
    job1Doc.leaseExpiresAt = new Date(Date.now() - 5000);

    const c3 = await generationRepo.claimNextJob({ workerId: 'w-3' });
    expect(c3).toBeNull();
    const reaped = await generationRepo.findById({ ownerId: alice.userId, jobId: job1Id });
    expect(reaped?.status).toBe(GenerationJobStatus.FAILED);
    expect(reaped?.error?.retryable).toBe(true);

    const refreshedProject = await projectsRepo.findById({ ownerId: alice.userId, projectId });
    expect(refreshedProject?.activeGenerationJobId).toBeNull();
    expect(refreshedProject?.status).toBe('NEEDS_ATTENTION');

    // 4. Non-retryable FAILED job rejects retry with 409 CONFLICT
    job1Doc.error = { code: 'VALIDATION_ERROR', message: 'Bad script', retryable: false };
    expect((await alice.agent.post(`/api/v1/generation-jobs/${job1Id}/retry`)).status).toBe(409);

    // 5. Soft-deleted project returns 404 (not misleading 409) on retryJob
    job1Doc.error = { code: 'PROVIDER_UNAVAILABLE', message: 'Transient', retryable: true };
    await alice.agent.delete(`/api/v1/projects/${projectId}`);
    expect((await alice.agent.post(`/api/v1/generation-jobs/${job1Id}/retry`)).status).toBe(404);
  });

  it('releases idempotency reservation when dispatcher fails and restores project status on insert error', async () => {
    let failDispatchOnce = true;
    const flakyDispatcher = {
      dispatch: vi.fn(async () => {
        if (failDispatchOnce) {
          failDispatchOnce = false;
          throw new Error('Queue offline');
        }
        return { jobId: 'ok', dispatchedAt: new Date().toISOString() };
      }),
    };
    const allowedEmails = parseAllowedEmails('alice@example.com');
    const localApp = createApp({
      auth,
      allowedEmails,
      allowedOrigins: ['http://localhost:3000'],
      projectsRepository: projectsRepo,
      storyboardsRepository: storyboardsRepo,
      generationRepository: generationRepo,
      idempotencyService: new IdempotencyService(db),
      jobDispatcher: flakyDispatcher,
      workerServiceSecret: WORKER_SECRET,
      recordEvent: vi.fn(async () => undefined),
    });

    const alice = await seedAndSignIn(auth, localApp, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });
    const proj = await alice.agent.post('/api/v1/projects').send({ title: 'Rollback Test' });
    const projectId = proj.body.data.id as string;
    const approvedSb = await seedApprovedStoryboard(alice.userId, projectId);

    // If createJob throws before idemService.complete(), the idempotency reservation is released
    // so retrying with the same Idempotency-Key succeeds instead of staying poisoned.
    const failingGenRepo = {
      ...generationRepo,
      findById: generationRepo.findById.bind(generationRepo),
      createJob: vi.fn().mockRejectedValueOnce(new Error('DB write hiccup')),
    };
    const failingApp = createApp({
      auth,
      allowedEmails,
      allowedOrigins: ['http://localhost:3000'],
      projectsRepository: projectsRepo,
      storyboardsRepository: storyboardsRepo,
      generationRepository: failingGenRepo as unknown as MongoGenerationRepository,
      idempotencyService: new IdempotencyService(db),
      jobDispatcher: flakyDispatcher,
      workerServiceSecret: WORKER_SECRET,
      recordEvent: vi.fn(async () => undefined),
    });
    const aliceOnFailing = request.agent(failingApp);
    const loginRes = await aliceOnFailing
      .post('/api/auth/sign-in/email')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'alice@example.com', password: 'AlicePassword!1' });
    expect(loginRes.status).toBe(200);

    const resFail = await aliceOnFailing
      .post(`/api/v1/projects/${projectId}/generation-jobs`)
      .set('Idempotency-Key', 'idem-release-gen')
      .send({ storyboardVersionId: approvedSb.id });
    expect(resFail.status).toBe(500);

    // Same Idempotency-Key succeeds after release (dispatch also succeeds on retry)
    failDispatchOnce = false;
    const resRetry = await alice.agent
      .post(`/api/v1/projects/${projectId}/generation-jobs`)
      .set('Idempotency-Key', 'idem-release-gen')
      .send({ storyboardVersionId: approvedSb.id });
    expect(resRetry.status).toBe(202);

    const proj2 = await alice.agent.post('/api/v1/projects').send({ title: 'Insert Rollback Test' });
    const projectId2 = proj2.body.data.id as string;
    const approvedSb2 = await seedApprovedStoryboard(alice.userId, projectId2);

    // Simulate createJob insert failure -> project.status MUST roll back to DRAFT (not stuck at GENERATING)
    const jobsCol = db.collection('generationJobs');
    const origInsert = jobsCol.insertOne.bind(jobsCol);
    let failInsertOnce = true;
    const rollbackDb = {
      ...db,
      collection: (name: string) => {
        const col = db.collection(name);
        if (name !== 'generationJobs') return col;
        return {
          ...col,
          insertOne: async (doc: Doc) => {
            if (failInsertOnce) {
              failInsertOnce = false;
              throw new Error('Transient insert failure');
            }
            return origInsert(doc);
          },
        };
      },
    } as unknown as Db;

    const rollbackRepo = new MongoGenerationRepository(rollbackDb);
    await expect(
      rollbackRepo.createJob({
        ownerId: alice.userId,
        projectId: projectId2,
        storyboardVersionId: approvedSb2.id,
        storyboardVersion: 1,
        voicePresetId: 'voice_indian_english_male',
        language: 'en',
      }),
    ).rejects.toThrow('Transient insert failure');

    const afterRollback = await projectsRepo.findById({ ownerId: alice.userId, projectId: projectId2 });
    expect(afterRollback?.activeGenerationJobId).toBeNull();
    expect(afterRollback?.status).toBe('DRAFT');
  });
});
