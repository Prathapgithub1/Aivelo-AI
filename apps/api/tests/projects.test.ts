import { ObjectId, type Db } from 'mongodb';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseAllowedEmails } from '../src/config/allowlist.js';
import { createAuthInstance, type AiveloAuth } from '../src/config/auth.js';
import { MongoProjectsRepository } from '../src/modules/projects/index.js';

type Doc = Record<string, unknown>;

function matchesFilter(doc: Doc, filter: Doc): boolean {
  for (const [key, condition] of Object.entries(filter)) {
    if (key === '$and' && Array.isArray(condition)) {
      if (!condition.every((sub) => matchesFilter(doc, sub as Doc))) return false;
      continue;
    }
    if (key === '$or' && Array.isArray(condition)) {
      if (!condition.some((sub) => matchesFilter(doc, sub as Doc))) return false;
      continue;
    }

    const value = doc[key];
    if (
      condition &&
      typeof condition === 'object' &&
      !(condition instanceof Date) &&
      !(condition instanceof ObjectId) &&
      !Array.isArray(condition)
    ) {
      const ops = condition as Record<string, unknown>;
      for (const [op, target] of Object.entries(ops)) {
        if (op === '$eq' && String(value) !== String(target)) return false;
        if (op === '$ne' && String(value) === String(target)) return false;
        if (op === '$in' && Array.isArray(target) && !target.map(String).includes(String(value))) {
          return false;
        }
        if (op === '$lt') {
          if (value instanceof Date && target instanceof Date) {
            if (!(value.getTime() < target.getTime())) return false;
          } else if (value instanceof ObjectId && target instanceof ObjectId) {
            if (!(value.toHexString() < target.toHexString())) return false;
          } else if (!(Number(value) < Number(target))) {
            return false;
          }
        }
        if (op === '$gt' && !(Number(value) > Number(target))) return false;
        if (op === '$gte' && !(Number(value) >= Number(target))) return false;
        if (op === '$lte' && !(Number(value) <= Number(target))) return false;
      }
      continue;
    }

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

function compareValues(av: unknown, bv: unknown): number {
  if (av === bv) return 0;
  if (av instanceof Date && bv instanceof Date) {
    return av.getTime() - bv.getTime();
  }
  if (av instanceof ObjectId && bv instanceof ObjectId) {
    return av.toHexString().localeCompare(bv.toHexString());
  }
  return String(av ?? '').localeCompare(String(bv ?? ''));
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
      find: (filter: Doc = {}) => {
        let rows = getDocs(name).filter((d) => matchesFilter(d, filter)).map((d) => ({ ...d }));
        const cursor = {
          sort: (spec: Record<string, 1 | -1>) => {
            const entries = Object.entries(spec);
            rows.sort((a, b) => {
              for (const [field, dir] of entries) {
                const cmp = compareValues(a[field], b[field]);
                if (cmp !== 0) return cmp * dir;
              }
              return 0;
            });
            return cursor;
          },
          limit: (n: number) => {
            rows = rows.slice(0, n);
            return cursor;
          },
          toArray: async () => rows,
        };
        return cursor;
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
      findOneAndUpdate: async (
        filter: Doc,
        update: Doc,
        opts?: { returnDocument?: 'before' | 'after' },
      ) => {
        const docs = getDocs(name);
        const index = docs.findIndex((d) => matchesFilter(d, filter));
        if (index === -1) return null;
        const before = { ...docs[index]! };
        const after = update.$set ? { ...before, ...(update.$set as Doc) } : before;
        docs[index] = after;
        return opts?.returnDocument === 'before' ? before : { ...after };
      },
      deleteOne: async (filter: Doc) => {
        const docs = getDocs(name);
        const index = docs.findIndex((d) => matchesFilter(d, filter));
        if (index === -1) return { acknowledged: true, deletedCount: 0 };
        docs.splice(index, 1);
        return { acknowledged: true, deletedCount: 1 };
      },
      deleteMany: async (filter: Doc) => {
        const docs = getDocs(name);
        const remaining = docs.filter((d) => !matchesFilter(d, filter));
        store.set(name, remaining);
        return { acknowledged: true, deletedCount: docs.length - remaining.length };
      },
      countDocuments: async (filter: Doc = {}) =>
        getDocs(name).filter((d) => matchesFilter(d, filter)).length,
    }),
  } as unknown as Db;

  return { db, store };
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
const TRUSTED_ORIGIN = 'http://localhost:3000';

describe('Projects CRUD API (/api/v1/projects)', () => {
  let db: Db;
  let store: Map<string, Doc[]>;
  let auth: AiveloAuth;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    ({ db, store } = createInMemoryMongoDb());
    const allowedEmails = parseAllowedEmails('alice@example.com, bob@example.com');
    auth = createAuthInstance({
      db,
      secret: TEST_SECRET,
      baseURL: 'http://localhost:5000',
      trustedOrigins: [TRUSTED_ORIGIN],
      allowedEmails,
      nodeEnv: 'test',
      transaction: false,
      rateLimitEnabled: false,
    });
    app = createApp({
      auth,
      allowedEmails,
      allowedOrigins: [TRUSTED_ORIGIN],
      projectsRepository: new MongoProjectsRepository(db),
    });
  });

  it('rejects unauthenticated requests on every projects endpoint', async () => {
    const fakeId = new ObjectId().toHexString();
    expect((await request(app).get('/api/v1/projects')).status).toBe(401);
    expect((await request(app).post('/api/v1/projects').send({ title: 'Test' })).status).toBe(401);
    expect((await request(app).get(`/api/v1/projects/${fakeId}`)).status).toBe(401);
    expect(
      (await request(app).patch(`/api/v1/projects/${fakeId}`).send({ title: 'New' })).status,
    ).toBe(401);
    expect((await request(app).delete(`/api/v1/projects/${fakeId}`)).status).toBe(401);
  });

  it('supports create, read, rename, and soft-delete (202) for the authenticated owner', async () => {
    const { agent } = await seedAndSignIn(auth, app, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });

    // Create
    const createRes = await agent
      .post('/api/v1/projects')
      .send({ title: '  Binary Search Explained  ' });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.title).toBe('Binary Search Explained');
    expect(createRes.body.data.status).toBe('DRAFT');
    expect(createRes.body.meta.requestId).toBeDefined();
    expect(createRes.body.data.ownerId).toBeUndefined();

    const projectId = createRes.body.data.id as string;

    // Get
    const getRes = await agent.get(`/api/v1/projects/${projectId}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.id).toBe(projectId);

    // List
    const listRes = await agent.get('/api/v1/projects');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.meta.pagination).toEqual({
      limit: 20,
      nextCursor: null,
      hasMore: false,
    });

    // Rename
    const patchRes = await agent
      .patch(`/api/v1/projects/${projectId}`)
      .send({ title: 'Binary Search in 60 Seconds' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.title).toBe('Binary Search in 60 Seconds');

    // Delete (202 Accepted, immediate access revocation)
    const deleteRes = await agent.delete(`/api/v1/projects/${projectId}`);
    expect(deleteRes.status).toBe(202);
    expect(deleteRes.body.data.deleted).toBe(true);
    expect(deleteRes.body.data.id).toBe(projectId);

    // Deleted project is immediately inaccessible on GET, PATCH, DELETE, and list
    expect((await agent.get(`/api/v1/projects/${projectId}`)).status).toBe(404);
    expect((await agent.patch(`/api/v1/projects/${projectId}`).send({ title: 'Nope' })).status).toBe(
      404,
    );
    expect((await agent.delete(`/api/v1/projects/${projectId}`)).status).toBe(404);
    expect((await agent.get('/api/v1/projects')).body.data).toHaveLength(0);
  });

  it('validates payloads and rejects client-supplied ownerId spoofing', async () => {
    const { agent } = await seedAndSignIn(auth, app, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });

    expect((await agent.post('/api/v1/projects').send({ title: '   ' })).status).toBe(400);
    expect((await agent.post('/api/v1/projects').send({ title: 'a'.repeat(121) })).status).toBe(
      400,
    );
    expect(
      (
        await agent.post('/api/v1/projects').send({
          title: 'Legit title',
          ownerId: new ObjectId().toHexString(),
        })
      ).status,
    ).toBe(400);

    // Invalid ObjectId returns 404 (does not leak internals)
    const badIdRes = await agent.get('/api/v1/projects/not-a-valid-id');
    expect(badIdRes.status).toBe(404);
    expect(badIdRes.body.error.code).toBe('RESOURCE_NOT_FOUND');

    // Invalid cursor returns 400
    const badCursorRes = await agent.get('/api/v1/projects?cursor=invalid-cursor');
    expect(badCursorRes.status).toBe(400);
    expect(badCursorRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('strictly isolates projects between users (returns 404 RESOURCE_NOT_FOUND)', async () => {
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

    const created = await alice.agent.post('/api/v1/projects').send({ title: "Alice's Secret Video" });
    expect(created.status).toBe(201);
    const aliceProjectId = created.body.data.id as string;

    // Bob cannot see Alice's project in list
    const bobList = await bob.agent.get('/api/v1/projects');
    expect(bobList.status).toBe(200);
    expect(bobList.body.data).toHaveLength(0);

    // Bob gets 404 on GET, PATCH, DELETE for Alice's project
    const bobGet = await bob.agent.get(`/api/v1/projects/${aliceProjectId}`);
    expect(bobGet.status).toBe(404);
    expect(bobGet.body.error.code).toBe('RESOURCE_NOT_FOUND');

    const bobPatch = await bob.agent
      .patch(`/api/v1/projects/${aliceProjectId}`)
      .send({ title: 'Hijacked' });
    expect(bobPatch.status).toBe(404);

    const bobDelete = await bob.agent.delete(`/api/v1/projects/${aliceProjectId}`);
    expect(bobDelete.status).toBe(404);

    // Alice's project remains untouched
    const aliceCheck = await alice.agent.get(`/api/v1/projects/${aliceProjectId}`);
    expect(aliceCheck.status).toBe(200);
    expect(aliceCheck.body.data.title).toBe("Alice's Secret Video");
  });

  it('supports cursor pagination and status filtering', async () => {
    const { agent } = await seedAndSignIn(auth, app, {
      email: 'alice@example.com',
      name: 'Alice',
      password: 'AlicePassword!1',
    });

    // Seed 3 projects with distinct timestamps
    const createdIds: string[] = [];
    for (const title of ['Project One', 'Project Two', 'Project Three']) {
      const res = await agent.post('/api/v1/projects').send({ title });
      expect(res.status).toBe(201);
      createdIds.push(res.body.data.id as string);
    }

    const projectDocs = store.get('projects') ?? [];
    projectDocs[0]!.updatedAt = new Date('2026-12-01T10:00:00.000Z');
    projectDocs[1]!.updatedAt = new Date('2026-12-02T10:00:00.000Z');
    projectDocs[2]!.updatedAt = new Date('2026-12-03T10:00:00.000Z');
    projectDocs[1]!.status = 'READY';

    // Page 1 (limit=2)
    const page1 = await agent.get('/api/v1/projects?limit=2');
    expect(page1.status).toBe(200);
    expect(page1.body.data.map((p: { title: string }) => p.title)).toEqual([
      'Project Three',
      'Project Two',
    ]);
    expect(page1.body.meta.pagination.hasMore).toBe(true);
    expect(typeof page1.body.meta.pagination.nextCursor).toBe('string');

    // Page 2
    const cursor = page1.body.meta.pagination.nextCursor as string;
    const page2 = await agent.get(`/api/v1/projects?limit=2&cursor=${encodeURIComponent(cursor)}`);
    expect(page2.status).toBe(200);
    expect(page2.body.data.map((p: { title: string }) => p.title)).toEqual(['Project One']);
    expect(page2.body.meta.pagination.hasMore).toBe(false);
    expect(page2.body.meta.pagination.nextCursor).toBeNull();

    // Status filter
    const readyOnly = await agent.get('/api/v1/projects?status=READY');
    expect(readyOnly.status).toBe(200);
    expect(readyOnly.body.data).toHaveLength(1);
    expect(readyOnly.body.data[0].title).toBe('Project Two');
  });
});
