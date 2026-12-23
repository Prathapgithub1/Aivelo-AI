import type { CurrentUserDto, CurrentUserResponse } from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

export async function fetchCurrentUser(): Promise<CurrentUserDto> {
  const response = await apiClient.get<CurrentUserResponse>('/me');
  return response.data.data;
}
