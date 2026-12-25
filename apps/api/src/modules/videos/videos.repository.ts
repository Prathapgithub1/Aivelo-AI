import { ObjectId, type Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import { VideoStatus, type VideoVersionDto, type VoicePresetId } from '@aivelo/shared';

export const VIDEO_VERSIONS_COLLECTION = 'videoVersions';
const MAX_VERSION_RETRIES = 5;

export interface VideoVersionDocument {
  _id: ObjectId;
  ownerId: ObjectId;
  projectId: ObjectId;
  version: number;
  storyboardVersionId: ObjectId;
  storyboardVersion: number;
  generationJobId: ObjectId;
  status: VideoStatus;
  title: string;
  language: 'en' | 'hi' | 'te';
  voicePresetId: VoicePresetId;
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
  byteLength: number;
  captionCount: number;
  outputValidated: boolean;
  sha256Checksum: string;
  videoAssetId: ObjectId;
  thumbnailAssetId: ObjectId | null;
  approvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ApproveVideoResult =
  | { kind: 'approved'; video: VideoVersionDto }
  | { kind: 'already_approved'; video: VideoVersionDto }
  | { kind: 'not_found' }
  | { kind: 'not_validated'; message: string };

export interface VideosRepository {
  createVersion(params: {
    id?: string;
    ownerId: string;
    projectId: string;
    storyboardVersionId: string;
    storyboardVersion: number;
    generationJobId: string;
    title: string;
    language: 'en' | 'hi' | 'te';
    voicePresetId: VoicePresetId;
    durationSeconds: number;
    width: number;
    height: number;
    fps: number;
    videoCodec: string;
    audioCodec: string | null;
    byteLength: number;
    captionCount: number;
    outputValidated: boolean;
    sha256Checksum: string;
    videoAssetId: string;
    thumbnailAssetId: string | null;
  }): Promise<VideoVersionDto>;
  findByJobId(params: { ownerId: string; generationJobId: string }): Promise<VideoVersionDto | null>;
  findById(params: {
    ownerId: string;
    projectId: string;
    videoVersionId: string;
  }): Promise<VideoVersionDto | null>;
  listByProject(params: { ownerId: string; projectId: string }): Promise<VideoVersionDto[]>;
  approveVersion(params: {
    ownerId: string;
    projectId: string;
    videoVersionId: string;
  }): Promise<ApproveVideoResult>;
}

const VIDEO_VERSIONS_JSON_SCHEMA = {
  bsonType: 'object',
  required: [
    'ownerId',
    'projectId',
    'version',
    'storyboardVersionId',
    'storyboardVersion',
    'generationJobId',
    'status',
    'title',
    'language',
    'voicePresetId',
    'durationSeconds',
    'width',
    'height',
    'fps',
    'videoCodec',
    'byteLength',
    'captionCount',
    'outputValidated',
    'sha256Checksum',
    'videoAssetId',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    ownerId: { bsonType: 'objectId' },
    projectId: { bsonType: 'objectId' },
    version: { bsonType: 'int', minimum: 1 },
    storyboardVersionId: { bsonType: 'objectId' },
    storyboardVersion: { bsonType: 'int', minimum: 1 },
    generationJobId: { bsonType: 'objectId' },
    status: {
      enum: ['BUILDING', 'VALIDATING', 'READY_FOR_REVIEW', 'APPROVED', 'FAILED'],
    },
    title: { bsonType: 'string', minLength: 1, maxLength: 120 },
    language: { enum: ['en', 'hi', 'te'] },
    voicePresetId: { bsonType: 'string', minLength: 1 },
    durationSeconds: { bsonType: ['int', 'double'], minimum: 0 },
    width: { bsonType: 'int', minimum: 1 },
    height: { bsonType: 'int', minimum: 1 },
    fps: { bsonType: ['int', 'double'], minimum: 1 },
    videoCodec: { bsonType: 'string', minLength: 1 },
    audioCodec: { bsonType: ['string', 'null'] },
    byteLength: { bsonType: ['int', 'long', 'double'], minimum: 0 },
    captionCount: { bsonType: 'int', minimum: 0 },
    outputValidated: { bsonType: 'bool' },
    sha256Checksum: { bsonType: 'string', minLength: 64, maxLength: 64 },
    videoAssetId: { bsonType: 'objectId' },
    thumbnailAssetId: { bsonType: ['objectId', 'null'] },
    approvedAt: { bsonType: ['date', 'null'] },
    createdAt: { bsonType: 'date' },
    updatedAt: { bsonType: 'date' },
  },
};

function parseObjectId(raw: string): ObjectId | null {
  if (!ObjectId.isValid(raw)) return null;
  const parsed = new ObjectId(raw);
  return parsed.toHexString() === raw.toLowerCase() ? parsed : null;
}

function isPrivilegeError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: unknown; codeName?: unknown; message?: unknown };
  if (err.code === 13 || err.code === 8000 || err.codeName === 'Unauthorized') return true;
  return typeof err.message === 'string' && /not allowed to do action \[collMod\]/i.test(err.message);
}

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: unknown; writeErrors?: Array<{ code?: unknown }> };
  if (err.code === 11000) return true;
  return Array.isArray(err.writeErrors) && err.writeErrors.some((e) => e.code === 11000);
}

