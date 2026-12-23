import { Router, type Router as ExpressRouter } from 'express';
import type { RequireAuthOptions } from '../middleware/require-auth.js';
import { healthRouter } from './health.route.js';
import { createMeRouter } from './me.route.js';

export function createApiRouter(authOptions: RequireAuthOptions = {}): ExpressRouter {
  const router: ExpressRouter = Router();

  router.use(healthRouter);
  router.use(createMeRouter(authOptions));

  // Future Phase 1 module routes will be registered here under /api/v1:
  // - /me/preferences
  // - /projects, /conversations, /brainstorming
  // - /storyboards, /operations, /generation
  // - /assets, /video-versions

  return router;
}

export const apiRouter: ExpressRouter = createApiRouter();
