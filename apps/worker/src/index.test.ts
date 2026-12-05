import { describe, expect, it } from 'vitest';
import { createProcessorRegistry } from './processors/interfaces.js';

describe('Worker Foundation', () => {
  it('registers all 8 planned pipeline processors', () => {
    const registry = createProcessorRegistry();
    expect(registry.size).toBe(8);
    expect(registry.has('brainstorming')).toBe(true);
    expect(registry.has('rendering')).toBe(true);
    expect(registry.has('validation')).toBe(true);
  });
});
