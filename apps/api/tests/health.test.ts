import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

describe('API Health Endpoint', () => {
  const app = createApp();

  it('GET /api/v1/health responds with service status', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(['ok', 'degraded']).toContain(response.body.status);
    expect(response.body.service).toBe('@aivelo/api');
    expect(['connected', 'disconnected', 'unconfigured']).toContain(response.body.checks.database);
    expect(typeof response.body.timestamp).toBe('string');
    expect(response.headers['x-request-id']).toBeDefined();
  });

  it('returns 404 JSON error for unknown routes', async () => {
    const response = await request(app).get('/api/v1/non-existent');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
