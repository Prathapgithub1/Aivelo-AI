import { Router, type Router as ExpressRouter } from 'express';
import { createLogger, type Logger } from '@aivelo/logger';
import {
  OperationType,
  brainstormRequestSchema,
  operationIdParamsSchema,
  projectIdParamsSchema,
  type BrainstormRequestInput,
  type BrainstormResultDto,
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
import {
  MongoConversationsRepository,
  type ConversationsRepository,
} from '../conversations/index.js';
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

export interface CreateBrainstormingRouterOptions extends RequireAuthOptions {
  logger?: Logger;
  projectsRepository?: ProjectsRepository;
  conversationsRepository?: ConversationsRepository;
  operationsRepository?: OperationsRepository;
  geminiProvider?: GeminiProvider;
  recordEvent?: (input: RecordOperationEventInput) => Promise<void>;
}

export function createBrainstormingRouter(
  options: CreateBrainstormingRouterOptions = {},
): ExpressRouter {
  const router: ExpressRouter = Router();
  const logger = options.logger ?? createLogger({ service: '@aivelo/api' });
  const requireAuthMiddleware = createRequireAuth(options);

  const getProjectsRepo = (): ProjectsRepository =>
    options.projectsRepository ?? new MongoProjectsRepository(getDatabase());
  const getConversationsRepo = (): ConversationsRepository =>
    options.conversationsRepository ?? new MongoConversationsRepository(getDatabase());
  const getOperationsRepo = (): OperationsRepository =>
    options.operationsRepository ?? new MongoOperationsRepository(getDatabase());
  const getGeminiProvider = (): GeminiProvider =>
    options.geminiProvider ??
    new HttpGeminiProvider({
      apiKey: apiEnv.GEMINI_API_KEY,
      model: apiEnv.GEMINI_MODEL,
    });
  const writeEvent = async (input: RecordOperationEventInput): Promise<void> => {
    try {
      if (options.recordEvent) {
        await options.recordEvent(input);
      } else {
        await recordOperationEvent(getDatabase(), input);
      }
    } catch (err) {
      logger.warn({ err, eventType: input.eventType }, 'Failed to record operation event.');
    }
  };

  router.post(
    '/projects/:projectId/brainstorms',
    requireAuthMiddleware,
    validateParams(projectIdParamsSchema),
    validateBody(brainstormRequestSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const body = req.body as BrainstormRequestInput;
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const projectsRepo = getProjectsRepo();
        const project = await projectsRepo.findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const conversationsRepo = getConversationsRepo();
        const operationsRepo = getOperationsRepo();
        const conversation = await conversationsRepo.findOrCreateForProject({
          ownerId: user.id,
          projectId,
        });

        if (project.activeConversationId !== conversation.id) {
          await projectsRepo.setActiveConversationId({
            ownerId: user.id,
            projectId,
            conversationId: conversation.id,
          });
        }

        const promptSummary = body.audienceContext
          ? `${body.interest} (Audience: ${body.audienceContext})`
          : body.interest;

        await conversationsRepo.appendMessage({
          ownerId: user.id,
          projectId,
          conversationId: conversation.id,
          role: 'USER',
          kind: 'BRAINSTORM_PROMPT',
          content: promptSummary,
        });

        const operation = await operationsRepo.create<BrainstormResultDto>({
          ownerId: user.id,
          projectId,
          type: OperationType.BRAINSTORM,
        });

        await writeEvent({
          ownerId: user.id,
          projectId,
          entityType: 'operation',
          entityId: operation.id,
          eventType: 'BRAINSTORM_REQUESTED',
          actorType: 'USER',
          correlationId,
          safeMetadata: {
            interestLength: body.interest.length,
            hasAudienceContext: Boolean(body.audienceContext),
          },
        });

        // Phase 1 in-process async runner; durable external worker queue arrives in Feature 10.
        const geminiProvider = getGeminiProvider();
        setImmediate(() => {
          void (async () => {
            try {
              await operationsRepo.markRunning({ ownerId: user.id, operationId: operation.id });
              const output = await geminiProvider.generateBrainstormSuggestions({
                interest: body.interest,
                audienceContext: body.audienceContext,
              });

              // Re-check project ownership/existence in case it was soft-deleted while Gemini ran.
              const activeProject = await projectsRepo.findById({
                ownerId: user.id,
                projectId,
              });
              if (!activeProject) {
                await operationsRepo.markFailed({
                  ownerId: user.id,
                  operationId: operation.id,
                  error: {
                    code: 'RESOURCE_NOT_FOUND',
                    message: 'Project was deleted while brainstorming was running.',
                    retryable: false,
                  },
                });
                await writeEvent({
                  ownerId: user.id,
                  projectId,
                  entityType: 'operation',
                  entityId: operation.id,
                  eventType: 'BRAINSTORM_DISCARDED_PROJECT_DELETED',
                  actorType: 'SYSTEM',
                  correlationId,
                });
                return;
              }

              await conversationsRepo.appendMessage({
                ownerId: user.id,
                projectId,
                conversationId: conversation.id,
                role: 'ASSISTANT',
                kind: 'BRAINSTORM_RESULT',
                content: `Generated ${output.suggestions.length} educational video ideas.`,
                suggestions: output.suggestions,
              });

              await operationsRepo.markSucceeded<BrainstormResultDto>({
                ownerId: user.id,
                operationId: operation.id,
                result: {
                  suggestions: output.suggestions,
                  model: output.model,
                  conversationId: conversation.id,
                },
              });

              await writeEvent({
                ownerId: user.id,
                projectId,
                entityType: 'operation',
                entityId: operation.id,
                eventType: 'BRAINSTORM_SUCCEEDED',
                actorType: 'SYSTEM',
                correlationId,
                safeMetadata: {
                  suggestionCount: output.suggestions.length,
                  model: output.model,
                },
              });
            } catch (error) {
              const safeError =
                error instanceof GeminiProviderError
                  ? {
                      code: error.code,
                      message: error.message,
                      retryable: error.retryable,
                    }
                  : {
                      code: 'PROVIDER_UNAVAILABLE',
                      message: 'AI brainstorming failed unexpectedly. Please try again.',
                      retryable: true,
                    };

              logger.warn(
                { operationId: operation.id, code: safeError.code, retryable: safeError.retryable },
                'Brainstorm operation failed.',
              );

              await operationsRepo
                .markFailed({
                  ownerId: user.id,
                  operationId: operation.id,
                  error: safeError,
                })
                .catch((dbErr) => {
                  logger.error(
                    { dbErr, operationId: operation.id },
                    'Failed to persist brainstorm operation failure state.',
                  );
                });

              await writeEvent({
                ownerId: user.id,
                projectId,
                entityType: 'operation',
                entityId: operation.id,
                eventType: 'BRAINSTORM_FAILED',
                actorType: 'SYSTEM',
                correlationId,
                safeMetadata: {
                  errorCode: safeError.code,
                  retryable: safeError.retryable,
                },
              });
            }
          })();
        });

        sendData(res, 202, operation);
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/projects/:projectId/conversations',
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

        const conversations = await getConversationsRepo().listByProject({
          ownerId: user.id,
          projectId,
        });
        sendData(res, 200, conversations);
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/operations/:operationId',
    requireAuthMiddleware,
    validateParams(operationIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { operationId } = req.params as { operationId: string };
        const operation = await getOperationsRepo().findById({
          ownerId: user.id,
          operationId,
        });

        if (!operation) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Operation not found.'));
          return;
        }

        sendData(res, 200, operation);
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}

export const brainstormingRouter: ExpressRouter = createBrainstormingRouter();
