import { ObjectId, type Db, type Document } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import {
  StoryboardStatus,
  type StoryboardSceneDto,
  type StoryboardVersionDto,
  type VoicePresetId,
} from '@aivelo/shared';

export const STORYBOARD_VERSIONS_COLLECTION = 'storyboardVersions';

export interface StoryboardVersionDocument {
  _id: ObjectId;
  ownerId: ObjectId;
  projectId: ObjectId;
  version: number;
  parentVersionId: ObjectId | null;
  status: StoryboardStatus;
  revision: number;
  title: string;
  audience: string;
  learningObjective: string;
  estimatedDurationSeconds: number;
  totalWords: number;
  voicePresetId: VoicePresetId;
  language: 'en' | 'hi' | 'te';
  scenes: StoryboardSceneDto[];
  changeSummary: string;
  model: string | null;
  approvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type UpdateStoryboardDraftResult =
  | { kind: 'updated'; version: StoryboardVersionDto }
  | { kind: 'not_found' }
  | { kind: 'immutable'; latest: StoryboardVersionDto }
  | { kind: 'conflict'; latest: StoryboardVersionDto };

export type ApproveStoryboardResult =
  | { kind: 'approved'; version: StoryboardVersionDto }
  | { kind: 'not_found' }
  | { kind: 'already_approved'; latest: StoryboardVersionDto }
  | { kind: 'conflict'; latest: StoryboardVersionDto };

export interface StoryboardsRepository {
  createVersion(params: {
    ownerId: string;
    projectId: string;
    parentVersionId?: string | null;
    title: string;
    audience: string;
    learningObjective: string;
    voicePresetId: VoicePresetId;
    language: 'en' | 'hi' | 'te';
    scenes: StoryboardSceneDto[];
    changeSummary: string;
    model: string | null;
  }): Promise<StoryboardVersionDto>;
  listByProject(params: { ownerId: string; projectId: string }): Promise<StoryboardVersionDto[]>;
  findById(params: {
    ownerId: string;
    projectId: string;
    versionId: string;
  }): Promise<StoryboardVersionDto | null>;
  updateDraft(params: {
    ownerId: string;
    projectId: string;
    versionId: string;
    expectedRevision: number;
    title?: string;
    learningObjective?: string;
    scenes?: StoryboardSceneDto[];
  }): Promise<UpdateStoryboardDraftResult>;
  approveVersion(params: {
    ownerId: string;
    projectId: string;
    versionId: string;
    expectedRevision?: number;
  }): Promise<ApproveStoryboardResult>;
}

function parseObjectId(raw: string): ObjectId | null {
  if (!ObjectId.isValid(raw)) {
    return null;
  }
  const parsed = new ObjectId(raw);
  return parsed.toHexString() === raw.toLowerCase() ? parsed : null;
}

export function computeStoryboardMetrics(scenes: StoryboardSceneDto[]): {
  estimatedDurationSeconds: number;
  totalWords: number;
} {
  const estimatedDurationSeconds = scenes.reduce(
    (sum, s) => sum + s.estimatedDurationSeconds,
    0,
  );
  const totalWords = scenes.reduce((sum, s) => {
    const words = s.narration.trim().split(/\s+/).filter(Boolean).length;
    return sum + words;
  }, 0);
  return { estimatedDurationSeconds, totalWords };
}

function toDto(doc: StoryboardVersionDocument): StoryboardVersionDto {
  return {
    id: doc._id.toHexString(),
    projectId: doc.projectId.toHexString(),
    version: doc.version,
    parentVersionId: doc.parentVersionId ? doc.parentVersionId.toHexString() : null,
    status: doc.status,
    revision: doc.revision,
    title: doc.title,
    audience: doc.audience,
    learningObjective: doc.learningObjective,
    estimatedDurationSeconds: doc.estimatedDurationSeconds,
    totalWords: doc.totalWords,
    voicePresetId: doc.voicePresetId,
    language: doc.language,
    scenes: doc.scenes,
    changeSummary: doc.changeSummary,
    model: doc.model ?? null,
    approvedAt: doc.approvedAt ? doc.approvedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

const STORYBOARD_VERSIONS_JSON_SCHEMA = {
  bsonType: 'object',
  required: [
    'ownerId',
    'projectId',
    'version',
    'status',
    'revision',
    'title',
    'audience',
    'learningObjective',
    'estimatedDurationSeconds',
    'totalWords',
    'voicePresetId',
    'language',
    'scenes',
    'changeSummary',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    ownerId: { bsonType: 'objectId' },
    projectId: { bsonType: 'objectId' },
    version: { bsonType: 'int', minimum: 1 },
    parentVersionId: { bsonType: ['objectId', 'null'] },
    status: { enum: ['DRAFT', 'APPROVED', 'ARCHIVED'] },
    revision: { bsonType: 'int', minimum: 1 },
    title: { bsonType: 'string', minLength: 1, maxLength: 120 },
    audience: { bsonType: 'string', maxLength: 2000 },
    learningObjective: { bsonType: 'string', minLength: 1, maxLength: 400 },
    estimatedDurationSeconds: { bsonType: ['int', 'double'], minimum: 0 },
    totalWords: { bsonType: ['int', 'double'], minimum: 0 },
    voicePresetId: { bsonType: 'string', minLength: 1 },
    language: { enum: ['en', 'hi', 'te'] },
    scenes: { bsonType: 'array', minItems: 1 },
    changeSummary: { bsonType: 'string', maxLength: 300 },
    model: { bsonType: ['string', 'null'] },
    approvedAt: { bsonType: ['date', 'null'] },
    createdAt: { bsonType: 'date' },
    updatedAt: { bsonType: 'date' },
  },
};

function isPrivilegeError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as { code?: unknown; codeName?: unknown; message?: unknown };
  if (err.code === 13 || err.code === 8000 || err.codeName === 'Unauthorized') {
    return true;
  }
  return typeof err.message === 'string' && /not allowed to do action \[collMod\]/i.test(err.message);
}

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as { code?: unknown; writeErrors?: Array<{ code?: unknown }> };
  if (err.code === 11000) {
    return true;
  }
  return Array.isArray(err.writeErrors) && err.writeErrors.some((e) => e.code === 11000);
}

const MAX_VERSION_INSERT_RETRIES = 5;

export async function ensureStoryboardsIndexes(
  db: Db,
  logger: Logger = createLogger({ service: '@aivelo/api' }),
): Promise<void> {
  if (typeof db.listCollections === 'function') {
    const existing = await db.listCollections({ name: STORYBOARD_VERSIONS_COLLECTION }).toArray();
    if (existing.length === 0) {
      await db.createCollection(STORYBOARD_VERSIONS_COLLECTION, {
        validator: { $jsonSchema: STORYBOARD_VERSIONS_JSON_SCHEMA },
        validationLevel: 'strict',
        validationAction: 'error',
      });
      logger.info(
        { collection: STORYBOARD_VERSIONS_COLLECTION },
        'Created storyboardVersions collection with validator.',
      );
    } else {
      try {
        await db.command({
          collMod: STORYBOARD_VERSIONS_COLLECTION,
          validator: { $jsonSchema: STORYBOARD_VERSIONS_JSON_SCHEMA },
          validationLevel: 'strict',
          validationAction: 'error',
        });
        logger.info(
          { collection: STORYBOARD_VERSIONS_COLLECTION },
          'Updated storyboardVersions collection validator via collMod.',
        );
      } catch (error) {
        if (!isPrivilegeError(error)) {
          throw error;
        }
        logger.warn(
          { collection: STORYBOARD_VERSIONS_COLLECTION },
          'Skipping collMod validator update because the database user lacks collMod privilege.',
        );
      }
    }
  }

  const col = db.collection<StoryboardVersionDocument>(STORYBOARD_VERSIONS_COLLECTION);
  await col.createIndex(
    { projectId: 1, version: 1 },
    { unique: true, name: 'uq_storyboard_project_version' },
  );
  await col.createIndex(
    { ownerId: 1, projectId: 1, version: -1 },
    { name: 'idx_storyboards_owner_project_version' },
  );
  logger.info({ collection: STORYBOARD_VERSIONS_COLLECTION }, 'Ensured storyboardVersions indexes.');
}

export class MongoStoryboardsRepository implements StoryboardsRepository {
  constructor(private readonly db: Db) {}

