import { Router, type Router as ExpressRouter } from 'express';
import {
  createProjectSchema,
  listProjectsQuerySchema,
  projectIdParamsSchema,
  saveIdeaDraftSchema,
  updateProjectSchema,
  type CreateProjectInput,
  type DeleteProjectResponse,
  type ListProjectsQuery,
  type ProjectListResponse,
  type ProjectResponse,
  type SaveIdeaDraftInput,
  type UpdateProjectInput,
} from '@aivelo/shared';
import { getDatabase } from '../../config/database.js';
import { AppError } from '../../middleware/error-handler.js';
import {
  createRequireAuth,
  getAuthenticatedUser,
  type RequireAuthOptions,
} from '../../middleware/require-auth.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import { sendData } from '../../utils/api-response.js';
import { MongoProjectsRepository, type ProjectsRepository } from './projects.repository.js';

export interface CreateProjectsRouterOptions extends RequireAuthOptions {
  projectsRepository?: ProjectsRepository;
}

export function createProjectsRouter(options: CreateProjectsRouterOptions = {}): ExpressRouter {
  const router: ExpressRouter = Router();
  const requireAuthMiddleware = createRequireAuth(options);

  const getRepository = (): ProjectsRepository => {
    return options.projectsRepository ?? new MongoProjectsRepository(getDatabase());
  };

  router.use('/projects', requireAuthMiddleware);

  router.get('/projects', validateQuery(listProjectsQuerySchema), async (req, res, next) => {
    try {
      const user = getAuthenticatedUser(req);
      const query = req.query as unknown as ListProjectsQuery;
      const result = await getRepository().list({
        ownerId: user.id,
        limit: query.limit,
        cursor: query.cursor,
        status: query.status,
      });

      const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
      const payload: ProjectListResponse = {
        data: result.items,
        meta: {
          requestId,
          pagination: {
            limit: query.limit,
            nextCursor: result.nextCursor,
            hasMore: result.hasMore,
          },
        },
      };

      res.status(200).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/projects', validateBody(createProjectSchema), async (req, res, next) => {
    try {
      const user = getAuthenticatedUser(req);
      const body = req.body as CreateProjectInput;
      const project = await getRepository().create({
        ownerId: user.id,
        title: body.title,
      });

      const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
      const payload: ProjectResponse = {
        data: project,
        meta: { requestId },
      };

      res.status(201).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get(
    '/projects/:projectId',
    validateParams(projectIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const project = await getRepository().findById({
          ownerId: user.id,
          projectId,
        });

        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const requestId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
        const payload: ProjectResponse = {
          data: project,
          meta: { requestId },
        };

        res.status(200).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/projects/:projectId',
    validateParams(projectIdParamsSchema),
    validateBody(updateProjectSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const body = req.body as UpdateProjectInput;
        const project = await getRepository().updateTitle({
          ownerId: user.id,
          projectId,
          title: body.title,
        });

        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const requestId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
        const payload: ProjectResponse = {
          data: project,
          meta: { requestId },
        };

        res.status(200).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    '/projects/:projectId',
    validateParams(projectIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const deleted = await getRepository().softDelete({
          ownerId: user.id,
          projectId,
        });

        if (!deleted) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const requestId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
        const payload: DeleteProjectResponse = {
          data: {
            id: deleted.id,
            deleted: true,
            deletedAt: deleted.deletedAt,
          },
          meta: { requestId },
        };

        // 202 Accepted per OpenAPI spec: access revoked immediately; async media cleanup follows in later phases.
        res.status(202).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/projects/:projectId/idea-draft',
    validateParams(projectIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const draft = await getRepository().getIdeaDraft({
          ownerId: user.id,
          projectId,
        });

        if (!draft) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        sendData(res, 200, draft);
      } catch (error) {
        next(error);
      }
    },
  );

  router.put(
    '/projects/:projectId/idea-draft',
    validateParams(projectIdParamsSchema),
    validateBody(saveIdeaDraftSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const body = req.body as SaveIdeaDraftInput;

        const result = await getRepository().saveIdeaDraft({
          ownerId: user.id,
          projectId,
          input: body,
        });

        if (result.kind === 'not_found') {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        if (result.kind === 'conflict') {
          next(
            new AppError(
              409,
              'CONFLICT',
              'A newer version of this draft exists. Reload or overwrite to continue.',
              { latestDraft: result.latestDraft },
            ),
          );
          return;
        }

        sendData(res, 200, result.draft);
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}

export const projectsRouter: ExpressRouter = createProjectsRouter();
