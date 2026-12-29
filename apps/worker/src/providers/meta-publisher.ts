export type MetaReelPublishOutcome =
  | {
      kind: 'published';
      igContainerId: string;
      igMediaId: string;
      permalink: string | null;
    }
  | {
      kind: 'failed';
      igContainerId: string | null;
      code: string;
      message: string;
      retryable: boolean;
    }
  | {
      kind: 'outcome_unknown';
      igContainerId: string;
      code: string;
      message: string;
    };

export interface MetaReelsPublisherOptions {
  graphBaseUrl?: string;
  oauthMode?: 'instagram_login' | 'facebook_login';
  graphVersion?: string;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveGraphBaseUrl(options: MetaReelsPublisherOptions): string {
  if (options.graphBaseUrl?.trim()) {
    return options.graphBaseUrl.trim().replace(/\/+$/, '');
  }
  const version = options.graphVersion?.trim() || process.env.META_GRAPH_API_VERSION?.trim() || 'v22.0';
  const mode =
    options.oauthMode ??
    (process.env.META_OAUTH_MODE?.trim() as 'instagram_login' | 'facebook_login' | undefined) ??
    'instagram_login';
  const host = mode === 'instagram_login' ? 'https://graph.instagram.com' : 'https://graph.facebook.com';
  return `${host}/${encodeURIComponent(version)}`;
}

async function parseMetaErrorCode(res: Response): Promise<number | string | null> {
  try {
    const json = (await res.clone().json()) as {
      error?: { code?: number | string };
    };
    return json.error?.code ?? null;
  } catch {
    return null;
  }
}

export class MetaReelsPublisher {
  private readonly graphBaseUrl: string;
  private readonly pollIntervalMs: number;
  private readonly maxPollAttempts: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: MetaReelsPublisherOptions = {}) {
    this.graphBaseUrl = resolveGraphBaseUrl(options);
    this.pollIntervalMs = options.pollIntervalMs ?? 3_000;
    this.maxPollAttempts = options.maxPollAttempts ?? 40;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async publishReel(input: {
    igUserId: string;
    accessToken: string;
    videoUrl: string;
    caption: string;
  }): Promise<MetaReelPublishOutcome> {
    // Step 1: Create media container
    const createBody = new URLSearchParams({
      media_type: 'REELS',
      video_url: input.videoUrl,
      caption: input.caption,
      access_token: input.accessToken,
    });

    let containerId: string;
    try {
      const createRes = await this.fetchWithTimeout(
        `${this.graphBaseUrl}/${encodeURIComponent(input.igUserId)}/media`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: createBody.toString(),
        },
      );

      if (!createRes.ok) {
        const metaCode = await parseMetaErrorCode(createRes);
        const isAuthErr =
          createRes.status === 401 ||
          createRes.status === 403 ||
          metaCode === 190 ||
          metaCode === '190';
        console.warn('[worker] Meta media container creation failed', {
          status: createRes.status,
          metaCode,
        });
        return {
          kind: 'failed',
          igContainerId: null,
          code: isAuthErr ? 'REAUTHORIZATION_REQUIRED' : 'PROVIDER_UNAVAILABLE',
          message: isAuthErr
            ? 'Instagram authorization expired or was revoked. Please reconnect Instagram.'
            : `Instagram media container creation failed (HTTP ${createRes.status}).`,
          retryable: !isAuthErr && createRes.status >= 500,
        };
      }

      const createPayload = (await createRes.json()) as { id?: string };
      if (!createPayload.id) {
        return {
          kind: 'failed',
          igContainerId: null,
          code: 'PROVIDER_UNAVAILABLE',
          message: 'Instagram did not return a media container ID.',
          retryable: true,
        };
      }
      containerId = createPayload.id;
    } catch {
      return {
        kind: 'failed',
        igContainerId: null,
        code: 'PROVIDER_UNAVAILABLE',
        message: 'Could not reach Meta Graph API to create Reel container.',
        retryable: true,
      };
    }

    // Step 2: Poll container processing status
    let containerReady = false;
    for (let attempt = 0; attempt < this.maxPollAttempts; attempt += 1) {
      try {
        const statusRes = await this.fetchWithTimeout(
          `${this.graphBaseUrl}/${encodeURIComponent(containerId)}?fields=status_code,status&access_token=${encodeURIComponent(input.accessToken)}`,
          { method: 'GET' },
        );
        if (statusRes.ok) {
          const statusData = (await statusRes.json()) as { status_code?: string };
          const code = (statusData.status_code ?? '').toUpperCase();
          if (code === 'FINISHED' || code === 'PUBLISHED') {
            containerReady = true;
            break;
          }
          if (code === 'ERROR' || code === 'EXPIRED') {
            return {
              kind: 'failed',
              igContainerId: containerId,
              code: 'MEDIA_PROCESSING_FAILED',
              message: `Instagram rejected or failed to process the video container (${code}).`,
              retryable: false,
            };
          }
        }
      } catch {
        // Transient poll error; continue polling up to maxPollAttempts
      }
      await sleep(this.pollIntervalMs);
    }

    if (!containerReady) {
      return {
        kind: 'failed',
        igContainerId: containerId,
        code: 'CONTAINER_TIMEOUT',
        message: 'Instagram media container did not finish processing in time.',
        retryable: true,
      };
    }

    // Step 3: Publish container (OUTCOME_UNKNOWN guard on uncertain network/5xx)
    const publishBody = new URLSearchParams({
      creation_id: containerId,
      access_token: input.accessToken,
    });

    let mediaId: string;
    try {
      const pubRes = await this.fetchWithTimeout(
        `${this.graphBaseUrl}/${encodeURIComponent(input.igUserId)}/media_publish`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: publishBody.toString(),
        },
      );

      if (!pubRes.ok) {
        const metaCode = await parseMetaErrorCode(pubRes);
        console.warn('[worker] Meta media_publish failed', {
          status: pubRes.status,
          metaCode,
        });
        if (pubRes.status >= 500 || pubRes.status === 429) {
          return {
            kind: 'outcome_unknown',
            igContainerId: containerId,
            code: 'OUTCOME_UNKNOWN',
            message:
              'Instagram publish response was uncertain. Check your Instagram profile before retrying to avoid duplicate posts.',
          };
        }
        const isAuthErr =
          pubRes.status === 401 ||
          pubRes.status === 403 ||
          metaCode === 190 ||
          metaCode === '190';
        return {
          kind: 'failed',
          igContainerId: containerId,
          code: isAuthErr ? 'REAUTHORIZATION_REQUIRED' : 'PUBLISH_REJECTED',
          message: isAuthErr
            ? 'Instagram authorization expired or was revoked. Please reconnect Instagram.'
            : `Instagram rejected media_publish (HTTP ${pubRes.status}).`,
          retryable: false,
        };
      }

      const pubPayload = (await pubRes.json()) as { id?: string };
      if (!pubPayload.id) {
        return {
          kind: 'outcome_unknown',
          igContainerId: containerId,
          code: 'OUTCOME_UNKNOWN',
          message:
            'Instagram publish succeeded without a media ID. Check your profile before retrying.',
        };
      }
      mediaId = pubPayload.id;
    } catch {
      return {
        kind: 'outcome_unknown',
        igContainerId: containerId,
        code: 'OUTCOME_UNKNOWN',
        message:
          'Network timeout during Instagram media_publish. Check your Instagram profile before retrying to prevent duplicates.',
      };
    }

    // Step 4: Fetch permalink (best-effort)
    let permalink: string | null = null;
    try {
      const mediaRes = await this.fetchWithTimeout(
        `${this.graphBaseUrl}/${encodeURIComponent(mediaId)}?fields=id,permalink&access_token=${encodeURIComponent(input.accessToken)}`,
        { method: 'GET' },
      );
      if (mediaRes.ok) {
        const mediaData = (await mediaRes.json()) as { permalink?: string };
        permalink = mediaData.permalink ?? null;
      }
    } catch {
      // Non-fatal; mediaId is already published
    }

    return {
      kind: 'published',
      igContainerId: containerId,
      igMediaId: mediaId,
      permalink,
    };
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }
}
