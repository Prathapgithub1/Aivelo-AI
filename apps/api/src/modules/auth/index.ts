import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/error-handler.js';

export interface AuthenticatedSession {
  userId: string;
  email: string;
}

/**
 * Better Auth integration boundary.
 * Better Auth owns authentication, session creation, and cookie handling.
 * Do not implement duplicate password hashing or session systems here.
 *
 * TODO: Wire `betterAuth({ database: mongodbAdapter(db), ... })` and mount
 * `toNodeHandler(auth)` at `/api/auth/*` once Better Auth configuration is finalized.
 */
export function requireAuth(_req: Request, _res: Response, next: NextFunction): void {
  next(
    new AppError(
      501,
      'AUTH_NOT_CONFIGURED',
      'Authentication boundary is initialized; Better Auth session handler is pending setup.',
    ),
  );
}
