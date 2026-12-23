import { ObjectId, type Db } from 'mongodb';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { isEmailAllowed, normalizeEmail, parseAllowedEmails } from '../src/config/allowlist.js';
import { createAuthInstance, type AiveloAuth } from '../src/config/auth.js';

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
        if (op === '$nin' && Array.isArray(target) && target.map(String).includes(String(value))) {
          return false;
        }
        if (op === '$gt' && !(Number(value) > Number(target))) return false;
        if (op === '$gte' && !(Number(value) >= Number(target))) return false;
        if (op === '$lt' && !(Number(value) < Number(target))) return false;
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

function createInMemoryMongoDb(): { db: Db; store: Map<string, Doc[]> } {
  const store = new Map<string, Doc[]>();

  const getDocs = (name: string): Doc[] => {
    if (!store.has(name)) {
      store.set(name, []);
    }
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
              rows = rows.map((row) => {
                const lv = row[localField];
                const matches = foreignRows
                  .filter((fr) => String(fr[foreignField]) === String(lv))
                  .map((fr) => ({ ...fr }));
                return { ...row, [as]: matches };
              });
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
                  for (const item of arr) {
                    unwound.push({ ...row, [field]: item });
                  }
                } else if (preserveNullAndEmptyArrays) {
                  unwound.push({ ...row, [field]: null });
                }
              }
              rows = unwound;
            } else if (stage.$sort && typeof stage.$sort === 'object') {
              const entries = Object.entries(stage.$sort as Record<string, 1 | -1>);
              rows.sort((a, b) => {
                for (const [field, dir] of entries) {
                  const av = a[field];
                  const bv = b[field];
                  if (av === bv) continue;
                  if (av instanceof Date && bv instanceof Date) {
                    return (av.getTime() - bv.getTime()) * dir;
                  }
                  return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
                }
                return 0;
              });
            } else if (typeof stage.$skip === 'number') {
              rows = rows.slice(stage.$skip);
            } else if (typeof stage.$limit === 'number') {
              rows = rows.slice(0, stage.$limit);
            } else if (stage.$project && typeof stage.$project === 'object') {
              const proj = stage.$project as Record<string, number>;
              const includeKeys = Object.entries(proj)
                .filter(([, v]) => v === 1)
                .map(([k]) => k);
              rows = rows.map((row) => {
                const out: Doc = {};
                if (proj._id !== 0 && '_id' in row) {
                  out._id = row._id;
                }
                for (const key of includeKeys) {
                  if (key in row) {
                    out[key] = row[key];
                  }
                }
                return out;
              });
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
                const av = a[field];
                const bv = b[field];
                if (av === bv) continue;
                if (av instanceof Date && bv instanceof Date) {
                  return (av.getTime() - bv.getTime()) * dir;
                }
                return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
              }
              return 0;
            });
            return cursor;
          },
          skip: (n: number) => {
            rows = rows.slice(n);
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
        if (record._id === undefined) {
          record._id = new ObjectId();
        }
        getDocs(name).push(record);
        return { acknowledged: true, insertedId: record._id };
      },
      updateOne: async (filter: Doc, update: Doc) => {
        const docs = getDocs(name);
        const index = docs.findIndex((d) => matchesFilter(d, filter));
        if (index === -1) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
        const current = docs[index]!;
        if (update.$set && typeof update.$set === 'object') {
          docs[index] = { ...current, ...(update.$set as Doc) };
        }
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
      },
      findOneAndUpdate: async (filter: Doc, update: Doc, opts?: { returnDocument?: 'before' | 'after' }) => {
        const docs = getDocs(name);
        const index = docs.findIndex((d) => matchesFilter(d, filter));
        if (index === -1) return null;
        const before = { ...docs[index]! };
        const after = update.$set ? { ...before, ...(update.$set as Doc) } : before;
        docs[index] = after;
        return opts?.returnDocument === 'before' ? before : { ...after };
      },
      updateMany: async (filter: Doc, update: Doc) => {
        const docs = getDocs(name);
        let modified = 0;
        for (let i = 0; i < docs.length; i++) {
          if (matchesFilter(docs[i]!, filter)) {
            if (update.$set && typeof update.$set === 'object') {
              docs[i] = { ...docs[i]!, ...(update.$set as Doc) };
              modified++;
            }
          }
        }
        return { acknowledged: true, matchedCount: modified, modifiedCount: modified };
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
        const deleted = docs.length - remaining.length;
        store.set(name, remaining);
        return { acknowledged: true, deletedCount: deleted };
      },
      countDocuments: async (filter: Doc = {}) => {
        return getDocs(name).filter((d) => matchesFilter(d, filter)).length;
      },
    }),
  } as unknown as Db;

  return { db, store };
}

async function seedUser(
  auth: AiveloAuth,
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
  return user;
}

const TEST_SECRET = 'test-secret-key-at-least-32-chars-long-0123456789';
const TRUSTED_ORIGIN = 'http://localhost:3000';
const BASE_URL = 'http://localhost:5000';

