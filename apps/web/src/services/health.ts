import type { HealthResponse } from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

export async function fetchApiHealth(): Promise<HealthResponse> {
  const response = await apiClient.get<HealthResponse>('/health');
  return response.data;
}
