import { ObjectId, type Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import type {
  OperationDto,
  OperationErrorDto,
  OperationStatus,
  OperationType,
} from '@aivelo/shared';

export const OPERATIONS_COLLECTION = 'operations';

export interface OperationDocument<TResult = unknown> {
  _id: ObjectId;
  ownerId: ObjectId;
  projectId: ObjectId;
  type: OperationType;
  status: OperationStatus;
  result: TResult | null;
  error: OperationErrorDto | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}

export interface OperationsRepository {
  create<TResult = unknown>(params: {
    ownerId: string;
    projectId: string;
    type: OperationType;
  }): Promise<OperationDto<TResult>>;
  findById<TResult = unknown>(params: {
    ownerId: string;
    operationId: string;
  }): Promise<OperationDto<TResult> | null>;
  markRunning(params: { ownerId: string; operationId: string }): Promise<void>;
  markSucceeded<TResult>(params: {
    ownerId: string;
    operationId: string;
    result: TResult;
  }): Promise<void>;
  markFailed(params: {
    ownerId: string;
    operationId: string;
    error: OperationErrorDto;
  }): Promise<void>;
}

function parseObjectId(raw: string): ObjectId | null {
  if (!ObjectId.isValid(raw)) {
    return null;
  }
  const parsed = new ObjectId(raw);
  return parsed.toHexString() === raw.toLowerCase() ? parsed : null;
}

function toOperationDto<TResult>(doc: OperationDocument<TResult>): OperationDto<TResult> {
  return {
    id: doc._id.toHexString(),
    projectId: doc.projectId.toHexString(),
    type: doc.type,
    status: doc.status,
    result: doc.result ?? null,
    error: doc.error ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    completedAt: doc.completedAt ? doc.completedAt.toISOString() : null,
  };
}

export async function ensureOperationsIndexes(
  db: Db,
  logger: Logger = createLogger({ service: '@aivelo/api' }),
): Promise<void> {
  await db
    .collection<OperationDocument>(OPERATIONS_COLLECTION)
    .createIndex(
      { ownerId: 1, projectId: 1, createdAt: -1 },
      { name: 'idx_operations_owner_project_created' },
    );

  logger.info({ collection: OPERATIONS_COLLECTION }, 'Ensured operations indexes.');
}

export class MongoOperationsRepository implements OperationsRepository {
  constructor(private readonly db: Db) {}

  async create<TResult = unknown>(params: {
    ownerId: string;
    projectId: string;
    type: OperationType;
  }): Promise<OperationDto<TResult>> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    if (!ownerObjectId || !projectObjectId) {
      throw new Error('Invalid owner or project identifier.');
    }

    const now = new Date();
    const doc: OperationDocument<TResult> = {
      _id: new ObjectId(),
      ownerId: ownerObjectId,
      projectId: projectObjectId,
      type: params.type,
      status: 'QUEUED' as OperationStatus,
      result: null,
      error: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    };

    await this.db.collection<OperationDocument<TResult>>(OPERATIONS_COLLECTION).insertOne(doc);
    return toOperationDto(doc);
  }

  async findById<TResult = unknown>(params: {
    ownerId: string;
    operationId: string;
  }): Promise<OperationDto<TResult> | null> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const operationObjectId = parseObjectId(params.operationId);
    if (!ownerObjectId || !operationObjectId) {
      return null;
    }

    const doc = await this.db
      .collection<OperationDocument<TResult>>(OPERATIONS_COLLECTION)
      .findOne({ _id: operationObjectId, ownerId: ownerObjectId });

    return doc ? toOperationDto(doc) : null;
  }

  async markRunning(params: { ownerId: string; operationId: string }): Promise<void> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const operationObjectId = parseObjectId(params.operationId);
    if (!ownerObjectId || !operationObjectId) {
      return;
    }

    await this.db.collection<OperationDocument>(OPERATIONS_COLLECTION).updateOne(
      { _id: operationObjectId, ownerId: ownerObjectId },
      { $set: { status: 'RUNNING' as OperationStatus, updatedAt: new Date() } },
    );
  }

  async markSucceeded<TResult>(params: {
    ownerId: string;
    operationId: string;
    result: TResult;
  }): Promise<void> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const operationObjectId = parseObjectId(params.operationId);
    if (!ownerObjectId || !operationObjectId) {
      return;
    }

    const now = new Date();
    await this.db.collection<OperationDocument<TResult>>(OPERATIONS_COLLECTION).updateOne(
      { _id: operationObjectId, ownerId: ownerObjectId },
      {
        $set: {
          status: 'SUCCEEDED' as OperationStatus,
          result: params.result,
          error: null,
          updatedAt: now,
          completedAt: now,
        },
      },
    );
  }

  async markFailed(params: {
    ownerId: string;
    operationId: string;
    error: OperationErrorDto;
  }): Promise<void> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const operationObjectId = parseObjectId(params.operationId);
    if (!ownerObjectId || !operationObjectId) {
      return;
    }

    const now = new Date();
    await this.db.collection<OperationDocument>(OPERATIONS_COLLECTION).updateOne(
      { _id: operationObjectId, ownerId: ownerObjectId },
      {
        $set: {
          status: 'FAILED' as OperationStatus,
          error: params.error,
          updatedAt: now,
          completedAt: now,
        },
      },
    );
  }
}
