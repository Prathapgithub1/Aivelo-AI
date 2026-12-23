export {
  createRequireAuth,
  getAuthenticatedUser,
  requireAuth,
  type AuthenticatedSessionInfo,
  type AuthenticatedUser,
  type RequireAuthOptions,
} from '../../middleware/require-auth.js';

export interface AuthenticatedSession {
  userId: string;
  email: string;
}
