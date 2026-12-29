import crypto from 'node:crypto';
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
  type Router as ExpressRouter,
} from 'express';
import { ObjectId, type Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import {
  AssetStatus,
  InstagramConnectionStatus,
  PublishIntentStatus,
  VideoStatus,
  createPublishIntentSchema,
  projectIdParamsSchema,
  publishIntentIdParamsSchema,
  reconcilePublishIntentSchema,
  type CreatePublishIntentInput,
  type ReconcilePublishIntentInput,
} from '@aivelo/shared';
import { getDatabase } from '../../config/database.js';
import { apiEnv } from '../../config/env.js';
import { AppError } from '../../middleware/error-handler.js';
import {
  createRequireAuth,
  getAuthenticatedUser,
  type RequireAuthOptions,
} from '../../middleware/require-auth.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { DurableMongoJobDispatcher, type JobDispatcher } from '../../queues/job-dispatcher.js';
import { sendData } from '../../utils/api-response.js';
import { WORKER_SECRET_HEADER } from '../generation/generation.routes.js';
import {
  IdempotencyService,
  extractIdempotencyKey,
  requireIdempotencyKey,
} from '../idempotency/index.js';
import { MongoInstagramRepository, type InstagramRepository } from '../instagram/index.js';
import { recordOperationEvent, type RecordOperationEventInput } from '../operations/index.js';
import { MongoProjectsRepository, type ProjectsRepository } from '../projects/index.js';
import {
  MongoSchedulesRepository,
  type SchedulesRepository,
} from '../scheduling/scheduling.repository.js';
import { MongoVideosRepository, type VideosRepository } from '../videos/index.js';
import {
  createDefaultStorageAdapter,
  MongoAssetsRepository,
  type AssetsRepository,
  type ObjectStorageAdapter,
} from '../assets/index.js';
import { MongoPublishingRepository, type PublishingRepository } from './publishing.repository.js';

export interface CreatePublishingRouterOptions extends RequireAuthOptions {
  logger?: Logger;
  db?: Db;
  projectsRepository?: ProjectsRepository;
  videosRepository?: VideosRepository;
  instagramRepository?: InstagramRepository;
  publishingRepository?: PublishingRepository;
  schedulesRepository?: SchedulesRepository;
  assetsRepository?: AssetsRepository;
  storageAdapter?: ObjectStorageAdapter;
  idempotencyService?: IdempotencyService;
  jobDispatcher?: JobDispatcher;
  workerServiceSecret?: string;
  recordEvent?: (input: RecordOperationEventInput) => Promise<void>;
}

function getEffectiveWorkerSecret(override?: string): string | null {
  const configured = override?.trim() || apiEnv.WORKER_SERVICE_SECRET?.trim();
  if (configured) return configured;
  if (apiEnv.NODE_ENV === 'production') return null;
  const base = apiEnv.BETTER_AUTH_SECRET?.trim() || 'aivelo-local-dev-worker-secret';
  return crypto.createHash('sha256').update(`worker:${base}`).digest('hex');
}

function timingSafeMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createPublishingRouter(
  options: CreatePublishingRouterOptions = {},
): ExpressRouter {
  const router: ExpressRouter = Router();
  const logger = options.logger ?? createLogger({ service: '@aivelo/api' });
  const requireAuthMiddleware = createRequireAuth(options);

  const getDb = (): Db => options.db ?? getDatabase();
  const getProjectsRepo = (): ProjectsRepository =>
    options.projectsRepository ?? new MongoProjectsRepository(getDb());
  const getVideosRepo = (): VideosRepository =>
    options.videosRepository ?? new MongoVideosRepository(getDb());
  const getInstagramRepo = (): InstagramRepository =>
    options.instagramRepository ?? new MongoInstagramRepository(getDb());
  const getPublishingRepo = (): PublishingRepository =>
    options.publishingRepository ?? new MongoPublishingRepository(getDb());
  const getSchedulesRepo = (): SchedulesRepository =>
    options.schedulesRepository ?? new MongoSchedulesRepository(getDb());
  const getAssetsRepo = (): AssetsRepository =>
    options.assetsRepository ?? new MongoAssetsRepository(getDb());
  const getStorage = (): ObjectStorageAdapter =>
    options.storageAdapter ?? createDefaultStorageAdapter();
  const getDispatcher = (): JobDispatcher =>
    options.jobDispatcher ?? new DurableMongoJobDispatcher(logger);
  const getIdempotencyService = (): IdempotencyService | null => {
    if (options.idempotencyService) return options.idempotencyService;
    try {
      return new IdempotencyService(getDb());
    } catch {
      return null;
    }
  };

  const writeEvent = async (input: RecordOperationEventInput): Promise<void> => {
    try {
      if (options.recordEvent) {
        await options.recordEvent(input);
      } else {
        await recordOperationEvent(getDb(), input);
      }
    } catch (err) {
      logger.warn({ err, eventType: input.eventType }, 'Failed to record publishing event.');
    }
  };

  const requireWorkerAuth = (req: Request, _res: Response, next: NextFunction): void => {
    const expected = getEffectiveWorkerSecret(options.workerServiceSecret);
    const provided = req.header(WORKER_SECRET_HEADER)?.trim() ?? '';
    if (!expected || !provided || !timingSafeMatch(expected, provided)) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Invalid worker service credentials.'));
      return;
    }
    next();
  };

  // POST /projects/:projectId/publish-intents (202 Accepted)
  router.post(
    '/projects/:projectId/publish-intents',
    requireAuthMiddleware,
    requireIdempotencyKey,
    validateParams(projectIdParamsSchema),
    validateBody(createPublishIntentSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const body = req.body as CreatePublishIntentInput;
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const project = await getProjectsRepo().findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const video = await getVideosRepo().findById({
          ownerId: user.id,
          projectId,
          videoVersionId: body.videoVersionId,
        });
        if (!video) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Video version not found.'));
          return;
        }

        if (video.status !== VideoStatus.APPROVED || !video.outputValidated) {
          next(
            new AppError(
              409,
              'CONFLICT',
              'Only an approved, validated video version can be published to Instagram.',
            ),
          );
          return;
        }

        const igConn = await getInstagramRepo().findByOwner(user.id);
        if (
          !igConn.id ||
          igConn.status !== InstagramConnectionStatus.CONNECTED ||
          !igConn.eligibleForPublishing ||
          !igConn.igUserId
        ) {
          next(
            new AppError(
              409,
              'CONFLICT',
              igConn.ineligibilityReason ||
                'Connect an eligible Instagram Professional account before publishing.',
            ),
          );
          return;
        }

        const idempotency = getIdempotencyService();
        const idempotencyKey = extractIdempotencyKey(req);
        let reservedRecordId: string | null = null;

        if (idempotency && idempotencyKey) {
          const check = await idempotency.checkOrReserve({
            ownerId: user.id,
            scope: `publish_intent_create:${projectId}`,
            key: idempotencyKey,
            payload: {
              videoVersionId: body.videoVersionId,
              caption: body.caption,
            },
          });

          if (check.kind === 'replay') {
            if (check.record.resourceId) {
              const existing = await getPublishingRepo().findById({
                ownerId: user.id,
                publishIntentId: check.record.resourceId,
              });
              if (existing) {
                sendData(res, 202, existing);
                return;
              }
            }
            next(
              new AppError(
                409,
                'CONFLICT',
                'A matching publish request is already in progress. Please retry in a moment.',
              ),
            );
            return;
          }
          reservedRecordId = check.recordId;
        }

        const [blockingIntent, blockingSchedule] = await Promise.all([
          getPublishingRepo().findBlockingIntent({
            ownerId: user.id,
            videoVersionId: video.id,
            igUserId: igConn.igUserId,
          }),
          getSchedulesRepo().findBlockingSchedule({
            ownerId: user.id,
            videoVersionId: video.id,
            igUserId: igConn.igUserId,
          }),
        ]);
        if (blockingIntent || blockingSchedule) {
          if (reservedRecordId && idempotency) {
            await idempotency.release(reservedRecordId).catch(() => {});
          }
          if (blockingIntent) {
            next(
              new AppError(
                409,
                'CONFLICT',
                blockingIntent.status === PublishIntentStatus.OUTCOME_UNKNOWN
                  ? 'A previous publish attempt has an uncertain outcome. Check your Instagram profile before trying again.'
                  : 'A publish request for this video and Instagram account is already in progress.',
                { blockingIntentId: blockingIntent.id, blockingStatus: blockingIntent.status },
              ),
            );
            return;
          }
          next(
            new AppError(
              409,
              'CONFLICT',
              'This video already has an active or uncertain schedule for this Instagram account. Cancel or resolve it before posting now.',
              {
                blockingScheduleId: blockingSchedule!.id,
                blockingStatus: blockingSchedule!.status,
              },
            ),
          );
          return;
        }

        let intent;
        try {
          intent = await getPublishingRepo().createIntent({
            ownerId: user.id,
            projectId,
            videoVersionId: video.id,
            videoAssetId: video.videoAssetId,
            videoSha256: video.sha256Checksum,
            instagramConnectionId: igConn.id,
            igUserId: igConn.igUserId,
            igUsername: igConn.igUsername,
            caption: body.caption,
          });
        } catch (err) {
          if (reservedRecordId && idempotency) {
            await idempotency.release(reservedRecordId).catch(() => {});
          }
          if (
            typeof err === 'object' &&
            err !== null &&
            'code' in err &&
            (err as { code?: unknown }).code === 11000
          ) {
            next(
              new AppError(
                409,
                'CONFLICT',
                'A publish request for this video and Instagram account is already in progress or has an uncertain outcome.',
              ),
            );
            return;
          }
          throw err;
        }

        try {
          await getDispatcher().dispatch({
            jobType: 'INSTAGRAM_PUBLISH',
            operationId: intent.id,
            projectId,
            ownerId: user.id,
            data: {
              publishIntentId: intent.id,
              videoVersionId: video.id,
              igUserId: igConn.igUserId,
            },
          });
        } catch (err) {
          await getPublishingRepo()
            .deleteQueuedIntent({ ownerId: user.id, publishIntentId: intent.id })
            .catch(() => {});
          if (reservedRecordId && idempotency) {
            await idempotency.release(reservedRecordId).catch(() => {});
          }
          throw err;
        }

        await writeEvent({
          ownerId: user.id,
          entityType: 'publish_intent',
          entityId: intent.id,
          actorType: 'USER',
          eventType: 'PUBLISH_INTENT_QUEUED',
          correlationId,
          safeMetadata: { videoVersionId: video.id, igUserId: igConn.igUserId },
        });

        const envelope = {
          data: intent,
          meta: { ...(correlationId ? { requestId: correlationId } : {}) },
        };

        if (reservedRecordId && idempotency) {
          await idempotency.complete({
            recordId: reservedRecordId,
            resourceType: 'PUBLISH_INTENT',
            resourceId: intent.id,
            responseStatus: 202,
            responseBody: envelope,
          });
        }

        res.status(202).json(envelope);
      } catch (err) {
        next(err);
      }
    },
  );

  // GET /projects/:projectId/publish-intents
  router.get(
    '/projects/:projectId/publish-intents',
    requireAuthMiddleware,
    validateParams(projectIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const project = await getProjectsRepo().findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }
        const intents = await getPublishingRepo().listByProject({ ownerId: user.id, projectId });
        sendData(res, 200, intents);
      } catch (err) {
        next(err);
      }
    },
  );

  // GET /publish-intents
  router.get('/publish-intents', requireAuthMiddleware, async (req, res, next) => {
    try {
      const user = getAuthenticatedUser(req);
      const intents = await getPublishingRepo().listByOwner({ ownerId: user.id });
      sendData(res, 200, intents);
    } catch (err) {
      next(err);
    }
  });

  // GET /publish-intents/:publishIntentId
  router.get(
    '/publish-intents/:publishIntentId',
    requireAuthMiddleware,
    validateParams(publishIntentIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { publishIntentId } = req.params as { publishIntentId: string };
        const intent = await getPublishingRepo().findById({
          ownerId: user.id,
          publishIntentId,
        });
        if (!intent) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Publish intent not found.'));
          return;
        }
        sendData(res, 200, intent);
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /internal/v1/publish-intents/:publishIntentId/reconcile
  router.post(
    '/internal/v1/publish-intents/:publishIntentId/reconcile',
    requireWorkerAuth,
    validateParams(publishIntentIdParamsSchema),
    validateBody(reconcilePublishIntentSchema),
    async (req, res, next) => {
      try {
        const { publishIntentId } = req.params as { publishIntentId: string };
        const body = req.body as ReconcilePublishIntentInput;
        const result = await getPublishingRepo().reconcileIntent({
          publishIntentId,
          input: body,
        });

        if (result.kind === 'not_found') {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Publish intent not found.'));
          return;
        }
        if (result.kind === 'conflict') {
          next(new AppError(409, 'CONFLICT', result.message));
          return;
        }

        sendData(res, 200, result.intent);
      } catch (err) {
        next(err);
      }
    },
  );

  // GET /internal/v1/publish-intents/:publishIntentId/media-url
  router.get(
    '/internal/v1/publish-intents/:publishIntentId/media-url',
    requireWorkerAuth,
    validateParams(publishIntentIdParamsSchema),
    async (req, res, next) => {
      try {
        const { publishIntentId } = req.params as { publishIntentId: string };
        if (!ObjectId.isValid(publishIntentId)) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Publish intent not found.'));
          return;
        }
        const parsedIntentId = new ObjectId(publishIntentId);
        if (parsedIntentId.toHexString() !== publishIntentId.toLowerCase()) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Publish intent not found.'));
          return;
        }
        const db = getDb();
        const rawIntent = await db.collection('publishIntents').findOne({
          _id: parsedIntentId,
        });
        if (!rawIntent) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Publish intent not found.'));
          return;
        }
        const asset = await getAssetsRepo().findById({
          ownerId: String(rawIntent.ownerId),
          assetId: String(rawIntent.videoAssetId),
        });
        if (!asset || asset.storageProvider !== 's3' || asset.status !== AssetStatus.AVAILABLE) {
          sendData(res, 200, { url: null });
          return;
        }
        const storage = getStorage();
        const exists = await storage.exists(asset.objectKey);
        if (!exists) {
          await getAssetsRepo().markStatus({
            ownerId: String(rawIntent.ownerId),
            assetId: asset.id,
            status: AssetStatus.MISSING,
          });
          sendData(res, 200, { url: null });
          return;
        }
        const signed = await storage.createSignedGetUrl({
          assetId: asset.id,
          objectKey: asset.objectKey,
          contentType: asset.contentType || 'video/mp4',
          disposition: 'inline',
          expiresInSeconds: 900,
        });
        sendData(res, 200, { url: signed.url });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
