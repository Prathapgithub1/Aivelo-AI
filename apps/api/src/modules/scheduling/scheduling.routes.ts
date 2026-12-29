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
  ScheduleStatus,
  VideoStatus,
  createScheduleSchema,
  projectIdParamsSchema,
  reconcileScheduleSchema,
  scheduleIdParamsSchema,
  updateScheduleSchema,
  type CreateScheduleInput,
  type ReconcileScheduleInput,
  type UpdateScheduleInput,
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
import { MongoPublishingRepository, type PublishingRepository } from '../publishing/index.js';
import { MongoVideosRepository, type VideosRepository } from '../videos/index.js';
import {
  createDefaultStorageAdapter,
  MongoAssetsRepository,
  type AssetsRepository,
  type ObjectStorageAdapter,
} from '../assets/index.js';
import {
  MongoSchedulesRepository,
  SCHEDULES_COLLECTION,
  type SchedulesRepository,
} from './scheduling.repository.js';

export interface CreateSchedulingRouterOptions extends RequireAuthOptions {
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

function parseFutureScheduledDate(raw: string): Date {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, 'VALIDATION_ERROR', 'scheduledAt must be a valid ISO-8601 date-time.');
  }
  if (parsed.getTime() <= Date.now()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Scheduled time must be in the future.',
    );
  }
  return parsed;
}

