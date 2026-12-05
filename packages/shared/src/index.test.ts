import { describe, expect, it } from 'vitest';
import { healthResponseSchema, VIDEO_SPECS } from './index.js';

describe('@aivelo/shared', () => {
  it('validates health response payloads', () => {
    const parsed = healthResponseSchema.parse({
      status: 'ok',
      service: '@aivelo/api',
      timestamp: new Date().toISOString(),
      uptimeSeconds: 12,
    });
    expect(parsed.status).toBe('ok');
  });

  it('defines 9:16 1080x1920 @ 30 FPS video specs', () => {
    expect(VIDEO_SPECS.WIDTH).toBe(1080);
    expect(VIDEO_SPECS.HEIGHT).toBe(1920);
    expect(VIDEO_SPECS.FPS).toBe(30);
  });
});
