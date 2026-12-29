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
  createGenerationRouter,
  type CreateGenerationRouterOptions,
} from '../modules/generation/index.js';
import {
  createStoryboardsRouter,
  type CreateStoryboardsRouterOptions,
} from '../modules/storyboards/index.js';
import {
  createVideosRouter,
  type CreateVideosRouterOptions,
} from '../modules/videos/index.js';
import {
  createInstagramRouter,
  type CreateInstagramRouterOptions,
} from '../modules/instagram/index.js';
import {
  createPublishingRouter,
  type CreatePublishingRouterOptions,
} from '../modules/publishing/index.js';
import {
  createSchedulingRouter,
  type CreateSchedulingRouterOptions,
} from '../modules/scheduling/index.js';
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
  generationRepository?: CreateGenerationRouterOptions['generationRepository'];
  videosRepository?: CreateVideosRouterOptions['videosRepository'];
  assetsRepository?: CreateVideosRouterOptions['assetsRepository'];
  storageAdapter?: CreateVideosRouterOptions['storageAdapter'];
  videosDb?: CreateVideosRouterOptions['db'];
  localArtifactsRootDir?: CreateVideosRouterOptions['localArtifactsRootDir'];
  localMediaSigningSecret?: CreateVideosRouterOptions['localMediaSigningSecret'];
  jobDispatcher?: CreateGenerationRouterOptions['jobDispatcher'];
  workerServiceSecret?: CreateGenerationRouterOptions['workerServiceSecret'];
  idempotencyService?: CreateStoryboardsRouterOptions['idempotencyService'];
  geminiProvider?: CreateBrainstormingRouterOptions['geminiProvider'];
  instagramRepository?: CreateInstagramRouterOptions['instagramRepository'];
  metaOAuthProvider?: CreateInstagramRouterOptions['metaOAuthProvider'];
  tokenEncryptionSecret?: CreateInstagramRouterOptions['tokenEncryptionSecret'];
  frontendBaseUrl?: CreateInstagramRouterOptions['frontendBaseUrl'];
  allowDevTunnelCallback?: CreateInstagramRouterOptions['allowDevTunnelCallback'];
  publishingRepository?: CreatePublishingRouterOptions['publishingRepository'];
  publishingDb?: CreatePublishingRouterOptions['db'];
  schedulesRepository?: CreateSchedulingRouterOptions['schedulesRepository'];
  schedulingDb?: CreateSchedulingRouterOptions['db'];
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

  router.use(
    createGenerationRouter({
      auth: options.auth,
      allowedEmails: options.allowedEmails,
      logger: options.logger,
      projectsRepository: options.projectsRepository,
      storyboardsRepository: options.storyboardsRepository,
      generationRepository: options.generationRepository,
      idempotencyService: options.idempotencyService,
      jobDispatcher: options.jobDispatcher,
      workerServiceSecret: options.workerServiceSecret,
      recordEvent: options.recordEvent,
    }),
  );

  router.use(
    createVideosRouter({
      auth: options.auth,
      allowedEmails: options.allowedEmails,
      logger: options.logger,
      db: options.videosDb,
      projectsRepository: options.projectsRepository,
      videosRepository: options.videosRepository,
      assetsRepository: options.assetsRepository,
      storageAdapter: options.storageAdapter,
      localArtifactsRootDir: options.localArtifactsRootDir,
      localMediaSigningSecret: options.localMediaSigningSecret,
      workerServiceSecret: options.workerServiceSecret,
      recordEvent: options.recordEvent,
    }),
  );

  router.use(
    createInstagramRouter({
      auth: options.auth,
      allowedEmails: options.allowedEmails,
      logger: options.logger,
      instagramRepository: options.instagramRepository,
      metaOAuthProvider: options.metaOAuthProvider,
      tokenEncryptionSecret: options.tokenEncryptionSecret,
      frontendBaseUrl: options.frontendBaseUrl,
      allowDevTunnelCallback: options.allowDevTunnelCallback,
      schedulesRepository: options.schedulesRepository,
      recordEvent: options.recordEvent,
    }),
  );

  router.use(
    createPublishingRouter({
      auth: options.auth,
      allowedEmails: options.allowedEmails,
      logger: options.logger,
      projectsRepository: options.projectsRepository,
      videosRepository: options.videosRepository,
      instagramRepository: options.instagramRepository,
      publishingRepository: options.publishingRepository,
      schedulesRepository: options.schedulesRepository,
      db: options.publishingDb,
      idempotencyService: options.idempotencyService,
      jobDispatcher: options.jobDispatcher,
      workerServiceSecret: options.workerServiceSecret,
      recordEvent: options.recordEvent,
    }),
  );

  router.use(
    createSchedulingRouter({
      auth: options.auth,
      allowedEmails: options.allowedEmails,
      logger: options.logger,
      projectsRepository: options.projectsRepository,
      videosRepository: options.videosRepository,
      instagramRepository: options.instagramRepository,
      publishingRepository: options.publishingRepository,
      schedulesRepository: options.schedulesRepository,
      assetsRepository: options.assetsRepository,
      storageAdapter: options.storageAdapter,
      db: options.schedulingDb,
      idempotencyService: options.idempotencyService,
      workerServiceSecret: options.workerServiceSecret,
      recordEvent: options.recordEvent,
    }),
  );

  // Future Phase 2 module routes will be registered here under /api/v1.

  return router;
}

export const apiRouter: ExpressRouter = createApiRouter();
