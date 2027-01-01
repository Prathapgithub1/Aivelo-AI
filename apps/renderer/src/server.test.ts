import { describe, expect, it, vi } from 'vitest';
import { createRendererServer } from './server.js';

describe('@aivelo/renderer HTTP server', () => {
  it('serves GET /health and rejects unauthenticated POST /render', async () => {
    const server = createRendererServer({
      workerSecret: 'test-secret',
      renderFn: vi.fn(),
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const health = await fetch(`http://127.0.0.1:${port}/health`);
      expect(health.status).toBe(200);
      const healthJson = (await health.json()) as { status: string; service: string };
      expect(healthJson).toEqual({ status: 'ok', service: '@aivelo/renderer' });

      const unauth = await fetch(`http://127.0.0.1:${port}/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(unauth.status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
