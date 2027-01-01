import type { CaptionCueDto, TimedWordDto } from '@aivelo/shared';

export interface BuildCaptionCuesOptions {
  maxCharsPerLine?: number;
  maxLines?: number;
  pauseSplitSeconds?: number;
}

const graphemeSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

function visualLength(text: string): number {
  if (!text) return 0;
  if (graphemeSegmenter) {
    let count = 0;
    for (const _seg of graphemeSegmenter.segment(text)) {
      count += 1;
    }
    return count;
  }
  return Array.from(text.replace(/\p{M}/gu, '')).length;
}

function splitOversizedWord(word: string, maxCharsPerLine: number): string[] {
  if (visualLength(word) <= maxCharsPerLine) return [word];
  const graphemes = graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(word), (s) => s.segment)
    : Array.from(word);
  const chunks: string[] = [];
  for (let i = 0; i < graphemes.length; i += maxCharsPerLine) {
    chunks.push(graphemes.slice(i, i + maxCharsPerLine).join(''));
  }
  return chunks;
}

function splitIntoBalancedLines(words: string[], maxCharsPerLine: number, maxLines: number): string[] {
  const normalizedWords = words.flatMap((w) => splitOversizedWord(w, maxCharsPerLine));
  const full = normalizedWords.join(' ').trim();
  if (!full) return [];
  if (visualLength(full) <= maxCharsPerLine || maxLines <= 1) {
    return [full];
  }

  // Find the split index closest to the middle that keeps both lines within maxCharsPerLine
  const targetMid = Math.floor(visualLength(full) / 2);
  let bestSplit = -1;
  let bestScore = Number.POSITIVE_INFINITY;

  let running = '';
  for (let i = 0; i < normalizedWords.length - 1; i += 1) {
    running = running ? `${running} ${normalizedWords[i]}` : normalizedWords[i]!;
    const remainder = normalizedWords.slice(i + 1).join(' ');
    const runLen = visualLength(running);
    const remLen = visualLength(remainder);
    if (runLen <= maxCharsPerLine && remLen <= maxCharsPerLine) {
      const score = Math.abs(runLen - targetMid);
      if (score < bestScore) {
        bestScore = score;
        bestSplit = i;
      }
    }
  }

  if (bestSplit >= 0) {
    return [
      normalizedWords.slice(0, bestSplit + 1).join(' '),
      normalizedWords.slice(bestSplit + 1).join(' '),
    ];
  }

  // Fallback: pack greedily up to maxLines
  const lines: string[] = [];
  let current = '';
  for (const w of normalizedWords) {
    const candidate = current ? `${current} ${w}` : w;
    if (visualLength(candidate) <= maxCharsPerLine || lines.length >= maxLines - 1) {
      current = candidate;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function fitsWithinLineBounds(words: string[], maxCharsPerLine: number, maxLines: number): boolean {
  const lines = splitIntoBalancedLines(words, maxCharsPerLine, maxLines);
  return (
    lines.length > 0 &&
    lines.length <= maxLines &&
    lines.every((line) => visualLength(line) <= maxCharsPerLine)
  );
}

/**
 * Groups reconciled timed words into readable 1-2 line captions with safe
 * mobile margins and non-overlapping timestamps.
 */
export function buildCaptionCues(
  timedWords: TimedWordDto[],
  sceneBoundaries: Array<{ sceneNumber: number; wordCount: number }>,
  options: BuildCaptionCuesOptions = {},
): CaptionCueDto[] {
  if (timedWords.length === 0) return [];

  const maxCharsPerLine = options.maxCharsPerLine ?? 34;
  const maxLines = options.maxLines ?? 2;
  const pauseSplitSeconds = options.pauseSplitSeconds ?? 0.35;

  // Map each word index to its sceneNumber
  const wordSceneNumbers: number[] = [];
  for (const scene of sceneBoundaries) {
    for (let k = 0; k < scene.wordCount; k += 1) {
      wordSceneNumbers.push(scene.sceneNumber);
    }
  }

  const cues: CaptionCueDto[] = [];
  let bucket: TimedWordDto[] = [];
  let bucketScene = wordSceneNumbers[0] ?? 1;

  const flushBucket = () => {
    if (bucket.length === 0) return;
    const words = bucket.map((w) => w.word);
    const lines = splitIntoBalancedLines(words, maxCharsPerLine, maxLines);
    const startSeconds = bucket[0]!.startSeconds;
    const rawEnd = bucket[bucket.length - 1]!.endSeconds;
    const endSeconds = Math.max(startSeconds + 0.2, rawEnd);

    cues.push({
      index: cues.length + 1,
      lines,
      text: lines.join('\n'),
      startSeconds: Number(startSeconds.toFixed(3)),
      endSeconds: Number(endSeconds.toFixed(3)),
      sceneNumber: bucketScene,
    });
    bucket = [];
  };

  for (let i = 0; i < timedWords.length; i += 1) {
    const token = timedWords[i]!;
    const sceneNumber = wordSceneNumbers[i] ?? bucketScene;
    const prev = bucket[bucket.length - 1];

    const sceneChanged = bucket.length > 0 && sceneNumber !== bucketScene;
    const hasPause = prev ? token.startSeconds - prev.endSeconds >= pauseSplitSeconds : false;
    // Check actual wrapped line lengths (not just flat total char count) so line 2 never overflows maxCharsPerLine.
    const exceedsMax =
      bucket.length > 0 &&
      !fitsWithinLineBounds([...bucket.map((w) => w.word), token.word], maxCharsPerLine, maxLines);

    if (sceneChanged || hasPause || exceedsMax) {
      flushBucket();
      bucketScene = sceneNumber;
    }

    if (bucket.length === 0) {
      bucketScene = sceneNumber;
    }
    bucket.push(token);

    if (/[.!?]$/.test(token.word) && bucket.length >= 3) {
      flushBucket();
    }
  }

  flushBucket();

  // Ensure strictly non-overlapping cue end times (even for ultra-fast or identical-timestamp words)
  for (let i = 0; i < cues.length; i += 1) {
    const curr = cues[i]!;
    if (curr.startSeconds < 0) curr.startSeconds = 0;
    if (curr.endSeconds <= curr.startSeconds) {
      curr.endSeconds = Number((curr.startSeconds + 0.05).toFixed(3));
    }
    const next = cues[i + 1];
    if (next && curr.endSeconds > next.startSeconds) {
      const clampedEnd = Number(Math.max(curr.startSeconds + 0.01, next.startSeconds).toFixed(3));
      curr.endSeconds = clampedEnd;
      if (next.startSeconds < curr.endSeconds) {
        next.startSeconds = curr.endSeconds;
        if (next.endSeconds <= next.startSeconds) {
          next.endSeconds = Number((next.startSeconds + 0.05).toFixed(3));
        }
      }
    }
  }

  return cues;
}
