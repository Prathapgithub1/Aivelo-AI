import { Router, type Router as ExpressRouter } from 'express';
import type { HealthResponse } from '@aivelo/shared';
import { getDatabaseHealth } from '../config/database.js';

export const healthRouter: ExpressRouter = Router();

healthRouter.get('/health', (_req, res) => {
  const dbStatus = getDatabaseHealth();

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
