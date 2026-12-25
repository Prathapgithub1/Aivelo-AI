import type { TimedWordDto, TranscriptMismatchDto } from '@aivelo/shared';
import type { WorkerDeepgramWordTiming } from '../providers/deepgram.js';

export interface ReconcileTranscriptResult {
  timedWords: TimedWordDto[];
  mismatches: TranscriptMismatchDto[];
}

function normalizeToken(token: string): string {
  return token
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/['’]/g, '');
}

function isSimilarToken(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a))) {
    return true;
  }
  return false;
}

function matchSttSequence(
  sttWords: WorkerDeepgramWordTiming[],
  startIdx: number,
  expectedNormTokens: string[],
): boolean {
  if (startIdx + expectedNormTokens.length > sttWords.length) return false;
  for (let k = 0; k < expectedNormTokens.length; k += 1) {
    if (normalizeToken(sttWords[startIdx + k]!.word) !== expectedNormTokens[k]) {
      return false;
    }
  }
  return true;
}

function matchTtsExpansion(
  scriptTokens: string[],
  scriptIdx: number,
  sttWords: WorkerDeepgramWordTiming[],
  sttIdx: number,
): { scriptSpan: number; sttSpan: number } | null {
  const token1 = scriptTokens[scriptIdx] ?? '';
  const token2 = scriptTokens[scriptIdx + 1] ?? '';
  const token3 = scriptTokens[scriptIdx + 2] ?? '';
  const pair2 = `${token1} ${token2}`;
  const pair3 = `${token1} ${token2} ${token3}`;

  const patterns: Array<{ re: RegExp; scriptSpan: number; spoken: string[] }> = [
    { re: /^O\(n\s+log\s+n\)[.,!?;:]*$/i, scriptSpan: 3, spoken: ['order', 'of', 'n', 'log', 'n'] },
    { re: /^O\(log\s+n\)[.,!?;:]*$/i, scriptSpan: 2, spoken: ['order', 'of', 'log', 'n'] },
    { re: /^O\(1\)[.,!?;:]*$/i, scriptSpan: 1, spoken: ['order', 'of', '1'] },
    { re: /^O\(n\)[.,!?;:]*$/i, scriptSpan: 1, spoken: ['order', 'of', 'n'] },
    { re: /^O\(n\^2\)[.,!?;:]*$/i, scriptSpan: 1, spoken: ['order', 'of', 'n', 'squared'] },
    { re: /^→$/, scriptSpan: 1, spoken: ['to'] },
    { re: /^×$/, scriptSpan: 1, spoken: ['by'] },
    { re: /^&$/, scriptSpan: 1, spoken: ['and'] },
  ];

  for (const p of patterns) {
    const candidate = p.scriptSpan === 3 ? pair3 : p.scriptSpan === 2 ? pair2 : token1;
    if (p.re.test(candidate) && matchSttSequence(sttWords, sttIdx, p.spoken)) {
      return { scriptSpan: p.scriptSpan, sttSpan: p.spoken.length };
    }
  }

  // Handle "95%" / "2.5%" expanded to "<num> percent"
  const pctMatch = /^(\d+(?:\.\d+)?)%[.,!?;:]*$/.exec(token1);
  if (pctMatch) {
    const numNorm = normalizeToken(pctMatch[1]!);
    if (matchSttSequence(sttWords, sttIdx, [numNorm, 'percent'])) {
      return { scriptSpan: 1, sttSpan: 2 };
    }
  }

  return null;
}

/**
 * Aligns STT word-level timestamps back onto the approved narration script
 * (source of truth), preserving acronyms, numbers, and technical terms while
 * flagging material mismatches for inspection.
 */
