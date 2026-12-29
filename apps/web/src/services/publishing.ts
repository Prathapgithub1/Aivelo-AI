import type {
  CreatePublishIntentInput,
  PublishIntentDto,
  PublishIntentListResponse,
  PublishIntentResponse,
} from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

export async function createPublishIntent(
  projectId: string,
  input: CreatePublishIntentInput,
): Promise<PublishIntentDto> {
  const response = await apiClient.post<PublishIntentResponse>(
    `/projects/${encodeURIComponent(projectId)}/publish-intents`,
    input,
    {
      headers: {
        'Idempotency-Key': `pub_${crypto.randomUUID()}`,
      },
    },
  );
  return response.data.data;
}

export async function listProjectPublishIntents(projectId: string): Promise<PublishIntentDto[]> {
  const response = await apiClient.get<PublishIntentListResponse>(
    `/projects/${encodeURIComponent(projectId)}/publish-intents`,
  );
  return response.data.data;
}

export async function listMyPublishIntents(): Promise<PublishIntentDto[]> {
  const response = await apiClient.get<PublishIntentListResponse>('/publish-intents');
  return response.data.data;
}

export async function getPublishIntent(publishIntentId: string): Promise<PublishIntentDto> {
  const response = await apiClient.get<PublishIntentResponse>(
    `/publish-intents/${encodeURIComponent(publishIntentId)}`,
  );
  return response.data.data;
}