export function createSchedulingRouter(
  options: CreateSchedulingRouterOptions = {},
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
      logger.warn({ err, eventType: input.eventType }, 'Failed to record scheduling event.');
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

  // POST /projects/:projectId/schedules (201 Created)
  router.post(
    '/projects/:projectId/schedules',
    requireAuthMiddleware,
    requireIdempotencyKey,
    validateParams(projectIdParamsSchema),
    validateBody(createScheduleSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const body = req.body as CreateScheduleInput;
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const scheduledAtDate = parseFutureScheduledDate(body.scheduledAt);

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
              'Only an approved, validated video version can be scheduled.',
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
                'Connect an eligible Instagram Professional account before scheduling.',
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
            scope: `schedule_create:${projectId}`,
            key: idempotencyKey,
            payload: {
              videoVersionId: body.videoVersionId,
              caption: body.caption,
              scheduledAt: scheduledAtDate.toISOString(),
              timezone: body.timezone,
            },
          });

          if (check.kind === 'replay') {
            if (check.record.resourceId) {
              const existing = await getSchedulesRepo().findById({
                ownerId: user.id,
                scheduleId: check.record.resourceId,
              });
              if (existing) {
                sendData(res, 201, existing);
                return;
              }
            }
            next(
              new AppError(
                409,
                'CONFLICT',
                'A matching schedule request is already in progress.',
              ),
            );
            return;
          }
          reservedRecordId = check.recordId;
        }

        const [blockingSchedule, blockingIntent] = await Promise.all([
          getSchedulesRepo().findBlockingSchedule({
            ownerId: user.id,
            videoVersionId: video.id,
            igUserId: igConn.igUserId,
          }),
          getPublishingRepo().findBlockingIntent({
            ownerId: user.id,
            videoVersionId: video.id,
            igUserId: igConn.igUserId,
          }),
        ]);

        if (blockingSchedule || blockingIntent) {
          if (idempotency && reservedRecordId) {
            await idempotency.release(reservedRecordId);
          }
          next(
            new AppError(
              409,
              'CONFLICT',
              'This video already has an active schedule or publish attempt for this Instagram account.',
            ),
          );
          return;
        }

        let schedule;
        try {
          schedule = await getSchedulesRepo().createSchedule({
            ownerId: user.id,
            projectId,
            videoVersionId: video.id,
            videoAssetId: video.videoAssetId,
            videoSha256: video.sha256Checksum,
            instagramConnectionId: igConn.id,
            igUserId: igConn.igUserId,
            igUsername: igConn.igUsername,
            caption: body.caption,
            scheduledAt: scheduledAtDate,
            timezone: body.timezone,
          });
        } catch (err) {
          if (idempotency && reservedRecordId) {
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
                'This video already has an active or uncertain schedule for this Instagram account.',
              ),
            );
            return;
          }
          throw err;
        }

        if (idempotency && reservedRecordId) {
          try {
            await idempotency.complete({
              recordId: reservedRecordId,
              resourceType: 'schedule',
              resourceId: schedule.id,
              responseStatus: 201,
            });
          } catch (completeErr) {
            await idempotency.release(reservedRecordId).catch(() => {});
            throw completeErr;
          }
        }

        await writeEvent({
          ownerId: user.id,
          entityType: 'schedule',
          entityId: schedule.id,
          actorType: 'USER',
          eventType: 'SCHEDULE_CREATED',
          correlationId,
          safeMetadata: {
            projectId,
            videoVersionId: video.id,
            scheduledAt: schedule.scheduledAt,
            timezone: schedule.timezone,
          },
        });

        sendData(res, 201, schedule);
      } catch (err) {
        next(err);
      }
    },
  );

  // GET /schedules
  router.get('/schedules', requireAuthMiddleware, async (req, res, next) => {
    try {
      const user = getAuthenticatedUser(req);
      const statusParam =
        typeof req.query.status === 'string' && req.query.status.trim()
          ? (req.query.status.trim() as ScheduleStatus)
          : undefined;
      if (statusParam && !Object.values(ScheduleStatus).includes(statusParam)) {
        next(new AppError(400, 'VALIDATION_ERROR', 'Invalid schedule status filter.'));
        return;
      }
      const schedules = await getSchedulesRepo().listByOwner({
        ownerId: user.id,
        status: statusParam,
      });
      sendData(res, 200, schedules);
    } catch (err) {
      next(err);
    }
  });

  // GET /projects/:projectId/schedules
  router.get(
    '/projects/:projectId/schedules',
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
        const schedules = await getSchedulesRepo().listByProject({
          ownerId: user.id,
          projectId,
        });
        sendData(res, 200, schedules);
      } catch (err) {
        next(err);
      }
    },
  );

  // GET /schedules/:scheduleId
  router.get(
    '/schedules/:scheduleId',
    requireAuthMiddleware,
    validateParams(scheduleIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { scheduleId } = req.params as { scheduleId: string };
        const schedule = await getSchedulesRepo().findById({ ownerId: user.id, scheduleId });
        if (!schedule) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Schedule not found.'));
          return;
        }
        sendData(res, 200, schedule);
      } catch (err) {
        next(err);
      }
    },
  );

  // PATCH /schedules/:scheduleId (pre-claim only)
  router.patch(
    '/schedules/:scheduleId',
    requireAuthMiddleware,
    validateParams(scheduleIdParamsSchema),
    validateBody(updateScheduleSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { scheduleId } = req.params as { scheduleId: string };
        const body = req.body as UpdateScheduleInput;
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const scheduledAtDate =
          body.scheduledAt !== undefined ? parseFutureScheduledDate(body.scheduledAt) : undefined;

        const existing = await getSchedulesRepo().findById({ ownerId: user.id, scheduleId });
        if (!existing) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Schedule not found.'));
          return;
        }

        let resumeFromPaused = false;
        let reconnectFields:
          | {
              instagramConnectionId: string;
              igUserId: string;
              igUsername: string | null;
            }
          | undefined;

        if (existing.status === ScheduleStatus.PAUSED) {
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
                'Reconnect an eligible Instagram Professional account before resuming this paused schedule.',
              ),
            );
            return;
          }

          const effectiveScheduledAt = scheduledAtDate ?? new Date(existing.scheduledAt);
          if (
            Number.isNaN(effectiveScheduledAt.getTime()) ||
            effectiveScheduledAt.getTime() <= Date.now()
          ) {
            next(
              new AppError(
                400,
                'VALIDATION_ERROR',
                'Scheduled time must be in the future to resume a paused schedule.',
              ),
            );
            return;
          }

          const [blockingIntent, blockingSchedule] = await Promise.all([
            getPublishingRepo().findBlockingIntent({
              ownerId: user.id,
              videoVersionId: existing.videoVersionId,
              igUserId: igConn.igUserId,
            }),
            getSchedulesRepo().findBlockingSchedule({
              ownerId: user.id,
              videoVersionId: existing.videoVersionId,
              igUserId: igConn.igUserId,
            }),
          ]);

          if (blockingIntent || (blockingSchedule && blockingSchedule.id !== existing.id)) {
            next(
              new AppError(
                409,
                'CONFLICT',
                'This video already has an active schedule or publish attempt for this Instagram account.',
              ),
            );
            return;
          }

          resumeFromPaused = true;
          reconnectFields = {
            instagramConnectionId: igConn.id,
            igUserId: igConn.igUserId,
            igUsername: igConn.igUsername,
          };
        }

        const result = await getSchedulesRepo().reschedule({
          ownerId: user.id,
          scheduleId,
          scheduledAt: scheduledAtDate,
          timezone: body.timezone,
          caption: body.caption,
          resumeFromPaused,
          ...reconnectFields,
        });

        if (result.kind === 'not_found') {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Schedule not found.'));
          return;
        }
        if (result.kind === 'conflict') {
          next(new AppError(409, 'CONFLICT', result.message));
          return;
        }

        await writeEvent({
          ownerId: user.id,
          entityType: 'schedule',
          entityId: scheduleId,
          actorType: 'USER',
          eventType: 'SCHEDULE_UPDATED',
          correlationId,
          safeMetadata: {
            scheduledAt: result.schedule.scheduledAt,
            timezone: result.schedule.timezone,
            resumed: resumeFromPaused,
          },
        });

        sendData(res, 200, result.schedule);
      } catch (err) {
        next(err);
      }
    },
  );

  // DELETE /schedules/:scheduleId (atomic cancel)
  router.delete(
    '/schedules/:scheduleId',
    requireAuthMiddleware,
    validateParams(scheduleIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { scheduleId } = req.params as { scheduleId: string };
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const result = await getSchedulesRepo().cancelAtomic({
          ownerId: user.id,
          scheduleId,
        });

        if (result.kind === 'not_found') {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Schedule not found.'));
          return;
        }
        if (result.kind === 'conflict') {
          next(new AppError(409, 'CONFLICT', result.message));
          return;
        }

        await writeEvent({
          ownerId: user.id,
          entityType: 'schedule',
          entityId: scheduleId,
          actorType: 'USER',
          eventType: 'SCHEDULE_CANCELLED',
          correlationId,
        });

        sendData(res, 200, result.schedule);
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /internal/v1/schedules/:scheduleId/reconcile
  router.post(
    '/internal/v1/schedules/:scheduleId/reconcile',
    requireWorkerAuth,
    validateParams(scheduleIdParamsSchema),
    validateBody(reconcileScheduleSchema),
    async (req, res, next) => {
      try {
        const { scheduleId } = req.params as { scheduleId: string };
        const body = req.body as ReconcileScheduleInput;
        const result = await getSchedulesRepo().reconcileSchedule({
          scheduleId,
          input: body,
        });

        if (result.kind === 'not_found') {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Schedule not found.'));
          return;
        }
        if (result.kind === 'conflict') {
          next(new AppError(409, 'CONFLICT', result.message));
          return;
        }

        sendData(res, 200, result.schedule);
      } catch (err) {
        next(err);
      }
    },
  );

  // GET /internal/v1/schedules/:scheduleId/media-url
  router.get(
    '/internal/v1/schedules/:scheduleId/media-url',
    requireWorkerAuth,
    validateParams(scheduleIdParamsSchema),
    async (req, res, next) => {
      try {
        const { scheduleId } = req.params as { scheduleId: string };
        if (!ObjectId.isValid(scheduleId)) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Schedule not found.'));
          return;
        }
        const parsedId = new ObjectId(scheduleId);
        if (parsedId.toHexString() !== scheduleId.toLowerCase()) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Schedule not found.'));
          return;
        }
        const db = getDb();
        const rawSchedule = await db.collection(SCHEDULES_COLLECTION).findOne({ _id: parsedId });
        if (!rawSchedule) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Schedule not found.'));
          return;
        }
        const asset = await getAssetsRepo().findById({
          ownerId: String(rawSchedule.ownerId),
          assetId: String(rawSchedule.videoAssetId),
        });
        if (!asset || asset.storageProvider !== 's3' || asset.status !== AssetStatus.AVAILABLE) {
          sendData(res, 200, { url: null });
          return;
        }
        const storage = getStorage();
        const exists = await storage.exists(asset.objectKey);
        if (!exists) {
          await getAssetsRepo().markStatus({
            ownerId: String(rawSchedule.ownerId),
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
