import { Router, type Router as ExpressRouter } from 'express';
import type { RequireAuthOptions } from '../middleware/require-auth.js';
import {
  createVoicesRouter,
  type CreateVoicesRouterOptions,
  type UserPreferencesRepository,
} from '../modules/preferences/index.js';
import { createProjectsRouter, type ProjectsRepository } from '../modules/projects/index.js';
import { healthRouter } from './health.route.js';
import { createMeRouter } from './me.route.js';

export interface CreateApiRouterOptions extends RequireAuthOptions {
  projectsRepository?: ProjectsRepository;
  preferencesRepository?: UserPreferencesRepository;
  voicePresetsProvider?: CreateVoicesRouterOptions['presetsProvider'];
}

export function createApiRouter(options: CreateApiRouterOptions = {}): ExpressRouter {
  const router: ExpressRouter = Router();

  router.use(healthRouter);
  router.use(
    createMeRouter({
      auth: options.auth,
      allowedEmails: options.allowedEmails,
      preferencesRepository: options.preferencesRepository,
    }),
  );
  router.use(
    createVoicesRouter({
      auth: options.auth,
      allowedEmails: options.allowedEmails,
      presetsProvider: options.voicePresetsProvider,
    }),
  );
  router.use(createProjectsRouter(options));

  // Future Phase 1 module routes will be registered here under /api/v1:
  // - /conversations, /brainstorms
  // - /storyboards, /operations, /generation
  // - /assets, /videos

  return router;
}

export const apiRouter: ExpressRouter = createApiRouter();
