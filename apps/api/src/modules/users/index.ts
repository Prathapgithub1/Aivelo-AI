// Users module boundary: current user profile resolved from Better Auth session.
export interface UserProfile {
  id: string;
  email: string;
  name?: string;
}
