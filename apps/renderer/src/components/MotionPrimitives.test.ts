import { describe, expect, it } from 'vitest';
import { normalizeSceneCaptions, resolveActiveNodeIndex } from './MotionPrimitives.js';

describe('MotionPrimitives helpers', () => {
  it('normalizes captions into scene-relative timestamps', () => {
    const normalized = normalizeSceneCaptions(
      [
        { index: 0, sceneNumber: 1, lines: ['Before scene'], text: 'Before scene', startSeconds: 0, endSeconds: 4 },
        { index: 1, sceneNumber: 2, lines: ['First step binary'], text: 'First step binary', startSeconds: 5, endSeconds: 8 },
        { index: 2, sceneNumber: 3, lines: ['After scene'], text: 'After scene', startSeconds: 15, endSeconds: 20 },
      ],
      5,
      12,
    );
    expect(normalized).toEqual([
      { text: 'First step binary', startSeconds: 0, endSeconds: 3 },
    ]);
  });

  it('highlights the node matching the active Deepgram caption cue', () => {
    const idx = resolveActiveNodeIndex({
      nodes: ['Initialize pointers', 'Calculate midpoint', 'Compare target value'],
      frame: 60, // 2.0s at 30fps
      fps: 30,
      durationInFrames: 180,
      captions: [
        { startSeconds: 0, endSeconds: 1.5, text: 'Start by setting pointers' },
        { startSeconds: 1.5, endSeconds: 3.5, text: 'Now we calculate the midpoint' },
      ],
    });
    expect(idx).toBe(1);
  });

  it('falls back to frame progression when no caption matches', () => {
    const idx = resolveActiveNodeIndex({
      nodes: ['Step A', 'Step B', 'Step C'],
      frame: 150,
      fps: 30,
      durationInFrames: 180,
      captions: [],
    });
    expect(idx).toBe(2);
  });
});
