import type { OperationStatus } from '@aivelo/shared';

// Operations module boundary: durable operation state, progress stages, and error records.
export interface OperationRecord {
  id: string;
  projectId: string;
  ownerId: string;
  status: OperationStatus;
}
