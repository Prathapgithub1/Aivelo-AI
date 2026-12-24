export {
  createVoicesRouter,
  getConfiguredVoicePresets,
  MongoUserPreferencesRepository,
  voicesRouter,
  type CreateVoicesRouterOptions,
  type UserPreferencesRepository,
} from './voices.routes.js';

export interface UserPreferences {
  userId: string;
  defaultVoiceId?: string;
  timezone: string;
}
