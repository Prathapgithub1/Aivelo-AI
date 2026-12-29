import { toNodeHandler } from 'better-auth/node';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { createLogger, type Logger } from '@aivelo/logger';
import { AUTH_BASE_PATH, getAuth, type AiveloAuth } from './config/auth.js';
import { apiEnv, parseWebOrigins } from './config/env.js';
import { AppError, createErrorHandler } from './middleware/error-handler.js';
import { requestIdMiddleware } from './middleware/request-id.js';
import type { CreateBrainstormingRouterOptions } from './modules/brainstorming/index.js';
import type { CreateGenerationRouterOptions } from './modules/generation/index.js';
import type { CreateInstagramRouterOptions } from './modules/instagram/index.js';
import type { CreatePublishingRouterOptions } from './modules/publishing/index.js';
import type { CreateSchedulingRouterOptions } from './modules/scheduling/index.js';
import type { CreateStoryboardsRouterOptions } from './modules/storyboards/index.js';
import type { CreateVideosRouterOptions } from './modules/videos/index.js';
import type {
  CreateVoicesRouterOptions,
  UserPreferencesRepository,
} from './modules/preferences/index.js';
import type { ProjectsRepository } from './modules/projects/index.js';
import { createApiRouter } from './routes/index.js';

export interface CreateAppOptions {
  logger?: Logger;
  auth?: AiveloAuth;
  allowedEmails?: ReadonlySet<string>;
  allowedOrigins?: string[];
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
}

export function createApp(options: CreateAppOptions = {}): Express {
  const logger = options.logger ?? createLogger({ service: '@aivelo/api' });
  const allowedOrigins = options.allowedOrigins ?? parseWebOrigins(apiEnv.WEB_ORIGIN);
  const app = express();

  app.disable('x-powered-by');
  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow non-browser requests with no Origin header (e.g. curl, server health checks).
        if (!origin) {
          callback(null, true);
          return;
        }
        if (allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    }),
  );

  // Mount Better Auth handler BEFORE express.json() so it can read the raw body stream.
  app.all(`${AUTH_BASE_PATH}/*`, (req, res, next) => {
    const requestOrigin = req.headers.origin;
    if (requestOrigin && !allowedOrigins.includes(requestOrigin)) {
      next(new AppError(403, 'FORBIDDEN', 'Origin is not allowed.'));
      return;
    }

    try {
      const auth = options.auth ?? getAuth();
      void toNodeHandler(auth)(req, res).catch(next);
    } catch (error) {
      next(error);
    }
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(
    pinoHttp({
      logger,
      customProps: (_req, res) => ({
        requestId: res.locals.requestId,
      }),
    }),
  );

  app.use(
    apiEnv.API_BASE_PATH,
    createApiRouter({
      auth: options.auth,
      allowedEmails: options.allowedEmails,
      projectsRepository: options.projectsRepository,
      preferencesRepository: options.preferencesRepository,
      voicePresetsProvider: options.voicePresetsProvider,
      deepgramProvider: options.deepgramProvider,
      conversationsRepository: options.conversationsRepository,
      operationsRepository: options.operationsRepository,
      storyboardsRepository: options.storyboardsRepository,
      generationRepository: options.generationRepository,
      videosRepository: options.videosRepository,
      assetsRepository: options.assetsRepository,
      storageAdapter: options.storageAdapter,
      videosDb: options.videosDb,
      localArtifactsRootDir: options.localArtifactsRootDir,
      localMediaSigningSecret: options.localMediaSigningSecret,
      jobDispatcher: options.jobDispatcher,
      workerServiceSecret: options.workerServiceSecret,
      idempotencyService: options.idempotencyService,
      geminiProvider: options.geminiProvider,
      instagramRepository: options.instagramRepository,
      metaOAuthProvider: options.metaOAuthProvider,
      tokenEncryptionSecret: options.tokenEncryptionSecret,
      frontendBaseUrl: options.frontendBaseUrl,
      allowDevTunnelCallback: options.allowDevTunnelCallback,
      publishingRepository: options.publishingRepository,
      publishingDb: options.publishingDb,
      schedulesRepository: options.schedulesRepository,
      schedulingDb: options.schedulingDb,
      recordEvent: options.recordEvent,
      logger,
    }),
  );

  app.use((_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'Route not found.'));
  });

  app.use(createErrorHandler(logger));

  return app;
}
