import type {
  BrainstormOperationResponse,
  BrainstormRequestInput,
  BrainstormResultDto,
  ConversationDto,
  ConversationListResponse,
  OperationDto,
} from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

export async function startBrainstorm(
  projectId: string,
  input: BrainstormRequestInput,
): Promise<OperationDto<BrainstormResultDto>> {
  const response = await apiClient.post<BrainstormOperationResponse>(
    `/projects/${projectId}/brainstorms`,
    input,
  );
  return response.data.data;
}

export async function getOperation<TResult = BrainstormResultDto>(
  operationId: string,
): Promise<OperationDto<TResult>> {
  const response = await apiClient.get<{ data: OperationDto<TResult> }>(
    `/operations/${operationId}`,
  );
  return response.data.data;
}

export async function listProjectConversations(projectId: string): Promise<ConversationDto[]> {
  const response = await apiClient.get<ConversationListResponse>(
    `/projects/${projectId}/conversations`,
  );
  return response.data.data;
}
