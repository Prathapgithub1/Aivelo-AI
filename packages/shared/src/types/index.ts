import { z } from 'zod';
import {
  apiErrorResponseSchema,
  approveStoryboardRequestSchema,
  approveVideoVersionSchema,
  brainstormRequestSchema,
  brainstormSuggestionSchema,
  createGenerationJobSchema,
  createProjectSchema,
  createPublishIntentSchema,
  createScheduleSchema,
  createStoryboardRequestSchema,
  healthResponseSchema,
  ideaDraftContentSchema,
  listProjectsQuerySchema,
  projectDashboardStatusSchema,
  reconcilePublishIntentSchema,
  reconcileScheduleSchema,
  registerVideoArtifactSchema,
  reviseStoryboardRequestSchema,
  saveIdeaDraftSchema,
  storyboardContentSchema,
  storyboardSceneSchema,
  updatePreferencesSchema,
  updateProjectSchema,
  updateScheduleSchema,
  updateStoryboardDraftSchema,
  visualPatternSchema,
  voicePresetIdSchema,
  workerJobEventSchema,
  workerJobEventTypeSchema,
} from '../schemas/index.js';
import type {
  AssetStatus,
  AssetType,
  GenerationJobStatus,
  GenerationStage,
  InstagramConnectionStatus,
  OperationStatus,
  OperationType,
  PublishIntentStatus,
  ScheduleStatus,
  StoryboardStatus,
  VideoStatus,
} from '../enums/index.js';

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

export type CreateGenerationJobInput = z.infer<typeof createGenerationJobSchema>;
export type WorkerJobEventType = z.infer<typeof workerJobEventTypeSchema>;
export type WorkerJobEventInput = z.infer<typeof workerJobEventSchema>;

export type RenderRevisionClassification =
  | 'NO_CHANGE'
  | 'VISUAL_ONLY'
  | 'AUDIO_ONLY'
  | 'TIMING_ONLY'
  | 'FULL_RERENDER';

export interface RenderedVideoArtifactDto {
  outputPath: string;
  thumbnailPath: string | null;
  byteLength: number;
  thumbnailByteLength: number | null;
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
  hasAudio: boolean;
  format: string;
  sha256Checksum: string;
}

export interface OutputValidationCheckDto {
  name: string;
  passed: boolean;
  expected: string;
  actual: string;
  message: string;
}

export interface OutputValidationResultDto {
  valid: boolean;
  checks: OutputValidationCheckDto[];
  checkedAt: string;
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
  hasAudio: boolean;
  byteLength: number;
}

export interface GenerationPipelineSummaryDto {
  sceneCount: number;
  sceneTitles: string[];
  narrationDurationSeconds: number | null;
  captionCount: number | null;
  mismatchCount: number | null;
  withinTargetRange: boolean | null;
  outputValidated?: boolean | null;
  outputByteLength?: number | null;
  outputWidth?: number | null;
  outputHeight?: number | null;
  outputFps?: number | null;
  outputChecksum?: string | null;
}

export interface PreparedSceneDto {
  sceneNumber: number;
  title: string;
  visualPattern: StoryboardSceneDto['visual']['pattern'];
  visualParameters?: Record<string, string | number | boolean>;
  narrationText: string;
  pronunciationText: string;
  visualDescription: string;
  animationCues: string[];
  illustrationDataUri?: string | null;
  targetDurationSeconds: number;
  wordCount: number;
}

export interface PreparedSceneManifestDto {
  storyboardVersionId: string;
  storyboardVersion: number;
  title: string;
  language: 'en' | 'hi' | 'te';
  voicePresetId: VoicePresetId;
  scenes: PreparedSceneDto[];
  totalWords: number;
  estimatedDurationSeconds: number;
}

export interface TimedWordDto {
  word: string;
  spokenWord: string;
  startSeconds: number;
  endSeconds: number;
  matched: boolean;
}

export interface TranscriptMismatchDto {
  expected: string;
  recognized: string;
  startSeconds: number;
  endSeconds: number;
}

export interface CaptionCueDto {
  index: number;
  lines: string[];
  text: string;
  startSeconds: number;
  endSeconds: number;
  sceneNumber: number;
}

export interface TimelineAnimationCueDto {
  cue: string;
  offsetSeconds: number;
}

export interface TimelineSceneDto {
  sceneNumber: number;
  title: string;
  visualPattern: StoryboardSceneDto['visual']['pattern'];
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  transition: 'fade' | 'slide' | 'cut';
  animationCues: TimelineAnimationCueDto[];
}

export interface TimelineManifestDto {
  durationSeconds: number;
  withinTargetRange: boolean;
  scenes: TimelineSceneDto[];
  captions: CaptionCueDto[];
  mismatches: TranscriptMismatchDto[];
  wordCount: number;
}

