import { ObjectId, type Collection, type Db, type Document } from 'mongodb';
import type { ProjectDashboardStatus, ProjectDto } from '@aivelo/shared';
import { AppError } from '../../middleware/error-handler.js';
import { PROJECTS_COLLECTION } from './projects.indexes.js';

export interface ProjectDocument {
  _id: ObjectId;
  ownerId: ObjectId;
  title: string;
  status: ProjectDashboardStatus;
  activeConversationId: ObjectId | null;
  currentStoryboardVersionId: ObjectId | null;
  approvedStoryboardVersionId: ObjectId | null;
  latestVideoVersionId: ObjectId | null;
  latestSuccessfulVideoVersionId: ObjectId | null;
  activeGenerationJobId: ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  schemaVersion: number;
}

export interface ListProjectsParams {
  ownerId: string;
  limit: number;
  cursor?: string;
  status?: ProjectDashboardStatus;
}

export interface ListProjectsResult {
  items: ProjectDto[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface ProjectsRepository {
  create(params: { ownerId: string; title: string }): Promise<ProjectDto>;
  list(params: ListProjectsParams): Promise<ListProjectsResult>;
  findById(params: { ownerId: string; projectId: string }): Promise<ProjectDto | null>;
  updateTitle(params: {
    ownerId: string;
    projectId: string;
    title: string;
  }): Promise<ProjectDto | null>;
  softDelete(params: {
    ownerId: string;
    projectId: string;
  }): Promise<{ id: string; deletedAt: string } | null>;
}

interface DecodedCursor {
  updatedAt: Date;
  id: ObjectId;
}

function parseObjectId(raw: string): ObjectId | null {
  if (!ObjectId.isValid(raw)) {
    return null;
  }
  const parsed = new ObjectId(raw);
  return parsed.toHexString() === raw.toLowerCase() ? parsed : null;
}

function encodeCursor(doc: ProjectDocument): string {
  const payload = JSON.stringify({
    updatedAt: doc.updatedAt.toISOString(),
    id: doc._id.toHexString(),
  });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

function decodeCursor(raw: string): DecodedCursor {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      updatedAt?: unknown;
      id?: unknown;
    };
    if (typeof parsed.updatedAt !== 'string' || typeof parsed.id !== 'string') {
      throw new Error('Malformed cursor payload.');
    }
    const updatedAt = new Date(parsed.updatedAt);
    const id = parseObjectId(parsed.id);
    if (Number.isNaN(updatedAt.getTime()) || !id) {
      throw new Error('Invalid cursor values.');
    }
    return { updatedAt, id };
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid pagination cursor.');
  }
}

function toProjectDto(doc: ProjectDocument): ProjectDto {
  return {
    id: doc._id.toHexString(),
    title: doc.title,
    status: doc.status,
    activeConversationId: doc.activeConversationId?.toHexString() ?? null,
    currentStoryboardVersionId: doc.currentStoryboardVersionId?.toHexString() ?? null,
    approvedStoryboardVersionId: doc.approvedStoryboardVersionId?.toHexString() ?? null,
    latestVideoVersionId: doc.latestVideoVersionId?.toHexString() ?? null,
    latestSuccessfulVideoVersionId: doc.latestSuccessfulVideoVersionId?.toHexString() ?? null,
    activeGenerationJobId: doc.activeGenerationJobId?.toHexString() ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export class MongoProjectsRepository implements ProjectsRepository {
  private readonly collection: Collection<ProjectDocument>;

  constructor(db: Db) {
    this.collection = db.collection<ProjectDocument>(PROJECTS_COLLECTION);
  }

  private parseOwnerId(ownerId: string): ObjectId {
    const oid = parseObjectId(ownerId);
    if (!oid) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Invalid authenticated user identifier.');
    }
    return oid;
  }

  async create(params: { ownerId: string; title: string }): Promise<ProjectDto> {
    const ownerObjectId = this.parseOwnerId(params.ownerId);
    const now = new Date();
    const doc: ProjectDocument = {
      _id: new ObjectId(),
      ownerId: ownerObjectId,
      title: params.title,
      status: 'DRAFT',
      activeConversationId: null,
      currentStoryboardVersionId: null,
      approvedStoryboardVersionId: null,
      latestVideoVersionId: null,
      latestSuccessfulVideoVersionId: null,
      activeGenerationJobId: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      schemaVersion: 1,
    };

    await this.collection.insertOne(doc);
    return toProjectDto(doc);
  }

  async list(params: ListProjectsParams): Promise<ListProjectsResult> {
    const ownerObjectId = this.parseOwnerId(params.ownerId);
    const filter: Document = {
      ownerId: ownerObjectId,
      deletedAt: null,
    };

    if (params.status) {
      filter.status = params.status;
    }

    if (params.cursor) {
      const cursor = decodeCursor(params.cursor);
      filter.$or = [
        { updatedAt: { $lt: cursor.updatedAt } },
        { updatedAt: cursor.updatedAt, _id: { $lt: cursor.id } },
      ];
    }

    const docs = await this.collection
      .find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .limit(params.limit + 1)
      .toArray();

    const hasMore = docs.length > params.limit;
    const pageDocs = hasMore ? docs.slice(0, params.limit) : docs;
    const lastDoc = pageDocs.at(-1);

    return {
      items: pageDocs.map(toProjectDto),
      nextCursor: hasMore && lastDoc ? encodeCursor(lastDoc) : null,
      hasMore,
    };
  }

  async findById(params: { ownerId: string; projectId: string }): Promise<ProjectDto | null> {
    const ownerObjectId = this.parseOwnerId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    if (!projectObjectId) {
      return null;
    }

    const doc = await this.collection.findOne({
      _id: projectObjectId,
      ownerId: ownerObjectId,
      deletedAt: null,
    });

    return doc ? toProjectDto(doc) : null;
  }

  async updateTitle(params: {
    ownerId: string;
    projectId: string;
    title: string;
  }): Promise<ProjectDto | null> {
    const ownerObjectId = this.parseOwnerId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    if (!projectObjectId) {
      return null;
    }

    const updated = await this.collection.findOneAndUpdate(
      {
        _id: projectObjectId,
        ownerId: ownerObjectId,
        deletedAt: null,
      },
      {
        $set: {
          title: params.title,
          updatedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    );

    return updated ? toProjectDto(updated) : null;
  }

  async softDelete(params: {
    ownerId: string;
    projectId: string;
  }): Promise<{ id: string; deletedAt: string } | null> {
    const ownerObjectId = this.parseOwnerId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    if (!projectObjectId) {
      return null;
    }

    const now = new Date();
    const deleted = await this.collection.findOneAndUpdate(
      {
        _id: projectObjectId,
        ownerId: ownerObjectId,
        deletedAt: null,
      },
      {
        $set: {
          deletedAt: now,
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    );

    if (!deleted) {
      return null;
    }

    return {
      id: deleted._id.toHexString(),
      deletedAt: now.toISOString(),
    };
  }
}
