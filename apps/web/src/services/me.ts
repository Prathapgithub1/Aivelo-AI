import type {
  ApiEnvelope,
  CurrentUserDto,
  CurrentUserResponse,
  UpdatePreferencesInput,
  VoicePresetDto,
} from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

export async function fetchCurrentUser(): Promise<CurrentUserDto> {
  const response = await apiClient.get<CurrentUserResponse>('/me');
  return response.data.data;
}

export async function updateMyPreferences(
  input: UpdatePreferencesInput,
): Promise<CurrentUserDto> {
  const response = await apiClient.patch<CurrentUserResponse>('/me/preferences', input);
  return response.data.data;
}

export async function listVoicePresets(): Promise<VoicePresetDto[]> {
  const response = await apiClient.get<ApiEnvelope<VoicePresetDto[]>>('/voice-presets');
  return response.data.data;
}
