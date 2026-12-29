import crypto from 'node:crypto';
import { Router, type Request, type Router as ExpressRouter } from 'express';
import { createLogger, type Logger } from '@aivelo/logger';
import { InstagramConnectionStatus } from '@aivelo/shared';
import { getDatabase } from '../../config/database.js';
import { apiEnv, parseWebOrigins } from '../../config/env.js';
import { AppError } from '../../middleware/error-handler.js';
import {
  createRequireAuth,
  getAuthenticatedUser,
  type RequireAuthOptions,
} from '../../middleware/require-auth.js';
import { sendData } from '../../utils/api-response.js';
import { recordOperationEvent, type RecordOperationEventInput } from '../operations/index.js';
import {
  MongoSchedulesRepository,
  type SchedulesRepository,
} from '../scheduling/scheduling.repository.js';
import {
  MongoInstagramRepository,
  type InstagramRepository,
} from './instagram.repository.js';
import {
  HttpMetaOAuthProvider,
  MetaOAuthError,
  type MetaOAuthProvider,
} from './meta-oauth.provider.js';
import { encryptOAuthToken } from './token-crypto.js';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export interface CreateInstagramRouterOptions extends RequireAuthOptions {
  logger?: Logger;
  instagramRepository?: InstagramRepository;
  schedulesRepository?: SchedulesRepository;
  metaOAuthProvider?: MetaOAuthProvider;
  tokenEncryptionSecret?: string;
  frontendBaseUrl?: string;
  allowDevTunnelCallback?: boolean;
  recordEvent?: (input: RecordOperationEventInput) => Promise<void>;
}

function isDevTunnelCallback(req: Request, allowExplicit?: boolean): boolean {
  if (apiEnv.NODE_ENV === 'production') {
    return false;
  }
  const optedIn = allowExplicit ?? apiEnv.INSTAGRAM_ALLOW_DEV_TUNNEL_CALLBACK === 'true';
  if (!optedIn) {
    return false;
  }
  const host = (req.header('x-forwarded-host') || req.header('host') || '').toLowerCase();
  return /\.(trycloudflare\.com|ngrok-free\.app|ngrok-free\.dev|ngrok\.io|ngrok\.app)(:\d+)?$/i.test(
    host,
  );
}

const PUBLISH_SCOPES = new Set([
  'instagram_business_content_publish',
  'instagram_content_publish',
]);

function hashState(rawState: string): string {
  return crypto.createHash('sha256').update(rawState, 'utf8').digest('hex');
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  );
}

