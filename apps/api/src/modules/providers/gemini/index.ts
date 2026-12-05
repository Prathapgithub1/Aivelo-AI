export interface GeminiBrainstormRequest {
  topic: string;
  targetDurationSeconds: number;
  notes?: string;
}

export interface GeminiBrainstormResponse {
  title: string;
  hook: string;
  outline: string[];
}

/**
 * Provider boundary for Google Gemini (brainstorming, script, and storyboard generation).
 * Concrete SDK calls are deferred to the AI integration phase.
 */
export interface GeminiProvider {
  generateBrainstorm(input: GeminiBrainstormRequest): Promise<GeminiBrainstormResponse>;
}
