import { z } from 'zod';
import {
  apiErrorResponseSchema,
  approveStoryboardRequestSchema,
  brainstormRequestSchema,
  brainstormSuggestionSchema,
  createProjectSchema,
  createStoryboardRequestSchema,
  healthResponseSchema,
  ideaDraftContentSchema,
  listProjectsQuerySchema,
  projectDashboardStatusSchema,
  reviseStoryboardRequestSchema,
  saveIdeaDraftSchema,
  storyboardContentSchema,
  storyboardSceneSchema,
  updatePreferencesSchema,
  updateProjectSchema,
  updateStoryboardDraftSchema,
  visualPatternSchema,
  voicePresetIdSchema,
} from '../schemas/index.js';
import type { OperationStatus, OperationType, StoryboardStatus } from '../enums/index.js';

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
  language: 'en' | 'hi' | 'te';
  accent: 'Indian English' | 'Hindi (India)' | 'Telugu (India)';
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

export type IdeaDraftContent = z.infer<typeof ideaDraftContentSchema>;
export type SaveIdeaDraftInput = z.infer<typeof saveIdeaDraftSchema>;

export interface IdeaDraftDto extends IdeaDraftContent {
  revision: number;
  updatedAt: string | null;
}

export type IdeaDraftResponse = ApiEnvelope<IdeaDraftDto>;

export type BrainstormRequestInput = z.infer<typeof brainstormRequestSchema>;
export type BrainstormSuggestionDto = z.infer<typeof brainstormSuggestionSchema>;

export interface BrainstormResultDto {
  suggestions: BrainstormSuggestionDto[];
  model: string;
  conversationId: string;
}

export interface OperationErrorDto {
  code: string;
  message: string;
  retryable: boolean;
}

export interface OperationDto<TResult = unknown> {
  id: string;
  projectId: string;
  type: OperationType;
  status: OperationStatus;
  result: TResult | null;
  error: OperationErrorDto | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export type BrainstormOperationResponse = ApiEnvelope<OperationDto<BrainstormResultDto>>;

export interface ConversationMessageDto {
  id: string;
  conversationId: string;
  role: 'USER' | 'ASSISTANT';
  kind: 'BRAINSTORM_PROMPT' | 'BRAINSTORM_RESULT';
  content: string;
  suggestions?: BrainstormSuggestionDto[];
  createdAt: string;
}

export interface ConversationDto {
  id: string;
  projectId: string;
  messages: ConversationMessageDto[];
  createdAt: string;
  updatedAt: string;
}

export type ConversationListResponse = ApiEnvelope<ConversationDto[]>;

export type VisualPatternType = z.infer<typeof visualPatternSchema>;
export type StoryboardSceneDto = z.infer<typeof storyboardSceneSchema>;
export type StoryboardContentDto = z.infer<typeof storyboardContentSchema>;
export type CreateStoryboardRequestInput = z.infer<typeof createStoryboardRequestSchema>;
export type UpdateStoryboardDraftInput = z.infer<typeof updateStoryboardDraftSchema>;
export type ReviseStoryboardRequestInput = z.infer<typeof reviseStoryboardRequestSchema>;
export type ApproveStoryboardRequestInput = z.infer<typeof approveStoryboardRequestSchema>;

export interface StoryboardVersionDto {
  id: string;
  projectId: string;
  version: number;
  parentVersionId: string | null;
  status: StoryboardStatus;
  revision: number;
  title: string;
  audience: string;
  learningObjective: string;
  estimatedDurationSeconds: number;
  totalWords: number;
  voicePresetId: VoicePresetId;
  language: 'en' | 'hi' | 'te';
  scenes: StoryboardSceneDto[];
  changeSummary: string;
  model: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoryboardGenerationResultDto {
  storyboardVersionId: string;
  version: number;
  model: string;
  changeSummary: string;
}

export type StoryboardVersionResponse = ApiEnvelope<StoryboardVersionDto>;
export type StoryboardVersionListResponse = ApiEnvelope<StoryboardVersionDto[]>;
export type StoryboardOperationResponse = ApiEnvelope<OperationDto<StoryboardGenerationResultDto>>;
