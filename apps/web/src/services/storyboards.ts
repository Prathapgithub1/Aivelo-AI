import type {
  ApproveStoryboardRequestInput,
  CreateStoryboardRequestInput,
  OperationDto,
  ReviseStoryboardRequestInput,
  StoryboardGenerationResultDto,
  StoryboardOperationResponse,
  StoryboardVersionDto,
  StoryboardVersionListResponse,
  StoryboardVersionResponse,
  UpdateStoryboardDraftInput,
} from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sb-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function createStoryboard(
  projectId: string,
  input: CreateStoryboardRequestInput,
  idempotencyKey: string = createIdempotencyKey(),
): Promise<OperationDto<StoryboardGenerationResultDto>> {
  const response = await apiClient.post<StoryboardOperationResponse>(
    `/projects/${projectId}/storyboards`,
    input,
    {
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
    },
  );
  return response.data.data;
}

export async function listStoryboardVersions(projectId: string): Promise<StoryboardVersionDto[]> {
  const response = await apiClient.get<StoryboardVersionListResponse>(
    `/projects/${projectId}/storyboards`,
  );
  return response.data.data;
}

export async function getStoryboardVersion(
  projectId: string,
  versionId: string,
): Promise<StoryboardVersionDto> {
  const response = await apiClient.get<StoryboardVersionResponse>(
    `/projects/${projectId}/storyboards/${versionId}`,
  );
  return response.data.data;
}

export async function updateStoryboardDraft(
  projectId: string,
  versionId: string,
  input: UpdateStoryboardDraftInput,
): Promise<StoryboardVersionDto> {
  const response = await apiClient.patch<StoryboardVersionResponse>(
    `/projects/${projectId}/storyboards/${versionId}/draft`,
    input,
  );
  return response.data.data;
}

export async function requestStoryboardRevision(
  projectId: string,
  versionId: string,
  input: ReviseStoryboardRequestInput,
  idempotencyKey: string = createIdempotencyKey(),
): Promise<OperationDto<StoryboardGenerationResultDto>> {
  const response = await apiClient.post<StoryboardOperationResponse>(
    `/projects/${projectId}/storyboards/${versionId}/revisions`,
    input,
    {
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
    },
  );
  return response.data.data;
}

export async function approveStoryboardVersion(
  projectId: string,
  versionId: string,
  input: ApproveStoryboardRequestInput,
): Promise<StoryboardVersionDto> {
  const response = await apiClient.post<StoryboardVersionResponse>(
    `/projects/${projectId}/storyboards/${versionId}/approval`,
    input,
  );
  return response.data.data;
}