export function createInstagramRouter(
  options: CreateInstagramRouterOptions = {},
): ExpressRouter {
  const router: ExpressRouter = Router();
  const logger = options.logger ?? createLogger({ service: '@aivelo/api' });
  const requireAuthMiddleware = createRequireAuth(options);

  const getRepo = (): InstagramRepository =>
    options.instagramRepository ?? new MongoInstagramRepository(getDatabase());
  const getProvider = (): MetaOAuthProvider =>
    options.metaOAuthProvider ?? new HttpMetaOAuthProvider();
  const getFrontendOrigin = (): string =>
    (options.frontendBaseUrl || parseWebOrigins()[0] || 'http://localhost:3000').replace(
      /\/+$/,
      '',
    );

  const writeEvent = async (input: RecordOperationEventInput): Promise<void> => {
    try {
      if (options.recordEvent) {
        await options.recordEvent(input);
      } else {
        await recordOperationEvent(getDatabase(), input);
      }
    } catch (err) {
      logger.warn({ err, eventType: input.eventType }, 'Failed to record Instagram event.');
    }
  };

  // POST /integrations/instagram/connections
  router.post('/integrations/instagram/connections', requireAuthMiddleware, async (req, res, next) => {
    try {
      const user = getAuthenticatedUser(req);
      const provider = getProvider();
      if (!provider.isConfigured()) {
        next(
          new AppError(
            503,
            'PROVIDER_UNAVAILABLE',
            'Instagram OAuth is not configured yet. Set META_APP_ID, META_APP_SECRET, and META_REDIRECT_URI.',
          ),
        );
        return;
      }

      const rawState = crypto.randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS);

      await getRepo().createOAuthState({
        ownerId: user.id,
        stateHash: hashState(rawState),
        expiresAt,
      });

      const authorizationUrl = provider.buildAuthorizationUrl(rawState);

      await writeEvent({
        ownerId: user.id,
        entityType: 'instagram_connection',
        entityId: user.id,
        actorType: 'USER',
        eventType: 'INSTAGRAM_OAUTH_STARTED',
        correlationId: typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined,
      });

      sendData(res, 200, {
        authorizationUrl,
        expiresAt: expiresAt.toISOString(),
      });
    } catch (err) {
      if (err instanceof MetaOAuthError) {
        next(new AppError(503, err.code, err.message));
        return;
      }
      next(err);
    }
  });

  // GET /integrations/instagram/callback
  router.get(
    '/integrations/instagram/callback',
    (req, res, next) => {
      if (isDevTunnelCallback(req, options.allowDevTunnelCallback) && !req.headers.cookie) {
        next();
        return;
      }
      void requireAuthMiddleware(req, res, next);
    },
    async (req, res) => {
      const frontendOrigin = getFrontendOrigin();
      const redirectWithStatus = (status: string, reason?: string) => {
        const url = new URL(`${frontendOrigin}/settings`);
        url.searchParams.set('instagram', status);
        if (reason) {
          url.searchParams.set('reason', reason);
        }
        res.redirect(302, url.toString());
      };

      try {
        const oauthError = typeof req.query.error === 'string' ? req.query.error.trim() : '';
        if (oauthError) {
          redirectWithStatus('cancelled', oauthError);
          return;
        }

        const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
        const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';

        if (!code || !state) {
          redirectWithStatus('error', 'missing_params');
          return;
        }

        let ownerId: string | null = null;
        if (req.authUser) {
          const user = getAuthenticatedUser(req);
          const stateValid = await getRepo().consumeOAuthState({
            ownerId: user.id,
            stateHash: hashState(state),
          });
          ownerId = stateValid ? user.id : null;
        } else if (isDevTunnelCallback(req, options.allowDevTunnelCallback)) {
          ownerId = await getRepo().consumeOAuthStateByHash(hashState(state));
        }

        if (!ownerId) {
          redirectWithStatus('error', 'invalid_state');
          return;
        }

        const provider = getProvider();
        const tokenResult = await provider.exchangeCodeForLongLivedToken(code);
        const account = await provider.fetchConnectedInstagramAccount(tokenResult.accessToken);
        const hasPublishScope = tokenResult.scopes.some((scope) => PUBLISH_SCOPES.has(scope));
        const eligibleForPublishing = account.eligibleForPublishing && hasPublishScope;
        const ineligibilityReason = eligibleForPublishing
          ? null
          : !hasPublishScope
            ? 'Missing Instagram content publishing permission. Please reconnect and grant publishing access.'
            : account.ineligibilityReason;

        const status = eligibleForPublishing
          ? InstagramConnectionStatus.CONNECTED
          : InstagramConnectionStatus.INELIGIBLE;

        // Avoid overwriting a user's previously valid CONNECTED account with an ineligible attempt,
        // and never persist encrypted OAuth tokens for INELIGIBLE connections.
        if (status === InstagramConnectionStatus.INELIGIBLE) {
          const existing = await getRepo().findByOwner(ownerId);
          if (existing.status === InstagramConnectionStatus.CONNECTED) {
            redirectWithStatus('ineligible', 'existing_kept');
            return;
          }
          await getRepo().upsertConnection({
            ownerId,
            status,
            igUserId: account.igUserId,
            igUsername: account.igUsername,
            accountType: account.accountType,
            pageId: account.pageId,
            pageName: account.pageName,
            scopes: tokenResult.scopes,
            eligibleForPublishing: false,
            ineligibilityReason,
            encryptedAccessToken: null,
            tokenExpiresAt: null,
          });
        } else {
          const encryptedAccessToken = encryptOAuthToken(
            tokenResult.accessToken,
            options.tokenEncryptionSecret,
          );
          const tokenExpiresAt = tokenResult.expiresInSeconds
            ? new Date(Date.now() + tokenResult.expiresInSeconds * 1000)
            : null;

          try {
            await getRepo().upsertConnection({
              ownerId,
              status,
              igUserId: account.igUserId,
              igUsername: account.igUsername,
              accountType: account.accountType,
              pageId: account.pageId,
              pageName: account.pageName,
              scopes: tokenResult.scopes,
              eligibleForPublishing: true,
              ineligibilityReason: null,
              encryptedAccessToken,
              tokenExpiresAt,
            });
          } catch (err) {
            if (isDuplicateKeyError(err)) {
              redirectWithStatus('error', 'duplicate_account');
              return;
            }
            throw err;
          }
        }

        await writeEvent({
          ownerId,
          entityType: 'instagram_connection',
          entityId: ownerId,
          actorType: 'USER',
          eventType: eligibleForPublishing ? 'INSTAGRAM_CONNECTED' : 'INSTAGRAM_INELIGIBLE',
          correlationId: typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined,
          safeMetadata: {
            eligibleForPublishing,
            accountType: account.accountType ?? 'UNKNOWN',
          },
        });

        redirectWithStatus(
          eligibleForPublishing ? 'connected' : 'ineligible',
          !hasPublishScope ? 'missing_publish_scope' : undefined,
        );
      } catch (err) {
        if (err instanceof MetaOAuthError) {
          redirectWithStatus('error', 'provider_unavailable');
          return;
        }
        logger.error({ err }, 'Unexpected error during Instagram OAuth callback.');
        redirectWithStatus('error', 'oauth_failed');
      }
    },
  );

  // GET /integrations/instagram/connection
  router.get('/integrations/instagram/connection', requireAuthMiddleware, async (req, res, next) => {
    try {
      const user = getAuthenticatedUser(req);
      const connection = await getRepo().findByOwner(user.id);
      sendData(res, 200, connection);
    } catch (err) {
      next(err);
    }
  });

  // DELETE /integrations/instagram/connection
  router.delete(
    '/integrations/instagram/connection',
    requireAuthMiddleware,
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        await getRepo().disconnectByOwner(user.id);
        let schedulesRepo: SchedulesRepository | null = options.schedulesRepository ?? null;
        if (!schedulesRepo) {
          try {
            schedulesRepo = new MongoSchedulesRepository(getDatabase());
          } catch {
            schedulesRepo = null;
          }
        }
        if (schedulesRepo) {
          await schedulesRepo.pauseActiveByOwner({
            ownerId: user.id,
            reason: 'Instagram connection was disconnected. Reconnect Instagram to resume.',
          });
        }
        await writeEvent({
          ownerId: user.id,
          entityType: 'instagram_connection',
          entityId: user.id,
          actorType: 'USER',
          eventType: 'INSTAGRAM_DISCONNECTED',
          correlationId: typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined,
        });
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
