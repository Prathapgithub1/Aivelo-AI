// Preferences module boundary: default Indian English voice and timezone preferences.
export interface UserPreferences {
  userId: string;
  defaultVoiceId?: string;
  timezone: string;
}
