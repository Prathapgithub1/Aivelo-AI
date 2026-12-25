import { ObjectId, type Db } from 'mongodb';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  GenerationJobStatus,
  GenerationStage,
  OperationStatus,
  ProjectStatus,
  VisualPattern,
  type UserPreferencesDto,
} from '@aivelo/shared';
import { createApp } from '../src/app.js';
import { parseAllowedEmails } from '../src/config/allowlist.js';
import { createAuthInstance, type AiveloAuth } from '../src/config/auth.js';
import { computeRequestHash, IdempotencyService } from '../src/modules/idempotency/index.js';
import { recordOperationEvent } from '../src/modules/operations/operation-events.js';
import type { UserPreferencesRepository } from '../src/modules/preferences/index.js';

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
    if (value instanceof Date && condition instanceof Date) {
      if (value.getTime() !== condition.getTime()) return false;
      continue;
    }
    if (value !== condition) return false;
  }
  return true;
}

function createInMemoryMongoDb(): { db: Db; store: Map<string, Doc[]> } {
  const store = new Map<string, Doc[]>();
  const getDocs = (name: string): Doc[] => {
    if (!store.has(name)) store.set(name, []);
    return store.get(name)!;
  };

  const db = {
    collection: (name: string) => ({
      createIndex: async () => 'mock-index',
      aggregate: (pipeline: Doc[] = []) => ({
        toArray: async () => {
          let rows: Doc[] = getDocs(name).map((d) => ({ ...d }));
          for (const stage of pipeline) {
            if (stage.$match && typeof stage.$match === 'object') {
              rows = rows.filter((d) => matchesFilter(d, stage.$match as Doc));
            } else if (stage.$lookup && typeof stage.$lookup === 'object') {
              const { from, localField, foreignField, as } = stage.$lookup as {
                from: string;
                localField: string;
                foreignField: string;
                as: string;
              };
              const foreignRows = getDocs(from);
              rows = rows.map((row) => ({
                ...row,
                [as]: foreignRows
                  .filter((fr) => String(fr[foreignField]) === String(row[localField]))
                  .map((fr) => ({ ...fr })),
              }));
            } else if (stage.$unwind && typeof stage.$unwind === 'object') {
              const { path, preserveNullAndEmptyArrays } = stage.$unwind as {
                path: string;
                preserveNullAndEmptyArrays?: boolean;
              };
              const field = path.replace(/^\$/, '');
              const unwound: Doc[] = [];
              for (const row of rows) {
                const arr = row[field];
                if (Array.isArray(arr) && arr.length > 0) {
                  for (const item of arr) unwound.push({ ...row, [field]: item });
                } else if (preserveNullAndEmptyArrays) {
                  unwound.push({ ...row, [field]: null });
                }
              }
              rows = unwound;
            } else if (stage.$limit && typeof stage.$limit === 'number') {
              rows = rows.slice(0, stage.$limit);
            }
          }
          return rows;
        },
      }),
      findOne: async (filter: Doc = {}) => {
        const found = getDocs(name).find((d) => matchesFilter(d, filter));
        return found ? { ...found } : null;
      },
      insertOne: async (doc: Doc) => {
        const record: Doc = { ...doc };
        if (record._id === undefined) record._id = new ObjectId();
        getDocs(name).push(record);
        return { acknowledged: true, insertedId: record._id };
      },
      updateOne: async (filter: Doc, update: Doc) => {
        const docs = getDocs(name);
        const index = docs.findIndex((d) => matchesFilter(d, filter));
        if (index === -1) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
        docs[index] = update.$set ? { ...docs[index]!, ...(update.$set as Doc) } : docs[index]!;
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
      },
      deleteOne: async (filter: Doc) => {
        const docs = getDocs(name);
        const index = docs.findIndex((d) => matchesFilter(d, filter));
        if (index === -1) return { acknowledged: true, deletedCount: 0 };
        docs.splice(index, 1);
        return { acknowledged: true, deletedCount: 1 };
      },
    }),
  } as unknown as Db;

  return { db, store };
}

class InMemoryPreferencesRepository implements UserPreferencesRepository {
  public saved = new Map<string, UserPreferencesDto>();

