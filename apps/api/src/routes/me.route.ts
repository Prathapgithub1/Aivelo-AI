import { Router, type Router as ExpressRouter } from 'express';
import {
  updatePreferencesSchema,
  type CurrentUserDto,
  type UpdatePreferencesInput,
} from '@aivelo/shared';
import { getDatabase } from '../config/database.js';
import { AppError } from '../middleware/error-handler.js';
import {
  createRequireAuth,
  getAuthenticatedUser,
  type RequireAuthOptions,
} from '../middleware/require-auth.js';
import { validateBody } from '../middleware/validate.js';
import {
  MongoUserPreferencesRepository,
  type UserPreferencesRepository,
} from '../modules/preferences/index.js';
import { sendData } from '../utils/api-response.js';

export interface CreateMeRouterOptions extends RequireAuthOptions {
  preferencesRepository?: UserPreferencesRepository;
}

export function createMeRouter(options: CreateMeRouterOptions = {}): ExpressRouter {
  const router: ExpressRouter = Router();
  const requireAuthMiddleware = createRequireAuth(options);

  const getPreferencesRepository = (): UserPreferencesRepository => {
    return options.preferencesRepository ?? new MongoUserPreferencesRepository(getDatabase());
  };

  router.get('/me', requireAuthMiddleware, (req, res) => {
    const user = getAuthenticatedUser(req);
    const data: CurrentUserDto = {
      id: user.id,
      email: user.email,
      name: user.name,
      preferences: {
        defaultVoicePresetId: user.defaultVoicePresetId,
        timezone: user.timezone,
      },
    };
    sendData(res, 200, data);
  });

  router.patch(
    '/me/preferences',
    requireAuthMiddleware,
    validateBody(updatePreferencesSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const body = req.body as UpdatePreferencesInput;

        const updated = await getPreferencesRepository().updatePreferences({
          userId: user.id,
          defaultVoicePresetId: body.defaultVoicePresetId,
          timezone: body.timezone,
        });

        if (!updated) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'User account not found.'));
          return;
        }

        const data: CurrentUserDto = {
          id: user.id,
          email: user.email,
          name: user.name,
          preferences: updated,
        };
        sendData(res, 200, data);
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}

export const meRouter: ExpressRouter = createMeRouter();