function toDto(doc: VideoVersionDocument): VideoVersionDto {
  return {
    id: doc._id.toHexString(),
    projectId: doc.projectId.toHexString(),
    version: doc.version,
    storyboardVersionId: doc.storyboardVersionId.toHexString(),
    storyboardVersion: doc.storyboardVersion,
    generationJobId: doc.generationJobId.toHexString(),
    status: doc.status,
    title: doc.title,
    language: doc.language,
    voicePresetId: doc.voicePresetId,
    durationSeconds: doc.durationSeconds,
    width: doc.width,
    height: doc.height,
    fps: doc.fps,
    videoCodec: doc.videoCodec,
    audioCodec: doc.audioCodec ?? null,
    byteLength: doc.byteLength,
    captionCount: doc.captionCount,
    outputValidated: doc.outputValidated,
    sha256Checksum: doc.sha256Checksum,
    videoAssetId: doc.videoAssetId.toHexString(),
    thumbnailAssetId: doc.thumbnailAssetId ? doc.thumbnailAssetId.toHexString() : null,
    approvedAt: doc.approvedAt ? doc.approvedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function ensureVideoVersionsCollection(
  db: Db,
  logger: Logger = createLogger({ service: '@aivelo/api' }),
): Promise<void> {
  if (typeof db.listCollections === 'function') {
    const existing = await db.listCollections({ name: VIDEO_VERSIONS_COLLECTION }).toArray();
    if (existing.length === 0) {
      await db.createCollection(VIDEO_VERSIONS_COLLECTION, {
        validator: { $jsonSchema: VIDEO_VERSIONS_JSON_SCHEMA },
        validationLevel: 'strict',
        validationAction: 'error',
      });
    } else {
      try {
        await db.command({
          collMod: VIDEO_VERSIONS_COLLECTION,
          validator: { $jsonSchema: VIDEO_VERSIONS_JSON_SCHEMA },
          validationLevel: 'strict',
          validationAction: 'error',
        });
      } catch (error) {
        if (!isPrivilegeError(error)) throw error;
        logger.warn(
          { collection: VIDEO_VERSIONS_COLLECTION },
          'Skipping videoVersions collMod due to privilege limits.',
        );
      }
    }
  }

  const col = db.collection<VideoVersionDocument>(VIDEO_VERSIONS_COLLECTION);
  await col.createIndex(
    { projectId: 1, version: 1 },
    { unique: true, name: 'uq_video_project_version' },
  );
  await col.createIndex(
    { generationJobId: 1 },
    { unique: true, name: 'uq_video_generation_job' },
  );
  await col.createIndex(
    { ownerId: 1, projectId: 1, version: -1 },
    { name: 'idx_videos_owner_project_version' },
  );
  logger.info({ collection: VIDEO_VERSIONS_COLLECTION }, 'Ensured videoVersions indexes.');
}

export class MongoVideosRepository implements VideosRepository {
  constructor(private readonly db: Db) {}

  private col() {
    return this.db.collection<VideoVersionDocument>(VIDEO_VERSIONS_COLLECTION);
  }

  async createVersion(params: Parameters<VideosRepository['createVersion']>[0]): Promise<VideoVersionDto> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    const storyboardObjectId = parseObjectId(params.storyboardVersionId);
    const jobObjectId = parseObjectId(params.generationJobId);
    const videoAssetObjectId = parseObjectId(params.videoAssetId);
    const thumbnailAssetObjectId = params.thumbnailAssetId
      ? parseObjectId(params.thumbnailAssetId)
      : null;

    if (!ownerObjectId || !projectObjectId || !storyboardObjectId || !jobObjectId || !videoAssetObjectId) {
      throw new Error('Invalid identifier while creating videoVersion.');
    }

    const _id = params.id ? (parseObjectId(params.id) ?? new ObjectId()) : new ObjectId();

    for (let attempt = 1; attempt <= MAX_VERSION_RETRIES; attempt += 1) {
      const latest = await this.col().findOne(
        { ownerId: ownerObjectId, projectId: projectObjectId },
        { sort: { version: -1 } },
      );
      const nextVersion = latest ? latest.version + 1 : 1;
      const now = new Date();
      const doc: VideoVersionDocument = {
        _id,
        ownerId: ownerObjectId,
        projectId: projectObjectId,
        version: nextVersion,
        storyboardVersionId: storyboardObjectId,
        storyboardVersion: params.storyboardVersion,
        generationJobId: jobObjectId,
        status: params.outputValidated ? VideoStatus.READY_FOR_REVIEW : VideoStatus.FAILED,
        title: params.title,
        language: params.language,
        voicePresetId: params.voicePresetId,
        durationSeconds: params.durationSeconds,
        width: params.width,
        height: params.height,
        fps: params.fps,
        videoCodec: params.videoCodec,
        audioCodec: params.audioCodec,
        byteLength: params.byteLength,
        captionCount: params.captionCount,
        outputValidated: params.outputValidated,
        sha256Checksum: params.sha256Checksum.toLowerCase(),
        videoAssetId: videoAssetObjectId,
        thumbnailAssetId: thumbnailAssetObjectId,
        approvedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      try {
        await this.col().insertOne(doc);
        return toDto(doc);
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          const existingForJob = await this.col().findOne({
            ownerId: ownerObjectId,
            generationJobId: jobObjectId,
          });
          if (existingForJob) return toDto(existingForJob);
          if (attempt < MAX_VERSION_RETRIES) continue;
        }
        throw error;
      }
    }

    throw new Error('Could not allocate unique video version number after retries.');
  }

  async findByJobId(params: { ownerId: string; generationJobId: string }): Promise<VideoVersionDto | null> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const jobObjectId = parseObjectId(params.generationJobId);
    if (!ownerObjectId || !jobObjectId) return null;
    const doc = await this.col().findOne({
      ownerId: ownerObjectId,
      generationJobId: jobObjectId,
    });
    return doc ? toDto(doc) : null;
  }

  async findById(params: {
    ownerId: string;
    projectId: string;
    videoVersionId: string;
  }): Promise<VideoVersionDto | null> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    const videoObjectId = parseObjectId(params.videoVersionId);
    if (!ownerObjectId || !projectObjectId || !videoObjectId) return null;
    const doc = await this.col().findOne({
      _id: videoObjectId,
      ownerId: ownerObjectId,
      projectId: projectObjectId,
    });
    return doc ? toDto(doc) : null;
  }

  async listByProject(params: { ownerId: string; projectId: string }): Promise<VideoVersionDto[]> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    if (!ownerObjectId || !projectObjectId) return [];
    const docs = await this.col()
      .find({ ownerId: ownerObjectId, projectId: projectObjectId })
      .sort({ version: -1 })
      .toArray();
    return docs.map(toDto);
  }

  async approveVersion(params: {
    ownerId: string;
    projectId: string;
    videoVersionId: string;
  }): Promise<ApproveVideoResult> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    const videoObjectId = parseObjectId(params.videoVersionId);
    if (!ownerObjectId || !projectObjectId || !videoObjectId) {
      return { kind: 'not_found' };
    }

    const existing = await this.col().findOne({
      _id: videoObjectId,
      ownerId: ownerObjectId,
      projectId: projectObjectId,
    });
    if (!existing) {
      return { kind: 'not_found' };
    }
    if (existing.status === VideoStatus.APPROVED) {
      return { kind: 'already_approved', video: toDto(existing) };
    }
    if (!existing.outputValidated || existing.status !== VideoStatus.READY_FOR_REVIEW) {
      return {
        kind: 'not_validated',
        message: 'Only validated videos ready for review can be approved.',
      };
    }

    const now = new Date();
    const updated = await this.col().findOneAndUpdate(
      {
        _id: videoObjectId,
        ownerId: ownerObjectId,
        projectId: projectObjectId,
        status: VideoStatus.READY_FOR_REVIEW,
        outputValidated: true,
      },
      {
        $set: {
          status: VideoStatus.APPROVED,
          approvedAt: now,
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    );

    if (updated) {
      return { kind: 'approved', video: toDto(updated) };
    }

    const latest = await this.col().findOne({
      _id: videoObjectId,
      ownerId: ownerObjectId,
      projectId: projectObjectId,
    });
    if (latest?.status === VideoStatus.APPROVED) {
      return { kind: 'already_approved', video: toDto(latest) };
    }
    return {
      kind: 'not_validated',
      message: 'Video status changed before approval. Please reload and review.',
    };
  }
}