  private col() {
    return this.db.collection<StoryboardVersionDocument>(STORYBOARD_VERSIONS_COLLECTION);
  }

  async createVersion(params: {
    ownerId: string;
    projectId: string;
    parentVersionId?: string | null;
    title: string;
    audience: string;
    learningObjective: string;
    voicePresetId: VoicePresetId;
    language: 'en' | 'hi' | 'te';
    scenes: StoryboardSceneDto[];
    changeSummary: string;
    model: string | null;
  }): Promise<StoryboardVersionDto> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    if (!ownerObjectId || !projectObjectId) {
      throw new Error('Invalid owner or project identifier.');
    }

    const normalizedScenes = params.scenes.map((scene, idx) => ({
      ...scene,
      order: idx + 1,
    }));
    const { estimatedDurationSeconds, totalWords } = computeStoryboardMetrics(normalizedScenes);
    const parentVersionObjectId = params.parentVersionId ? parseObjectId(params.parentVersionId) : null;

    for (let attempt = 1; attempt <= MAX_VERSION_INSERT_RETRIES; attempt += 1) {
      const latest = await this.col().findOne(
        { ownerId: ownerObjectId, projectId: projectObjectId },
        { sort: { version: -1 } },
      );
      const nextVersion = latest ? latest.version + 1 : 1;
      const now = new Date();
      const doc: StoryboardVersionDocument = {
        _id: new ObjectId(),
        ownerId: ownerObjectId,
        projectId: projectObjectId,
        version: nextVersion,
        parentVersionId: parentVersionObjectId,
        status: StoryboardStatus.DRAFT,
        revision: 1,
        title: params.title,
        audience: params.audience,
        learningObjective: params.learningObjective,
        estimatedDurationSeconds,
        totalWords,
        voicePresetId: params.voicePresetId,
        language: params.language,
        scenes: normalizedScenes,
        changeSummary: params.changeSummary,
        model: params.model,
        approvedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      try {
        await this.col().insertOne(doc);
        return toDto(doc);
      } catch (error) {
        if (isDuplicateKeyError(error) && attempt < MAX_VERSION_INSERT_RETRIES) {
          continue;
        }
        throw error;
      }
    }

    throw new Error('Could not allocate a unique storyboard version number after retries.');
  }

