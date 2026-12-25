import { ObjectId, type Db } from 'mongodb';
import { createLogger, type Logger } from '@aivelo/logger';
import type {
  BrainstormSuggestionDto,
  ConversationDto,
  ConversationMessageDto,
} from '@aivelo/shared';

export const CONVERSATIONS_COLLECTION = 'conversations';
export const CONVERSATION_MESSAGES_COLLECTION = 'conversationMessages';

export interface ConversationDocument {
  _id: ObjectId;
  ownerId: ObjectId;
  projectId: ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface ConversationMessageDocument {
  _id: ObjectId;
  ownerId: ObjectId;
  projectId: ObjectId;
  conversationId: ObjectId;
  role: 'USER' | 'ASSISTANT';
  kind: 'BRAINSTORM_PROMPT' | 'BRAINSTORM_RESULT';
  content: string;
  suggestions?: BrainstormSuggestionDto[];
  createdAt: Date;
}

export interface ConversationsRepository {
  findOrCreateForProject(params: { ownerId: string; projectId: string }): Promise<ConversationDto>;
  appendMessage(params: {
    ownerId: string;
    projectId: string;
    conversationId: string;
    role: 'USER' | 'ASSISTANT';
    kind: 'BRAINSTORM_PROMPT' | 'BRAINSTORM_RESULT';
    content: string;
    suggestions?: BrainstormSuggestionDto[];
  }): Promise<ConversationMessageDto>;
  listByProject(params: { ownerId: string; projectId: string }): Promise<ConversationDto[]>;
}

function parseObjectId(raw: string): ObjectId | null {
  if (!ObjectId.isValid(raw)) {
    return null;
  }
  const parsed = new ObjectId(raw);
  return parsed.toHexString() === raw.toLowerCase() ? parsed : null;
}

function toMessageDto(doc: ConversationMessageDocument): ConversationMessageDto {
  return {
    id: doc._id.toHexString(),
    conversationId: doc.conversationId.toHexString(),
    role: doc.role,
    kind: doc.kind,
    content: doc.content,
    ...(doc.suggestions ? { suggestions: doc.suggestions } : {}),
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function ensureConversationsIndexes(
  db: Db,
  logger: Logger = createLogger({ service: '@aivelo/api' }),
): Promise<void> {
  await db
    .collection<ConversationDocument>(CONVERSATIONS_COLLECTION)
    .createIndex(
      { ownerId: 1, projectId: 1, updatedAt: -1 },
      { name: 'idx_conversations_owner_project_updated' },
    );

  await db
    .collection<ConversationMessageDocument>(CONVERSATION_MESSAGES_COLLECTION)
    .createIndex(
      { ownerId: 1, conversationId: 1, createdAt: 1 },
      { name: 'idx_conv_messages_owner_conv_created' },
    );

  logger.info(
    { collections: [CONVERSATIONS_COLLECTION, CONVERSATION_MESSAGES_COLLECTION] },
    'Ensured conversations indexes.',
  );
}

export class MongoConversationsRepository implements ConversationsRepository {
  constructor(private readonly db: Db) {}

  async findOrCreateForProject(params: {
    ownerId: string;
    projectId: string;
  }): Promise<ConversationDto> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    if (!ownerObjectId || !projectObjectId) {
      throw new Error('Invalid owner or project identifier.');
    }

    const conversations = this.db.collection<ConversationDocument>(CONVERSATIONS_COLLECTION);
    const existing = await conversations.findOne(
      { ownerId: ownerObjectId, projectId: projectObjectId },
      { sort: { updatedAt: -1 } },
    );

    if (existing) {
      return {
        id: existing._id.toHexString(),
        projectId: existing.projectId.toHexString(),
        messages: [],
        createdAt: existing.createdAt.toISOString(),
        updatedAt: existing.updatedAt.toISOString(),
      };
    }

    const now = new Date();
    const doc: ConversationDocument = {
      _id: new ObjectId(),
      ownerId: ownerObjectId,
      projectId: projectObjectId,
      createdAt: now,
      updatedAt: now,
    };
    await conversations.insertOne(doc);

    return {
      id: doc._id.toHexString(),
      projectId: doc.projectId.toHexString(),
      messages: [],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  }

  async appendMessage(params: {
    ownerId: string;
    projectId: string;
    conversationId: string;
    role: 'USER' | 'ASSISTANT';
    kind: 'BRAINSTORM_PROMPT' | 'BRAINSTORM_RESULT';
    content: string;
    suggestions?: BrainstormSuggestionDto[];
  }): Promise<ConversationMessageDto> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    const conversationObjectId = parseObjectId(params.conversationId);
    if (!ownerObjectId || !projectObjectId || !conversationObjectId) {
      throw new Error('Invalid conversation message identifier.');
    }

    const now = new Date();
    const doc: ConversationMessageDocument = {
      _id: new ObjectId(),
      ownerId: ownerObjectId,
      projectId: projectObjectId,
      conversationId: conversationObjectId,
      role: params.role,
      kind: params.kind,
      content: params.content,
      ...(params.suggestions ? { suggestions: params.suggestions } : {}),
      createdAt: now,
    };

    await this.db
      .collection<ConversationMessageDocument>(CONVERSATION_MESSAGES_COLLECTION)
      .insertOne(doc);

    await this.db
      .collection<ConversationDocument>(CONVERSATIONS_COLLECTION)
      .updateOne(
        { _id: conversationObjectId, ownerId: ownerObjectId },
        { $set: { updatedAt: now } },
      );

    return toMessageDto(doc);
  }

  async listByProject(params: {
    ownerId: string;
    projectId: string;
  }): Promise<ConversationDto[]> {
    const ownerObjectId = parseObjectId(params.ownerId);
    const projectObjectId = parseObjectId(params.projectId);
    if (!ownerObjectId || !projectObjectId) {
      return [];
    }

    const conversations = await this.db
      .collection<ConversationDocument>(CONVERSATIONS_COLLECTION)
      .find({ ownerId: ownerObjectId, projectId: projectObjectId })
      .sort({ updatedAt: -1 })
      .toArray();

    if (conversations.length === 0) {
      return [];
    }

    const convIds = conversations.map((c) => c._id);
    const messages = await this.db
      .collection<ConversationMessageDocument>(CONVERSATION_MESSAGES_COLLECTION)
      .find({
        ownerId: ownerObjectId,
        projectId: projectObjectId,
        conversationId: { $in: convIds },
      })
      .sort({ createdAt: 1 })
      .toArray();

    const byConv = new Map<string, ConversationMessageDto[]>();
    for (const msg of messages) {
      const key = msg.conversationId.toHexString();
      const bucket = byConv.get(key) ?? [];
      bucket.push(toMessageDto(msg));
      byConv.set(key, bucket);
    }

    return conversations.map((conv) => ({
      id: conv._id.toHexString(),
      projectId: conv.projectId.toHexString(),
      messages: byConv.get(conv._id.toHexString()) ?? [],
      createdAt: conv.createdAt.toISOString(),
      updatedAt: conv.updatedAt.toISOString(),
    }));
  }
}
