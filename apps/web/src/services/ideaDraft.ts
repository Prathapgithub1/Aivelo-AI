import type { IdeaDraftDto, IdeaDraftResponse, SaveIdeaDraftInput } from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

export async function getIdeaDraft(projectId: string): Promise<IdeaDraftDto> {
  const response = await apiClient.get<IdeaDraftResponse>(`/projects/${projectId}/idea-draft`);
  return response.data.data;
}

export async function saveIdeaDraft(
  projectId: string,
  input: SaveIdeaDraftInput,
): Promise<IdeaDraftDto> {
  const response = await apiClient.put<IdeaDraftResponse>(
    `/projects/${projectId}/idea-draft`,
    input,
  );
  return response.data.data;
}
