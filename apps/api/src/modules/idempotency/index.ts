import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ObjectId, type Collection, type Db } from 'mongodb';
import { API_CONFIG } from '@aivelo/shared';
import { createLogger, type Logger } from '@aivelo/logger';
import { AppError } from '../../middleware/error-handler.js';

export const IDEMPOTENCY_COLLECTION = 'idempotencyRecords';
export const DEFAULT_IDEMPOTENCY_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface IdempotencyRecord {
  _id: ObjectId;
  ownerId: string;
  scope: string;
  key: string;
  requestHash: string;
  resourceType: string | null;
  resourceId: string | null;
  responseStatus: number | null;
  responseBody?: unknown;
  createdAt: Date;
  expiresAt: Date;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) {
        sorted[key] = canonicalize(entry);
      }
    }
    return sorted;
  }
  return value;
}

export function computeRequestHash(payload: unknown): string {
  const canonicalJson = JSON.stringify(canonicalize(payload ?? null));
  return `sha256:${crypto.createHash('sha256').update(canonicalJson).digest('hex')}`;
}

export async function ensureIdempotencyIndexes(
  db: Db,
  logger: Logger = createLogger({ service: '@aivelo/api' }),
): Promise<void> {
  const col = db.collection<IdempotencyRecord>(IDEMPOTENCY_COLLECTION);
  await col.createIndex(
    { ownerId: 1, scope: 1, key: 1 },
    { unique: true, name: 'uq_idempotency_owner_scope_key' },
  );
  await col.createIndex(
    { expiresAt: 1 },
    { expireAfterSeconds: 0, name: 'ttl_idempotency_expiry' },
  );
  logger.info({ collection: IDEMPOTENCY_COLLECTION }, 'Ensured idempotencyRecords indexes.');
}

export class IdempotencyService {
  private readonly collection: Collection<IdempotencyRecord>;

  constructor(db: Db) {
    this.collection = db.collection<IdempotencyRecord>(IDEMPOTENCY_COLLECTION);
  }

  /**
   * Checks whether `(ownerId, scope, key)` has already been processed.
   * - Same key + same hash -> returns `{ kind: 'replay', record }`
   * - Same key + different hash -> throws `409 IDEMPOTENCY_KEY_REUSED`
   * - New key -> reserves record and returns `{ kind: 'reserved', recordId }`
   */
  async checkOrReserve(params: {
    ownerId: string;
    scope: string;
    key: string;
    payload: unknown;
    ttlMs?: number;
  }): Promise<
    | { kind: 'replay'; record: IdempotencyRecord }
    | { kind: 'reserved'; recordId: string; requestHash: string }
  > {
    const requestHash = computeRequestHash(params.payload);
    const now = new Date();

    const existing = await this.collection.findOne({
      ownerId: params.ownerId,
      scope: params.scope,
      key: params.key,
    });

    if (existing && existing.expiresAt.getTime() > now.getTime()) {
      if (existing.requestHash !== requestHash) {
        throw new AppError(
          409,
          'IDEMPOTENCY_KEY_REUSED',
          'Idempotency-Key was already used with a different request payload.',
        );
      }
      return { kind: 'replay', record: existing };
    }

    if (existing && existing.expiresAt.getTime() <= now.getTime()) {
      await this.collection.deleteOne({ _id: existing._id });
    }

    const record: IdempotencyRecord = {
      _id: new ObjectId(),
      ownerId: params.ownerId,
      scope: params.scope,
      key: params.key,
      requestHash,
      resourceType: null,
      resourceId: null,
      responseStatus: null,
      createdAt: now,
      expiresAt: new Date(now.getTime() + (params.ttlMs ?? DEFAULT_IDEMPOTENCY_TTL_MS)),
    };

    try {
      await this.collection.insertOne(record);
      return { kind: 'reserved', recordId: record._id.toHexString(), requestHash };
    } catch (error) {
      // Handle race where a concurrent identical request inserted first.
      const winner = await this.collection.findOne({
        ownerId: params.ownerId,
        scope: params.scope,
        key: params.key,
      });
      if (winner) {
        if (winner.requestHash !== requestHash) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_REUSED',
            'Idempotency-Key was already used with a different request payload.',
          );
        }
        return { kind: 'replay', record: winner };
      }
      throw error;
    }
  }

  async complete(params: {
    recordId: string;
    resourceType: string;
    resourceId: string;
    responseStatus: number;
    responseBody?: unknown;
  }): Promise<void> {
    await this.collection.updateOne(
      { _id: new ObjectId(params.recordId) },
      {
        $set: {
          resourceType: params.resourceType,
          resourceId: params.resourceId,
          responseStatus: params.responseStatus,
          ...(params.responseBody !== undefined ? { responseBody: params.responseBody } : {}),
        },
      },
    );
  }

  async release(recordId: string): Promise<void> {
    await this.collection.deleteOne({ _id: new ObjectId(recordId) });
  }
}

export function extractIdempotencyKey(req: Request): string | undefined {
  const raw = req.header(API_CONFIG.IDEMPOTENCY_KEY_HEADER);
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

export function requireIdempotencyKey(req: Request, _res: Response, next: NextFunction): void {
  const key = extractIdempotencyKey(req);
  if (!key) {
    next(
      new AppError(
        400,
        'VALIDATION_ERROR',
        `Missing required "${API_CONFIG.IDEMPOTENCY_KEY_HEADER}" header.`,
      ),
    );
    return;
  }
  if (key.length > 200) {
    next(
      new AppError(
        400,
        'VALIDATION_ERROR',
        `Header "${API_CONFIG.IDEMPOTENCY_KEY_HEADER}" must be 200 characters or fewer.`,
      ),
    );
    return;
  }
  next();
}
