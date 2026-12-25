const ACRONYM_EXPANSIONS: Readonly<Record<string, string>> = {
  DSA: 'D S A',
  API: 'A P I',
  APIS: 'A P Is',
  CPU: 'C P U',
  GPU: 'G P U',
  RAM: 'R A M',
  ROM: 'R O M',
  DNA: 'D N A',
  RNA: 'R N A',
  ATP: 'A T P',
  HTTP: 'H T T P',
  HTTPS: 'H T T P S',
  SQL: 'S Q L',
  HTML: 'H T M L',
  CSS: 'C S S',
  JSON: 'J S O N',
  URL: 'U R L',
  AI: 'A I',
  ML: 'M L',
  UI: 'U I',
  UX: 'U X',
  BFS: 'B F S',
  DFS: 'D F S',
};

/**
 * Produces a TTS-friendly pronunciation string without mutating the approved
 * display/caption narration text.
 *
 * Note: For Telugu ('te') and Hindi ('hi'), avoid injecting English words like
 * "order of" or "percent" into native narration text. Full locale number-to-words
 * normalization for Telugu Early Access Flux TTS should be supplied before synthesis.
 */
export function normalizeForTts(script: string, language: 'en' | 'hi' | 'te' = 'en'): string {
  let text = script.trim();
  if (!text) return '';

  if (language !== 'en') {
    return text.replace(/\s+/g, ' ').trim();
  }

  text = text
    .replace(/\bO\(1\)/g, 'order of 1')
    .replace(/\bO\(n\)/gi, 'order of n')
    .replace(/\bO\(log\s*n\)/gi, 'order of log n')
    .replace(/\bO\(n\s*log\s*n\)/gi, 'order of n log n')
    .replace(/\bO\(n\^2\)/gi, 'order of n squared')
    .replace(/\s*→\s*/g, ' to ')
    .replace(/\s*×\s*/g, ' by ')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/(\d+(?:\.\d+)?)%/g, '$1 percent');

  text = text.replace(/\b([A-Z]{2,5})\b/g, (match) => ACRONYM_EXPANSIONS[match] ?? match);

  return text.replace(/\s+/g, ' ').trim();
}
