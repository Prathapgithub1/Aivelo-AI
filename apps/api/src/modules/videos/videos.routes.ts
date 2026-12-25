import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
  type Router as ExpressRouter,
} from 'express';
import { ObjectId, type Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import {
  AssetStatus,
  AssetType,
  ProjectStatus,
  approveVideoVersionSchema,
  assetIdParamsSchema,
  generationJobIdParamsSchema,
  projectIdParamsSchema,
  registerVideoArtifactSchema,
  videoVersionIdParamsSchema,
  type AssetAccessDto,
  type RegisterVideoArtifactInput,
  type VideoDownloadDto,
} from '@aivelo/shared';
import { getDatabase } from '../../config/database.js';
import { apiEnv } from '../../config/env.js';
import { AppError } from '../../middleware/error-handler.js';
import {
  createRequireAuth,
  getAuthenticatedUser,
  type RequireAuthOptions,
} from '../../middleware/require-auth.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { sendData } from '../../utils/api-response.js';
import {
  LocalDevObjectStorageAdapter,
  MongoAssetsRepository,
  buildContentDisposition,
  createDefaultStorageAdapter,
  resolveLocalFilePath,
  verifyLocalMediaToken,
  type AssetsRepository,
  type ObjectStorageAdapter,
} from '../assets/index.js';
import { GENERATION_JOBS_COLLECTION, type GenerationJobDocument } from '../generation/generation.repository.js';
import { WORKER_SECRET_HEADER } from '../generation/generation.routes.js';
import { recordOperationEvent, type RecordOperationEventInput } from '../operations/index.js';
import { PROJECTS_COLLECTION } from '../projects/projects.indexes.js';
import { MongoProjectsRepository, type ProjectsRepository } from '../projects/index.js';
import { MongoVideosRepository, type VideosRepository } from './videos.repository.js';

export interface CreateVideosRouterOptions extends RequireAuthOptions {
  logger?: Logger;
  db?: Db;
  projectsRepository?: ProjectsRepository;
  videosRepository?: VideosRepository;
  assetsRepository?: AssetsRepository;
  storageAdapter?: ObjectStorageAdapter;
  localArtifactsRootDir?: string;
  localMediaSigningSecret?: string;
  workerServiceSecret?: string;
  recordEvent?: (input: RecordOperationEventInput) => Promise<void>;
}

function getEffectiveWorkerSecret(override?: string): string | null {
  const configured = override?.trim() || apiEnv.WORKER_SERVICE_SECRET?.trim();
  if (configured) return configured;
  if (apiEnv.NODE_ENV === 'production') return null;
  const base = apiEnv.BETTER_AUTH_SECRET?.trim() || 'aivelo-local-dev-worker-secret';
  return crypto.createHash('sha256').update(`worker:${base}`).digest('hex');
}

function timingSafeMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function parseRange(
  header: string,
  totalLength: number,
): { start: number; end: number } | 'invalid' | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return 'invalid';
  if (!rawStart && rawEnd) {
    const suffix = Number(rawEnd);
    if (!Number.isInteger(suffix) || suffix <= 0) return 'invalid';
    return { start: Math.max(0, totalLength - suffix), end: totalLength - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd ? Number(rawEnd) : totalLength - 1;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= totalLength || end < start) {
    return 'invalid';
  }
  return { start, end: Math.min(end, totalLength - 1) };
}

function buildDownloadFilename(title: string, version: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'aivelo-video'}-v${version}.mp4`;
}

export function createVideosRouter(options: CreateVideosRouterOptions = {}): ExpressRouter {
  const router: ExpressRouter = Router();
  const logger = options.logger ?? createLogger({ service: '@aivelo/api' });
  const requireAuthMiddleware = createRequireAuth(options);

  const getDb = (): Db => options.db ?? getDatabase();
  const getProjectsRepo = (): ProjectsRepository =>
    options.projectsRepository ?? new MongoProjectsRepository(getDb());
  const getVideosRepo = (): VideosRepository =>
    options.videosRepository ?? new MongoVideosRepository(getDb());
  const getAssetsRepo = (): AssetsRepository =>
    options.assetsRepository ?? new MongoAssetsRepository(getDb());
  const getStorageForProvider = (provider: 's3' | 'local_dev'): ObjectStorageAdapter => {
    if (options.storageAdapter && options.storageAdapter.provider === provider) {
      return options.storageAdapter;
    }
    if (provider === 'local_dev' && apiEnv.NODE_ENV !== 'production') {
      return new LocalDevObjectStorageAdapter({
        rootDir: options.localArtifactsRootDir,
        secret: options.localMediaSigningSecret,
      });
    }
    return options.storageAdapter ?? createDefaultStorageAdapter();
  };

  const writeEvent = async (input: RecordOperationEventInput): Promise<void> => {
    try {
      if (options.recordEvent) {
        await options.recordEvent(input);
      } else {
        await recordOperationEvent(getDb(), input);
      }
    } catch (err) {
      logger.warn({ err, eventType: input.eventType }, 'Failed to record video/asset event.');
    }
  };

  const requireWorkerAuth = (req: Request, _res: Response, next: NextFunction): void => {
    const expected = getEffectiveWorkerSecret(options.workerServiceSecret);
    const provided = req.header(WORKER_SECRET_HEADER)?.trim() ?? '';
    if (!expected || !provided || !timingSafeMatch(expected, provided)) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Invalid worker service credentials.'));
      return;
    }
    next();
  };

  // GET /projects/:projectId/videos
  router.get(
    '/projects/:projectId/videos',
    requireAuthMiddleware,
    validateParams(projectIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId } = req.params as { projectId: string };
        const project = await getProjectsRepo().findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }
        const videos = await getVideosRepo().listByProject({ ownerId: user.id, projectId });
        sendData(res, 200, videos);
      } catch (error) {
        next(error);
      }
    },
  );

  // GET /projects/:projectId/videos/:videoVersionId
  router.get(
    '/projects/:projectId/videos/:videoVersionId',
    requireAuthMiddleware,
    validateParams(videoVersionIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId, videoVersionId } = req.params as {
          projectId: string;
          videoVersionId: string;
        };
        const project = await getProjectsRepo().findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }
        const video = await getVideosRepo().findById({
          ownerId: user.id,
          projectId,
          videoVersionId,
        });
        if (!video) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Video version not found.'));
          return;
        }
        sendData(res, 200, video);
      } catch (error) {
        next(error);
      }
    },
  );

  // POST /projects/:projectId/videos/:videoVersionId/approval (validated outputs only)
  router.post(
    '/projects/:projectId/videos/:videoVersionId/approval',
    requireAuthMiddleware,
    validateParams(videoVersionIdParamsSchema),
    validateBody(approveVideoVersionSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId, videoVersionId } = req.params as {
          projectId: string;
          videoVersionId: string;
        };
        const correlationId =
          typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

        const project = await getProjectsRepo().findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const result = await getVideosRepo().approveVersion({
          ownerId: user.id,
          projectId,
          videoVersionId,
        });
        if (result.kind === 'not_found') {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Video version not found.'));
          return;
        }
        if (result.kind === 'not_validated') {
          next(new AppError(409, 'CONFLICT', result.message));
          return;
        }
        if (result.kind === 'already_approved') {
          sendData(res, 200, result.video);
          return;
        }

        await getDb()
          .collection(PROJECTS_COLLECTION)
          .updateOne(
            { _id: new ObjectId(projectId), ownerId: new ObjectId(user.id) },
            {
              $set: {
                latestSuccessfulVideoVersionId: new ObjectId(result.video.id),
                status: ProjectStatus.READY,
                updatedAt: new Date(),
              },
            },
          )
          .catch((err) => {
            logger.warn({ err, projectId }, 'Failed to update project pointer after video approval.');
          });

        await writeEvent({
          ownerId: user.id,
          projectId,
          entityType: 'videoVersion',
          entityId: result.video.id,
          eventType: 'VIDEO_VERSION_APPROVED',
          actorType: 'USER',
          correlationId,
          safeMetadata: { version: result.video.version },
        });

        sendData(res, 200, result.video);
      } catch (error) {
        next(error);
      }
    },
  );

  // GET /projects/:projectId/videos/:videoVersionId/download (no Instagram required)
  router.get(
    '/projects/:projectId/videos/:videoVersionId/download',
    requireAuthMiddleware,
    validateParams(videoVersionIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { projectId, videoVersionId } = req.params as {
          projectId: string;
          videoVersionId: string;
        };

        const project = await getProjectsRepo().findById({ ownerId: user.id, projectId });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found.'));
          return;
        }

        const video = await getVideosRepo().findById({
          ownerId: user.id,
          projectId,
          videoVersionId,
        });
        if (!video) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Video version not found.'));
          return;
        }

        const assetsRepo = getAssetsRepo();
        const asset = await assetsRepo.findById({
          ownerId: user.id,
          assetId: video.videoAssetId,
        });
        if (!asset) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Video asset record not found.'));
          return;
        }

        const storage = getStorageForProvider(asset.storageProvider);
        const present = await storage.exists(asset.objectKey);
        if (!present) {
          await assetsRepo.markStatus({
            ownerId: user.id,
            assetId: asset.id,
            status: AssetStatus.MISSING,
          });
          next(
            new AppError(
              409,
              'CONFLICT',
              'Media file is missing from private storage. Regenerate this video to create a fresh reviewable version.',
              { assetStatus: AssetStatus.MISSING },
            ),
          );
          return;
        }

        const filename = buildDownloadFilename(video.title, video.version);
        const signed = await storage.createSignedGetUrl({
          assetId: asset.id,
          objectKey: asset.objectKey,
          contentType: asset.contentType,
          disposition: 'attachment',
          filename,
          expiresInSeconds: 120,
        });

        const payload: VideoDownloadDto = {
          videoVersionId: video.id,
          filename,
          url: signed.url,
          contentType: asset.contentType,
          byteLength: asset.byteLength,
          sha256Checksum: video.sha256Checksum,
          expiresAt: signed.expiresAt,
          expiresInSeconds: signed.expiresInSeconds,
        };
        sendData(res, 200, payload);
      } catch (error) {
        next(error);
      }
    },
  );

  // GET /assets/:assetId/access (short-lived signed inline access URL)
  router.get(
    '/assets/:assetId/access',
    requireAuthMiddleware,
    validateParams(assetIdParamsSchema),
    async (req, res, next) => {
      try {
        const user = getAuthenticatedUser(req);
        const { assetId } = req.params as { assetId: string };

        const assetsRepo = getAssetsRepo();
        const asset = await assetsRepo.findById({ ownerId: user.id, assetId });
        if (!asset) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Asset not found.'));
          return;
        }

        const project = await getProjectsRepo().findById({
          ownerId: user.id,
          projectId: asset.projectId,
        });
        if (!project) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Asset not found.'));
          return;
        }

        const storage = getStorageForProvider(asset.storageProvider);
        const present = await storage.exists(asset.objectKey);
        if (!present) {
          await assetsRepo.markStatus({
            ownerId: user.id,
            assetId: asset.id,
            status: AssetStatus.MISSING,
          });
          next(
            new AppError(
              409,
              'CONFLICT',
              'Media file is missing from private storage. Please regenerate the video.',
              { assetStatus: AssetStatus.MISSING },
            ),
          );
          return;
        }

        const signed = await storage.createSignedGetUrl({
          assetId: asset.id,
          objectKey: asset.objectKey,
          contentType: asset.contentType,
          disposition: 'inline',
          expiresInSeconds: 300,
        });

        const payload: AssetAccessDto = {
          assetId: asset.id,
          url: signed.url,
          contentType: asset.contentType,
          byteLength: asset.byteLength,
          expiresAt: signed.expiresAt,
          expiresInSeconds: signed.expiresInSeconds,
        };
        sendData(res, 200, payload);
      } catch (error) {
        next(error);
      }
    },
  );

  // GET /assets/local/:token (HMAC-signed dev-only local streaming endpoint with Range support)
  router.get('/assets/local/:token', async (req, res, next) => {
    try {
      if (apiEnv.NODE_ENV === 'production' && !options.localArtifactsRootDir) {
        next(new AppError(404, 'NOT_FOUND', 'Local media endpoint is disabled in production.'));
        return;
      }

      const token = String(req.params.token ?? '');
      const verified = verifyLocalMediaToken(token, options.localMediaSigningSecret);
      if (!verified) {
        next(new AppError(403, 'FORBIDDEN', 'Media access link is invalid or expired.'));
        return;
      }

      const fullPath = resolveLocalFilePath(verified.objectKey, options.localArtifactsRootDir);
      let stat;
      try {
        stat = await fsp.stat(fullPath);
      } catch {
        next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Media file not found.'));
        return;
      }

      const baseHeaders: Record<string, string | number> = {
        'Content-Type': verified.contentType,
        'Content-Disposition': buildContentDisposition(verified.disposition, verified.filename),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      };

      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && rangeHeader.trim().length > 0) {
        const parsed = parseRange(rangeHeader, stat.size);
        if (parsed === 'invalid') {
          res.writeHead(416, {
            ...baseHeaders,
            'Content-Range': `bytes */${stat.size}`,
          });
          res.end();
          return;
        }
        if (parsed) {
          res.writeHead(206, {
            ...baseHeaders,
            'Content-Range': `bytes ${parsed.start}-${parsed.end}/${stat.size}`,
            'Content-Length': parsed.end - parsed.start + 1,
          });
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          const rangeStream = fs.createReadStream(fullPath, {
            start: parsed.start,
            end: parsed.end,
          });
          rangeStream.on('error', () => {
            if (!res.headersSent) res.status(404).end();
            else res.destroy();
          });
          rangeStream.pipe(res);
          return;
        }
      }

      res.writeHead(200, {
        ...baseHeaders,
        'Content-Length': stat.size,
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(fullPath);
      stream.on('error', () => {
        if (!res.headersSent) res.status(404).end();
        else res.destroy();
      });
      stream.pipe(res);
    } catch (error) {
      next(error);
    }
  });

  // POST /internal/v1/jobs/:jobId/video-version (authenticated worker callback)
  router.post(
    '/internal/v1/jobs/:jobId/video-version',
    requireWorkerAuth,
    validateParams(generationJobIdParamsSchema),
    validateBody(registerVideoArtifactSchema),
    async (req, res, next) => {
      try {
        const { jobId } = req.params as { jobId: string };
        const body = req.body as RegisterVideoArtifactInput;
        if (!ObjectId.isValid(jobId)) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Generation job not found.'));
          return;
        }

        const db = getDb();
        const jobDoc = await db
          .collection<GenerationJobDocument>(GENERATION_JOBS_COLLECTION)
          .findOne({ _id: new ObjectId(jobId) });
        if (!jobDoc) {
          next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Generation job not found.'));
          return;
        }
        if (jobDoc.claimId !== body.claimId) {
          next(new AppError(409, 'CONFLICT', 'Stale or invalid worker claimId for this job.'));
          return;
        }
        if (
          jobDoc.cancelRequested === true ||
          jobDoc.status === 'CANCEL_REQUESTED' ||
          jobDoc.status === 'CANCELLED'
        ) {
          next(
            new AppError(
              409,
              'CONFLICT',
              'Generation job was cancelled; ignoring video artifact registration.',
            ),
          );
          return;
        }

        const ownerId = jobDoc.ownerId.toHexString();
        const projectId = jobDoc.projectId.toHexString();
        const videosRepo = getVideosRepo();
        const assetsRepo = getAssetsRepo();

        // Idempotent replay per generationJobId
        const existingVideo = await videosRepo.findByJobId({ ownerId, generationJobId: jobId });
        if (existingVideo) {
          sendData(res, 200, existingVideo);
          return;
        }

        const videoVersionId = new ObjectId().toHexString();
        const videoAsset = await assetsRepo.createAsset({
          ownerId,
          projectId,
          videoVersionId,
          type: AssetType.FINAL_VIDEO,
          storageProvider: body.storageProvider,
          objectKey: body.videoObjectKey,
          contentType: body.videoContentType,
          byteLength: body.videoByteLength,
          sha256Checksum: body.videoSha256,
        });

        let thumbnailAssetId: string | null = null;
        if (body.thumbnailObjectKey && body.thumbnailByteLength) {
          const thumbAsset = await assetsRepo.createAsset({
            ownerId,
            projectId,
            videoVersionId,
            type: AssetType.THUMBNAIL,
            storageProvider: body.storageProvider,
            objectKey: body.thumbnailObjectKey,
            contentType: 'image/png',
            byteLength: body.thumbnailByteLength,
            sha256Checksum: body.thumbnailSha256 ?? null,
          });
          thumbnailAssetId = thumbAsset.id;
        }

        if (body.narrationObjectKey && body.narrationByteLength) {
          await assetsRepo
            .createAsset({
              ownerId,
              projectId,
              videoVersionId,
              type: AssetType.NARRATION_AUDIO,
              storageProvider: body.storageProvider,
              objectKey: body.narrationObjectKey,
              contentType: 'audio/mpeg',
              byteLength: body.narrationByteLength,
            })
            .catch((err) => {
              logger.warn({ err, jobId }, 'Optional narration asset record skipped.');
            });
        }

        const created = await videosRepo.createVersion({
          id: videoVersionId,
          ownerId,
          projectId,
          storyboardVersionId: jobDoc.storyboardVersionId.toHexString(),
          storyboardVersion: jobDoc.storyboardVersion,
          generationJobId: jobId,
          title: body.title,
          language: jobDoc.language,
          voicePresetId: jobDoc.voicePresetId,
          durationSeconds: body.durationSeconds,
          width: body.width,
          height: body.height,
          fps: body.fps,
          videoCodec: body.videoCodec,
          audioCodec: body.audioCodec ?? null,
          byteLength: body.videoByteLength,
          captionCount: body.captionCount,
          outputValidated: body.outputValidated,
          sha256Checksum: body.videoSha256,
          videoAssetId: videoAsset.id,
          thumbnailAssetId,
        });

        // Never overwrite latestSuccessfulVideoVersionId if validation failed.
        const projectSet: Record<string, unknown> = {
          latestVideoVersionId: new ObjectId(created.id),
          updatedAt: new Date(),
        };
        if (created.outputValidated) {
          projectSet.latestSuccessfulVideoVersionId = new ObjectId(created.id);
        }
        await db
          .collection(PROJECTS_COLLECTION)
          .updateOne({ _id: jobDoc.projectId, ownerId: jobDoc.ownerId }, { $set: projectSet });

        await writeEvent({
          ownerId,
          projectId,
          entityType: 'videoVersion',
          entityId: created.id,
          eventType: 'VIDEO_VERSION_CREATED',
          actorType: 'SYSTEM',
          safeMetadata: {
            version: created.version,
            storageProvider: body.storageProvider,
            outputValidated: created.outputValidated,
          },
        });

        sendData(res, 201, created);
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}

export const videosRouter: ExpressRouter = createVideosRouter();
