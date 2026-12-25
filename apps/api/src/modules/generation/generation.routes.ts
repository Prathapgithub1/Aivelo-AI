import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response, type Router as ExpressRouter } from 'express';
import { createLogger, type Logger } from '@aivelo/logger';
import {
  StoryboardStatus,
  createGenerationJobSchema,
  generationJobIdParamsSchema,
  projectIdParamsSchema,
  workerJobEventSchema,
  type CreateGenerationJobInput,
  type WorkerJobEventInput,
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
import {
  DurableMongoJobDispatcher,
  type JobDispatcher,
} from '../../queues/job-dispatcher.js';
import { sendData } from '../../utils/api-response.js';
import {
  IdempotencyService,
  extractIdempotencyKey,
  requireIdempotencyKey,
} from '../idempotency/index.js';
import { recordOperationEvent, type RecordOperationEventInput } from '../operations/index.js';
import { MongoProjectsRepository, type ProjectsRepository } from '../projects/index.js';
import {
  MongoStoryboardsRepository,
  type StoryboardsRepository,
} from '../storyboards/index.js';
import { MongoGenerationRepository, type GenerationRepository } from './generation.repository.js';

export const WORKER_SECRET_HEADER = 'x-worker-secret';

export interface CreateGenerationRouterOptions extends RequireAuthOptions {
  logger?: Logger;
  projectsRepository?: ProjectsRepository;
  storyboardsRepository?: StoryboardsRepository;
  generationRepository?: GenerationRepository;
  idempotencyService?: IdempotencyService;
  jobDispatcher?: JobDispatcher;
  workerServiceSecret?: string;
  recordEvent?: (input: RecordOperationEventInput) => Promise<void>;
}

function getEffectiveWorkerSecret(override?: string): string | null {
  const configured = override?.trim() || apiEnv.WORKER_SERVICE_SECRET?.trim();
  if (configured) {
    return configured;
  }
  if (apiEnv.NODE_ENV === 'production') {
    return null;
  }
  // Dev/test deterministic secret derived from BETTER_AUTH_SECRET or local dev fallback.
  const base = apiEnv.BETTER_AUTH_SECRET?.trim() || 'aivelo-local-dev-worker-secret';
  return crypto.createHash('sha256').update(`worker:${base}`).digest('hex');
}

function timingSafeMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export function createGenerationRouter(
  options: CreateGenerationRouterOptions = {},
): ExpressRouter {
  const router: ExpressRouter = Router();
  const logger = options.logger ?? createLogger({ service: '@aivelo/api' });
  const requireAuthMiddleware = createRequireAuth(options);

  const getProjectsRepo = (): ProjectsRepository =>
    options.projectsRepository ?? new MongoProjectsRepository(getDatabase());
  const getStoryboardsRepo = (): StoryboardsRepository =>
    options.storyboardsRepository ?? new MongoStoryboardsRepository(getDatabase());
  const getGenerationRepo = (): GenerationRepository =>
    options.generationRepository ?? new MongoGenerationRepository(getDatabase());
  const getDispatcher = (): JobDispatcher =>
    options.jobDispatcher ?? new DurableMongoJobDispatcher(logger);
  const getIdempotencyService = (): IdempotencyService | null => {
    if (options.idempotencyService) return options.idempotencyService;
    try {
      return new IdempotencyService(getDatabase());
    } catch {
      return null;
    }
  };
  const writeEvent = async (input: RecordOperationEventInput): Promise<void> => {
    try {
      if (options.recordEvent) {
        await options.recordEvent(input);
      } else {
        await recordOperationEvent(getDatabase(), input);
      }
    } catch (err) {
      logger.warn({ err, eventType: input.eventType }, 'Failed to record generation event.');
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

  // POST /projects/:projectId/generation-jobs (202 Accepted)
  router.post(
    '/projects/:projectId/generation-jobs',
    requireAuthMiddleware,
    requireIdempotencyKey,
    validateParams(projectIdParamsSchema),
    validateBody(createGenerationJobSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const body = req.body as CreateGenerationJobInput;
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const project = await getProjectsRepo().findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const storyboard = await getStoryboardsRepo().findById({
          ownerId: user.id,
          projectId,
          versionId: body.storyboardVersionId,
        });
        if (!storyboard) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Storyboard version not found.'));
          return;
        }

        if (storyboard.status !== StoryboardStatus.APPROVED) {
          next(
            new AppError(
              409,
              'CONFLICT',
              'Only an approved storyboard version can start video generation.',
            ),
          );
          return;
        }

        const generationRepo = getGenerationRepo();
        const idemService = getIdempotencyService();
        const idemKey = extractIdempotencyKey(req)!;
        let reservedRecordId: string | null = null;
        let idemCompleted = false;

        try {
          if (idemService) {
            const check = await idemService.checkOrReserve({
              ownerId: user.id,
              scope: `POST:/projects/${projectId}/generation-jobs`,
              key: idemKey,
              payload: body,
            });
            if (check.kind === 'replay') {
              if (check.record.resourceId) {
                const existingJob = await generationRepo.findById({
                  ownerId: user.id,
                  jobId: check.record.resourceId,
                });
                if (existingJob) {
                  sendData(res, 202, existingJob);
                  return;
                }
              }
              next(
                new AppError(
                  409,
                  'CONFLICT',
                  'A matching generation request is already in progress. Please retry in a moment.',
                ),
              );
              return;
            }
            reservedRecordId = check.recordId;
          }

          const created = await generationRepo.createJob({
            ownerId: user.id,
            projectId,
            storyboardVersionId: storyboard.id,
            storyboardVersion: storyboard.version,
            voicePresetId: storyboard.voicePresetId,
            language: storyboard.language,
          });

          if (created.kind === 'project_not_found') {
            if (reservedRecordId && idemService) {
              await idemService.release(reservedRecordId).catch(() => undefined);
              reservedRecordId = null;
            }
            next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
            return;
          }

          if (created.kind === 'conflict_active_job') {
            if (reservedRecordId && idemService) {
              await idemService.release(reservedRecordId).catch(() => undefined);
              reservedRecordId = null;
            }
            next(
              new AppError(
                409,
                'CONFLICT',
                'An active generation pipeline is already running for this project.',
              ),
            );
            return;
          }

          if (reservedRecordId && idemService) {
            await idemService.complete({
              recordId: reservedRecordId,
              resourceType: 'GENERATION_JOB',
              resourceId: created.job.id,
              responseStatus: 202,
            });
            idemCompleted = true;
          }

          await getDispatcher().dispatch({
            operationId: created.job.id,
            projectId,
            ownerId: user.id,
            jobType: 'VIDEO_GENERATION',
            data: {
              storyboardVersionId: storyboard.id,
              storyboardVersion: storyboard.version,
              voicePresetId: storyboard.voicePresetId,
            },
          });

          await writeEvent({
            ownerId: user.id,
            projectId,
            entityType: 'generationJob',
            entityId: created.job.id,
            eventType: 'GENERATION_JOB_QUEUED',
            stage: created.job.stage,
            actorType: 'USER',
            correlationId,
            safeMetadata: { storyboardVersion: storyboard.version },
          });

          sendData(res, 202, created.job);
        } catch (error) {
          if (reservedRecordId && !idemCompleted && idemService) {
            await idemService.release(reservedRecordId).catch(() => undefined);
          }
          throw error;
        }
      } catch (error) {
        next(error);
      }
    },
  );

  // GET /projects/:projectId/generation-jobs
  router.get(
    '/projects/:projectId/generation-jobs',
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

        const jobs = await getGenerationRepo().listByProject({ ownerId: user.id, projectId });
        sendData(res, 200, jobs);
      } catch (error) {
        next(error);
      }
    },
  );

  // GET /generation-jobs/:jobId
  router.get(
    '/generation-jobs/:jobId',
    requireAuthMiddleware,
    validateParams(generationJobIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { jobId } = req.params as { jobId: string };
        const job = await getGenerationRepo().findById({ ownerId: user.id, jobId });
        if (!job) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Generation job not found.'));
          return;
        }
        sendData(res, 200, job);
      } catch (error) {
        next(error);
      }
    },
  );

  // POST /generation-jobs/:jobId/cancel (202 Accepted)
  router.post(
    '/generation-jobs/:jobId/cancel',
    requireAuthMiddleware,
    validateParams(generationJobIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { jobId } = req.params as { jobId: string };
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const result = await getGenerationRepo().requestCancel({ ownerId: user.id, jobId });
        if (result.kind === 'not_found') {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Generation job not found.'));
          return;
        }
        if (result.kind === 'conflict') {
          next(
            new AppError(
              409,
              'CONFLICT',
              'Generation job has already completed and cannot be cancelled.',
              { latestJob: result.latest },
            ),
          );
          return;
        }

        await writeEvent({
          ownerId: user.id,
          projectId: result.job.projectId,
          entityType: 'generationJob',
          entityId: result.job.id,
          eventType: 'GENERATION_CANCEL_REQUESTED',
          stage: result.job.stage,
          actorType: 'USER',
          correlationId,
        });

        sendData(res, 202, result.job);
      } catch (error) {
        next(error);
      }
    },
  );

  // POST /generation-jobs/:jobId/retry (202 Accepted)
  router.post(
    '/generation-jobs/:jobId/retry',
    requireAuthMiddleware,
    validateParams(generationJobIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { jobId } = req.params as { jobId: string };
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const result = await getGenerationRepo().retryJob({ ownerId: user.id, jobId });
        if (result.kind === 'not_found') {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Generation job not found.'));
          return;
        }
        if (result.kind === 'conflict') {
          next(new AppError(409, 'CONFLICT', result.message));
          return;
        }

        await getDispatcher().dispatch({
          operationId: result.job.id,
          projectId: result.job.projectId,
          ownerId: user.id,
          jobType: 'VIDEO_GENERATION',
          data: {
            storyboardVersionId: result.job.storyboardVersionId,
            storyboardVersion: result.job.storyboardVersion,
            voicePresetId: result.job.voicePresetId,
            retryOfJobId: jobId,
          },
        });

        await writeEvent({
          ownerId: user.id,
          projectId: result.job.projectId,
          entityType: 'generationJob',
          entityId: result.job.id,
          eventType: 'GENERATION_JOB_RETRIED',
          stage: result.job.stage,
          actorType: 'USER',
          correlationId,
          safeMetadata: { retryOfJobId: jobId },
        });

        sendData(res, 202, result.job);
      } catch (error) {
        next(error);
      }
    },
  );

  // POST /internal/v1/jobs/:jobId/events (authenticated worker callback, replay-safe)
  router.post(
    '/internal/v1/jobs/:jobId/events',
    requireWorkerAuth,
    validateParams(generationJobIdParamsSchema),
    validateBody(workerJobEventSchema),
    async (req, res, next) => {
      try {
        const { jobId } = req.params as { jobId: string };
        const body = req.body as WorkerJobEventInput;
        const result = await getGenerationRepo().applyWorkerEvent({
          jobId,
          event: body,
        });

        if (result.kind === 'not_found') {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Generation job not found.'));
          return;
        }
        if (result.kind === 'conflict') {
          next(new AppError(409, 'CONFLICT', result.message));
          return;
        }

        sendData(res, 202, result.job);
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}

export const generationRouter: ExpressRouter = createGenerationRouter();
