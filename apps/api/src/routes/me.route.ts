import { Router, type Router as ExpressRouter } from 'express';
import type { CurrentUserResponse } from '@aivelo/shared';
import {
  createRequireAuth,
  getAuthenticatedUser,
  type RequireAuthOptions,
} from '../middleware/require-auth.js';

export function createMeRouter(options: RequireAuthOptions = {}): ExpressRouter {
  const router: ExpressRouter = Router();
  const requireAuthMiddleware = createRequireAuth(options);

  router.get('/me', requireAuthMiddleware, (req, res) => {
    const user = getAuthenticatedUser(req);
    const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

    const payload: CurrentUserResponse = {
      data: {
        id: user.id,
        email: user.email,
        name: user.name,
        preferences: {
          defaultVoicePresetId: user.defaultVoicePresetId,
          timezone: user.timezone,
        },
      },
      meta: {
        requestId,
      },
    };

    res.status(200).json(payload);
  });

  return router;
}

export const meRouter: ExpressRouter = createMeRouter();