export interface GenerationJobDto {
  id: string;
  projectId: string;
  storyboardVersionId: string;
  storyboardVersion: number;
  voicePresetId: VoicePresetId;
  language: 'en' | 'hi' | 'te';
  status: GenerationJobStatus;
  stage: GenerationStage;
  progressPercent: number | null;
  attempt: number;
  maxAttempts: number;
  cancelRequested: boolean;
  completedStages: GenerationStage[];
  pipelineSummary?: GenerationPipelineSummaryDto | null;
  error: OperationErrorDto | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export type GenerationJobResponse = ApiEnvelope<GenerationJobDto>;
export type GenerationJobListResponse = ApiEnvelope<GenerationJobDto[]>;

export type ApproveVideoVersionInput = z.infer<typeof approveVideoVersionSchema>;
export type RegisterVideoArtifactInput = z.infer<typeof registerVideoArtifactSchema>;

export interface AssetDto {
  id: string;
  projectId: string;
  videoVersionId: string | null;
  type: AssetType;
  status: AssetStatus;
  storageProvider: 's3' | 'local_dev';
  objectKey: string;
  contentType: string;
  byteLength: number;
  sha256Checksum: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssetAccessDto {
  assetId: string;
  url: string;
  contentType: string;
  byteLength: number;
  expiresAt: string;
  expiresInSeconds: number;
}

export interface VideoVersionDto {
  id: string;
  projectId: string;
  version: number;
  storyboardVersionId: string;
  storyboardVersion: number;
  generationJobId: string;
  status: VideoStatus;
  title: string;
  language: 'en' | 'hi' | 'te';
  voicePresetId: VoicePresetId;
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
  byteLength: number;
  captionCount: number;
  outputValidated: boolean;
  sha256Checksum: string;
  videoAssetId: string;
  thumbnailAssetId: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VideoDownloadDto {
  videoVersionId: string;
  filename: string;
  url: string;
  contentType: string;
  byteLength: number;
  sha256Checksum: string;
  expiresAt: string;
  expiresInSeconds: number;
}

export type VideoVersionResponse = ApiEnvelope<VideoVersionDto>;
export type VideoVersionListResponse = ApiEnvelope<VideoVersionDto[]>;
export type AssetAccessResponse = ApiEnvelope<AssetAccessDto>;
export type VideoDownloadResponse = ApiEnvelope<VideoDownloadDto>;

export interface InstagramConnectionDto {
  id: string | null;
  status: InstagramConnectionStatus;
  igUserId: string | null;
  igUsername: string | null;
  accountType: 'BUSINESS' | 'MEDIA_CREATOR' | 'PERSONAL' | string | null;
  pageId: string | null;
  pageName: string | null;
  scopes: string[];
  eligibleForPublishing: boolean;
  ineligibilityReason: string | null;
  tokenExpiresAt: string | null;
  connectedAt: string | null;
  updatedAt: string | null;
}

export interface StartInstagramOAuthDto {
  authorizationUrl: string;
  expiresAt: string;
}

export type InstagramConnectionResponse = ApiEnvelope<InstagramConnectionDto>;
export type StartInstagramOAuthResponse = ApiEnvelope<StartInstagramOAuthDto>;

export type CreatePublishIntentInput = z.infer<typeof createPublishIntentSchema>;
export type ReconcilePublishIntentInput = z.infer<typeof reconcilePublishIntentSchema>;

export interface PublishIntentDto {
  id: string;
  projectId: string;
  videoVersionId: string;
  videoAssetId: string;
  videoSha256: string;
  instagramConnectionId: string;
  igUserId: string;
  igUsername: string | null;
  caption: string;
  status: PublishIntentStatus;
  igContainerId: string | null;
  igMediaId: string | null;
  permalink: string | null;
  error: OperationErrorDto | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PublishIntentResponse = ApiEnvelope<PublishIntentDto>;
export type PublishIntentListResponse = ApiEnvelope<PublishIntentDto[]>;

export type CreateScheduleInput = z.infer<typeof createScheduleSchema>;
export type UpdateScheduleInput = z.infer<typeof updateScheduleSchema>;
export type ReconcileScheduleInput = z.infer<typeof reconcileScheduleSchema>;

export interface ScheduleDto {
  id: string;
  projectId: string;
  videoVersionId: string;
  videoAssetId: string;
  videoSha256: string;
  instagramConnectionId: string;
  igUserId: string;
  igUsername: string | null;
  caption: string;
  scheduledAt: string;
  timezone: string;
  status: ScheduleStatus;
  igContainerId: string | null;
  igMediaId: string | null;
  permalink: string | null;
  pausedReason: string | null;
  error: OperationErrorDto | null;
  publishedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ScheduleResponse = ApiEnvelope<ScheduleDto>;
export type ScheduleListResponse = ApiEnvelope<ScheduleDto[]>;
