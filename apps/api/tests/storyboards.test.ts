import { ObjectId, type Db } from 'mongodb';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoryboardContentDto } from '@aivelo/shared';
import { createApp } from '../src/app.js';
import { parseAllowedEmails } from '../src/config/allowlist.js';
import { createAuthInstance, type AiveloAuth } from '../src/config/auth.js';
import { IdempotencyService } from '../src/modules/idempotency/index.js';
import { MongoOperationsRepository } from '../src/modules/operations/index.js';
import { MongoProjectsRepository } from '../src/modules/projects/index.js';
import {
  normalizeStoryboardScenes,
  sanitizeVisualParameters,
  type GeminiProvider,
} from '../src/modules/providers/gemini/index.js';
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
  for (const [k, v] of Object.entries(filter)) {
    if (k === '$or' && Array.isArray(v)) {
      if (!v.some((sub) => matchesFilter(doc, sub as Doc))) return false;
      continue;
    }
    if (!valuesEqual(doc[k], v)) return false;
  }
  return true;
}

function createInMemoryMongoDb(): Db {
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
          for (const [key, dir] of Object.entries(spec)) {
            const av = a[key] instanceof Date ? (a[key] as Date).getTime() : a[key];
            const bv = b[key] instanceof Date ? (b[key] as Date).getTime() : b[key];
            if ((av as number) < (bv as number)) return -1 * dir;
            if ((av as number) > (bv as number)) return 1 * dir;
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

  return {
    collection: (name: string) => ({
      createIndex: async () => 'idx',
      findOne: async (filter: Doc, opts?: { sort?: Record<string, 1 | -1> }) => {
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
}

const SAMPLE_STORYBOARD: StoryboardContentDto = {
  title: 'How Does Your Brain Store Memories?',
  learningObjective: 'Understand how the brain encodes, stores, and retrieves information.',
  scenes: [
    {
      sceneId: 'scene_01',
      order: 1,
      heading: 'The Mystery of Memory',
      narration: 'Have you ever wondered how your brain remembers a name or a favorite song?',
      estimatedDurationSeconds: 10,
      visual: { pattern: 'TITLE_HOOK', description: 'Brain illustration with memory icons.', parameters: {} },
      animationCues: ['Icons fade in one by one.'],
    },
    {
      sceneId: 'scene_02',
      order: 2,
      heading: 'Meet Your Neurons',
      narration: 'Billions of nerve cells called neurons communicate through tiny synapses.',
      estimatedDurationSeconds: 12,
      visual: { pattern: 'LABELED_DIAGRAM', description: 'Neuron diagram with labeled parts.', parameters: {} },
      animationCues: ['Signal travels down the axon.'],
    },
    {
      sceneId: 'scene_03',
      order: 3,
      heading: 'Creating a Memory',
      narration: 'When you learn something new, neurons fire together and strengthen links.',
      estimatedDurationSeconds: 12,
      visual: { pattern: 'PROCESS_FLOW', description: 'Three-step encoding flow.', parameters: {} },
      animationCues: ['Steps light up left to right.'],
    },
    {
      sceneId: 'scene_04',
      order: 4,
      heading: 'Short-Term vs Long-Term',
      narration: 'Short-term memories are fragile, while sleep helps lock in long-term storage.',
      estimatedDurationSeconds: 14,
      visual: { pattern: 'COMPARISON', description: 'Side-by-side memory comparison.', parameters: {} },
      animationCues: ['Arrow slides from temporary to stable.'],
    },
    {
      sceneId: 'scene_05',
      order: 5,
      heading: 'The Big Takeaway',
      narration: 'Every time you recall a memory, your brain subtly reshapes the network.',
      estimatedDurationSeconds: 14,
      visual: { pattern: 'TAKEAWAY', description: 'Connected neural network takeaway.', parameters: {} },
      animationCues: ['Nodes pulse gently together.'],
    },
  ],
};

const TEST_SECRET = 'test-secret-key-at-least-32-chars-long-0123456789';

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
  return agent;
}

async function waitForOp(agent: ReturnType<typeof request.agent>, opId: string) {
  for (let i = 0; i < 40; i += 1) {
    const res = await agent.get(`/api/v1/operations/${opId}`);
    if (res.status === 200 && ['SUCCEEDED', 'FAILED'].includes(res.body.data.status)) return res;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('Operation timed out');
}

describe('Feature 09 — Storyboards API (generation, draft edits, revisions, immutability)', () => {
  let db: Db;
  let auth: AiveloAuth;
  let geminiMock: GeminiProvider;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = createInMemoryMongoDb();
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
    geminiMock = {
      generateBrainstormSuggestions: vi.fn(),
      generateStoryboard: vi.fn(async () => ({
        storyboard: SAMPLE_STORYBOARD,
        model: 'gemini-3.5-flash-lite',
      })),
      reviseStoryboard: vi.fn(async () => ({
        storyboard: {
          ...SAMPLE_STORYBOARD,
          title: 'How Your Brain Actually Stores Memories',
        },
        changeSummary: 'Simplified hook for beginners',
        model: 'gemini-3.5-flash-lite',
      })),
    };
    app = createApp({
      auth,
      allowedEmails,
      allowedOrigins: ['http://localhost:3000'],
      projectsRepository: new MongoProjectsRepository(db),
      storyboardsRepository: new MongoStoryboardsRepository(db),
      operationsRepository: new MongoOperationsRepository(db),
      idempotencyService: new IdempotencyService(db),
      geminiProvider: geminiMock,
      recordEvent: vi.fn(async () => undefined),
    });
  });

  it('rejects unauthenticated requests on all storyboard endpoints', async () => {
    const pid = new ObjectId().toHexString();
    const vid = new ObjectId().toHexString();
    expect((await request(app).post(`/api/v1/projects/${pid}/storyboards`).send({})).status).toBe(401);
    expect((await request(app).get(`/api/v1/projects/${pid}/storyboards`)).status).toBe(401);
    expect((await request(app).get(`/api/v1/projects/${pid}/storyboards/${vid}`)).status).toBe(401);
    expect((await request(app).patch(`/api/v1/projects/${pid}/storyboards/${vid}/draft`).send({})).status).toBe(401);
    expect((await request(app).post(`/api/v1/projects/${pid}/storyboards/${vid}/revisions`).send({})).status).toBe(401);
    expect((await request(app).post(`/api/v1/projects/${pid}/storyboards/${vid}/approval`).send({})).status).toBe(401);
  });

  it('generates v1 idempotently, edits draft with optimistic locking, approves immutably, and creates v2 on revision', async () => {
    const alice = await seedAndSignIn(auth, app, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });

    const proj = await alice.post('/api/v1/projects').send({ title: 'Memory Video' });
    const projectId = proj.body.data.id as string;

    // 1. Create storyboard (202) with Idempotency-Key
    const createPayload = {
      topic: 'How does the human brain store memories?',
      audienceContext: 'Beginners',
      voicePresetId: 'voice_indian_english_female',
    };
    const start1 = await alice
      .post(`/api/v1/projects/${projectId}/storyboards`)
      .set('Idempotency-Key', 'idem-sb-1')
      .send(createPayload);
    expect(start1.status).toBe(202);
    const opId = start1.body.data.id as string;

    // Replay same Idempotency-Key returns same operation without re-running Gemini
    const replay = await alice
      .post(`/api/v1/projects/${projectId}/storyboards`)
      .set('Idempotency-Key', 'idem-sb-1')
      .send(createPayload);
    expect(replay.status).toBe(202);
    expect(replay.body.data.id).toBe(opId);

    const finished1 = await waitForOp(alice, opId);
    expect(finished1.body.data.status).toBe('SUCCEEDED');
    const v1Id = finished1.body.data.result.storyboardVersionId as string;

    // 2. Patch draft v1 (revision 1 -> 2)
    const patchOk = await alice
      .patch(`/api/v1/projects/${projectId}/storyboards/${v1Id}/draft`)
      .send({ expectedRevision: 1, title: 'Updated Memory Storyboard' });
    expect(patchOk.status).toBe(200);
    expect(patchOk.body.data.revision).toBe(2);
    expect(patchOk.body.data.title).toBe('Updated Memory Storyboard');

    // Stale revision returns 409 CONFLICT
    const patchStale = await alice
      .patch(`/api/v1/projects/${projectId}/storyboards/${v1Id}/draft`)
      .send({ expectedRevision: 1, title: 'Stale Edit' });
    expect(patchStale.status).toBe(409);

    // 3. Approve v1 (immutable lock)
    const approveRes = await alice
      .post(`/api/v1/projects/${projectId}/storyboards/${v1Id}/approval`)
      .send({ approved: true, expectedRevision: 2 });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('APPROVED');

    // Editing approved v1 MUST return 409 CONFLICT
    const editApproved = await alice
      .patch(`/api/v1/projects/${projectId}/storyboards/${v1Id}/draft`)
      .send({ expectedRevision: 2, title: 'Mutate Approved' });
    expect(editApproved.status).toBe(409);
    expect(editApproved.body.error.code).toBe('CONFLICT');

    // 4. Revision creates NEW DRAFT v2 without mutating v1
    const revStart = await alice
      .post(`/api/v1/projects/${projectId}/storyboards/${v1Id}/revisions`)
      .send({ request: 'Simplify for beginners', sceneId: 'scene_01' });
    expect(revStart.status).toBe(202);
    const revDone = await waitForOp(alice, revStart.body.data.id as string);
    expect(revDone.body.data.status).toBe('SUCCEEDED');
    expect(revDone.body.data.result.version).toBe(2);

    const listRes = await alice.get(`/api/v1/projects/${projectId}/storyboards`);
    expect(listRes.body.data).toHaveLength(2);
    const v1Check = await alice.get(`/api/v1/projects/${projectId}/storyboards/${v1Id}`);
    expect(v1Check.body.data.status).toBe('APPROVED');
    expect(v1Check.body.data.title).toBe('Updated Memory Storyboard');
  });

  it('strictly isolates storyboard versions between users (404 RESOURCE_NOT_FOUND)', async () => {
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

    const proj = await alice.post('/api/v1/projects').send({ title: "Alice's Private Story" });
    const projectId = proj.body.data.id as string;
    const start = await alice
      .post(`/api/v1/projects/${projectId}/storyboards`)
      .send({ topic: 'Black holes', voicePresetId: 'voice_indian_english_male' });
    const done = await waitForOp(alice, start.body.data.id as string);
    const v1Id = done.body.data.result.storyboardVersionId as string;

    expect((await bob.get(`/api/v1/projects/${projectId}/storyboards`)).status).toBe(404);
    expect((await bob.get(`/api/v1/projects/${projectId}/storyboards/${v1Id}`)).status).toBe(404);
    expect(
      (
        await bob
          .patch(`/api/v1/projects/${projectId}/storyboards/${v1Id}/draft`)
          .send({ expectedRevision: 1, title: 'Hijack' })
      ).status,
    ).toBe(404);
    expect(
      (
        await bob
          .post(`/api/v1/projects/${projectId}/storyboards/${v1Id}/approval`)
          .send({ approved: true, expectedRevision: 1 })
      ).status,
    ).toBe(404);
  });

  it('returns 409 IDEMPOTENCY_KEY_REUSED on mismatched payload, validates sceneId, and rejects stale approval revision', async () => {
    const alice = await seedAndSignIn(auth, app, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });

    const proj = await alice.post('/api/v1/projects').send({ title: 'Memory Lab' });
    const projectId = proj.body.data.id as string;

    const first = await alice
      .post(`/api/v1/projects/${projectId}/storyboards`)
      .set('Idempotency-Key', 'idem-mismatch-1')
      .send({ topic: 'Memory basics', voicePresetId: 'voice_indian_english_male' });
    expect(first.status).toBe(202);

    const mismatched = await alice
      .post(`/api/v1/projects/${projectId}/storyboards`)
      .set('Idempotency-Key', 'idem-mismatch-1')
      .send({ topic: 'Different topic', voicePresetId: 'voice_indian_english_male' });
    expect(mismatched.status).toBe(409);
    expect(mismatched.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const done = await waitForOp(alice, first.body.data.id as string);
    const v1Id = done.body.data.result.storyboardVersionId as string;

    // Invalid sceneId on revision returns 400
    const badScene = await alice
      .post(`/api/v1/projects/${projectId}/storyboards/${v1Id}/revisions`)
      .send({ request: 'Tighten hook', sceneId: 'scene_does_not_exist' });
    expect(badScene.status).toBe(400);
    expect(badScene.body.error.code).toBe('VALIDATION_ERROR');

    // Update draft scenes recalculates totalWords & estimatedDurationSeconds
    const updatedScenes = SAMPLE_STORYBOARD.scenes.map((s, idx) =>
      idx === 0
        ? { ...s, narration: 'One two three four five six', estimatedDurationSeconds: 20 }
        : s,
    );
    const patched = await alice
      .patch(`/api/v1/projects/${projectId}/storyboards/${v1Id}/draft`)
      .send({ expectedRevision: 1, scenes: updatedScenes });
    expect(patched.status).toBe(200);
    expect(patched.body.data.revision).toBe(2);
    expect(patched.body.data.estimatedDurationSeconds).toBe(
      20 + 12 + 12 + 14 + 14,
    );
    const expectedWords = updatedScenes.reduce(
      (sum, s) => sum + s.narration.trim().split(/\s+/).filter(Boolean).length,
      0,
    );
    expect(patched.body.data.totalWords).toBe(expectedWords);

    // Approval with stale expectedRevision returns 409 CONFLICT
    const staleApprove = await alice
      .post(`/api/v1/projects/${projectId}/storyboards/${v1Id}/approval`)
      .send({ approved: true, expectedRevision: 1 });
    expect(staleApprove.status).toBe(409);
    expect(staleApprove.body.error.code).toBe('CONFLICT');

    // Approval without expectedRevision fails validation (400)
    const missingRevApprove = await alice
      .post(`/api/v1/projects/${projectId}/storyboards/${v1Id}/approval`)
      .send({ approved: true });
    expect(missingRevApprove.status).toBe(400);
  });

  it('retries createVersion on Mongo E11000 duplicate key collision', async () => {
    const repo = new MongoStoryboardsRepository(db);
    const ownerId = new ObjectId().toHexString();
    const projectId = new ObjectId().toHexString();

    const baseCol = db.collection('storyboardVersions');
    let insertCalls = 0;
    const origInsertOne = baseCol.insertOne.bind(baseCol);
    const flakyDb = {
      collection: (name: string) => {
        if (name !== 'storyboardVersions') return db.collection(name);
        return {
          ...baseCol,
          findOne: baseCol.findOne.bind(baseCol),
          insertOne: async (doc: Doc) => {
            insertCalls += 1;
            if (insertCalls === 1) {
              // Simulate a concurrent writer committing version 1 first.
              await origInsertOne({ ...doc, _id: new ObjectId(), version: 1 });
              throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
            }
            return origInsertOne(doc);
          },
        };
      },
    } as unknown as Db;

    const flakyRepo = new MongoStoryboardsRepository(flakyDb);
    const created = await flakyRepo.createVersion({
      ownerId,
      projectId,
      title: 'Concurrent Draft',
      audience: 'Beginners',
      learningObjective: 'Test concurrency.',
      voicePresetId: 'voice_indian_english_male',
      language: 'en',
      scenes: SAMPLE_STORYBOARD.scenes,
      changeSummary: 'Created after retry',
      model: 'gemini-3.5-flash-lite',
    });

    expect(insertCalls).toBe(2);
    expect(created.version).toBe(2);
    expect((await repo.listByProject({ ownerId, projectId })).length).toBe(2);
  });

  it('marks operation FAILED with discarded event when project is soft-deleted during generation', async () => {
    const recordEvent = vi.fn(async () => undefined);
    let releaseGemini: (() => void) | null = null;
    const slowGemini: GeminiProvider = {
      generateBrainstormSuggestions: vi.fn(),
      generateStoryboard: vi.fn(
        () =>
          new Promise((resolve) => {
            releaseGemini = () =>
              resolve({ storyboard: SAMPLE_STORYBOARD, model: 'gemini-3.5-flash-lite' });
          }),
      ),
      reviseStoryboard: vi.fn(),
    };

    const allowedEmails = parseAllowedEmails('alice@example.com');
    const localApp = createApp({
      auth,
      allowedEmails,
      allowedOrigins: ['http://localhost:3000'],
      projectsRepository: new MongoProjectsRepository(db),
      storyboardsRepository: new MongoStoryboardsRepository(db),
      operationsRepository: new MongoOperationsRepository(db),
      idempotencyService: new IdempotencyService(db),
      geminiProvider: slowGemini,
      recordEvent,
    });

    const alice = await seedAndSignIn(auth, localApp, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });
    const proj = await alice.post('/api/v1/projects').send({ title: 'To Be Deleted' });
    const projectId = proj.body.data.id as string;

    const start = await alice
      .post(`/api/v1/projects/${projectId}/storyboards`)
      .send({ topic: 'Ephemeral topic', voicePresetId: 'voice_indian_english_male' });
    expect(start.status).toBe(202);
    const opId = start.body.data.id as string;

    // Wait briefly until slowGemini starts, then soft-delete project before resolving.
    await new Promise((r) => setTimeout(r, 20));
    await alice.delete(`/api/v1/projects/${projectId}`);
    releaseGemini?.();

    const done = await waitForOp(alice, opId);
    expect(done.body.data.status).toBe('FAILED');
    expect(done.body.data.error.code).toBe('RESOURCE_NOT_FOUND');
    expect(recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'STORYBOARD_CREATE_DISCARDED_PROJECT_DELETED' }),
    );
  });

  it('releases idempotency reservation when operation creation throws and logs failure events on Gemini error', async () => {
    const recordEvent = vi.fn(async () => undefined);
    const opsRepo = new MongoOperationsRepository(db);
    let failOnce = true;
    const origCreate = opsRepo.create.bind(opsRepo);
    const flakyOpsRepo = {
      ...opsRepo,
      findById: opsRepo.findById.bind(opsRepo),
      markRunning: opsRepo.markRunning.bind(opsRepo),
      markSucceeded: opsRepo.markSucceeded.bind(opsRepo),
      markFailed: opsRepo.markFailed.bind(opsRepo),
      create: async (params: Parameters<typeof opsRepo.create>[0]) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('Transient DB error');
        }
        return origCreate(params);
      },
    } as typeof opsRepo;

    const failingGemini: GeminiProvider = {
      generateBrainstormSuggestions: vi.fn(),
      generateStoryboard: vi.fn(async () => {
        throw new Error('Provider exploded');
      }),
      reviseStoryboard: vi.fn(),
    };

    const allowedEmails = parseAllowedEmails('alice@example.com');
    const localApp = createApp({
      auth,
      allowedEmails,
      allowedOrigins: ['http://localhost:3000'],
      projectsRepository: new MongoProjectsRepository(db),
      storyboardsRepository: new MongoStoryboardsRepository(db),
      operationsRepository: flakyOpsRepo,
      idempotencyService: new IdempotencyService(db),
      geminiProvider: failingGemini,
      recordEvent,
    });

    const alice = await seedAndSignIn(auth, localApp, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });
    const proj = await alice.post('/api/v1/projects').send({ title: 'Retry Test' });
    const projectId = proj.body.data.id as string;
    const payload = { topic: 'Fault tolerance', voicePresetId: 'voice_indian_english_male' };

    const firstAttempt = await alice
      .post(`/api/v1/projects/${projectId}/storyboards`)
      .set('Idempotency-Key', 'idem-release-1')
      .send(payload);
    expect(firstAttempt.status).toBe(500);

    // Same Idempotency-Key MUST work after release instead of being poisoned
    const secondAttempt = await alice
      .post(`/api/v1/projects/${projectId}/storyboards`)
      .set('Idempotency-Key', 'idem-release-1')
      .send(payload);
    expect(secondAttempt.status).toBe(202);

    const done = await waitForOp(alice, secondAttempt.body.data.id as string);
    expect(done.body.data.status).toBe('FAILED');
    expect(recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'STORYBOARD_CREATE_FAILED' }),
    );
  });

  it('preserves structured visual parameters past 120 chars and strips stale cross-pattern keys', () => {
    const longNodes =
      'Receive HTTP Request from Client | Validate JWT Session Token | Query MongoDB Atlas Collection | Serialize JSON Response Payload';
    expect(longNodes.length).toBeGreaterThan(120);

    const sanitized = sanitizeVisualParameters(
      {
        diagramType: 'architecture',
        centerNode: 'API Gateway',
        nodes: longNodes,
        connections: 'HTTPS | Auth | Query | JSON',
        highlightLabel: 'End-to-end request flow',
        leftLabel: 'Old Comparison A',
        rightLabel: 'Old Comparison B',
        chartLabels: 'A|B',
        chartValues: '10|20',
      },
      'LABELED_DIAGRAM',
    );

    expect(sanitized.diagramType).toBe('architecture');
    expect(sanitized.centerNode).toBe('API Gateway');
    expect(sanitized.nodes).toBe(longNodes);
    expect(sanitized.connections).toBe('HTTPS | Auth | Query | JSON');
    expect(sanitized.highlightLabel).toBe('End-to-end request flow');
    expect(sanitized.leftLabel).toBeUndefined();
    expect(sanitized.rightLabel).toBeUndefined();
    expect(sanitized.chartLabels).toBeUndefined();
    expect(sanitized.chartValues).toBeUndefined();

    const normalized = normalizeStoryboardScenes({
      scenes: [
        {
          sceneId: 'scene_01',
          order: 1,
          heading: 'Revised Flow',
          narration: 'Step by step flow.',
          estimatedDurationSeconds: 10,
          visual: {
            pattern: 'PROCESS_FLOW',
            description: 'Flow description',
            parameters: {
              nodes: 'Start | Middle | End',
              connections: 'next | finish',
              leftLabel: 'Stale',
              centerNode: 'Stale Hub',
            },
          },
          animationCues: ['Reveal nodes'],
        },
      ],
    }) as { scenes: Array<{ visual: { parameters: Record<string, unknown> } }> };

    expect(normalized.scenes[0]?.visual.parameters).toEqual({
      nodes: 'Start | Middle | End',
      connections: 'next | finish',
    });

    const chartSanitized = sanitizeVisualParameters(
      {
        chartLabels: 'Linear|Binary|Hash',
        chartValues: '100|10|1',
      },
      'CHART',
    );
    expect(chartSanitized).toEqual({
      chartLabels: 'Linear | Binary | Hash',
      chartValues: '100 | 10 | 1',
    });
  });
});
