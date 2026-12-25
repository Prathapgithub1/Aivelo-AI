export {
  STORYBOARD_VERSIONS_COLLECTION,
  MongoStoryboardsRepository,
  computeStoryboardMetrics,
  ensureStoryboardsIndexes,
  type ApproveStoryboardResult,
  type StoryboardVersionDocument,
  type StoryboardsRepository,
  type UpdateStoryboardDraftResult,
} from './storyboards.repository.js';
export {
  storyboardsRouter,
  createStoryboardsRouter,
  type CreateStoryboardsRouterOptions,
} from './storyboards.routes.js';
