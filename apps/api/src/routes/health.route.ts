import { Router, type Router as ExpressRouter } from 'express';
import type { HealthResponse } from '@aivelo/shared';
import { apiEnv } from '../config/env.js';
import { getDatabaseHealth } from '../database/connection.js';

export const healthRouter: ExpressRouter = Router();

healthRouter.get('/health', (_req, res) => {
  const dbStatus = getDatabaseHealth(Boolean(apiEnv.MONGODB_URI));

  const response: HealthResponse = {
    status: dbStatus === 'disconnected' ? 'degraded' : 'ok',
    service: '@aivelo/api',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    checks: {
      database: dbStatus,
    },
  };

  res.status(200).json(response);
});
