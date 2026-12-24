import { z } from 'zod';
import {
  apiErrorResponseSchema,
  createProjectSchema,
  healthResponseSchema,
  listProjectsQuerySchema,
  projectDashboardStatusSchema,
  updatePreferencesSchema,
  updateProjectSchema,
  voicePresetIdSchema,
} from '../schemas/index.js';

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

export interface ApiEnvelope<T> {
  data: T;
  meta: ApiEnvelopeMeta;
}

export interface CursorPaginationMeta {
  limit: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface ApiListEnvelopeMeta extends ApiEnvelopeMeta {
  pagination: CursorPaginationMeta;
}

export interface ApiListEnvelope<T> {
  data: T[];
  meta: ApiListEnvelopeMeta;
}

export interface UserPreferencesDto {
  defaultVoicePresetId: string | null;
  timezone: string;
}

export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;
export type VoicePresetId = z.infer<typeof voicePresetIdSchema>;

export interface VoicePresetDto {
  id: VoicePresetId;
  label: string;
  language: 'en';
  accent: 'Indian English';
  gender: 'male' | 'female';
  previewAvailable: boolean;
}

export type VoicePresetsResponse = ApiListEnvelope<VoicePresetDto> | ApiEnvelope<VoicePresetDto[]>;

export interface CurrentUserDto {
  id: string;
  email: string;
  name: string;
  preferences: UserPreferencesDto;
}

export type CurrentUserResponse = ApiEnvelope<CurrentUserDto>;

export type ProjectDashboardStatus = z.infer<typeof projectDashboardStatusSchema>;
export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;

export interface ProjectDto {
  id: string;
  title: string;
  status: ProjectDashboardStatus;
  activeConversationId: string | null;
  currentStoryboardVersionId: string | null;
  approvedStoryboardVersionId: string | null;
  latestVideoVersionId: string | null;
  latestSuccessfulVideoVersionId: string | null;
  activeGenerationJobId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ProjectResponse = ApiEnvelope<ProjectDto>;
export type ProjectListResponse = ApiListEnvelope<ProjectDto>;

export type DeleteProjectResponse = ApiEnvelope<{
  id: string;
  deleted: true;
  deletedAt: string;
}>;
