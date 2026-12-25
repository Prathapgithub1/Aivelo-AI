import { Router, type Router as ExpressRouter } from 'express';
import { createLogger, type Logger } from '@aivelo/logger';
import {
  CURATED_VOICE_PRESETS,
  OperationType,
  approveStoryboardRequestSchema,
  createStoryboardRequestSchema,
  projectIdParamsSchema,
  reviseStoryboardRequestSchema,
  storyboardVersionParamsSchema,
  updateStoryboardDraftSchema,
  type ApproveStoryboardRequestInput,
  type CreateStoryboardRequestInput,
  type ReviseStoryboardRequestInput,
  type StoryboardGenerationResultDto,
  type UpdateStoryboardDraftInput,
  type VoicePresetId,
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
import { IdempotencyService, extractIdempotencyKey } from '../idempotency/index.js';
import {
  MongoOperationsRepository,
  recordOperationEvent,
  type OperationsRepository,
  type RecordOperationEventInput,
} from '../operations/index.js';
import { MongoProjectsRepository, type ProjectsRepository } from '../projects/index.js';
import {
  GeminiProviderError,
  HttpGeminiProvider,
  type GeminiProvider,
} from '../providers/gemini/index.js';
import {
  MongoStoryboardsRepository,
  type StoryboardsRepository,
} from './storyboards.repository.js';

export interface CreateStoryboardsRouterOptions extends RequireAuthOptions {
  logger?: Logger;
  projectsRepository?: ProjectsRepository;
  storyboardsRepository?: StoryboardsRepository;
  operationsRepository?: OperationsRepository;
  geminiProvider?: GeminiProvider;
  idempotencyService?: IdempotencyService;
  recordEvent?: (input: RecordOperationEventInput) => Promise<void>;
}

function resolveLanguageForPreset(presetId: VoicePresetId): 'en' | 'hi' | 'te' {
  const preset = CURATED_VOICE_PRESETS.find((p) => p.id === presetId);
  return preset?.language ?? 'en';
}

export function createStoryboardsRouter(
  options: CreateStoryboardsRouterOptions = {},
): ExpressRouter {
  const router: ExpressRouter = Router();
  const logger = options.logger ?? createLogger({ service: '@aivelo/api' });
  const requireAuthMiddleware = createRequireAuth(options);
  const activeProjectOps = new Set<string>();

  const getProjectsRepo = (): ProjectsRepository =>
    options.projectsRepository ?? new MongoProjectsRepository(getDatabase());
  const getStoryboardsRepo = (): StoryboardsRepository =>
    options.storyboardsRepository ?? new MongoStoryboardsRepository(getDatabase());
  const getOperationsRepo = (): OperationsRepository =>
    options.operationsRepository ?? new MongoOperationsRepository(getDatabase());
  const getIdempotencyService = (): IdempotencyService | null => {
    if (options.idempotencyService) return options.idempotencyService;
    try {
      return new IdempotencyService(getDatabase());
    } catch {
      return null;
    }
  };
  const getGeminiProvider = (): GeminiProvider =>
    options.geminiProvider ??
    new HttpGeminiProvider({
      apiKey: apiEnv.GEMINI_API_KEY,
      model: apiEnv.GEMINI_MODEL,
      timeoutMs: 20_000,
    });
  const writeEvent = async (input: RecordOperationEventInput): Promise<void> => {
    try {
      if (options.recordEvent) {
        await options.recordEvent(input);
      } else {
        await recordOperationEvent(getDatabase(), input);
      }
    } catch (err) {
      logger.warn({ err, eventType: input.eventType }, 'Failed to record storyboard event.');
    }
  };

  // POST /projects/:projectId/storyboards (202 Accepted)
  router.post(
    '/projects/:projectId/storyboards',
    requireAuthMiddleware,
    validateParams(projectIdParamsSchema),
    validateBody(createStoryboardRequestSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const body = req.body as CreateStoryboardRequestInput;
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const projectsRepo = getProjectsRepo();
        const project = await projectsRepo.findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const operationsRepo = getOperationsRepo();
        const storyboardsRepo = getStoryboardsRepo();
        const idemService = getIdempotencyService();
        const idemKey = extractIdempotencyKey(req);
        let reservedRecordId: string | null = null;
        let idemCompleted = false;
        const opLockKey = `${user.id}:${projectId}`;
        let acquiredLock = false;

        try {
          if (idemKey && idemService) {
            const check = await idemService.checkOrReserve({
              ownerId: user.id,
              scope: `POST:/projects/${projectId}/storyboards`,
              key: idemKey,
              payload: body,
            });
            if (check.kind === 'replay') {
              if (check.record.resourceId) {
                const existingOp = await operationsRepo.findById<StoryboardGenerationResultDto>({
                  ownerId: user.id,
                  operationId: check.record.resourceId,
                });
                if (existingOp) {
                  sendData(res, 202, existingOp);
                  return;
                }
              }
              next(
                new AppError(
                  409,
                  'CONFLICT',
                  'A matching storyboard generation request is already in progress. Please retry in a moment.',
                ),
              );
              return;
            }
            reservedRecordId = check.recordId;
          }

          if (activeProjectOps.has(opLockKey)) {
            if (reservedRecordId && idemService) {
              await idemService.release(reservedRecordId).catch(() => undefined);
              reservedRecordId = null;
            }
            next(
              new AppError(
                409,
                'CONFLICT',
                'A storyboard generation or revision is already running for this project. Please wait for it to finish.',
              ),
            );
            return;
          }
          activeProjectOps.add(opLockKey);
          acquiredLock = true;

          const operation = await operationsRepo.create<StoryboardGenerationResultDto>({
            ownerId: user.id,
            projectId,
            type: OperationType.STORYBOARD_CREATE,
          });

          if (reservedRecordId && idemService) {
            await idemService.complete({
              recordId: reservedRecordId,
              resourceType: 'OPERATION',
              resourceId: operation.id,
              responseStatus: 202,
            });
            idemCompleted = true;
          }

          await writeEvent({
            ownerId: user.id,
            projectId,
            entityType: 'operation',
            entityId: operation.id,
            eventType: 'STORYBOARD_CREATE_REQUESTED',
            actorType: 'USER',
            correlationId,
            safeMetadata: {
              voicePresetId: body.voicePresetId,
              hasApprovedVersion: Boolean(project.approvedStoryboardVersionId),
            },
          });

          const language = resolveLanguageForPreset(body.voicePresetId);
          const gemini = getGeminiProvider();

          setImmediate(() => {
            void (async () => {
              try {
                await operationsRepo.markRunning({ ownerId: user.id, operationId: operation.id });
                const output = await gemini.generateStoryboard({
                  topic: body.topic,
                  audienceContext: body.audienceContext,
                  referenceNotes: body.referenceNotes,
                  language,
                });

                const activeProject = await projectsRepo.findById({ ownerId: user.id, projectId });
                if (!activeProject) {
                  await operationsRepo.markFailed({
                    ownerId: user.id,
                    operationId: operation.id,
                    error: {
                      code: 'RESOURCE_NOT_FOUND',
                      message: 'Project was deleted while creating the storyboard.',
                      retryable: false,
                    },
                  });
                  await writeEvent({
                    ownerId: user.id,
                    projectId,
                    entityType: 'operation',
                    entityId: operation.id,
                    eventType: 'STORYBOARD_CREATE_DISCARDED_PROJECT_DELETED',
                    actorType: 'SYSTEM',
                    correlationId,
                  });
                  return;
                }

                const created = await storyboardsRepo.createVersion({
                  ownerId: user.id,
                  projectId,
                  title: output.storyboard.title,
                  audience: body.audienceContext?.trim() || 'Beginners and curious learners',
                  learningObjective: output.storyboard.learningObjective,
                  voicePresetId: body.voicePresetId,
                  language,
                  scenes: output.storyboard.scenes,
                  changeSummary: 'Initial AI storyboard',
                  model: output.model,
                });

                await projectsRepo.setStoryboardPointers({
                  ownerId: user.id,
                  projectId,
                  currentStoryboardVersionId: created.id,
                });

                await operationsRepo.markSucceeded<StoryboardGenerationResultDto>({
                  ownerId: user.id,
                  operationId: operation.id,
                  result: {
                    storyboardVersionId: created.id,
                    version: created.version,
                    model: output.model,
                    changeSummary: created.changeSummary,
                  },
                });

                await writeEvent({
                  ownerId: user.id,
                  projectId,
                  entityType: 'storyboard',
                  entityId: created.id,
                  eventType: 'STORYBOARD_CREATED',
                  actorType: 'SYSTEM',
                  correlationId,
                  safeMetadata: { version: created.version, scenes: created.scenes.length, model: output.model },
                });
              } catch (error) {
                const safeError =
                  error instanceof GeminiProviderError
                    ? { code: error.code, message: error.message, retryable: error.retryable }
                    : {
                        code: 'PROVIDER_UNAVAILABLE',
                        message: 'Storyboard generation failed unexpectedly. Please try again.',
                        retryable: true,
                      };
                logger.warn({ operationId: operation.id, code: safeError.code }, 'Storyboard create failed.');
                await operationsRepo
                  .markFailed({ ownerId: user.id, operationId: operation.id, error: safeError })
                  .catch(() => undefined);
                await writeEvent({
                  ownerId: user.id,
                  projectId,
                  entityType: 'operation',
                  entityId: operation.id,
                  eventType: 'STORYBOARD_CREATE_FAILED',
                  actorType: 'SYSTEM',
                  correlationId,
                  safeMetadata: { errorCode: safeError.code, retryable: safeError.retryable },
                });
              } finally {
                activeProjectOps.delete(opLockKey);
              }
            })();
          });

          sendData(res, 202, operation);
        } catch (error) {
          if (acquiredLock) {
            activeProjectOps.delete(opLockKey);
          }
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

  // GET /projects/:projectId/storyboards
  router.get(
    '/projects/:projectId/storyboards',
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
        const versions = await getStoryboardsRepo().listByProject({ ownerId: user.id, projectId });
        sendData(res, 200, versions);
      } catch (error) {
        next(error);
      }
    },
  );

  // GET /projects/:projectId/storyboards/:versionId
  router.get(
    '/projects/:projectId/storyboards/:versionId',
    requireAuthMiddleware,
    validateParams(storyboardVersionParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId, versionId } = req.params as { projectId: string; versionId: string };
        const project = await getProjectsRepo().findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }
        const version = await getStoryboardsRepo().findById({
          ownerId: user.id,
          projectId,
          versionId,
        });
        if (!version) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Storyboard version not found.'));
          return;
        }
        sendData(res, 200, version);
      } catch (error) {
        next(error);
      }
    },
  );

  // PATCH /projects/:projectId/storyboards/:versionId/draft
  router.patch(
    '/projects/:projectId/storyboards/:versionId/draft',
    requireAuthMiddleware,
    validateParams(storyboardVersionParamsSchema),
    validateBody(updateStoryboardDraftSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId, versionId } = req.params as { projectId: string; versionId: string };
        const body = req.body as UpdateStoryboardDraftInput;

        const project = await getProjectsRepo().findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const result = await getStoryboardsRepo().updateDraft({
          ownerId: user.id,
          projectId,
          versionId,
          expectedRevision: body.expectedRevision,
          title: body.title,
          learningObjective: body.learningObjective,
          scenes: body.scenes,
        });

        if (result.kind === 'not_found') {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Storyboard version not found.'));
          return;
        }
        if (result.kind === 'immutable') {
          next(
            new AppError(
              409,
              'CONFLICT',
              'Approved storyboard versions are immutable. Request a revision to create a new draft version.',
              { latestVersion: result.latest },
            ),
          );
          return;
        }
        if (result.kind === 'conflict') {
          next(
            new AppError(
              409,
              'CONFLICT',
              'A newer draft revision exists. Reload to avoid overwriting changes.',
              { latestVersion: result.latest },
            ),
          );
          return;
        }

        sendData(res, 200, result.version);
      } catch (error) {
        next(error);
      }
    },
  );

  // POST /projects/:projectId/storyboards/:versionId/revisions (202 Accepted)
  router.post(
    '/projects/:projectId/storyboards/:versionId/revisions',
    requireAuthMiddleware,
    validateParams(storyboardVersionParamsSchema),
    validateBody(reviseStoryboardRequestSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId, versionId } = req.params as { projectId: string; versionId: string };
        const body = req.body as ReviseStoryboardRequestInput;
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const projectsRepo = getProjectsRepo();
        const project = await projectsRepo.findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const storyboardsRepo = getStoryboardsRepo();
        const baseVersion = await storyboardsRepo.findById({
          ownerId: user.id,
          projectId,
          versionId,
        });
        if (!baseVersion) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Storyboard version not found.'));
          return;
        }

        if (body.sceneId && !baseVersion.scenes.some((s) => s.sceneId === body.sceneId)) {
          next(
            new AppError(
              400,
              'VALIDATION_ERROR',
              'Target scene was not found in this storyboard version.',
            ),
          );
          return;
        }

        const operationsRepo = getOperationsRepo();
        const idemService = getIdempotencyService();
        const idemKey = extractIdempotencyKey(req);
        let reservedRecordId: string | null = null;
        let idemCompleted = false;
        const opLockKey = `${user.id}:${projectId}`;
        let acquiredLock = false;

        try {
          if (idemKey && idemService) {
            const check = await idemService.checkOrReserve({
              ownerId: user.id,
              scope: `POST:/projects/${projectId}/storyboards/${versionId}/revisions`,
              key: idemKey,
              payload: body,
            });
            if (check.kind === 'replay') {
              if (check.record.resourceId) {
                const existingOp = await operationsRepo.findById<StoryboardGenerationResultDto>({
                  ownerId: user.id,
                  operationId: check.record.resourceId,
                });
                if (existingOp) {
                  sendData(res, 202, existingOp);
                  return;
                }
              }
              next(
                new AppError(
                  409,
                  'CONFLICT',
                  'A matching storyboard revision request is already in progress. Please retry in a moment.',
                ),
              );
              return;
            }
            reservedRecordId = check.recordId;
          }

          if (activeProjectOps.has(opLockKey)) {
            if (reservedRecordId && idemService) {
              await idemService.release(reservedRecordId).catch(() => undefined);
              reservedRecordId = null;
            }
            next(
              new AppError(
                409,
                'CONFLICT',
                'A storyboard generation or revision is already running for this project. Please wait for it to finish.',
              ),
            );
            return;
          }
          activeProjectOps.add(opLockKey);
          acquiredLock = true;

          const operation = await operationsRepo.create<StoryboardGenerationResultDto>({
            ownerId: user.id,
            projectId,
            type: OperationType.STORYBOARD_REVISION,
          });

          if (reservedRecordId && idemService) {
            await idemService.complete({
              recordId: reservedRecordId,
              resourceType: 'OPERATION',
              resourceId: operation.id,
              responseStatus: 202,
            });
            idemCompleted = true;
          }

          await writeEvent({
            ownerId: user.id,
            projectId,
            entityType: 'operation',
            entityId: operation.id,
            eventType: 'STORYBOARD_REVISION_REQUESTED',
            actorType: 'USER',
            correlationId,
            safeMetadata: { baseVersion: baseVersion.version, sceneId: body.sceneId ?? null },
          });

          const gemini = getGeminiProvider();

          setImmediate(() => {
            void (async () => {
              try {
                await operationsRepo.markRunning({ ownerId: user.id, operationId: operation.id });
                const output = await gemini.reviseStoryboard({
                  baseStoryboard: {
                    title: baseVersion.title,
                    learningObjective: baseVersion.learningObjective,
                    scenes: baseVersion.scenes,
                  },
                  request: body.request,
                  targetSceneId: body.sceneId,
                  language: baseVersion.language,
                });

                const activeProject = await projectsRepo.findById({ ownerId: user.id, projectId });
                if (!activeProject) {
                  await operationsRepo.markFailed({
                    ownerId: user.id,
                    operationId: operation.id,
                    error: {
                      code: 'RESOURCE_NOT_FOUND',
                      message: 'Project was deleted while revising the storyboard.',
                      retryable: false,
                    },
                  });
                  await writeEvent({
                    ownerId: user.id,
                    projectId,
                    entityType: 'operation',
                    entityId: operation.id,
                    eventType: 'STORYBOARD_REVISION_DISCARDED_PROJECT_DELETED',
                    actorType: 'SYSTEM',
                    correlationId,
                  });
                  return;
                }

                const created = await storyboardsRepo.createVersion({
                  ownerId: user.id,
                  projectId,
                  parentVersionId: baseVersion.id,
                  title: output.storyboard.title,
                  audience: baseVersion.audience,
                  learningObjective: output.storyboard.learningObjective,
                  voicePresetId: baseVersion.voicePresetId,
                  language: baseVersion.language,
                  scenes: output.storyboard.scenes,
                  changeSummary: output.changeSummary,
                  model: output.model,
                });

                await projectsRepo.setStoryboardPointers({
                  ownerId: user.id,
                  projectId,
                  currentStoryboardVersionId: created.id,
                });

                await operationsRepo.markSucceeded<StoryboardGenerationResultDto>({
                  ownerId: user.id,
                  operationId: operation.id,
                  result: {
                    storyboardVersionId: created.id,
                    version: created.version,
                    model: output.model,
                    changeSummary: created.changeSummary,
                  },
                });

                await writeEvent({
                  ownerId: user.id,
                  projectId,
                  entityType: 'storyboard',
                  entityId: created.id,
                  eventType: 'STORYBOARD_REVISED',
                  actorType: 'SYSTEM',
                  correlationId,
                  safeMetadata: {
                    version: created.version,
                    parentVersion: baseVersion.version,
                    model: output.model,
                  },
                });
              } catch (error) {
                const safeError =
                  error instanceof GeminiProviderError
                    ? { code: error.code, message: error.message, retryable: error.retryable }
                    : {
                        code: 'PROVIDER_UNAVAILABLE',
                        message: 'Storyboard revision failed unexpectedly. Please try again.',
                        retryable: true,
                      };
                logger.warn({ operationId: operation.id, code: safeError.code }, 'Storyboard revision failed.');
                await operationsRepo
                  .markFailed({ ownerId: user.id, operationId: operation.id, error: safeError })
                  .catch(() => undefined);
                await writeEvent({
                  ownerId: user.id,
                  projectId,
                  entityType: 'operation',
                  entityId: operation.id,
                  eventType: 'STORYBOARD_REVISION_FAILED',
                  actorType: 'SYSTEM',
                  correlationId,
                  safeMetadata: { errorCode: safeError.code, retryable: safeError.retryable },
                });
              } finally {
                activeProjectOps.delete(opLockKey);
              }
            })();
          });

          sendData(res, 202, operation);
        } catch (error) {
          if (acquiredLock) {
            activeProjectOps.delete(opLockKey);
          }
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

  // POST /projects/:projectId/storyboards/:versionId/approval
  router.post(
    '/projects/:projectId/storyboards/:versionId/approval',
    requireAuthMiddleware,
    validateParams(storyboardVersionParamsSchema),
    validateBody(approveStoryboardRequestSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId, versionId } = req.params as { projectId: string; versionId: string };
        const body = req.body as ApproveStoryboardRequestInput;
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const projectsRepo = getProjectsRepo();
        const project = await projectsRepo.findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const result = await getStoryboardsRepo().approveVersion({
          ownerId: user.id,
          projectId,
          versionId,
          expectedRevision: body.expectedRevision,
        });

        if (result.kind === 'not_found') {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Storyboard version not found.'));
          return;
        }
        if (result.kind === 'already_approved') {
          sendData(res, 200, result.latest);
          return;
        }
        if (result.kind === 'conflict') {
          next(
            new AppError(
              409,
              'CONFLICT',
              'This storyboard draft changed before approval. Please reload and review before approving.',
              { latestVersion: result.latest },
            ),
          );
          return;
        }

        await projectsRepo.setStoryboardPointers({
          ownerId: user.id,
          projectId,
          currentStoryboardVersionId: result.version.id,
          approvedStoryboardVersionId: result.version.id,
        });

        await writeEvent({
          ownerId: user.id,
          projectId,
          entityType: 'storyboard',
          entityId: result.version.id,
          eventType: 'STORYBOARD_APPROVED',
          actorType: 'USER',
          correlationId,
          safeMetadata: { version: result.version.version },
        });

        sendData(res, 200, result.version);
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}

export const storyboardsRouter: ExpressRouter = createStoryboardsRouter();
