export {
  MongoVideosRepository,
  VIDEO_VERSIONS_COLLECTION,
  ensureVideoVersionsCollection,
  type ApproveVideoResult,
  type VideoVersionDocument,
  type VideosRepository,
} from './videos.repository.js';
export {
  createVideosRouter,
  videosRouter,
  type CreateVideosRouterOptions,
} from './videos.routes.js';