  async listByProject(params: {
    ownerId: string;
    projectId: string;
  }): Promise<StoryboardVersionDto[]> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    if (!ownerObjectId || !projectObjectId) {
      return [];
    }

    const docs = await this.col()
      .find({ ownerId: ownerObjectId, projectId: projectObjectId })
      .sort({ version: -1 })
      .toArray();

    return docs.map(toDto);
  }

  async findById(params: {
    ownerId: string;
    projectId: string;
    versionId: string;
  }): Promise<StoryboardVersionDto | null> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    const versionObjectId = parseObjectId(params.versionId);
    if (!ownerObjectId || !projectObjectId || !versionObjectId) {
      return null;
    }

    const doc = await this.col().findOne({
      _id: versionObjectId,
      ownerId: ownerObjectId,
      projectId: projectObjectId,
    });
    return doc ? toDto(doc) : null;
  }

  async updateDraft(params: {
    ownerId: string;
    projectId: string;
    versionId: string;
    expectedRevision: number;
    title?: string;
    learningObjective?: string;
    scenes?: StoryboardSceneDto[];
  }): Promise<UpdateStoryboardDraftResult> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    const versionObjectId = parseObjectId(params.versionId);
    if (!ownerObjectId || !projectObjectId || !versionObjectId) {
      return { kind: 'not_found' };
    }

    const existing = await this.col().findOne({
      _id: versionObjectId,
      ownerId: ownerObjectId,
      projectId: projectObjectId,
    });
    if (!existing) {
      return { kind: 'not_found' };
    }
    if (existing.status !== StoryboardStatus.DRAFT) {
      return { kind: 'immutable', latest: toDto(existing) };
    }

    const $set: Document = {
      revision: params.expectedRevision + 1,
      updatedAt: new Date(),
    };
    if (params.title !== undefined) {
      $set.title = params.title;
    }
    if (params.learningObjective !== undefined) {
      $set.learningObjective = params.learningObjective;
    }
    if (params.scenes !== undefined) {
      const normalizedScenes = params.scenes.map((scene, idx) => ({
        ...scene,
        order: idx + 1,
      }));
      const metrics = computeStoryboardMetrics(normalizedScenes);
      $set.scenes = normalizedScenes;
      $set.estimatedDurationSeconds = metrics.estimatedDurationSeconds;
      $set.totalWords = metrics.totalWords;
    }

    const updated = await this.col().findOneAndUpdate(
      {
        _id: versionObjectId,
        ownerId: ownerObjectId,
        projectId: projectObjectId,
        status: StoryboardStatus.DRAFT,
        revision: params.expectedRevision,
      },
      { $set },
      { returnDocument: 'after' },
    );

    if (updated) {
      return { kind: 'updated', version: toDto(updated) };
    }

    const latest = await this.col().findOne({
      _id: versionObjectId,
      ownerId: ownerObjectId,
      projectId: projectObjectId,
    });
    if (!latest) {
      return { kind: 'not_found' };
    }
    if (latest.status !== StoryboardStatus.DRAFT) {
      return { kind: 'immutable', latest: toDto(latest) };
    }
    return { kind: 'conflict', latest: toDto(latest) };
  }

  async approveVersion(params: {
    ownerId: string;
    projectId: string;
    versionId: string;
    expectedRevision?: number;
  }): Promise<ApproveStoryboardResult> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    const versionObjectId = parseObjectId(params.versionId);
    if (!ownerObjectId || !projectObjectId || !versionObjectId) {
      return { kind: 'not_found' };
    }

    const existing = await this.col().findOne({
      _id: versionObjectId,
      ownerId: ownerObjectId,
      projectId: projectObjectId,
    });
    if (!existing) {
      return { kind: 'not_found' };
    }
    if (existing.status === StoryboardStatus.APPROVED) {
      return { kind: 'already_approved', latest: toDto(existing) };
    }
    if (existing.status !== StoryboardStatus.DRAFT) {
      return { kind: 'conflict', latest: toDto(existing) };
    }

    const filter: Document = {
      _id: versionObjectId,
      ownerId: ownerObjectId,
      projectId: projectObjectId,
      status: StoryboardStatus.DRAFT,
    };
    if (params.expectedRevision !== undefined) {
      filter.revision = params.expectedRevision;
    }

    const now = new Date();
    const approved = await this.col().findOneAndUpdate(
      filter,
      {
        $set: {
          status: StoryboardStatus.APPROVED,
          approvedAt: now,
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    );

    if (approved) {
      return { kind: 'approved', version: toDto(approved) };
    }

    const latest = await this.col().findOne({
      _id: versionObjectId,
      ownerId: ownerObjectId,
      projectId: projectObjectId,
    });
    if (!latest) {
      return { kind: 'not_found' };
    }
    if (latest.status === StoryboardStatus.APPROVED) {
      return { kind: 'already_approved', latest: toDto(latest) };
    }
    return { kind: 'conflict', latest: toDto(latest) };
  }
}
