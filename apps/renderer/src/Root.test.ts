import { describe, expect, it } from 'vitest';
import { RENDERER_CONFIG } from './Root.js';

describe('Remotion Renderer Configuration', () => {
  it('uses 9:16 1080x1920 at 30 FPS', () => {
    expect(RENDERER_CONFIG.width).toBe(1080);
    expect(RENDERER_CONFIG.height).toBe(1920);
    expect(RENDERER_CONFIG.fps).toBe(30);
  });
});
