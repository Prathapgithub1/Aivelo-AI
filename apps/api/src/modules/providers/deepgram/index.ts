export interface DeepgramTtsRequest {
  text: string;
  voiceId: string;
}

export interface DeepgramTtsResult {
  audioBuffer: Buffer;
  contentType: string;
  durationSeconds: number;
}

export interface DeepgramWordTiming {
  word: string;
  startSeconds: number;
  endSeconds: number;
}

/**
 * Provider boundary for Deepgram TTS (narration) and Deepgram STT (word-level timing).
 * Concrete SDK calls are deferred to the AI integration phase.
 */
export interface DeepgramProvider {
  synthesizeSpeech(input: DeepgramTtsRequest): Promise<DeepgramTtsResult>;
  transcribeWithWordTimings(audioBuffer: Buffer): Promise<DeepgramWordTiming[]>;
}