export function reconcileTranscriptToScript(
  scriptText: string,
  sttWords: WorkerDeepgramWordTiming[],
): ReconcileTranscriptResult {
  const scriptTokens = scriptText.trim().split(/\s+/).filter(Boolean);
  if (scriptTokens.length === 0) {
    return { timedWords: [], mismatches: [] };
  }

  if (sttWords.length === 0) {
    const timedWords = scriptTokens.map((word, idx) => ({
      word,
      spokenWord: word,
      startSeconds: Number((idx * 0.4).toFixed(3)),
      endSeconds: Number(((idx + 1) * 0.4).toFixed(3)),
      matched: false,
    }));
    return { timedWords, mismatches: [] };
  }

  const timedWords: TimedWordDto[] = [];
  const mismatches: TranscriptMismatchDto[] = [];

  let sttIdx = 0;

  for (let i = 0; i < scriptTokens.length; i += 1) {
    const rawExpected = scriptTokens[i]!;
    const normExpected = normalizeToken(rawExpected);

    if (sttIdx >= sttWords.length) {
      const prevEnd = timedWords[timedWords.length - 1]?.endSeconds ?? 0;
      timedWords.push({
        word: rawExpected,
        spokenWord: '',
        startSeconds: prevEnd,
        endSeconds: Number((prevEnd + 0.32).toFixed(3)),
        matched: false,
      });
      continue;
    }

    // Check multi-token TTS expansions (e.g., "O(log n)" -> "order of log n", "95%" -> "95 percent")
    const expanded = matchTtsExpansion(scriptTokens, i, sttWords, sttIdx);
    if (expanded) {
      const spanSlice = sttWords.slice(sttIdx, sttIdx + expanded.sttSpan);
      const spanStart = spanSlice[0]!.startSeconds;
      const spanEnd = spanSlice[spanSlice.length - 1]!.endSeconds;
      const spokenText = spanSlice.map((w) => w.word).join(' ');
      const perToken = Math.max(0.05, (spanEnd - spanStart) / expanded.scriptSpan);
      for (let s = 0; s < expanded.scriptSpan; s += 1) {
        timedWords.push({
          word: scriptTokens[i + s]!,
          spokenWord: spokenText,
          startSeconds: Number((spanStart + perToken * s).toFixed(3)),
          endSeconds: Number(
            (s === expanded.scriptSpan - 1 ? spanEnd : spanStart + perToken * (s + 1)).toFixed(3),
          ),
          matched: true,
        });
      }
      sttIdx += expanded.sttSpan;
      i += expanded.scriptSpan - 1;
      continue;
    }

    // Check if STT split a 2-5 letter acronym into individual letters (e.g. "D S A" -> "DSA")
    if (normExpected.length >= 2 && normExpected.length <= 5) {
      const spanEnd = Math.min(sttWords.length, sttIdx + normExpected.length);
      const joined = sttWords
        .slice(sttIdx, spanEnd)
        .map((w) => normalizeToken(w.word))
        .join('');
      if (joined === normExpected && spanEnd - sttIdx > 1) {
        const first = sttWords[sttIdx]!;
        const last = sttWords[spanEnd - 1]!;
        timedWords.push({
          word: rawExpected,
          spokenWord: sttWords
            .slice(sttIdx, spanEnd)
            .map((w) => w.word)
            .join(' '),
          startSeconds: first.startSeconds,
          endSeconds: last.endSeconds,
          matched: true,
        });
        sttIdx = spanEnd;
        continue;
      }
    }

    // Look ahead up to 3 STT tokens for an exact/similar match
    let foundOffset = -1;
    for (let offset = 0; offset <= 3 && sttIdx + offset < sttWords.length; offset += 1) {
      const candidateNorm = normalizeToken(sttWords[sttIdx + offset]!.word);
      if (isSimilarToken(normExpected, candidateNorm)) {
        foundOffset = offset;
        break;
      }
    }

    if (foundOffset >= 0) {
      const matchedStt = sttWords[sttIdx + foundOffset]!;
      timedWords.push({
        word: rawExpected,
        spokenWord: matchedStt.word,
        startSeconds: matchedStt.startSeconds,
        endSeconds: matchedStt.endSeconds,
        matched: true,
      });
      sttIdx += foundOffset + 1;
      continue;
    }

    // Material mismatch (e.g. technical term, name, or number recognized differently)
    const currentStt = sttWords[sttIdx]!;
    timedWords.push({
      word: rawExpected,
      spokenWord: currentStt.word,
      startSeconds: currentStt.startSeconds,
      endSeconds: currentStt.endSeconds,
      matched: false,
    });
    if (normExpected && normalizeToken(currentStt.word) !== normExpected) {
      mismatches.push({
        expected: rawExpected,
        recognized: currentStt.word,
        startSeconds: currentStt.startSeconds,
        endSeconds: currentStt.endSeconds,
      });
    }
    sttIdx += 1;
  }

  return { timedWords, mismatches };
}
