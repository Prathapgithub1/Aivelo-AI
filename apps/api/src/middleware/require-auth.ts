import { fromNodeHeaders } from 'better-auth/node';
import type { NextFunction, Request, Response } from 'express';
import { isEmailAllowed, normalizeEmail } from '../config/allowlist.js';
import {
  DEFAULT_USER_TIMEZONE,
  getAuth,
  getConfiguredAllowedEmails,
  type AiveloAuth,
} from '../config/auth.js';
import { AppError } from './error-handler.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  defaultVoicePresetId: string | null;
  timezone: string;
}

export interface AuthenticatedSessionInfo {
  id: string;
  expiresAt: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
      authSession?: AuthenticatedSessionInfo;
    }
  }
}

export interface RequireAuthOptions {
  auth?: AiveloAuth;
  allowedEmails?: ReadonlySet<string>;
}

/**
 * Reusable Better Auth session & approved-email gate.
 * Always derives identity from the server-verified Better Auth session —
 * never trusts client-supplied ownerId, userId, or email fields.
 */
export function createRequireAuth(options: RequireAuthOptions = {}) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const auth = options.auth ?? getAuth();
      const allowedEmails = options.allowedEmails ?? getConfiguredAllowedEmails();

      const sessionResult = await auth.api.getSession({
        headers: fromNodeHeaders(req.headers),
      });

      if (!sessionResult?.session || !sessionResult?.user) {
        next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required.'));
        return;
      }

      const expiresAt = new Date(sessionResult.session.expiresAt);
      if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
        next(new AppError(401, 'UNAUTHENTICATED', 'Session has expired. Please sign in again.'));
        return;
      }

      const normalizedEmail = normalizeEmail(sessionResult.user.email);
      if (!isEmailAllowed(normalizedEmail, allowedEmails)) {
        next(
          new AppError(403, 'FORBIDDEN', 'Access is restricted to approved internal accounts.'),
        );
        return;
      }

      const userRecord = sessionResult.user as typeof sessionResult.user & {
        defaultVoicePresetId?: string | null;
        timezone?: string | null;
      };

      req.authUser = {
        id: sessionResult.user.id,
        email: normalizedEmail,
        name: sessionResult.user.name,
        defaultVoicePresetId: userRecord.defaultVoicePresetId ?? null,
        timezone: userRecord.timezone || DEFAULT_USER_TIMEZONE,
      };
      req.authSession = {
        id: sessionResult.session.id,
        expiresAt: expiresAt.toISOString(),
      };

      next();
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }

      next(new AppError(401, 'UNAUTHENTICATED', 'Authentication could not be verified.'));
    }
  };
}

export const requireAuth = createRequireAuth();

export function getAuthenticatedUser(req: Request): AuthenticatedUser {
  if (!req.authUser) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required.');
  }
  return req.authUser;
}