  async updatePreferences(params: {
    userId: string;
    defaultVoicePresetId?: string | null;
    timezone: string;
  }): Promise<UserPreferencesDto | null> {
    const existing = this.saved.get(params.userId);
    const next: UserPreferencesDto = {
      defaultVoicePresetId:
        params.defaultVoicePresetId !== undefined
          ? params.defaultVoicePresetId
          : (existing?.defaultVoicePresetId ?? null),
      timezone: params.timezone,
    };
    this.saved.set(params.userId, next);
    return next;
  }
}

async function seedAndSignIn(
  auth: AiveloAuth,
  app: ReturnType<typeof createApp>,
  params: { email: string; name: string; password: string },
) {
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(params.password);
  const user = await ctx.internalAdapter.createUser(
    {
      email: params.email,
      name: params.name,
      emailVerified: true,
      defaultVoicePresetId: null,
      timezone: 'Asia/Kolkata',
    },
    { method: 'admin' },
  );
  await ctx.internalAdapter.linkAccount({
    accountId: user.id,
    providerId: 'credential',
    userId: user.id,
    password: hash,
  });

  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/sign-in/email')
    .set('Origin', 'http://localhost:3000')
    .send({ email: params.email, password: params.password });
  expect(res.status).toBe(200);
  return { agent, user };
}

const TEST_SECRET = 'test-secret-key-at-least-32-chars-long-0123456789';

