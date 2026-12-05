import { describe, expect, it } from 'vitest';
import { createLogger } from './index.js';

describe('@aivelo/logger', () => {
  it('creates a structured pino logger for a service', () => {
    const logger = createLogger({ service: '@aivelo/test', level: 'silent' });
    expect(logger.level).toBe('silent');
    expect(typeof logger.info).toBe('function');
    expect(typeof logger.error).toBe('function');
  });
});
