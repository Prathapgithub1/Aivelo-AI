// Conversations module boundary: conversation metadata, messages, and revision history.
export interface ConversationSummary {
  id: string;
  projectId: string;
  ownerId: string;
  createdAt: string;
}
