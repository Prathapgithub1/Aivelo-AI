import { ObjectId, type Db } from 'mongodb';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { parseAllowedEmails } from '../src/config/allowlist.js';
import { createAuthInstance, type AiveloAuth } from '../src/config/auth.js';
import { loadApiEnv } from '../src/config/env.js';
import {
  DeepgramProviderError,
  HttpDeepgramProvider,
  type DeepgramProvider,
} from '../src/modules/providers/deepgram/index.js';

type Doc = Record<string, unknown>;

function matchesFilter(doc: Doc, filter: Doc): boolean {
  for (const [k, v] of Object.entries(filter)) {
    if (k === '$or' && Array.isArray(v)) {
      if (!v.some((sub) => matchesFilter(doc, sub as Doc))) return false;
      continue;
    }
    const actual = doc[k];
    if (actual instanceof ObjectId || v instanceof ObjectId) {
      if (String(actual) !== String(v)) return false;
      continue;
    }
    if (actual !== v) return false;
  }
  return true;
}

function createMockDb(): Db {
  const store = new Map<string, Doc[]>();
  const docs = (name: string) => {
    if (!store.has(name)) store.set(name, []);
    return store.get(name)!;
  };
  return {
    collection: (name: string) => ({
      createIndex: async () => 'idx',
      findOne: async (filter: Doc) => {
        const hit = docs(name).find((d) => matchesFilter(d, filter));
        return hit ? { ...hit } : null;
      },
      insertOne: async (doc: Doc) => {
        const _id = doc._id ?? new ObjectId();
        docs(name).push({ ...doc, _id });
        return { insertedId: _id };
      },
      updateOne: async (filter: Doc, update: { $set?: Doc }) => {
        const hit = docs(name).find((d) => matchesFilter(d, filter));
        if (!hit) return { matchedCount: 0, modifiedCount: 0 };
        if (update.$set) Object.assign(hit, update.$set);
        return { matchedCount: 1, modifiedCount: 1 };
      },
      deleteOne: async (filter: Doc) => {
        const list = docs(name);
        const idx = list.findIndex((d) => matchesFilter(d, filter));
        if (idx === -1) return { deletedCount: 0 };
        list.splice(idx, 1);
        return { deletedCount: 1 };
      },
      aggregate: (pipeline: Doc[]) => ({
        toArray: async () => {
          let rows = [...docs(name)];
          for (const stage of pipeline) {
            if ('$match' in stage) rows = rows.filter((d) => matchesFilter(d, stage.$match as Doc));
            if ('$lookup' in stage) {
              const lk = stage.$lookup as { from: string; localField: string; foreignField: string; as: string };
              const foreign = docs(lk.from);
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

const TEST_SECRET = 'test-secret-key-at-least-32-chars-long-0123456789';

async function seedAndSignIn(auth: AiveloAuth, app: ReturnType<typeof createApp>) {
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.createUser(
    { email: 'creator@example.com', name: 'Creator', emailVerified: true },
    { method: 'admin' },
  );
  const password = 'StrongPassword!1';
  await ctx.internalAdapter.linkAccount({
    accountId: user.id,
    providerId: 'credential',
    userId: user.id,
    password: await ctx.password.hash(password),
  });
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/sign-in/email')
    .set('Origin', 'http://localhost:3000')
    .send({ email: 'creator@example.com', password });
  expect(res.status).toBe(200);
  return agent;
}

describe('HttpDeepgramProvider', () => {
  it('routes flux-* voices to /v2/speak, sends Token header, and retries once on 429', async () => {
    let calls = 0;
    let capturedUrl = '';
    let capturedAuth = '';
    const mockFetch: typeof fetch = vi.fn(async (url, init) => {
      calls += 1;
      capturedUrl = String(url);
      capturedAuth = new Headers(init?.headers).get('Authorization') ?? '';
      if (calls === 1) return new Response('rate limit', { status: 429 });
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' },
      });
    });

    const provider = new HttpDeepgramProvider({
      apiKey: 'dg-secret-key',
      retryDelayMs: 1,
      fetchImpl: mockFetch,
    });

    const result = await provider.synthesizeSpeech({
      text: 'Hello from Aivelo.',
      voiceId: 'flux-naveen-en',
    });

    expect(calls).toBe(2);
    expect(capturedUrl).toBe('https://api.deepgram.com/v2/speak?model=flux-naveen-en&encoding=mp3');
    expect(capturedUrl).not.toContain('dg-secret-key');
    expect(capturedAuth).toBe('Token dg-secret-key');
    expect(result.contentType).toBe('audio/mpeg');
    expect(result.audioBuffer.byteLength).toBe(4);
  });

  it('routes aura-* voices to /v1/speak and does NOT retry on 401', async () => {
    const mockFetch: typeof fetch = vi.fn(async (url) => {
      expect(String(url)).toContain('/v1/speak?model=aura-2-thalia-en&encoding=mp3');
      return new Response('unauthorized', { status: 401 });
    });
    const provider = new HttpDeepgramProvider({
      apiKey: 'bad-key',
      maxRetries: 1,
      fetchImpl: mockFetch,
    });

    await expect(
      provider.synthesizeSpeech({ text: 'Hello', voiceId: 'aura-2-thalia-en' }),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE', retryable: false });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('rejects empty text, missing key, and handles AbortError timeout safely', async () => {
    const noKey = new HttpDeepgramProvider({ apiKey: '' });
    await expect(
      noKey.synthesizeSpeech({ text: 'Hi', voiceId: 'flux-meena-en' }),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE', retryable: false });

    const withKey = new HttpDeepgramProvider({
      apiKey: 'k',
      maxRetries: 0,
      fetchImpl: vi.fn(async () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }),
    });
    await expect(
      withKey.synthesizeSpeech({ text: '   ', voiceId: 'flux-meena-en' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      withKey.synthesizeSpeech({ text: 'Hello', voiceId: 'flux-meena-en' }),
    ).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
      retryable: true,
      message: expect.stringMatching(/timed out/i),
    });
  });

  it('retries on 503 and empty audio, and rejects non-audio content types without retrying', async () => {
    let calls = 0;
    const retryMock: typeof fetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return new Response('busy', { status: 503 });
      if (calls === 2) return new Response(new Uint8Array([]), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
      return new Response(new Uint8Array([9, 8, 7]), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
    });

    const provider = new HttpDeepgramProvider({
      apiKey: 'dg-key',
      maxRetries: 2,
      retryDelayMs: 1,
      fetchImpl: retryMock,
    });
    const ok = await provider.synthesizeSpeech({ text: 'Retry test', voiceId: 'flux-meena-en' });
    expect(calls).toBe(3);
    expect(ok.audioBuffer.byteLength).toBe(3);

    const nonAudioMock: typeof fetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: 'unexpected' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const badProvider = new HttpDeepgramProvider({
      apiKey: 'dg-key',
      maxRetries: 1,
      fetchImpl: nonAudioMock,
    });
    await expect(
      badProvider.synthesizeSpeech({ text: 'Bad mime', voiceId: 'flux-meena-en' }),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE', retryable: false });
    expect(nonAudioMock).toHaveBeenCalledTimes(1);
  });

  it('supports mixed-case Deepgram_API_KEY fallback in loadApiEnv while preferring DEEPGRAM_API_KEY', () => {
    const fromFallback = loadApiEnv({ Deepgram_API_KEY: 'legacy-key' });
    expect(fromFallback.DEEPGRAM_API_KEY).toBe('legacy-key');

    const preferred = loadApiEnv({
      DEEPGRAM_API_KEY: 'standard-key',
      Deepgram_API_KEY: 'legacy-key',
    });
    expect(preferred.DEEPGRAM_API_KEY).toBe('standard-key');
  });

  it('transcribes audio with word-level timings via Deepgram Nova-3 STT', async () => {
    const sttMock: typeof fetch = vi.fn(async (url) => {
      expect(String(url)).toContain('/v1/listen?model=nova-3');
      expect(String(url)).toContain('language=te');
      return new Response(
        JSON.stringify({
          results: {
            channels: [
              {
                alternatives: [
                  {
                    words: [
                      { punctuated_word: 'Hello', start: 0.1, end: 0.4 },
                      { punctuated_word: 'Aivelo.', start: 0.45, end: 0.9 },
                    ],
                  },
                ],
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const provider = new HttpDeepgramProvider({
      apiKey: 'dg-key',
      fetchImpl: sttMock,
    });
    const words = await provider.transcribeWithWordTimings(Buffer.from('mp3-bytes'), {
      language: 'te',
    });
    expect(words).toEqual([
      { word: 'Hello', startSeconds: 0.1, endSeconds: 0.4 },
      { word: 'Aivelo.', startSeconds: 0.45, endSeconds: 0.9 },
    ]);
  });
});

describe('Voice Preview Streaming API (GET /api/v1/voice-presets/:presetId/preview)', () => {
  let db: Db;
  let auth: AiveloAuth;
  let mockDeepgram: DeepgramProvider;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = createMockDb();
    const allowedEmails = parseAllowedEmails('creator@example.com');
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
    mockDeepgram = {
      synthesizeSpeech: vi.fn(async () => ({
        audioBuffer: Buffer.from([73, 68, 51, 3, 0, 0]),
        contentType: 'audio/mpeg',
        durationSeconds: 3,
      })),
      transcribeWithWordTimings: vi.fn(async () => []),
    };
    app = createApp({
      auth,
      allowedEmails,
      allowedOrigins: ['http://localhost:3000'],
      deepgramProvider: mockDeepgram,
      voicePresetsProvider: () => [
        {
          id: 'voice_indian_english_male',
          label: 'Indian English — Male',
          language: 'en',
          accent: 'Indian English',
          gender: 'male',
          previewAvailable: true,
        },
        {
          id: 'voice_indian_english_female',
          label: 'Indian English — Female',
          language: 'en',
          accent: 'Indian English',
          gender: 'female',
          previewAvailable: true,
        },
        {
          id: 'voice_hindi_male',
          label: 'Hindi — Male',
          language: 'hi',
          accent: 'Hindi (India)',
          gender: 'male',
          previewAvailable: true,
        },
        {
          id: 'voice_hindi_female',
          label: 'Hindi — Female',
          language: 'hi',
          accent: 'Hindi (India)',
          gender: 'female',
          previewAvailable: true,
        },
        {
          id: 'voice_telugu_male',
          label: 'Telugu — Male',
          language: 'te',
          accent: 'Telugu (India)',
          gender: 'male',
          previewAvailable: true,
        },
        {
          id: 'voice_telugu_female',
          label: 'Telugu — Female',
          language: 'te',
          accent: 'Telugu (India)',
          gender: 'female',
          previewAvailable: true,
        },
      ],
    });
  });

  it('streams audio/mpeg with cross-origin CORP header and caches repeated previews', async () => {
    const agent = await seedAndSignIn(auth, app);

    const first = await agent
      .get('/api/v1/voice-presets/voice_indian_english_male/preview')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(first.status).toBe(200);
    expect(first.headers['content-type']).toContain('audio/mpeg');
    expect(first.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect((first.body as Buffer).byteLength).toBe(6);

    const second = await agent.get('/api/v1/voice-presets/voice_indian_english_male/preview');
    expect(second.status).toBe(200);
    // Served from cache — Deepgram only called once!
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenCalledTimes(1);
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenCalledWith(
      expect.objectContaining({ voiceId: 'flux-naveen-en' }),
    );
  });

  it('maps Deepgram failures to safe 503 JSON without exposing secrets', async () => {
    vi.mocked(mockDeepgram.synthesizeSpeech).mockRejectedValueOnce(
      new DeepgramProviderError('PROVIDER_UNAVAILABLE', 'Voice synthesis is temporarily unavailable.', true),
    );
    const agent = await seedAndSignIn(auth, app);

    const res = await agent.get('/api/v1/voice-presets/voice_indian_english_female/preview');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('PROVIDER_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toMatch(/flux-meena|token|deepgram_api_key/i);
  });

  it('streams native Hindi and Telugu Flux voices via the curated presets', async () => {
    const agent = await seedAndSignIn(auth, app);

    const hiRes = await agent.get('/api/v1/voice-presets/voice_hindi_male/preview');
    expect(hiRes.status).toBe(200);
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenCalledWith(
      expect.objectContaining({ voiceId: 'flux-arjun-hi' }),
    );

    const teRes = await agent.get('/api/v1/voice-presets/voice_telugu_female/preview');
    expect(teRes.status).toBe(200);
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenCalledWith(
      expect.objectContaining({ voiceId: 'flux-sravani-te' }),
    );

    const hiFemaleRes = await agent.get('/api/v1/voice-presets/voice_hindi_female/preview');
    expect(hiFemaleRes.status).toBe(200);
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenCalledWith(
      expect.objectContaining({ voiceId: 'flux-anjali-hi' }),
    );

    const teMaleRes = await agent.get('/api/v1/voice-presets/voice_telugu_male/preview');
    expect(teMaleRes.status).toBe(200);
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenCalledWith(
      expect.objectContaining({ voiceId: 'flux-ravi-te' }),
    );
  });

  it('requires authentication on /preview and maps 429 rate-limit errors cleanly', async () => {
    expect(
      (await request(app).get('/api/v1/voice-presets/voice_indian_english_male/preview')).status,
    ).toBe(401);

    vi.mocked(mockDeepgram.synthesizeSpeech).mockRejectedValueOnce(
      new DeepgramProviderError('RATE_LIMITED', 'Rate limited.', true),
    );
    const agent = await seedAndSignIn(auth, app);
    const res = await agent.get('/api/v1/voice-presets/voice_indian_english_male/preview');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });

  it('serves 206 Partial Content for valid Range headers and 416 for unsatisfiable ranges', async () => {
    const agent = await seedAndSignIn(auth, app);
    const partial = await agent
      .get('/api/v1/voice-presets/voice_indian_english_male/preview')
      .set('Range', 'bytes=0-2')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(partial.status).toBe(206);
    expect(partial.headers['content-range']).toBe('bytes 0-2/6');
    expect((partial.body as Buffer).byteLength).toBe(3);

    const badRange = await agent
      .get('/api/v1/voice-presets/voice_indian_english_male/preview')
      .set('Range', 'bytes=999-');
    expect(badRange.status).toBe(416);
    expect(badRange.headers['content-range']).toBe('bytes */6');
  });

  it('coalesces concurrent uncached preview requests and does not cache non-audio responses', async () => {
    const agent = await seedAndSignIn(auth, app);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.mocked(mockDeepgram.synthesizeSpeech).mockImplementationOnce(async () => {
      await gate;
      return {
        audioBuffer: Buffer.from([1, 2, 3, 4]),
        contentType: 'audio/mpeg',
        durationSeconds: 2,
      };
    });

    const p1 = agent.get('/api/v1/voice-presets/voice_indian_english_male/preview');
    const p2 = agent.get('/api/v1/voice-presets/voice_indian_english_male/preview');
    await new Promise((r) => setTimeout(r, 20));
    release();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenCalledTimes(1);

    // Non-audio response must fail with 503 and NOT poison the cache
    vi.mocked(mockDeepgram.synthesizeSpeech).mockResolvedValueOnce({
      audioBuffer: Buffer.from('{"oops":true}'),
      contentType: 'application/json',
      durationSeconds: 1,
    });
    const badMime = await agent.get('/api/v1/voice-presets/voice_hindi_male/preview');
    expect(badMime.status).toBe(503);

    const nextGood = await agent.get('/api/v1/voice-presets/voice_hindi_male/preview');
    expect(nextGood.status).toBe(200);
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenCalledTimes(3);
  });

  it('invalidates cached preview when voiceIdResolver returns a different voice ID', async () => {
    let activeVoice = 'flux-naveen-en';
    const allowedEmails = parseAllowedEmails('creator@example.com');
    const { createVoicesRouter } = await import('../src/modules/preferences/index.js');
    const express = (await import('express')).default;
    const testApp = express();
    testApp.use(
      '/api/v1',
      createVoicesRouter({
        auth,
        allowedEmails,
        deepgramProvider: mockDeepgram,
        voiceIdResolver: () => activeVoice,
        presetsProvider: () => [
          {
            id: 'voice_indian_english_male',
            label: 'Indian English — Male',
            language: 'en',
            accent: 'Indian English',
            gender: 'male',
            previewAvailable: true,
          },
        ],
      }),
    );

    const ctx = await auth.$context;
    const user = await ctx.internalAdapter.createUser(
      { email: 'creator@example.com', name: 'Creator', emailVerified: true },
      { method: 'admin' },
    );
    const password = 'StrongPassword!1';
    await ctx.internalAdapter.linkAccount({
      accountId: user.id,
      providerId: 'credential',
      userId: user.id,
      password: await ctx.password.hash(password),
    });
    const signInRes = await request(app)
      .post('/api/auth/sign-in/email')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'creator@example.com', password });
    expect(signInRes.status).toBe(200);
    const setCookie = signInRes.headers['set-cookie'];
    const cookieHeader = Array.isArray(setCookie) ? setCookie.map((c) => c.split(';')[0]).join('; ') : String(setCookie);

    const r1 = await request(testApp)
      .get('/api/v1/voice-presets/voice_indian_english_male/preview')
      .set('Cookie', cookieHeader);
    expect(r1.status).toBe(200);
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenCalledTimes(1);
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenLastCalledWith(
      expect.objectContaining({ voiceId: 'flux-naveen-en' }),
    );

    activeVoice = 'flux-meena-en';
    const r2 = await request(testApp)
      .get('/api/v1/voice-presets/voice_indian_english_male/preview')
      .set('Cookie', cookieHeader);
    expect(r2.status).toBe(200);
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenCalledTimes(2);
    expect(mockDeepgram.synthesizeSpeech).toHaveBeenLastCalledWith(
      expect.objectContaining({ voiceId: 'flux-meena-en' }),
    );
  });
});
