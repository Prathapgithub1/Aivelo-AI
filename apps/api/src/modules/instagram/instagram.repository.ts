import { ObjectId, type Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import {
  InstagramConnectionStatus,
  type InstagramConnectionDto,
} from '@aivelo/shared';

export const OAUTH_STATES_COLLECTION = 'oauthStates';
export const INSTAGRAM_CONNECTIONS_COLLECTION = 'instagramConnections';

export interface OAuthStateDocument {
  _id: ObjectId;
  ownerId: ObjectId;
  stateHash: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface InstagramConnectionDocument {
  _id: ObjectId;
  ownerId: ObjectId;
  status: InstagramConnectionStatus;
  igUserId: string | null;
  igUsername: string | null;
  accountType: string | null;
  pageId: string | null;
  pageName: string | null;
  scopes: string[];
  eligibleForPublishing: boolean;
  ineligibilityReason: string | null;
  encryptedAccessToken: string | null;
  tokenExpiresAt: Date | null;
  connectedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertInstagramConnectionInput {
  ownerId: string;
  status: InstagramConnectionStatus;
  igUserId: string | null;
  igUsername: string | null;
  accountType: string | null;
  pageId: string | null;
  pageName: string | null;
  scopes: string[];
  eligibleForPublishing: boolean;
  ineligibilityReason: string | null;
  encryptedAccessToken: string | null;
  tokenExpiresAt: Date | null;
}

export interface InstagramRepository {
  createOAuthState(params: {
    ownerId: string;
    stateHash: string;
    expiresAt: Date;
  }): Promise<void>;
  consumeOAuthState(params: {
    ownerId: string;
    stateHash: string;
  }): Promise<boolean>;
  consumeOAuthStateByHash(stateHash: string): Promise<string | null>;
  upsertConnection(input: UpsertInstagramConnectionInput): Promise<InstagramConnectionDto>;
  findByOwner(ownerId: string): Promise<InstagramConnectionDto>;
  disconnectByOwner(ownerId: string): Promise<boolean>;
}

function parseObjectId(raw: string): ObjectId | null {
  if (!ObjectId.isValid(raw)) return null;
  const parsed = new ObjectId(raw);
  return parsed.toHexString() === raw.toLowerCase() ? parsed : null;
}

export function disconnectedConnectionDto(): InstagramConnectionDto {
  return {
    id: null,
    status: InstagramConnectionStatus.DISCONNECTED,
    igUserId: null,
    igUsername: null,
    accountType: null,
    pageId: null,
    pageName: null,
    scopes: [],
    eligibleForPublishing: false,
    ineligibilityReason: null,
    tokenExpiresAt: null,
    connectedAt: null,
    updatedAt: null,
  };
}

function toDto(doc: InstagramConnectionDocument): InstagramConnectionDto {
  return {
    id: doc._id.toHexString(),
    status: doc.status,
    igUserId: doc.igUserId ?? null,
    igUsername: doc.igUsername ?? null,
    accountType: doc.accountType ?? null,
    pageId: doc.pageId ?? null,
    pageName: doc.pageName ?? null,
    scopes: doc.scopes ?? [],
    eligibleForPublishing: Boolean(doc.eligibleForPublishing),
    ineligibilityReason: doc.ineligibilityReason ?? null,
    tokenExpiresAt: doc.tokenExpiresAt ? doc.tokenExpiresAt.toISOString() : null,
    connectedAt: doc.connectedAt ? doc.connectedAt.toISOString() : null,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

const OAUTH_STATES_JSON_SCHEMA = {
  bsonType: 'object',
  required: ['ownerId', 'stateHash', 'expiresAt', 'createdAt'],
  properties: {
    ownerId: { bsonType: 'objectId' },
    stateHash: { bsonType: 'string', minLength: 1 },
    expiresAt: { bsonType: 'date' },
    createdAt: { bsonType: 'date' },
  },
};

const INSTAGRAM_CONNECTIONS_JSON_SCHEMA = {
  bsonType: 'object',
  required: [
    'ownerId',
    'status',
    'scopes',
    'eligibleForPublishing',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    ownerId: { bsonType: 'objectId' },
    status: { enum: ['DISCONNECTED', 'CONNECTED', 'INELIGIBLE', 'EXPIRED'] },
    igUserId: { bsonType: ['string', 'null'] },
    igUsername: { bsonType: ['string', 'null'] },
    accountType: { bsonType: ['string', 'null'] },
    pageId: { bsonType: ['string', 'null'] },
    pageName: { bsonType: ['string', 'null'] },
    scopes: { bsonType: 'array' },
    eligibleForPublishing: { bsonType: 'bool' },
    ineligibilityReason: { bsonType: ['string', 'null'] },
    encryptedAccessToken: { bsonType: ['string', 'null'] },
    tokenExpiresAt: { bsonType: ['date', 'null'] },
    connectedAt: { bsonType: ['date', 'null'] },
    createdAt: { bsonType: 'date' },
    updatedAt: { bsonType: 'date' },
  },
};

function isPrivilegeError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: unknown; codeName?: unknown; message?: unknown };
  if (err.code === 13 || err.code === 8000 || err.codeName === 'Unauthorized') return true;
  return (
    typeof err.message === 'string' &&
    /not allowed to do action \[collMod\]/i.test(err.message)
  );
}

async function ensureCollectionValidator(
  db: Db,
  name: string,
  schema: Record<string, unknown>,
  log: Logger,
): Promise<void> {
  if (typeof db.listCollections !== 'function') return;
  const existing = await db.listCollections({ name }).toArray();
  if (existing.length === 0) {
    await db.createCollection(name, {
      validator: { $jsonSchema: schema },
      validationLevel: 'strict',
      validationAction: 'error',
    });
    return;
  }
  try {
    await db.command({
      collMod: name,
      validator: { $jsonSchema: schema },
      validationLevel: 'strict',
      validationAction: 'error',
    });
  } catch (error) {
    if (!isPrivilegeError(error)) throw error;
    log.warn({ collection: name }, 'Skipping collMod validator update (insufficient privilege).');
  }
}

export async function ensureInstagramIndexes(db: Db, logger?: Logger): Promise<void> {
  const log = logger ?? createLogger({ service: '@aivelo/api' });

  await ensureCollectionValidator(db, OAUTH_STATES_COLLECTION, OAUTH_STATES_JSON_SCHEMA, log);
  await ensureCollectionValidator(
    db,
    INSTAGRAM_CONNECTIONS_COLLECTION,
    INSTAGRAM_CONNECTIONS_JSON_SCHEMA,
    log,
  );

  await db.collection(OAUTH_STATES_COLLECTION).createIndexes([
    {
      key: { stateHash: 1 },
      name: 'uq_oauth_state_hash',
      unique: true,
    },
    {
      key: { expiresAt: 1 },
      name: 'ttl_oauth_state_expiry',
      expireAfterSeconds: 0,
    },
  ]);

  await db.collection(INSTAGRAM_CONNECTIONS_COLLECTION).createIndexes([
    {
      key: { ownerId: 1 },
      name: 'uq_ig_conn_owner',
      unique: true,
    },
    {
      key: { igUserId: 1 },
      name: 'uq_ig_conn_active_ig_user',
      unique: true,
      partialFilterExpression: {
        status: InstagramConnectionStatus.CONNECTED,
        igUserId: { $type: 'string' },
      },
    },
  ]);

  log.info(
    { collections: [OAUTH_STATES_COLLECTION, INSTAGRAM_CONNECTIONS_COLLECTION] },
    'Ensured Instagram OAuth & connection indexes.',
  );
}

export class MongoInstagramRepository implements InstagramRepository {
  constructor(private readonly db: Db) {}

  async createOAuthState(params: {
    ownerId: string;
    stateHash: string;
    expiresAt: Date;
  }): Promise<void> {
    const ownerObjectId = parseObjectId(params.ownerId);
    if (!ownerObjectId) {
      throw new Error('Invalid ownerId for OAuth state.');
    }
    await this.db.collection<OAuthStateDocument>(OAUTH_STATES_COLLECTION).insertOne({
      _id: new ObjectId(),
      ownerId: ownerObjectId,
      stateHash: params.stateHash,
      expiresAt: params.expiresAt,
      createdAt: new Date(),
    });
  }

  async consumeOAuthState(params: { ownerId: string; stateHash: string }): Promise<boolean> {
    const ownerObjectId = parseObjectId(params.ownerId);
    if (!ownerObjectId) {
      return false;
    }
    const now = new Date();
    const deleted = await this.db
      .collection<OAuthStateDocument>(OAUTH_STATES_COLLECTION)
      .findOneAndDelete({
        ownerId: ownerObjectId,
        stateHash: params.stateHash,
        expiresAt: { $gt: now },
      });
    return Boolean(deleted);
  }

  async consumeOAuthStateByHash(stateHash: string): Promise<string | null> {
    const now = new Date();
    const deleted = await this.db
      .collection<OAuthStateDocument>(OAUTH_STATES_COLLECTION)
      .findOneAndDelete({
        stateHash,
        expiresAt: { $gt: now },
      });
    return deleted ? deleted.ownerId.toHexString() : null;
  }

  async upsertConnection(
    input: UpsertInstagramConnectionInput,
  ): Promise<InstagramConnectionDto> {
    const ownerObjectId = parseObjectId(input.ownerId);
    if (!ownerObjectId) {
      throw new Error('Invalid ownerId for Instagram connection.');
    }
    const now = new Date();
    const connectedAt =
      input.status === InstagramConnectionStatus.CONNECTED ? now : null;

    const updated = await this.db
      .collection<InstagramConnectionDocument>(INSTAGRAM_CONNECTIONS_COLLECTION)
      .findOneAndUpdate(
        { ownerId: ownerObjectId },
        {
          $set: {
            status: input.status,
            igUserId: input.igUserId,
            igUsername: input.igUsername,
            accountType: input.accountType,
            pageId: input.pageId,
            pageName: input.pageName,
            scopes: input.scopes,
            eligibleForPublishing: input.eligibleForPublishing,
            ineligibilityReason: input.ineligibilityReason,
            encryptedAccessToken: input.encryptedAccessToken,
            tokenExpiresAt: input.tokenExpiresAt,
            connectedAt,
            updatedAt: now,
          },
          $setOnInsert: {
            _id: new ObjectId(),
            ownerId: ownerObjectId,
            createdAt: now,
          },
        },
        { upsert: true, returnDocument: 'after' },
      );

    if (!updated) {
      throw new Error('Failed to persist Instagram connection.');
    }

    return toDto(updated);
  }

  async findByOwner(ownerId: string): Promise<InstagramConnectionDto> {
    const ownerObjectId = parseObjectId(ownerId);
    if (!ownerObjectId) {
      return disconnectedConnectionDto();
    }
    const doc = await this.db
      .collection<InstagramConnectionDocument>(INSTAGRAM_CONNECTIONS_COLLECTION)
      .findOne({ ownerId: ownerObjectId });

    if (!doc) {
      return disconnectedConnectionDto();
    }

    // Persist token expiry in MongoDB so the partial unique igUserId index is released immediately.
    if (
      doc.status === InstagramConnectionStatus.CONNECTED &&
      doc.tokenExpiresAt &&
      doc.tokenExpiresAt.getTime() <= Date.now()
    ) {
      const reason = 'Instagram authorization expired. Please reconnect your account.';
      const now = new Date();
      await this.db
        .collection<InstagramConnectionDocument>(INSTAGRAM_CONNECTIONS_COLLECTION)
        .updateOne(
          { _id: doc._id, status: InstagramConnectionStatus.CONNECTED },
          {
            $set: {
              status: InstagramConnectionStatus.EXPIRED,
              eligibleForPublishing: false,
              ineligibilityReason: reason,
              encryptedAccessToken: null,
              updatedAt: now,
            },
          },
        );
      return {
        ...toDto(doc),
        status: InstagramConnectionStatus.EXPIRED,
        eligibleForPublishing: false,
        ineligibilityReason: reason,
        updatedAt: now.toISOString(),
      };
    }

    return toDto(doc);
  }

  async disconnectByOwner(ownerId: string): Promise<boolean> {
    const ownerObjectId = parseObjectId(ownerId);
    if (!ownerObjectId) {
      return false;
    }
    const result = await this.db
      .collection<InstagramConnectionDocument>(INSTAGRAM_CONNECTIONS_COLLECTION)
      .deleteOne({ ownerId: ownerObjectId });
    return result.deletedCount > 0;
  }
}
