import { ObjectId, type Db } from 'mongodb';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InstagramConnectionStatus } from '@aivelo/shared';
import { createApp } from '../src/app.js';
import { parseAllowedEmails } from '../src/config/allowlist.js';
import { createAuthInstance, type AiveloAuth } from '../src/config/auth.js';
import {
  decryptOAuthToken,
  encryptOAuthToken,
  HttpMetaOAuthProvider,
  INSTAGRAM_CONNECTIONS_COLLECTION,
  MongoInstagramRepository,
  OAUTH_STATES_COLLECTION,
  type MetaOAuthProvider,
} from '../src/modules/instagram/index.js';

type Doc = Record<string, unknown>;

function matchesFilter(doc: Doc, filter: Doc): boolean {
  for (const [key, condition] of Object.entries(filter)) {
    const value = doc[key];
    if (value instanceof ObjectId || condition instanceof ObjectId) {
      if (String(value) !== String(condition)) return false;
      continue;
    }
    if (
      condition &&
      typeof condition === 'object' &&
      '$gt' in condition &&
      value instanceof Date
    ) {
      if (!(value.getTime() > ((condition as { $gt: Date }).$gt).getTime())) return false;
      continue;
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
      find: (filter: Doc = {}) => ({
        toArray: async () => getRows(name).filter((d) => matchesFilter(d, filter)).map((d) => ({ ...d })),
      }),
      insertOne: async (doc: Doc) => {
        const _id = doc._id ?? new ObjectId();
        getRows(name).push({ ...doc, _id });
        return { insertedId: _id };
      },
      updateOne: async (filter: Doc, update: { $set?: Doc }) => {
        const doc = getRows(name).find((d) => matchesFilter(d, filter));
        if (!doc) return { matchedCount: 0, modifiedCount: 0 };
        if (update.$set) Object.assign(doc, update.$set);
        return { matchedCount: 1, modifiedCount: 1 };
      },
      findOneAndDelete: async (filter: Doc) => {
        const rows = getRows(name);
        const idx = rows.findIndex((d) => matchesFilter(d, filter));
        if (idx === -1) return null;
        const [removed] = rows.splice(idx, 1);
        return removed ?? null;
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
          // Simulate unique partial index on connected igUserId
          const nextIgUserId = update.$set.igUserId;
          const nextStatus = update.$set.status;
          if (
            name === INSTAGRAM_CONNECTIONS_COLLECTION &&
            nextStatus === InstagramConnectionStatus.CONNECTED &&
            typeof nextIgUserId === 'string'
          ) {
            const conflict = rows.find(
              (other) =>
                other !== doc &&
                other.status === InstagramConnectionStatus.CONNECTED &&
                other.igUserId === nextIgUserId,
            );
            if (conflict) {
              const err = new Error('E11000 duplicate key error') as Error & { code?: number };
              err.code = 11000;
              throw err;
            }
          }
          Object.assign(doc, update.$set);
        }
        return doc;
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
                [lk.as]: foreign.filter((fd) => String(fd[lk.foreignField]) === String(row[lk.localField])),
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

describe('Feature 15 — Instagram OAuth Connection & Token Security', () => {
  const encryptionSecret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  let db: Db;
  let store: Map<string, Doc[]>;
  let auth: AiveloAuth;
  let mockMeta: MetaOAuthProvider;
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
    return agent;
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

    mockMeta = new HttpMetaOAuthProvider({
      appId: 'meta_app_123',
      appSecret: 'meta_secret_456',
      redirectUri: 'http://localhost:5000/api/v1/integrations/instagram/callback',
      oauthMode: 'instagram_login',
      fetchImpl: vi.fn(async (input) => {
        const url = String(input);
        if (url.startsWith('https://api.instagram.com/oauth/access_token')) {
          return new Response(
            JSON.stringify({ access_token: 'short_lived_token', user_id: '17841400001' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('https://graph.instagram.com/access_token')) {
          return new Response(
            JSON.stringify({ access_token: 'long_lived_ig_token_secret', expires_in: 5184000 }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('https://graph.instagram.com/v22.0/me')) {
          return new Response(
            JSON.stringify({
              user_id: '17841400001',
              username: 'aivelo.creator',
              account_type: 'BUSINESS',
              name: 'Aivelo Creator',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('not found', { status: 404 });
      }),
    });

    app = createApp({
      auth,
      allowedEmails: parseAllowedEmails('creator1@aivelo.app,creator2@aivelo.app'),
      instagramRepository: new MongoInstagramRepository(db),
      metaOAuthProvider: mockMeta,
      tokenEncryptionSecret: encryptionSecret,
      frontendBaseUrl: 'http://localhost:3000',
      recordEvent: async () => {},
    });
  });

  it('encrypts and decrypts OAuth tokens with AES-256-GCM without storing plaintext', () => {
    const encrypted = encryptOAuthToken('super_secret_meta_token', encryptionSecret);
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(encrypted).not.toContain('super_secret_meta_token');
    expect(decryptOAuthToken(encrypted, encryptionSecret)).toBe('super_secret_meta_token');
  });

  it('rejects unauthenticated requests across all Instagram endpoints', async () => {
    expect((await request(app).get('/api/v1/integrations/instagram/connection')).status).toBe(401);
    expect((await request(app).post('/api/v1/integrations/instagram/connections')).status).toBe(401);
    expect((await request(app).delete('/api/v1/integrations/instagram/connection')).status).toBe(
      401,
    );
    expect(
      (await request(app).get('/api/v1/integrations/instagram/callback?code=c&state=s')).status,
    ).toBe(401);
  });

  it('completes session-bound OAuth, encrypts token at rest, prevents replay, and disconnects', async () => {
    const agent1 = await signInUser('creator1@aivelo.app', 'Creator One');
    const agent2 = await signInUser('creator2@aivelo.app', 'Creator Two');

    const initial = await agent1.get('/api/v1/integrations/instagram/connection');
    expect(initial.status).toBe(200);
    expect(initial.body.data.status).toBe(InstagramConnectionStatus.DISCONNECTED);

    // Start OAuth
    const startRes = await agent1.post('/api/v1/integrations/instagram/connections');
    expect(startRes.status).toBe(200);
    const authUrl = new URL(startRes.body.data.authorizationUrl as string);
    const state = authUrl.searchParams.get('state')!;
    expect(authUrl.origin + authUrl.pathname).toBe('https://www.instagram.com/oauth/authorize');
    expect(authUrl.searchParams.get('scope')).toBe(
      'instagram_business_basic,instagram_business_content_publish',
    );
    expect(authUrl.searchParams.get('client_id')).toBe('meta_app_123');
    expect(store.get(OAUTH_STATES_COLLECTION)).toHaveLength(1);

    // Another user cannot consume Creator 1's OAuth state -> redirects with error
    const hijackRes = await agent2.get(
      `/api/v1/integrations/instagram/callback?code=abc&state=${encodeURIComponent(state)}`,
    );
    expect(hijackRes.status).toBe(302);
    expect(hijackRes.headers.location).toBe(
      'http://localhost:3000/settings?instagram=error&reason=invalid_state',
    );

    // Creator 1 completes callback
    const cbRes = await agent1.get(
      `/api/v1/integrations/instagram/callback?code=abc&state=${encodeURIComponent(state)}`,
    );
    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.location).toBe('http://localhost:3000/settings?instagram=connected');

    // Replaying the same state is rejected via redirect
    const replayRes = await agent1.get(
      `/api/v1/integrations/instagram/callback?code=abc&state=${encodeURIComponent(state)}`,
    );
    expect(replayRes.status).toBe(302);
    expect(replayRes.headers.location).toBe(
      'http://localhost:3000/settings?instagram=error&reason=invalid_state',
    );

    // Connection status never exposes token, and DB stores encrypted token only
    const connRes = await agent1.get('/api/v1/integrations/instagram/connection');
    expect(connRes.status).toBe(200);
    expect(connRes.body.data.status).toBe(InstagramConnectionStatus.CONNECTED);
    expect(connRes.body.data.igUsername).toBe('aivelo.creator');
    expect(connRes.body.data.eligibleForPublishing).toBe(true);
    expect(JSON.stringify(connRes.body)).not.toContain('long_lived_ig_token_secret');

    const storedDoc = store.get(INSTAGRAM_CONNECTIONS_COLLECTION)?.[0];
    expect(typeof storedDoc?.encryptedAccessToken).toBe('string');
    expect(String(storedDoc?.encryptedAccessToken)).not.toContain('long_lived_ig_token_secret');
    expect(decryptOAuthToken(String(storedDoc?.encryptedAccessToken), encryptionSecret)).toBe(
      'long_lived_ig_token_secret',
    );

    // Creator 2 cannot connect the exact same IG Business account -> redirects with duplicate_account
    const start2 = await agent2.post('/api/v1/integrations/instagram/connections');
    const state2 = new URL(start2.body.data.authorizationUrl as string).searchParams.get('state')!;
    const dupRes = await agent2.get(
      `/api/v1/integrations/instagram/callback?code=xyz&state=${encodeURIComponent(state2)}`,
    );
    expect(dupRes.status).toBe(302);
    expect(dupRes.headers.location).toBe(
      'http://localhost:3000/settings?instagram=error&reason=duplicate_account',
    );

    // Disconnect
    const delRes = await agent1.delete('/api/v1/integrations/instagram/connection');
    expect(delRes.status).toBe(204);

    const afterDel = await agent1.get('/api/v1/integrations/instagram/connection');
    expect(afterDel.body.data.status).toBe(InstagramConnectionStatus.DISCONNECTED);
  });

  it('rejects spoofed X-Forwarded-Host tunnel header without explicit opt-in, and allows only when opted in', async () => {
    const agent1 = await signInUser('creator1@aivelo.app', 'Creator One');
    const startRes = await agent1.post('/api/v1/integrations/instagram/connections');
    expect(startRes.status).toBe(200);
    const state = new URL(startRes.body.data.authorizationUrl as string).searchParams.get('state')!;

    // Default app does NOT trust spoofed X-Forwarded-Host -> 401
    const spoofedRes = await request(app)
      .get(`/api/v1/integrations/instagram/callback?code=c&state=${encodeURIComponent(state)}`)
      .set('X-Forwarded-Host', 'evil.trycloudflare.com');
    expect(spoofedRes.status).toBe(401);

    // App explicitly opted into dev tunnel callback succeeds once with valid stateHash
    const tunnelApp = createApp({
      auth,
      allowedEmails: parseAllowedEmails('creator1@aivelo.app,creator2@aivelo.app'),
      instagramRepository: new MongoInstagramRepository(db),
      metaOAuthProvider: mockMeta,
      tokenEncryptionSecret: encryptionSecret,
      frontendBaseUrl: 'http://localhost:3000',
      allowDevTunnelCallback: true,
      recordEvent: async () => {},
    });

    const tunnelCb = await request(tunnelApp)
      .get(`/api/v1/integrations/instagram/callback?code=tunnel_code&state=${encodeURIComponent(state)}`)
      .set('Host', 'demo-tunnel.trycloudflare.com');
    expect(tunnelCb.status).toBe(302);
    expect(tunnelCb.headers.location).toBe('http://localhost:3000/settings?instagram=connected');

    const connRes = await agent1.get('/api/v1/integrations/instagram/connection');
    expect(connRes.body.data.status).toBe(InstagramConnectionStatus.CONNECTED);
    expect(connRes.body.data.igUsername).toBe('aivelo.creator');
  });

  it('fails closed on missing account_type, rejects missing publish permission, and throws on long-lived exchange failure', async () => {
    const missingTypeProvider = new HttpMetaOAuthProvider({
      appId: 'app',
      appSecret: 'sec',
      redirectUri: 'http://localhost:5000/cb',
      oauthMode: 'instagram_login',
      fetchImpl: vi.fn(async (input) => {
        const url = String(input);
        if (url.startsWith('https://graph.instagram.com/v22.0/me')) {
          return new Response(JSON.stringify({ id: '999', username: 'no.type' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('nope', { status: 404 });
      }),
    });
    const missingType = await missingTypeProvider.fetchConnectedInstagramAccount('tok');
    expect(missingType.accountType).toBe('UNKNOWN');
    expect(missingType.eligibleForPublishing).toBe(false);

    const failingLongProvider = new HttpMetaOAuthProvider({
      appId: 'app',
      appSecret: 'sec',
      redirectUri: 'http://localhost:5000/cb',
      oauthMode: 'instagram_login',
      fetchImpl: vi.fn(async (input) => {
        const url = String(input);
        if (url.startsWith('https://api.instagram.com/oauth/access_token')) {
          return new Response(
            JSON.stringify({ access_token: 'short', permissions: 'instagram_business_basic' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ error: { code: 190 } }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    });
    await expect(failingLongProvider.exchangeCodeForLongLivedToken('c')).rejects.toThrow(
      /long-lived/i,
    );

    // Partial permissions (basic only, no publish scope) -> INELIGIBLE without storing token
    const partialScopeProvider = new HttpMetaOAuthProvider({
      appId: 'app',
      appSecret: 'sec',
      redirectUri: 'http://localhost:5000/cb',
      oauthMode: 'instagram_login',
      fetchImpl: vi.fn(async (input) => {
        const url = String(input);
        if (url.startsWith('https://api.instagram.com/oauth/access_token')) {
          return new Response(
            JSON.stringify({ access_token: 'short', permissions: 'instagram_business_basic' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('https://graph.instagram.com/access_token')) {
          return new Response(JSON.stringify({ access_token: 'long', expires_in: 3600 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({ user_id: '123', username: 'basic.only', account_type: 'BUSINESS' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    });
    const partialApp = createApp({
      auth,
      allowedEmails: parseAllowedEmails('creator1@aivelo.app,creator2@aivelo.app'),
      instagramRepository: new MongoInstagramRepository(db),
      metaOAuthProvider: partialScopeProvider,
      tokenEncryptionSecret: encryptionSecret,
      frontendBaseUrl: 'http://localhost:3000',
      recordEvent: async () => {},
    });
    const ctx = await auth.$context;
    const partialUser = await ctx.internalAdapter.createUser(
      { email: 'creator1@aivelo.app', name: 'Creator One', emailVerified: true },
      { method: 'admin' },
    );
    await ctx.internalAdapter.linkAccount({
      accountId: partialUser.id,
      providerId: 'credential',
      userId: partialUser.id,
      password: await ctx.password.hash('ValidPassword#2026!'),
    });
    const partialAgent = request.agent(partialApp);
    const loginRes = await partialAgent
      .post('/api/auth/sign-in/email')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'creator1@aivelo.app', password: 'ValidPassword#2026!' });
    expect(loginRes.status).toBe(200);
    const startRes = await partialAgent.post('/api/v1/integrations/instagram/connections');
    const state = new URL(startRes.body.data.authorizationUrl as string).searchParams.get('state')!;
    const cbRes = await partialAgent.get(
      `/api/v1/integrations/instagram/callback?code=c&state=${encodeURIComponent(state)}`,
    );
    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.location).toBe(
      'http://localhost:3000/settings?instagram=ineligible&reason=missing_publish_scope',
    );
    const stored = store.get(INSTAGRAM_CONNECTIONS_COLLECTION)?.[0];
    expect(stored?.status).toBe(InstagramConnectionStatus.INELIGIBLE);
    expect(stored?.encryptedAccessToken).toBeNull();
  });

  it('supports facebook_login debug_token fallback, unlinked INELIGIBLE, and persists EXPIRED to release igUserId', async () => {
    const fbFallbackProvider = new HttpMetaOAuthProvider({
      appId: 'fb_app',
      appSecret: 'fb_sec',
      redirectUri: 'http://localhost:5000/cb',
      oauthMode: 'facebook_login',
      fetchImpl: vi.fn(async (input) => {
        const url = String(input);
        if (url.includes('/me/accounts')) {
          return new Response(JSON.stringify({ data: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/debug_token')) {
          return new Response(
            JSON.stringify({
              data: {
                granular_scopes: [
                  { scope: 'instagram_basic', target_ids: ['17840001'] },
                  { scope: 'pages_show_list', target_ids: ['page_1'] },
                ],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/17840001')) {
          return new Response(JSON.stringify({ id: '17840001', username: 'fb.linked' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ id: 'page_1', name: 'Creator Page' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    });
    const fbInfo = await fbFallbackProvider.fetchConnectedInstagramAccount('tok');
    expect(fbInfo.eligibleForPublishing).toBe(true);
    expect(fbInfo.igUsername).toBe('fb.linked');
    expect(fbInfo.pageName).toBe('Creator Page');

    const fbNoneProvider = new HttpMetaOAuthProvider({
      appId: 'fb_app',
      appSecret: 'fb_sec',
      redirectUri: 'http://localhost:5000/cb',
      oauthMode: 'facebook_login',
      fetchImpl: vi.fn(async (input) => {
        const url = String(input);
        if (url.includes('/me/accounts')) {
          return new Response(JSON.stringify({ data: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ data: { granular_scopes: [] } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    });
    const fbNone = await fbNoneProvider.fetchConnectedInstagramAccount('tok');
    expect(fbNone.eligibleForPublishing).toBe(false);

    // Persisted EXPIRED transition releases unique igUserId lock for another user
    const repo = new MongoInstagramRepository(db);
    const ownerA = new ObjectId().toHexString();
    const ownerB = new ObjectId().toHexString();
    await repo.upsertConnection({
      ownerId: ownerA,
      status: InstagramConnectionStatus.CONNECTED,
      igUserId: 'shared_ig_1',
      igUsername: 'old.owner',
      accountType: 'BUSINESS',
      pageId: null,
      pageName: null,
      scopes: ['instagram_business_basic', 'instagram_business_content_publish'],
      eligibleForPublishing: true,
      ineligibilityReason: null,
      encryptedAccessToken: 'v1:old',
      tokenExpiresAt: new Date(Date.now() - 10_000),
    });

    const expiredA = await repo.findByOwner(ownerA);
    expect(expiredA.status).toBe(InstagramConnectionStatus.EXPIRED);
    const persistedA = store
      .get(INSTAGRAM_CONNECTIONS_COLLECTION)
      ?.find((d) => String(d.ownerId) === ownerA);
    expect(persistedA?.status).toBe(InstagramConnectionStatus.EXPIRED);
    expect(persistedA?.encryptedAccessToken).toBeNull();

    const claimedByB = await repo.upsertConnection({
      ownerId: ownerB,
      status: InstagramConnectionStatus.CONNECTED,
      igUserId: 'shared_ig_1',
      igUsername: 'new.owner',
      accountType: 'BUSINESS',
      pageId: null,
      pageName: null,
      scopes: ['instagram_business_basic', 'instagram_business_content_publish'],
      eligibleForPublishing: true,
      ineligibilityReason: null,
      encryptedAccessToken: 'v1:new',
      tokenExpiresAt: new Date(Date.now() + 60_000),
    });
    expect(claimedByB.status).toBe(InstagramConnectionStatus.CONNECTED);
  });
});
