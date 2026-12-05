export const VIDEO_SPECS = {
  WIDTH: 1080,
  HEIGHT: 1920,
  ASPECT_RATIO: '9:16',
  FPS: 30,
  OUTPUT_FORMAT: 'mp4',
  MIN_DURATION_SECONDS: 60,
  MAX_DURATION_SECONDS: 90,
  LANGUAGE: 'en',
} as const;

export const API_CONFIG = {
  VERSION_PREFIX: '/api/v1',
  REQUEST_ID_HEADER: 'x-request-id',
  IDEMPOTENCY_KEY_HEADER: 'idempotency-key',
} as const;
