import type {
  CreateGenerationJobInput,
  GenerationJobDto,
  GenerationJobListResponse,
  GenerationJobResponse,
} from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `gen-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function startGenerationJob(
  projectId: string,
  input: CreateGenerationJobInput,
  idempotencyKey: string = createIdempotencyKey(),
): Promise<GenerationJobDto> {
  const response = await apiClient.post<GenerationJobResponse>(
    `/projects/${projectId}/generation-jobs`,
    input,
    {
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
    },
  );
  return response.data.data;
}

export async function listProjectGenerationJobs(projectId: string): Promise<GenerationJobDto[]> {
  const response = await apiClient.get<GenerationJobListResponse>(
    `/projects/${projectId}/generation-jobs`,
  );
  return response.data.data;
}

export async function getGenerationJob(jobId: string): Promise<GenerationJobDto> {
  const response = await apiClient.get<GenerationJobResponse>(`/generation-jobs/${jobId}`);
  return response.data.data;
}

export async function cancelGenerationJob(jobId: string): Promise<GenerationJobDto> {
  const response = await apiClient.post<GenerationJobResponse>(`/generation-jobs/${jobId}/cancel`);
  return response.data.data;
}

export async function retryGenerationJob(jobId: string): Promise<GenerationJobDto> {
  const response = await apiClient.post<GenerationJobResponse>(`/generation-jobs/${jobId}/retry`);
  return response.data.data;
}
