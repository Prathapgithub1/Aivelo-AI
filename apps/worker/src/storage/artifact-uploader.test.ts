import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import {
  LocalDevArtifactUploader,
  S3ArtifactUploader,
  buildScopedObjectKey,
} from './artifact-uploader.js';

describe('Feature 13 — Worker Artifact Uploader', () => {
  it('builds owner/project/job-scoped object keys cleanly', () => {
    expect(
      buildScopedObjectKey({
        ownerId: 'usr_1',
        projectId: 'prj_2',
        jobId: 'job_3',
        filename: 'video.mp4',
      }),
    ).toBe('owners/usr_1/projects/prj_2/jobs/job_3/video.mp4');
  });

  it('uploads artifacts to private S3 with AES256 encryption and SHA-256 metadata', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aivelo-s3-'));
    const filePath = path.join(tmpDir, 'video.mp4');
    await fs.writeFile(filePath, Buffer.from('mp4-data'));

    const sendMock = vi.fn(async () => ({}));
    const uploader = new S3ArtifactUploader({
      bucket: 'aivelo-private-media',
      region: 'ap-south-1',
      client: { send: sendMock } as unknown as S3Client,
    });

    try {
      const result = await uploader.uploadFile({
        ownerId: 'usr_1',
        projectId: 'prj_1',
        jobId: 'job_1',
        filename: 'video.mp4',
        localFilePath: filePath,
        contentType: 'video/mp4',
      });

      expect(result.storageProvider).toBe('s3');
      expect(result.objectKey).toBe('owners/usr_1/projects/prj_1/jobs/job_1/video.mp4');
      expect(result.sha256Checksum).toMatch(/^[a-f0-9]{64}$/);
      expect(sendMock).toHaveBeenCalledTimes(1);
      const sentCmd = (sendMock.mock.calls as unknown[][])[0]?.[0] as PutObjectCommand;
      expect(sentCmd).toBeInstanceOf(PutObjectCommand);
      expect(sentCmd.input.ServerSideEncryption).toBe('AES256');
      expect(sentCmd.input.Bucket).toBe('aivelo-private-media');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('copies artifacts into scoped local_dev storage with SHA-256 checksum', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aivelo-local-'));
    const srcPath = path.join(tmpDir, 'source.mp4');
    const rootDir = path.join(tmpDir, 'store');
    await fs.writeFile(srcPath, Buffer.from('local-mp4-data'));

    try {
      const uploader = new LocalDevArtifactUploader({ rootDir });
      const res = await uploader.uploadFile({
        ownerId: 'u1',
        projectId: 'p1',
        jobId: 'j1',
        filename: 'video.mp4',
        localFilePath: srcPath,
        contentType: 'video/mp4',
      });
      expect(res.storageProvider).toBe('local_dev');
      const stored = await fs.readFile(path.join(rootDir, ...res.objectKey.split('/')));
      expect(stored.toString()).toBe('local-mp4-data');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