describe('Feature 05 — Shared contracts, Idempotency & Operation Events', () => {
  it('aligns enums with OpenAPI/Workflow specifications', () => {
    expect(Object.values(ProjectStatus)).toEqual([
      'DRAFT',
      'GENERATING',
      'READY',
      'SCHEDULED',
      'PUBLISHED',
      'NEEDS_ATTENTION',
    ]);
    expect(Object.values(OperationStatus)).toEqual([
      'QUEUED',
      'RUNNING',
      'SUCCEEDED',
      'FAILED',
      'CANCELLED',
    ]);
    expect(Object.values(GenerationJobStatus)).toContain('CANCEL_REQUESTED');
    expect(Object.values(GenerationStage)).toEqual([
      'PREPARING_SCENES',
      'CREATING_NARRATION',
      'TIMING_CAPTIONS',
      'RENDERING_VIDEO',
      'VALIDATING_OUTPUT',
    ]);
    expect(Object.values(VisualPattern)).toEqual([
      'TITLE_HOOK',
      'LABELED_DIAGRAM',
      'PROCESS_FLOW',
      'COMPARISON',
      'TIMELINE',
      'CHART',
      'STEP_SEQUENCE',
      'TAKEAWAY',
    ]);
  });

  it('deduplicates idempotent requests and rejects reused key with mismatched payload', async () => {
    const { db } = createInMemoryMongoDb();
    const service = new IdempotencyService(db);

    expect(computeRequestHash({ b: 2, a: 1 })).toBe(computeRequestHash({ a: 1, b: 2 }));

    const first = await service.checkOrReserve({
      ownerId: 'usr_1',
      scope: 'POST:/projects/1/storyboards',
      key: 'idem_123',
      payload: { topic: 'Binary Search', voicePresetId: 'voice_indian_english_male' },
    });
    expect(first.kind).toBe('reserved');

    if (first.kind === 'reserved') {
      await service.complete({
        recordId: first.recordId,
        resourceType: 'OPERATION',
        resourceId: 'op_1',
        responseStatus: 202,
      });
    }

    const replay = await service.checkOrReserve({
      ownerId: 'usr_1',
      scope: 'POST:/projects/1/storyboards',
      key: 'idem_123',
      payload: { voicePresetId: 'voice_indian_english_male', topic: 'Binary Search' },
    });
    expect(replay.kind).toBe('replay');

    await expect(
      service.checkOrReserve({
        ownerId: 'usr_1',
        scope: 'POST:/projects/1/storyboards',
        key: 'idem_123',
        payload: { topic: 'Different Topic' },
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('records append-only operation events', async () => {
    const { db, store } = createInMemoryMongoDb();
    await recordOperationEvent(db, {
      ownerId: 'usr_1',
      projectId: 'prj_1',
      entityType: 'PROJECT',
      entityId: 'prj_1',
      eventType: 'PROJECT_CREATED',
      actorType: 'USER',
      correlationId: 'req_1',
      safeMetadata: { schemaVersion: 1 },
    });
    const events = store.get('operationEvents') ?? [];
    expect(events).toHaveLength(1);
    expect(events[0]!.eventType).toBe('PROJECT_CREATED');
  });
});

describe('Feature 06 — Preferences & Voice Presets API', () => {
  let db: Db;
  let auth: AiveloAuth;
  let prefsRepo: InMemoryPreferencesRepository;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    ({ db } = createInMemoryMongoDb());
    const allowedEmails = parseAllowedEmails('creator@example.com');
    prefsRepo = new InMemoryPreferencesRepository();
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
    app = createApp({
      auth,
      allowedEmails,
      allowedOrigins: ['http://localhost:3000'],
      preferencesRepository: prefsRepo,
      voicePresetsProvider: () => [
        {
          id: 'voice_indian_english_male',
          label: 'Indian English — Male',
          language: 'en',
          accent: 'Indian English',
          gender: 'male',
          previewAvailable: false,
        },
        {
          id: 'voice_indian_english_female',
          label: 'Indian English — Female',
          language: 'en',
          accent: 'Indian English',
          gender: 'female',
          previewAvailable: false,
        },
        {
          id: 'voice_hindi_male',
          label: 'Hindi — Male',
          language: 'hi',
          accent: 'Hindi (India)',
          gender: 'male',
          previewAvailable: false,
        },
        {
          id: 'voice_hindi_female',
          label: 'Hindi — Female',
          language: 'hi',
          accent: 'Hindi (India)',
          gender: 'female',
          previewAvailable: false,
        },
        {
          id: 'voice_telugu_male',
          label: 'Telugu — Male',
          language: 'te',
          accent: 'Telugu (India)',
          gender: 'male',
          previewAvailable: false,
        },
        {
          id: 'voice_telugu_female',
          label: 'Telugu — Female',
          language: 'te',
          accent: 'Telugu (India)',
          gender: 'female',
          previewAvailable: false,
        },
      ],
    });
  });

  it('requires authentication for preferences and voice presets endpoints', async () => {
    expect(
      (await request(app).patch('/api/v1/me/preferences').send({ timezone: 'Asia/Kolkata' })).status,
    ).toBe(401);
    expect((await request(app).get('/api/v1/voice-presets')).status).toBe(401);
    expect(
      (await request(app).get('/api/v1/voice-presets/voice_indian_english_male/preview')).status,
    ).toBe(401);
  });

  it('updates valid preferences and rejects invalid preset or timezone', async () => {
    const { agent } = await seedAndSignIn(auth, app, {
      email: 'creator@example.com',
      name: 'Creator',
      password: 'StrongPassword!1',
    });

    const okRes = await agent.patch('/api/v1/me/preferences').send({
      defaultVoicePresetId: 'voice_indian_english_female',
      timezone: 'America/New_York',
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.preferences).toEqual({
      defaultVoicePresetId: 'voice_indian_english_female',
      timezone: 'America/New_York',
    });
    expect(okRes.body.meta.requestId).toBeDefined();

    // Invalid voice preset rejected
    const badPreset = await agent.patch('/api/v1/me/preferences').send({
      defaultVoicePresetId: 'unknown_voice',
      timezone: 'Asia/Kolkata',
    });
    expect(badPreset.status).toBe(400);
    expect(badPreset.body.error.code).toBe('VALIDATION_ERROR');

    // Invalid timezone rejected
    const badTz = await agent.patch('/api/v1/me/preferences').send({
      timezone: 'Mars/Olympus_Mons',
    });
    expect(badTz.status).toBe(400);
    expect(badTz.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('lists all six curated English, Hindi, and Telugu presets and returns 404 when preview unconfigured', async () => {
    const { agent } = await seedAndSignIn(auth, app, {
      email: 'creator@example.com',
      name: 'Creator',
      password: 'StrongPassword!1',
    });

    const listRes = await agent.get('/api/v1/voice-presets');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(6);
    expect(listRes.body.data.map((p: { id: string }) => p.id)).toEqual([
      'voice_indian_english_male',
      'voice_indian_english_female',
      'voice_hindi_male',
      'voice_hindi_female',
      'voice_telugu_male',
      'voice_telugu_female',
    ]);
    // Must not leak raw provider/model IDs
    expect(JSON.stringify(listRes.body)).not.toMatch(/deepgram|aura|flux-|modelId/i);

    const previewRes = await agent.get('/api/v1/voice-presets/voice_indian_english_male/preview');
    expect(previewRes.status).toBe(404);
    expect(previewRes.body.error.code).toBe('RESOURCE_NOT_FOUND');

    const unknownRes = await agent.get('/api/v1/voice-presets/does-not-exist/preview');
    expect(unknownRes.status).toBe(404);
  });
});
