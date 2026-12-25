import { describe, expect, it } from 'vitest';
import type { CaptionCueDto } from '@aivelo/shared';
import { selectActiveCaption } from './CaptionLayer.js';

const CUES: CaptionCueDto[] = [
  {
    index: 1,
    lines: ['First cue'],
    text: 'First cue',
    startSeconds: 0.0,
    endSeconds: 2.0,
    sceneNumber: 1,
  },
  {
    index: 2,
    lines: ['Back-to-back cue'],
    text: 'Back-to-back cue',
    startSeconds: 2.02,
    endSeconds: 4.0,
    sceneNumber: 1,
  },
  {
    index: 3,
    lines: ['తెలుగు క్యాప్షన్'],
    text: 'తెలుగు క్యాప్షన్',
    startSeconds: 5.0,
    endSeconds: 7.0,
    sceneNumber: 2,
  },
];

describe('selectActiveCaption boundary behavior', () => {
  it('returns null when captions list is empty or outside all cue windows', () => {
    expect(selectActiveCaption([], 1.0)).toBeNull();
    expect(selectActiveCaption(CUES, 4.5)).toBeNull();
  });

  it('caps hold padding at nextCue.startSeconds so adjacent cues are never delayed', () => {
    // At 2.01s, cue 1 is still active (before cue 2 starts at 2.02s)
    expect(selectActiveCaption(CUES, 2.01)?.cue.index).toBe(1);
    expect(selectActiveCaption(CUES, 2.01)?.effectiveEndSeconds).toBe(2.02);

    // At exactly 2.02s, cue 2 MUST take over immediately (not stuck on cue 1 until 2.08s)
    expect(selectActiveCaption(CUES, 2.02)?.cue.index).toBe(2);
  });

  it('applies full hold padding when a gap follows a cue and supports Telugu captions', () => {
    expect(selectActiveCaption(CUES, 4.05)?.cue.index).toBe(2);
    expect(selectActiveCaption(CUES, 5.5)?.cue.text).toBe('తెలుగు క్యాప్షన్');
  });
});
