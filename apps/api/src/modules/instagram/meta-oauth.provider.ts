import { createLogger, type Logger } from '@aivelo/logger';
import { apiEnv } from '../../config/env.js';

const DEFAULT_META_TIMEOUT_MS = 15_000;

export type MetaOAuthMode = 'instagram_login' | 'facebook_login';

export interface MetaTokenExchangeResult {
  accessToken: string;
  expiresInSeconds: number | null;
  scopes: string[];
}

export interface MetaInstagramAccountInfo {
  igUserId: string | null;
  igUsername: string | null;
  accountType: string | null;
  pageId: string | null;
  pageName: string | null;
  eligibleForPublishing: boolean;
  ineligibilityReason: string | null;
}

export interface MetaOAuthProvider {
  isConfigured(): boolean;
  buildAuthorizationUrl(state: string): string;
  exchangeCodeForLongLivedToken(code: string): Promise<MetaTokenExchangeResult>;
  fetchConnectedInstagramAccount(accessToken: string): Promise<MetaInstagramAccountInfo>;
}

export class MetaOAuthError extends Error {
  public readonly code: 'PROVIDER_UNAVAILABLE' | 'VALIDATION_ERROR';

  constructor(code: 'PROVIDER_UNAVAILABLE' | 'VALIDATION_ERROR', message: string) {
    super(message);
    this.name = 'MetaOAuthError';
    this.code = code;
  }
}

export const INSTAGRAM_LOGIN_SCOPES = [
  'instagram_business_basic',
  'instagram_business_content_publish',
] as const;

export const FACEBOOK_LOGIN_SCOPES = [
  'instagram_basic',
  'instagram_content_publish',
  'pages_show_list',
  'pages_read_engagement',
] as const;

export interface HttpMetaOAuthProviderOptions {
  appId?: string;
  appSecret?: string;
  redirectUri?: string;
  graphVersion?: string;
  oauthMode?: MetaOAuthMode;
  timeoutMs?: number;
  logger?: Logger;
  fetchImpl?: typeof fetch;
}

function parsePermissions(raw: unknown): string[] | null {
  if (Array.isArray(raw)) {
    const items = raw
      .filter((v): v is string => typeof v === 'string')
      .map((s) => s.trim())
      .filter(Boolean);
    return items.length > 0 ? items : [];
  }
  if (typeof raw === 'string') {
    const items = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return items.length > 0 ? items : [];
  }
  return null;
}

