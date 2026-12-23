import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { APIError } from 'better-auth/api';
import type { Db, MongoClient } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import { isEmailAllowed, normalizeEmail, parseAllowedEmails } from './allowlist.js';
import { apiEnv, parseWebOrigins } from './env.js';

export const DEFAULT_USER_TIMEZONE = 'Asia/Kolkata';
export const AUTH_BASE_PATH = '/api/auth';
export const SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 7; // 7 days
export const SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24; // 24 hours

export interface CreateAuthOptions {
  db: Db;
  client?: MongoClient;
  secret?: string;
  baseURL?: string;
  trustedOrigins?: string[];
  allowedEmails?: ReadonlySet<string>;
  nodeEnv?: 'development' | 'test' | 'production';
  transaction?: boolean;
  rateLimitEnabled?: boolean;
  sessionExpiresInSeconds?: number;
  sessionUpdateAgeSeconds?: number;
  logger?: Logger;
}

export function createAuthInstance(options: CreateAuthOptions) {
  const logger = options.logger ?? createLogger({ service: '@aivelo/api' });
  const nodeEnv = options.nodeEnv ?? apiEnv.NODE_ENV;
  const isProd = nodeEnv === 'production';

  const secret = options.secret ?? apiEnv.BETTER_AUTH_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new Error(
      'BETTER_AUTH_SECRET must be set and at least 32 characters long before initializing Better Auth.',
    );
  }

  const baseURL = options.baseURL ?? apiEnv.BETTER_AUTH_URL ?? `http://localhost:${apiEnv.PORT}`;
  const webOrigins = options.trustedOrigins ?? parseWebOrigins(apiEnv.WEB_ORIGIN);
  const trustedOrigins = Array.from(new Set([...webOrigins, baseURL]));
  const allowedEmails = options.allowedEmails ?? parseAllowedEmails(apiEnv.AIVELO_ALLOWED_EMAILS);

  const authOptions = {
    appName: 'Aivelo',
    baseURL,
    basePath: AUTH_BASE_PATH,
    secret,
    trustedOrigins,
    database: mongodbAdapter(options.db, {
      client: options.client,
      usePlural: false,
      transaction: options.transaction ?? Boolean(options.client),
    }),
    user: {
      additionalFields: {
        defaultVoicePresetId: {
          type: 'string',
          required: false,
          defaultValue: null,
          input: false,
        },
        timezone: {
          type: 'string',
          required: false,
          defaultValue: DEFAULT_USER_TIMEZONE,
          input: false,
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: options.sessionExpiresInSeconds ?? SESSION_EXPIRES_IN_SECONDS,
      updateAge: options.sessionUpdateAgeSeconds ?? SESSION_UPDATE_AGE_SECONDS,
      // Disable stateless cookie cache so sign-out and allowlist changes take effect immediately.
      cookieCache: {
        enabled: false,
      },
    },
    advanced: {
      useSecureCookies: isProd,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        path: '/',
      },
    },
    rateLimit: {
      enabled: options.rateLimitEnabled ?? nodeEnv !== 'test',
      window: 60,
      max: 30,
      storage: 'memory',
      customRules: {
        '/sign-in/email': {
          window: 60,
          max: 10,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const normalizedEmail = normalizeEmail(user.email);
            if (!isEmailAllowed(normalizedEmail, allowedEmails)) {
              logger.warn('Blocked user creation for non-allowlisted email.');
              throw new APIError('FORBIDDEN', {
                message: 'Access is restricted to approved internal accounts.',
              });
            }

            return {
              data: {
                ...user,
                email: normalizedEmail,
                defaultVoicePresetId: user.defaultVoicePresetId ?? null,
                timezone: user.timezone || DEFAULT_USER_TIMEZONE,
              },
            };
          },
        },
        update: {
          before: async (user) => {
            if (typeof user.email !== 'string') {
              return;
            }

            const normalizedEmail = normalizeEmail(user.email);
            if (!isEmailAllowed(normalizedEmail, allowedEmails)) {
              logger.warn('Blocked user email update to non-allowlisted email.');
              throw new APIError('FORBIDDEN', {
                message: 'Access is restricted to approved internal accounts.',
              });
            }

            return {
              data: {
                ...user,
                email: normalizedEmail,
              },
            };
          },
        },
      },
      session: {
        create: {
          before: async (session, ctx) => {
            const user = await ctx?.context.internalAdapter.findUserById(session.userId);
            if (!user || !isEmailAllowed(user.email, allowedEmails)) {
              logger.warn('Blocked session creation for non-allowlisted or missing user.');
              throw new APIError('FORBIDDEN', {
                message: 'Access is restricted to approved internal accounts.',
              });
            }
          },
        },
      },
    },
  } satisfies BetterAuthOptions;

  return betterAuth(authOptions);
}

export type AiveloAuth = ReturnType<typeof createAuthInstance>;

let authInstance: AiveloAuth | null = null;
let configuredAllowedEmails: ReadonlySet<string> | null = null;

export function initAuth(options: CreateAuthOptions): AiveloAuth {
  const allowedEmails = options.allowedEmails ?? parseAllowedEmails(apiEnv.AIVELO_ALLOWED_EMAILS);
  authInstance = createAuthInstance({
    ...options,
    allowedEmails,
  });
  configuredAllowedEmails = allowedEmails;
  return authInstance;
}

export function getAuth(): AiveloAuth {
  if (!authInstance) {
    throw new Error('Better Auth is not initialized. Call initAuth() after connectDatabase().');
  }
  return authInstance;
}

export function getConfiguredAllowedEmails(): ReadonlySet<string> {
  return configuredAllowedEmails ?? parseAllowedEmails(apiEnv.AIVELO_ALLOWED_EMAILS);
}
