import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { apiEnv } from '../../config/env.js';

export type StorageProviderKind = 's3' | 'local_dev';

export interface SignedUrlResult {
  url: string;
  expiresAt: string;
  expiresInSeconds: number;
}

export interface ObjectStorageAdapter {
  readonly provider: StorageProviderKind;
  exists(objectKey: string): Promise<boolean>;
  createSignedGetUrl(params: {
    assetId: string;
    objectKey: string;
    contentType: string;
    disposition: 'inline' | 'attachment';
    filename?: string;
    expiresInSeconds?: number;
  }): Promise<SignedUrlResult>;
}

export interface LocalMediaTokenPayload {
  assetId: string;
  objectKey: string;
  contentType: string;
  disposition: 'inline' | 'attachment';
  filename?: string;
  exp: number;
}

function sanitizeSafeObjectKey(raw: string): string {
  const normalized = raw.replaceAll('\\', '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || normalized.includes('\0')) {
    throw new Error('Invalid storage object key.');
  }
  return normalized;
}

function getSigningSecret(): string {
  const base =
    apiEnv.WORKER_SERVICE_SECRET?.trim() ||
    apiEnv.BETTER_AUTH_SECRET?.trim() ||
    null;
  if (!base) {
    if (apiEnv.NODE_ENV === 'production') {
      throw new Error(
        'WORKER_SERVICE_SECRET or BETTER_AUTH_SECRET must be set in production for media URL signing.',
      );
    }
    return crypto
      .createHash('sha256')
      .update('media-url:aivelo-local-dev-media-signing-secret')
      .digest('hex');
  }
  return crypto.createHash('sha256').update(`media-url:${base}`).digest('hex');
}

export function signLocalMediaToken(
  payload: LocalMediaTokenPayload,
  secret: string = getSigningSecret(),
): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyLocalMediaToken(
  token: string,
  secret: string = getSigningSecret(),
): LocalMediaTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as LocalMediaTokenPayload;
    if (
      !parsed ||
      typeof parsed.assetId !== 'string' ||
      typeof parsed.objectKey !== 'string' ||
      typeof parsed.contentType !== 'string' ||
      (parsed.disposition !== 'inline' && parsed.disposition !== 'attachment') ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    sanitizeSafeObjectKey(parsed.objectKey);
    return parsed;
  } catch {
    return null;
  }
}

export function resolveLocalFilePath(objectKey: string, rootDir?: string): string {
  const safeKey = sanitizeSafeObjectKey(objectKey);
  const baseRoot = path.resolve(
    rootDir?.trim() ||
      apiEnv.WORKER_ARTIFACTS_DIR?.trim() ||
      path.join(os.tmpdir(), 'aivelo-renders'),
  );
  const resolved = path.resolve(baseRoot, safeKey);
  const relative = path.relative(baseRoot, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('Storage key escapes configured root directory.');
  }
  return resolved;
}

function isS3NotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    err.name === 'NotFound' ||
    err.name === 'NoSuchKey' ||
    err.$metadata?.httpStatusCode === 404
  );
}

export function buildContentDisposition(
  disposition: 'inline' | 'attachment',
  filename?: string,
): string {
  if (disposition === 'inline') {
    return 'inline';
  }
  const safeName = (filename || 'aivelo-video.mp4')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return `attachment; filename="${safeName || 'aivelo-video.mp4'}"`;
}

export class S3ObjectStorageAdapter implements ObjectStorageAdapter {
  public readonly provider = 's3' as const;
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(options: {
    bucket: string;
    region: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    client?: S3Client;
  }) {
    this.bucket = options.bucket.trim();
    this.client =
      options.client ??
      new S3Client({
        region: options.region.trim(),
        ...(options.accessKeyId?.trim() && options.secretAccessKey?.trim()
          ? {
              credentials: {
                accessKeyId: options.accessKeyId.trim(),
                secretAccessKey: options.secretAccessKey.trim(),
              },
            }
          : {}),
      });
  }

  async exists(objectKey: string): Promise<boolean> {
    const Key = sanitizeSafeObjectKey(objectKey);
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key }));
      return true;
    } catch (error) {
      if (isS3NotFoundError(error)) {
        return false;
      }
      throw error;
    }
  }

  async createSignedGetUrl(params: {
    assetId: string;
    objectKey: string;
    contentType: string;
    disposition: 'inline' | 'attachment';
    filename?: string;
    expiresInSeconds?: number;
  }): Promise<SignedUrlResult> {
    const Key = sanitizeSafeObjectKey(params.objectKey);
    const expiresInSeconds = params.expiresInSeconds ?? (params.disposition === 'attachment' ? 120 : 300);
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key,
      ResponseContentType: params.contentType,
      ResponseContentDisposition: buildContentDisposition(params.disposition, params.filename),
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
    return {
      url,
      expiresInSeconds,
      expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
    };
  }
}

export class LocalDevObjectStorageAdapter implements ObjectStorageAdapter {
  public readonly provider = 'local_dev' as const;
  private readonly rootDir: string;
  private readonly apiOrigin: string;
  private readonly secret: string;

  constructor(options: { rootDir?: string; apiOrigin?: string; secret?: string } = {}) {
    this.rootDir =
      options.rootDir?.trim() ||
      apiEnv.WORKER_ARTIFACTS_DIR?.trim() ||
      path.join(os.tmpdir(), 'aivelo-renders');
    const port = apiEnv.PORT || 5000;
    this.apiOrigin = (
      options.apiOrigin?.trim() ||
      apiEnv.BETTER_AUTH_URL?.trim() ||
      `http://localhost:${port}`
    ).replace(/\/+$/, '');
    this.secret = options.secret?.trim() || getSigningSecret();
  }

  async exists(objectKey: string): Promise<boolean> {
    try {
      const fullPath = resolveLocalFilePath(objectKey, this.rootDir);
      const stat = await fs.stat(fullPath);
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  }

  async createSignedGetUrl(params: {
    assetId: string;
    objectKey: string;
    contentType: string;
    disposition: 'inline' | 'attachment';
    filename?: string;
    expiresInSeconds?: number;
  }): Promise<SignedUrlResult> {
    const safeKey = sanitizeSafeObjectKey(params.objectKey);
    const expiresInSeconds = params.expiresInSeconds ?? (params.disposition === 'attachment' ? 120 : 300);
    const exp = Date.now() + expiresInSeconds * 1000;
    const token = signLocalMediaToken(
      {
        assetId: params.assetId,
        objectKey: safeKey,
        contentType: params.contentType,
        disposition: params.disposition,
        ...(params.filename ? { filename: params.filename } : {}),
        exp,
      },
      this.secret,
    );
    return {
      url: `${this.apiOrigin}/api/v1/assets/local/${encodeURIComponent(token)}`,
      expiresInSeconds,
      expiresAt: new Date(exp).toISOString(),
    };
  }
}

export function createDefaultStorageAdapter(): ObjectStorageAdapter {
  const bucket = apiEnv.AWS_S3_BUCKET?.trim();
  const region = apiEnv.AWS_REGION?.trim();
  if (bucket && region) {
    return new S3ObjectStorageAdapter({
      bucket,
      region,
      accessKeyId: apiEnv.AWS_ACCESS_KEY_ID,
      secretAccessKey: apiEnv.AWS_SECRET_ACCESS_KEY,
    });
  }
  if (apiEnv.NODE_ENV === 'production') {
    throw new Error('AWS_S3_BUCKET and AWS_REGION are required in production for private media storage.');
  }
  return new LocalDevObjectStorageAdapter();
}