describe('Allowlist utilities', () => {
  it('normalizes and matches approved emails case-insensitively', () => {
    const allowed = parseAllowedEmails(' Creator@Example.com , team@example.com ');
    expect(normalizeEmail(' CREATOR@EXAMPLE.COM ')).toBe('creator@example.com');
    expect(isEmailAllowed('creator@example.com', allowed)).toBe(true);
    expect(isEmailAllowed('TEAM@example.com', allowed)).toBe(true);
    expect(isEmailAllowed('outsider@example.com', allowed)).toBe(false);
  });

  it('fails closed when allowlist is empty', () => {
    expect(isEmailAllowed('creator@example.com', parseAllowedEmails(''))).toBe(false);
  });
});

describe('Better Auth & /api/v1/me integration', () => {
  let db: Db;
  let store: Map<string, Doc[]>;
  let allowedEmails: Set<string>;
  let auth: AiveloAuth;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    ({ db, store } = createInMemoryMongoDb());
    allowedEmails = parseAllowedEmails('creator@example.com, team@example.com');
    auth = createAuthInstance({
      db,
      secret: TEST_SECRET,
      baseURL: BASE_URL,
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
    });
  });

  it('allows approved internal user to sign in and access GET /api/v1/me safely', async () => {
    const seeded = await seedUser(auth, {
      email: 'creator@example.com',
      name: 'Creator User',
      password: 'StrongTestPassword!1',
    });

    const agent = request.agent(app);
    const signInRes = await agent
      .post('/api/auth/sign-in/email')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ email: 'CREATOR@example.com', password: 'StrongTestPassword!1' });

    expect(signInRes.status).toBe(200);
    const setCookieHeader = signInRes.headers['set-cookie'];
    expect(setCookieHeader).toBeDefined();
    const cookiesJoined = Array.isArray(setCookieHeader) ? setCookieHeader.join('; ') : String(setCookieHeader);
    expect(cookiesJoined).toMatch(/HttpOnly/i);
    expect(cookiesJoined).toMatch(/SameSite=Lax/i);

    const meRes = await agent
      .get('/api/v1/me')
      .set('x-user-id', 'spoofed-user-id')
      .query({ ownerId: 'spoofed-owner-id' });

    expect(meRes.status).toBe(200);
    expect(meRes.body.data).toEqual({
      id: seeded.id,
      email: 'creator@example.com',
      name: 'Creator User',
      preferences: {
        defaultVoicePresetId: null,
        timezone: 'Asia/Kolkata',
      },
    });
    expect(meRes.body.meta.requestId).toBeDefined();
    // Ensure sensitive fields are never exposed
    const serialized = JSON.stringify(meRes.body);
    expect(serialized).not.toMatch(/password|token|AIVELO_ALLOWED_EMAILS|secret/i);
  });

  it('rejects invalid password and unknown email safely', async () => {
    await seedUser(auth, {
      email: 'creator@example.com',
      name: 'Creator User',
      password: 'StrongTestPassword!1',
    });

    const wrongPwdRes = await request(app)
      .post('/api/auth/sign-in/email')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ email: 'creator@example.com', password: 'WrongPassword!9' });

    expect(wrongPwdRes.status).toBe(401);

    const unknownEmailRes = await request(app)
      .post('/api/auth/sign-in/email')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ email: 'nobody@example.com', password: 'WrongPassword!9' });

    expect(unknownEmailRes.status).toBe(401);
  });

  it('disables public signup endpoint', async () => {
    const signUpRes = await request(app)
      .post('/api/auth/sign-up/email')
      .set('Origin', TRUSTED_ORIGIN)
      .send({
        email: 'creator@example.com',
        name: 'Attempted Signup',
        password: 'StrongTestPassword!1',
      });

    expect([400, 403, 404]).toContain(signUpRes.status);
    expect((store.get('user') ?? []).length).toBe(0);
  });

  it('blocks unapproved emails in both user creation and session creation', async () => {
    await expect(
      seedUser(auth, {
        email: 'outsider@example.com',
        name: 'Outsider',
        password: 'StrongTestPassword!1',
      }),
    ).rejects.toThrow();

    // Even if an unapproved record somehow exists in DB directly, sign-in must be blocked.
    const approvedUser = await seedUser(auth, {
      email: 'team@example.com',
      name: 'Team User',
      password: 'StrongTestPassword!1',
    });
    allowedEmails.delete('team@example.com');

    const signInRes = await request(app)
      .post('/api/auth/sign-in/email')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ email: approvedUser.email, password: 'StrongTestPassword!1' });

    expect(signInRes.status).toBe(403);
    expect(signInRes.headers['set-cookie']).toBeUndefined();
  });

  it('rejects missing, expired, and post-sign-out sessions on /api/v1/me', async () => {
    const missingRes = await request(app).get('/api/v1/me');
    expect(missingRes.status).toBe(401);
    expect(missingRes.body.error.code).toBe('UNAUTHENTICATED');

    await seedUser(auth, {
      email: 'creator@example.com',
      name: 'Creator User',
      password: 'StrongTestPassword!1',
    });

    const agent = request.agent(app);
    const signInRes = await agent
      .post('/api/auth/sign-in/email')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ email: 'creator@example.com', password: 'StrongTestPassword!1' });
    expect(signInRes.status).toBe(200);

    // Expire session directly in DB to simulate session expiration.
    const sessions = store.get('session') ?? [];
    expect(sessions.length).toBe(1);
    sessions[0]!.expiresAt = new Date(Date.now() - 60_000);

    const expiredRes = await agent.get('/api/v1/me');
    expect(expiredRes.status).toBe(401);

    // Fresh sign-in then sign-out invalidates the session immediately.
    const signInAgain = await agent
      .post('/api/auth/sign-in/email')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ email: 'creator@example.com', password: 'StrongTestPassword!1' });
    expect(signInAgain.status).toBe(200);

    const signOutRes = await agent
      .post('/api/auth/sign-out')
      .set('Origin', TRUSTED_ORIGIN)
      .send({});
    expect(signOutRes.status).toBe(200);

    const afterSignOutRes = await agent.get('/api/v1/me');
    expect(afterSignOutRes.status).toBe(401);
  });

  it('enforces trusted-origin and CORS credentials rules', async () => {
    await seedUser(auth, {
      email: 'creator@example.com',
      name: 'Creator User',
      password: 'StrongTestPassword!1',
    });

    const evilOriginRes = await request(app)
      .post('/api/auth/sign-in/email')
      .set('Origin', 'https://evil.example.com')
      .send({ email: 'creator@example.com', password: 'StrongTestPassword!1' });

    expect(evilOriginRes.headers['access-control-allow-origin']).toBeUndefined();
    expect(evilOriginRes.status).toBe(403);

    const allowedOriginRes = await request(app)
      .options('/api/v1/me')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Access-Control-Request-Method', 'GET');

    expect(allowedOriginRes.headers['access-control-allow-origin']).toBe(TRUSTED_ORIGIN);
    expect(allowedOriginRes.headers['access-control-allow-credentials']).toBe('true');
  });

  it('enforces allowlist on protected routes if user is revoked after signing in', async () => {
    await seedUser(auth, {
      email: 'creator@example.com',
      name: 'Creator User',
      password: 'StrongTestPassword!1',
    });

    const agent = request.agent(app);
    const signInRes = await agent
      .post('/api/auth/sign-in/email')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ email: 'creator@example.com', password: 'StrongTestPassword!1' });
    expect(signInRes.status).toBe(200);

    // Revoke allowlist membership while cookie session still exists.
    allowedEmails.delete('creator@example.com');

    const meRes = await agent.get('/api/v1/me');
    expect(meRes.status).toBe(403);
    expect(meRes.body.error.code).toBe('FORBIDDEN');
  });

  it('sets Secure cookie attribute in production mode', async () => {
    const prodDb = createInMemoryMongoDb().db;
    const prodAllowed = parseAllowedEmails('creator@example.com');
    const prodAuth = createAuthInstance({
      db: prodDb,
      secret: TEST_SECRET,
      baseURL: 'https://api.aivelo.internal',
      trustedOrigins: ['https://app.aivelo.internal'],
      allowedEmails: prodAllowed,
      nodeEnv: 'production',
      transaction: false,
      rateLimitEnabled: false,
    });
    const prodApp = createApp({
      auth: prodAuth,
      allowedEmails: prodAllowed,
      allowedOrigins: ['https://app.aivelo.internal'],
    });
    await seedUser(prodAuth, {
      email: 'creator@example.com',
      name: 'Creator User',
      password: 'StrongTestPassword!1',
    });

    const res = await request(prodApp)
      .post('/api/auth/sign-in/email')
      .set('Origin', 'https://app.aivelo.internal')
      .send({ email: 'creator@example.com', password: 'StrongTestPassword!1' });

    expect(res.status).toBe(200);
    const cookieHeader = Array.isArray(res.headers['set-cookie'])
      ? res.headers['set-cookie'].join('; ')
      : String(res.headers['set-cookie']);
    expect(cookieHeader).toMatch(/HttpOnly/i);
    expect(cookieHeader).toMatch(/Secure/i);
    expect(cookieHeader).toMatch(/SameSite=Lax/i);
  });

  it('rate limits excessive sign-in attempts', async () => {
    const rlDb = createInMemoryMongoDb().db;
    const rlAllowed = parseAllowedEmails('creator@example.com');
    const rlAuth = createAuthInstance({
      db: rlDb,
      secret: TEST_SECRET,
      baseURL: BASE_URL,
      trustedOrigins: [TRUSTED_ORIGIN],
      allowedEmails: rlAllowed,
      nodeEnv: 'test',
      transaction: false,
      rateLimitEnabled: true,
    });
    const rlApp = createApp({
      auth: rlAuth,
      allowedEmails: rlAllowed,
      allowedOrigins: [TRUSTED_ORIGIN],
    });

    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await request(rlApp)
        .post('/api/auth/sign-in/email')
        .set('Origin', TRUSTED_ORIGIN)
        .send({ email: 'creator@example.com', password: 'WrongPassword!1' });
      statuses.push(res.status);
    }

    expect(statuses).toContain(429);
  });
});
