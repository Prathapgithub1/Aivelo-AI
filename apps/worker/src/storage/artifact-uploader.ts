import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

export interface UploadedArtifactResult {
  storageProvider: 's3' | 'local_dev';
  objectKey: string;
  byteLength: number;
  sha256Checksum: string;
}

export interface ArtifactUploader {
  readonly provider: 's3' | 'local_dev';
  uploadFile(params: {
    ownerId: string;
    projectId: string;
    jobId: string;
    filename: string;
    localFilePath: string;
    contentType: string;
  }): Promise<UploadedArtifactResult>;
}

function sanitizeSegment(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!cleaned || cleaned.includes('..')) {
    throw new Error(`Invalid object key segment: "${raw}"`);
  }
  return cleaned;
}

export function buildScopedObjectKey(params: {
  ownerId: string;
  projectId: string;
  jobId: string;
  filename: string;
}): string {
  return [
    'owners',
    sanitizeSegment(params.ownerId),
    'projects',
    sanitizeSegment(params.projectId),
    'jobs',
    sanitizeSegment(params.jobId),
    sanitizeSegment(params.filename),
  ].join('/');
}

async function computeFileMetadata(filePath: string): Promise<{ byteLength: number; sha256: string }> {
  const stat = await fsp.stat(filePath);
  const hash = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return { byteLength: stat.size, sha256: hash.digest('hex') };
}

export class S3ArtifactUploader implements ArtifactUploader {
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

  async uploadFile(params: Parameters<ArtifactUploader['uploadFile']>[0]): Promise<UploadedArtifactResult> {
    const objectKey = buildScopedObjectKey(params);
    const { byteLength, sha256 } = await computeFileMetadata(params.localFilePath);

    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        Body: fs.createReadStream(params.localFilePath),
        ContentLength: byteLength,
        ContentType: params.contentType,
        ServerSideEncryption: 'AES256',
        Metadata: {
          sha256,
          ownerid: params.ownerId,
          projectid: params.projectId,
          jobid: params.jobId,
        },
      }),
    );

    return {
      storageProvider: 's3',
      objectKey,
      byteLength,
      sha256Checksum: sha256,
    };
  }
}

export class LocalDevArtifactUploader implements ArtifactUploader {
  public readonly provider = 'local_dev' as const;
  private readonly rootDir: string;

  constructor(options: { rootDir?: string } = {}) {
    this.rootDir = path.resolve(
      options.rootDir?.trim() || path.join(os.tmpdir(), 'aivelo-renders'),
    );
  }

  async uploadFile(params: Parameters<ArtifactUploader['uploadFile']>[0]): Promise<UploadedArtifactResult> {
    const objectKey = buildScopedObjectKey(params);
    const destPath = path.join(this.rootDir, ...objectKey.split('/'));
    await fsp.mkdir(path.dirname(destPath), { recursive: true });
    const { byteLength, sha256 } = await computeFileMetadata(params.localFilePath);
    await fsp.copyFile(params.localFilePath, destPath);
    return {
      storageProvider: 'local_dev',
      objectKey,
      byteLength,
      sha256Checksum: sha256,
    };
  }
}

export function createDefaultArtifactUploader(options: {
  nodeEnv: string;
  bucket?: string;
  region?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  artifactsRootDir?: string;
}): ArtifactUploader {
  const bucket = options.bucket?.trim();
  const region = options.region?.trim();
  if (bucket && region) {
    return new S3ArtifactUploader({
      bucket,
      region,
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
    });
  }
  if (options.nodeEnv === 'production') {
    throw new Error('AWS_S3_BUCKET and AWS_REGION are required in production for artifact uploads.');
  }
  return new LocalDevArtifactUploader({ rootDir: options.artifactsRootDir });
}
