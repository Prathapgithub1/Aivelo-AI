import { Router, type Router as ExpressRouter } from 'express';
import type { RequireAuthOptions } from '../middleware/require-auth.js';
import {
  createBrainstormingRouter,
  type CreateBrainstormingRouterOptions,
} from '../modules/brainstorming/index.js';
import {
  createVoicesRouter,
  type CreateVoicesRouterOptions,
  type UserPreferencesRepository,
} from '../modules/preferences/index.js';
import { createProjectsRouter, type ProjectsRepository } from '../modules/projects/index.js';
import {
  createStoryboardsRouter,
  type CreateStoryboardsRouterOptions,
} from '../modules/storyboards/index.js';
import { healthRouter } from './health.route.js';
import { createMeRouter } from './me.route.js';

export interface CreateApiRouterOptions extends RequireAuthOptions {
  projectsRepository?: ProjectsRepository;
  preferencesRepository?: UserPreferencesRepository;
  voicePresetsProvider?: CreateVoicesRouterOptions['presetsProvider'];
  deepgramProvider?: CreateVoicesRouterOptions['deepgramProvider'];
  conversationsRepository?: CreateBrainstormingRouterOptions['conversationsRepository'];
  operationsRepository?: CreateBrainstormingRouterOptions['operationsRepository'];
  storyboardsRepository?: CreateStoryboardsRouterOptions['storyboardsRepository'];
  idempotencyService?: CreateStoryboardsRouterOptions['idempotencyService'];
  geminiProvider?: CreateBrainstormingRouterOptions['geminiProvider'];
  recordEvent?: CreateBrainstormingRouterOptions['recordEvent'];
  logger?: CreateBrainstormingRouterOptions['logger'];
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
      deepgramProvider: options.deepgramProvider,
    }),
  );
  router.use(createProjectsRouter(options));
  router.use(
    createBrainstormingRouter({
      auth: options.auth,
      allowedEmails: options.allowedEmails,
      logger: options.logger,
      projectsRepository: options.projectsRepository,
      conversationsRepository: options.conversationsRepository,
      operationsRepository: options.operationsRepository,
      geminiProvider: options.geminiProvider,
      recordEvent: options.recordEvent,
    }),
  );

  router.use(
    createStoryboardsRouter({
      auth: options.auth,
      allowedEmails: options.allowedEmails,
      logger: options.logger,
      projectsRepository: options.projectsRepository,
      storyboardsRepository: options.storyboardsRepository,
      operationsRepository: options.operationsRepository,
      geminiProvider: options.geminiProvider,
      idempotencyService: options.idempotencyService,
      recordEvent: options.recordEvent,
    }),
  );

  // Future Phase 1 module routes will be registered here under /api/v1:
  // - /generation
  // - /assets, /videos

  return router;
}

export const apiRouter: ExpressRouter = createApiRouter();
