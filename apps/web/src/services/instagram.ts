import type {
  InstagramConnectionDto,
  InstagramConnectionResponse,
  StartInstagramOAuthDto,
  StartInstagramOAuthResponse,
} from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

export async function getInstagramConnection(): Promise<InstagramConnectionDto> {
  const response = await apiClient.get<InstagramConnectionResponse>(
    '/integrations/instagram/connection',
  );
  return response.data.data;
}

export async function startInstagramConnection(): Promise<StartInstagramOAuthDto> {
  const response = await apiClient.post<StartInstagramOAuthResponse>(
    '/integrations/instagram/connections',
  );
  return response.data.data;
}

export async function disconnectInstagram(): Promise<void> {
  await apiClient.delete('/integrations/instagram/connection');
}
