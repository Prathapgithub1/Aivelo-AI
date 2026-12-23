import { z } from 'zod';
import { apiErrorResponseSchema, healthResponseSchema } from '../schemas/index.js';

export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;

export interface PaginationParams {
  page: number;
  limit: number;
}

export interface ApiSuccessResponse<T> {
  data: T;
  requestId?: string;
}

export interface ApiEnvelopeMeta {
  requestId?: string;
}

export interface UserPreferencesDto {
  defaultVoicePresetId: string | null;
  timezone: string;
}

export interface CurrentUserDto {
  id: string;
  email: string;
  name: string;
  preferences: UserPreferencesDto;
}

export interface CurrentUserResponse {
  data: CurrentUserDto;
  meta: ApiEnvelopeMeta;
}
