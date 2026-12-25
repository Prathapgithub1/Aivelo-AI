export const VIDEO_SPECS = {
  WIDTH: 1080,
  HEIGHT: 1920,
  ASPECT_RATIO: '9:16',
  FPS: 30,
  OUTPUT_FORMAT: 'mp4',
  MIN_DURATION_SECONDS: 60,
  MAX_DURATION_SECONDS: 90,
  LANGUAGE: 'en',
  SUPPORTED_LANGUAGES: ['en', 'hi', 'te'],
} as const;

export const API_CONFIG = {
  VERSION_PREFIX: '/api/v1',
  REQUEST_ID_HEADER: 'x-request-id',
  IDEMPOTENCY_KEY_HEADER: 'idempotency-key',
  DEFAULT_PAGE_LIMIT: 20,
  MAX_PAGE_LIMIT: 100,
  DEFAULT_TIMEZONE: 'Asia/Kolkata',
} as const;

export const INPUT_LIMITS = {
  PROJECT_TITLE_MAX: 120,
  TOPIC_MAX: 2000,
  AUDIENCE_CONTEXT_MAX: 2000,
  REFERENCE_NOTES_MAX: 20000,
} as const;

export type VoicePresetLanguage = 'en' | 'hi' | 'te';

export interface CuratedVoicePresetDefinition {
  id:
    | 'voice_indian_english_male'
    | 'voice_indian_english_female'
    | 'voice_hindi_male'
    | 'voice_hindi_female'
    | 'voice_telugu_male'
    | 'voice_telugu_female';
  label: string;
  language: VoicePresetLanguage;
  accent: 'Indian English' | 'Hindi (India)' | 'Telugu (India)';
  gender: 'male' | 'female';
}

/**
 * Application-level voice preset IDs exposed to clients.
 * Actual Deepgram voice/model IDs are resolved strictly server-side.
 */
export const CURATED_VOICE_PRESETS: readonly CuratedVoicePresetDefinition[] = [
  {
    id: 'voice_indian_english_male',
    label: 'Indian English — Male',
    language: 'en',
    accent: 'Indian English',
    gender: 'male',
  },
  {
    id: 'voice_indian_english_female',
    label: 'Indian English — Female',
    language: 'en',
    accent: 'Indian English',
    gender: 'female',
  },
  {
    id: 'voice_hindi_male',
    label: 'Hindi — Male',
    language: 'hi',
    accent: 'Hindi (India)',
    gender: 'male',
  },
  {
    id: 'voice_hindi_female',
    label: 'Hindi — Female',
    language: 'hi',
    accent: 'Hindi (India)',
    gender: 'female',
  },
  {
    id: 'voice_telugu_male',
    label: 'Telugu — Male',
    language: 'te',
    accent: 'Telugu (India)',
    gender: 'male',
  },
  {
    id: 'voice_telugu_female',
    label: 'Telugu — Female',
    language: 'te',
    accent: 'Telugu (India)',
    gender: 'female',
  },
] as const;

export const CURATED_VOICE_PRESET_IDS = [
  'voice_indian_english_male',
  'voice_indian_english_female',
  'voice_hindi_male',
  'voice_hindi_female',
  'voice_telugu_male',
  'voice_telugu_female',
] as const;

export const DEFAULT_DEEPGRAM_INDIAN_VOICES = {
  voice_indian_english_male: 'flux-naveen-en',
  voice_indian_english_female: 'flux-meena-en',
  voice_hindi_male: 'flux-arjun-hi',
  voice_hindi_female: 'flux-anjali-hi',
  voice_telugu_male: 'flux-ravi-te',
  voice_telugu_female: 'flux-sravani-te',
} as const;

export function isValidIanaTimezone(timezone: string): boolean {
  const trimmed = timezone.trim();
  if (!trimmed) {
    return false;
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}