export class HttpMetaOAuthProvider implements MetaOAuthProvider {
  private readonly appId: string;
  private readonly appSecret: string;
  private readonly redirectUri: string;
  private readonly graphVersion: string;
  private readonly oauthMode: MetaOAuthMode;
  private readonly timeoutMs: number;
  private readonly logger: Logger;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpMetaOAuthProviderOptions = {}) {
    this.appId =
      options.appId?.trim() ||
      apiEnv.INSTAGRAM_CLIENT_ID?.trim() ||
      apiEnv.META_APP_ID?.trim() ||
      '';
    this.appSecret =
      options.appSecret?.trim() ||
      apiEnv.INSTAGRAM_CLIENT_SECRET?.trim() ||
      apiEnv.META_APP_SECRET?.trim() ||
      '';
    this.redirectUri =
      options.redirectUri?.trim() ||
      apiEnv.INSTAGRAM_REDIRECT_URI?.trim() ||
      apiEnv.META_REDIRECT_URI?.trim() ||
      '';
    this.graphVersion = options.graphVersion?.trim() || apiEnv.META_GRAPH_API_VERSION || 'v22.0';
    this.oauthMode = options.oauthMode ?? apiEnv.META_OAUTH_MODE ?? 'instagram_login';
    this.timeoutMs = options.timeoutMs ?? DEFAULT_META_TIMEOUT_MS;
    this.logger = options.logger ?? createLogger({ service: '@aivelo/api' });
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      throw new MetaOAuthError(
        'PROVIDER_UNAVAILABLE',
        isAbort
          ? 'Meta OAuth request timed out. Please try again.'
          : 'Could not reach Meta OAuth servers. Please try again.',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async logMetaError(stage: string, res: Response): Promise<void> {
    let errorCode: string | number | undefined;
    try {
      const json = (await res.clone().json()) as {
        error?: { code?: number | string; type?: string };
      };
      errorCode = json.error?.code ?? json.error?.type;
    } catch {
      // Ignore non-JSON error bodies.
    }
    this.logger.warn(
      { stage, status: res.status, errorCode: errorCode ?? null },
      'Meta OAuth API request failed.',
    );
  }

  isConfigured(): boolean {
    return Boolean(this.appId && this.appSecret && this.redirectUri);
  }

  buildAuthorizationUrl(state: string): string {
    if (!this.isConfigured()) {
      throw new MetaOAuthError(
        'PROVIDER_UNAVAILABLE',
        'Instagram OAuth is not configured on this server (missing client ID, secret, or redirect URI).',
      );
    }

    if (this.oauthMode === 'facebook_login') {
      const params = new URLSearchParams({
        client_id: this.appId,
        redirect_uri: this.redirectUri,
        state,
        scope: FACEBOOK_LOGIN_SCOPES.join(','),
        response_type: 'code',
        auth_type: 'rerequest',
      });
      return `https://www.facebook.com/${encodeURIComponent(this.graphVersion)}/dialog/oauth?${params.toString()}`;
    }

    const params = new URLSearchParams({
      client_id: this.appId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: INSTAGRAM_LOGIN_SCOPES.join(','),
      state,
    });

    return `https://www.instagram.com/oauth/authorize?${params.toString()}`;
  }

  async exchangeCodeForLongLivedToken(code: string): Promise<MetaTokenExchangeResult> {
    if (!this.isConfigured()) {
      throw new MetaOAuthError(
        'PROVIDER_UNAVAILABLE',
        'Instagram OAuth is not configured on this server.',
      );
    }

    const cleanCode = code.replace(/#_$/, '').trim();

    if (this.oauthMode === 'facebook_login') {
      return this.exchangeFacebookCode(cleanCode);
    }

    // Instagram API with Instagram Login:
    // 1) POST https://api.instagram.com/oauth/access_token (form-urlencoded)
    const formBody = new URLSearchParams({
      client_id: this.appId,
      client_secret: this.appSecret,
      grant_type: 'authorization_code',
      redirect_uri: this.redirectUri,
      code: cleanCode,
    });

    const shortRes = await this.fetchWithTimeout('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody.toString(),
    });

    if (!shortRes.ok) {
      await this.logMetaError('ig_short_token', shortRes);
      throw new MetaOAuthError(
        'PROVIDER_UNAVAILABLE',
        'Could not exchange Instagram authorization code with Meta.',
      );
    }

    const shortPayload = (await shortRes.json()) as {
      access_token?: string;
      permissions?: string | string[];
      data?: Array<{ access_token?: string; permissions?: string | string[] }>;
    };

    const shortToken =
      shortPayload.access_token?.trim() || shortPayload.data?.[0]?.access_token?.trim();
    if (!shortToken) {
      throw new MetaOAuthError('PROVIDER_UNAVAILABLE', 'Instagram did not return an access token.');
    }

    const parsedPermissions =
      parsePermissions(shortPayload.permissions) ??
      parsePermissions(shortPayload.data?.[0]?.permissions);
    const scopes = parsedPermissions ?? [...INSTAGRAM_LOGIN_SCOPES];

    // 2) GET https://graph.instagram.com/access_token?grant_type=ig_exchange_token&...
    const longParams = new URLSearchParams({
      grant_type: 'ig_exchange_token',
      client_secret: this.appSecret,
      access_token: shortToken,
    });

    const longRes = await this.fetchWithTimeout(
      `https://graph.instagram.com/access_token?${longParams.toString()}`,
      { method: 'GET' },
    );

    if (!longRes.ok) {
      await this.logMetaError('ig_long_token', longRes);
      throw new MetaOAuthError(
        'PROVIDER_UNAVAILABLE',
        'Could not obtain a long-lived Instagram access token from Meta.',
      );
    }

    const longPayload = (await longRes.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    const accessToken = longPayload.access_token?.trim();
    if (!accessToken) {
      throw new MetaOAuthError(
        'PROVIDER_UNAVAILABLE',
        'Meta did not return a long-lived Instagram access token.',
      );
    }
    const expiresInSeconds =
      typeof longPayload.expires_in === 'number' ? longPayload.expires_in : null;

    return {
      accessToken,
      expiresInSeconds,
      scopes,
    };
  }

  private async exchangeFacebookCode(code: string): Promise<MetaTokenExchangeResult> {
    const graphBase = `https://graph.facebook.com/${encodeURIComponent(this.graphVersion)}`;
    const shortParams = new URLSearchParams({
      client_id: this.appId,
      client_secret: this.appSecret,
      redirect_uri: this.redirectUri,
      code,
    });

    const shortRes = await this.fetchWithTimeout(
      `${graphBase}/oauth/access_token?${shortParams.toString()}`,
      { method: 'GET' },
    );

    if (!shortRes.ok) {
      await this.logMetaError('fb_short_token', shortRes);
      throw new MetaOAuthError(
        'PROVIDER_UNAVAILABLE',
        'Could not exchange Instagram authorization code with Meta.',
      );
    }

    const shortPayload = (await shortRes.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    const shortToken = shortPayload.access_token?.trim();
    if (!shortToken) {
      throw new MetaOAuthError('PROVIDER_UNAVAILABLE', 'Meta did not return an access token.');
    }

    const longParams = new URLSearchParams({
      grant_type: 'fb_exchange_token',
      client_id: this.appId,
      client_secret: this.appSecret,
      fb_exchange_token: shortToken,
    });

    const longRes = await this.fetchWithTimeout(
      `${graphBase}/oauth/access_token?${longParams.toString()}`,
      { method: 'GET' },
    );

    if (!longRes.ok) {
      await this.logMetaError('fb_long_token', longRes);
      throw new MetaOAuthError(
        'PROVIDER_UNAVAILABLE',
        'Could not obtain a long-lived Meta access token.',
      );
    }

    const longPayload = (await longRes.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    const accessToken = longPayload.access_token?.trim();
    if (!accessToken) {
      throw new MetaOAuthError(
        'PROVIDER_UNAVAILABLE',
        'Meta did not return a long-lived access token.',
      );
    }
    const expiresInSeconds =
      typeof longPayload.expires_in === 'number'
        ? longPayload.expires_in
        : typeof shortPayload.expires_in === 'number'
          ? shortPayload.expires_in
          : null;

    let scopes: string[] = [...FACEBOOK_LOGIN_SCOPES];
    try {
      const permRes = await this.fetchWithTimeout(
        `${graphBase}/me/permissions?access_token=${encodeURIComponent(accessToken)}`,
        { method: 'GET' },
      );
      if (permRes.ok) {
        const permPayload = (await permRes.json()) as {
          data?: Array<{ permission?: string; status?: string }>;
        };
        if (Array.isArray(permPayload.data)) {
          scopes = permPayload.data
            .filter((p) => p.status === 'granted' && typeof p.permission === 'string')
            .map((p) => p.permission!.trim())
            .filter(Boolean);
        }
      }
    } catch {
      // Keep default scopes list if optional permission introspection fails transiently.
    }

    return {
      accessToken,
      expiresInSeconds,
      scopes,
    };
  }

  async fetchConnectedInstagramAccount(accessToken: string): Promise<MetaInstagramAccountInfo> {
    if (this.oauthMode === 'facebook_login') {
      return this.fetchFacebookLinkedAccount(accessToken);
    }

    const params = new URLSearchParams({
      fields: 'user_id,username,account_type,name',
      access_token: accessToken,
    });

    const res = await this.fetchWithTimeout(
      `https://graph.instagram.com/${encodeURIComponent(this.graphVersion)}/me?${params.toString()}`,
      { method: 'GET' },
    );

    if (!res.ok) {
      await this.logMetaError('ig_profile', res);
      throw new MetaOAuthError(
        'PROVIDER_UNAVAILABLE',
        'Could not fetch Instagram account profile from Meta.',
      );
    }

    const payload = (await res.json()) as {
      id?: string;
      user_id?: string;
      username?: string;
      account_type?: string;
      name?: string;
    };

    const igUserId = (payload.user_id || payload.id || '').trim() || null;
    const accountType = (payload.account_type?.trim() || 'UNKNOWN').toUpperCase();
    const eligibleForPublishing =
      Boolean(igUserId) &&
      (accountType === 'BUSINESS' || accountType === 'MEDIA_CREATOR' || accountType === 'CREATOR');

    return {
      igUserId,
      igUsername: payload.username?.trim() || null,
      accountType,
      pageId: null,
      pageName: null,
      eligibleForPublishing,
      ineligibilityReason: eligibleForPublishing
        ? null
        : 'Only Instagram Professional (Business or Creator) accounts can publish videos. Switch your account type in Instagram settings.',
    };
  }

  private async fetchFacebookLinkedAccount(
    accessToken: string,
  ): Promise<MetaInstagramAccountInfo> {
    const graphBase = `https://graph.facebook.com/${encodeURIComponent(this.graphVersion)}`;
    const params = new URLSearchParams({
      fields:
        'id,name,instagram_business_account{id,username,name},connected_instagram_account{id,username,name}',
      access_token: accessToken,
    });

    const res = await this.fetchWithTimeout(`${graphBase}/me/accounts?${params.toString()}`, {
      method: 'GET',
    });

    if (!res.ok) {
      await this.logMetaError('fb_accounts', res);
      throw new MetaOAuthError(
        'PROVIDER_UNAVAILABLE',
        'Could not fetch linked Facebook Pages and Instagram Professional account.',
      );
    }

    const payload = (await res.json()) as {
      data?: Array<{
        id?: string;
        name?: string;
        instagram_business_account?: {
          id?: string;
          username?: string;
          name?: string;
        };
        connected_instagram_account?: {
          id?: string;
          username?: string;
          name?: string;
        };
      }>;
    };

    const pages = payload.data ?? [];
    const linkedPage = pages.find((page) =>
      Boolean(page.instagram_business_account?.id || page.connected_instagram_account?.id),
    );
    const igAccount =
      linkedPage?.instagram_business_account ?? linkedPage?.connected_instagram_account;

    if (linkedPage && igAccount?.id) {
      return {
        igUserId: igAccount.id,
        igUsername: igAccount.username ?? null,
        accountType: linkedPage.instagram_business_account?.id ? 'BUSINESS' : 'MEDIA_CREATOR',
        pageId: linkedPage.id ?? null,
        pageName: linkedPage.name ?? null,
        eligibleForPublishing: true,
        ineligibilityReason: null,
      };
    }

    // Fallback for New Pages Experience / granular scopes where /me/accounts omits Pages:
    // inspect debug_token.granular_scopes for granted instagram_basic target_ids.
    const appToken = `${this.appId}|${this.appSecret}`;
    const dbgParams = new URLSearchParams({
      input_token: accessToken,
      access_token: appToken,
    });
    const dbgRes = await this.fetchWithTimeout(
      `${graphBase}/debug_token?${dbgParams.toString()}`,
      { method: 'GET' },
    );

    if (dbgRes.ok) {
      const dbgPayload = (await dbgRes.json()) as {
        data?: {
          granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>;
        };
      };
      const scopes = dbgPayload.data?.granular_scopes ?? [];
      const igScope = scopes.find(
        (s) =>
          (s.scope === 'instagram_basic' || s.scope === 'instagram_content_publish') &&
          Array.isArray(s.target_ids) &&
          s.target_ids.length > 0,
      );
      const grantedIgId = igScope?.target_ids?.[0]?.trim();

      if (grantedIgId) {
        const igRes = await this.fetchWithTimeout(
          `${graphBase}/${encodeURIComponent(grantedIgId)}?fields=id,username,name&access_token=${encodeURIComponent(accessToken)}`,
          { method: 'GET' },
        );
        if (igRes.ok) {
          const igData = (await igRes.json()) as {
            id?: string;
            username?: string;
            name?: string;
          };
          const pageScope = scopes.find(
            (s) =>
              s.scope === 'pages_show_list' &&
              Array.isArray(s.target_ids) &&
              s.target_ids.length > 0,
          );
          const grantedPageId = pageScope?.target_ids?.[pageScope.target_ids.length - 1] ?? null;
          let grantedPageName: string | null = null;
          if (grantedPageId) {
            const pgRes = await this.fetchWithTimeout(
              `${graphBase}/${encodeURIComponent(grantedPageId)}?fields=id,name&access_token=${encodeURIComponent(accessToken)}`,
              { method: 'GET' },
            );
            if (pgRes.ok) {
              const pgData = (await pgRes.json()) as { name?: string };
              grantedPageName = pgData.name ?? null;
            }
          }

          return {
            igUserId: igData.id || grantedIgId,
            igUsername: igData.username ?? null,
            accountType: 'BUSINESS',
            pageId: grantedPageId,
            pageName: grantedPageName,
            eligibleForPublishing: true,
            ineligibilityReason: null,
          };
        }
      }
    }

    return {
      igUserId: null,
      igUsername: null,
      accountType: 'PERSONAL',
      pageId: pages[0]?.id ?? null,
      pageName: pages[0]?.name ?? null,
      eligibleForPublishing: false,
      ineligibilityReason:
        'No Instagram Business or Creator account is linked to your Facebook Pages. Switch your Instagram account to Professional and link it to a Facebook Page.',
    };
  }
}
