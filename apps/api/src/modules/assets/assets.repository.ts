import { ObjectId, type Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import { AssetStatus, type AssetDto, type AssetType } from '@aivelo/shared';

export const ASSETS_COLLECTION = 'assets';

export interface AssetDocument {
  _id: ObjectId;
  ownerId: ObjectId;
  projectId: ObjectId;
  videoVersionId: ObjectId | null;
  type: AssetType;
  status: AssetStatus;
  storageProvider: 's3' | 'local_dev';
  objectKey: string;
  contentType: string;
  byteLength: number;
  sha256Checksum: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AssetsRepository {
  createAsset(params: {
    ownerId: string;
    projectId: string;
    videoVersionId: string | null;
    type: AssetType;
    storageProvider: 's3' | 'local_dev';
    objectKey: string;
    contentType: string;
    byteLength: number;
    sha256Checksum?: string | null;
  }): Promise<AssetDto>;
  findById(params: { ownerId: string; assetId: string }): Promise<AssetDto | null>;
  markStatus(params: {
    ownerId: string;
    assetId: string;
    status: AssetStatus;
  }): Promise<AssetDto | null>;
}

const ASSETS_JSON_SCHEMA = {
  bsonType: 'object',
  required: [
    'ownerId',
    'projectId',
    'type',
    'status',
    'storageProvider',
    'objectKey',
    'contentType',
    'byteLength',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    ownerId: { bsonType: 'objectId' },
    projectId: { bsonType: 'objectId' },
    videoVersionId: { bsonType: ['objectId', 'null'] },
    type: {
      enum: [
        'NARRATION_AUDIO',
        'STT_ALIGNMENT',
        'CAPTIONS',
        'TIMELINE',
        'PREVIEW_VIDEO',
        'FINAL_VIDEO',
        'THUMBNAIL',
        'VOICE_PREVIEW',
      ],
    },
    status: {
      enum: ['PENDING', 'AVAILABLE', 'MISSING', 'DELETE_PENDING', 'DELETED'],
    },
    storageProvider: { enum: ['s3', 'local_dev'] },
    objectKey: { bsonType: 'string', minLength: 1, maxLength: 500 },
    contentType: { bsonType: 'string', minLength: 1, maxLength: 100 },
    byteLength: { bsonType: ['int', 'long', 'double'], minimum: 0 },
    sha256Checksum: { bsonType: ['string', 'null'] },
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

function toDto(doc: AssetDocument): AssetDto {
  return {
    id: doc._id.toHexString(),
    projectId: doc.projectId.toHexString(),
    videoVersionId: doc.videoVersionId ? doc.videoVersionId.toHexString() : null,
    type: doc.type,
    status: doc.status,
    storageProvider: doc.storageProvider,
    objectKey: doc.objectKey,
    contentType: doc.contentType,
    byteLength: doc.byteLength,
    sha256Checksum: doc.sha256Checksum ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function ensureAssetsCollection(
  db: Db,
  logger: Logger = createLogger({ service: '@aivelo/api' }),
): Promise<void> {
  if (typeof db.listCollections === 'function') {
    const existing = await db.listCollections({ name: ASSETS_COLLECTION }).toArray();
    if (existing.length === 0) {
      await db.createCollection(ASSETS_COLLECTION, {
        validator: { $jsonSchema: ASSETS_JSON_SCHEMA },
        validationLevel: 'strict',
        validationAction: 'error',
      });
    } else {
      try {
        await db.command({
          collMod: ASSETS_COLLECTION,
          validator: { $jsonSchema: ASSETS_JSON_SCHEMA },
          validationLevel: 'strict',
          validationAction: 'error',
        });
      } catch (error) {
        if (!isPrivilegeError(error)) throw error;
        logger.warn({ collection: ASSETS_COLLECTION }, 'Skipping assets collMod due to privilege limits.');
      }
    }
  }

  const col = db.collection<AssetDocument>(ASSETS_COLLECTION);
  await col.createIndex(
    { storageProvider: 1, objectKey: 1 },
    { unique: true, name: 'uq_assets_provider_key' },
  );
  await col.createIndex(
    { ownerId: 1, projectId: 1, createdAt: -1 },
    { name: 'idx_assets_owner_project_created' },
  );
  await col.createIndex(
    { ownerId: 1, videoVersionId: 1, type: 1 },
    { name: 'idx_assets_owner_video_type' },
  );
  logger.info({ collection: ASSETS_COLLECTION }, 'Ensured assets indexes.');
}

export class MongoAssetsRepository implements AssetsRepository {
  constructor(private readonly db: Db) {}

  private col() {
    return this.db.collection<AssetDocument>(ASSETS_COLLECTION);
  }

  async createAsset(params: {
    ownerId: string;
    projectId: string;
    videoVersionId: string | null;
    type: AssetType;
    storageProvider: 's3' | 'local_dev';
    objectKey: string;
    contentType: string;
    byteLength: number;
    sha256Checksum?: string | null;
  }): Promise<AssetDto> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    const videoVersionObjectId = params.videoVersionId ? parseObjectId(params.videoVersionId) : null;
    if (!ownerObjectId || !projectObjectId) {
      throw new Error('Invalid owner or project ID for asset.');
    }

    const now = new Date();
    const doc: AssetDocument = {
      _id: new ObjectId(),
      ownerId: ownerObjectId,
      projectId: projectObjectId,
      videoVersionId: videoVersionObjectId,
      type: params.type,
      status: AssetStatus.AVAILABLE,
      storageProvider: params.storageProvider,
      objectKey: params.objectKey,
      contentType: params.contentType,
      byteLength: params.byteLength,
      sha256Checksum: params.sha256Checksum ?? null,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await this.col().insertOne(doc);
      return toDto(doc);
    } catch (error) {
      const code =
        error && typeof error === 'object' ? (error as { code?: number }).code : undefined;
      if (code === 11000) {
        const existing = await this.col().findOne({
          ownerId: ownerObjectId,
          storageProvider: params.storageProvider,
          objectKey: params.objectKey,
        });
        if (existing) {
          return toDto(existing);
        }
      }
      throw error;
    }
  }

  async findById(params: { ownerId: string; assetId: string }): Promise<AssetDto | null> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const assetObjectId = parseObjectId(params.assetId);
    if (!ownerObjectId || !assetObjectId) return null;
    const doc = await this.col().findOne({ _id: assetObjectId, ownerId: ownerObjectId });
    return doc ? toDto(doc) : null;
  }

  async markStatus(params: {
    ownerId: string;
    assetId: string;
    status: AssetStatus;
  }): Promise<AssetDto | null> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const assetObjectId = parseObjectId(params.assetId);
    if (!ownerObjectId || !assetObjectId) return null;
    const updated = await this.col().findOneAndUpdate(
      { _id: assetObjectId, ownerId: ownerObjectId },
      { $set: { status: params.status, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    return updated ? toDto(updated) : null;
  }
}
