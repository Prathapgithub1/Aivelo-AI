import { Router, type Router as ExpressRouter } from 'express';
import { healthRouter } from './health.route.js';

export const apiRouter: ExpressRouter = Router();

apiRouter.use(healthRouter);

// Future Phase 1 module routes will be registered here under /api/v1:
// - /auth (Better Auth handler)
// - /users, /preferences
// - /projects, /conversations, /brainstorming
// - /storyboards, /operations, /generation
// - /assets, /video-versions
